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

export function isNetworkFetchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /failed to fetch|err_name_not_resolved|networkerror|load failed|network request failed/i.test(
    msg
  );
}

export function formatSupabaseError(err: unknown): string {
  if (isNetworkFetchError(err)) {
    return 'Server Supabase tidak dapat dijangkau (DNS/jaringan gagal). Periksa koneksi internet, nonaktifkan VPN/proxy yang memblokir, atau ganti DNS perangkat ke 1.1.1.1 / 8.8.8.8 lalu coba lagi.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Terjadi kesalahan saat menghubungi server Supabase.';
}

let signedUrlEdgeFnUnavailable = false;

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

  // Attempt Edge Function first (enforces extra financial-document defense-in-depth).
  // Remember if it is not deployed (404) so subsequent clicks avoid spamming 404s.
  if (!signedUrlEdgeFnUnavailable) {
    try {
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

      const fnStatus = (fnError as { context?: { status?: number } } | null)?.context?.status;
      if (
        fnStatus === 404 ||
        fnError?.name === 'FunctionsFetchError' ||
        /not found|404/i.test(fnError?.message ?? '')
      ) {
        signedUrlEdgeFnUnavailable = true;
      }
    } catch {
      signedUrlEdgeFnUnavailable = true;
    }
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

/**
 * Generates a short-lived signed URL (120s) for a confidential tender bid
 * document stored in the private `fgi-tender-documents` bucket.
 */
export async function getTenderDocumentSignedUrl(
  storagePath: string,
  downloadFilename?: string
): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.storage
    .from('fgi-tender-documents')
    .createSignedUrl(
      storagePath,
      120,
      downloadFilename ? { download: downloadFilename } : undefined
    );

  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message ?? 'Tidak dapat membuat tautan unduhan dokumen penawaran sementara.'
    );
  }

  return data.signedUrl;
}

/**
 * Generates a short-lived signed URL (180s) for a tender package attachment
 * (RKS, BOQ Kosong, Gambar Kerja) stored in the private `fgi-tender-packages` bucket.
 */
export async function getTenderPackageSignedUrl(
  storagePath: string,
  downloadFilename?: string
): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.storage
    .from('fgi-tender-packages')
    .createSignedUrl(
      storagePath,
      180,
      downloadFilename ? { download: downloadFilename } : undefined
    );

  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message ?? 'Tidak dapat membuat tautan lampiran paket tender sementara.'
    );
  }

  return data.signedUrl;
}
