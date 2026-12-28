-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: TENDER BID DOCUMENTS
-- Migration 010: Private bucket `fgi-tender-documents`, table
-- `procurement_bid_documents`, secure RPCs, and mandatory document check
-- (RAB, AHSP, Time Schedule, Metode Kerja + supporting Lainnya) on bid submit.
-- ============================================================================

-- Safe UUID parsing helper for Storage path checks (avoids cast error on bad paths)
CREATE OR REPLACE FUNCTION public.fgi_try_uuid(p_text text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_text IS NULL OR p_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN p_text::uuid;
END;
$$;

-- ----------------------------------------------------------------------------
-- Private Storage Bucket: fgi-tender-documents
-- Path structure: {tender_id}/{company_id}/{doc_type}/{filename}
-- Supports PDF, Excel (RAB/AHSP), Word, JPG/PNG up to 20 MB.
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'fgi-tender-documents',
  'fgi-tender-documents',
  false,
  20971520,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg',
    'image/png'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg',
    'image/png'
  ]::text[];

DROP POLICY IF EXISTS "fgi_bid_docs_storage_select" ON storage.objects;
CREATE POLICY "fgi_bid_docs_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'fgi-tender-documents'
    AND (
      public.fgi_is_company_member(public.fgi_try_uuid((storage.foldername(name))[2]))
      OR public.fgi_has_admin_role(ARRAY['PROCUREMENT', 'TECHNICAL_REVIEWER', 'FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'])
    )
  );

DROP POLICY IF EXISTS "fgi_bid_docs_storage_insert" ON storage.objects;
CREATE POLICY "fgi_bid_docs_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'fgi-tender-documents'
    AND public.fgi_try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND public.fgi_try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.procurement_tenders t
      WHERE t.id = public.fgi_try_uuid((storage.foldername(name))[1])
        AND t.status = 'PUBLISHED'
        AND t.submission_deadline >= now()
        AND public.fgi_is_approved_contractor(public.fgi_try_uuid((storage.foldername(name))[2]), t.category_id)
    )
  );

DROP POLICY IF EXISTS "fgi_bid_docs_storage_update" ON storage.objects;
CREATE POLICY "fgi_bid_docs_storage_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'fgi-tender-documents'
    AND EXISTS (
      SELECT 1 FROM public.procurement_tenders t
      WHERE t.id = public.fgi_try_uuid((storage.foldername(name))[1])
        AND t.status = 'PUBLISHED'
        AND t.submission_deadline >= now()
        AND public.fgi_is_approved_contractor(public.fgi_try_uuid((storage.foldername(name))[2]), t.category_id)
    )
  )
  WITH CHECK (
    bucket_id = 'fgi-tender-documents'
    AND EXISTS (
      SELECT 1 FROM public.procurement_tenders t
      WHERE t.id = public.fgi_try_uuid((storage.foldername(name))[1])
        AND t.status = 'PUBLISHED'
        AND t.submission_deadline >= now()
        AND public.fgi_is_approved_contractor(public.fgi_try_uuid((storage.foldername(name))[2]), t.category_id)
    )
  );

DROP POLICY IF EXISTS "fgi_bid_docs_storage_delete" ON storage.objects;
CREATE POLICY "fgi_bid_docs_storage_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'fgi-tender-documents'
    AND EXISTS (
      SELECT 1 FROM public.procurement_tenders t
      WHERE t.id = public.fgi_try_uuid((storage.foldername(name))[1])
        AND t.status = 'PUBLISHED'
        AND t.submission_deadline >= now()
        AND public.fgi_is_approved_contractor(public.fgi_try_uuid((storage.foldername(name))[2]), t.category_id)
    )
  );

-- ----------------------------------------------------------------------------
-- Table: procurement_bid_documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.procurement_bid_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id uuid NOT NULL REFERENCES public.procurement_tenders(id) ON DELETE CASCADE,
  bid_id uuid REFERENCES public.procurement_bids(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('RAB', 'AHSP', 'TIME_SCHEDULE', 'METODE_KERJA', 'LAINNYA')),
  doc_label text,
  storage_bucket text NOT NULL DEFAULT 'fgi-tender-documents',
  storage_path text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 20971520),
  uploaded_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bid_docs_tender_company
  ON public.procurement_bid_documents(tender_id, company_id);
CREATE INDEX IF NOT EXISTS idx_bid_docs_bid
  ON public.procurement_bid_documents(bid_id);

DROP TRIGGER IF EXISTS trg_procurement_bid_documents_updated_at ON public.procurement_bid_documents;
CREATE TRIGGER trg_procurement_bid_documents_updated_at
  BEFORE UPDATE ON public.procurement_bid_documents
  FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at();

ALTER TABLE public.procurement_bid_documents ENABLE ROW LEVEL SECURITY;

-- Strict vendor confidentiality: each contractor sees ONLY their own bid docs.
DROP POLICY IF EXISTS "bid_docs_select_confidential" ON public.procurement_bid_documents;
CREATE POLICY "bid_docs_select_confidential" ON public.procurement_bid_documents
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    OR public.fgi_has_admin_role(ARRAY['PROCUREMENT', 'TECHNICAL_REVIEWER', 'FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'])
  );

