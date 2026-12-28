import React, { useEffect, useState } from 'react';
import { Lock, Save, ShieldCheck } from 'lucide-react';
import { ContractorFinancialProfile } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { STATUS_META } from '../../lib/constants';

interface FinancialPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const FinancialPage: React.FC<FinancialPageProps> = ({ onNotify }) => {
  const { company, user } = useAuth();
  const canModify = Boolean(company && ['DRAFT', 'REVISION_REQUIRED'].includes(company.status));
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<ContractorFinancialProfile>({
    company_id: company?.id ?? '',
    capital_amount: 0,
    financial_capacity: 0,
    max_contract_experience: 0,
    currency: 'IDR',
    bank_name: '',
    bank_branch: '',
    bank_reference_number: '',
    bank_reference_date: '',
    audited_year: new Date().getFullYear() - 1,
    annual_revenue: 0,
    financial_notes: '',
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!company?.id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const client = requireSupabase();
      const { data } = await client
        .from('contractor_financial_profiles')
        .select('*')
        .eq('company_id', company.id)
        .maybeSingle();

      if (active && data) {
        setForm({
          ...(data as ContractorFinancialProfile),
          bank_name: data.bank_name ?? '',
          bank_branch: data.bank_branch ?? '',
          bank_reference_number: data.bank_reference_number ?? '',
          bank_reference_date: data.bank_reference_date ?? '',
          financial_notes: data.financial_notes ?? '',
        });
      }
      if (active) setLoading(false);
    };
    load();
    return () => {
      active = false;
    };
  }, [company?.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company?.id || !canModify) return;
    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.from('contractor_financial_profiles').upsert({
        company_id: company.id,
        capital_amount: Number(form.capital_amount) || 0,
        financial_capacity: Number(form.financial_capacity) || 0,
        max_contract_experience: Number(form.max_contract_experience) || 0,
        annual_revenue: Number(form.annual_revenue) || 0,
        currency: 'IDR',
        bank_name: form.bank_name?.trim() || null,
        bank_branch: form.bank_branch?.trim() || null,
        bank_reference_number: form.bank_reference_number?.trim() || null,
        bank_reference_date: form.bank_reference_date || null,
        audited_year: form.audited_year || null,
        financial_notes: form.financial_notes?.trim() || null,
        updated_by: user?.id,
      });
      if (error) throw new Error(error.message);
      onNotify('success', 'Informasi keuangan tersimpan', 'Data terlindungi oleh kebijakan RLS terpisah.');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan data keuangan', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center text-sm text-slate-600">
        Lengkapi profil perusahaan terlebih dahulu sebelum mengisi informasi keuangan.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Informasi Keuangan Perusahaan
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Digunakan untuk evaluasi kemampuan finansial dan batas nilai paket tender.
          </p>
        </div>
        {!canModify && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#936D21]">
            <Lock className="w-4 h-4" />
            <span>Terkunci ({STATUS_META[company.status].label})</span>
          </span>
        )}
      </div>

      <div className="bg-[#FCF9F0] border border-[#E5D3A8] rounded-lg p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#936D21] shrink-0 mt-0.5" />
        <p className="text-xs text-slate-700 leading-relaxed">
          <strong>Akses Terbatas (Isolasi RLS):</strong> Data ini disimpan pada tabel terpisah{' '}
          <code className="font-mono text-[#0B1F3A]">contractor_financial_profiles</code>. Di
          internal FGI, hanya <strong>Finance Reviewer</strong>, <strong>Approver</strong>, dan{' '}
          <strong>Super Admin</strong> yang dapat melihat informasi keuangan perusahaan Anda.
          Tim Procurement maupun Technical Reviewer diblokir secara teknis di level database.
        </p>
      </div>

      {loading ? (
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6 h-52 animate-pulse" />
      ) : (
        <form onSubmit={handleSave} className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Modal Disetor Perusahaan (IDR)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canModify}
                value={form.capital_amount}
                onChange={(e) => setForm({ ...form, capital_amount: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kemampuan Keuangan (IDR)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canModify}
                value={form.financial_capacity}
                onChange={(e) => setForm({ ...form, financial_capacity: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pendapatan Tahunan Terakhir (IDR)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canModify}
                value={form.annual_revenue}
                onChange={(e) => setForm({ ...form, annual_revenue: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pengalaman Nilai Kontrak Tertinggi (IDR)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canModify}
                value={form.max_contract_experience}
                onChange={(e) =>
                  setForm({ ...form, max_contract_experience: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#DFE4EC] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Bank Referensi</label>
              <input
                type="text"
                disabled={!canModify}
                value={form.bank_name ?? ''}
                onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                placeholder="Nama bank"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Cabang Bank</label>
              <input
                type="text"
                disabled={!canModify}
                value={form.bank_branch ?? ''}
                onChange={(e) => setForm({ ...form, bank_branch: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">No. Surat Referensi Bank</label>
              <input
                type="text"
                disabled={!canModify}
                value={form.bank_reference_number ?? ''}
                onChange={(e) => setForm({ ...form, bank_reference_number: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tanggal Referensi</label>
              <input
                type="date"
                disabled={!canModify}
                value={form.bank_reference_date ?? ''}
                onChange={(e) => setForm({ ...form, bank_reference_date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Keuangan / Tahun Laporan
            </label>
            <textarea
              rows={2}
              disabled={!canModify}
              value={form.financial_notes ?? ''}
              onChange={(e) => setForm({ ...form, financial_notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>

          {canModify && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Data Keuangan'}</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
