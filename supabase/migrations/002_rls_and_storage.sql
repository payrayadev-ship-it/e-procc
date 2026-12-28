-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: CONTRACTOR REGISTRATION & VERIFICATION
-- Migration 002: Security Helpers, Row Level Security (RLS) & Private Storage
-- Zero permissive USING(true) policies on sensitive tables.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECURITY DEFINER helper functions (safe search_path)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fgi_get_admin_role(p_user_id uuid DEFAULT auth.uid())
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT ca.role
  FROM public.contractor_admins ca
  WHERE ca.user_id = p_user_id
    AND ca.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fgi_is_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_admins ca
    WHERE ca.user_id = p_user_id
      AND ca.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.fgi_has_admin_role(p_roles text[], p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_admins ca
    WHERE ca.user_id = p_user_id
      AND ca.is_active = true
      AND ca.role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.fgi_is_company_member(p_company_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_company_members m
    WHERE m.company_id = p_company_id
      AND m.user_id = p_user_id
      AND m.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.fgi_is_company_owner(p_company_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.contractor_company_members m
    WHERE m.company_id = p_company_id
      AND m.user_id = p_user_id
      AND m.member_role = 'CONTRACTOR_OWNER'
      AND m.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.fgi_can_view_financial(p_company_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.fgi_is_company_member(p_company_id, p_user_id)
    OR public.fgi_has_admin_role(ARRAY['FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'], p_user_id);
$$;

-- Revoke broad public execute on security helpers, allow authenticated
REVOKE ALL ON FUNCTION public.fgi_get_admin_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fgi_is_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fgi_has_admin_role(text[], uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fgi_is_company_member(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fgi_is_company_owner(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fgi_can_view_financial(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fgi_get_admin_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fgi_is_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fgi_has_admin_role(text[], uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fgi_is_company_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fgi_is_company_owner(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fgi_can_view_financial(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL contractor tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.contractor_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_financial_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_company_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_company_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_personnel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_registration_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contractor_evaluation_settings ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Reference Tables: contractor_categories & contractor_scopes
-- Public read of active reference lists only; SUPER_ADMIN manages writes.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "categories_read_active" ON public.contractor_categories;
CREATE POLICY "categories_read_active" ON public.contractor_categories
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

DROP POLICY IF EXISTS "categories_admin_write" ON public.contractor_categories;
CREATE POLICY "categories_admin_write" ON public.contractor_categories
  FOR ALL TO authenticated
  USING (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']))
  WITH CHECK (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

DROP POLICY IF EXISTS "scopes_read_active" ON public.contractor_scopes;
CREATE POLICY "scopes_read_active" ON public.contractor_scopes
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

DROP POLICY IF EXISTS "scopes_admin_write" ON public.contractor_scopes;
CREATE POLICY "scopes_admin_write" ON public.contractor_scopes
  FOR ALL TO authenticated
  USING (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']))
  WITH CHECK (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

-- ----------------------------------------------------------------------------
-- contractor_companies
-- Direct INSERT/UPDATE/DELETE restricted — status transitions MUST go through RPC.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "companies_select_own_or_admin" ON public.contractor_companies;
CREATE POLICY "companies_select_own_or_admin" ON public.contractor_companies
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_company_member(id)
    OR public.fgi_is_admin()
  );

-- No direct client UPDATE on status/approval fields; updates happen via RPC.
DROP POLICY IF EXISTS "companies_super_admin_update" ON public.contractor_companies;
CREATE POLICY "companies_super_admin_update" ON public.contractor_companies
  FOR UPDATE TO authenticated
  USING (false)
  WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- contractor_financial_profiles
-- Strictly isolated: Company members + FINANCE_REVIEWER + APPROVER + SUPER_ADMIN.
-- PROCUREMENT and TECHNICAL_REVIEWER are explicitly DENIED.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "financial_select_authorized" ON public.contractor_financial_profiles;
CREATE POLICY "financial_select_authorized" ON public.contractor_financial_profiles
  FOR SELECT TO authenticated
  USING (public.fgi_can_view_financial(company_id));

DROP POLICY IF EXISTS "financial_insert_own_draft" ON public.contractor_financial_profiles;
CREATE POLICY "financial_insert_own_draft" ON public.contractor_financial_profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

DROP POLICY IF EXISTS "financial_update_own_draft" ON public.contractor_financial_profiles;
CREATE POLICY "financial_update_own_draft" ON public.contractor_financial_profiles
  FOR UPDATE TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

-- ----------------------------------------------------------------------------
-- contractor_company_scopes
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "company_scopes_select" ON public.contractor_company_scopes;
CREATE POLICY "company_scopes_select" ON public.contractor_company_scopes
  FOR SELECT TO authenticated
  USING (public.fgi_is_company_member(company_id) OR public.fgi_is_admin());

DROP POLICY IF EXISTS "company_scopes_manage_draft" ON public.contractor_company_scopes;
CREATE POLICY "company_scopes_manage_draft" ON public.contractor_company_scopes
  FOR ALL TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

-- ----------------------------------------------------------------------------
-- contractor_company_members
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "company_members_select" ON public.contractor_company_members;
CREATE POLICY "company_members_select" ON public.contractor_company_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.fgi_is_company_owner(company_id)
    OR public.fgi_is_admin()
  );

DROP POLICY IF EXISTS "company_members_owner_insert" ON public.contractor_company_members;
CREATE POLICY "company_members_owner_insert" ON public.contractor_company_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.fgi_is_company_owner(company_id)
    AND member_role = 'CONTRACTOR_STAFF'
  );

DROP POLICY IF EXISTS "company_members_owner_delete" ON public.contractor_company_members;
CREATE POLICY "company_members_owner_delete" ON public.contractor_company_members
  FOR DELETE TO authenticated
  USING (
    public.fgi_is_company_owner(company_id)
    AND member_role = 'CONTRACTOR_STAFF'
  );

-- ----------------------------------------------------------------------------
-- contractor_admins (Internal Users)
-- Only self-read or SUPER_ADMIN read; only SUPER_ADMIN writes.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "admins_select_self_or_super" ON public.contractor_admins;
CREATE POLICY "admins_select_self_or_super" ON public.contractor_admins
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.fgi_has_admin_role(ARRAY['SUPER_ADMIN', 'APPROVER'])
  );

DROP POLICY IF EXISTS "admins_manage_super_only" ON public.contractor_admins;
CREATE POLICY "admins_manage_super_only" ON public.contractor_admins
  FOR ALL TO authenticated
  USING (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']))
  WITH CHECK (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

-- ----------------------------------------------------------------------------
-- contractor_documents
-- Financial documents (LAPORAN_KEUANGAN, REFERENSI_BANK) restricted from
-- PROCUREMENT and TECHNICAL_REVIEWER at RLS level!
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "documents_select_authorized" ON public.contractor_documents;
CREATE POLICY "documents_select_authorized" ON public.contractor_documents
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    OR (
      document_type IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK')
      AND public.fgi_has_admin_role(ARRAY['FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'])
    )
    OR (
      document_type NOT IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK')
      AND public.fgi_is_admin()
    )
  );

DROP POLICY IF EXISTS "documents_delete_own_draft" ON public.contractor_documents;
CREATE POLICY "documents_delete_own_draft" ON public.contractor_documents
  FOR DELETE TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND verification_status IN ('PENDING', 'REVISION_REQUIRED')
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

-- Direct INSERT/UPDATE restricted to RPC upload_contractor_document / verify_contractor_document.

-- ----------------------------------------------------------------------------
-- contractor_reviews (Internal ONLY — contractors CANNOT read)
-- Stage-based least privilege!
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reviews_select_internal" ON public.contractor_reviews;
CREATE POLICY "reviews_select_internal" ON public.contractor_reviews
  FOR SELECT TO authenticated
  USING (
    public.fgi_has_admin_role(ARRAY['APPROVER', 'SUPER_ADMIN'])
    OR (
      review_stage = 'ADMINISTRATIVE'
      AND public.fgi_has_admin_role(ARRAY['PROCUREMENT'])
    )
    OR (
      review_stage = 'TECHNICAL'
      AND public.fgi_has_admin_role(ARRAY['TECHNICAL_REVIEWER'])
    )
    OR (
      review_stage = 'FINANCIAL'
      AND public.fgi_has_admin_role(ARRAY['FINANCE_REVIEWER'])
    )
  );

-- ----------------------------------------------------------------------------
-- contractor_status_history (Audit Trail)
-- Contractors see only non-internal history for their own company.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "history_select_authorized" ON public.contractor_status_history;
CREATE POLICY "history_select_authorized" ON public.contractor_status_history
  FOR SELECT TO authenticated
  USING (
    public.fgi_is_admin()
    OR (
      public.fgi_is_company_member(company_id)
      AND is_internal_only = false
    )
  );

-- ----------------------------------------------------------------------------
-- contractor_experiences, contractor_equipment, contractor_personnel
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "experiences_select" ON public.contractor_experiences;
CREATE POLICY "experiences_select" ON public.contractor_experiences
  FOR SELECT TO authenticated
  USING (public.fgi_is_company_member(company_id) OR public.fgi_is_admin());

DROP POLICY IF EXISTS "experiences_write_draft" ON public.contractor_experiences;
CREATE POLICY "experiences_write_draft" ON public.contractor_experiences
  FOR ALL TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

DROP POLICY IF EXISTS "equipment_select" ON public.contractor_equipment;
CREATE POLICY "equipment_select" ON public.contractor_equipment
  FOR SELECT TO authenticated
  USING (public.fgi_is_company_member(company_id) OR public.fgi_is_admin());

DROP POLICY IF EXISTS "equipment_write_draft" ON public.contractor_equipment;
CREATE POLICY "equipment_write_draft" ON public.contractor_equipment
  FOR ALL TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

DROP POLICY IF EXISTS "personnel_select" ON public.contractor_personnel;
CREATE POLICY "personnel_select" ON public.contractor_personnel
  FOR SELECT TO authenticated
  USING (public.fgi_is_company_member(company_id) OR public.fgi_is_admin());

DROP POLICY IF EXISTS "personnel_write_draft" ON public.contractor_personnel;
CREATE POLICY "personnel_write_draft" ON public.contractor_personnel
  FOR ALL TO authenticated
  USING (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    public.fgi_is_company_member(company_id)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = company_id AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

-- ----------------------------------------------------------------------------
-- contractor_notifications
-- Users can read and mark their own notifications read.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_select_own" ON public.contractor_notifications;
CREATE POLICY "notifications_select_own" ON public.contractor_notifications
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS "notifications_update_own_read" ON public.contractor_notifications;
CREATE POLICY "notifications_update_own_read" ON public.contractor_notifications
  FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- contractor_registration_counters (No direct client access)
-- Accessed strictly inside SECURITY DEFINER RPC functions.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "counters_deny_direct" ON public.contractor_registration_counters;
CREATE POLICY "counters_deny_direct" ON public.contractor_registration_counters
  FOR ALL TO authenticated
  USING (false)
  WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- contractor_evaluation_settings
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "eval_settings_admin_read" ON public.contractor_evaluation_settings;
CREATE POLICY "eval_settings_admin_read" ON public.contractor_evaluation_settings
  FOR SELECT TO authenticated
  USING (public.fgi_is_admin());

DROP POLICY IF EXISTS "eval_settings_super_write" ON public.contractor_evaluation_settings;
CREATE POLICY "eval_settings_super_write" ON public.contractor_evaluation_settings
  FOR ALL TO authenticated
  USING (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']))
  WITH CHECK (public.fgi_has_admin_role(ARRAY['SUPER_ADMIN']));

-- ============================================================================
-- SUPABASE STORAGE PRIVATE BUCKET: fgi-contractor-documents
-- Path structure: {company_id}/{document_type}/{filename}
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'fgi-contractor-documents',
  'fgi-contractor-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png']::text[];

DROP POLICY IF EXISTS "fgi_docs_storage_select" ON storage.objects;
CREATE POLICY "fgi_docs_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'fgi-contractor-documents'
    AND (
      public.fgi_is_company_member((storage.foldername(name))[1]::uuid)
      OR (
        (storage.foldername(name))[2] IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK')
        AND public.fgi_has_admin_role(ARRAY['FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'])
      )
      OR (
        (storage.foldername(name))[2] NOT IN ('LAPORAN_KEUANGAN', 'REFERENSI_BANK')
        AND public.fgi_is_admin()
      )
    )
  );

DROP POLICY IF EXISTS "fgi_docs_storage_insert" ON storage.objects;
CREATE POLICY "fgi_docs_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'fgi-contractor-documents'
    AND public.fgi_is_company_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = (storage.foldername(name))[1]::uuid
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );

DROP POLICY IF EXISTS "fgi_docs_storage_update" ON storage.objects;
CREATE POLICY "fgi_docs_storage_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'fgi-contractor-documents'
    AND public.fgi_is_company_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = (storage.foldername(name))[1]::uuid
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  )
  WITH CHECK (
    bucket_id = 'fgi-contractor-documents'
    AND public.fgi_is_company_member((storage.foldername(name))[1]::uuid)
  );

DROP POLICY IF EXISTS "fgi_docs_storage_delete" ON storage.objects;
CREATE POLICY "fgi_docs_storage_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'fgi-contractor-documents'
    AND public.fgi_is_company_member((storage.foldername(name))[1]::uuid)
    AND EXISTS (
      SELECT 1 FROM public.contractor_companies c
      WHERE c.id = (storage.foldername(name))[1]::uuid
        AND c.status IN ('DRAFT', 'REVISION_REQUIRED')
    )
  );
