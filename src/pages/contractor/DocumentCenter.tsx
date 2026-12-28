import React, { useCallback, useEffect, useState } from 'react';
import {
  UploadCloud,
  Eye,
  Download,
  Trash2,
  FileText,
  History,
  Lock,
} from 'lucide-react';
import { ContractorDocument, DocumentType } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { getPrivateDocumentSignedUrl, requireSupabase } from '../../lib/supabase';
import {
  ALLOWED_MIME_TYPES,
  DOCUMENT_TYPE_CATALOG,
  formatDateID,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  sanitizeFilename,
} from '../../lib/constants';
import { DocStatusLabel } from '../../components/StatusText';
import { ConfirmModal } from '../../components/ConfirmModal';

interface DocumentCenterProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const DocumentCenter: React.FC<DocumentCenterProps> = ({ onNotify }) => {
  const { company, categories } = useAuth();
  const [documents, setDocuments] = useState<ContractorDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingType, setUploadingType] = useState<DocumentType | null>(null);
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [activeDocType, setActiveDocType] = useState<DocumentType>('AKTA_PENDIRIAN');
  const [docTitle, setDocTitle] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<{ url: string; title: string; mime: string } | null>(
    null
  );
  const [historyType, setHistoryType] = useState<DocumentType | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContractorDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canModify = Boolean(
    company && ['DRAFT', 'REVISION_REQUIRED'].includes(company.status)
  );
  const category = categories.find((c) => c.id === company?.category_id);
  const requiredSet = new Set<DocumentType>(
    category?.required_document_types ?? [
      'AKTA_PENDIRIAN',
      'NIB',
      'NPWP',
      'SBU',
      'LAPORAN_KEUANGAN',
      'PENGALAMAN_PROYEK',
    ]
  );

  const loadDocuments = useCallback(async () => {
    if (!company?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const client = requireSupabase();
    const { data, error } = await client
      .from('contractor_documents')
      .select('*')
      .eq('company_id', company.id)
      .order('created_at', { ascending: false });

    if (error) {
      onNotify('error', 'Gagal memuat dokumen', error.message);
    } else {
      setDocuments((data as ContractorDocument[]) ?? []);
    }
    setLoading(false);
  }, [company?.id, onNotify]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const handleUploadFile = async (file: File, docType: DocumentType) => {
    if (!company?.id) return;
    if (!canModify) {
      onNotify('error', 'Dokumen terkunci', `Tidak dapat mengunggah ulang pada status ${company.status}.`);
      return;
    }
    if (!ALLOWED_MIME_TYPES.includes(file.type as (typeof ALLOWED_MIME_TYPES)[number])) {
      onNotify('error', 'Format file ditolak', 'Hanya mendukung file PDF, JPG, dan PNG.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      onNotify('error', 'Ukuran file melebihi batas', 'Ukuran maksimum adalah 10 MB per file.');
      return;
    }

    setUploadingType(docType);
    try {
      const client = requireSupabase();
      const safeName = `${Date.now()}_${sanitizeFilename(file.name)}`;
      const storagePath = `${company.id}/${docType}/${safeName}`;

      const { error: uploadError } = await client.storage
        .from('fgi-contractor-documents')
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) throw new Error(uploadError.message);

      const { error: rpcError } = await client.rpc('upload_contractor_document', {
        p_company_id: company.id,
        p_document_type: docType,
        p_storage_path: storagePath,
        p_original_filename: file.name,
        p_mime_type: file.type,
        p_file_size_bytes: file.size,
        p_document_title: docTitle.trim() || file.name,
        p_issue_date: issueDate || null,
        p_expiry_date: expiryDate || null,
      });

      if (rpcError) {
        // Attempt rollback in private bucket if metadata RPC fails
        await client.storage.from('fgi-contractor-documents').remove([storagePath]);
        throw new Error(rpcError.message);
      }

      setDocTitle('');
      setIssueDate('');
      setExpiryDate('');
      await loadDocuments();
      onNotify('success', 'Dokumen berhasil diunggah', `${file.name} tersimpan di penyimpanan privat.`);
    } catch (err) {
      onNotify('error', 'Gagal mengunggah dokumen', err instanceof Error ? err.message : undefined);
    } finally {
      setUploadingType(null);
    }
  };

  const handlePreview = async (doc: ContractorDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(doc.id, doc.storage_path);
      setPreviewUrl({ url, title: doc.original_filename, mime: doc.mime_type });
    } catch (err) {
      onNotify('error', 'Gagal membuka pratinjau', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDownload = async (doc: ContractorDocument) => {
    try {
      const url = await getPrivateDocumentSignedUrl(
        doc.id,
        doc.storage_path,
        doc.original_filename
      );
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

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const client = requireSupabase();
      const { error: dbErr } = await client
        .from('contractor_documents')
        .delete()
        .eq('id', deleteTarget.id);
      if (dbErr) throw new Error(dbErr.message);

      await client.storage.from('fgi-contractor-documents').remove([deleteTarget.storage_path]);
      setDeleteTarget(null);
      await loadDocuments();
      onNotify('success', 'Dokumen dihapus', `${deleteTarget.original_filename} telah dihapus.`);
    } catch (err) {
      onNotify('error', 'Gagal menghapus dokumen', err instanceof Error ? err.message : undefined);
    } finally {
      setDeleting(false);
    }
  };

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center text-sm text-slate-600">
        Lengkapi profil perusahaan terlebih dahulu sebelum mengunggah dokumen.
      </div>
    );
  }

  const currentDocs = documents.filter((d) => d.is_current);
  const revisionHistoryDocs = historyType
    ? documents.filter((d) => d.document_type === historyType)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Pusat Unggah Dokumen
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Dokumen disimpan pada bucket privat <code className="font-mono text-xs">fgi-contractor-documents</code>{' '}
            dan hanya dapat diakses menggunakan signed URL berbatas waktu.
          </p>
        </div>
        {!canModify && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#936D21]">
            <Lock className="w-4 h-4" />
            <span>Terkunci ({company.status})</span>
          </span>
        )}
      </div>

      {/* Upload Form Panel */}
      {canModify && (
        <section className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Unggah atau Ganti Dokumen
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="doc-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jenis Dokumen
              </label>
              <select
                id="doc-type"
                value={activeDocType}
                onChange={(e) => setActiveDocType(e.target.value as DocumentType)}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
              >
                {DOCUMENT_TYPE_CATALOG.map((d) => (
                  <option key={d.type} value={d.type}>
                    {d.label} {requiredSet.has(d.type) ? '(Wajib)' : '(Opsional)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="doc-issue" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Terbit
              </label>
              <input
                id="doc-issue"
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label htmlFor="doc-expiry" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Kedaluwarsa
              </label>
              <input
                id="doc-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
          </div>

          <div>
            <label htmlFor="doc-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Judul / Keterangan Singkat (Opsional)
            </label>
            <input
              id="doc-title"
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="Contoh: SBU Gedung Kualifikasi Menengah 2026"
              className="w-full max-w-lg px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleUploadFile(file, activeDocType);
            }}
            className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
              dragActive
                ? 'border-[#B88A2E] bg-[#FCF9F0]'
                : 'border-[#DFE4EC] bg-[#F4F6F9]/50'
            }`}
          >
            <UploadCloud className="w-8 h-8 text-[#0B1F3A] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#0B1F3A]">
              {uploadingType
                ? 'Mengunggah ke penyimpanan privat...'
                : 'Tarik & lepas file di sini, atau pilih file'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Format yang diterima: PDF, JPG, PNG · Maksimum 10 MB per file
            </p>
            <label className="mt-4 inline-block px-4 py-2 text-xs font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md cursor-pointer">
              Pilih File Dokumen
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="sr-only"
                disabled={Boolean(uploadingType)}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadFile(file, activeDocType);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </section>
      )}

      {/* Checklist Table */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DFE4EC] flex items-center justify-between gap-4">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Daftar Dokumen Persyaratan
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {currentDocs.length} dokumen aktif terunggah
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Dokumen</th>
                  <th className="py-3 px-4">File Aktif</th>
                  <th className="py-3 px-4">Berlaku Hingga</th>
                  <th className="py-3 px-4">Status Verifikasi</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC] text-xs">
                {DOCUMENT_TYPE_CATALOG.map((catalog) => {
                  const matching = currentDocs.filter((d) => d.document_type === catalog.type);
                  const primary = matching[0];
                  const isRequired = requiredSet.has(catalog.type);
                  const totalVersions = documents.filter(
                    (d) => d.document_type === catalog.type
                  ).length;

                  return (
                    <tr key={catalog.type} className="hover:bg-[#F4F6F9]/50">
                      <td className="py-3.5 px-4 align-top">
                        <p className="font-semibold text-[#0B1F3A]">
                          {catalog.label}
                          {isRequired && <span className="text-red-700 ml-1">*</span>}
                        </p>
                        <p className="text-slate-500 mt-0.5 max-w-xs leading-snug">
                          {catalog.description}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        {primary ? (
                          <div>
                            <p className="inline-flex items-center gap-1.5 font-medium text-[#0F172A]">
                              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[200px]">
                                {primary.original_filename}
                              </span>
                            </p>
                            <p className="text-slate-500 mt-0.5 tabular-nums">
                              v{primary.version_number} · {formatFileSize(primary.file_size_bytes)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {isRequired ? 'Belum diunggah (wajib)' : 'Belum diunggah'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top tabular-nums text-slate-700 whitespace-nowrap">
                        {primary?.expiry_date ? formatDateID(primary.expiry_date) : '—'}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        {primary ? (
                          <div>
                            <DocStatusLabel status={primary.verification_status} />
                            {primary.reviewer_notes && (
                              <p className="text-[11px] text-orange-800 mt-1 max-w-[220px]">
                                Catatan: {primary.reviewer_notes}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {primary && (
                            <>
                              <button
                                type="button"
                                onClick={() => handlePreview(primary)}
                                className="p-1.5 text-slate-600 hover:text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-white"
                                title="Pratinjau"
                                aria-label={`Pratinjau ${primary.original_filename}`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownload(primary)}
                                className="p-1.5 text-slate-600 hover:text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-white"
                                title="Unduh"
                                aria-label={`Unduh ${primary.original_filename}`}
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              {totalVersions > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setHistoryType(catalog.type)}
                                  className="p-1.5 text-slate-600 hover:text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-white"
                                  title="Riwayat Revisi"
                                  aria-label={`Riwayat revisi ${catalog.label}`}
                                >
                                  <History className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canModify &&
                                ['PENDING', 'REVISION_REQUIRED'].includes(
                                  primary.verification_status
                                ) && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(primary)}
                                    className="p-1.5 text-red-700 hover:bg-red-50 border border-red-200 rounded"
                                    title="Hapus"
                                    aria-label={`Hapus ${primary.original_filename}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                            </>
                          )}
                          {!primary && canModify && (
                            <button
                              type="button"
                              onClick={() => setActiveDocType(catalog.type)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-white"
                            >
                              Pilih Jenis
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Preview Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-[#071528]/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#DFE4EC] rounded-lg max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DFE4EC] flex items-center justify-between gap-4">
              <p className="text-sm font-semibold text-[#0B1F3A] truncate">{previewUrl.title}</p>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A]"
              >
                Tutup
              </button>
            </div>
            <div className="flex-1 bg-[#F4F6F9] overflow-auto flex items-center justify-center p-4 min-h-[420px]">
              {previewUrl.mime === 'application/pdf' ? (
                <iframe
                  src={previewUrl.url}
                  title={previewUrl.title}
                  className="w-full h-[65vh] border border-[#DFE4EC] bg-white rounded"
                />
              ) : (
                <img
                  src={previewUrl.url}
                  alt={previewUrl.title}
                  className="max-h-[65vh] w-auto object-contain rounded border border-[#DFE4EC]"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      <ConfirmModal
        open={Boolean(historyType)}
        title={`Riwayat Revisi Dokumen`}
        description={
          historyType
            ? `Daftar seluruh versi yang pernah diunggah untuk ${DOCUMENT_TYPE_CATALOG.find((c) => c.type === historyType)?.label ?? historyType}.`
            : ''
        }
        confirmLabel="Tutup"
        cancelLabel="Selesai"
        onConfirm={() => setHistoryType(null)}
        onClose={() => setHistoryType(null)}
      >
        <div className="divide-y divide-[#DFE4EC] max-h-72 overflow-y-auto text-xs">
          {revisionHistoryDocs.map((d) => (
            <div key={d.id} className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-[#0B1F3A]">
                  v{d.version_number} · {d.original_filename}
                </p>
                <p className="text-slate-500 mt-0.5 tabular-nums">
                  {formatDateID(d.created_at)} · {d.is_current ? 'Versi Aktif' : 'Arsip'}
                </p>
              </div>
              <DocStatusLabel status={d.verification_status} />
            </div>
          ))}
        </div>
      </ConfirmModal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Dokumen"
        description={`Yakin ingin menghapus ${deleteTarget?.original_filename}? Tindakan ini juga menghapus file dari penyimpanan privat.`}
        confirmLabel="Hapus Dokumen"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};
