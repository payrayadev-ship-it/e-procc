import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Gavel,
  CalendarClock,
  MapPin,
  CheckCircle2,
  Lock,
  Upload,
  FileText,
  Trash2,
  Download,
  AlertCircle,
  Plus,
  Eye,
  Paperclip,
} from 'lucide-react';
import {
  BidDocumentType,
  ProcurementBid,
  ProcurementBidDocument,
  ProcurementTender,
  ProcurementTenderDocument,
} from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import {
  formatSupabaseError,
  getTenderDocumentSignedUrl,
  getTenderPackageSignedUrl,
  requireSupabase,
} from '../../lib/supabase';
import {
  ALLOWED_TENDER_DOC_MIME_TYPES,
  BID_DOC_TYPE_LABELS,
  BID_DOCUMENT_CATALOG,
  BID_STATUS_LABELS,
  formatCurrencyIDR,
  formatDateID,
  formatFileSize,
  isExpiredDate,
  isInlinePreviewable,
  MAX_TENDER_DOC_BYTES,
  sanitizeFilename,
  TENDER_DOC_ACCEPT,
  TENDER_PACKAGE_DOC_LABELS,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from '../../lib/constants';
import { ConfirmModal } from '../../components/ConfirmModal';
import { DocumentPreviewModal, PreviewDocumentData } from '../../components/DocumentPreviewModal';

interface ContractorTendersPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

function inferAllowedMimeType(file: File): string | null {
  if ((ALLOWED_TENDER_DOC_MIME_TYPES as readonly string[]).includes(file.type)) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  return null;
}

function triggerSignedDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const ContractorTendersPage: React.FC<ContractorTendersPageProps> = ({ onNotify }) => {
  const { company, categories } = useAuth();
  const [tenders, setTenders] = useState<ProcurementTender[]>([]);
  const [myBids, setMyBids] = useState<Map<string, ProcurementBid>>(new Map());
  const [myDocs, setMyDocs] = useState<ProcurementBidDocument[]>([]);
  const [packageDocs, setPackageDocs] = useState<ProcurementTenderDocument[]>([]);
  const [docTableMissing, setDocTableMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  const [bidTarget, setBidTarget] = useState<ProcurementTender | null>(null);
  const [bidAmount, setBidAmount] = useState('');
  const [bidValidity, setBidValidity] = useState('60');
  const [bidNotes, setBidNotes] = useState('');
  const [otherDocLabel, setOtherDocLabel] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isEligible = Boolean(
    company && company.status === 'APPROVED' && !isExpiredDate(company.valid_until)
  );

  const load = useCallback(async () => {
    if (!company?.id || !isEligible) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const client = requireSupabase();
      const [tRes, bRes, dRes, pkgRes] = await Promise.all([
        client
          .from('procurement_tenders')
          .select('*')
          .in('status', ['PUBLISHED', 'CLOSED', 'AWARDED'])
          .order('submission_deadline', { ascending: true }),
        client
          .from('procurement_bids')
          .select('*')
          .eq('company_id', company.id),
        client
          .from('procurement_bid_documents')
          .select('*')
          .eq('company_id', company.id)
          .order('created_at', { ascending: true }),
        client
          .from('procurement_tender_documents')
          .select('*')
          .order('created_at', { ascending: true }),
      ]);

      if (!pkgRes.error && Array.isArray(pkgRes.data)) {
        setPackageDocs(pkgRes.data as ProcurementTenderDocument[]);
      } else {
        setPackageDocs([]);
      }

      if (tRes.error) {
        if (tRes.error.message.includes('procurement_tenders')) {
          throw new Error(
            'Modul Tender belum diaktifkan. Jalankan migrasi 005_tenders_and_rfq.sql di Supabase.'
          );
        }
        throw new Error(tRes.error.message);
      }

      if (dRes.error) {
        const missing =
          dRes.error.code === 'PGRST205' ||
          /procurement_bid_documents|does not exist/i.test(dRes.error.message);
        setDocTableMissing(missing);
        setMyDocs([]);
      } else {
        setDocTableMissing(false);
        setMyDocs((dRes.data as ProcurementBidDocument[]) ?? []);
      }

      setTenders((tRes.data as ProcurementTender[]) ?? []);
      const bidMap = new Map<string, ProcurementBid>();
      for (const b of (bRes.data as ProcurementBid[]) ?? []) {
        bidMap.set(b.tender_id, b);
      }
      setMyBids(bidMap);
    } catch (err) {
      onNotify('error', 'Gagal memuat daftar tender', formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [company?.id, isEligible, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const docsByTender = useMemo(() => {
    const map = new Map<string, ProcurementBidDocument[]>();
    for (const d of myDocs) {
      const list = map.get(d.tender_id) ?? [];
      list.push(d);
      map.set(d.tender_id, list);
    }
    return map;
  }, [myDocs]);

  const packageDocsByTender = useMemo(() => {
    const map = new Map<string, ProcurementTenderDocument[]>();
    for (const d of packageDocs) {
      const list = map.get(d.tender_id) ?? [];
      list.push(d);
      map.set(d.tender_id, list);
    }
    return map;
  }, [packageDocs]);

  const activeTenderDocs = useMemo(
    () => (bidTarget ? docsByTender.get(bidTarget.id) ?? [] : []),
    [bidTarget, docsByTender]
  );

  const requiredDocsStatus = useMemo(() => {
    const completedTypes = new Set<BidDocumentType>(
      activeTenderDocs.filter((d) => d.doc_type !== 'LAINNYA').map((d) => d.doc_type)
    );
    const missing = BID_DOCUMENT_CATALOG.filter((item) => !completedTypes.has(item.type));
    return {
      completedCount: BID_DOCUMENT_CATALOG.length - missing.length,
      totalCount: BID_DOCUMENT_CATALOG.length,
      missing,
      isComplete: missing.length === 0,
    };
  }, [activeTenderDocs]);

  const otherDocs = useMemo(
    () => activeTenderDocs.filter((d) => d.doc_type === 'LAINNYA'),
    [activeTenderDocs]
  );

  const openBidModal = (tender: ProcurementTender) => {
    const existing = myBids.get(tender.id);
    setBidTarget(tender);
    setBidAmount(existing ? String(existing.bid_amount) : '');
    setBidValidity(existing ? String(existing.validity_days) : '60');
    setBidNotes(existing?.technical_notes ?? '');
    setOtherDocLabel('');
  };

  const handleUploadBidDoc = async (docType: BidDocumentType, file: File | null) => {
    if (!file || !bidTarget || !company?.id) return;

    if (docTableMissing) {
      onNotify(
        'error',
        'Migrasi belum dijalankan',
        'Jalankan supabase/migrations/010_tender_bid_documents.sql di Supabase SQL Editor terlebih dahulu.'
      );
      return;
    }

    const mimeType = inferAllowedMimeType(file);
    if (!mimeType) {
      onNotify(
        'error',
        'Format file tidak didukung',
        'Gunakan format PDF, Excel (.xlsx/.xls), Word (.docx/.doc), JPG, atau PNG.'
      );
      return;
    }

    if (file.size <= 0 || file.size > MAX_TENDER_DOC_BYTES) {
      onNotify('error', 'Ukuran file melebihi batas', 'Ukuran maksimum dokumen penawaran adalah 20 MB.');
      return;
    }

    const previousDoc =
      docType !== 'LAINNYA'
        ? activeTenderDocs.find((d) => d.doc_type === docType) ?? null
        : null;

    const slotKey = docType === 'LAINNYA' ? 'LAINNYA' : docType;
    setUploadingSlot(slotKey);

    try {
      const client = requireSupabase();
      const safeName = sanitizeFilename(file.name);
      const storagePath = `${bidTarget.id}/${company.id}/${docType}/${Date.now()}_${safeName}`;

      const { error: uploadErr } = await client.storage
        .from('fgi-tender-documents')
        .upload(storagePath, file, {
          contentType: mimeType,
          upsert: false,
        });

      if (uploadErr) {
        if (/bucket not found/i.test(uploadErr.message)) {
          throw new Error(
            'Bucket fgi-tender-documents belum dibuat. Jalankan migrasi 010_tender_bid_documents.sql di Supabase.'
          );
        }
        throw new Error(uploadErr.message);
      }

      const labelToSave =
        docType === 'LAINNYA'
          ? otherDocLabel.trim() || file.name.replace(/\.[^/.]+$/, '')
          : BID_DOC_TYPE_LABELS[docType];

      const { data, error: rpcErr } = await client.rpc('attach_bid_document', {
        p_tender_id: bidTarget.id,
        p_company_id: company.id,
        p_doc_type: docType,
        p_storage_path: storagePath,
        p_original_filename: file.name,
        p_mime_type: mimeType,
        p_file_size_bytes: file.size,
        p_doc_label: labelToSave,
      });

      if (rpcErr) {
        // Best-effort cleanup of uploaded file if metadata RPC failed
        await client.storage.from('fgi-tender-documents').remove([storagePath]);
        throw new Error(rpcErr.message);
      }

      if (previousDoc && previousDoc.storage_path !== storagePath) {
        await client.storage.from('fgi-tender-documents').remove([previousDoc.storage_path]);
      }

      const savedDoc = data as ProcurementBidDocument;
      setMyDocs((prev) => {
        const filtered =
          docType !== 'LAINNYA'
            ? prev.filter(
                (d) =>
                  !(
                    d.tender_id === bidTarget.id &&
                    d.company_id === company.id &&
                    d.doc_type === docType
                  )
              )
            : prev;
        return [...filtered, savedDoc];
      });

      if (docType === 'LAINNYA') {
        setOtherDocLabel('');
      }

      onNotify('success', `${BID_DOC_TYPE_LABELS[docType]} berhasil diunggah`, file.name);
    } catch (err) {
      onNotify('error', 'Gagal mengunggah dokumen', formatSupabaseError(err));
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleDeleteDoc = async (doc: ProcurementBidDocument) => {
    setDeletingDocId(doc.id);
    try {
      const client = requireSupabase();
      const { data: pathData, error } = await client.rpc('delete_bid_document', {
        p_document_id: doc.id,
      });
      if (error) throw new Error(error.message);
      const storagePath = (pathData as string | null) ?? doc.storage_path;
      await client.storage.from('fgi-tender-documents').remove([storagePath]);
      setMyDocs((prev) => prev.filter((d) => d.id !== doc.id));
      onNotify('success', 'Dokumen dihapus', doc.original_filename);
    } catch (err) {
      onNotify('error', 'Gagal menghapus dokumen', formatSupabaseError(err));
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleDownloadDoc = async (doc: ProcurementBidDocument) => {
    setDownloadingDocId(doc.id);
    try {
      const url = await getTenderDocumentSignedUrl(doc.storage_path, doc.original_filename);
      triggerSignedDownload(url, doc.original_filename);
    } catch (err) {
      onNotify('error', 'Gagal membuka dokumen', formatSupabaseError(err));
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handlePreviewBidDoc = async (doc: ProcurementBidDocument) => {
    setPreviewingId(doc.id);
    try {
      const url = await getTenderDocumentSignedUrl(doc.storage_path);
      setPreviewDoc({
        title:
          doc.doc_type === 'LAINNYA' && doc.doc_label
            ? doc.doc_label
            : BID_DOC_TYPE_LABELS[doc.doc_type],
        filename: doc.original_filename,
        mimeType: doc.mime_type,
        url,
      });
    } catch (err) {
      onNotify('error', 'Gagal memuat pratinjau dokumen', formatSupabaseError(err));
    } finally {
      setPreviewingId(null);
    }
  };

  const handlePreviewPkgDoc = async (doc: ProcurementTenderDocument) => {
    setPreviewingId(doc.id);
    try {
      const url = await getTenderPackageSignedUrl(doc.storage_path);
      setPreviewDoc({
        title: doc.doc_label || TENDER_PACKAGE_DOC_LABELS[doc.doc_type],
        filename: doc.original_filename,
        mimeType: doc.mime_type,
        url,
      });
    } catch (err) {
      onNotify('error', 'Gagal memuat pratinjau lampiran', formatSupabaseError(err));
    } finally {
      setPreviewingId(null);
    }
  };

  const handleDownloadPkgDoc = async (doc: ProcurementTenderDocument) => {
    try {
      const url = await getTenderPackageSignedUrl(doc.storage_path, doc.original_filename);
      triggerSignedDownload(url, doc.original_filename);
    } catch (err) {
      onNotify('error', 'Gagal mengunduh lampiran', formatSupabaseError(err));
    }
  };

  const handleSubmitBid = async () => {
    if (!bidTarget || !company?.id) return;
    const numericAmount = Number(bidAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      onNotify('error', 'Nilai penawaran tidak valid', 'Masukkan nilai penawaran lebih dari Rp 0.');
      return;
    }

    if (!requiredDocsStatus.isComplete) {
      const missingLabels = requiredDocsStatus.missing.map((m) => m.label.split(' (')[0]).join(', ');
      onNotify(
        'error',
        'Dokumen wajib belum lengkap',
        `Harap unggah terlebih dahulu: ${missingLabels}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('submit_tender_bid', {
        p_tender_id: bidTarget.id,
        p_company_id: company.id,
        p_bid_amount: numericAmount,
        p_technical_notes: bidNotes.trim() || null,
        p_validity_days: Number(bidValidity) || 60,
      });
      if (error) throw new Error(error.message);
      setBidTarget(null);
      await load();
      onNotify(
        'success',
        'Penawaran berhasil dikirim',
        `Penawaran dan ${activeTenderDocs.length} dokumen lampiran untuk ${bidTarget.tender_number} tersimpan secara rahasia.`
      );
    } catch (err) {
      onNotify('error', 'Gagal mengirim penawaran', formatSupabaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!isEligible) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 lg:p-10 text-center space-y-3 max-w-2xl">
        <Lock className="w-9 h-9 text-[#936D21] mx-auto" />
        <h1 className="font-display font-bold text-xl text-[#0B1F3A]">
          Akses Tender &amp; RFQ Terbatas
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Hanya kontraktor berstatus <strong>Disetujui</strong> dengan masa berlaku aktif yang
          dapat melihat paket Tender Terbuka maupun Permintaan Penawaran (RFQ) yang sesuai
          klasifikasi perusahaan.
        </p>
        {company && (
          <p className="text-xs text-slate-500 pt-1">
            Status perusahaan Anda saat ini: <strong>{company.status}</strong>.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
          Tender &amp; Permintaan Penawaran (RFQ)
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Daftar paket pengadaan aktif sesuai klasifikasi perusahaan Anda. Pengajuan wajib
          melampirkan dokumen <strong>RAB, AHSP, Time Schedule / Kurva S,</strong> dan{' '}
          <strong>Metode Kerja</strong> yang disimpan secara privat &amp; rahasia.
        </p>
      </div>

      {docTableMissing && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            Fitur unggah dokumen penawaran memerlukan migrasi{' '}
            <code className="font-mono">supabase/migrations/010_tender_bid_documents.sql</code>.
            Silakan jalankan di Supabase SQL Editor terlebih dahulu.
          </span>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 bg-white border border-[#DFE4EC] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : tenders.length === 0 ? (
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-12 text-center">
          <Gavel className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-[#0B1F3A]">
            Belum ada paket Tender atau RFQ terbuka saat ini
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Paket pengadaan baru yang sesuai klasifikasi Anda akan muncul secara otomatis di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {tenders.map((tender) => {
            const cat = categories.find((c) => c.id === tender.category_id);
            const myBid = myBids.get(tender.id);
            const attachedCount = (docsByTender.get(tender.id) ?? []).length;
            const tStatus = TENDER_STATUS_LABELS[tender.status];
            const deadlinePassed = new Date(tender.submission_deadline).getTime() < Date.now();
            const canBid = tender.status === 'PUBLISHED' && !deadlinePassed;

            return (
              <div
                key={tender.id}
                className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">{tender.tender_number}</span>
                      <span aria-hidden="true">·</span>
                      <span>{TENDER_TYPE_LABELS[tender.tender_type]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cat?.name ?? 'Semua Kategori'}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${tStatus.textClass}`}>{tStatus.label}</span>
                    </div>
                    <h2 className="font-display font-bold text-lg text-[#0B1F3A]">
                      {tender.title}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                      {tender.description}
                    </p>
                    {tender.requirements && (
                      <p className="text-xs text-slate-500 pt-0.5 max-w-3xl">
                        <strong className="text-slate-700">Persyaratan Khusus:</strong>{' '}
                        {tender.requirements}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    {tender.estimated_budget !== null && (
                      <div className="sm:text-right">
                        <p className="text-[11px] text-slate-500">Estimasi Anggaran</p>
                        <p className="font-mono font-semibold text-sm text-[#0B1F3A] tabular-nums">
                          {formatCurrencyIDR(tender.estimated_budget)}
                        </p>
                      </div>
                    )}
                    {canBid && (
                      <button
                        type="button"
                        onClick={() => openBidModal(tender)}
                        className="px-4 py-2 text-xs font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md whitespace-nowrap"
                      >
                        {myBid ? 'Perbarui Penawaran & Dokumen' : 'Ajukan Penawaran'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Admin-attached tender package documents (RKS, BOQ Kosong, Gambar Kerja) */}
                {(packageDocsByTender.get(tender.id) ?? []).length > 0 && (
                  <div className="bg-[#F4F6F9]/70 border border-[#DFE4EC] rounded-md p-3.5 space-y-2">
                    <p className="text-[11px] font-semibold text-[#0B1F3A] flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#936D21]" />
                      <span>Dokumen Paket Tender (RKS / BOQ / Gambar Kerja)</span>
                    </p>
                    <div className="divide-y divide-[#DFE4EC]/70">
                      {(packageDocsByTender.get(tender.id) ?? []).map((pDoc) => (
                        <div
                          key={pDoc.id}
                          className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[#0B1F3A]">
                              {pDoc.doc_label || TENDER_PACKAGE_DOC_LABELS[pDoc.doc_type]}
                            </span>
                            <span className="block text-[11px] font-mono text-slate-500 truncate">
                              {pDoc.original_filename} · {formatFileSize(pDoc.file_size_bytes)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isInlinePreviewable(pDoc.mime_type, pDoc.original_filename) && (
                              <button
                                type="button"
                                disabled={previewingId === pDoc.id}
                                onClick={() => handlePreviewPkgDoc(pDoc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-[#0B1F3A] text-[#0B1F3A] bg-white rounded hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Eye className="w-3 h-3" />
                                <span>{previewingId === pDoc.id ? 'Memuat...' : 'Pratinjau'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadPkgDoc(pDoc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#153156]"
                            >
                              <Download className="w-3 h-3" />
                              <span>Unduh</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-[#DFE4EC] flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                    {tender.location && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{tender.location}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                      <span>Batas Penawaran: {formatDateID(tender.submission_deadline)}</span>
                    </span>
                    {attachedCount > 0 && (
                      <span className="inline-flex items-center gap-1.5 text-[#0B1F3A] font-medium tabular-nums">
                        <FileText className="w-3.5 h-3.5 text-[#936D21]" />
                        <span>{attachedCount} dokumen terlampir</span>
                      </span>
                    )}
                  </div>

                  {myBid && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0B1F3A]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      <span>
                        Penawaran Anda:{' '}
                        <strong className="font-mono tabular-nums">
                          {formatCurrencyIDR(myBid.bid_amount)}
                        </strong>{' '}
                        ·{' '}
                        <span className={BID_STATUS_LABELS[myBid.status].textClass}>
                          {BID_STATUS_LABELS[myBid.status].label}
                        </span>
                      </span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(bidTarget)}
        title={bidTarget ? `Pengajuan Penawaran: ${bidTarget.tender_number}` : ''}
        description={
          bidTarget
            ? `${bidTarget.title}. Seluruh nilai penawaran dan dokumen lampiran bersifat rahasia dan tidak dapat dilihat peserta lain.`
            : ''
        }
        confirmLabel="Kirim Penawaran"
        variant="gold"
        maxWidthClass="max-w-2xl"
        loading={submitting}
        onConfirm={handleSubmitBid}
        onClose={() => setBidTarget(null)}
      >
        <div className="space-y-5 max-h-[68vh] overflow-y-auto pr-1">
          {/* Commercial & Technical Summary */}
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nilai Penawaran (IDR) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="1000"
                  value={bidAmount}
                  onChange={(e) => setBidAmount(e.target.value)}
                  placeholder="Contoh: 1250000000"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Masa Berlaku (Hari)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={bidValidity}
                  onChange={(e) => setBidValidity(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Teknis / Ringkasan Pelaksanaan
              </label>
              <textarea
                rows={2}
                value={bidNotes}
                onChange={(e) => setBidNotes(e.target.value)}
                placeholder="Ringkasan jadwal pelaksanaan, garansi, atau ketentuan komersial..."
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
          </div>

          {/* Mandatory Bid Documents */}
          <div className="border-t border-[#DFE4EC] pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-xs font-display font-bold text-[#0B1F3A] uppercase tracking-wider">
                  Dokumen Penawaran Wajib
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Format PDF, Excel (.xlsx/.xls), Word (.docx/.doc), JPG, atau PNG — maks. 20 MB per file.
                </p>
              </div>
              <span
                className={`text-xs font-semibold font-mono tabular-nums ${
                  requiredDocsStatus.isComplete ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {requiredDocsStatus.completedCount} / {requiredDocsStatus.totalCount} Wajib Terunggah
              </span>
            </div>

            <div className="divide-y divide-[#DFE4EC] border border-[#DFE4EC] rounded-lg overflow-hidden bg-white">
              {BID_DOCUMENT_CATALOG.map((item) => {
                const uploaded = activeTenderDocs.find((d) => d.doc_type === item.type);
                const isUploading = uploadingSlot === item.type;
                const inputId = `bid-doc-${item.type}`;

                return (
                  <div
                    key={item.type}
                    className={`p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                      uploaded ? 'bg-emerald-50/30' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {uploaded ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <p className="text-xs font-semibold text-[#0B1F3A]">
                          {item.label} <span className="text-rose-600">*</span>
                        </p>
                      </div>
                      {uploaded ? (
                        <p className="text-[11px] text-slate-600 pl-6 truncate font-mono">
                          {uploaded.original_filename} · {formatFileSize(uploaded.file_size_bytes)}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-500 pl-6">{item.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 pl-6 sm:pl-0 shrink-0">
                      <input
                        id={inputId}
                        type="file"
                        accept={TENDER_DOC_ACCEPT}
                        className="hidden"
                        disabled={isUploading || submitting}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.target.value = '';
                          handleUploadBidDoc(item.type, file);
                        }}
                      />
                      {uploaded && (
                        <>
                          {isInlinePreviewable(uploaded.mime_type, uploaded.original_filename) && (
                            <button
                              type="button"
                              disabled={previewingId === uploaded.id}
                              onClick={() => handlePreviewBidDoc(uploaded)}
                              title="Pratinjau Dokumen"
                              className="p-1.5 text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-slate-50 disabled:opacity-50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={downloadingDocId === uploaded.id}
                            onClick={() => handleDownloadDoc(uploaded)}
                            title="Unduh Dokumen"
                            className="p-1.5 text-slate-600 border border-[#DFE4EC] rounded hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <label
                        htmlFor={inputId}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border cursor-pointer whitespace-nowrap transition-colors ${
                          uploaded
                            ? 'bg-white border-[#DFE4EC] text-[#0B1F3A] hover:bg-slate-50'
                            : 'bg-[#0B1F3A] border-[#0B1F3A] text-white hover:bg-[#153156]'
                        } ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isUploading ? 'Mengunggah...' : uploaded ? 'Ganti File' : 'Unggah'}
                        </span>
                      </label>
                      {uploaded && (
                        <button
                          type="button"
                          disabled={deletingDocId === uploaded.id}
                          onClick={() => handleDeleteDoc(uploaded)}
                          title="Hapus Dokumen"
                          className="p-1.5 text-rose-600 border border-rose-200 rounded hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Supporting Optional Documents (Lain-lain) */}
          <div className="border-t border-[#DFE4EC] pt-4 space-y-3">
            <div>
              <h3 className="text-xs font-display font-bold text-[#0B1F3A] uppercase tracking-wider">
                Dokumen Pendukung Lainnya (Opsional)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Contoh: Dokumen K3 / SMK3, Daftar Peralatan Proyek, Struktur Organisasi, atau Jaminan Penawaran.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={otherDocLabel}
                onChange={(e) => setOtherDocLabel(e.target.value)}
                placeholder="Nama dokumen pendukung (mis. Jaminan Penawaran)"
                className="flex-1 px-3 py-2 text-xs border border-[#DFE4EC] rounded-md"
              />
              <input
                id="bid-doc-LAINNYA"
                type="file"
                accept={TENDER_DOC_ACCEPT}
                className="hidden"
                disabled={uploadingSlot === 'LAINNYA' || submitting}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  handleUploadBidDoc('LAINNYA', file);
                }}
              />
              <label
                htmlFor="bid-doc-LAINNYA"
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#0B1F3A] text-[#0B1F3A] rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap ${
                  uploadingSlot === 'LAINNYA' ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{uploadingSlot === 'LAINNYA' ? 'Mengunggah...' : 'Tambah Dokumen'}</span>
              </label>
            </div>

            {otherDocs.length > 0 && (
              <div className="divide-y divide-[#DFE4EC] border border-[#DFE4EC] rounded-lg overflow-hidden bg-white">
                {otherDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A] truncate">
                        {doc.doc_label || doc.original_filename}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        {doc.original_filename} · {formatFileSize(doc.file_size_bytes)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isInlinePreviewable(doc.mime_type, doc.original_filename) && (
                        <button
                          type="button"
                          disabled={previewingId === doc.id}
                          onClick={() => handlePreviewBidDoc(doc)}
                          title="Pratinjau Dokumen"
                          className="p-1.5 text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={downloadingDocId === doc.id}
                        onClick={() => handleDownloadDoc(doc)}
                        title="Unduh Dokumen"
                        className="p-1.5 text-slate-600 border border-[#DFE4EC] rounded hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingDocId === doc.id}
                        onClick={() => handleDeleteDoc(doc)}
                        title="Hapus Dokumen"
                        className="p-1.5 text-rose-600 border border-rose-200 rounded hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </ConfirmModal>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
