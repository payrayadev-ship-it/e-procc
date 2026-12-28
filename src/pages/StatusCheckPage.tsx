import React, { useState } from 'react';
import { ArrowLeft, Search, CheckCircle2, Circle } from 'lucide-react';
import { AppRoute, StatusLookupResult } from '../types/contractor';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { formatDateID, PROGRESS_STEPS } from '../lib/constants';
import { FgiLogo } from '../components/FgiLogo';
import { StatusLabel } from '../components/StatusText';
import { SupabaseConfigBanner } from '../components/SupabaseConfigBanner';

interface StatusCheckPageProps {
  onNavigate: (route: AppRoute) => void;
  initialRef?: string;
}

export const StatusCheckPage: React.FC<StatusCheckPageProps> = ({ onNavigate, initialRef }) => {
  const [referenceNumber, setReferenceNumber] = useState(initialRef ?? '');
  const [picEmail, setPicEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<StatusLookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!referenceNumber.trim() || !picEmail.trim()) {
      setError('Masukkan nomor aplikasi/registrasi dan email PIC perusahaan.');
      return;
    }

    if (!isSupabaseConfigured) {
      setError('Konfigurasi Supabase belum tersedia.');
      return;
    }

    setLoading(true);
    try {
      const client = requireSupabase();
      const { data, error: rpcError } = await client.rpc('check_registration_status', {
        p_reference_number: referenceNumber.trim(),
        p_pic_email: picEmail.trim(),
      });

      if (rpcError) throw new Error(rpcError.message);
      setResult(data as StatusLookupResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memeriksa status pendaftaran.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col">
      <header className="bg-white border-b border-[#DFE4EC]">
        <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button type="button" onClick={() => onNavigate('landing')}>
            <FgiLogo variant="dark" size="sm" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1F3A]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-12 space-y-6">
        <SupabaseConfigBanner compact />

        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 lg:p-8">
          <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-1.5">
            Pencarian Status Publik
          </p>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Cek Status Registrasi &amp; Keaslian Sertifikat
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Masukkan nomor aplikasi (<code className="font-mono text-xs">FGI-APP-...</code>) atau
            nomor registrasi kontraktor (<code className="font-mono text-xs">FGI-CTR-...</code>)
            beserta email PIC. Halaman ini tidak menampilkan NPWP, data keuangan, atau dokumen
            internal perusahaan.
          </p>
          {initialRef && (
            <p className="mt-3 text-xs text-[#936D21] font-medium">
              Nomor referensi terisi otomatis dari tautan: <span className="font-mono">{initialRef}</span>. Masukkan email PIC perusahaan untuk memverifikasi status aktif.
            </p>
          )}
          <div className="mt-3">
            <button
              type="button"
              onClick={() => onNavigate('verify')}
              className="text-xs font-semibold text-[#0B1F3A] hover:underline"
            >
              Punya kode QR atau kode verifikasi sertifikat? Verifikasi langsung tanpa email PIC &rarr;
            </button>
          </div>

          <form onSubmit={handleSearch} className="mt-6 grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label htmlFor="ref-num" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor Aplikasi / Registrasi
              </label>
              <input
                id="ref-num"
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="FGI-APP-2026-00001"
                className="w-full px-3 py-2 text-sm font-mono border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="pic-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email PIC Terdaftar
              </label>
              <input
                id="pic-email"
                type="email"
                value={picEmail}
                onChange={(e) => setPicEmail(e.target.value)}
                placeholder="pic@perusahaan.co.id"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={loading || !isSupabaseConfigured}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md transition-colors disabled:opacity-50"
              >
                <Search className="w-4 h-4" />
                <span>{loading ? '...' : 'Cek'}</span>
              </button>
            </div>
          </form>

          {error && (
            <div className="mt-4 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {result && !result.found && (
            <div className="mt-5 p-4 rounded-md bg-[#F4F6F9] border border-[#DFE4EC] text-sm text-slate-700">
              {result.message ?? 'Data pendaftaran tidak ditemukan.'}
            </div>
          )}

          {result && result.found && result.status && (
            <div className="mt-6 pt-6 border-t border-[#DFE4EC] space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                  <h2 className="font-display font-bold text-lg text-[#0B1F3A]">
                    {result.company_name}
                  </h2>
                  <p className="text-xs font-mono text-slate-600 mt-1 tabular-nums">
                    Aplikasi: {result.application_number ?? '—'} · Registrasi:{' '}
                    {result.registration_number ?? 'Belum terbit'}
                  </p>
                </div>
                <StatusLabel status={result.status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-[#DFE4EC] text-xs">
                <div>
                  <p className="text-slate-500">Tanggal Pengajuan</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5 tabular-nums">
                    {formatDateID(result.submitted_at)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Tanggal Persetujuan</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5 tabular-nums">
                    {formatDateID(result.approved_at)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Berlaku Hingga</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5 tabular-nums">
                    {formatDateID(result.valid_until)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[#0B1F3A] mb-3">
                  Progress Verifikasi
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {PROGRESS_STEPS.map((s) => {
                    const done = (result.current_step ?? 0) >= s.step;
                    return (
                      <div key={s.step} className="flex items-start gap-2 text-xs">
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <span className={done ? 'text-[#0F172A] font-medium' : 'text-slate-400'}>
                          {s.step}. {s.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
