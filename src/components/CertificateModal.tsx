import React, { useEffect, useState } from 'react';
import {
  X,
  Printer,
  FileDown,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Ban,
  AlertTriangle,
} from 'lucide-react';
import { ContractorCertificate } from '../types/contractor';
import { requireSupabase } from '../lib/supabase';
import {
  buildCertificateVerifyUrl,
  generateCertificateQrDataUrl,
  generateContractorCertificatePDF,
} from '../lib/certificate';
import { FGI_ASSETS, formatDateID } from '../lib/constants';
import { ConfirmModal } from './ConfirmModal';

interface CertificateModalProps {
  open: boolean;
  companyId: string;
  companyName?: string;
  canRevoke?: boolean;
  onClose: () => void;
  onVerifyRoute?: (token: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  open,
  companyId,
  companyName,
  canRevoke = false,
  onClose,
  onVerifyRoute,
  onNotify,
}) => {
  const [cert, setCert] = useState<ContractorCertificate | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    if (!open || !companyId) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setCert(null);
      setQrUrl(null);
      try {
        const client = requireSupabase();
        const { data, error: rpcErr } = await client.rpc(
          'issue_or_get_contractor_certificate',
          { p_company_id: companyId }
        );
        if (rpcErr) throw new Error(rpcErr.message);
        const record = data as ContractorCertificate;
        const generatedQr = await generateCertificateQrDataUrl(record.verification_token, 320);
        if (!active) return;
        setCert(record);
        setQrUrl(generatedQr);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat sertifikat resmi dari server.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [open, companyId]);

  if (!open) return null;

  const verifyUrl = cert ? buildCertificateVerifyUrl(cert.verification_token) : '';

  const handleDownloadPdf = async () => {
    if (!cert) return;
    setExporting(true);
    try {
      await generateContractorCertificatePDF(cert);
      onNotify(
        'success',
        'Sertifikat PDF resmi diunduh',
        `No. Sertifikat ${cert.certificate_number} dengan kode QR verifikasi aktif.`
      );
    } catch (err) {
      onNotify('error', 'Gagal membuat PDF', err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  const handleCopyLink = async () => {
    if (!verifyUrl) return;
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      onNotify('success', 'Tautan verifikasi disalin');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin tautan');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleRevoke = async () => {
    if (!cert || !revokeReason.trim()) return;
    setRevoking(true);
    try {
      const client = requireSupabase();
      const { error: rpcErr } = await client.rpc('revoke_contractor_certificate', {
        p_certificate_id: cert.id,
        p_reason: revokeReason.trim(),
      });
      if (rpcErr) throw new Error(rpcErr.message);
      setRevokeOpen(false);
      setRevokeReason('');
      onNotify(
        'success',
        'Sertifikat berhasil dicabut',
        'Pemindaian kode QR lama sekarang otomatis menampilkan status Dicabut.'
      );
      onClose();
    } catch (err) {
      onNotify('error', 'Gagal mencabut sertifikat', err instanceof Error ? err.message : undefined);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-[#071528]/75 flex items-center justify-center p-4 overflow-y-auto print:bg-white print:p-0"
        role="dialog"
        aria-modal="true"
        aria-label="Sertifikat Resmi Kontraktor FGI"
      >
        <div className="bg-white border border-[#DFE4EC] rounded-lg max-w-5xl w-full overflow-hidden my-auto print:border-0 print:rounded-none print:max-w-none">
          {/* Toolbar (hidden when printing) */}
          <div className="px-6 py-4 border-b border-[#DFE4EC] flex flex-wrap items-center justify-between gap-3 bg-[#F4F6F9] print:hidden">
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base text-[#0B1F3A] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B88A2E]" />
                <span>Sertifikat Resmi Kontraktor FGI</span>
              </h2>
              <p className="text-xs text-slate-600 truncate">
                {cert
                  ? `${cert.certificate_number} · Kode Verifikasi: ${cert.verification_code}`
                  : companyName ?? 'Memuat sertifikat dari server...'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cert && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Disalin' : 'Salin Link QR'}</span>
                  </button>
                  {onVerifyRoute && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onVerifyRoute(cert.verification_token);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Uji Verifikasi</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleDownloadPdf}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{exporting ? 'Mengekspor PDF...' : 'Ekspor PDF (Landscape)'}</span>
                  </button>
                  {canRevoke && (
                    <button
                      type="button"
                      onClick={() => setRevokeOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-red-200 text-red-700 rounded-md hover:bg-red-50"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Cabut</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-500 hover:text-[#0B1F3A] rounded"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Preview Body */}
          <div className="p-6 bg-[#E9EDF3] overflow-x-auto print:p-0 print:bg-white">
            {loading && (
              <div className="bg-white rounded-lg border border-[#DFE4EC] p-16 text-center space-y-3">
                <div className="w-8 h-8 border-2 border-[#0B1F3A] border-t-[#B88A2E] rounded-full animate-spin mx-auto" />
                <p className="text-sm font-medium text-slate-600">
                  Menerbitkan dan memverifikasi tanda tangan digital sertifikat...
                </p>
              </div>
            )}

            {error && !loading && (
              <div className="bg-white rounded-lg border border-red-200 p-8 text-center space-y-3 max-w-xl mx-auto">
                <AlertTriangle className="w-8 h-8 text-red-700 mx-auto" />
                <p className="font-display font-semibold text-base text-[#0B1F3A]">
                  Sertifikat Tidak Dapat Diterbitkan
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">{error}</p>
              </div>
            )}

            {cert && qrUrl && !loading && (
              <div
                id="fgi-printable-certificate"
                className="mx-auto bg-white shadow-sm relative overflow-hidden"
                style={{ width: '100%', maxWidth: '920px', aspectRatio: '297 / 210' }}
              >
                {/* Outer Navy & Inner Gold Frames */}
                <div className="h-full w-full p-[10px] bg-white">
                  <div className="h-full w-full border-[5px] border-[#0B1F3A] p-[3px] flex flex-col">
                    <div className="h-full w-full border-[1.5px] border-[#B88A2E] flex flex-col overflow-hidden bg-white relative">
                      {/* Header Band */}
                      <div className="bg-[#0B1F3A] px-7 py-4 flex items-center justify-between gap-4 border-b-[4px] border-[#B88A2E]">
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="bg-white rounded p-1.5 shrink-0">
                            <img
                              src={FGI_ASSETS.logo}
                              alt="Logo Resmi PT Foresyndo Global Indonesia"
                              className="w-12 h-12 object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-display font-bold text-white text-lg tracking-wide leading-tight">
                              PT FORESYNDO GLOBAL INDONESIA
                            </p>
                            <p className="text-[#E8CE88] text-[11px] mt-0.5">
                              Sistem E-Procurement Konstruksi · Pendaftaran &amp; Verifikasi Rekanan Resmi
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[9px] uppercase tracking-wider text-slate-300">
                            Nomor Registrasi Kontraktor
                          </p>
                          <p className="font-mono font-bold text-white text-base tracking-wide tabular-nums mt-0.5">
                            {cert.registration_number}
                          </p>
                          <p className="font-mono text-[10px] text-[#E8CE88] tabular-nums">
                            {cert.certificate_number}
                          </p>
                        </div>
                      </div>

                      {/* Subtle architectural background grid */}
                      <div
                        className="flex-1 flex flex-col justify-between px-9 py-5 relative"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, rgba(11,31,58,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,31,58,0.03) 1px, transparent 1px)',
                          backgroundSize: '36px 36px',
                        }}
                      >
                        {/* Enterprise gold corner brackets */}
                        <span aria-hidden="true" className="absolute top-3 left-3 w-5 h-5 border-t-2 border-l-2 border-[#B88A2E]" />
                        <span aria-hidden="true" className="absolute top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-[#B88A2E]" />
                        <span aria-hidden="true" className="absolute bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-[#B88A2E]" />
                        <span aria-hidden="true" className="absolute bottom-3 right-3 w-5 h-5 border-b-2 border-r-2 border-[#B88A2E]" />

                        {/* Title */}
                        <div className="text-center">
                          <h3 className="font-display font-extrabold text-[#0B1F3A] text-2xl tracking-wide">
                            SERTIFIKAT REGISTRASI KONTRAKTOR
                          </h3>
                          <p className="text-[#936D21] text-xs mt-1">
                            Bukti Resmi Kelulusan Verifikasi Administrasi, Evaluasi Teknis, dan Evaluasi Keuangan
                          </p>
                          <div className="w-28 h-[1.5px] bg-[#B88A2E] mx-auto my-2.5" />
                          <p className="text-[11px] text-slate-600">
                            Dengan ini menyatakan bahwa badan usaha berikut telah terdaftar dan terverifikasi aktif:
                          </p>
                          <p className="font-display font-extrabold text-[#0B1F3A] text-xl tracking-wide mt-1.5 uppercase">
                            {cert.company_name_snapshot}
                          </p>
                          <div className="w-64 h-[1px] bg-[#B88A2E]/80 mx-auto mt-2" />
                        </div>

                        {/* Content Row */}
                        <div className="grid grid-cols-12 gap-6 items-center my-2">
                          <div className="col-span-8 space-y-2 text-[11px]">
                            {[
                              ['Bentuk Badan Usaha', cert.legal_entity_snapshot],
                              ['Kategori Utama', cert.category_name_snapshot],
                              [
                                'Bidang Pekerjaan',
                                cert.scope_names_snapshot?.length > 0
                                  ? cert.scope_names_snapshot.join(', ')
                                  : '—',
                              ],
                              ['Domisili Perusahaan', cert.domicile_snapshot ?? '—'],
                              ['Tanggal Persetujuan', formatDateID(cert.approved_at_snapshot)],
                              ['Berlaku Hingga', formatDateID(cert.valid_until_snapshot)],
                              ['Status Keanggotaan', 'AKTIF — MEMENUHI SYARAT TENDER FGI'],
                            ].map(([label, value]) => (
                              <div key={label} className="grid grid-cols-12 gap-2 items-start">
                                <span className="col-span-4 font-semibold text-slate-600">
                                  {label}
                                </span>
                                <span
                                  className={`col-span-8 ${
                                    label === 'Status Keanggotaan'
                                      ? 'font-bold text-emerald-700'
                                      : 'text-[#0F172A]'
                                  }`}
                                >
                                  : {value}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="col-span-4 flex justify-end">
                            <div className="w-[172px] bg-[#F4F6F9] border border-[#0B1F3A]/40 rounded-md p-3 text-center">
                              <div className="bg-white rounded p-1.5 inline-block border border-[#DFE4EC]">
                                <img
                                  src={qrUrl}
                                  alt="Kode QR Verifikasi Keaslian Sertifikat FGI"
                                  className="w-28 h-28 object-contain"
                                />
                              </div>
                              <p className="text-[9.5px] font-bold text-[#0B1F3A] tracking-wide mt-2">
                                VERIFIKASI KEASLIAN
                              </p>
                              <p className="font-mono text-[10px] font-bold text-[#936D21] mt-0.5 tabular-nums">
                                {cert.verification_code}
                              </p>
                              <p className="text-[8.5px] text-slate-600 leading-tight mt-0.5">
                                Pindai QR untuk cek status langsung di portal resmi FGI
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Electronic Verification Seal & Footer */}
                        <div className="space-y-2">
                          <div className="flex items-center gap-3.5 pt-1">
                            <div className="w-12 h-12 rounded-full border-2 border-[#0B1F3A] p-0.5 shrink-0 flex items-center justify-center bg-[#FCF9F0]">
                              <div className="w-full h-full rounded-full border border-[#B88A2E] flex flex-col items-center justify-center text-center leading-none">
                                <span className="text-[6px] font-bold text-[#0B1F3A] tracking-tight">VERIFIED</span>
                                <span className="text-[9px] font-extrabold text-[#936D21] my-0.5">FGI</span>
                                <span className="text-[5px] font-semibold text-[#0B1F3A]">E-PROC</span>
                              </div>
                            </div>
                            <div className="text-[9.5px] leading-snug">
                              <p className="font-bold text-[#0B1F3A]">
                                Diterbitkan &amp; Disetujui Secara Elektronik Oleh:
                              </p>
                              <p className="font-bold text-[#936D21]">
                                Divisi Pengadaan Korporat — PT Foresyndo Global Indonesia
                              </p>
                              <p className="text-[8.5px] text-slate-500">
                                Sah tanpa tanda tangan basah dan dilindungi sidik jari integritas SHA-256.
                              </p>
                            </div>
                          </div>
                          <div className="border-t border-[#DFE4EC] pt-2 flex items-end justify-between gap-4 text-[8.5px] text-slate-500">
                            <p className="font-mono text-slate-600">
                              SHA-256: {cert.sha256_fingerprint.slice(0, 36).toUpperCase()}... · KODE: {cert.verification_code} · NO: {cert.certificate_number}
                            </p>
                            <div className="text-right shrink-0 tabular-nums">
                              <span>Terbit: {formatDateID(cert.issued_at)} · Cetak: {formatDateID(new Date().toISOString())}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={revokeOpen}
        title="Cabut Sertifikat Resmi"
        description={
          cert
            ? `Sertifikat ${cert.certificate_number} akan dinonaktifkan secara permanen. Siapa pun yang memindai QR lama akan melihat status Dicabut.`
            : ''
        }
        confirmLabel="Cabut Sertifikat"
        variant="danger"
        loading={revoking}
        onConfirm={handleRevoke}
        onClose={() => setRevokeOpen(false)}
      >
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
          Alasan Pencabutan *
        </label>
        <textarea
          rows={3}
          value={revokeReason}
          onChange={(e) => setRevokeReason(e.target.value)}
          placeholder="Contoh: Perubahan legalitas perusahaan, sanksi kepatuhan, atau penerbitan ulang sertifikat."
          className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
        />
      </ConfirmModal>
    </>
  );
};
