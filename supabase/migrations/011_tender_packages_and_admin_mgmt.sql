-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: TENDER PACKAGES, AUTO-NOTIFICATIONS & ADMIN MGMT
-- Migration 011 (Idempotent & Additive)
-- 1. Adds 'TENDER_PUBLISHED' notification type and auto-notifies eligible
--    approved contractors whenever a tender/RFQ is published.
-- 2. Adds private bucket `fgi-tender-packages`, table `procurement_tender_documents`,
--    and RPCs for admin RKS / BOQ Kosong / Gambar Kerja attachments.
-- 3. Adds `update_contractor_admin` RPC for Super Admin role/status management
--    with self-lockout protection.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Allow 'TENDER_PUBLISHED' inside contractor_notifications
-- ----------------------------------------------------------------------------
ALTER TABLE public.contractor_notifications
  DROP CONSTRAINT IF EXISTS contractor_notifications_notification_type_check;

ALTER TABLE public.contractor_notifications
  ADD CONSTRAINT contractor_notifications_notification_type_check
  CHECK (notification_type IN (
    'REGISTRATION_CREATED',
    'REGISTRATION_SUBMITTED',
    'REVIEW_STARTED',
    'DOCUMENT_REVISION_REQUIRED',
    'EVALUATION_COMPLETED',
    'PENDING_APPROVAL',
    'REGISTRATION_APPROVED',
    'REGISTRATION_REJECTED',
    'REGISTRATION_SUSPENDED',
    'DOCUMENT_EXPIRING_SOON',
    'REGISTRATION_EXPIRED',
    'TENDER_PUBLISHED'
  ));

-- Helper: Notify all active members of APPROVED, non-expired contractors
-- matching the tender's category (or all active approved contractors if NULL).
CREATE OR REPLACE FUNCTION public.fgi_notify_eligible_contractors_for_tender(
  p_tender_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tender public.procurement_tenders;
  v_inserted integer := 0;
  v_type_label text;
BEGIN
  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = p_tender_id;
  IF NOT FOUND OR v_tender.status <> 'PUBLISHED' THEN
    RETURN 0;
  END IF;

  v_type_label := CASE WHEN v_tender.tender_type = 'RFQ' THEN 'RFQ Baru Dibuka' ELSE 'Tender Baru Dibuka' END;

  INSERT INTO public.contractor_notifications (
    recipient_user_id,
    company_id,
    notification_type,
    title,
    message
  )
  SELECT DISTINCT
    m.user_id,
    c.id,
    'TENDER_PUBLISHED',
    format('%s: %s', v_type_label, v_tender.tender_number),
    format(
      'Paket "%s" telah dibuka untuk perusahaan Anda. Batas akhir pengajuan penawaran: %s. Silakan periksa dokumen RKS/BOQ dan ajukan penawaran melalui menu Tender & RFQ.',
      v_tender.title,
      to_char(v_tender.submission_deadline AT TIME ZONE 'Asia/Jakarta', 'DD Mon YYYY HH24:MI') || ' WIB'
    )
  FROM public.contractor_companies c
  JOIN public.contractor_company_members m ON m.company_id = c.id
  WHERE m.is_active = true
    AND c.status = 'APPROVED'
    AND (c.valid_until IS NULL OR c.valid_until >= CURRENT_DATE)
    AND (v_tender.category_id IS NULL OR c.category_id = v_tender.category_id);

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_notify_eligible_contractors_for_tender(uuid) FROM PUBLIC, anon, authenticated;

-- Update create_procurement_tender to auto-notify when p_publish_now = true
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

  IF p_publish_now THEN
    PERFORM public.fgi_notify_eligible_contractors_for_tender(v_tender.id);
  END IF;

  RETURN v_tender;
END;
$$;

-- Update update_tender_status to auto-notify when transitioning to PUBLISHED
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
  v_prev public.procurement_tenders;
  v_tender public.procurement_tenders;
BEGIN
  IF v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Tidak memiliki kewenangan mengubah status tender.';
  END IF;

  IF p_status NOT IN ('PUBLISHED', 'CLOSED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Status tender tidak valid: %', p_status;
  END IF;

  SELECT * INTO v_prev FROM public.procurement_tenders WHERE id = p_tender_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  IF v_prev.status = 'AWARDED' THEN
    RAISE EXCEPTION 'Tender yang sudah ditetapkan pemenangnya tidak dapat diubah statusnya.';
  END IF;

  UPDATE public.procurement_tenders
  SET
    status = p_status,
    published_at = CASE WHEN p_status = 'PUBLISHED' THEN COALESCE(published_at, now()) ELSE published_at END,
    updated_by = v_uid
  WHERE id = p_tender_id
  RETURNING * INTO v_tender;

  IF p_status = 'PUBLISHED' AND v_prev.status <> 'PUBLISHED' THEN
    PERFORM public.fgi_notify_eligible_contractors_for_tender(v_tender.id);
  END IF;

  RETURN v_tender;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Private Storage Bucket: fgi-tender-packages (RKS, BOQ Kosong, Gambar Kerja)
-- Path structure: {tender_id}/{doc_type}/{timestamp}_{filename}
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'fgi-tender-packages',
  'fgi-tender-packages',
  false,
  26214400,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg',
    'image/png',
    'application/zip',
    'application/x-zip-compressed'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg',
    'image/png',
    'application/zip',
    'application/x-zip-compressed'
  ]::text[];

DROP POLICY IF EXISTS "fgi_pkg_docs_storage_select" ON storage.objects;
CREATE POLICY "fgi_pkg_docs_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'fgi-tender-packages'
    AND (
      public.fgi_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.procurement_tenders t
        WHERE t.id = public.fgi_try_uuid((storage.foldername(name))[1])
          AND t.status IN ('PUBLISHED', 'CLOSED', 'AWARDED')
          AND public.fgi_caller_eligible_for_tender(t.category_id)
      )
    )
  );

