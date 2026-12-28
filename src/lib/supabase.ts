import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

const isPlaceholderUrl =
  !supabaseUrl ||
  supabaseUrl.includes('YOUR_PROJECT_REF') ||
  !supabaseUrl.startsWith('https://');

const isPlaceholderKey =
  !supabaseAnonKey ||
  supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') ||
  supabaseAnonKey.length < 20;

export const isSupabaseConfigured = !isPlaceholderUrl && !isPlaceholderKey;

// Never throw at module load when env vars aren't configured yet so the public
// corporate landing page and setup documentation remain cleanly accessible.
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Konfigurasi Supabase belum tersedia. Isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY pada environment variables.'
    );
  }
  return supabase;
}

/**
 * Generates a short-lived signed URL for a private bucket object.
 * Prefers the hardened Edge Function `create-signed-url` and falls back to
 * RLS-enforced Storage `createSignedUrl` when the Edge Function is not deployed yet.
 */
export async function getPrivateDocumentSignedUrl(
  documentId: string,
  storagePath: string,
  downloadFilename?: string
): Promise<string> {
  const client = requireSupabase();

  // Attempt Edge Function first (enforces extra financial-document defense-in-depth)
  const { data: fnData, error: fnError } = await client.functions.invoke('create-signed-url', {
    body: {
      document_id: documentId,
      expires_in: 120,
      download: Boolean(downloadFilename),
    },
  });

  if (!fnError && fnData?.signed_url) {
    return fnData.signed_url as string;
  }

  // Fallback directly to Storage RLS-enforced signed URL (120 seconds)
  const { data, error } = await client.storage
    .from('fgi-contractor-documents')
    .createSignedUrl(storagePath, 120, downloadFilename ? { download: downloadFilename } : undefined);

  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? 'Tidak dapat membuat tautan dokumen sementara (signed URL).');
  }

  return data.signedUrl;
}
