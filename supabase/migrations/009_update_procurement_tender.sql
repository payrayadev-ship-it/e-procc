-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: TENDER & RFQ EDITING
-- Migration 009: update_procurement_tender() RPC (Idempotent & Additive)
-- Allows PROCUREMENT, APPROVER, and SUPER_ADMIN to edit DRAFT, PUBLISHED, or
-- CLOSED tenders while preserving audit integrity on AWARDED/CANCELLED records.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_procurement_tender(
  p_tender_id uuid,
  p_title text,
  p_tender_type text,
  p_category_id uuid,
  p_location text,
  p_estimated_budget numeric,
  p_submission_deadline timestamptz,
  p_description text,
  p_requirements text DEFAULT NULL
)
RETURNS public.procurement_tenders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_existing public.procurement_tenders;
  v_updated public.procurement_tenders;
BEGIN
  IF v_uid IS NULL OR v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya tim Procurement, Approver, atau Super Admin yang dapat mengubah data tender atau RFQ.';
  END IF;

  SELECT * INTO v_existing
  FROM public.procurement_tenders
  WHERE id = p_tender_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paket tender tidak ditemukan.';
  END IF;

  IF v_existing.status IN ('AWARDED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Tender yang sudah Ditetapkan (Awarded) atau Dibatalkan tidak dapat diedit.';
  END IF;

  IF NULLIF(trim(p_title), '') IS NULL OR NULLIF(trim(p_description), '') IS NULL THEN
    RAISE EXCEPTION 'Judul dan deskripsi tender wajib diisi.';
  END IF;

  IF p_tender_type NOT IN ('PUBLIC_TENDER', 'RFQ') THEN
    RAISE EXCEPTION 'Jenis tender tidak valid.';
  END IF;

  IF p_estimated_budget IS NOT NULL AND p_estimated_budget < 0 THEN
    RAISE EXCEPTION 'Estimasi anggaran / HPS tidak boleh bernilai negatif.';
  END IF;

  IF p_submission_deadline IS NULL THEN
    RAISE EXCEPTION 'Batas akhir penawaran wajib diisi.';
  END IF;

  IF p_submission_deadline <> v_existing.submission_deadline
     AND v_existing.status IN ('DRAFT', 'PUBLISHED')
     AND p_submission_deadline <= now() THEN
    RAISE EXCEPTION 'Batas akhir penawaran baru harus berada di masa mendatang.';
  END IF;

  UPDATE public.procurement_tenders
  SET
    title = trim(p_title),
    tender_type = p_tender_type,
    category_id = p_category_id,
    location = NULLIF(trim(p_location), ''),
    estimated_budget = p_estimated_budget,
    submission_deadline = p_submission_deadline,
    description = trim(p_description),
    requirements = NULLIF(trim(p_requirements), ''),
    updated_by = v_uid
  WHERE id = p_tender_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_procurement_tender(uuid, text, text, uuid, text, numeric, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_procurement_tender(uuid, text, text, uuid, text, numeric, timestamptz, text, text) TO authenticated;
