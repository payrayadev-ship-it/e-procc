import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Gavel, Award, Lock, Globe } from 'lucide-react';
import { ProcurementBid, ProcurementTender, TenderType } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import {
  BID_STATUS_LABELS,
  formatCurrencyIDR,
  formatDateID,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from '../../lib/constants';
import { ConfirmModal } from '../../components/ConfirmModal';

interface AdminTendersPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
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
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    tender_type: 'PUBLIC_TENDER' as TenderType,
    category_id: '',
    location: '',
    estimated_budget: '',
    submission_deadline: '',
    description: '',
    requirements: '',
    publish_now: true,
  });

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
      onNotify('error', 'Gagal memuat daftar tender', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadTenders();
  }, [loadTenders]);

  const loadBidsForTender = async (tender: ProcurementTender) => {
    setSelectedTender(tender);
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
        const { data: companies } = await client
          .from('contractor_companies')
          .select('id, company_name, registration_number')
          .in('id', companyIds);
        const map = new Map(
          (companies ?? []).map((c) => [c.id as string, c as { company_name: string; registration_number: string | null }])
        );
        setBids(
          bidRows.map((b) => ({
            ...b,
            company_name: map.get(b.company_id)?.company_name ?? 'Perusahaan',
            registration_number: map.get(b.company_id)?.registration_number ?? null,
          }))
        );
      } else {
        setBids([]);
      }
    } catch (err) {
      onNotify('error', 'Gagal memuat penawaran', err instanceof Error ? err.message : undefined);
      setBids([]);
    }
  };

  const handleCreate = async () => {
    if (!form.title.trim() || !form.description.trim() || !form.submission_deadline) {
      onNotify('error', 'Data belum lengkap', 'Judul, deskripsi, dan batas penawaran wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('create_procurement_tender', {
        p_title: form.title.trim(),
        p_tender_type: form.tender_type,
        p_category_id: form.category_id || null,
        p_location: form.location.trim() || null,
        p_estimated_budget: form.estimated_budget ? Number(form.estimated_budget) : null,
        p_submission_deadline: new Date(form.submission_deadline).toISOString(),
        p_description: form.description.trim(),
        p_requirements: form.requirements.trim() || null,
        p_publish_now: form.publish_now,
      });
      if (error) throw new Error(error.message);
      setShowCreate(false);
      setForm({
        title: '',
        tender_type: 'PUBLIC_TENDER',
        category_id: '',
        location: '',
        estimated_budget: '',
        submission_deadline: '',
        description: '',
        requirements: '',
        publish_now: true,
      });
      await loadTenders();
      onNotify('success', 'Paket tender berhasil dibuat');
    } catch (err) {
      onNotify('error', 'Gagal membuat tender', err instanceof Error ? err.message : undefined);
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
      onNotify('success', `Status tender diubah menjadi ${TENDER_STATUS_LABELS[status].label}`);
    } catch (err) {
      onNotify('error', 'Gagal memperbarui status', err instanceof Error ? err.message : undefined);
    }
  };

  const handleAward = async (tenderId: string, companyId: string, companyName: string) => {
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('award_tender', {
        p_tender_id: tenderId,
        p_company_id: companyId,
      });
      if (error) throw new Error(error.message);
      await loadTenders();
      if (selectedTender) await loadBidsForTender(selectedTender);
      onNotify('success', 'Pemenang ditetapkan', `${companyName} telah diberi notifikasi resmi.`);
    } catch (err) {
      onNotify('error', 'Gagal menetapkan pemenang', err instanceof Error ? err.message : undefined);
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
            Kelola paket pengadaan, pantau penawaran masuk secara rahasia, dan tetapkan pemenang.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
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
                  <th className="py-3 px-4">Batas Waktu</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {tenders.map((t) => {
                  const st = TENDER_STATUS_LABELS[t.status];
                  return (
                    <tr key={t.id} className="hover:bg-[#F4F6F9]/50">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {t.tender_number}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                        {t.title}
                        {t.location && <span className="block font-normal text-slate-500">{t.location}</span>}
                      </td>
                      <td className="py-3 px-4">{TENDER_TYPE_LABELS[t.tender_type]}</td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                        {formatDateID(t.submission_deadline)}
                      </td>
                      <td className={`py-3 px-4 font-semibold ${st.textClass}`}>{st.label}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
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
                            className="px-2.5 py-1 font-semibold text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-[#0B1F3A] hover:text-white transition-colors"
                          >
                            Penawaran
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

      {/* Bids Panel */}
      {selectedTender && (
        <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[#DFE4EC] flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
                Penawaran Masuk — {selectedTender.tender_number}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{selectedTender.title}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTender(null)}
              className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A]"
            >
              Tutup
            </button>
          </div>
          {bids.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Belum ada penawaran masuk untuk paket ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                    <th className="py-3 px-4">Kontraktor</th>
                    <th className="py-3 px-4 text-right">Nilai Penawaran</th>
                    <th className="py-3 px-4">Berlaku</th>
                    <th className="py-3 px-4">Catatan Teknis</th>
                    <th className="py-3 px-4">Status</th>
                    {canAward && <th className="py-3 px-4 text-right">Keputusan</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE4EC]">
                  {bids.map((b) => (
                    <tr key={b.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0B1F3A]">{b.company_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {b.registration_number ?? '—'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#0B1F3A] tabular-nums">
                        {formatCurrencyIDR(b.bid_amount)}
                      </td>
                      <td className="py-3 px-4 tabular-nums">{b.validity_days} hari</td>
                      <td className="py-3 px-4 text-slate-600 max-w-xs">{b.technical_notes ?? '—'}</td>
                      <td className={`py-3 px-4 font-semibold ${BID_STATUS_LABELS[b.status].textClass}`}>
                        {BID_STATUS_LABELS[b.status].label}
                      </td>
                      {canAward && (
                        <td className="py-3 px-4 text-right">
                          {selectedTender.status !== 'AWARDED' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleAward(selectedTender.id, b.company_id, b.company_name ?? '')
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#B88A2E] text-white rounded hover:bg-[#936D21]"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>Tetapkan Pemenang</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create Tender Modal */}
      <ConfirmModal
        open={showCreate}
        title="Buat Paket Tender / RFQ Baru"
        description="Paket yang diterbitkan hanya tampil bagi kontraktor berstatus Disetujui (aktif) sesuai kategori yang dipilih."
        confirmLabel="Simpan Paket"
        loading={saving}
        onConfirm={handleCreate}
        onClose={() => setShowCreate(false)}
      >
        <div className="space-y-3.5">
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estimasi Anggaran (IDR)</label>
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
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={form.publish_now}
              onChange={(e) => setForm({ ...form, publish_now: e.target.checked })}
              className="rounded border-slate-300 text-[#0B1F3A]"
            />
            <span>Langsung terbitkan ke kontraktor yang memenuhi syarat</span>
          </label>
        </div>
      </ConfirmModal>
    </div>
  );
};