DROP POLICY IF EXISTS "fgi_pkg_docs_storage_insert" ON storage.objects;
CREATE POLICY "fgi_pkg_docs_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'fgi-tender-packages'
    AND public.fgi_try_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND public.fgi_has_admin_role(ARRAY['PROCUREMENT', 'APPROVER', 'SUPER_ADMIN'])
  );

DROP POLICY IF EXISTS "fgi_pkg_docs_storage_delete" ON storage.objects;
CREATE POLICY "fgi_pkg_docs_storage_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'fgi-tender-packages'
    AND public.fgi_has_admin_role(ARRAY['PROCUREMENT', 'APPROVER', 'SUPER_ADMIN'])
  );

CREATE TABLE IF NOT EXISTS public.procurement_tender_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tender_id uuid NOT NULL REFERENCES public.procurement_tenders(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('RKS', 'BOQ_KOSONG', 'GAMBAR_KERJA', 'LAINNYA')),
  doc_label text,
  storage_bucket text NOT NULL DEFAULT 'fgi-tender-packages',
  storage_path text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 26214400),
  uploaded_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tender_docs_tender
  ON public.procurement_tender_documents(tender_id);

DROP TRIGGER IF EXISTS trg_procurement_tender_documents_updated_at ON public.procurement_tender_documents;
CREATE TRIGGER trg_procurement_tender_documents_updated_at
  BEFORE UPDATE ON public.procurement_tender_documents
  FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at();

ALTER TABLE public.procurement_tender_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tender_docs_select_authorized" ON public.procurement_tender_documents;
CREATE POLICY "tender_docs_select_authorized" ON public.procurement_tender_documents
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_admin()
    OR EXISTS (
      SELECT 1 FROM public.procurement_tenders t
      WHERE t.id = tender_id
        AND t.status IN ('PUBLISHED', 'CLOSED', 'AWARDED')
        AND public.fgi_caller_eligible_for_tender(t.category_id)
    )
  );

DROP POLICY IF EXISTS "tender_docs_write_rpc_only" ON public.procurement_tender_documents;
CREATE POLICY "tender_docs_write_rpc_only" ON public.procurement_tender_documents
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.attach_tender_package_document(
  p_tender_id uuid,
  p_doc_type text,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_doc_label text DEFAULT NULL
)
RETURNS public.procurement_tender_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_tender public.procurement_tenders;
  v_expected_prefix text;
  v_doc public.procurement_tender_documents;
