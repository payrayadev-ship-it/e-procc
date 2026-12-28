import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Bell,
  FileWarning,
  FileDown,
  Gavel,
} from 'lucide-react';
import {
  AppRoute,
  ContractorDocument,
  ContractorNotification,
  ContractorStatusHistory,
} from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import {
  DOCUMENT_TYPE_LABELS,
  formatDateID,
  isExpiredDate,
  isExpiringWithinDays,
  PROGRESS_STEPS,
  STATUS_META,
} from '../../lib/constants';
import { StatusLabel } from '../../components/StatusText';
import { ConfirmModal } from '../../components/ConfirmModal';
import { CertificateModal } from '../../components/CertificateModal';
import { exportContractorCertificateByCompanyId } from '../../lib/certificate';

interface ContractorDashboardProps {
  onNavigate: (route: AppRoute) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
  onVerifyCertificate?: (token: string) => void;
}

export const ContractorDashboard: React.FC<ContractorDashboardProps> = ({
  onNavigate,
  onNotify,
  onVerifyCertificate,
}) => {
  const { company, categories, user, refreshProfile } = useAuth();
  const [docs, setDocs] = useState<ContractorDocument[]>([]);
  const [history, setHistory] = useState<ContractorStatusHistory[]>([]);
  const [notifications, setNotifications] = useState<ContractorNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [renewOpen, setRenewOpen] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const [certOpen, setCertOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!company?.id || !user?.id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const client = requireSupabase();
      const [docRes, histRes, notifRes] = await Promise.all([
        client
          .from('contractor_documents')
          .select('*')
          .eq('company_id', company.id)
          .eq('is_current', true),
        client
          .from('contractor_status_history')
          .select('*')
          .eq('company_id', company.id)
          .eq('is_internal_only', false)
          .order('created_at', { ascending: false })
          .limit(8),
        client
          .from('contractor_notifications')
          .select('*')
          .eq('recipient_user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(5),
      ]);

      if (!active) return;
      setDocs((docRes.data as ContractorDocument[]) ?? []);
      setHistory((histRes.data as ContractorStatusHistory[]) ?? []);
      setNotifications((notifRes.data as ContractorNotification[]) ?? []);
      setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [company?.id, user?.id]);

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center space-y-4">
        <h1 className="font-display font-bold text-xl text-[#0B1F3A]">
          Profil Perusahaan Belum Terhubung
        </h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Akun Anda belum memiliki draf profil kontraktor. Buat profil perusahaan terlebih dahulu
          untuk memulai proses pendaftaran.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('contractor-profile')}
          className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
        >
          Mulai Profil Perusahaan
        </button>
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
  const uploadedTypes = new Set(docs.map((d) => d.document_type));
  const missingDocs = requiredDocs.filter((t) => !uploadedTypes.has(t));
  const expiredDocs = docs.filter((d) => isExpiredDate(d.expiry_date));
  const expiringSoonDocs = docs.filter(
    (d) => !isExpiredDate(d.expiry_date) && isExpiringWithinDays(d.expiry_date, 30)
  );
  const revisionDocs = docs.filter((d) => d.verification_status === 'REVISION_REQUIRED');

  const handleRenew = async () => {
    setRenewing(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('renew_contractor_registration', {
        p_company_id: company.id,
      });
      if (error) throw new Error(error.message);
      await refreshProfile();
      setRenewOpen(false);
      onNotify(
        'success',
        'Perpanjangan dimulai',
        'Silakan perbarui dokumen kedaluwarsa lalu ajukan kembali.'
      );
      onNavigate('contractor-documents');
    } catch (err) {
      onNotify('error', 'Gagal memulai perpanjangan', err instanceof Error ? err.message : undefined);
    } finally {
      setRenewing(false);
    }
  };

  const canParticipateTender =
    company.status === 'APPROVED' && !isExpiredDate(company.valid_until);

  const handleDirectPdfExport = async () => {
    setExportingPdf(true);
    try {
      const cert = await exportContractorCertificateByCompanyId(company.id);
      onNotify(
        'success',
        'Sertifikat PDF Landscape diunduh',
        `No. Sertifikat ${cert.certificate_number} dengan kode QR verifikasi resmi.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengekspor sertifikat PDF',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>{company.legal_entity_type}</span>
            <span aria-hidden="true">·</span>
            <span>{category?.name ?? 'Kategori belum dipilih'}</span>
            {company.application_number && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{company.application_number}</span>
              </>
            )}
          </div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight truncate">
            {company.company_name}
          </h1>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <StatusLabel status={company.status} />
            <span className="text-xs text-slate-600">{STATUS_META[company.status].description}</span>
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-2 shrink-0">
          <p className="text-xs text-slate-500">Nomor Registrasi Kontraktor FGI</p>
          <p className="font-mono font-semibold text-lg text-[#0B1F3A] tabular-nums">
            {company.registration_number ?? 'Belum Diterbitkan'}
          </p>
          {company.valid_until && (
            <p className="text-xs text-slate-600 tabular-nums">
              Berlaku hingga {formatDateID(company.valid_until)}
            </p>
          )}
          <div className="flex flex-wrap sm:justify-end gap-2 pt-1">
            {canParticipateTender && (
              <>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={handleDirectPdfExport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>{exportingPdf ? 'Mengekspor PDF...' : 'Ekspor PDF (Landscape)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCertOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-[#F4F6F9]"
                >
                  <span>Pratinjau &amp; Cetak</span>
                </button>
              </>
            )}
            {(company.status === 'DRAFT' || company.status === 'REVISION_REQUIRED') && (
              <button
                type="button"
                onClick={() => onNavigate('contractor-profile')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
              >
                <span>Lengkapi Pendaftaran</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {(company.status === 'EXPIRED' || company.status === 'APPROVED') && (
              <button
                type="button"
                onClick={() => setRenewOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-[#F4F6F9]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Perpanjang Registrasi</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Actionable Alerts */}
      {(revisionDocs.length > 0 || missingDocs.length > 0 || expiredDocs.length > 0 || company.rejection_reason || company.suspension_reason) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {revisionDocs.length > 0 && (
            <div className="bg-white border border-orange-200 rounded-lg p-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-orange-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-orange-900">
                  {revisionDocs.length} Dokumen Memerlukan Revisi
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  {revisionDocs
                    .map((d) => `${DOCUMENT_TYPE_LABELS[d.document_type]} (${d.reviewer_notes ?? 'perlu perbaikan'})`)
                    .join('; ')}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('contractor-documents')}
                  className="text-xs font-semibold text-[#0B1F3A] hover:underline mt-2"
                >
                  Perbaiki Dokumen
                </button>
              </div>
            </div>
          )}

          {missingDocs.length > 0 && (company.status === 'DRAFT' || company.status === 'REVISION_REQUIRED') && (
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-5 flex items-start gap-3">
              <FileWarning className="w-5 h-5 text-[#936D21] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0B1F3A]">
                  {missingDocs.length} Dokumen Wajib Belum Diunggah
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  {missingDocs.map((t) => DOCUMENT_TYPE_LABELS[t]).join(', ')}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('contractor-documents')}
                  className="text-xs font-semibold text-[#0B1F3A] hover:underline mt-2"
                >
                  Unggah Dokumen Sekarang
                </button>
              </div>
            </div>
          )}

          {(expiredDocs.length > 0 || expiringSoonDocs.length > 0) && (
            <div className="bg-white border border-amber-200 rounded-lg p-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0B1F3A]">
                  Perhatian Masa Berlaku Dokumen
                </p>
                <p className="text-xs text-slate-600 mt-1 tabular-nums">
                  {expiredDocs.length} dokumen kedaluwarsa · {expiringSoonDocs.length} dokumen akan
                  kedaluwarsa dalam 30 hari.
                </p>
              </div>
            </div>
          )}

          {(company.rejection_reason || company.suspension_reason) && (
            <div className="bg-white border border-red-200 rounded-lg p-5">
              <p className="text-sm font-semibold text-red-800">
                {company.status === 'SUSPENDED' ? 'Alasan Penangguhan' : 'Catatan Penolakan'}
              </p>
              <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                {company.suspension_reason ?? company.rejection_reason}
              </p>
            </div>
          )}
        </div>
      )}

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
          <p className="text-xs text-slate-500">Kelengkapan Dokumen</p>
          <p className="font-display font-bold text-2xl text-[#0B1F3A] mt-1 tabular-nums">
            {requiredDocs.length - missingDocs.length}/{requiredDocs.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Dokumen wajib terunggah</p>
        </div>
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
          <p className="text-xs text-slate-500">Dokumen Terverifikasi</p>
          <p className="font-display font-bold text-2xl text-emerald-700 mt-1 tabular-nums">
            {docs.filter((d) => d.verification_status === 'VERIFIED').length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Dari {docs.length} dokumen aktif</p>
        </div>
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
          <p className="text-xs text-slate-500">Tahap Saat Ini</p>
          <p className="font-display font-bold text-2xl text-[#0B1F3A] mt-1 tabular-nums">
            {company.current_step}/9
          </p>
          <p className="text-xs text-slate-500 mt-1 truncate">
            {PROGRESS_STEPS.find((s) => s.step === company.current_step)?.label}
          </p>
        </div>
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
          <p className="text-xs text-slate-500">Kelayakan Tender FGI</p>
          <p
            className={`font-display font-bold text-lg mt-1.5 ${
              canParticipateTender ? 'text-emerald-700' : 'text-slate-600'
            }`}
          >
            {canParticipateTender ? 'Memenuhi Syarat' : 'Belum Aktif'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {canParticipateTender
              ? 'Dapat mengikuti tender sesuai klasifikasi'
              : 'Menunggu persetujuan akhir'}
          </p>
        </div>
      </div>

      {/* 9-Step Verification Progress Tracker */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A] mb-5">
          Progress Verifikasi Kontraktor
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
          {PROGRESS_STEPS.map((item) => {
            const completed = company.current_step > item.step || (company.status === 'APPROVED' && item.step === 9);
            const current = company.current_step === item.step && company.status !== 'APPROVED';
            return (
              <div
                key={item.step}
                className={`flex items-start gap-3 p-3 rounded-md border ${
                  current
                    ? 'border-[#B88A2E] bg-[#FCF9F0]'
                    : completed
                    ? 'border-[#DFE4EC] bg-white'
                    : 'border-[#DFE4EC]/70 bg-[#F4F6F9]/60'
                }`}
              >
                {completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : current ? (
                  <Circle className="w-4 h-4 text-[#B88A2E] fill-[#B88A2E]/20 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p
                    className={`text-xs font-semibold ${
                      completed || current ? 'text-[#0B1F3A]' : 'text-slate-500'
                    }`}
                  >
                    {item.step}. {item.label}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Activity Timeline & Recent Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A] mb-4">
            Riwayat Aktivitas &amp; Status
          </h2>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Belum ada riwayat aktivitas tercatat.
            </p>
          ) : (
            <div className="divide-y divide-[#DFE4EC]">
              {history.map((item) => (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#0B1F3A]">
                      {item.action.replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-500 tabular-nums shrink-0">
                      {formatDateID(item.created_at)}
                    </span>
                  </div>
                  {item.notes && (
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.notes}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="font-display font-semibold text-base text-[#0B1F3A] inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#B88A2E]" />
              <span>Notifikasi Terbaru</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('contractor-notifications')}
              className="text-xs font-semibold text-[#0B1F3A] hover:underline"
            >
              Lihat Semua
            </button>
          </div>
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">Belum ada notifikasi baru.</p>
          ) : (
            <div className="divide-y divide-[#DFE4EC]">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-xs ${
                        n.is_read ? 'font-medium text-slate-700' : 'font-semibold text-[#0B1F3A]'
                      }`}
                    >
                      {n.title}
                    </p>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      {formatDateID(n.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* E-Procurement Tender Eligibility Section */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
          Integrasi Modul E-Procurement
        </h2>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          Hanya kontraktor berstatus <strong>APPROVED</strong> dengan masa berlaku aktif yang dapat
          mengikuti Public Tender, Request for Quotation (RFQ), Bid Submission, serta menerima
          Purchase Order dan Subcontract Agreement sesuai klasifikasi yang disetujui.
        </p>
        <div className="mt-4 pt-4 border-t border-[#DFE4EC] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-600">
            Status Akses Tender:{' '}
            <strong className={canParticipateTender ? 'text-emerald-700' : 'text-slate-700'}>
              {canParticipateTender
                ? `Aktif (${company.registration_number})`
                : `Menunggu verifikasi (${STATUS_META[company.status].label})`}
            </strong>
          </span>
          {canParticipateTender ? (
            <button
              type="button"
              onClick={() => onNavigate('contractor-tenders')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
            >
              <Gavel className="w-3.5 h-3.5" />
              <span>Lihat Tender &amp; RFQ Terbuka</span>
            </button>
          ) : (
            <span className="text-slate-500">
              Kontraktor berstatus Ditangguhkan atau Kedaluwarsa otomatis diblokir dari tender baru.
            </span>
          )}
        </div>
      </div>

      <ConfirmModal
        open={renewOpen}
        title="Mulai Perpanjangan Registrasi"
        description="Status pendaftaran akan diubah menjadi Perlu Revisi agar Anda dapat memperbarui dokumen legalitas yang kedaluwarsa dan mengajukan evaluasi ulang."
        confirmLabel="Mulai Perpanjangan"
        variant="gold"
        loading={renewing}
        onConfirm={handleRenew}
        onClose={() => setRenewOpen(false)}
      />

      <CertificateModal
        open={certOpen}
        companyId={company.id}
        companyName={company.company_name}
        onClose={() => setCertOpen(false)}
        onVerifyRoute={onVerifyCertificate}
        onNotify={onNotify}
      />
    </div>
  );
};
