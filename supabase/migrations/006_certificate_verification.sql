-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: OFFICIAL CERTIFICATE & QR VERIFICATION
-- Migration 006: contractor_certificates (Idempotent & Additive)
-- Provides tamper-evident, server-issued certificate records with unguessable
-- QR verification tokens, SHA-256 integrity fingerprints, live status checks,
-- and strict zero-leakage public verification.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Allow CERTIFICATE counter inside contractor_registration_counters
ALTER TABLE public.contractor_registration_counters
  DROP CONSTRAINT IF EXISTS contractor_registration_counters_counter_type_check;

ALTER TABLE public.contractor_registration_counters
  ADD CONSTRAINT contractor_registration_counters_counter_type_check
  CHECK (counter_type IN ('APPLICATION', 'REGISTRATION', 'TENDER', 'CERTIFICATE'));

-- Atomic certificate number generator (CERT-FGI-YYYY-00001)
CREATE OR REPLACE FUNCTION public.fgi_next_certificate_number()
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
  VALUES ('CERTIFICATE', v_year, 1, now())
  ON CONFLICT (counter_type, counter_year)
  DO UPDATE SET
    last_number = public.contractor_registration_counters.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_seq;

  RETURN format('CERT-FGI-%s-%s', v_year, LPAD(v_seq::text, 5, '0'));
END;
$$;

REVOKE ALL ON FUNCTION public.fgi_next_certificate_number() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Table: contractor_certificates
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  certificate_number text NOT NULL UNIQUE,
  registration_number text NOT NULL,
  verification_token text NOT NULL UNIQUE,
  verification_code text NOT NULL UNIQUE,
  sha256_fingerprint text NOT NULL,
  company_name_snapshot text NOT NULL,
  legal_entity_snapshot text NOT NULL,
  category_name_snapshot text NOT NULL,
  scope_names_snapshot text[] NOT NULL DEFAULT ARRAY[]::text[],
  domicile_snapshot text,
  approved_at_snapshot timestamptz,
  valid_until_snapshot date,
  is_active boolean NOT NULL DEFAULT true,
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid REFERENCES auth.users(id),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id),
  revocation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contractor_certificates_company
  ON public.contractor_certificates(company_id, is_active);

CREATE INDEX IF NOT EXISTS idx_contractor_certificates_token
  ON public.contractor_certificates(verification_token);

CREATE INDEX IF NOT EXISTS idx_contractor_certificates_code
  ON public.contractor_certificates(upper(verification_code));

DROP TRIGGER IF EXISTS trg_contractor_certificates_updated_at ON public.contractor_certificates;
CREATE TRIGGER trg_contractor_certificates_updated_at
  BEFORE UPDATE ON public.contractor_certificates
  FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at();

-- Enable strict RLS
ALTER TABLE public.contractor_certificates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "certificates_select_authorized" ON public.contractor_certificates;
CREATE POLICY "certificates_select_authorized" ON public.contractor_certificates
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    OR public.fgi_is_admin()
  );

