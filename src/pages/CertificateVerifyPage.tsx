import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  Search,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { AppRoute, CertificateVerificationResult } from '../types/contractor';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { formatDateID } from '../lib/constants';
import { FgiLogo } from '../components/FgiLogo';
import { SupabaseConfigBanner } from '../components/SupabaseConfigBanner';

interface CertificateVerifyPageProps {
  onNavigate: (route: AppRoute) => void;
  initialToken?: string;
}

const VERDICT_META: Record<
  CertificateVerificationResult['verification_status'],
  {
    title: string;
    subtitle: string;
    borderClass: string;
    bgClass: string;
    textClass: string;
    icon: 'valid' | 'warn' | 'invalid';
  }
> = {
  VALID: {
    title: 'Sertifikat Asli & Aktif',
    subtitle: 'Tercatat sah pada basis data resmi PT Foresyndo Global Indonesia dan memenuhi syarat mengikuti tender.',
    borderClass: 'border-emerald-300',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-800',
    icon: 'valid',
  },
  EXPIRED: {
    title: 'Masa Berlaku Berakhir',
    subtitle: 'Sertifikat ini asli namun masa berlaku registrasi kontraktor telah melewati batas akhir.',
    borderClass: 'border-amber-300',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-800',
    icon: 'warn',
  },
  SUSPENDED: {
    title: 'Kontraktor Ditangguhkan',
    subtitle: 'Status keanggotaan perusahaan saat ini sedang ditangguhkan sementara oleh FGI.',
    borderClass: 'border-red-300',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    icon: 'invalid',
  },
  REVOKED: {
    title: 'Sertifikat Dicabut / Tidak Berlaku',
    subtitle: 'Sertifikat ini telah dicabut secara resmi atau status perusahaan tidak lagi disetujui.',
    borderClass: 'border-red-300',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    icon: 'invalid',
  },
  SUPERSEDED: {
    title: 'Sertifikat Digantikan Versi Baru',
    subtitle: 'Telah diterbitkan versi sertifikat terbaru untuk perusahaan ini. Gunakan sertifikat aktif terakhir.',
    borderClass: 'border-amber-300',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-800',
    icon: 'warn',
  },
  INVALID: {
    title: 'Sertifikat Tidak Valid',
    subtitle: 'Kode atau token verifikasi tidak ditemukan atau sidik jari integritas dokumen tidak cocok.',
    borderClass: 'border-red-300',
    bgClass: 'bg-red-50',
    textClass: 'text-red-800',
    icon: 'invalid',
  },
};