BEGIN
  IF v_uid IS NULL OR v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya tim Procurement, Approver, atau Super Admin yang dapat mengunggah lampiran paket tender.';
  END IF;

  IF p_doc_type NOT IN ('RKS', 'BOQ_KOSONG', 'GAMBAR_KERJA', 'LAINNYA') THEN
    RAISE EXCEPTION 'Jenis dokumen paket tender tidak valid: %', p_doc_type;
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = p_tender_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tender tidak ditemukan.';
  END IF;

  IF v_tender.status IN ('AWARDED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Lampiran tidak dapat diubah pada tender yang sudah Ditetapkan atau Dibatalkan.';
  END IF;

  v_expected_prefix := p_tender_id::text || '/';
  IF left(COALESCE(p_storage_path, ''), length(v_expected_prefix)) <> v_expected_prefix
     OR position('..' IN p_storage_path) > 0 THEN
    RAISE EXCEPTION 'Lokasi file lampiran tender tidak valid.';
  END IF;

  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 26214400 THEN
    RAISE EXCEPTION 'Ukuran file harus antara 1 byte hingga 25 MB.';
  END IF;

  INSERT INTO public.procurement_tender_documents (
    tender_id,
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
    p_doc_type,
    NULLIF(trim(p_doc_label), ''),
    'fgi-tender-packages',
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

CREATE OR REPLACE FUNCTION public.delete_tender_package_document(
  p_document_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_doc public.procurement_tender_documents;
  v_tender public.procurement_tenders;
BEGIN
  IF v_uid IS NULL OR v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Tidak memiliki kewenangan menghapus lampiran paket tender.';
  END IF;

  SELECT * INTO v_doc FROM public.procurement_tender_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lampiran paket tender tidak ditemukan.';
  END IF;

  SELECT * INTO v_tender FROM public.procurement_tenders WHERE id = v_doc.tender_id;
  IF v_tender.status IN ('AWARDED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Lampiran tidak dapat dihapus dari tender yang sudah Ditetapkan atau Dibatalkan.';
  END IF;

  DELETE FROM public.procurement_tender_documents WHERE id = p_document_id;
  RETURN v_doc.storage_path;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. RPC: update_contractor_admin() for Super Admin role & active status mgmt
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_contractor_admin(
  p_admin_id uuid,
  p_role text,
  p_department text,
  p_is_active boolean
)
RETURNS public.contractor_admins
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_role text := public.fgi_get_admin_role(v_uid);
  v_target public.contractor_admins;
  v_active_super_count integer;
  v_updated public.contractor_admins;
BEGIN
  IF v_uid IS NULL OR v_caller_role <> 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Hanya Super Admin yang dapat mengubah peran atau status petugas internal FGI.';
  END IF;

  IF p_role NOT IN ('PROCUREMENT', 'TECHNICAL_REVIEWER', 'FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Peran petugas tidak valid: %', p_role;
  END IF;

  SELECT * INTO v_target FROM public.contractor_admins WHERE id = p_admin_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data petugas internal tidak ditemukan.';
  END IF;

  IF v_target.user_id = v_uid AND (NOT p_is_active OR p_role <> 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Anda tidak dapat menonaktifkan atau menurunkan peran Super Admin milik Anda sendiri.';
  END IF;

  IF v_target.role = 'SUPER_ADMIN' AND v_target.is_active = true AND (NOT p_is_active OR p_role <> 'SUPER_ADMIN') THEN
    SELECT count(*) INTO v_active_super_count
    FROM public.contractor_admins
    WHERE role = 'SUPER_ADMIN' AND is_active = true;
    IF v_active_super_count <= 1 THEN
      RAISE EXCEPTION 'Sistem wajib memiliki minimal satu Super Admin yang aktif.';
    END IF;
  END IF;

  UPDATE public.contractor_admins
  SET
    role = p_role,
    department = NULLIF(trim(p_department), ''),
    is_active = COALESCE(p_is_active, v_target.is_active)
  WHERE id = p_admin_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- Explicit grants
REVOKE ALL ON FUNCTION public.create_procurement_tender(text, text, uuid, text, numeric, timestamptz, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_tender_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.attach_tender_package_document(uuid, text, text, text, text, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_tender_package_document(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_contractor_admin(uuid, text, text, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_procurement_tender(text, text, uuid, text, numeric, timestamptz, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_tender_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.attach_tender_package_document(uuid, text, text, text, text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_tender_package_document(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_contractor_admin(uuid, text, text, boolean) TO authenticated;
