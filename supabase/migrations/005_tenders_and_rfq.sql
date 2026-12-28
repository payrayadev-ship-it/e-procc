-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: TENDER & RFQ MODULE
-- Migration 005: procurement_tenders & procurement_bids (Idempotent & Additive)
-- Strictly enforces: Only APPROVED, non-expired contractors can view/bid on
-- published tenders matching their classification. Bid prices remain strictly
-- confidential across competing vendors.
-- ============================================================================

-- Allow TENDER counter inside contractor_registration_counters
ALTER TABLE public.contractor_registration_counters
  DROP CONSTRAINT IF EXISTS contractor_registration_counters_counter_type_check;

ALTER TABLE public.contractor_registration_counters
  ADD CONSTRAINT contractor_registration_counters_counter_type_check
  CHECK (counter_type IN ('APPLICATION', 'REGISTRATION', 'TENDER'));

-- Atomic tender number generator (FGI-TND-YYYY-00001)
CREATE OR REPLACE FUNCTION public.fgi_next_tender_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM now())::integer;
  v_seq integer;
BEGIN
  INSERT INTO public.contractor_registration_counters (counter_type, counter_year, last_number, updated_at)
  VALUES ('TENDER', v_year, 1, now())
  ON CONFLICT (counter_type, counter_year)
  DO UPDATE SET
    last_number = public.contractor_registration_counters.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_seq;

  RETURN format('FGI-TND-%s-%s', v_year, LPAD(v_seq::text, 5, '0'));
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_next_tender_number() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Table: procurement_tenders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.procurement_tenders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_number text NOT NULL UNIQUE,
  title text NOT NULL,
  tender_type text NOT NULL DEFAULT 'PUBLIC_TENDER'
    CHECK (tender_type IN ('PUBLIC_TENDER', 'RFQ')),
  category_id uuid REFERENCES public.contractor_categories(id),
  location text,
  estimated_budget numeric(20,2) CHECK (estimated_budget IS NULL OR estimated_budget >= 0),
  submission_deadline timestamptz NOT NULL,
  description text NOT NULL,
  requirements text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'CLOSED', 'AWARDED', 'CANCELLED')),
  awarded_company_id uuid REFERENCES public.contractor_companies(id),
  awarded_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_procurement_tenders_status
  ON public.procurement_tenders(status, submission_deadline);
CREATE INDEX IF NOT EXISTS idx_procurement_tenders_category
  ON public.procurement_tenders(category_id);

-- ----------------------------------------------------------------------------
-- Table: procurement_bids
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.procurement_bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id uuid NOT NULL REFERENCES public.procurement_tenders(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  bid_amount numeric(20,2) NOT NULL CHECK (bid_amount > 0),
  currency text NOT NULL DEFAULT 'IDR',
  technical_notes text,
  validity_days integer NOT NULL DEFAULT 60 CHECK (validity_days BETWEEN 7 AND 365),
  status text NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('SUBMITTED', 'UNDER_EVALUATION', 'AWARDED', 'NOT_SELECTED', 'WITHDRAWN')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_by uuid REFERENCES auth.users(id),
  UNIQUE (tender_id, company_id)
);

CREATE INDEX IF NOT EXISTS idx_procurement_bids_tender
  ON public.procurement_bids(tender_id);
CREATE INDEX IF NOT EXISTS idx_procurement_bids_company
  ON public.procurement_bids(company_id);

-- Attach updated_at triggers
DROP TRIGGER IF EXISTS trg_procurement_tenders_updated_at ON public.procurement_tenders;
CREATE TRIGGER trg_procurement_tenders_updated_at
  BEFORE UPDATE ON public.procurement_tenders
  FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at();

DROP TRIGGER IF EXISTS trg_procurement_bids_updated_at ON public.procurement_bids;
CREATE TRIGGER trg_procurement_bids_updated_at
  BEFORE UPDATE ON public.procurement_bids
  FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at();

-- Helper: Check whether caller belongs to an APPROVED, non-expired contractor company
CREATE OR REPLACE FUNCTION public.fgi_is_approved_contractor(
  p_company_id uuid,
  p_required_category_id uuid DEFAULT NULL,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_companies c
    JOIN public.contractor_company_members m ON m.company_id = c.id
    WHERE c.id = p_company_id
      AND m.user_id = p_user_id
      AND m.is_active = true
      AND c.status = 'APPROVED'
      AND (c.valid_until IS NULL OR c.valid_until >= CURRENT_DATE)
      AND (p_required_category_id IS NULL OR c.category_id = p_required_category_id)
  );
$$;