DROP POLICY IF EXISTS "bid_docs_write_rpc_only" ON public.procurement_bid_documents;
CREATE POLICY "bid_docs_write_rpc_only" ON public.procurement_bid_documents
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- RPC: attach_bid_document()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.attach_bid_document(
  p_tender_id uuid,
  p_company_id uuid,
  p_doc_type text,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_doc_label text DEFAULT NULL
)
RETURNS public.procurement_bid_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tender public.procurement_tenders;
  v_bid_id uuid;
  v_expected_prefix text;
  v_doc public.procurement_bid_documents;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF p_doc_type NOT IN ('RAB', 'AHSP', 'TIME_SCHEDULE', 'METODE_KERJA', 'LAINNYA') THEN
    RAISE EXCEPTION 'Jenis dokumen penawaran tidak valid: %', p_doc_type;
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = p_tender_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  IF v_tender.status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'Tender tidak sedang membuka pengajuan dokumen (status: %).', v_tender.status;
  END IF;

  IF v_tender.submission_deadline < now() THEN
    RAISE EXCEPTION 'Batas waktu pengajuan dokumen penawaran telah berakhir.';
  END IF;

  IF NOT public.fgi_is_approved_contractor(p_company_id, v_tender.category_id, v_uid) THEN
    RAISE EXCEPTION 'Hanya kontraktor berstatus Disetujui (aktif) dengan klasifikasi sesuai yang dapat mengunggah dokumen penawaran.';
  END IF;

  v_expected_prefix := p_tender_id::text || '/' || p_company_id::text || '/';
  IF left(COALESCE(p_storage_path, ''), length(v_expected_prefix)) <> v_expected_prefix
     OR position('..' IN p_storage_path) > 0 THEN
    RAISE EXCEPTION 'Lokasi file dokumen tidak valid.';
  END IF;

  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 20971520 THEN
    RAISE EXCEPTION 'Ukuran file harus antara 1 byte hingga 20 MB.';
  END IF;

  IF p_mime_type NOT IN (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg',
    'image/png'
  ) THEN
    RAISE EXCEPTION 'Format file tidak didukung. Gunakan PDF, Excel (.xlsx/.xls), Word (.docx/.doc), JPG, atau PNG.';
  END IF;

  SELECT id INTO v_bid_id
  FROM public.procurement_bids
  WHERE tender_id = p_tender_id AND company_id = p_company_id
  LIMIT 1;

  -- Singleton replacement for mandatory document types
  IF p_doc_type <> 'LAINNYA' THEN
    DELETE FROM public.procurement_bid_documents
    WHERE tender_id = p_tender_id
      AND company_id = p_company_id
      AND doc_type = p_doc_type;
  END IF;

  INSERT INTO public.procurement_bid_documents (
    tender_id,
    bid_id,
    company_id,
    doc_type,
    doc_label,
    storage_bucket,
    storage_path,
    original_filename,
    mime_type,
    file_size_bytes,
    uploaded_by
  )
  VALUES (
    p_tender_id,
    v_bid_id,
    p_company_id,
    p_doc_type,
    NULLIF(trim(p_doc_label), ''),
    'fgi-tender-documents',
    p_storage_path,
    left(trim(COALESCE(p_original_filename, 'dokumen')), 255),
    p_mime_type,
    p_file_size_bytes,
    v_uid
  )
  RETURNING * INTO v_doc;

  RETURN v_doc;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: delete_bid_document()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_bid_document(
  p_document_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_doc public.procurement_bid_documents;
  v_tender public.procurement_tenders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_doc FROM public.procurement_bid_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dokumen penawaran tidak ditemukan.';
  END IF;

  IF NOT public.fgi_is_company_member(v_doc.company_id, v_uid) THEN
    RAISE EXCEPTION 'Tidak memiliki kewenangan menghapus dokumen ini.';
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = v_doc.tender_id;
  IF v_tender.status <> 'PUBLISHED' OR v_tender.submission_deadline < now() THEN
    RAISE EXCEPTION 'Dokumen tidak dapat dihapus setelah tender ditutup atau melewati batas waktu.';
  END IF;

  DELETE FROM public.procurement_bid_documents WHERE id = p_document_id;

  RETURN v_doc.storage_path;
END;
$$;

-- ----------------------------------------------------------------------------
-- Replace submit_tender_bid() to enforce mandatory RAB, AHSP, TIME_SCHEDULE,
-- and METODE_KERJA documents on the server side.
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
  v_missing text[];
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

  -- Verify all 4 mandatory bid documents exist before accepting submission
  SELECT array_agg(req.label ORDER BY req.ord)
  INTO v_missing
  FROM (
    VALUES
      (1, 'RAB', 'RAB'),
      (2, 'AHSP', 'AHSP'),
      (3, 'TIME_SCHEDULE', 'Time Schedule'),
      (4, 'METODE_KERJA', 'Metode Kerja')
  ) AS req(ord, doc_type, label)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.procurement_bid_documents d
    WHERE d.tender_id = p_tender_id
      AND d.company_id = p_company_id
      AND d.doc_type = req.doc_type
  );

  IF v_missing IS NOT NULL AND array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Dokumen wajib penawaran belum lengkap: %.', array_to_string(v_missing, ', ');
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

  -- Ensure all uploaded documents for this company/tender are linked to bid_id
  UPDATE public.procurement_bid_documents
  SET bid_id = v_bid.id
  WHERE tender_id = p_tender_id
    AND company_id = p_company_id
    AND bid_id IS DISTINCT FROM v_bid.id;

  RETURN v_bid;
END;
$$;

-- Explicit grants
REVOKE ALL ON FUNCTION public.fgi_try_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fgi_try_uuid(text) TO authenticated;

REVOKE ALL ON FUNCTION public.attach_bid_document(uuid, uuid, text, text, text, text, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_bid_document(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_tender_bid(uuid, uuid, numeric, text, integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.attach_bid_document(uuid, uuid, text, text, text, text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_bid_document(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_tender_bid(uuid, uuid, numeric, text, integer) TO authenticated;
