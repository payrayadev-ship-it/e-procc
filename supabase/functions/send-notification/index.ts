// ============================================================================
// Supabase Edge Function: send-notification
// Dispatches sanitized notification emails (no NPWP, bank info, or sensitive PII)
// using Resend API configured via Supabase Edge Function Secrets.
// ============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const fromEmail = Deno.env.get('NOTIFICATION_FROM_EMAIL') ?? 'eprocurement@foresyndoglobal.co.id';

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const notificationId = typeof body?.notification_id === 'string' ? body.notification_id : null;
    if (!notificationId) {
      return new Response(JSON.stringify({ error: 'notification_id is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Only allow dispatching notifications owned by caller or triggered by an active FGI admin
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: notif } = await adminClient
      .from('contractor_notifications')
      .select('id, recipient_user_id, title, message, email_sent')
      .eq('id', notificationId)
      .single();

    if (!notif) {
      return new Response(JSON.stringify({ error: 'Notification not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: isAdmin } = await userClient.rpc('fgi_is_admin');
    if (notif.recipient_user_id !== user.id && !isAdmin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (notif.email_sent) {
      return new Response(JSON.stringify({ status: 'already_sent' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: recipientUser } = await adminClient.auth.admin.getUserById(notif.recipient_user_id);
    const recipientEmail = recipientUser?.user?.email;
    if (!recipientEmail) {
      return new Response(JSON.stringify({ error: 'Recipient email unavailable' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!resendApiKey) {
      return new Response(
        JSON.stringify({ status: 'skipped_no_email_provider', message: 'RESEND_API_KEY not configured in Edge Function secrets' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const safeTitle = escapeHtml(notif.title);
    const safeMessage = escapeHtml(notif.message);

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `FGI E-Procurement <${fromEmail}>`,
        to: [recipientEmail],
        subject: `[FGI E-Procurement] ${notif.title}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0F172A;">
            <div style="background: #0B1F3A; padding: 20px 24px; color: #FFFFFF;">
              <strong style="font-size: 16px;">PT Foresyndo Global Indonesia</strong>
            </div>
            <div style="padding: 24px; border: 1px solid #DFE4EC; border-top: none;">
              <h2 style="margin: 0 0 12px; font-size: 18px; color: #0B1F3A;">${safeTitle}</h2>
              <p style="margin: 0 0 16px; line-height: 1.6; color: #334155;">${safeMessage}</p>
              <p style="margin: 0; font-size: 12px; color: #64748B;">
                Email ini dikirim secara otomatis dan tidak memuat informasi sensitif. Silakan masuk ke portal E-Procurement FGI untuk detail lebih lanjut.
              </p>
            </div>
          </div>
        `,
      }),
    });

    if (!emailRes.ok) {
      console.error('Email provider error:', await emailRes.text());
      return new Response(JSON.stringify({ error: 'Email dispatch failed' }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    await adminClient
      .from('contractor_notifications')
      .update({ email_sent: true, email_sent_at: new Date().toISOString() })
      .eq('id', notif.id);

    return new Response(JSON.stringify({ status: 'sent' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('send-notification error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
