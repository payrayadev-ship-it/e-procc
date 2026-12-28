-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: DOCUMENT EXPIRY MONITORING & REMINDERS
-- Migration 007: get_expiring_documents_report & send_document_expiry_reminder
-- Strictly idempotent & additive. Enforces financial document isolation.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- RPC: get_expiring_documents_report(p_days_ahead)
-- Internal FGI admins only. Automatically hides financial restricted documents
-- from roles other than FINANCE_REVIEWER, APPROVER, and SUPER_ADMIN.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_expiring_documents_report(
  p_days_ahead integer DEFAULT 30
)
RETURNS TABLE (
  document_id uuid,
  company_id uuid,
  company_name text,
  registration_number text,
  company_status text,
  document_type text,
  original_filename text,
  expiry_date date,
  days_remaining integer,
  is_expired boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_can_see_financial boolean;
  v_window integer := LEAST(GREATEST(COALESCE(p_days_ahead, 30), 1), 365);
BEGIN
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Hanya tim internal FGI yang dapat mengakses laporan masa berlaku dokumen.';
  END IF;

  v_can_see_financial := v_role IN ('FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN');

  RETURN QUERY
  SELECT
    d.id AS document_id,
    c.id AS company_id,
    c.company_name,
    c.registration_number,
    c.status AS company_status,
    d.document_type,
    d.original_filename,
    d.expiry_date,
    (d.expiry_date - CURRENT_DATE)::integer AS days_remaining,
    (d.expiry_date < CURRENT_DATE) AS is_expired
  FROM public.contractor_documents d
  JOIN public.contractor_companies c ON c.id = d.company_id
  WHERE d.is_current = true
    AND d.expiry_date IS NOT NULL
    AND d.expiry_date <= (CURRENT_DATE + v_window)
    AND (
      v_can_see_financial
      OR d.document_type NOT IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK')
    )
  ORDER BY d.expiry_date ASC, c.company_name ASC
  LIMIT 100;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: send_document_expiry_reminder(p_document_id)
-- Sends an official in-app expiry warning notification to owning company members.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_document_expiry_reminder(
  p_document_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_doc public.contractor_documents;
  v_company public.contractor_companies;
  v_days integer;
  v_title text;
  v_message text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('PROCUREMENT', 'FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Anda tidak memiliki kewenangan mengirim pengingat masa berlaku dokumen.';
  END IF;

  SELECT * INTO v_doc FROM public.contractor_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dokumen tidak ditemukan.';
  END IF;

  IF v_doc.expiry_date IS NULL THEN
    RAISE EXCEPTION 'Dokumen ini tidak memiliki tanggal masa berlaku.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = v_doc.company_id;
  v_days := (v_doc.expiry_date - CURRENT_DATE)::integer;

  IF v_days < 0 THEN
    v_title := format('Dokumen Kedaluwarsa: %s', replace(v_doc.document_type, '_', ' '));
    v_message := format(
      'Dokumen %s (%s) untuk %s telah melewati masa berlaku sejak %s (%s hari yang lalu). Mohon segera perbarui melalui Portal Kontraktor FGI.',
      replace(v_doc.document_type, '_', ' '),
      v_doc.original_filename,
      v_company.company_name,
      to_char(v_doc.expiry_date, 'DD Mon YYYY'),
      abs(v_days)
    );
  ELSE
    v_title := format('Pengingat Masa Berlaku Dokumen: %s', replace(v_doc.document_type, '_', ' '));
    v_message := format(
      'Dokumen %s (%s) untuk %s akan kedaluwarsa pada %s (%s hari lagi). Mohon siapkan pembaruan dokumen sebelum masa berlaku berakhir.',
      replace(v_doc.document_type, '_', ' '),
      v_doc.original_filename,
      v_company.company_name,
      to_char(v_doc.expiry_date, 'DD Mon YYYY'),
      v_days
    );
  END IF;

  PERFORM public.fgi_notify_company(
    v_company.id,
    'DOCUMENT_EXPIRING_SOON',
    v_title,
    v_message
  );

  INSERT INTO public.contractor_status_history (
    company_id,
    previous_status,
    new_status,
    action,
    actor_id,
    actor_role,
    is_internal_only,
    notes,
    metadata
  )
  VALUES (
    v_company.id,
    v_company.status,
    v_company.status,
    'EXPIRY_REMINDER_SENT',
    v_uid,
    v_role,
    false,
    format('Pengingat masa berlaku dikirim untuk dokumen %s (%s).', v_doc.document_type, to_char(v_doc.expiry_date, 'YYYY-MM-DD')),
    jsonb_build_object(
      'document_id', v_doc.id,
      'document_type', v_doc.document_type,
      'expiry_date', v_doc.expiry_date
    )
  );

  RETURN jsonb_build_object(
    'sent', true,
    'company_name', v_company.company_name,
    'document_type', v_doc.document_type,
    'days_remaining', v_days
  );
END;
$$;

-- Explicit grants
REVOKE ALL ON FUNCTION public.get_expiring_documents_report(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_document_expiry_reminder(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_expiring_documents_report(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_document_expiry_reminder(uuid) TO authenticated;
