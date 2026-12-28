import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Gavel, Award, Lock, Globe, FileDown, ArrowUpDown, FileText, Download } from 'lucide-react';
import {
  ProcurementBid,
  ProcurementBidDocument,
  ProcurementTender,
  TenderType,
} from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import {
  formatSupabaseError,
  getTenderDocumentSignedUrl,
  requireSupabase,
} from '../../lib/supabase';
import {
  BID_DOC_TYPE_LABELS,
  BID_STATUS_LABELS,
  formatCurrencyIDR,
  formatDateID,
  formatFileSize,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from '../../lib/constants';
import { ComparedBidRow, generateTenderAwardReportPDF } from '../../lib/tenderReport';
import { ConfirmModal } from '../../components/ConfirmModal';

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

  const [form, setForm] = useState(EMPTY_FORM);

  const loadTenders = useCallback(async () => {
    setLoading(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client
        .from('procurement_tenders')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) {
        if (error.message.includes('procurement_tenders')) {
          throw new Error('Jalankan migrasi supabase/migrations/005_tenders_and_rfq.sql terlebih dahulu.');
        }
        throw new Error(error.message);
      }
      setTenders((data as ProcurementTender[]) ?? []);
    } catch (err) {
      onNotify('error', 'Gagal memuat daftar tender', formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadTenders();
  }, [loadTenders]);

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

  const handleExportReport = async () => {
    if (!selectedTender || comparedBids.length === 0) return;
    setExportingReport(true);
    try {
      const catName =
        categories.find((c) => c.id === selectedTender.category_id)?.name ?? 'Semua Kategori Aktif';
      await generateTenderAwardReportPDF({
        tender: selectedTender,
        categoryName: catName,
        rows: comparedBids,
        generatedByName: adminProfile?.full_name ?? 'Tim Pengadaan FGI',
      });
      onNotify(
        'success',
        'Berita Acara PDF berhasil diekspor',
        `Berita_Acara_Tender_${selectedTender.tender_number}.pdf`
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengekspor Berita Acara PDF',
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
                    onClick={handleExportReport}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md disabled:opacity-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>
                      {exportingReport ? 'Mengekspor...' : 'Ekspor Berita Acara (PDF)'}
                    </span>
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
                <button
                  type="button"
                  disabled={downloadingBidDocId === doc.id}
                  onClick={() => handleDownloadBidderDoc(doc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#153156] disabled:opacity-50 shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingBidDocId === doc.id ? 'Membuka...' : 'Unduh'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </ConfirmModal>
    </div>
  );
};
