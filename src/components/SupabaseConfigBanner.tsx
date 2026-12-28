import React from 'react';
import { Database, AlertTriangle } from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabase';

interface SupabaseConfigBannerProps {
  compact?: boolean;
}

export const SupabaseConfigBanner: React.FC<SupabaseConfigBannerProps> = ({ compact = false }) => {
  if (isSupabaseConfigured) return null;

  return (
    <div
      role="alert"
      className={`border border-[#E5D3A8] bg-[#FCF9F0] rounded-lg ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-[#936D21] shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm font-semibold text-[#0B1F3A]">
            Koneksi Supabase Belum Dikonfigurasi
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">
            Aplikasi ini tidak menggunakan data simulasi atau LocalStorage sebagai pengganti database.
            Untuk mengaktifkan autentikasi, penyimpanan dokumen privat, dan verifikasi kontraktor,
            tambahkan <code className="font-mono text-[#0B1F3A] bg-white px-1 py-0.5 border border-[#DFE4EC] rounded">VITE_SUPABASE_URL</code>{' '}
            dan <code className="font-mono text-[#0B1F3A] bg-white px-1 py-0.5 border border-[#DFE4EC] rounded">VITE_SUPABASE_ANON_KEY</code>{' '}
            pada environment variables lalu jalankan migrasi SQL di folder{' '}
            <code className="font-mono text-[#0B1F3A]">supabase/migrations/</code>.
          </p>
          {!compact && (
            <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#936D21]" />
                Bucket Privat: <code className="font-mono text-[#0F172A]">fgi-contractor-documents</code>
              </span>
              <span aria-hidden="true">·</span>
              <span>Skema: 14 tabel inti + isolasi finansial RLS</span>
              <span aria-hidden="true">·</span>
              <span>Panduan: <code className="font-mono text-[#0F172A]">docs/SUPABASE_SETUP.md</code></span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
