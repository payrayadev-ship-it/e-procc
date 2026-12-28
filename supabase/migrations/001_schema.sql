-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: CONTRACTOR REGISTRATION & VERIFICATION
-- Migration 001: Core Relational Schema (Idempotent)
-- Target: Supabase PostgreSQL 15+
-- NOTE: Does NOT drop or alter any existing FGI tables.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Helper trigger function for updated_at timestamps
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fgi_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. contractor_categories (Reference)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  required_document_types text[] NOT NULL DEFAULT ARRAY[
    'AKTA_PENDIRIAN',
    'NIB',
    'NPWP',
    'SBU',
    'LAPORAN_KEUANGAN',
    'PENGALAMAN_PROYEK'
  ]::text[],
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. contractor_scopes (Reference: Work Scopes / Bidang Pekerjaan)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. contractor_companies (Primary Entity)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_number text UNIQUE,
  registration_number text UNIQUE,
  category_id uuid REFERENCES public.contractor_categories(id),
  company_name text NOT NULL,
  legal_entity_type text NOT NULL DEFAULT 'PT'
    CHECK (legal_entity_type IN ('PT', 'CV', 'Firma', 'Koperasi', 'BUMN', 'BUMD', 'PMA', 'Persekutuan Perdata')),
  nib text,
  npwp text,
  address text,
  city text,
  province text,
  postal_code text,
  website text,
  established_date date,
  director_name text,
  pic_name text NOT NULL,
  pic_position text,
  pic_email text NOT NULL,
  pic_phone text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN (
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'REVISION_REQUIRED',
      'PENDING_APPROVAL',
      'APPROVED',
      'REJECTED',
      'SUSPENDED',
      'EXPIRED'
    )),
  current_step integer NOT NULL DEFAULT 2 CHECK (current_step BETWEEN 1 AND 9),
  profile_locked boolean NOT NULL DEFAULT false,
  data_truth_confirmed boolean NOT NULL DEFAULT false,
  data_truth_confirmed_at timestamptz,
  submitted_at timestamptz,
  administrative_reviewed_at timestamptz,
  technical_evaluated_at timestamptz,
  financial_evaluated_at timestamptz,
  approved_at timestamptz,
  valid_until date,
  approved_by uuid REFERENCES auth.users(id),
  assigned_reviewer_id uuid REFERENCES auth.users(id),
  rejection_reason text,
  suspension_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  CONSTRAINT chk_website_scheme CHECK (
    website IS NULL OR website = '' OR website ~* '^https?://'
  ),
  CONSTRAINT chk_nib_format CHECK (
    nib IS NULL OR nib = '' OR nib ~ '^[0-9]{13}$'
  )
);

CREATE INDEX IF NOT EXISTS idx_contractor_companies_status
  ON public.contractor_companies(status);
CREATE INDEX IF NOT EXISTS idx_contractor_companies_category
  ON public.contractor_companies(category_id);
