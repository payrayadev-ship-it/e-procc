import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldAlert,
  FileDown,
} from 'lucide-react';
import {
  ContractorCompany,
  ContractorDocument,
  ContractorEquipment,
  ContractorExperience,
  ContractorFinancialProfile,
  ContractorPersonnel,
  ContractorReview,
  ContractorStatusHistory,
  EvaluationSetting,
} from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { getPrivateDocumentSignedUrl, requireSupabase } from '../../lib/supabase';
import {
  calculateWeightedScore,
  DOC_STATUS_META,
  DOCUMENT_TYPE_LABELS,
  FINANCIAL_RUBRIC,
  formatCurrencyIDR,
  formatDateID,
  formatFileSize,
  isExpiredDate,
  REVIEW_DECISION_LABELS,
  REVIEW_STAGE_LABELS,
  TECHNICAL_RUBRIC,
} from '../../lib/constants';
import { DocStatusLabel, StatusLabel } from '../../components/StatusText';
import { ConfirmModal } from '../../components/ConfirmModal';
import { CertificateModal } from '../../components/CertificateModal';
import { exportContractorCertificateByCompanyId } from '../../lib/certificate';

interface AdminContractorDetailProps {
  companyId: string;
  onBack: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
  onVerifyCertificate?: (token: string) => void;
}