DROP POLICY IF EXISTS "certificates_write_rpc_only" ON public.contractor_certificates;
CREATE POLICY "certificates_write_rpc_only" ON public.contractor_certificates
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- Internal helper: compute deterministic SHA-256 fingerprint for certificate integrity
CREATE OR REPLACE FUNCTION public.fgi_certificate_fingerprint(
  p_company_id uuid,
  p_registration_number text,
  p_company_name text,
  p_category_name text,
  p_approved_at timestamptz,
  p_valid_until date,
  p_verification_token text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions, pg_temp
AS $$
  SELECT encode(
    digest(
      concat_ws(
        '|',
        p_company_id::text,
        COALESCE(p_registration_number, ''),
        COALESCE(p_company_name, ''),
        COALESCE(p_category_name, ''),
        COALESCE(to_char(p_approved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ''),
        COALESCE(p_valid_until::text, ''),
        COALESCE(p_verification_token, '')
      ),
      'sha256'
    ),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.fgi_certificate_fingerprint(uuid, text, text, text, timestamptz, date, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC: issue_or_get_contractor_certificate(p_company_id)
-- Authenticated owning company member OR internal FGI admin only.
-- Strictly requires company status = APPROVED and valid_until not expired.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_or_get_contractor_certificate(p_company_id uuid)
RETURNS public.contractor_certificates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_is_member boolean := public.fgi_is_company_member(p_company_id, v_uid);
  v_company public.contractor_companies;
  v_category_name text;
  v_scope_names text[];
  v_domicile text;
  v_existing public.contractor_certificates;
  v_token text;
  v_code text;
  v_fingerprint text;
  v_cert public.contractor_certificates;
  v_attempts integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF NOT v_is_member AND (v_role IS NULL OR v_role NOT IN ('PROCUREMENT', 'APPROVER', 'SUPER_ADMIN')) THEN
    RAISE EXCEPTION 'Anda tidak memiliki izin mengakses sertifikat perusahaan ini.';
  END IF;

  SELECT * INTO v_company FROM public.contractor_companies WHERE id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data perusahaan tidak ditemukan.';
  END IF;

  IF v_company.status <> 'APPROVED' OR v_company.registration_number IS NULL THEN
    RAISE EXCEPTION 'Sertifikat resmi hanya diterbitkan untuk kontraktor berstatus Disetujui.';
  END IF;

  IF v_company.valid_until IS NOT NULL AND v_company.valid_until < CURRENT_DATE THEN
    RAISE EXCEPTION 'Masa berlaku registrasi telah berakhir. Ajukan perpanjangan terlebih dahulu.';
  END IF;

  SELECT name INTO v_category_name
  FROM public.contractor_categories
  WHERE id = v_company.category_id;
  v_category_name := COALESCE(v_category_name, 'Umum');

  SELECT COALESCE(array_agg(s.name ORDER BY s.sort_order, s.name), ARRAY[]::text[])
  INTO v_scope_names
  FROM public.contractor_company_scopes cs
  JOIN public.contractor_scopes s ON s.id = cs.scope_id
  WHERE cs.company_id = p_company_id;

  v_domicile := NULLIF(
    trim(concat_ws(', ', NULLIF(trim(v_company.city), ''), NULLIF(trim(v_company.province), ''))),
    ''
  );

  -- Reuse existing active certificate if key snapshot matches current DB state
  SELECT * INTO v_existing
  FROM public.contractor_certificates
  WHERE company_id = p_company_id
    AND is_active = true
    AND revoked_at IS NULL
  ORDER BY issued_at DESC
  LIMIT 1;

  IF FOUND
     AND v_existing.registration_number = v_company.registration_number
     AND v_existing.company_name_snapshot = v_company.company_name
     AND v_existing.category_name_snapshot = v_category_name
     AND v_existing.valid_until_snapshot IS NOT DISTINCT FROM v_company.valid_until
     AND v_existing.scope_names_snapshot = v_scope_names
  THEN
    RETURN v_existing;
  END IF;

  -- Deactivate any superseded active certificate before minting a new one
  UPDATE public.contractor_certificates
  SET is_active = false, updated_at = now()
  WHERE company_id = p_company_id AND is_active = true;

  -- Generate unguessable 192-bit token & collision-free short human-readable code
  v_token := encode(gen_random_bytes(24), 'hex');
  LOOP
    v_attempts := v_attempts + 1;
    v_code := format(
      'FGI-%s-%s',
      upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 4)),
      upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 4))
    );
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.contractor_certificates WHERE upper(verification_code) = v_code
    ) OR v_attempts >= 10;
  END LOOP;

  v_fingerprint := public.fgi_certificate_fingerprint(
    v_company.id,
    v_company.registration_number,
    v_company.company_name,
    v_category_name,
    v_company.approved_at,
    v_company.valid_until,
    v_token
  );

  INSERT INTO public.contractor_certificates (
    company_id,
    certificate_number,
    registration_number,
    verification_token,
    verification_code,
    sha256_fingerprint,
    company_name_snapshot,
    legal_entity_snapshot,
    category_name_snapshot,
    scope_names_snapshot,
    domicile_snapshot,
    approved_at_snapshot,
    valid_until_snapshot,
    is_active,
    issued_at,
    issued_by
  )
  VALUES (
    v_company.id,
    public.fgi_next_certificate_number(),
    v_company.registration_number,
    v_token,
    v_code,
    v_fingerprint,
    v_company.company_name,
    v_company.legal_entity_type,
    v_category_name,
    v_scope_names,
    v_domicile,
    v_company.approved_at,
    v_company.valid_until,
    true,
    now(),
    v_uid
  )
  RETURNING * INTO v_cert;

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
    'CERTIFICATE_ISSUED',
    v_uid,
    COALESCE(v_role, 'CONTRACTOR'),
    false,
    format('Sertifikat resmi %s diterbitkan dengan kode verifikasi %s.', v_cert.certificate_number, v_cert.verification_code),
    jsonb_build_object(
      'certificate_number', v_cert.certificate_number,
      'verification_code', v_cert.verification_code
    )
  );

  RETURN v_cert;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: revoke_contractor_certificate(p_certificate_id, p_reason)
-- Approver or Super Admin only.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_contractor_certificate(
  p_certificate_id uuid,
  p_reason text
)
RETURNS public.contractor_certificates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.fgi_get_admin_role(v_uid);
  v_cert public.contractor_certificates;