export const CertificateVerifyPage: React.FC<CertificateVerifyPageProps> = ({
  onNavigate,
  initialToken,
}) => {
  const [lookupInput, setLookupInput] = useState(initialToken ?? '');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CertificateVerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runVerification = useCallback(async (rawLookup: string) => {
    const cleaned = rawLookup.trim();
    if (!cleaned) {
      setError('Masukkan kode verifikasi sertifikat atau pindai kode QR.');
      return;
    }
    if (!isSupabaseConfigured) {
      setError('Konfigurasi Supabase belum tersedia untuk melakukan verifikasi langsung.');
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const client = requireSupabase();
      const { data, error: rpcError } = await client.rpc('verify_contractor_certificate', {
        p_lookup: cleaned,
      });
      if (rpcError) throw new Error(rpcError.message);
      setResult(data as CertificateVerificationResult);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memverifikasi sertifikat pada server resmi FGI.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialToken && initialToken.trim()) {
      setLookupInput(initialToken.trim());
      if (isSupabaseConfigured) {
        runVerification(initialToken.trim());
      }
    }
  }, [initialToken, runVerification]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runVerification(lookupInput);
  };

  const verdict = result ? VERDICT_META[result.verification_status] ?? VERDICT_META.INVALID : null;

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col">
      <header className="bg-white border-b border-[#DFE4EC]">
        <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button type="button" onClick={() => onNavigate('landing')}>
            <FgiLogo variant="dark" size="sm" />
          </button>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A]"
            >
              Cek Status Pengajuan
            </button>
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1F3A]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Beranda</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-12 space-y-6">
        <SupabaseConfigBanner compact />

        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 lg:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-1.5">
              Verifikasi Keaslian Sertifikat
            </p>
            <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
              Validasi Kode QR &amp; Kode Sertifikat FGI
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Pindai kode QR pada sertifikat kontraktor resmi PT Foresyndo Global Indonesia atau
              masukkan kode verifikasi singkat (contoh: <code className="font-mono text-xs">FGI-XXXX-XXXX</code>).
              Halaman ini hanya menampilkan status publik keabsahan sertifikat tanpa membuka NPWP,
              kontak PIC, atau informasi keuangan perusahaan.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Masukkan kode verifikasi (FGI-XXXX-XXXX) atau token QR"
              className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
            />
            <button
              type="submit"
              disabled={loading || !isSupabaseConfigured}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              <span>{loading ? 'Memverifikasi...' : 'Verifikasi'}</span>
            </button>
          </form>

          {error && (
            <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {result && verdict && (
            <div className="space-y-5 pt-2">
              <div
                className={`p-5 rounded-lg border ${verdict.borderClass} ${verdict.bgClass} flex items-start gap-3.5`}
              >
                {verdict.icon === 'valid' ? (
                  <ShieldCheck className="w-7 h-7 text-emerald-700 shrink-0 mt-0.5" />
                ) : verdict.icon === 'warn' ? (
                  <ShieldAlert className="w-7 h-7 text-amber-700 shrink-0 mt-0.5" />
                ) : (
                  <ShieldX className="w-7 h-7 text-red-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <h2 className={`font-display font-bold text-lg ${verdict.textClass}`}>
                    {verdict.title}
                  </h2>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                    {result.found ? verdict.subtitle : result.message ?? verdict.subtitle}
                  </p>
                  {result.revocation_reason && (
                    <p className="text-xs font-medium text-red-800 mt-2">
                      Alasan pencabutan: {result.revocation_reason}
                    </p>
                  )}
                </div>
              </div>

              {result.found && (
                <div className="border border-[#DFE4EC] rounded-lg overflow-hidden">
                  <div className="bg-[#0B1F3A] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-white">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#E8CE88]">
                        Badan Usaha Terdaftar
                      </p>
                      <p className="font-display font-bold text-base">
                        {result.company_name}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="text-xs font-semibold">{result.registration_number}</p>
                      <p className="text-[10px] text-slate-300">{result.certificate_number}</p>
                    </div>
                  </div>

                  <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-white">
                    <div>
                      <p className="text-slate-500">Bentuk Badan Usaha</p>
                      <p className="font-semibold text-[#0F172A] mt-0.5">
                        {result.legal_entity_type ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Kategori Utama</p>
                      <p className="font-semibold text-[#0F172A] mt-0.5">
                        {result.category_name ?? '—'}
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <p className="text-slate-500">Bidang Pekerjaan</p>
                      <p className="font-semibold text-[#0F172A] mt-0.5">
                        {result.scope_names && result.scope_names.length > 0
                          ? result.scope_names.join(', ')
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Domisili</p>
                      <p className="font-semibold text-[#0F172A] mt-0.5">
                        {result.domicile ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Kode Verifikasi</p>
                      <p className="font-mono font-semibold text-[#936D21] mt-0.5 tabular-nums">
                        {result.verification_code}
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

                  <div className="px-5 py-3 bg-[#F4F6F9] border-t border-[#DFE4EC] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      {result.integrity_match ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <ShieldX className="w-3.5 h-3.5 text-red-700" />
                      )}
                      <span>
                        Integritas SHA-256:{' '}
                        <strong className={result.integrity_match ? 'text-emerald-700' : 'text-red-700'}>
                          {result.integrity_match ? 'Cocok — Tidak Diubah' : 'Tidak Cocok'}
                        </strong>{' '}
                        {result.sha256_fingerprint_short && (
                          <span className="font-mono">({result.sha256_fingerprint_short}…)</span>
                        )}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      <span>Dicek: {formatDateID(result.verified_at)}</span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
