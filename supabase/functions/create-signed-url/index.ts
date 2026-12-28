// ============================================================================
// Supabase Edge Function: create-signed-url
// Issues short-lived signed URLs for private bucket `fgi-contractor-documents`
// after verifying JWT identity, company membership, or internal role permissions.
// ============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FINANCIAL_TYPES = new Set(['LAPORAN_KEUANGAN', 'REFERENSI_BANK']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Verify caller identity using anon client + caller JWT
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const documentId = typeof body?.document_id === 'string' ? body.document_id : null;
    const expiresInSeconds = Math.min(Math.max(Number(body?.expires_in ?? 120), 60), 300);

    if (!documentId) {
      return new Response(JSON.stringify({ error: 'document_id is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Read document record through caller's RLS-enforced client first!
    // If RLS denies access, caller is NOT authorized (prevents IDOR & procurement accessing financials).
    const { data: doc, error: docError } = await userClient
      .from('contractor_documents')
      .select('id, company_id, document_type, storage_bucket, storage_path, original_filename')
      .eq('id', documentId)
      .single();

    if (docError || !doc) {
      return new Response(JSON.stringify({ error: 'Document not found or access denied' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Extra defense-in-depth check on financial document types
    if (FINANCIAL_TYPES.has(doc.document_type)) {
      const { data: isMember } = await userClient.rpc('fgi_is_company_member', {
        p_company_id: doc.company_id,
      });
      const { data: isFinanceAuthorized } = await userClient.rpc('fgi_has_admin_role', {
        p_roles: ['FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'],
      });
      if (!isMember && !isFinanceAuthorized) {
        return new Response(JSON.stringify({ error: 'Financial document access restricted' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Generate short-lived signed URL (default 120s, max 300s) using service role server-side only
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: signed, error: signError } = await adminClient.storage
      .from(doc.storage_bucket)
      .createSignedUrl(doc.storage_path, expiresInSeconds, {
        download: body?.download ? doc.original_filename : false,
      });

    if (signError || !signed?.signedUrl) {
      return new Response(JSON.stringify({ error: 'Failed to create signed URL' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        signed_url: signed.signedUrl,
        expires_in: expiresInSeconds,
        filename: doc.original_filename,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('create-signed-url error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
