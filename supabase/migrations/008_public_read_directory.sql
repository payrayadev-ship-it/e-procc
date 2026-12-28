-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: SAFE PUBLIC READ DIRECTORY
-- Migration 008: Public read-only RPCs (Idempotent & Additive)
--
-- SECURITY PRINCIPLE:
-- Never open raw sensitive tables (contractor_companies, financial profiles,
-- documents, bids, admins) with USING (true) to anon.
-- Instead, expose ONLY curated, non-sensitive public directories via
-- SECURITY DEFINER RPCs granted to anon & authenticated:
--   1. Approved, non-expired contractor directory (NO NPWP/NIB/PIC/financials)
--   2. Currently PUBLISHED tenders/RFQs (NO estimated_budget/HPS or vendor bids)
--   3. Aggregate portal counters only
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. get_public_portal_stats()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_portal_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'approved_contractors', (
      SELECT count(*)::integer
      FROM public.contractor_companies
      WHERE status = 'APPROVED'
        AND (valid_until IS NULL OR valid_until >= CURRENT_DATE)
    ),
    'open_tenders', (
      SELECT count(*)::integer
      FROM public.procurement_tenders
      WHERE status = 'PUBLISHED'
        AND submission_deadline >= now()
    ),
    'categories_count', (
      SELECT count(*)::integer
      FROM public.contractor_categories
      WHERE is_active = true
    ),
    'scopes_count', (
      SELECT count(*)::integer
      FROM public.contractor_scopes
      WHERE is_active = true
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. get_public_approved_contractors()
-- Returns ONLY non-sensitive public directory fields for APPROVED, active vendors.
-- Excludes NPWP, NIB, address, director name, PIC email/phone, and financials.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_approved_contractors()
RETURNS TABLE (
  registration_number text,
  company_name text,
  legal_entity_type text,
  category_name text,
  scope_names text[],
  city text,
  province text,
  approved_at timestamptz,
  valid_until date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.registration_number,
    c.company_name,
    c.legal_entity_type,
    COALESCE(cat.name, 'Umum') AS category_name,
    COALESCE(
      (
        SELECT array_agg(s.name ORDER BY s.sort_order, s.name)
        FROM public.contractor_company_scopes cs
        JOIN public.contractor_scopes s ON s.id = cs.scope_id
        WHERE cs.company_id = c.id
      ),
      ARRAY[]::text[]
    ) AS scope_names,
    c.city,
    c.province,
    c.approved_at,
    c.valid_until
  FROM public.contractor_companies c
  LEFT JOIN public.contractor_categories cat ON cat.id = c.category_id
  WHERE c.status = 'APPROVED'
    AND c.registration_number IS NOT NULL
    AND (c.valid_until IS NULL OR c.valid_until >= CURRENT_DATE)
  ORDER BY c.approved_at DESC NULLS LAST, c.company_name ASC
  LIMIT 200;
$$;

-- ----------------------------------------------------------------------------
-- 3. get_public_open_tenders()
-- Returns ONLY currently PUBLISHED open tenders/RFQs without internal HPS/budget
-- or any confidential bidder data.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_open_tenders()
RETURNS TABLE (
  tender_number text,
  title text,
  tender_type text,
  category_name text,
  location text,
  submission_deadline timestamptz,
  description text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    t.tender_number,
    t.title,
    t.tender_type,
    COALESCE(cat.name, 'Semua Kategori Aktif') AS category_name,
    t.location,
    t.submission_deadline,
    t.description,
    t.published_at
  FROM public.procurement_tenders t
  LEFT JOIN public.contractor_categories cat ON cat.id = t.category_id
  WHERE t.status = 'PUBLISHED'
    AND t.submission_deadline >= now()
  ORDER BY t.submission_deadline ASC
  LIMIT 100;
$$;

-- Explicit grants to anon (public without login) and authenticated
REVOKE ALL ON FUNCTION public.get_public_portal_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_approved_contractors() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_open_tenders() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_public_portal_stats() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_approved_contractors() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_open_tenders() TO anon, authenticated;