CREATE INDEX IF NOT EXISTS idx_contractor_companies_submitted
  ON public.contractor_companies(submitted_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_contractor_companies_valid_until
  ON public.contractor_companies(valid_until)
  WHERE status = 'APPROVED';
CREATE INDEX IF NOT EXISTS idx_contractor_companies_nib
  ON public.contractor_companies(nib)
  WHERE nib IS NOT NULL AND nib <> '';

-- ----------------------------------------------------------------------------
-- 3b. contractor_financial_profiles (Column-Level RLS Isolation)
-- Separated from contractor_companies so PROCUREMENT / TECHNICAL_REVIEWER
-- cannot read financial data at the PostgreSQL RLS layer.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_financial_profiles (
  company_id uuid PRIMARY KEY REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  capital_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (capital_amount >= 0),
  financial_capacity numeric(20,2) NOT NULL DEFAULT 0 CHECK (financial_capacity >= 0),
  max_contract_experience numeric(20,2) NOT NULL DEFAULT 0 CHECK (max_contract_experience >= 0),
  currency text NOT NULL DEFAULT 'IDR',
  bank_name text,
  bank_branch text,
  bank_reference_number text,
  bank_reference_date date,
  audited_year integer,
  annual_revenue numeric(20,2) NOT NULL DEFAULT 0 CHECK (annual_revenue >= 0),
  financial_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

-- ----------------------------------------------------------------------------
-- 4. contractor_company_scopes (Many-to-Many)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_company_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  scope_id uuid NOT NULL REFERENCES public.contractor_scopes(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  UNIQUE (company_id, scope_id)
);

CREATE INDEX IF NOT EXISTS idx_company_scopes_company
  ON public.contractor_company_scopes(company_id);
CREATE INDEX IF NOT EXISTS idx_company_scopes_scope
  ON public.contractor_company_scopes(scope_id);

-- ----------------------------------------------------------------------------
-- 5. contractor_company_members (Tenant Membership & Roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_company_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_role text NOT NULL DEFAULT 'CONTRACTOR_OWNER'
    CHECK (member_role IN ('CONTRACTOR_OWNER', 'CONTRACTOR_STAFF')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  UNIQUE (company_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_company_members_user
  ON public.contractor_company_members(user_id)
  WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_company_members_company
  ON public.contractor_company_members(company_id);

-- ----------------------------------------------------------------------------
-- 6. contractor_admins (Internal FGI Users & RBAC)
-- Never populated by public registration.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN (
    'PROCUREMENT',
    'TECHNICAL_REVIEWER',
    'FINANCE_REVIEWER',
    'APPROVER',
    'SUPER_ADMIN'
  )),
  department text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_contractor_admins_role
  ON public.contractor_admins(role)
  WHERE is_active = true;

-- ----------------------------------------------------------------------------
-- 7. contractor_documents (Private Storage Metadata & Verification)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN (
    'AKTA_PENDIRIAN',
    'AKTA_PERUBAHAN',
    'SK_KEMENKUMHAM',
    'NIB',
    'NPWP',
    'SBU',
    'SKK_TENAGA_AHLI',
    'LAPORAN_KEUANGAN',
    'PENGALAMAN_PROYEK',
    'DAFTAR_PERALATAN',
    'DAFTAR_TENAGA_AHLI',
    'REFERENSI_BANK',
    'DOKUMEN_PENDUKUNG'
  )),
  document_title text,
  storage_bucket text NOT NULL DEFAULT 'fgi-contractor-documents'
    CHECK (storage_bucket = 'fgi-contractor-documents'),
  storage_path text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN (
    'application/pdf',
    'image/jpeg',
    'image/png'
  )),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  version_number integer NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  is_current boolean NOT NULL DEFAULT true,
  replaced_document_id uuid REFERENCES public.contractor_documents(id) ON DELETE SET NULL,
  issue_date date,
  expiry_date date,
  verification_status text NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REVISION_REQUIRED', 'REJECTED')),
  reviewer_notes text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  CONSTRAINT chk_doc_dates CHECK (
    expiry_date IS NULL OR issue_date IS NULL OR expiry_date >= issue_date
  )
);

CREATE INDEX IF NOT EXISTS idx_contractor_documents_company
  ON public.contractor_documents(company_id, is_current);
CREATE INDEX IF NOT EXISTS idx_contractor_documents_expiry
  ON public.contractor_documents(expiry_date)
  WHERE is_current = true AND expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contractor_documents_type_status
  ON public.contractor_documents(document_type, verification_status)
  WHERE is_current = true;

-- ----------------------------------------------------------------------------
-- 8. contractor_reviews (Internal Administrative, Technical, Financial, Final)
-- Contractors NEVER have SELECT access to this table.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  review_stage text NOT NULL CHECK (review_stage IN (
    'ADMINISTRATIVE',
    'TECHNICAL',
    'FINANCIAL',
    'FINAL_APPROVAL'
  )),
  reviewer_id uuid NOT NULL REFERENCES auth.users(id),
  reviewer_role text NOT NULL CHECK (reviewer_role IN (
    'PROCUREMENT',
    'TECHNICAL_REVIEWER',
    'FINANCE_REVIEWER',
    'APPROVER',
    'SUPER_ADMIN'
  )),
  decision text NOT NULL CHECK (decision IN (
    'IN_PROGRESS',
    'PASSED',
    'REVISION_REQUIRED',
    'APPROVED',
    'REJECTED',
    'SUSPENDED'
  )),
  score numeric(5,2) CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  criteria_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  risk_level text CHECK (risk_level IS NULL OR risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contractor_reviews_company_stage
  ON public.contractor_reviews(company_id, review_stage, reviewed_at DESC);

-- ----------------------------------------------------------------------------
-- 9. contractor_status_history (Immutable Audit Trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL,
  action text NOT NULL,
  actor_id uuid REFERENCES auth.users(id),
  actor_role text,
  is_internal_only boolean NOT NULL DEFAULT false,
  notes text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contractor_history_company
  ON public.contractor_status_history(company_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. contractor_experiences (Project Track Record)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_experiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  project_name text NOT NULL,
  project_owner text NOT NULL,
  location text NOT NULL,
  work_year integer NOT NULL CHECK (work_year BETWEEN 1950 AND 2100),
  contract_value numeric(20,2) NOT NULL DEFAULT 0 CHECK (contract_value >= 0),
  work_type text NOT NULL,
  company_role text NOT NULL DEFAULT 'Main Contractor'
    CHECK (company_role IN ('Main Contractor', 'Subcontractor', 'Joint Operation', 'Supplier / Specialist')),
  project_status text NOT NULL DEFAULT 'COMPLETED'
    CHECK (project_status IN ('COMPLETED', 'ONGOING', 'HANDOVER')),
  evidence_storage_path text,
  evidence_filename text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_contractor_experiences_company
  ON public.contractor_experiences(company_id, work_year DESC);

-- ----------------------------------------------------------------------------
-- 11. contractor_equipment (Equipment & Machinery List)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  equipment_name text NOT NULL,
  quantity numeric(18,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'Unit',
  ownership_status text NOT NULL CHECK (ownership_status IN ('OWNED', 'LEASED', 'RENTAL')),
  capacity text,
  brand_model text,
  year_manufactured integer CHECK (year_manufactured IS NULL OR year_manufactured BETWEEN 1960 AND 2100),
  evidence_storage_path text,
  evidence_filename text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_contractor_equipment_company
  ON public.contractor_equipment(company_id);

-- ----------------------------------------------------------------------------
-- 12. contractor_personnel (Key Experts & Certificates)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_personnel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  position text NOT NULL,
  expertise text NOT NULL,
  certificate_number text,
  certificate_expiry date,
  evidence_storage_path text,
  evidence_filename text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_contractor_personnel_company
  ON public.contractor_personnel(company_id);

-- ----------------------------------------------------------------------------
-- 13. contractor_notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.contractor_companies(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (notification_type IN (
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
    'REGISTRATION_EXPIRED'
  )),
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  email_sent boolean NOT NULL DEFAULT false,
  email_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contractor_notifications_recipient
  ON public.contractor_notifications(recipient_user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 14. contractor_registration_counters (Atomic Sequence Table)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_registration_counters (
  counter_type text NOT NULL CHECK (counter_type IN ('APPLICATION', 'REGISTRATION')),
  counter_year integer NOT NULL,
  last_number integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (counter_type, counter_year)
);

-- ----------------------------------------------------------------------------
-- 15. Evaluation Scoring Config (Configurable by SUPER_ADMIN)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_evaluation_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL UNIQUE,
  setting_label text NOT NULL,
  weight_percent numeric(5,2) NOT NULL CHECK (weight_percent >= 0 AND weight_percent <= 100),
  minimum_passing_score numeric(5,2) NOT NULL DEFAULT 70 CHECK (minimum_passing_score BETWEEN 0 AND 100),
  validity_months integer NOT NULL DEFAULT 24 CHECK (validity_months BETWEEN 6 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

-- ----------------------------------------------------------------------------
-- Attach updated_at triggers idempotently
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'contractor_categories',
    'contractor_scopes',
    'contractor_companies',
    'contractor_financial_profiles',
    'contractor_company_members',
    'contractor_admins',
    'contractor_documents',
    'contractor_reviews',
    'contractor_experiences',
    'contractor_equipment',
    'contractor_personnel',
    'contractor_evaluation_settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fgi_set_updated_at()',
      tbl,
      tbl
    );
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- E-Procurement Integration View (Only APPROVED & Non-Expired Contractors)
-- Exposes NO NPWP, NO financial data, NO bank details.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_approved_contractors_for_tender
WITH (security_invoker = true) AS
SELECT
  c.id,
  c.registration_number,
  c.company_name,
  c.legal_entity_type,
  cat.code AS category_code,
  cat.name AS category_name,
  c.city,
  c.province,
  c.status,
  c.approved_at,
  c.valid_until,
  COALESCE(
    ARRAY_AGG(DISTINCT s.name) FILTER (WHERE s.name IS NOT NULL),
    ARRAY[]::text[]
  ) AS work_scopes
FROM public.contractor_companies c
LEFT JOIN public.contractor_categories cat ON cat.id = c.category_id
LEFT JOIN public.contractor_company_scopes cs ON cs.company_id = c.id
LEFT JOIN public.contractor_scopes s ON s.id = cs.scope_id
WHERE c.status = 'APPROVED'
  AND (c.valid_until IS NULL OR c.valid_until >= CURRENT_DATE)
GROUP BY c.id, cat.code, cat.name;
