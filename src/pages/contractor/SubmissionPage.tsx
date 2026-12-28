import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Send } from 'lucide-react';
import { AppRoute, ContractorDocument } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { DOCUMENT_TYPE_LABELS } from '../../lib/constants';
import { StatusLabel } from '../../components/StatusText';

interface SubmissionPageProps {
  onNavigate: (route: AppRoute) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const SubmissionPage: React.FC<SubmissionPageProps> = ({ onNavigate, onNotify }) => {
  const { company, categories, scopes, companyScopeIds, refreshProfile } = useAuth();
  const [docs, setDocs] = useState<ContractorDocument[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!company?.id) {
        setLoading(false);
        return;
      }
      const client = requireSupabase();
      const { data } = await client
        .from('contractor_documents')
        .select('*')
        .eq('company_id', company.id)
        .eq('is_current', true);
      if (active) {
        setDocs((data as ContractorDocument[]) ?? []);
        setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [company?.id]);

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center text-sm text-slate-600">
        Profil perusahaan belum tersedia.
      </div>
    );
  }

  const category = categories.find((c) => c.id === company.category_id);
  const requiredDocs = category?.required_document_types ?? [
    'AKTA_PENDIRIAN',
    'NIB',
    'NPWP',
    'SBU',
    'LAPORAN_KEUANGAN',
    'PENGALAMAN_PROYEK',
  ];
  const validUploaded = new Set(
    docs
      .filter((d) => ['PENDING', 'VERIFIED'].includes(d.verification_status))
      .map((d) => d.document_type)
  );
  const missingDocs = requiredDocs.filter((d) => !validUploaded.has(d));

  const checks = [
    {
      label: 'Nama perusahaan, bentuk badan usaha, dan direktur terisi',
      ok: Boolean(company.company_name && company.legal_entity_type && company.director_name),
      go: 'contractor-profile' as AppRoute,
    },
    {
      label: 'NIB (13 digit) dan NPWP perusahaan terisi',
      ok: Boolean(company.nib && company.nib.length === 13 && company.npwp),
      go: 'contractor-profile' as AppRoute,
    },
    {
      label: 'Alamat kantor lengkap, kota, dan provinsi terisi',
      ok: Boolean(company.address && company.city && company.province),
      go: 'contractor-profile' as AppRoute,
    },
    {
      label: 'Kategori kontraktor & minimal 1 bidang pekerjaan dipilih',
      ok: Boolean(company.category_id && companyScopeIds.length > 0),
      go: 'contractor-profile' as AppRoute,
    },
    {
      label:
        missingDocs.length === 0
          ? 'Seluruh dokumen wajib telah diunggah & siap diperiksa'
          : `Dokumen wajib belum lengkap: ${missingDocs.map((t) => DOCUMENT_TYPE_LABELS[t]).join(', ')}`,
      ok: missingDocs.length === 0,
      go: 'contractor-documents' as AppRoute,
    },
  ];

  const allReady = checks.every((c) => c.ok);
  const canSubmit = ['DRAFT', 'REVISION_REQUIRED'].includes(company.status);

  const handleSubmit = async () => {
    if (!allReady) {
      onNotify('error', 'Persyaratan belum lengkap', 'Lengkapi seluruh poin checklist sebelum mengajukan.');
      return;
    }
    if (!confirmed) {
      onNotify('error', 'Persetujuan diperlukan', 'Centang pernyataan kebenaran data terlebih dahulu.');
      return;
    }

    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('submit_contractor_registration', {
        p_company_id: company.id,
        p_data_truth_confirmed: true,
      });
      if (error) throw new Error(error.message);
      await refreshProfile();
      onNotify(
        'success',
        'Pendaftaran berhasil diajukan',
        `Nomor aplikasi Anda: ${(data as { application_number?: string })?.application_number ?? 'Terbit'}.`
      );
      onNavigate('contractor-dashboard');
    } catch (err) {
      onNotify('error', 'Gagal mengajukan pendaftaran', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedScopeNames = scopes
    .filter((s) => companyScopeIds.includes(s.id))
    .map((s) => s.name);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
          Ringkasan &amp; Pengajuan Registrasi
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Pastikan seluruh informasi dan dokumen sudah sesuai sebelum mengajukan. Setelah diajukan,
          field profil akan dikunci untuk proses verifikasi FGI.
        </p>
      </div>

      {/* Current Summary */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DFE4EC] pb-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-[#0B1F3A]">
              {company.company_name}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {category?.name ?? 'Belum dipilih'} ·{' '}
              {selectedScopeNames.length > 0 ? selectedScopeNames.join(', ') : 'Belum ada bidang'}
            </p>
          </div>
          <StatusLabel status={company.status} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Nomor Aplikasi</p>
            <p className="font-mono font-semibold text-[#0B1F3A] mt-0.5 tabular-nums">
              {company.application_number ?? 'Akan diterbitkan saat submit'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">NIB / NPWP</p>
            <p className="font-mono text-[#0F172A] mt-0.5 tabular-nums">
              {company.nib ?? '—'} / {company.npwp ?? '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Direktur Utama</p>
            <p className="font-medium text-[#0F172A] mt-0.5">{company.director_name ?? '—'}</p>
          </div>
        </div>
      </div>

      {/* Checklist */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-3">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A] mb-2">
          Validasi Kelengkapan Sebelum Pengajuan
        </h2>
        {loading ? (
          <div className="h-32 bg-slate-100 rounded animate-pulse" />
        ) : (
          checks.map((c, idx) => (
            <div
              key={idx}
              className="flex items-start justify-between gap-4 py-2.5 border-b border-[#DFE4EC] last:border-b-0 text-xs"
            >
              <div className="flex items-start gap-2.5">
                {c.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                )}
                <span className={c.ok ? 'text-[#0F172A]' : 'text-red-800 font-medium'}>
                  {c.label}
                </span>
              </div>
              {!c.ok && canSubmit && (
                <button
                  type="button"
                  onClick={() => onNavigate(c.go)}
                  className="text-xs font-semibold text-[#0B1F3A] hover:underline shrink-0"
                >
                  Lengkapi
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {canSubmit ? (
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
          <label className="flex items-start gap-3 text-xs text-slate-700 leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#0B1F3A]"
            />
            <span>
              Saya menyatakan bahwa seluruh data, dokumen legalitas, pengalaman proyek, peralatan,
              tenaga ahli, dan informasi keuangan yang diserahkan adalah benar, sah, dan dapat
              dipertanggungjawabkan. Apabila ditemukan pemalsuan data, PT Foresyndo Global Indonesia
              berhak menolak atau menangguhkan status kontraktor kami.
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('contractor-dashboard')}
              className="px-4 py-2.5 text-sm font-medium bg-white border border-[#DFE4EC] text-slate-700 rounded-md hover:bg-slate-50"
            >
              Simpan Draf &amp; Kembali
            </button>
            <button
              type="button"
              disabled={!allReady || !confirmed || submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Mengajukan...' : 'Ajukan Pendaftaran'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-[#F4F6F9] border border-[#DFE4EC] rounded-lg p-5 text-xs text-slate-700">
          Pendaftaran Anda saat ini berstatus <strong>{company.status}</strong>. Perubahan hanya
          dapat dilakukan apabila tim FGI membuka permintaan revisi atau saat perpanjangan masa
          berlaku.
        </div>
      )}
    </div>
  );
};
