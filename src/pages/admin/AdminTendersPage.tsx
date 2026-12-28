import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Gavel,
  Award,
  Lock,
  Globe,
  FileDown,
  ArrowUpDown,
  FileText,
  Download,
  Paperclip,
  Eye,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  ProcurementBid,
  ProcurementBidDocument,
  ProcurementTender,
  ProcurementTenderDocument,
  TenderDocumentType,
  TenderType,
} from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import {
  formatSupabaseError,
  getTenderDocumentSignedUrl,
  getTenderPackageSignedUrl,
  requireSupabase,
} from '../../lib/supabase';
import {
  ALLOWED_TENDER_PACKAGE_MIME_TYPES,
  BID_DOC_TYPE_LABELS,
  BID_STATUS_LABELS,
  formatCurrencyIDR,
  formatDateID,
  formatFileSize,
  isInlinePreviewable,
  MAX_TENDER_PACKAGE_BYTES,
  sanitizeFilename,
  TENDER_PACKAGE_ACCEPT,
  TENDER_PACKAGE_DOC_LABELS,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from '../../lib/constants';
import {
  buildDefaultMinutesNumber,
  ComparedBidRow,
  generateTenderAwardReportPDF,
  generateWinnerAnnouncementPDF,
} from '../../lib/tenderReport';
import { ConfirmModal } from '../../components/ConfirmModal';
import { DocumentPreviewModal, PreviewDocumentData } from '../../components/DocumentPreviewModal';

interface AdminTendersPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

interface ReviewScoreRow {
  company_id: string;
  review_stage: 'TECHNICAL' | 'FINANCIAL';
  score: number | null;
  reviewed_at: string;
}

const EMPTY_FORM = {
  title: '',
  tender_type: 'PUBLIC_TENDER' as TenderType,
  category_id: '',
  location: '',
  estimated_budget: '',
  submission_deadline: '',
  description: '',
  requirements: '',
  publish_now: true,
};

function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function canEditTender(status: ProcurementTender['status']): boolean {
  return status === 'DRAFT' || status === 'PUBLISHED' || status === 'CLOSED';
}

function inferPackageMimeType(file: File): string | null {
  if ((ALLOWED_TENDER_PACKAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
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
  if (lower.endsWith('.zip')) return 'application/zip';
  return null;
}

export const AdminTendersPage: React.FC<AdminTendersPageProps> = ({ onNotify }) => {
  const { adminProfile, categories } = useAuth();
  const canManage = Boolean(
    adminProfile && ['PROCUREMENT', 'APPROVER', 'SUPER_ADMIN'].includes(adminProfile.role)
  );
  const canAward = Boolean(
    adminProfile && ['APPROVER', 'SUPER_ADMIN'].includes(adminProfile.role)
  );

  const [tenders, setTenders] = useState<ProcurementTender[]>([]);
  const [selectedTender, setSelectedTender] = useState<ProcurementTender | null>(null);
  const [bids, setBids] = useState<ProcurementBid[]>([]);
  const [reviewScores, setReviewScores] = useState<
    Record<string, { technical: number | null; financial: number | null }>
  >({});
  const [sortMode, setSortMode] = useState<'score' | 'price'>('score');
  const [loadingBids, setLoadingBids] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editingTender, setEditingTender] = useState<ProcurementTender | null>(null);
  const [saving, setSaving] = useState(false);
  const [awardTarget, setAwardTarget] = useState<ComparedBidRow | null>(null);
  const [awarding, setAwarding] = useState(false);
  const [bidDocumentsByCompany, setBidDocumentsByCompany] = useState<
    Record<string, ProcurementBidDocument[]>
  >({});
  const [docsModalTarget, setDocsModalTarget] = useState<ComparedBidRow | null>(null);
  const [downloadingBidDocId, setDownloadingBidDocId] = useState<string | null>(null);
  const [packageDocsByTender, setPackageDocsByTender] = useState<
    Record<string, ProcurementTenderDocument[]>
  >({});
  const [packageModalTender, setPackageModalTender] = useState<ProcurementTender | null>(null);
  const [packageDocType, setPackageDocType] = useState<TenderDocumentType>('RKS');
  const [packageDocLabel, setPackageDocLabel] = useState('');
  const [uploadingPackageDoc, setUploadingPackageDoc] = useState(false);
  const [deletingPackageDocId, setDeletingPackageDocId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportMinutesNumber, setExportMinutesNumber] = useState('');
  const [exportNotes, setExportNotes] = useState('');
  const [exportDocMode, setExportDocMode] = useState<'minutes' | 'announcement'>('minutes');

  const [form, setForm] = useState(EMPTY_FORM);

  const loadTenders = useCallback(async () => {
    setLoading(true);
    try {
      const client = requireSupabase();
      const [tRes, pkgRes] = await Promise.all([
        client
          .from('procurement_tenders')
          .select('*')
          .order('created_at', { ascending: false }),
        client
          .from('procurement_tender_documents')
          .select('*')
          .order('created_at', { ascending: true }),
      ]);
      if (tRes.error) {
        if (tRes.error.message.includes('procurement_tenders')) {
          throw new Error('Jalankan migrasi supabase/migrations/005_tenders_and_rfq.sql terlebih dahulu.');
        }
        throw new Error(tRes.error.message);
      }
      setTenders((tRes.data as ProcurementTender[]) ?? []);

      const grouped: Record<string, ProcurementTenderDocument[]> = {};
      if (!pkgRes.error && Array.isArray(pkgRes.data)) {
        for (const doc of pkgRes.data as ProcurementTenderDocument[]) {
          if (!grouped[doc.tender_id]) grouped[doc.tender_id] = [];
          grouped[doc.tender_id].push(doc);
        }
      }
      setPackageDocsByTender(grouped);
    } catch (err) {
      onNotify('error', 'Gagal memuat daftar tender', formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadTenders();
  }, [loadTenders]);

  const handleUploadPackageDoc = async (file: File | null) => {
    if (!file || !packageModalTender) return;
    const mimeType = inferPackageMimeType(file);
    if (!mimeType) {
      onNotify(
        'error',
        'Format file tidak didukung',
        'Gunakan PDF, Excel, Word, JPG, PNG, atau ZIP.'
      );
      return;
    }
    if (file.size <= 0 || file.size > MAX_TENDER_PACKAGE_BYTES) {
      onNotify('error', 'Ukuran file melebihi batas', 'Maksimum 25 MB per file lampiran tender.');
      return;
    }

    setUploadingPackageDoc(true);
    try {
      const client = requireSupabase();
      const safeName = sanitizeFilename(file.name);
      const storagePath = `${packageModalTender.id}/${packageDocType}/${Date.now()}_${safeName}`;
      const { error: uploadErr } = await client.storage
        .from('fgi-tender-packages')
        .upload(storagePath, file, { contentType: mimeType, upsert: false });

      if (uploadErr) {
        if (/bucket not found/i.test(uploadErr.message)) {
          throw new Error(
            'Bucket fgi-tender-packages belum dibuat. Jalankan migrasi 011_tender_packages_and_admin_mgmt.sql terlebih dahulu.'
          );
        }
        throw new Error(uploadErr.message);
      }

      const { data, error: rpcErr } = await client.rpc('attach_tender_package_document', {
        p_tender_id: packageModalTender.id,
        p_doc_type: packageDocType,
        p_storage_path: storagePath,
        p_original_filename: file.name,
        p_mime_type: mimeType,
        p_file_size_bytes: file.size,
        p_doc_label: packageDocLabel.trim() || TENDER_PACKAGE_DOC_LABELS[packageDocType],
      });

      if (rpcErr) {
        await client.storage.from('fgi-tender-packages').remove([storagePath]);
        if (rpcErr.code === 'PGRST202' || /attach_tender_package_document/i.test(rpcErr.message)) {
          throw new Error(
            'Jalankan migrasi supabase/migrations/011_tender_packages_and_admin_mgmt.sql di Supabase SQL Editor.'
          );
        }
        throw new Error(rpcErr.message);
      }

      const saved = data as ProcurementTenderDocument;
      setPackageDocsByTender((prev) => ({
        ...prev,
        [packageModalTender.id]: [...(prev[packageModalTender.id] ?? []), saved],
      }));
      setPackageDocLabel('');
      onNotify('success', 'Lampiran paket tender ditambahkan', file.name);
    } catch (err) {
      onNotify('error', 'Gagal mengunggah lampiran', formatSupabaseError(err));
    } finally {
      setUploadingPackageDoc(false);
    }
  };

  const handleDeletePackageDoc = async (doc: ProcurementTenderDocument) => {
    setDeletingPackageDocId(doc.id);
    try {
      const client = requireSupabase();
      const { data: pathData, error } = await client.rpc('delete_tender_package_document', {
        p_document_id: doc.id,
      });
      if (error) throw new Error(error.message);
      await client.storage
        .from('fgi-tender-packages')
        .remove([(pathData as string | null) ?? doc.storage_path]);
      setPackageDocsByTender((prev) => ({
        ...prev,
        [doc.tender_id]: (prev[doc.tender_id] ?? []).filter((d) => d.id !== doc.id),
      }));
      onNotify('success', 'Lampiran paket dihapus', doc.original_filename);
    } catch (err) {
      onNotify('error', 'Gagal menghapus lampiran', formatSupabaseError(err));
    } finally {
      setDeletingPackageDocId(null);
    }
  };

  const handlePreviewPackageDoc = async (doc: ProcurementTenderDocument) => {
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
      onNotify('error', 'Gagal memuat pratinjau', formatSupabaseError(err));
    } finally {
      setPreviewingId(null);
    }
  };

  const handleDownloadPackageDoc = async (doc: ProcurementTenderDocument) => {
    try {
      const url = await getTenderPackageSignedUrl(doc.storage_path, doc.original_filename);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.original_filename;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      onNotify('error', 'Gagal mengunduh lampiran', formatSupabaseError(err));
    }
  };

  const handlePreviewBidderDoc = async (doc: ProcurementBidDocument) => {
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

  const loadBidsForTender = async (tender: ProcurementTender) => {
    setSelectedTender(tender);
    setLoadingBids(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client
        .from('procurement_bids')
        .select('*')
        .eq('tender_id', tender.id)
        .order('bid_amount', { ascending: true });
      if (error) throw new Error(error.message);

      const bidRows = (data as ProcurementBid[]) ?? [];
      if (bidRows.length > 0) {
        const companyIds = bidRows.map((b) => b.company_id);
        const [compRes, revRes, docsRes] = await Promise.all([
          client
            .from('contractor_companies')
            .select('id, company_name, registration_number')
            .in('id', companyIds),
          client
            .from('contractor_reviews')
            .select('company_id, review_stage, score, reviewed_at')
            .in('company_id', companyIds)
            .in('review_stage', ['TECHNICAL', 'FINANCIAL'])
            .order('reviewed_at', { ascending: false }),
          client
            .from('procurement_bid_documents')
            .select('*')
            .eq('tender_id', tender.id)
            .order('created_at', { ascending: true }),
        ]);

        const docsGrouped: Record<string, ProcurementBidDocument[]> = {};
        if (!docsRes.error && Array.isArray(docsRes.data)) {
          for (const docRow of docsRes.data as ProcurementBidDocument[]) {
            if (!docsGrouped[docRow.company_id]) {
              docsGrouped[docRow.company_id] = [];
            }
            docsGrouped[docRow.company_id].push(docRow);
          }
        }
        setBidDocumentsByCompany(docsGrouped);

        const map = new Map(
          (compRes.data ?? []).map((c) => [
            c.id as string,
            c as { company_name: string; registration_number: string | null },
          ])
        );

        const scoresMap: Record<string, { technical: number | null; financial: number | null }> = {};
        for (const row of (revRes.data ?? []) as ReviewScoreRow[]) {
          if (!scoresMap[row.company_id]) {
            scoresMap[row.company_id] = { technical: null, financial: null };
          }
          if (row.review_stage === 'TECHNICAL' && scoresMap[row.company_id].technical === null) {
            scoresMap[row.company_id].technical = row.score !== null ? Number(row.score) : null;
          }
          if (row.review_stage === 'FINANCIAL' && scoresMap[row.company_id].financial === null) {
            scoresMap[row.company_id].financial = row.score !== null ? Number(row.score) : null;
          }
        }
        setReviewScores(scoresMap);

        setBids(
          bidRows.map((b) => ({
            ...b,
            company_name: map.get(b.company_id)?.company_name ?? 'Perusahaan',
            registration_number: map.get(b.company_id)?.registration_number ?? null,
          }))
        );
      } else {
        setBids([]);
        setReviewScores({});
        setBidDocumentsByCompany({});
      }
    } catch (err) {
      onNotify('error', 'Gagal memuat penawaran', formatSupabaseError(err));
      setBids([]);
      setReviewScores({});
      setBidDocumentsByCompany({});
    } finally {
      setLoadingBids(false);
    }
  };

  const handleDownloadBidderDoc = async (doc: ProcurementBidDocument) => {
    setDownloadingBidDocId(doc.id);
    try {
      const url = await getTenderDocumentSignedUrl(doc.storage_path, doc.original_filename);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.original_filename;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      onNotify('error', 'Gagal membuka dokumen penawaran', formatSupabaseError(err));
    } finally {
      setDownloadingBidDocId(null);
    }
  };

  // Compute side-by-side comparison matrix with weighted combined score:
  // Price 40% (lowestBid / bidAmount * 100) + Technical 35% + Financial 25%
  // Automatically re-normalized over available components.
  const comparedBids = useMemo<ComparedBidRow[]>(() => {
    if (bids.length === 0) return [];
    const lowestBid = Math.min(...bids.map((b) => Number(b.bid_amount)));
    const hps = selectedTender?.estimated_budget ? Number(selectedTender.estimated_budget) : null;

    const computed = bids.map((b) => {
      const amount = Number(b.bid_amount);
      const priceScore = lowestBid > 0 && amount > 0 ? Math.min((lowestBid / amount) * 100, 100) : 0;
      const sc = reviewScores[b.company_id];
      const tech = sc?.technical ?? null;
      const fin = sc?.financial ?? null;

      let totalWeight = 0.4;
      let weightedSum = priceScore * 0.4;
      if (tech !== null) {
        totalWeight += 0.35;
        weightedSum += tech * 0.35;
      }
      if (fin !== null) {
        totalWeight += 0.25;
        weightedSum += fin * 0.25;
      }
      const combined = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) / 100 : priceScore;
      const variance = hps && hps > 0 ? ((amount - hps) / hps) * 100 : null;

      return {
        id: b.id,
        company_id: b.company_id,
        company_name: b.company_name ?? 'Perusahaan',
        registration_number: b.registration_number ?? null,
        bid_amount: amount,
        validity_days: b.validity_days,
        technical_notes: b.technical_notes,
        status: b.status,
        submitted_at: b.submitted_at,
        variance_percent: variance,
        price_score: Math.round(priceScore * 100) / 100,
        technical_score: tech,
        financial_score: fin,
        combined_score: combined,
        rank: 0,
      };
    });

    const sorted = [...computed].sort((a, b) =>
      sortMode === 'score'
        ? b.combined_score - a.combined_score || a.bid_amount - b.bid_amount
        : a.bid_amount - b.bid_amount || b.combined_score - a.combined_score
    );

    return sorted.map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [bids, reviewScores, selectedTender, sortMode]);

  const bidSummary = useMemo(() => {
    if (comparedBids.length === 0) return null;
    const amounts = comparedBids.map((b) => b.bid_amount);
    const lowest = Math.min(...amounts);
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const topCombined = [...comparedBids].sort((a, b) => b.combined_score - a.combined_score)[0];
    return { lowest, avg, topCombined };
  }, [comparedBids]);

  const openExportModal = (mode: 'minutes' | 'announcement') => {
    if (!selectedTender) return;
    setExportDocMode(mode);
    setExportMinutesNumber(
      buildDefaultMinutesNumber(
        selectedTender.tender_number,
        mode === 'minutes' ? 'BA-EVAL' : 'PENG-WIN'
      )
    );
    setExportNotes('');
    setExportModalOpen(true);
  };

  const handleExportReport = async () => {
    if (!selectedTender || comparedBids.length === 0) return;
    setExportingReport(true);
    try {
      const catName =
        categories.find((c) => c.id === selectedTender.category_id)?.name ?? 'Semua Kategori Aktif';

      if (exportDocMode === 'announcement') {
        const winner = comparedBids.find((r) => r.status === 'AWARDED') ?? comparedBids[0];
        if (!winner) throw new Error('Belum ada pemenang atau kandidat penawar.');
        const filename = await generateWinnerAnnouncementPDF({
          tender: selectedTender,
          categoryName: catName,
          winner,
          announcementNumber: exportMinutesNumber.trim() || undefined,
          notes: exportNotes.trim() || undefined,
          signerName: adminProfile?.full_name ?? 'Manajemen Pengadaan FGI',
        });
        setExportModalOpen(false);
        onNotify('success', 'Pengumuman Pemenang PDF berhasil diekspor', filename);
      } else {
        const filename = await generateTenderAwardReportPDF({
          tender: selectedTender,
          categoryName: catName,
          rows: comparedBids,
          generatedByName: adminProfile?.full_name ?? 'Tim Pengadaan FGI',
          minutesNumber: exportMinutesNumber.trim() || undefined,
          notes: exportNotes.trim() || undefined,
          packageDocs: packageDocsByTender[selectedTender.id] ?? [],
          bidDocsByCompany: bidDocumentsByCompany,
        });
        setExportModalOpen(false);
        onNotify('success', 'Berita Acara Evaluasi PDF berhasil diekspor', filename);
      }
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengekspor dokumen PDF',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setExportingReport(false);
    }
  };

  const openCreateModal = () => {
    setEditingTender(null);
    setForm(EMPTY_FORM);
    setShowCreate(true);
  };

  const openEditModal = (tender: ProcurementTender) => {
    setEditingTender(tender);
    setForm({
      title: tender.title,
      tender_type: tender.tender_type,
      category_id: tender.category_id ?? '',
      location: tender.location ?? '',
      estimated_budget:
        tender.estimated_budget !== null && tender.estimated_budget !== undefined
          ? String(tender.estimated_budget)
          : '',
      submission_deadline: toLocalDateTimeInput(tender.submission_deadline),
      description: tender.description,
      requirements: tender.requirements ?? '',
      publish_now: tender.status === 'PUBLISHED',
    });
    setShowCreate(true);
  };

  const closeTenderModal = () => {
    setShowCreate(false);
    setEditingTender(null);
  };

  const handleSaveTender = async () => {
    if (!form.title.trim() || !form.description.trim() || !form.submission_deadline) {
      onNotify('error', 'Data belum lengkap', 'Judul, deskripsi, dan batas penawaran wajib diisi.');
      return;
    }
    const deadlineDate = new Date(form.submission_deadline);
    if (Number.isNaN(deadlineDate.getTime())) {
      onNotify('error', 'Batas waktu tidak valid', 'Pilih tanggal dan jam penutupan yang valid.');
      return;
    }
    setSaving(true);
    try {
      const client = requireSupabase();
      const budgetValue = form.estimated_budget.trim() === '' ? null : Number(form.estimated_budget);
      if (budgetValue !== null && (Number.isNaN(budgetValue) || budgetValue < 0)) {
        throw new Error('Estimasi anggaran / HPS harus berupa angka nol atau positif.');
      }

      if (editingTender) {
        const { data, error } = await client.rpc('update_procurement_tender', {
          p_tender_id: editingTender.id,
          p_title: form.title.trim(),
          p_tender_type: form.tender_type,
          p_category_id: form.category_id || null,
          p_location: form.location.trim() || null,
          p_estimated_budget: budgetValue,
          p_submission_deadline: deadlineDate.toISOString(),
          p_description: form.description.trim(),
          p_requirements: form.requirements.trim() || null,
        });
        if (error) {
          if (
            error.code === 'PGRST202' ||
            /could not find the function|update_procurement_tender/i.test(error.message)
          ) {
            throw new Error(
              'Jalankan migrasi supabase/migrations/009_update_procurement_tender.sql di Supabase SQL Editor terlebih dahulu.'
            );
          }
          throw new Error(error.message);
        }
        const updatedRow = data as ProcurementTender | null;
        if (updatedRow && selectedTender?.id === editingTender.id) {
          setSelectedTender(updatedRow);
        }
        closeTenderModal();
        setForm(EMPTY_FORM);
        await loadTenders();
        onNotify('success', 'Paket tender berhasil diperbarui', editingTender.tender_number);
      } else {
        const { error } = await client.rpc('create_procurement_tender', {
          p_title: form.title.trim(),
          p_tender_type: form.tender_type,
          p_category_id: form.category_id || null,
          p_location: form.location.trim() || null,
          p_estimated_budget: budgetValue,
          p_submission_deadline: deadlineDate.toISOString(),
          p_description: form.description.trim(),
          p_requirements: form.requirements.trim() || null,
          p_publish_now: form.publish_now,
        });
        if (error) throw new Error(error.message);
        closeTenderModal();
        setForm(EMPTY_FORM);
        await loadTenders();
        onNotify('success', 'Paket tender berhasil dibuat');
      }
    } catch (err) {
      onNotify(
        'error',
        editingTender ? 'Gagal memperbarui tender' : 'Gagal membuat tender',
        formatSupabaseError(err)
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (tenderId: string, status: 'PUBLISHED' | 'CLOSED' | 'CANCELLED') => {
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('update_tender_status', {
        p_tender_id: tenderId,
        p_status: status,
      });
      if (error) throw new Error(error.message);
      await loadTenders();
      if (selectedTender?.id === tenderId) {
        setSelectedTender({ ...selectedTender, status });
      }
      onNotify('success', `Status tender diubah menjadi ${TENDER_STATUS_LABELS[status].label}`);
    } catch (err) {
      onNotify('error', 'Gagal memperbarui status', err instanceof Error ? err.message : undefined);
    }
  };

  const confirmAward = async () => {
    if (!selectedTender || !awardTarget) return;
    setAwarding(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('award_tender', {
        p_tender_id: selectedTender.id,
        p_company_id: awardTarget.company_id,
      });
      if (error) throw new Error(error.message);
      const updatedTender: ProcurementTender = {
        ...selectedTender,
        status: 'AWARDED',
        awarded_company_id: awardTarget.company_id,
      };
      setSelectedTender(updatedTender);
      setAwardTarget(null);
      await loadTenders();
      await loadBidsForTender(updatedTender);
      onNotify('success', 'Pemenang ditetapkan', `${awardTarget.company_name} telah diberi notifikasi resmi.`);
    } catch (err) {
      onNotify('error', 'Gagal menetapkan pemenang', err instanceof Error ? err.message : undefined);
    } finally {
      setAwarding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Manajemen Tender &amp; RFQ
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Kelola paket pengadaan, bandingkan harga &amp; skor evaluasi antar penawar, dan ekspor berita acara pemenang.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Tender / RFQ</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 h-32 animate-pulse bg-slate-50" />
        ) : tenders.length === 0 ? (
          <div className="py-12 text-center">
            <Gavel className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm text-slate-500">Belum ada paket Tender atau RFQ dibuat.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                  <th className="py-3 px-4">Nomor</th>
                  <th className="py-3 px-4">Judul Paket</th>
                  <th className="py-3 px-4">Jenis</th>
                  <th className="py-3 px-4 text-right">HPS / Estimasi</th>
                  <th className="py-3 px-4">Batas Waktu</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {tenders.map((t) => {
                  const st = TENDER_STATUS_LABELS[t.status];
                  const isSelected = selectedTender?.id === t.id;
                  return (
                    <tr
                      key={t.id}
                      className={isSelected ? 'bg-[#FCF9F0]/60' : 'hover:bg-[#F4F6F9]/50'}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {t.tender_number}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                        {t.title}
                        {t.location && (
                          <span className="block font-normal text-slate-500">{t.location}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">{TENDER_TYPE_LABELS[t.tender_type]}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {t.estimated_budget ? formatCurrencyIDR(t.estimated_budget) : '—'}
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                        {formatDateID(t.submission_deadline)}
                      </td>
                      <td className={`py-3 px-4 font-semibold ${st.textClass}`}>{st.label}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPackageModalTender(t);
                              setPackageDocType('RKS');
                              setPackageDocLabel('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#DFE4EC] text-[#0B1F3A] rounded hover:bg-slate-50 tabular-nums"
                          >
                            <Paperclip className="w-3 h-3 text-[#936D21]" />
                            <span>Lampiran ({(packageDocsByTender[t.id] ?? []).length})</span>
                          </button>
                          {canManage && canEditTender(t.status) && (
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#DFE4EC] text-[#0B1F3A] rounded hover:bg-slate-50"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                          {canManage && t.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(t.id, 'PUBLISHED')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-emerald-200 text-emerald-700 rounded hover:bg-emerald-50"
                            >
                              <Globe className="w-3 h-3" />
                              <span>Terbitkan</span>
                            </button>
                          )}
                          {canManage && t.status === 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(t.id, 'CLOSED')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-amber-200 text-amber-800 rounded hover:bg-amber-50"
                            >
                              <Lock className="w-3 h-3" />
                              <span>Tutup</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => loadBidsForTender(t)}
                            className={`px-2.5 py-1 font-semibold border rounded transition-colors ${
                              isSelected
                                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                                : 'text-[#0B1F3A] border-[#DFE4EC] hover:bg-[#0B1F3A] hover:text-white'
                            }`}
                          >
                            Bandingkan
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Side-by-side Bid Comparison Matrix */}
      {selectedTender && (
        <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[#DFE4EC] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
                Perbandingan Harga &amp; Skor Penawar — {selectedTender.tender_number}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{selectedTender.title}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManage && canEditTender(selectedTender.status) && (
                <button
                  type="button"
                  onClick={() => openEditModal(selectedTender)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Paket</span>
                </button>
              )}
              {comparedBids.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setSortMode((m) => (m === 'score' ? 'price' : 'score'))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    <span>
                      Urut: {sortMode === 'score' ? 'Skor Gabungan Tertinggi' : 'Harga Terendah'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingReport}
                    onClick={() => openExportModal('minutes')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Berita Acara (PDF)</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingReport}
                    onClick={() => openExportModal('announcement')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md disabled:opacity-50"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Pengumuman (PDF)</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedTender(null)}
                className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A] px-2"
              >
                Tutup
              </button>
            </div>
          </div>

          {/* Summary Strip */}
          {bidSummary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DFE4EC] border-b border-[#DFE4EC] bg-[#F4F6F9]/60 text-xs">
              <div className="p-4">
                <p className="text-slate-500">HPS / Estimasi</p>
                <p className="font-mono font-bold text-[#0B1F3A] mt-0.5 tabular-nums">
                  {selectedTender.estimated_budget
                    ? formatCurrencyIDR(selectedTender.estimated_budget)
                    : '—'}
                </p>
              </div>
              <div className="p-4">
                <p className="text-slate-500">Penawaran Terendah</p>
                <p className="font-mono font-bold text-emerald-700 mt-0.5 tabular-nums">
                  {formatCurrencyIDR(bidSummary.lowest)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-slate-500">Rata-rata Penawaran</p>
                <p className="font-mono font-bold text-[#0B1F3A] mt-0.5 tabular-nums">
                  {formatCurrencyIDR(bidSummary.avg)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-slate-500">Skor Gabungan Tertinggi</p>
                <p className="font-semibold text-[#936D21] mt-0.5 truncate">
                  {bidSummary.topCombined.company_name}{' '}
                  <span className="font-mono tabular-nums">
                    ({bidSummary.topCombined.combined_score.toFixed(1)})
                  </span>
                </p>
              </div>
            </div>
          )}

          {loadingBids ? (
            <div className="p-8 h-32 animate-pulse bg-slate-50" />
          ) : comparedBids.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Belum ada penawaran masuk untuk paket ini.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                      <th className="py-3 px-4 text-center">Rank</th>
                      <th className="py-3 px-4">Kontraktor</th>
                      <th className="py-3 px-4 text-right">Nilai Penawaran</th>
                      <th className="py-3 px-4 text-right">vs HPS</th>
                      <th className="py-3 px-4 text-right">Skor Harga</th>
                      <th className="py-3 px-4 text-right">Teknis</th>
                      <th className="py-3 px-4 text-right">Keuangan</th>
                      <th className="py-3 px-4 text-right">Skor Gab.</th>
                      <th className="py-3 px-4 text-center">Dokumen</th>
                      <th className="py-3 px-4">Status</th>
                      {canAward && <th className="py-3 px-4 text-right">Keputusan</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE4EC]">
                    {comparedBids.map((b) => {
                      const isWinner = b.status === 'AWARDED';
                      const isTop = b.rank === 1 && selectedTender.status !== 'AWARDED';
                      return (
                        <tr
                          key={b.id}
                          className={
                            isWinner
                              ? 'bg-emerald-50/50'
                              : isTop
                              ? 'bg-[#FCF9F0]/60'
                              : 'hover:bg-[#F4F6F9]/40'
                          }
                        >
                          <td className="py-3 px-4 text-center font-mono font-bold text-[#0B1F3A] tabular-nums">
                            #{b.rank}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#0B1F3A]">{b.company_name}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {b.registration_number ?? '—'} · Berlaku {b.validity_days} hr
                            </p>
                            {b.technical_notes && (
                              <p className="text-[11px] text-slate-500 mt-0.5 max-w-xs truncate">
                                {b.technical_notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#0B1F3A] tabular-nums whitespace-nowrap">
                            {formatCurrencyIDR(b.bid_amount)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                              b.variance_percent === null
                                ? 'text-slate-400'
                                : b.variance_percent <= 0
                                ? 'text-emerald-700 font-semibold'
                                : 'text-amber-700 font-semibold'
                            }`}
                          >
                            {b.variance_percent === null
                              ? '—'
                              : `${b.variance_percent > 0 ? '+' : ''}${b.variance_percent.toFixed(1)}%`}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {b.price_score.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {b.technical_score !== null ? b.technical_score.toFixed(1) : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {b.financial_score !== null ? b.financial_score.toFixed(1) : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[#936D21] tabular-nums">
                            {b.combined_score.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setDocsModalTarget(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-[#DFE4EC] text-[#0B1F3A] rounded hover:bg-slate-50 tabular-nums"
                            >
                              <FileText className="w-3 h-3 text-[#936D21]" />
                              <span>{(bidDocumentsByCompany[b.company_id] ?? []).length} dok</span>
                            </button>
                          </td>
                          <td
                            className={`py-3 px-4 font-semibold whitespace-nowrap ${BID_STATUS_LABELS[b.status].textClass}`}
                          >
                            {BID_STATUS_LABELS[b.status].label}
                          </td>
                          {canAward && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {selectedTender.status !== 'AWARDED' && (
                                <button
                                  type="button"
                                  onClick={() => setAwardTarget(b)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#B88A2E] text-white rounded hover:bg-[#936D21]"
                                >
                                  <Award className="w-3.5 h-3.5" />
                                  <span>Tetapkan</span>
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-6 py-3 bg-[#F4F6F9] border-t border-[#DFE4EC] text-[11px] text-slate-500">
                Pembobotan Skor Gabungan: Harga 40% (penawaran terendah = 100) · Evaluasi Teknis 35% · Evaluasi Keuangan 25% (dinormalisasi otomatis atas komponen skor yang tersedia).
              </div>
            </>
          )}
        </div>
      )}

      {/* Create / Edit Tender Modal */}
      <ConfirmModal
        open={showCreate}
        title={
          editingTender
            ? `Edit Paket ${editingTender.tender_number}`
            : 'Buat Paket Tender / RFQ Baru'
        }
        description={
          editingTender
            ? 'Perbarui detail paket pengadaan. Tender yang sudah ditetapkan pemenangnya atau dibatalkan tidak dapat diubah.'
            : 'Paket yang diterbitkan hanya tampil bagi kontraktor berstatus Disetujui (aktif) sesuai kategori yang dipilih.'
        }
        confirmLabel={editingTender ? 'Simpan Perubahan' : 'Simpan Paket'}
        loading={saving}
        onConfirm={handleSaveTender}
        onClose={closeTenderModal}
      >
        <div className="space-y-3.5 max-h-[65vh] overflow-y-auto pr-1">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Paket *</label>
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Pekerjaan Struktur Gedung Tahap 1"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis</label>
              <select
                value={form.tender_type}
                onChange={(e) => setForm({ ...form, tender_type: e.target.value as TenderType })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
              >
                <option value="PUBLIC_TENDER">Tender Terbuka</option>
                <option value="RFQ">Permintaan Penawaran (RFQ)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori Target</label>
              <select
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
              >
                <option value="">Semua Kategori Aktif</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi Proyek</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Jakarta / Surabaya"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estimasi Anggaran / HPS (IDR)</label>
              <input
                type="number"
                min={0}
                value={form.estimated_budget}
                onChange={(e) => setForm({ ...form, estimated_budget: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Akhir Penawaran *</label>
            <input
              type="datetime-local"
              value={form.submission_deadline}
              onChange={(e) => setForm({ ...form, submission_deadline: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Pekerjaan *</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Persyaratan Khusus (Opsional)
            </label>
            <textarea
              rows={2}
              value={form.requirements}
              onChange={(e) => setForm({ ...form, requirements: e.target.value })}
              placeholder="SBU terkait, minimal pengalaman proyek sejenis, jaminan penawaran..."
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
          {!editingTender && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={form.publish_now}
                onChange={(e) => setForm({ ...form, publish_now: e.target.checked })}
                className="rounded border-slate-300 text-[#0B1F3A]"
              />
              <span>Langsung terbitkan ke kontraktor yang memenuhi syarat</span>
            </label>
          )}
        </div>
      </ConfirmModal>

      {/* Award Winner Confirmation Modal */}
      <ConfirmModal
        open={Boolean(awardTarget && selectedTender)}
        title="Konfirmasi Penetapan Pemenang Tender"
        description={
          awardTarget && selectedTender
            ? `${awardTarget.company_name} (${formatCurrencyIDR(awardTarget.bid_amount)}, skor gabungan ${awardTarget.combined_score.toFixed(2)}) akan ditetapkan sebagai pemenang ${selectedTender.tender_number}. Penawar lain otomatis berstatus Tidak Terpilih.`
            : ''
        }
        confirmLabel="Tetapkan Pemenang"
        variant="gold"
        loading={awarding}
        onConfirm={confirmAward}
        onClose={() => setAwardTarget(null)}
      />

      {/* Bidder Documents Viewer Modal */}
      <ConfirmModal
        open={Boolean(docsModalTarget && selectedTender)}
        title={
          docsModalTarget ? `Dokumen Penawaran — ${docsModalTarget.company_name}` : ''
        }
        description={
          docsModalTarget && selectedTender
            ? `Lampiran RAB, AHSP, Time Schedule, Metode Kerja, dan dokumen pendukung untuk ${selectedTender.tender_number}.`
            : ''
        }
        confirmLabel="Tutup"
        cancelLabel="Kembali"
        maxWidthClass="max-w-xl"
        onConfirm={() => setDocsModalTarget(null)}
        onClose={() => setDocsModalTarget(null)}
      >
        {docsModalTarget && (bidDocumentsByCompany[docsModalTarget.company_id] ?? []).length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            Belum ada dokumen penawaran yang terunggah untuk peserta ini.
          </p>
        ) : (
          <div className="divide-y divide-[#DFE4EC] border border-[#DFE4EC] rounded-lg overflow-hidden max-h-[60vh] overflow-y-auto">
            {(bidDocumentsByCompany[docsModalTarget?.company_id ?? ''] ?? []).map((doc) => (
              <div
                key={doc.id}
                className="p-3.5 flex items-center justify-between gap-3 text-xs bg-white hover:bg-[#F4F6F9]/50"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#0B1F3A]">
                    {doc.doc_type === 'LAINNYA' && doc.doc_label
                      ? doc.doc_label
                      : BID_DOC_TYPE_LABELS[doc.doc_type]}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                    {doc.original_filename} · {formatFileSize(doc.file_size_bytes)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isInlinePreviewable(doc.mime_type, doc.original_filename) && (
                    <button
                      type="button"
                      disabled={previewingId === doc.id}
                      onClick={() => handlePreviewBidderDoc(doc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#0B1F3A] text-[#0B1F3A] rounded hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{previewingId === doc.id ? 'Memuat...' : 'Pratinjau'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={downloadingBidDocId === doc.id}
                    onClick={() => handleDownloadBidderDoc(doc)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#153156] disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingBidDocId === doc.id ? 'Membuka...' : 'Unduh'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ConfirmModal>

      {/* Admin Tender Package Attachments Modal (RKS, BOQ Kosong, Gambar Kerja) */}
      <ConfirmModal
        open={Boolean(packageModalTender)}
        title={
          packageModalTender ? `Lampiran Paket — ${packageModalTender.tender_number}` : ''
        }
        description={
          packageModalTender
            ? `Unggah RKS, BOQ kosong, gambar kerja (DED), atau lampiran pendukung untuk ${packageModalTender.title}.`
            : ''
        }
        confirmLabel="Tutup"
        cancelLabel="Kembali"
        maxWidthClass="max-w-2xl"
        onConfirm={() => setPackageModalTender(null)}
        onClose={() => setPackageModalTender(null)}
      >
        <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
          {packageModalTender && canManage && canEditTender(packageModalTender.status) && (
            <div className="p-4 bg-[#F4F6F9]/80 border border-[#DFE4EC] rounded-lg space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenis Dokumen Paket
                  </label>
                  <select
                    value={packageDocType}
                    onChange={(e) => setPackageDocType(e.target.value as TenderDocumentType)}
                    className="w-full px-3 py-2 text-xs border border-[#DFE4EC] rounded-md bg-white"
                  >
                    {(Object.keys(TENDER_PACKAGE_DOC_LABELS) as TenderDocumentType[]).map((key) => (
                      <option key={key} value={key}>
                        {TENDER_PACKAGE_DOC_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Label Dokumen (Opsional)
                  </label>
                  <input
                    type="text"
                    value={packageDocLabel}
                    onChange={(e) => setPackageDocLabel(e.target.value)}
                    placeholder="Mis. Gambar Struktur Rev.02"
                    className="w-full px-3 py-2 text-xs border border-[#DFE4EC] rounded-md bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  Format PDF, Excel, Word, JPG, PNG, atau ZIP — maks. 25 MB per file.
                </p>
                <input
                  id="admin-pkg-doc-upload"
                  type="file"
                  accept={TENDER_PACKAGE_ACCEPT}
                  className="hidden"
                  disabled={uploadingPackageDoc}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    handleUploadPackageDoc(file);
                  }}
                />
                <label
                  htmlFor="admin-pkg-doc-upload"
                  className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] cursor-pointer whitespace-nowrap ${
                    uploadingPackageDoc ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPackageDoc ? 'Mengunggah...' : 'Unggah Lampiran'}</span>
                </label>
              </div>
            </div>
          )}

          {packageModalTender && (packageDocsByTender[packageModalTender.id] ?? []).length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              Belum ada lampiran RKS, BOQ kosong, atau gambar kerja pada paket ini.
            </p>
          ) : (
            <div className="divide-y divide-[#DFE4EC] border border-[#DFE4EC] rounded-lg overflow-hidden">
              {(packageDocsByTender[packageModalTender?.id ?? ''] ?? []).map((doc) => (
                <div
                  key={doc.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs bg-white"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B1F3A]">
                      {doc.doc_label || TENDER_PACKAGE_DOC_LABELS[doc.doc_type]}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                      {doc.original_filename} · {formatFileSize(doc.file_size_bytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isInlinePreviewable(doc.mime_type, doc.original_filename) && (
                      <button
                        type="button"
                        disabled={previewingId === doc.id}
                        onClick={() => handlePreviewPackageDoc(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#0B1F3A] text-[#0B1F3A] rounded hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{previewingId === doc.id ? 'Memuat...' : 'Pratinjau'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadPackageDoc(doc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#153156]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh</span>
                    </button>
                    {packageModalTender && canManage && canEditTender(packageModalTender.status) && (
                      <button
                        type="button"
                        disabled={deletingPackageDocId === doc.id}
                        onClick={() => handleDeletePackageDoc(doc)}
                        title="Hapus Lampiran"
                        className="p-1.5 text-rose-600 border border-rose-200 rounded hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ConfirmModal>

      <ConfirmModal
        open={Boolean(exportModalOpen && selectedTender)}
        title={
          exportDocMode === 'minutes'
            ? 'Ekspor Berita Acara Evaluasi Penawaran (PDF)'
            : 'Ekspor Surat Pengumuman Pemenang (PDF)'
        }
        description={
          exportDocMode === 'minutes'
            ? 'Menghasilkan arsip resmi FGI berformat A4 Landscape lengkap dengan matriks skor, kelengkapan dokumen RAB/AHSP/TS/MK, lampiran acuan paket, serta blok tanda tangan 3 kolom.'
            : 'Menghasilkan surat pengumuman pemenang resmi A4 Portrait tanpa menampilkan harga maupun skor peserta lain (aman untuk publikasi).'
        }
        confirmLabel={exportingReport ? 'Mengekspor...' : 'Unduh PDF Resmi'}
        variant={exportDocMode === 'minutes' ? 'gold' : 'navy'}
        loading={exportingReport}
        onConfirm={handleExportReport}
        onClose={() => setExportModalOpen(false)}
      >
        <div className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nomor Dokumen Resmi
            </label>
            <input
              type="text"
              value={exportMinutesNumber}
              onChange={(e) => setExportMinutesNumber(e.target.value)}
              placeholder={
                exportDocMode === 'minutes' ? 'BA-EVAL/FGI/2026/00001' : 'PENG-WIN/FGI/2026/00001'
              }
              className="w-full px-3 py-2 text-sm font-mono border border-[#DFE4EC] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {exportDocMode === 'minutes'
                ? 'Catatan & Rekomendasi Panitia (Opsional)'
                : 'Keterangan Tambahan Pengumuman (Opsional)'}
            </label>
            <textarea
              rows={3}
              value={exportNotes}
              onChange={(e) => setExportNotes(e.target.value)}
              placeholder={
                exportDocMode === 'minutes'
                  ? 'Contoh: Seluruh dokumen teknis memenuhi spesifikasi RKS dan harga berada di bawah HPS.'
                  : 'Contoh: Masa sanggah berlaku 3 hari kerja setelah tanggal pengumuman ini.'
              }
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
        </div>
      </ConfirmModal>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