export const AdminContractorDetail: React.FC<AdminContractorDetailProps> = ({
  companyId,
  onBack,
  onNotify,
  onVerifyCertificate,
}) => {
  const { adminProfile, categories, scopes } = useAuth();
  const role = adminProfile?.role;
  const canViewFinancial = Boolean(
    role && ['FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'].includes(role)
  );
  const canAdminReview = Boolean(role && ['PROCUREMENT', 'SUPER_ADMIN'].includes(role));
  const canTechEval = Boolean(role && ['TECHNICAL_REVIEWER', 'SUPER_ADMIN'].includes(role));
  const canFinEval = Boolean(role && ['FINANCE_REVIEWER', 'SUPER_ADMIN'].includes(role));
  const canApprove = Boolean(role && ['APPROVER', 'SUPER_ADMIN'].includes(role));

  const [tab, setTab] = useState<'admin' | 'technical' | 'financial' | 'approval'>('admin');
  const [company, setCompany] = useState<ContractorCompany | null>(null);
  const [scopeNames, setScopeNames] = useState<string[]>([]);
  const [docs, setDocs] = useState<ContractorDocument[]>([]);
  const [experiences, setExperiences] = useState<ContractorExperience[]>([]);
  const [equipment, setEquipment] = useState<ContractorEquipment[]>([]);
  const [personnel, setPersonnel] = useState<ContractorPersonnel[]>([]);
  const [financial, setFinancial] = useState<ContractorFinancialProfile | null>(null);
  const [reviews, setReviews] = useState<ContractorReview[]>([]);
  const [history, setHistory] = useState<ContractorStatusHistory[]>([]);
  const [evalSettings, setEvalSettings] = useState<EvaluationSetting[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string; mime: string } | null>(null);
  const [certOpen, setCertOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Weighted Rubric States
  const [adminNotes, setAdminNotes] = useState('');
  const [techCriteria, setTechCriteria] = useState<Record<string, number>>({
    pengalaman_proyek: 75,
    kompetensi_personel: 75,
    peralatan: 75,
    kesesuaian_klasifikasi: 75,
  });
  const [techNotes, setTechNotes] = useState('');
  const [finCriteria, setFinCriteria] = useState<Record<string, number>>({
    modal_ekuitas: 75,
    kemampuan_keuangan: 75,
    referensi_bank: 75,
    rekam_jejak_kontrak: 75,
  });
  const [finRisk, setFinRisk] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('LOW');
  const [finNotes, setFinNotes] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [validityMonths, setValidityMonths] = useState('24');
  const [docNoteModal, setDocNoteModal] = useState<{
    doc: ContractorDocument;
    status: 'VERIFIED' | 'REVISION_REQUIRED' | 'REJECTED';
  } | null>(null);
  const [docNoteText, setDocNoteText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const client = requireSupabase();
      const [cRes, dRes, expRes, eqRes, hrRes, revRes, histRes, scRes, setRes] = await Promise.all([
        client.from('contractor_companies').select('*').eq('id', companyId).single(),
        client.from('contractor_documents').select('*').eq('company_id', companyId).eq('is_current', true),
        client.from('contractor_experiences').select('*').eq('company_id', companyId),
        client.from('contractor_equipment').select('*').eq('company_id', companyId),
        client.from('contractor_personnel').select('*').eq('company_id', companyId),
        client.from('contractor_reviews').select('*').eq('company_id', companyId).order('reviewed_at', { ascending: false }),
        client.from('contractor_status_history').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
        client.from('contractor_company_scopes').select('scope_id').eq('company_id', companyId),
        client.from('contractor_evaluation_settings').select('*'),
      ]);

      if (cRes.error) throw new Error(cRes.error.message);
      setCompany(cRes.data as ContractorCompany);
      setDocs((dRes.data as ContractorDocument[]) ?? []);
      setExperiences((expRes.data as ContractorExperience[]) ?? []);
      setEquipment((eqRes.data as ContractorEquipment[]) ?? []);
      setPersonnel((hrRes.data as ContractorPersonnel[]) ?? []);
      setReviews((revRes.data as ContractorReview[]) ?? []);
      setHistory((histRes.data as ContractorStatusHistory[]) ?? []);
      setEvalSettings((setRes.data as EvaluationSetting[]) ?? []);

      const linkedIds = new Set((scRes.data ?? []).map((r) => r.scope_id as string));
      setScopeNames(scopes.filter((s) => linkedIds.has(s.id)).map((s) => s.name));

      if (canViewFinancial) {
        const finRes = await client
          .from('contractor_financial_profiles')
          .select('*')
          .eq('company_id', companyId)
          .maybeSingle();
        setFinancial((finRes.data as ContractorFinancialProfile) ?? null);
      } else {
        setFinancial(null);
      }
    } catch (err) {
      onNotify('error', 'Gagal memuat detail kontraktor', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [companyId, canViewFinancial, scopes, onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const techPassing =
    evalSettings.find((s) => s.setting_key === 'TECHNICAL_EVALUATION')?.minimum_passing_score ?? 70;
  const finPassing =
    evalSettings.find((s) => s.setting_key === 'FINANCIAL_EVALUATION')?.minimum_passing_score ?? 70;

  const techWeightedScore = calculateWeightedScore(TECHNICAL_RUBRIC, techCriteria);
  const finWeightedScore = calculateWeightedScore(FINANCIAL_RUBRIC, finCriteria);

  const handlePreviewDoc = async (doc: ContractorDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.id, doc.storage_path);
      setPreviewDoc({ url, title: doc.original_filename, mime: doc.mime_type });
    } catch (err) {
      onNotify('error', 'Akses dokumen ditolak', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDownloadDoc = async (doc: ContractorDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.id, doc.storage_path, doc.original_filename);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.original_filename;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      onNotify('error', 'Gagal mengunduh dokumen', err instanceof Error ? err.message : undefined);
    }
  };

  const handleVerifyDoc = async () => {
    if (!docNoteModal) return;
    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('verify_contractor_document', {
        p_document_id: docNoteModal.doc.id,
        p_status: docNoteModal.status,
        p_notes: docNoteText.trim() || null,
      });
      if (error) throw new Error(error.message);
      setDocNoteModal(null);
      setDocNoteText('');
      await loadAll();
      onNotify('success', 'Status dokumen diperbarui');
    } catch (err) {
      onNotify('error', 'Gagal memverifikasi dokumen', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const runRpc = async (fnName: string, params: Record<string, unknown>, successMsg: string) => {
    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc(fnName, params);
      if (error) throw new Error(error.message);
      await loadAll();
      onNotify('success', successMsg);
    } catch (err) {
      onNotify('error', 'Operasi ditolak', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 h-64 animate-pulse" />;
  }

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center">
        <p className="text-sm text-slate-600">Data kontraktor tidak ditemukan.</p>
        <button type="button" onClick={onBack} className="mt-4 text-sm font-semibold text-[#0B1F3A] hover:underline">
          Kembali ke daftar
        </button>
      </div>
    );
  }

  const category = categories.find((c) => c.id === company.category_id);
  const canPrintCert = company.status === 'APPROVED' && !isExpiredDate(company.valid_until);

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B1F3A]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali ke Database Kontraktor</span>
      </button>

      {/* Header */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-slate-500 tabular-nums">
            {company.application_number ?? 'DRAF'} · {company.registration_number ?? 'Belum Terbit'}
          </p>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] mt-1">{company.company_name}</h1>
          <p className="text-xs text-slate-600 mt-1">
            {company.legal_entity_type} · {category?.name ?? '—'} · NIB: {company.nib ?? '—'} · NPWP:{' '}
            {company.npwp ?? '—'}
          </p>
        </div>
        <div className="flex flex-col sm:items-end gap-2">
          <StatusLabel status={company.status} />
          <p className="text-xs text-slate-500 tabular-nums">
            Berlaku hingga: {formatDateID(company.valid_until)}
          </p>
          {canPrintCert && (
            <div className="flex flex-wrap sm:justify-end gap-2">
              <button
                type="button"
                disabled={exportingPdf}
                onClick={async () => {
                  setExportingPdf(true);
                  try {
                    const cert = await exportContractorCertificateByCompanyId(company.id);
                    onNotify(
                      'success',
                      'Sertifikat PDF Landscape diunduh',
                      `${company.company_name} (${cert.certificate_number})`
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
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{exportingPdf ? 'Mengekspor...' : 'Ekspor PDF (Landscape)'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCertOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-[#F4F6F9]"
              >
                <span>Pratinjau &amp; Cetak</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Stage Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'admin' as const, label: 'Administrasi & Dokumen' },
          { id: 'technical' as const, label: 'Evaluasi Teknis' },
          ...(canViewFinancial ? [{ id: 'financial' as const, label: 'Evaluasi Keuangan' }] : []),
          { id: 'approval' as const, label: 'Persetujuan & Audit' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === item.id ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-[#0B1F3A]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB: ADMINISTRATIVE */}
      {tab === 'admin' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Direktur Utama</p>
              <p className="font-semibold text-[#0F172A] mt-0.5">{company.director_name ?? '—'}</p>
            </div>
            <div>
              <p className="text-slate-500">PIC Perusahaan</p>
              <p className="font-semibold text-[#0F172A] mt-0.5">
                {company.pic_name} ({company.pic_position ?? 'PIC'})
              </p>
              <p className="text-slate-600">{company.pic_email} · {company.pic_phone}</p>
            </div>
            <div>
              <p className="text-slate-500">Alamat Kantor</p>
              <p className="text-[#0F172A] mt-0.5">
                {company.address ?? '—'}, {company.city ?? ''} {company.province ?? ''}
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DFE4EC]">
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
                Verifikasi Dokumen Legalitas ({docs.length})
              </h2>
            </div>
            {docs.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">Belum ada dokumen diunggah.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                      <th className="py-3 px-4">Jenis Dokumen</th>
                      <th className="py-3 px-4">File</th>
                      <th className="py-3 px-4">Kedaluwarsa</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE4EC]">
                    {docs.map((doc) => (
                      <tr key={doc.id}>
                        <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                          {DOCUMENT_TYPE_LABELS[doc.document_type]}
                        </td>
                        <td className="py-3 px-4">
                          {doc.original_filename}
                          <span className="block text-slate-500 tabular-nums">
                            v{doc.version_number} · {formatFileSize(doc.file_size_bytes)}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums">{formatDateID(doc.expiry_date)}</td>
                        <td className="py-3 px-4">
                          <DocStatusLabel status={doc.verification_status} />
                          {doc.reviewer_notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5">{doc.reviewer_notes}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button type="button" onClick={() => handlePreviewDoc(doc)} className="p-1.5 border border-[#DFE4EC] rounded hover:bg-slate-50" title="Pratinjau">
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => handleDownloadDoc(doc)} className="p-1.5 border border-[#DFE4EC] rounded hover:bg-slate-50" title="Unduh">
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => { setDocNoteModal({ doc, status: 'VERIFIED' }); setDocNoteText(''); }} className="p-1.5 border border-emerald-200 text-emerald-700 rounded hover:bg-emerald-50" title="Verifikasi">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => { setDocNoteModal({ doc, status: 'REVISION_REQUIRED' }); setDocNoteText(''); }} className="p-1.5 border border-orange-200 text-orange-700 rounded hover:bg-orange-50" title="Minta Revisi">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => { setDocNoteModal({ doc, status: 'REJECTED' }); setDocNoteText(''); }} className="p-1.5 border border-red-200 text-red-700 rounded hover:bg-red-50" title="Tolak">
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {canAdminReview && (
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
              <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                Keputusan Pemeriksaan Administrasi (Pengadaan)
              </h3>
              <textarea
                rows={2}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Catatan pemeriksaan legalitas, NIB, akta, dan NPWP..."
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_administrative_review',
                      { p_company_id: company.id, p_decision: 'PASSED', p_notes: adminNotes || null },
                      'Pemeriksaan administrasi lulus dan diteruskan ke evaluasi teknis & keuangan.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] disabled:opacity-50"
                >
                  Lulus Administrasi
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_administrative_review',
                      { p_company_id: company.id, p_decision: 'REVISION_REQUIRED', p_notes: adminNotes || 'Mohon lengkapi perbaikan dokumen.' },
                      'Permintaan revisi telah dikirim ke kontraktor.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-white border border-orange-300 text-orange-800 rounded-md hover:bg-orange-50 disabled:opacity-50"
                >
                  Minta Revisi
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: TECHNICAL WITH WEIGHTED RUBRIC */}
      {tab === 'technical' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
              <p className="text-xs text-slate-500">Pengalaman Proyek</p>
              <p className="font-display font-bold text-2xl text-[#0B1F3A] mt-1 tabular-nums">{experiences.length}</p>
            </div>
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
              <p className="text-xs text-slate-500">Daftar Peralatan</p>
              <p className="font-display font-bold text-2xl text-[#0B1F3A] mt-1 tabular-nums">{equipment.length}</p>
            </div>
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-5">
              <p className="text-xs text-slate-500">Tenaga Ahli Tercatat</p>
              <p className="font-display font-bold text-2xl text-[#0B1F3A] mt-1 tabular-nums">{personnel.length}</p>
            </div>
          </div>

          <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
            <h3 className="font-display font-semibold text-sm text-[#0B1F3A] mb-3">Portofolio Pengalaman Proyek</h3>
            {experiences.length === 0 ? (
              <p className="text-xs text-slate-500">Tidak ada pengalaman tercatat.</p>
            ) : (
              <div className="divide-y divide-[#DFE4EC] text-xs">
                {experiences.map((exp) => (
                  <div key={exp.id} className="py-2.5 flex justify-between gap-4">
                    <div>
                      <p className="font-semibold text-[#0B1F3A]">{exp.project_name}</p>
                      <p className="text-slate-500">{exp.project_owner} · {exp.location} · {exp.work_year}</p>
                    </div>
                    <p className="font-mono tabular-nums shrink-0">{formatCurrencyIDR(exp.contract_value)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {canTechEval && (
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#DFE4EC] pb-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    Lembar Penilaian Berbobot — Evaluasi Teknis
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Ambang batas kelulusan: {techPassing} / 100
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[11px] text-slate-500">Skor Akhir Berbobot</p>
                  <p
                    className={`font-mono font-bold text-2xl tabular-nums ${
                      techWeightedScore >= techPassing ? 'text-emerald-700' : 'text-orange-700'
                    }`}
                  >
                    {techWeightedScore.toFixed(2)}
                    <span className="text-xs font-sans font-semibold ml-2">
                      ({techWeightedScore >= techPassing ? 'Memenuhi' : 'Di Bawah Ambang'})
                    </span>
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#DFE4EC]">
                {TECHNICAL_RUBRIC.map((crit) => {
                  const val = techCriteria[crit.key] ?? 0;
                  const contrib = ((val * crit.weightPercent) / 100).toFixed(2);
                  return (
                    <div key={crit.key} className="py-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                      <div className="md:col-span-5">
                        <p className="text-xs font-semibold text-[#0B1F3A]">
                          {crit.label}{' '}
                          <span className="font-mono text-[#936D21]">({crit.weightPercent}%)</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{crit.description}</p>
                      </div>
                      <div className="md:col-span-4 flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={val}
                          onChange={(e) =>
                            setTechCriteria((prev) => ({ ...prev, [crit.key]: Number(e.target.value) }))
                          }
                          className="flex-1 accent-[#0B1F3A]"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={val}
                          onChange={(e) =>
                            setTechCriteria((prev) => ({
                              ...prev,
                              [crit.key]: Math.min(Math.max(Number(e.target.value) || 0, 0), 100),
                            }))
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums border border-[#DFE4EC] rounded text-center"
                        />
                      </div>
                      <div className="md:col-span-3 md:text-right text-xs font-mono text-slate-600 tabular-nums">
                        Kontribusi: <strong className="text-[#0B1F3A]">{contrib}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Catatan Evaluasi Teknis
                </label>
                <textarea
                  rows={2}
                  value={techNotes}
                  onChange={(e) => setTechNotes(e.target.value)}
                  placeholder="Kesimpulan kompetensi pengalaman, personel, dan peralatan..."
                  className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_technical_evaluation',
                      {
                        p_company_id: company.id,
                        p_score: techWeightedScore,
                        p_criteria_scores: techCriteria,
                        p_decision: 'PASSED',
                        p_notes: techNotes || null,
                      },
                      `Evaluasi teknis berhasil disimpan (skor ${techWeightedScore.toFixed(2)}).`
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] disabled:opacity-50"
                >
                  Lulus Evaluasi Teknis
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_technical_evaluation',
                      {
                        p_company_id: company.id,
                        p_score: techWeightedScore,
                        p_criteria_scores: techCriteria,
                        p_decision: 'REVISION_REQUIRED',
                        p_notes: techNotes || 'Perlu klarifikasi teknis.',
                      },
                      'Permintaan revisi teknis dikirim.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-white border border-orange-300 text-orange-800 rounded-md hover:bg-orange-50 disabled:opacity-50"
                >
                  Minta Revisi
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: FINANCIAL WITH WEIGHTED RUBRIC */}
      {tab === 'financial' && canViewFinancial && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
            <h3 className="font-display font-semibold text-base text-[#0B1F3A] mb-4">
              Profil Keuangan Perusahaan (Rahasia)
            </h3>
            {!financial ? (
              <p className="text-xs text-slate-500">Kontraktor belum mengisi profil keuangan.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
                <div>
                  <p className="text-slate-500">Modal Disetor</p>
                  <p className="font-mono font-semibold text-base text-[#0B1F3A] mt-1 tabular-nums">
                    {formatCurrencyIDR(financial.capital_amount)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Kemampuan Keuangan</p>
                  <p className="font-mono font-semibold text-base text-[#0B1F3A] mt-1 tabular-nums">
                    {formatCurrencyIDR(financial.financial_capacity)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Pendapatan Tahunan</p>
                  <p className="font-mono font-semibold text-base text-[#0B1F3A] mt-1 tabular-nums">
                    {formatCurrencyIDR(financial.annual_revenue)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Bank Referensi</p>
                  <p className="font-semibold text-[#0F172A] mt-1">
                    {financial.bank_name ?? '—'} {financial.bank_branch ? `(${financial.bank_branch})` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">No. Referensi Bank</p>
                  <p className="font-mono text-[#0F172A] mt-1">{financial.bank_reference_number ?? '—'}</p>
                </div>
                <div>
                  <p className="text-slate-500">Nilai Kontrak Tertinggi</p>
                  <p className="font-mono text-[#0F172A] mt-1 tabular-nums">
                    {formatCurrencyIDR(financial.max_contract_experience)}
                  </p>
                </div>
              </div>
            )}
          </div>

          {canFinEval && (
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#DFE4EC] pb-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    Lembar Penilaian Berbobot — Evaluasi Keuangan
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Ambang batas kelulusan: {finPassing} / 100
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[11px] text-slate-500">Skor Akhir Berbobot</p>
                  <p
                    className={`font-mono font-bold text-2xl tabular-nums ${
                      finWeightedScore >= finPassing ? 'text-emerald-700' : 'text-orange-700'
                    }`}
                  >
                    {finWeightedScore.toFixed(2)}
                    <span className="text-xs font-sans font-semibold ml-2">
                      ({finWeightedScore >= finPassing ? 'Memenuhi' : 'Di Bawah Ambang'})
                    </span>
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#DFE4EC]">
                {FINANCIAL_RUBRIC.map((crit) => {
                  const val = finCriteria[crit.key] ?? 0;
                  const contrib = ((val * crit.weightPercent) / 100).toFixed(2);
                  return (
                    <div key={crit.key} className="py-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                      <div className="md:col-span-5">
                        <p className="text-xs font-semibold text-[#0B1F3A]">
                          {crit.label}{' '}
                          <span className="font-mono text-[#936D21]">({crit.weightPercent}%)</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{crit.description}</p>
                      </div>
                      <div className="md:col-span-4 flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={val}
                          onChange={(e) =>
                            setFinCriteria((prev) => ({ ...prev, [crit.key]: Number(e.target.value) }))
                          }
                          className="flex-1 accent-[#B88A2E]"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={val}
                          onChange={(e) =>
                            setFinCriteria((prev) => ({
                              ...prev,
                              [crit.key]: Math.min(Math.max(Number(e.target.value) || 0, 0), 100),
                            }))
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums border border-[#DFE4EC] rounded text-center"
                        />
                      </div>
                      <div className="md:col-span-3 md:text-right text-xs font-mono text-slate-600 tabular-nums">
                        Kontribusi: <strong className="text-[#0B1F3A]">{contrib}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tingkat Risiko Finansial</label>
                  <select
                    value={finRisk}
                    onChange={(e) => setFinRisk(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
                  >
                    <option value="LOW">Rendah</option>
                    <option value="MEDIUM">Sedang</option>
                    <option value="HIGH">Tinggi</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Catatan Risiko Finansial</label>
                  <input
                    type="text"
                    value={finNotes}
                    onChange={(e) => setFinNotes(e.target.value)}
                    placeholder="Kesimpulan likuiditas, dukungan bank, dan kapasitas kredit..."
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_financial_evaluation',
                      {
                        p_company_id: company.id,
                        p_score: finWeightedScore,
                        p_risk_level: finRisk,
                        p_criteria_scores: finCriteria,
                        p_decision: 'PASSED',
                        p_notes: finNotes || null,
                      },
                      `Evaluasi keuangan berhasil disimpan (skor ${finWeightedScore.toFixed(2)}).`
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] disabled:opacity-50"
                >
                  Lulus Evaluasi Keuangan
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'submit_financial_evaluation',
                      {
                        p_company_id: company.id,
                        p_score: finWeightedScore,
                        p_risk_level: finRisk,
                        p_criteria_scores: finCriteria,
                        p_decision: 'REVISION_REQUIRED',
                        p_notes: finNotes || 'Perlu klarifikasi laporan keuangan.',
                      },
                      'Permintaan revisi keuangan dikirim.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-white border border-orange-300 text-orange-800 rounded-md hover:bg-orange-50 disabled:opacity-50"
                >
                  Minta Revisi
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: APPROVAL & AUDIT TRAIL */}
      {tab === 'approval' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
            <h3 className="font-display font-semibold text-base text-[#0B1F3A] mb-3">
              Ringkasan Hasil Evaluasi Internal
            </h3>
            {reviews.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada catatan evaluasi internal.</p>
            ) : (
              <div className="divide-y divide-[#DFE4EC] text-xs">
                {reviews.map((rev) => {
                  const entries = Object.entries(rev.criteria_scores ?? {});
                  return (
                    <div key={rev.id} className="py-3.5 space-y-2">
                      <div className="flex flex-wrap justify-between gap-3">
                        <div>
                          <p className="font-semibold text-[#0B1F3A]">
                            {REVIEW_STAGE_LABELS[rev.review_stage] ?? rev.review_stage} ·{' '}
                            {REVIEW_DECISION_LABELS[rev.decision] ?? rev.decision}
                          </p>
                          <p className="text-slate-600 mt-0.5">{rev.notes ?? '—'}</p>
                        </div>
                        <div className="text-right tabular-nums text-slate-500">
                          {rev.score !== null && (
                            <p className="font-mono text-[#0B1F3A] font-semibold">
                              Skor: {rev.score}
                            </p>
                          )}
                          <p>{formatDateID(rev.reviewed_at)}</p>
                        </div>
                      </div>
                      {entries.length > 0 && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 bg-[#F4F6F9] px-3 py-2 rounded">
                          {entries.map(([k, v]) => (
                            <span key={k} className="tabular-nums">
                              {k.replace(/_/g, ' ')}: <strong className="font-mono text-[#0B1F3A]">{v}</strong>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {canApprove && (
            <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
              <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-[#FCF9F0] border border-[#E5D3A8] p-3 rounded">
                <ShieldAlert className="w-4 h-4 text-[#936D21] shrink-0 mt-0.5" />
                <span>
                  Backend memverifikasi pemisahan wewenang (<em>segregation of duties</em>), seluruh dokumen
                  wajib berstatus Terverifikasi, dan menerbitkan nomor registrasi unik{' '}
                  <code className="font-mono">FGI-CTR-YYYY-00001</code> secara atomik.
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Masa Berlaku (Bulan)</label>
                  <input
                    type="number"
                    min={6}
                    max={60}
                    value={validityMonths}
                    onChange={(e) => setValidityMonths(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Catatan / Alasan Keputusan</label>
                  <input
                    type="text"
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="Wajib diisi jika menolak, menangguhkan, atau meminta revisi"
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    runRpc(
                      'approve_contractor',
                      {
                        p_company_id: company.id,
                        p_validity_months: Number(validityMonths) || 24,
                        p_notes: approvalNotes || null,
                      },
                      'Kontraktor disetujui dan nomor registrasi FGI diterbitkan.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50"
                >
                  Setujui Kontraktor
                </button>
                <button
                  type="button"
                  disabled={submitting || !approvalNotes.trim()}
                  onClick={() =>
                    runRpc(
                      'request_contractor_revision',
                      { p_company_id: company.id, p_notes: approvalNotes },
                      'Permintaan revisi dikirim.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-white border border-orange-300 text-orange-800 rounded-md hover:bg-orange-50 disabled:opacity-50"
                >
                  Kembalikan untuk Revisi
                </button>
                <button
                  type="button"
                  disabled={submitting || !approvalNotes.trim()}
                  onClick={() =>
                    runRpc(
                      'reject_contractor',
                      { p_company_id: company.id, p_reason: approvalNotes },
                      'Pendaftaran ditolak.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-white border border-red-300 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50"
                >
                  Tolak
                </button>
                <button
                  type="button"
                  disabled={submitting || !approvalNotes.trim()}
                  onClick={() =>
                    runRpc(
                      'suspend_contractor',
                      { p_company_id: company.id, p_reason: approvalNotes },
                      'Status kontraktor ditangguhkan.'
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 disabled:opacity-50"
                >
                  Tangguhkan
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
            <h3 className="font-display font-semibold text-base text-[#0B1F3A] mb-3">
              Jejak Audit Lengkap
            </h3>
            <div className="divide-y divide-[#DFE4EC] text-xs">
              {history.map((item) => (
                <div key={item.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#0B1F3A]">
                      {item.action.replace(/_/g, ' ')}{' '}
                      <span className="font-normal text-slate-500">({item.actor_role ?? 'sistem'})</span>
                    </p>
                    <p className="text-slate-600 mt-0.5">{item.notes ?? '—'}</p>
                  </div>
                  <span className="text-slate-500 tabular-nums">{formatDateID(item.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Document Verification Modal */}
      <ConfirmModal
        open={Boolean(docNoteModal)}
        title={`Konfirmasi Status Dokumen: ${docNoteModal ? DOC_STATUS_META[docNoteModal.status].label : ''}`}
        description={
          docNoteModal
            ? `${DOCUMENT_TYPE_LABELS[docNoteModal.doc.document_type]} — ${docNoteModal.doc.original_filename}`
            : ''
        }
        confirmLabel="Simpan Status"
        variant={
          docNoteModal?.status === 'REJECTED'
            ? 'danger'
            : docNoteModal?.status === 'REVISION_REQUIRED'
            ? 'gold'
            : 'navy'
        }
        loading={submitting}
        onConfirm={handleVerifyDoc}
        onClose={() => setDocNoteModal(null)}
      >
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
          Catatan Pemeriksa
        </label>
        <textarea
          rows={3}
          value={docNoteText}
          onChange={(e) => setDocNoteText(e.target.value)}
          placeholder="Berikan alasan atau catatan verifikasi..."
          className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
        />
      </ConfirmModal>

      {/* Signed URL Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-[#071528]/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-[#DFE4EC] rounded-lg max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DFE4EC] flex items-center justify-between gap-4">
              <p className="text-sm font-semibold text-[#0B1F3A] truncate">{previewDoc.title}</p>
              <button type="button" onClick={() => setPreviewDoc(null)} className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A]">
                Tutup
              </button>
            </div>
            <div className="flex-1 bg-[#F4F6F9] overflow-auto flex items-center justify-center p-4 min-h-[420px]">
              {previewDoc.mime === 'application/pdf' ? (
                <iframe src={previewDoc.url} title={previewDoc.title} className="w-full h-[65vh] border border-[#DFE4EC] bg-white rounded" />
              ) : (
                <img src={previewDoc.url} alt={previewDoc.title} className="max-h-[65vh] w-auto object-contain rounded border border-[#DFE4EC]" />
              )}
            </div>
          </div>
        </div>
      )}

      <CertificateModal
        open={certOpen}
        companyId={company.id}
        companyName={company.company_name}
        canRevoke={canApprove}
        onClose={() => setCertOpen(false)}
        onVerifyRoute={onVerifyCertificate}
        onNotify={onNotify}
      />
    </div>
  );
};