BEGIN
  IF v_role NOT IN ('APPROVER', 'SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Hanya Approver atau Super Admin yang dapat mencabut sertifikat.';
  END IF;

  IF NULLIF(trim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan pencabutan sertifikat wajib diisi.';
  END IF;

  UPDATE public.contractor_certificates
  SET
    is_active = false,
    revoked_at = now(),
    revoked_by = v_uid,
    revocation_reason = trim(p_reason),
    updated_at = now()
  WHERE id = p_certificate_id
  RETURNING * INTO v_cert;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sertifikat tidak ditemukan.';
  END IF;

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
    v_cert.company_id,
    'APPROVED',
    'APPROVED',
    'CERTIFICATE_REVOKED',
    v_uid,
    v_role,
    false,
    format('Sertifikat %s dicabut: %s', v_cert.certificate_number, trim(p_reason)),
    jsonb_build_object(
      'certificate_number', v_cert.certificate_number,
      'reason', trim(p_reason)
    )
  );

  RETURN v_cert;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC: verify_contractor_certificate(p_lookup)
-- Public QR / verification-code endpoint (anon + authenticated).
-- NEVER exposes NPWP, NIB, address, director name, PIC email/phone, or financials.
-- Checks live company status AND SHA-256 fingerprint integrity in real time.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_contractor_certificate(p_lookup text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean text := trim(COALESCE(p_lookup, ''));
  v_cert public.contractor_certificates;
  v_company public.contractor_companies;
  v_expected_fp text;
  v_integrity_ok boolean;
  v_verdict text;
  v_valid boolean := false;
BEGIN
  IF length(v_clean) < 8 THEN
    RETURN jsonb_build_object(
      'found', false,
      'valid', false,
      'verification_status', 'INVALID',
      'message', 'Kode atau token verifikasi tidak valid.'
    );
  END IF;

  SELECT * INTO v_cert
  FROM public.contractor_certificates
  WHERE verification_token = v_clean
     OR upper(verification_code) = upper(v_clean)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'found', false,
      'valid', false,
      'verification_status', 'INVALID',
      'message', 'Sertifikat tidak ditemukan dalam basis data resmi PT Foresyndo Global Indonesia.'
    );
  END IF;

  SELECT * INTO v_company
  FROM public.contractor_companies
  WHERE id = v_cert.company_id;

  v_expected_fp := public.fgi_certificate_fingerprint(
    v_cert.company_id,
    v_cert.registration_number,
    v_cert.company_name_snapshot,
    v_cert.category_name_snapshot,
    v_cert.approved_at_snapshot,
    v_cert.valid_until_snapshot,
    v_cert.verification_token
  );
  v_integrity_ok := (v_expected_fp = v_cert.sha256_fingerprint);

  IF v_cert.revoked_at IS NOT NULL THEN
    v_verdict := 'REVOKED';
  ELSIF NOT v_cert.is_active THEN
    v_verdict := 'SUPERSEDED';
  ELSIF NOT v_integrity_ok THEN
    v_verdict := 'INVALID';
  ELSIF v_company.status = 'SUSPENDED' THEN
    v_verdict := 'SUSPENDED';
  ELSIF v_company.status <> 'APPROVED' THEN
    v_verdict := 'REVOKED';
  ELSIF v_company.valid_until IS NOT NULL AND v_company.valid_until < CURRENT_DATE THEN
    v_verdict := 'EXPIRED';
  ELSIF v_cert.valid_until_snapshot IS NOT NULL AND v_cert.valid_until_snapshot < CURRENT_DATE THEN
    v_verdict := 'EXPIRED';
  ELSE
    v_verdict := 'VALID';
    v_valid := true;
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'valid', v_valid,
    'verification_status', v_verdict,
    'integrity_match', v_integrity_ok,
    'certificate_number', v_cert.certificate_number,
    'registration_number', v_cert.registration_number,
    'verification_code', v_cert.verification_code,
    'company_name', v_cert.company_name_snapshot,
    'legal_entity_type', v_cert.legal_entity_snapshot,
    'category_name', v_cert.category_name_snapshot,
    'scope_names', v_cert.scope_names_snapshot,
    'domicile', v_cert.domicile_snapshot,
    'approved_at', v_cert.approved_at_snapshot,
    'valid_until', COALESCE(v_company.valid_until, v_cert.valid_until_snapshot),
    'issued_at', v_cert.issued_at,
    'revoked_at', v_cert.revoked_at,
    'revocation_reason', v_cert.revocation_reason,
    'company_status', v_company.status,
    'sha256_fingerprint_short', upper(substr(v_cert.sha256_fingerprint, 1, 16)),
    'verified_at', now()
  );
END;
$$;

-- Explicit grants
REVOKE ALL ON FUNCTION public.issue_or_get_contractor_certificate(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_contractor_certificate(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_contractor_certificate(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.issue_or_get_contractor_certificate(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_contractor_certificate(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_contractor_certificate(text) TO anon, authenticated;