REVOKE ALL ON FUNCTION public.fgi_is_approved_contractor(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fgi_is_approved_contractor(uuid, uuid, uuid) TO authenticated;

-- Helper: Check whether caller is member of ANY approved contractor matching optional category
CREATE OR REPLACE FUNCTION public.fgi_caller_eligible_for_tender(
  p_category_id uuid DEFAULT NULL,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_companies c
    JOIN public.contractor_company_members m ON m.company_id = c.id
    WHERE m.user_id = p_user_id
      AND m.is_active = true
      AND c.status = 'APPROVED'
      AND (c.valid_until IS NULL OR c.valid_until >= CURRENT_DATE)
      AND (p_category_id IS NULL OR c.category_id = p_category_id)
  );
$$;

REVOKE ALL ON FUNCTION public.fgi_caller_eligible_for_tender(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fgi_caller_eligible_for_tender(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Enable RLS
-- ----------------------------------------------------------------------------
ALTER TABLE public.procurement_tenders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_bids ENABLE ROW LEVEL SECURITY;

-- Tenders SELECT: Admins see all; approved non-expired contractors see published/closed/awarded matching their category
DROP POLICY IF EXISTS "tenders_select_authorized" ON public.procurement_tenders;
CREATE POLICY "tenders_select_authorized" ON public.procurement_tenders
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_admin()
    OR (
      status IN ('PUBLISHED', 'CLOSED', 'AWARDED')
      AND public.fgi_caller_eligible_for_tender(category_id)
    )
  );

-- Tenders direct write disabled — enforce RPC
DROP POLICY IF EXISTS "tenders_write_rpc_only" ON public.procurement_tenders;
CREATE POLICY "tenders_write_rpc_only" ON public.procurement_tenders
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- Bids SELECT: Strict vendor confidentiality!
-- Contractor sees ONLY their own company's bids.
-- Procurement, Approver, Super Admin can review bids (especially after closing).
DROP POLICY IF EXISTS "bids_select_confidential" ON public.procurement_bids;
CREATE POLICY "bids_select_confidential" ON public.procurement_bids
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    OR public.fgi_has_admin_role(ARRAY['PROCUREMENT', 'APPROVER', 'SUPER_ADMIN'])
  );

-- Bids direct write disabled — enforce RPC
DROP POLICY IF EXISTS "bids_write_rpc_only" ON public.procurement_bids;
CREATE POLICY "bids_write_rpc_only" ON public.procurement_bids
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- RPC: create_procurement_tender()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_procurement_tender(
  p_title text,
  p_tender_type text,
  p_category_id uuid,
  p_location text,
  p_estimated_budget numeric,
  p_submission_deadline timestamptz,
  p_description text,
  p_requirements text DEFAULT NULL,
  p_publish_now boolean DEFAULT false
)
RETURNS public.procurement_tenders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_tender public.procurement_tenders;
BEGIN
  IF v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya tim Procurement, Approver, atau Super Admin yang dapat membuat tender atau RFQ.';
  END IF;

  IF NULLIF(trim(p_title), '') IS NULL OR NULLIF(trim(p_description), '') IS NULL THEN
    RAISE EXCEPTION 'Judul dan deskripsi tender wajib diisi.';
  END IF;

  IF p_submission_deadline <= now() THEN
    RAISE EXCEPTION 'Batas akhir penawaran harus berada di masa mendatang.';
  END IF;

  INSERT INTO public.procurement_tenders (
    tender_number,
    title,
    tender_type,
    category_id,
    location,
    estimated_budget,
    submission_deadline,
    description,
    requirements,
    status,
    published_at,
    created_by,
    updated_by
  )
  VALUES (
    public.fgi_next_tender_number(),
    trim(p_title),
    COALESCE(p_tender_type, 'PUBLIC_TENDER'),
    p_category_id,
    NULLIF(trim(p_location), ''),
    p_estimated_budget,
    p_submission_deadline,
    trim(p_description),
    NULLIF(trim(p_requirements), ''),
    CASE WHEN p_publish_now THEN 'PUBLISHED' ELSE 'DRAFT' END,
    CASE WHEN p_publish_now THEN now() ELSE NULL END,
    v_uid,
    v_uid
  )
  RETURNING * INTO v_tender;

  RETURN v_tender;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: update_tender_status()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_tender_status(
  p_tender_id uuid,
  p_status text
)
RETURNS public.procurement_tenders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_tender public.procurement_tenders;
BEGIN
  IF v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Tidak memiliki kewenangan mengubah status tender.';
  END IF;

  IF p_status NOT IN ('PUBLISHED', 'CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Status tender tidak valid: %', p_status;
  END IF;

  UPDATE public.procurement_tenders
  SET
    status = p_status,
    published_at = CASE WHEN p_status = 'PUBLISHED' THEN COALESCE(published_at, now()) ELSE published_at END,
    updated_by = v_uid
  WHERE id = p_tender_id
  RETURNING * INTO v_tender;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  RETURN v_tender;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: submit_tender_bid()
-- Strictly validates APPROVED & non-expired contractor status + category match
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_tender_bid(
  p_tender_id uuid,
  p_company_id uuid,
  p_bid_amount numeric,
  p_technical_notes text DEFAULT NULL,
  p_validity_days integer DEFAULT 60
)
RETURNS public.procurement_bids
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tender public.procurement_tenders;
  v_bid public.procurement_bids;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = p_tender_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  IF v_tender.status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'Tender ini tidak sedang membuka penawaran (status: %).', v_tender.status;
  END IF;

  IF v_tender.submission_deadline < now() THEN
    RAISE EXCEPTION 'Batas waktu penyampaian penawaran telah berakhir.';
  END IF;

  IF NOT public.fgi_is_approved_contractor(p_company_id, v_tender.category_id, v_uid) THEN
    RAISE EXCEPTION 'Hanya kontraktor berstatus Disetujui (aktif) dengan klasifikasi sesuai yang dapat mengajukan penawaran.';
  END IF;

  IF p_bid_amount IS NULL OR p_bid_amount <= 0 THEN
    RAISE EXCEPTION 'Nilai penawaran harus lebih besar dari 0.';
  END IF;

  INSERT INTO public.procurement_bids (
    tender_id,
    company_id,
    bid_amount,
    technical_notes,
    validity_days,
    status,
    submitted_at,
    submitted_by
  )
  VALUES (
    p_tender_id,
    p_company_id,
    p_bid_amount,
    NULLIF(trim(p_technical_notes), ''),
    LEAST(GREATEST(COALESCE(p_validity_days, 60), 7), 365),
    'SUBMITTED',
    now(),
    v_uid
  )
  ON CONFLICT (tender_id, company_id)
  DO UPDATE SET
    bid_amount = EXCLUDED.bid_amount,
    technical_notes = EXCLUDED.technical_notes,
    validity_days = EXCLUDED.validity_days,
    submitted_at = now(),
    updated_at = now()
  RETURNING * INTO v_bid;

  RETURN v_bid;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: award_tender()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.award_tender(
  p_tender_id uuid,
  p_company_id uuid
)
RETURNS public.procurement_tenders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_tender public.procurement_tenders;
BEGIN
  IF v_role NOT IN ('APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Approver atau Super Admin yang dapat menetapkan pemenang tender.';
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = p_tender_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  IF v_tender.status NOT IN ('PUBLISHED', 'CLOSED') THEN
    RAISE EXCEPTION 'Pemenang hanya dapat ditetapkan pada tender berstatus Dibuka atau Ditutup (status: %).', v_tender.status;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.procurement_bids
    WHERE tender_id = p_tender_id AND company_id = p_company_id
  ) THEN
    RAISE EXCEPTION 'Perusahaan yang dipilih belum mengajukan penawaran pada tender ini.';
  END IF;

  UPDATE public.procurement_bids
  SET status = CASE WHEN company_id = p_company_id THEN 'AWARDED' ELSE 'NOT_SELECTED' END
  WHERE tender_id = p_tender_id;

  UPDATE public.procurement_tenders
  SET
    status = 'AWARDED',
    awarded_company_id = p_company_id,
    awarded_at = now(),
    updated_by = v_uid
  WHERE id = p_tender_id
  RETURNING * INTO v_tender;

  PERFORM public.fgi_notify_company(
    p_company_id,
    'REGISTRATION_APPROVED',
    'Penetapan Pemenang Tender',
    format('Perusahaan Anda ditetapkan sebagai pemenang pada %s (%s). Tim Procurement FGI akan menghubungi Anda untuk tahap kontrak.', v_tender.title, v_tender.tender_number)
  );

  RETURN v_tender;
END;
$$;

-- Explicit grants
REVOKE ALL ON FUNCTION public.create_procurement_tender(text, text, uuid, text, numeric, timestamptz, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_tender_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_tender_bid(uuid, uuid, numeric, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.award_tender(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_procurement_tender(text, text, uuid, text, numeric, timestamptz, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_tender_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_tender_bid(uuid, uuid, numeric, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.award_tender(uuid, uuid) TO authenticated;
