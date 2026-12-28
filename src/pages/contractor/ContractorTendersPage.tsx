import React, { useCallback, useEffect, useState } from 'react';
import { Gavel, CalendarClock, MapPin, CheckCircle2, Lock } from 'lucide-react';
import { ProcurementBid, ProcurementTender } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import {
  BID_STATUS_LABELS,
  formatCurrencyIDR,
  formatDateID,
  isExpiredDate,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from '../../lib/constants';
import { ConfirmModal } from '../../components/ConfirmModal';

interface ContractorTendersPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const ContractorTendersPage: React.FC<ContractorTendersPageProps> = ({ onNotify }) => {
  const { company, categories } = useAuth();
  const [tenders, setTenders] = useState<ProcurementTender[]>([]);
  const [myBids, setMyBids] = useState<Map<string, ProcurementBid>>(new Map());
  const [loading, setLoading] = useState(true);
  const [bidTarget, setBidTarget] = useState<ProcurementTender | null>(null);
  const [bidAmount, setBidAmount] = useState('');
  const [bidValidity, setBidValidity] = useState('60');
  const [bidNotes, setBidNotes] = useState('');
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
      const [tRes, bRes] = await Promise.all([
        client
          .from('procurement_tenders')
          .select('*')
          .in('status', ['PUBLISHED', 'CLOSED', 'AWARDED'])
          .order('submission_deadline', { ascending: true }),
        client
          .from('procurement_bids')
          .select('*')
          .eq('company_id', company.id),
      ]);

      if (tRes.error) {
        if (tRes.error.message.includes('procurement_tenders')) {
          throw new Error('Modul Tender belum diaktifkan. Jalankan migrasi 005_tenders_and_rfq.sql di Supabase.');
        }
        throw new Error(tRes.error.message);
      }

      setTenders((tRes.data as ProcurementTender[]) ?? []);
      const bidMap = new Map<string, ProcurementBid>();
      for (const b of (bRes.data as ProcurementBid[]) ?? []) {
        bidMap.set(b.tender_id, b);
      }
      setMyBids(bidMap);
    } catch (err) {
      onNotify('error', 'Gagal memuat daftar tender', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [company?.id, isEligible, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const openBidModal = (tender: ProcurementTender) => {
    const existing = myBids.get(tender.id);
    setBidTarget(tender);
    setBidAmount(existing ? String(existing.bid_amount) : '');
    setBidValidity(existing ? String(existing.validity_days) : '60');
    setBidNotes(existing?.technical_notes ?? '');
  };

  const handleSubmitBid = async () => {
    if (!bidTarget || !company?.id) return;
    const numericAmount = Number(bidAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      onNotify('error', 'Nilai penawaran tidak valid', 'Masukkan nilai penawaran lebih dari Rp 0.');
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
        `Penawaran Anda untuk ${bidTarget.tender_number} tersimpan secara rahasia.`
      );
    } catch (err) {
      onNotify('error', 'Gagal mengirim penawaran', err instanceof Error ? err.message : undefined);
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
          Daftar paket pengadaan aktif sesuai klasifikasi perusahaan Anda. Nilai penawaran dijaga
          kerahasiaannya antar peserta di tingkat database.
        </p>
      </div>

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
                        {myBid ? 'Perbarui Penawaran' : 'Ajukan Penawaran'}
                      </button>
                    )}
                  </div>
                </div>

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
        title={bidTarget ? `Penawaran: ${bidTarget.tender_number}` : ''}
        description={
          bidTarget
            ? `${bidTarget.title}. Nilai penawaran bersifat rahasia dan tidak dapat dilihat peserta lain.`
            : ''
        }
        confirmLabel="Kirim Penawaran"
        variant="gold"
        loading={submitting}
        onConfirm={handleSubmitBid}
        onClose={() => setBidTarget(null)}
      >
        <div className="space-y-4">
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
              Catatan Teknis / Metodologi Pelaksanaan
            </label>
            <textarea
              rows={3}
              value={bidNotes}
              onChange={(e) => setBidNotes(e.target.value)}
              placeholder="Ringkasan jadwal pelaksanaan, garansi, atau ketentuan komersial..."
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>
        </div>
      </ConfirmModal>
    </div>
  );
};
