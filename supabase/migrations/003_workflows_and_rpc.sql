-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: CONTRACTOR REGISTRATION & VERIFICATION
-- Migration 003: Atomic Workflow RPC Functions & Audit Logging
-- All status transitions and registration numbers are enforced server-side.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal atomic number generator
-- Examples: FGI-APP-2026-00001 / FGI-CTR-2026-00001
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fgi_next_number(p_type text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM now())::integer;
  v_seq integer;
  v_prefix text;
BEGIN
  IF p_type = 'APPLICATION' THEN
    v_prefix := 'FGI-APP';
  ELSIF p_type = 'REGISTRATION' THEN
    v_prefix := 'FGI-CTR';
  ELSE
    RAISE EXCEPTION 'Invalid counter type: %', p_type;
  END IF;

  INSERT INTO public.contractor_registration_counters (counter_type, counter_year, last_number, updated_at)
  VALUES (p_type, v_year, 1, now())
  ON CONFLICT (counter_type, counter_year)
  DO UPDATE SET
    last_number = public.contractor_registration_counters.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_seq;

  RETURN format('%s-%s-%s', v_prefix, v_year, LPAD(v_seq::text, 5, '0'));
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_next_number(text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Internal notification helper
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fgi_notify_company(
  p_company_id uuid,
  p_type text,
  p_title text,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.contractor_notifications (recipient_user_id, company_id, notification_type, title, message)
  SELECT m.user_id, p_company_id, p_type, p_title, p_message
  FROM public.contractor_company_members m
  WHERE m.company_id = p_company_id AND m.is_active = true;
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_notify_company(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fgi_notify_admins(
  p_roles text[],
  p_company_id uuid,
  p_type text,
  p_title text,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.contractor_notifications (recipient_user_id, company_id, notification_type, title, message)
  SELECT a.user_id, p_company_id, p_type, p_title, p_message
  FROM public.contractor_admins a
  WHERE a.is_active = true AND a.role = ANY (p_roles);
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_notify_admins(text[], uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. register_contractor()
-- Creates a new contractor company profile linked to authenticated user as OWNER.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_contractor(
  p_company_name text,
  p_legal_entity_type text DEFAULT 'PT',
  p_pic_name text DEFAULT NULL,
  p_pic_email text DEFAULT NULL,
  p_pic_phone text DEFAULT NULL,
  p_category_id uuid DEFAULT NULL
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing_count integer;
  v_company public.contractor_companies;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NULLIF(trim(p_company_name), '') IS NULL THEN
    RAISE EXCEPTION 'Company name is required';
  END IF;

  -- Prevent duplicate active draft spamming by the same user
  SELECT COUNT(*) INTO v_existing_count
  FROM public.contractor_company_members m
  WHERE m.user_id = v_uid AND m.is_active = true;

  IF v_existing_count >= 1 THEN
    RAISE EXCEPTION 'Akun ini sudah terhubung dengan satu profil perusahaan kontraktor';
  END IF;

  INSERT INTO public.contractor_companies (
    company_name,
    legal_entity_type,
    pic_name,
    pic_email,
    pic_phone,
    category_id,
    status,
    current_step,
    created_by,
    updated_by
  )
  VALUES (
    trim(p_company_name),
    COALESCE(NULLIF(trim(p_legal_entity_type), ''), 'PT'),
    COALESCE(NULLIF(trim(p_pic_name), ''), 'PIC Perusahaan'),
    COALESCE(NULLIF(trim(p_pic_email), ''), auth.jwt() ->> 'email'),
    COALESCE(NULLIF(trim(p_pic_phone), ''), '-'),
    p_category_id,
    'DRAFT',
    1,
    v_uid,
    v_uid
  )
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_company_members (company_id, user_id, member_role, created_by)
  VALUES (v_company.id, v_uid, 'CONTRACTOR_OWNER', v_uid);

  INSERT INTO public.contractor_financial_profiles (company_id, created_by, updated_by)
  VALUES (v_company.id, v_uid, v_uid)
  ON CONFLICT (company_id) DO NOTHING;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, notes
  )
  VALUES (
    v_company.id, NULL, 'DRAFT', 'REGISTER_ACCOUNT', v_uid, 'CONTRACTOR_OWNER', 'Akun dan draf perusahaan dibuat.'
  );

  PERFORM public.fgi_notify_company(
    v_company.id,
    'REGISTRATION_CREATED',
    'Registrasi Akun Berhasil',
    format('Profil awal untuk %s telah dibuat. Lengkapi profil perusahaan dan unggah dokumen persyaratan.', v_company.company_name)
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. update_company_profile()
-- Locked fields cannot be edited after submission unless status is DRAFT/REVISION_REQUIRED.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_company_profile(
  p_company_id uuid,
  p_payload jsonb
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company public.contractor_companies;
  v_scope_ids uuid[];
  v_sid uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.fgi_is_company_member(p_company_id, v_uid) THEN
    RAISE EXCEPTION 'Unauthorized to update this company profile';
  END IF;

  SELECT * INTO v_company
  FROM public.contractor_companies
  WHERE id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  IF v_company.status NOT IN ('DRAFT', 'REVISION_REQUIRED') OR v_company.profile_locked = true THEN
    RAISE EXCEPTION 'Profil perusahaan terkunci pada status % dan hanya dapat diubah saat status DRAFT atau REVISION_REQUIRED.', v_company.status;
  END IF;

  UPDATE public.contractor_companies
  SET
    company_name = COALESCE(NULLIF(trim(p_payload ->> 'company_name'), ''), company_name),
    legal_entity_type = COALESCE(NULLIF(trim(p_payload ->> 'legal_entity_type'), ''), legal_entity_type),
    category_id = CASE
      WHEN p_payload ? 'category_id' AND NULLIF(p_payload ->> 'category_id', '') IS NOT NULL
        THEN (p_payload ->> 'category_id')::uuid
      ELSE category_id
    END,
    nib = CASE WHEN p_payload ? 'nib' THEN NULLIF(trim(p_payload ->> 'nib'), '') ELSE nib END,
    npwp = CASE WHEN p_payload ? 'npwp' THEN NULLIF(trim(p_payload ->> 'npwp'), '') ELSE npwp END,
    address = CASE WHEN p_payload ? 'address' THEN NULLIF(trim(p_payload ->> 'address'), '') ELSE address END,
    city = CASE WHEN p_payload ? 'city' THEN NULLIF(trim(p_payload ->> 'city'), '') ELSE city END,
    province = CASE WHEN p_payload ? 'province' THEN NULLIF(trim(p_payload ->> 'province'), '') ELSE province END,
    postal_code = CASE WHEN p_payload ? 'postal_code' THEN NULLIF(trim(p_payload ->> 'postal_code'), '') ELSE postal_code END,
    website = CASE WHEN p_payload ? 'website' THEN NULLIF(trim(p_payload ->> 'website'), '') ELSE website END,
    established_date = CASE
      WHEN p_payload ? 'established_date' AND NULLIF(p_payload ->> 'established_date', '') IS NOT NULL
        THEN (p_payload ->> 'established_date')::date
      ELSE established_date
    END,
    director_name = CASE WHEN p_payload ? 'director_name' THEN NULLIF(trim(p_payload ->> 'director_name'), '') ELSE director_name END,
    pic_name = COALESCE(NULLIF(trim(p_payload ->> 'pic_name'), ''), pic_name),
    pic_position = CASE WHEN p_payload ? 'pic_position' THEN NULLIF(trim(p_payload ->> 'pic_position'), '') ELSE pic_position END,
    pic_email = COALESCE(NULLIF(trim(p_payload ->> 'pic_email'), ''), pic_email),
    pic_phone = COALESCE(NULLIF(trim(p_payload ->> 'pic_phone'), ''), pic_phone),
    description = CASE WHEN p_payload ? 'description' THEN NULLIF(trim(p_payload ->> 'description'), '') ELSE description END,
    current_step = GREATEST(current_step, 2),
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  -- Optional scope_ids update
  IF p_payload ? 'scope_ids' AND jsonb_typeof(p_payload -> 'scope_ids') = 'array' THEN
    SELECT ARRAY(
      SELECT jsonb_array_elements_text(p_payload -> 'scope_ids')::uuid
    ) INTO v_scope_ids;

    DELETE FROM public.contractor_company_scopes WHERE company_id = p_company_id;
    FOREACH v_sid IN ARRAY v_scope_ids LOOP
      INSERT INTO public.contractor_company_scopes (company_id, scope_id, created_by)
      VALUES (p_company_id, v_sid, v_uid)
      ON CONFLICT (company_id, scope_id) DO NOTHING;
    END LOOP;
  END IF;

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. upload_contractor_document()
-- Registers uploaded document metadata after client uploads to private Storage.
-- Supports versioning & revision replacement.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upload_contractor_document(
  p_company_id uuid,
  p_document_type text,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_document_title text DEFAULT NULL,
  p_issue_date date DEFAULT NULL,
  p_expiry_date date DEFAULT NULL
)
RETURNS public.contractor_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company public.contractor_companies;
  v_prev public.contractor_documents;
  v_doc public.contractor_documents;
  v_expected_prefix text := format('%s/%s/', p_company_id, p_document_type);
BEGIN
  IF v_uid IS NULL OR NOT public.fgi_is_company_member(p_company_id, v_uid) THEN
    RAISE EXCEPTION 'Unauthorized document upload';
  END IF;

  IF p_file_size_bytes <= 0 OR p_file_size_bytes > 10485760 THEN
    RAISE EXCEPTION 'Ukuran file maksimum adalah 10 MB';
  END IF;

  IF p_mime_type NOT IN ('application/pdf', 'image/jpeg', 'image/png') THEN
    RAISE EXCEPTION 'Format file tidak didukung. Gunakan PDF, JPG, atau PNG.';
  END IF;

  IF left(p_storage_path, length(v_expected_prefix)) <> v_expected_prefix OR position('..' in p_storage_path) > 0 THEN
    RAISE EXCEPTION 'Path penyimpanan tidak valid. Harus mengikuti format {company_id}/{document_type}/{filename}.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF v_company.status NOT IN ('DRAFT', 'REVISION_REQUIRED') THEN
    RAISE EXCEPTION 'Dokumen tidak dapat diubah saat status %.', v_company.status;
  END IF;

  -- Mark previous current version as archived if replacing same single-slot doc
  SELECT * INTO v_prev
  FROM public.contractor_documents
  WHERE company_id = p_company_id
    AND document_type = p_document_type
    AND is_current = true
  ORDER BY version_number DESC
  LIMIT 1;

  IF FOUND AND p_document_type <> 'DOKUMEN_PENDUKUNG' THEN
    UPDATE public.contractor_documents
    SET is_current = false, updated_by = v_uid
    WHERE id = v_prev.id;
  END IF;

  INSERT INTO public.contractor_documents (
    company_id,
    document_type,
    document_title,
    storage_bucket,
    storage_path,
    original_filename,
    mime_type,
    file_size_bytes,
    version_number,
    is_current,
    replaced_document_id,
    issue_date,
    expiry_date,
    verification_status,
    created_by,
    updated_by
  )
  VALUES (
    p_company_id,
    p_document_type,
    COALESCE(NULLIF(trim(p_document_title), ''), p_original_filename),
    'fgi-contractor-documents',
    p_storage_path,
    p_original_filename,
    p_mime_type,
    p_file_size_bytes,
    CASE WHEN v_prev.id IS NOT NULL AND p_document_type <> 'DOKUMEN_PENDUKUNG' THEN v_prev.version_number + 1 ELSE 1 END,
    true,
    CASE WHEN p_document_type <> 'DOKUMEN_PENDUKUNG' THEN v_prev.id ELSE NULL END,
    p_issue_date,
    p_expiry_date,
    'PENDING',
    v_uid,
    v_uid
  )
  RETURNING * INTO v_doc;

  UPDATE public.contractor_companies
  SET current_step = GREATEST(current_step, 3), updated_by = v_uid
  WHERE id = p_company_id;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, notes, metadata
  )
  VALUES (
    p_company_id,
    v_company.status,
    v_company.status,
    'DOCUMENT_UPLOADED',
    v_uid,
    'CONTRACTOR_OWNER',
    format('Mengunggah dokumen %s (%s)', p_document_type, p_original_filename),
    jsonb_build_object('document_id', v_doc.id, 'document_type', p_document_type, 'version', v_doc.version_number)
  );

  RETURN v_doc;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. submit_contractor_registration()
-- Validates required fields, required documents, locks profile, generates APP number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_contractor_registration(
  p_company_id uuid,
  p_data_truth_confirmed boolean
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company public.contractor_companies;
  v_required_docs text[];
  v_missing_docs text[];
  v_scope_count integer;
  v_app_number text;
  v_prev_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.fgi_is_company_member(p_company_id, v_uid) THEN
    RAISE EXCEPTION 'Unauthorized submission';
  END IF;

  IF p_data_truth_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Anda wajib menyetujui pernyataan kebenaran data sebelum mengajukan pendaftaran.';
  END IF;

  SELECT * INTO v_company
  FROM public.contractor_companies
  WHERE id = p_company_id
  FOR UPDATE;

  IF v_company.status NOT IN ('DRAFT', 'REVISION_REQUIRED') THEN
    RAISE EXCEPTION 'Pendaftaran tidak dapat diajukan dari status %.', v_company.status;
  END IF;

  IF NULLIF(trim(v_company.company_name), '') IS NULL
    OR NULLIF(trim(v_company.nib), '') IS NULL
    OR NULLIF(trim(v_company.npwp), '') IS NULL
    OR NULLIF(trim(v_company.director_name), '') IS NULL
    OR NULLIF(trim(v_company.address), '') IS NULL
    OR v_company.category_id IS NULL THEN
    RAISE EXCEPTION 'Profil perusahaan belum lengkap. Pastikan nama, kategori, NIB, NPWP, direktur, dan alamat sudah terisi.';
  END IF;

  SELECT COUNT(*) INTO v_scope_count
  FROM public.contractor_company_scopes
  WHERE company_id = p_company_id;

  IF v_scope_count = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu bidang pekerjaan sebelum mengajukan pendaftaran.';
  END IF;

  SELECT cat.required_document_types INTO v_required_docs
  FROM public.contractor_categories cat
  WHERE cat.id = v_company.category_id;

  SELECT ARRAY(
    SELECT req
    FROM unnest(COALESCE(v_required_docs, ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP']::text[])) AS req
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.contractor_documents d
      WHERE d.company_id = p_company_id
        AND d.is_current = true
        AND d.document_type = req
        AND d.verification_status IN ('PENDING', 'VERIFIED')
    )
  ) INTO v_missing_docs;

  IF array_length(v_missing_docs, 1) > 0 THEN
    RAISE EXCEPTION 'Dokumen wajib belum lengkap atau belum diperbaiki: %', array_to_string(v_missing_docs, ', ');
  END IF;

  v_prev_status := v_company.status;
  v_app_number := COALESCE(v_company.application_number, public.fgi_next_number('APPLICATION'));

  UPDATE public.contractor_companies
  SET
    application_number = v_app_number,
    status = 'SUBMITTED',
    current_step = 4,
    profile_locked = true,
    data_truth_confirmed = true,
    data_truth_confirmed_at = now(),
    submitted_at = now(),
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, notes, metadata
  )
  VALUES (
    p_company_id,
    v_prev_status,
    'SUBMITTED',
    CASE WHEN v_prev_status = 'REVISION_REQUIRED' THEN 'RESUBMIT_REGISTRATION' ELSE 'SUBMIT_REGISTRATION' END,
    v_uid,
    'CONTRACTOR_OWNER',
    format('Pendaftaran diajukan dengan nomor aplikasi %s.', v_app_number),
    jsonb_build_object('application_number', v_app_number)
  );

  PERFORM public.fgi_notify_company(
    p_company_id,
    'REGISTRATION_SUBMITTED',
    'Pendaftaran Berhasil Diajukan',
    format('Pengajuan %s dengan nomor aplikasi %s telah diterima dan menunggu pemeriksaan administrasi FGI.', v_company.company_name, v_app_number)
  );

  PERFORM public.fgi_notify_admins(
    ARRAY['PROCUREMENT', 'SUPER_ADMIN'],
    p_company_id,
    'REGISTRATION_SUBMITTED',
    'Pendaftaran Kontraktor Baru',
    format('%s (%s) siap diperiksa secara administratif.', v_company.company_name, v_app_number)
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. verify_contractor_document() & 6. request_document_revision()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_contractor_document(
  p_document_id uuid,
  p_status text,
  p_notes text DEFAULT NULL
)
RETURNS public.contractor_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_doc public.contractor_documents;
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Internal FGI role required';
  END IF;

  IF p_status NOT IN ('VERIFIED', 'REVISION_REQUIRED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid verification status: %', p_status;
  END IF;

  SELECT * INTO v_doc FROM public.contractor_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;

  -- Enforce segregation: Procurement cannot verify financial documents
  IF v_doc.document_type IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK') THEN
    IF v_role NOT IN ('FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN') THEN
      RAISE EXCEPTION 'Dokumen keuangan hanya dapat diverifikasi oleh Finance Reviewer atau Approver.';
    END IF;
  ELSIF v_role NOT IN ('PROCUREMENT', 'TECHNICAL_REVIEWER', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Role Anda tidak berwenang memverifikasi dokumen ini.';
  END IF;

  UPDATE public.contractor_documents
  SET
    verification_status = p_status,
    reviewer_notes = NULLIF(trim(p_notes), ''),
    reviewed_by = v_uid,
    reviewed_at = now(),
    updated_by = v_uid
  WHERE id = p_document_id
  RETURNING * INTO v_doc;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes, metadata
  )
  VALUES (
    v_doc.company_id,
    NULL,
    p_status,
    'DOCUMENT_VERIFIED',
    v_uid,
    v_role,
    false,
    COALESCE(NULLIF(trim(p_notes), ''), format('Dokumen %s diubah menjadi %s.', v_doc.document_type, p_status)),
    jsonb_build_object('document_id', v_doc.id, 'document_type', v_doc.document_type)
  );

  IF p_status = 'REVISION_REQUIRED' THEN
    PERFORM public.fgi_notify_company(
      v_doc.company_id,
      'DOCUMENT_REVISION_REQUIRED',
      'Dokumen Memerlukan Perbaikan',
      format('Dokumen %s memerlukan perbaikan. Catatan pemeriksa: %s', v_doc.document_type, COALESCE(p_notes, 'Silakan periksa kembali dokumen Anda.'))
    );
  END IF;

  RETURN v_doc;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_document_revision(
  p_document_id uuid,
  p_notes text
)
RETURNS public.contractor_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NULLIF(trim(p_notes), '') IS NULL THEN
    RAISE EXCEPTION 'Catatan revisi wajib diisi.';
  END IF;
  RETURN public.verify_contractor_document(p_document_id, 'REVISION_REQUIRED', p_notes);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. submit_administrative_review()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_administrative_review(
  p_company_id uuid,
  p_decision text,
  p_notes text DEFAULT NULL
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_new_status text;
  v_next_step integer;
BEGIN
  IF v_role NOT IN ('PROCUREMENT', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Procurement yang dapat melakukan pemeriksaan administrasi.';
  END IF;

  IF p_decision NOT IN ('PASSED', 'REVISION_REQUIRED', 'REJECTED') THEN
    RAISE EXCEPTION 'Keputusan administrasi tidak valid.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF v_company.status NOT IN ('SUBMITTED', 'UNDER_REVIEW') THEN
    RAISE EXCEPTION 'Status % tidak dapat memasuki pemeriksaan administrasi.', v_company.status;
  END IF;

  INSERT INTO public.contractor_reviews (
    company_id, review_stage, reviewer_id, reviewer_role, decision, notes
  )
  VALUES (
    p_company_id, 'ADMINISTRATIVE', v_uid, v_role, p_decision, NULLIF(trim(p_notes), '')
  );

  IF p_decision = 'PASSED' THEN
    v_new_status := 'UNDER_REVIEW';
    v_next_step := GREATEST(v_company.current_step, 5);
  ELSIF p_decision = 'REVISION_REQUIRED' THEN
    v_new_status := 'REVISION_REQUIRED';
    v_next_step := 3;
  ELSE
    v_new_status := 'REJECTED';
    v_next_step := v_company.current_step;
  END IF;

  UPDATE public.contractor_companies
  SET
    status = v_new_status,
    current_step = v_next_step,
    profile_locked = (v_new_status <> 'REVISION_REQUIRED'),
    assigned_reviewer_id = v_uid,
    administrative_reviewed_at = CASE WHEN p_decision = 'PASSED' THEN now() ELSE administrative_reviewed_at END,
    rejection_reason = CASE WHEN p_decision = 'REJECTED' THEN p_notes ELSE rejection_reason END,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes
  )
  VALUES (
    p_company_id, 'SUBMITTED', v_new_status, 'ADMINISTRATIVE_REVIEW', v_uid, v_role, (p_decision = 'PASSED'),
    COALESCE(NULLIF(trim(p_notes), ''), format('Pemeriksaan administrasi: %s.', p_decision))
  );

  IF p_decision = 'PASSED' THEN
    PERFORM public.fgi_notify_company(
      p_company_id,
      'REVIEW_STARTED',
      'Pemeriksaan Administrasi Selesai',
      'Berkas administrasi Anda telah diverifikasi dan diteruskan ke tahap evaluasi teknis dan keuangan.'
    );
    PERFORM public.fgi_notify_admins(
      ARRAY['TECHNICAL_REVIEWER', 'FINANCE_REVIEWER'],
      p_company_id,
      'EVALUATION_COMPLETED',
      'Siap Evaluasi Teknis & Keuangan',
      format('%s telah lulus verifikasi administrasi.', v_company.company_name)
    );
  ELSIF p_decision = 'REVISION_REQUIRED' THEN
    PERFORM public.fgi_notify_company(
      p_company_id,
      'DOCUMENT_REVISION_REQUIRED',
      'Pendaftaran Memerlukan Revisi',
      COALESCE(p_notes, 'Silakan perbaiki data atau dokumen sesuai catatan tim Procurement FGI.')
    );
  ELSE
    PERFORM public.fgi_notify_company(
      p_company_id,
      'REGISTRATION_REJECTED',
      'Pendaftaran Ditolak',
      COALESCE(p_notes, 'Pendaftaran tidak memenuhi persyaratan administrasi FGI.')
    );
  END IF;

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. submit_technical_evaluation()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_technical_evaluation(
  p_company_id uuid,
  p_score numeric,
  p_criteria_scores jsonb DEFAULT '{}'::jsonb,
  p_decision text DEFAULT 'PASSED',
  p_notes text DEFAULT NULL
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_new_status text;
  v_next_step integer;
BEGIN
  IF v_role NOT IN ('TECHNICAL_REVIEWER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Technical Reviewer yang dapat melakukan evaluasi teknis.';
  END IF;

  IF p_score < 0 OR p_score > 100 THEN
    RAISE EXCEPTION 'Skor evaluasi teknis harus berada antara 0 dan 100.';
  END IF;

  IF p_decision NOT IN ('PASSED', 'REVISION_REQUIRED', 'REJECTED') THEN
    RAISE EXCEPTION 'Keputusan evaluasi teknis tidak valid.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF v_company.status NOT IN ('UNDER_REVIEW', 'SUBMITTED') THEN
    RAISE EXCEPTION 'Status % tidak dapat dievaluasi secara teknis.', v_company.status;
  END IF;

  INSERT INTO public.contractor_reviews (
    company_id, review_stage, reviewer_id, reviewer_role, decision, score, criteria_scores, notes
  )
  VALUES (
    p_company_id, 'TECHNICAL', v_uid, v_role, p_decision, p_score, COALESCE(p_criteria_scores, '{}'::jsonb), NULLIF(trim(p_notes), '')
  );

  IF p_decision = 'PASSED' THEN
    v_next_step := GREATEST(v_company.current_step, 6);
    IF v_company.financial_evaluated_at IS NOT NULL THEN
      v_new_status := 'PENDING_APPROVAL';
      v_next_step := 7;
    ELSE
      v_new_status := 'UNDER_REVIEW';
    END IF;
  ELSIF p_decision = 'REVISION_REQUIRED' THEN
    v_new_status := 'REVISION_REQUIRED';
    v_next_step := 3;
  ELSE
    v_new_status := 'REJECTED';
    v_next_step := v_company.current_step;
  END IF;

  UPDATE public.contractor_companies
  SET
    status = v_new_status,
    current_step = v_next_step,
    profile_locked = (v_new_status <> 'REVISION_REQUIRED'),
    technical_evaluated_at = CASE WHEN p_decision = 'PASSED' THEN now() ELSE technical_evaluated_at END,
    rejection_reason = CASE WHEN p_decision = 'REJECTED' THEN p_notes ELSE rejection_reason END,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes, metadata
  )
  VALUES (
    p_company_id, 'UNDER_REVIEW', v_new_status, 'TECHNICAL_EVALUATION', v_uid, v_role, true,
    COALESCE(NULLIF(trim(p_notes), ''), format('Evaluasi teknis selesai dengan keputusan %s.', p_decision)),
    jsonb_build_object('score', p_score)
  );

  IF v_new_status = 'PENDING_APPROVAL' THEN
    PERFORM public.fgi_notify_admins(
      ARRAY['APPROVER', 'SUPER_ADMIN'],
      p_company_id,
      'PENDING_APPROVAL',
      'Menunggu Persetujuan Akhir',
      format('%s telah menyelesaikan evaluasi teknis dan keuangan.', v_company.company_name)
    );
  END IF;

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. submit_financial_evaluation()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_financial_evaluation(
  p_company_id uuid,
  p_score numeric,
  p_risk_level text DEFAULT 'LOW',
  p_criteria_scores jsonb DEFAULT '{}'::jsonb,
  p_decision text DEFAULT 'PASSED',
  p_notes text DEFAULT NULL
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_new_status text;
  v_next_step integer;
BEGIN
  IF v_role NOT IN ('FINANCE_REVIEWER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Finance Reviewer yang dapat melakukan evaluasi keuangan.';
  END IF;

  IF p_score < 0 OR p_score > 100 THEN
    RAISE EXCEPTION 'Skor evaluasi keuangan harus berada antara 0 dan 100.';
  END IF;

  IF p_risk_level NOT IN ('LOW', 'MEDIUM', 'HIGH') THEN
    RAISE EXCEPTION 'Tingkat risiko harus LOW, MEDIUM, atau HIGH.';
  END IF;

  IF p_decision NOT IN ('PASSED', 'REVISION_REQUIRED', 'REJECTED') THEN
    RAISE EXCEPTION 'Keputusan evaluasi keuangan tidak valid.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF v_company.status NOT IN ('UNDER_REVIEW', 'SUBMITTED') THEN
    RAISE EXCEPTION 'Status % tidak dapat dievaluasi secara finansial.', v_company.status;
  END IF;

  INSERT INTO public.contractor_reviews (
    company_id, review_stage, reviewer_id, reviewer_role, decision, score, risk_level, criteria_scores, notes
  )
  VALUES (
    p_company_id, 'FINANCIAL', v_uid, v_role, p_decision, p_score, p_risk_level, COALESCE(p_criteria_scores, '{}'::jsonb), NULLIF(trim(p_notes), '')
  );

  IF p_decision = 'PASSED' THEN
    v_next_step := GREATEST(v_company.current_step, 7);
    IF v_company.technical_evaluated_at IS NOT NULL THEN
      v_new_status := 'PENDING_APPROVAL';
    ELSE
      v_new_status := 'UNDER_REVIEW';
    END IF;
  ELSIF p_decision = 'REVISION_REQUIRED' THEN
    v_new_status := 'REVISION_REQUIRED';
    v_next_step := 3;
  ELSE
    v_new_status := 'REJECTED';
    v_next_step := v_company.current_step;
  END IF;

  UPDATE public.contractor_companies
  SET
    status = v_new_status,
    current_step = v_next_step,
    profile_locked = (v_new_status <> 'REVISION_REQUIRED'),
    financial_evaluated_at = CASE WHEN p_decision = 'PASSED' THEN now() ELSE financial_evaluated_at END,
    rejection_reason = CASE WHEN p_decision = 'REJECTED' THEN p_notes ELSE rejection_reason END,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes, metadata
  )
  VALUES (
    p_company_id, 'UNDER_REVIEW', v_new_status, 'FINANCIAL_EVALUATION', v_uid, v_role, true,
    COALESCE(NULLIF(trim(p_notes), ''), format('Evaluasi keuangan selesai dengan keputusan %s.', p_decision)),
    jsonb_build_object('risk_level', p_risk_level)
  );

  IF v_new_status = 'PENDING_APPROVAL' THEN
    PERFORM public.fgi_notify_admins(
      ARRAY['APPROVER', 'SUPER_ADMIN'],
      p_company_id,
      'PENDING_APPROVAL',
      'Menunggu Persetujuan Akhir',
      format('%s telah menyelesaikan evaluasi teknis dan keuangan.', v_company.company_name)
    );
  END IF;

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. request_contractor_revision()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_contractor_revision(
  p_company_id uuid,
  p_notes text
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_prev_status text;
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Internal FGI role required';
  END IF;

  IF NULLIF(trim(p_notes), '') IS NULL THEN
    RAISE EXCEPTION 'Catatan revisi wajib diisi.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  v_prev_status := v_company.status;

  UPDATE public.contractor_companies
  SET
    status = 'REVISION_REQUIRED',
    profile_locked = false,
    current_step = 3,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes
  )
  VALUES (
    p_company_id, v_prev_status, 'REVISION_REQUIRED', 'REQUEST_REVISION', v_uid, v_role, false, trim(p_notes)
  );

  PERFORM public.fgi_notify_company(
    p_company_id,
    'DOCUMENT_REVISION_REQUIRED',
    'Permintaan Revisi Pendaftaran',
    trim(p_notes)
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. approve_contractor()
-- Segregation of duties: Approver cannot approve if they personally evaluated it
-- (unless SUPER_ADMIN override). Validates all required docs VERIFIED and generates
-- atomic unique FGI-CTR-YYYY-00001 registration number.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_contractor(
  p_company_id uuid,
  p_validity_months integer DEFAULT 24,
  p_notes text DEFAULT NULL
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_required_docs text[];
  v_unverified text[];
  v_self_eval_count integer;
  v_reg_number text;
BEGIN
  IF v_role NOT IN ('APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Approver atau Super Admin yang dapat menyetujui kontraktor.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  IF v_company.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Hanya pendaftaran berstatus PENDING_APPROVAL yang dapat disetujui (status saat ini: %).', v_company.status;
  END IF;

  IF v_company.administrative_reviewed_at IS NULL
    OR v_company.technical_evaluated_at IS NULL
    OR v_company.financial_evaluated_at IS NULL THEN
    RAISE EXCEPTION 'Tahapan pemeriksaan administrasi, evaluasi teknis, dan evaluasi keuangan harus selesai sebelum persetujuan akhir.';
  END IF;

  -- Segregation of Duties check
  IF v_role <> 'SUPER_ADMIN' THEN
    SELECT COUNT(*) INTO v_self_eval_count
    FROM public.contractor_reviews r
    WHERE r.company_id = p_company_id
      AND r.reviewer_id = v_uid
      AND r.review_stage IN ('ADMINISTRATIVE', 'TECHNICAL', 'FINANCIAL');

    IF v_self_eval_count > 0 THEN
      RAISE EXCEPTION 'Segregation of Duties: Approver tidak dapat menyetujui evaluasi yang dilakukan oleh dirinya sendiri.';
    END IF;
  END IF;

  -- Verify all required docs are VERIFIED
  SELECT cat.required_document_types INTO v_required_docs
  FROM public.contractor_categories cat
  WHERE cat.id = v_company.category_id;

  SELECT ARRAY(
    SELECT req
    FROM unnest(COALESCE(v_required_docs, ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP']::text[])) AS req
    WHERE NOT EXISTS (
      SELECT 1 FROM public.contractor_documents d
      WHERE d.company_id = p_company_id
        AND d.is_current = true
        AND d.document_type = req
        AND d.verification_status = 'VERIFIED'
    )
  ) INTO v_unverified;

  IF array_length(v_unverified, 1) > 0 THEN
    RAISE EXCEPTION 'Dokumen wajib berikut belum berstatus VERIFIED: %', array_to_string(v_unverified, ', ');
  END IF;

  v_reg_number := COALESCE(v_company.registration_number, public.fgi_next_number('REGISTRATION'));

  UPDATE public.contractor_companies
  SET
    registration_number = v_reg_number,
    status = 'APPROVED',
    current_step = 9,
    profile_locked = true,
    approved_at = now(),
    approved_by = v_uid,
    valid_until = (CURRENT_DATE + make_interval(months => LEAST(GREATEST(COALESCE(p_validity_months, 24), 6), 60)))::date,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_reviews (
    company_id, review_stage, reviewer_id, reviewer_role, decision, notes
  )
  VALUES (
    p_company_id, 'FINAL_APPROVAL', v_uid, v_role, 'APPROVED', NULLIF(trim(p_notes), '')
  );

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes, metadata
  )
  VALUES (
    p_company_id, 'PENDING_APPROVAL', 'APPROVED', 'FINAL_APPROVAL', v_uid, v_role, false,
    COALESCE(NULLIF(trim(p_notes), ''), format('Kontraktor disetujui dengan nomor registrasi %s.', v_reg_number)),
    jsonb_build_object('registration_number', v_reg_number, 'valid_until', v_company.valid_until)
  );

  PERFORM public.fgi_notify_company(
    p_company_id,
    'REGISTRATION_APPROVED',
    'Selamat — Kontraktor Disetujui',
    format('Perusahaan Anda telah terverifikasi dengan nomor registrasi %s dan berlaku hingga %s.', v_reg_number, v_company.valid_until)
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. reject_contractor()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_contractor(
  p_company_id uuid,
  p_reason text
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_prev_status text;
BEGIN
  IF v_role NOT IN ('APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Approver atau Super Admin yang dapat menolak pendaftaran.';
  END IF;

  IF NULLIF(trim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan penolakan wajib diisi.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  v_prev_status := v_company.status;

  UPDATE public.contractor_companies
  SET
    status = 'REJECTED',
    rejection_reason = trim(p_reason),
    profile_locked = true,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_reviews (
    company_id, review_stage, reviewer_id, reviewer_role, decision, notes
  )
  VALUES (
    p_company_id, 'FINAL_APPROVAL', v_uid, v_role, 'REJECTED', trim(p_reason)
  );

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes
  )
  VALUES (
    p_company_id, v_prev_status, 'REJECTED', 'FINAL_REJECTION', v_uid, v_role, false, trim(p_reason)
  );

  PERFORM public.fgi_notify_company(
    p_company_id,
    'REGISTRATION_REJECTED',
    'Pendaftaran Tidak Disetujui',
    format('Pendaftaran perusahaan Anda belum dapat disetujui. Alasan: %s', trim(p_reason))
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. suspend_contractor()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.suspend_contractor(
  p_company_id uuid,
  p_reason text
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_company public.contractor_companies;
  v_prev_status text;
BEGIN
  IF v_role NOT IN ('APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Approver atau Super Admin yang dapat menangguhkan kontraktor.';
  END IF;

  IF NULLIF(trim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan penangguhan wajib diisi.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  v_prev_status := v_company.status;

  UPDATE public.contractor_companies
  SET
    status = 'SUSPENDED',
    suspension_reason = trim(p_reason),
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes
  )
  VALUES (
    p_company_id, v_prev_status, 'SUSPENDED', 'SUSPEND_CONTRACTOR', v_uid, v_role, false, trim(p_reason)
  );

  PERFORM public.fgi_notify_company(
    p_company_id,
    'REGISTRATION_SUSPENDED',
    'Status Kontraktor Ditangguhkan',
    format('Status keanggotaan vendor Anda ditangguhkan sementara. Alasan: %s', trim(p_reason))
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- 14. renew_contractor_registration()
-- Re-opens an EXPIRED or APPROVED (near expiry) registration for renewal review.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.renew_contractor_registration(
  p_company_id uuid
)
RETURNS public.contractor_companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_company public.contractor_companies;
  v_prev_status text;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.fgi_is_company_member(p_company_id, v_uid)
    OR public.fgi_has_admin_role(ARRAY['APPROVER', 'SUPER_ADMIN'], v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized to renew registration';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id FOR UPDATE;
  IF v_company.status NOT IN ('EXPIRED', 'APPROVED') THEN
    RAISE EXCEPTION 'Perpanjangan hanya tersedia untuk kontraktor berstatus APPROVED atau EXPIRED.';
  END IF;

  v_prev_status := v_company.status;

  UPDATE public.contractor_companies
  SET
    status = 'REVISION_REQUIRED',
    profile_locked = false,
    current_step = 3,
    updated_by = v_uid
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  INSERT INTO public.contractor_status_history (
    company_id, previous_status, new_status, action, actor_id, actor_role, is_internal_only, notes
  )
  VALUES (
    p_company_id, v_prev_status, 'REVISION_REQUIRED', 'RENEWAL_INITIATED', v_uid,
    COALESCE(public.fgi_get_admin_role(v_uid), 'CONTRACTOR_OWNER'),
    false,
    'Proses pembaruan / perpanjangan registrasi dimulai. Perbarui dokumen kedaluwarsa lalu ajukan kembali.'
  );

  RETURN v_company;
END;
$$;

-- ----------------------------------------------------------------------------
-- Public Safe Status Lookup RPC (No NPWP / Bank / PII exposed)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_registration_status(
  p_reference_number text,
  p_pic_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NULLIF(trim(p_reference_number), '') IS NULL OR NULLIF(trim(p_pic_email), '') IS NULL THEN
    RETURN jsonb_build_object('found', false, 'message', 'Nomor referensi dan email PIC wajib diisi.');
  END IF;

  SELECT jsonb_build_object(
    'found', true,
    'company_name', c.company_name,
    'application_number', c.application_number,
    'registration_number', c.registration_number,
    'status', c.status,
    'current_step', c.current_step,
    'submitted_at', c.submitted_at,
    'approved_at', c.approved_at,
    'valid_until', c.valid_until
  )
  INTO v_result
  FROM public.contractor_companies c
  WHERE (
      upper(c.application_number) = upper(trim(p_reference_number))
      OR upper(c.registration_number) = upper(trim(p_reference_number))
    )
    AND lower(c.pic_email) = lower(trim(p_pic_email))
  LIMIT 1;

  IF v_result IS NULL THEN
    RETURN jsonb_build_object('found', false, 'message', 'Data pendaftaran tidak ditemukan untuk kombinasi nomor referensi dan email tersebut.');
  END IF;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- Admin Dashboard Aggregated Summary RPC (Real Live Database Metrics)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_metrics()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := public.fgi_get_admin_role(auth.uid());
  v_result jsonb;
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Internal FGI role required';
  END IF;

  SELECT jsonb_build_object(
    'total_contractors', COUNT(*),
    'new_registrations', COUNT(*) FILTER (WHERE submitted_at >= (now() - interval '30 days')),
    'awaiting_verification', COUNT(*) FILTER (WHERE status = 'SUBMITTED'),
    'under_evaluation', COUNT(*) FILTER (WHERE status = 'UNDER_REVIEW'),
    'revision_required', COUNT(*) FILTER (WHERE status = 'REVISION_REQUIRED'),
    'pending_approval', COUNT(*) FILTER (WHERE status = 'PENDING_APPROVAL'),
    'verified_approved', COUNT(*) FILTER (WHERE status = 'APPROVED'),
    'rejected', COUNT(*) FILTER (WHERE status = 'REJECTED'),
    'suspended', COUNT(*) FILTER (WHERE status = 'SUSPENDED'),
    'expired', COUNT(*) FILTER (WHERE status = 'EXPIRED'),
    'expiring_documents', (
      SELECT COUNT(*)
      FROM public.contractor_documents d
      WHERE d.is_current = true
        AND d.expiry_date IS NOT NULL
        AND d.expiry_date <= (CURRENT_DATE + interval '30 days')
    )
  )
  INTO v_result
  FROM public.contractor_companies;

  RETURN v_result;
END;
$$;

-- Grant explicit execute privileges
REVOKE ALL ON FUNCTION public.register_contractor(text, text, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_company_profile(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upload_contractor_document(uuid, text, text, text, text, bigint, text, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_contractor_registration(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_contractor_document(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_document_revision(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_administrative_review(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_technical_evaluation(uuid, numeric, jsonb, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_financial_evaluation(uuid, numeric, text, jsonb, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_contractor_revision(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_contractor(uuid, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_contractor(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.suspend_contractor(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.renew_contractor_registration(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_admin_dashboard_metrics() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.register_contractor(text, text, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_company_profile(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upload_contractor_document(uuid, text, text, text, text, bigint, text, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_contractor_registration(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_contractor_document(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_document_revision(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_administrative_review(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_technical_evaluation(uuid, numeric, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_financial_evaluation(uuid, numeric, text, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_contractor_revision(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_contractor(uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_contractor(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_contractor(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.renew_contractor_registration(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_metrics() TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_registration_status(text, text) TO anon, authenticated;
