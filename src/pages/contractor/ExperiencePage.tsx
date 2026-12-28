import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, UploadCloud, Lock } from 'lucide-react';
import { ContractorExperience } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { formatCurrencyIDR, MAX_UPLOAD_BYTES, sanitizeFilename, STATUS_META } from '../../lib/constants';

const PROJECT_STATUS_LABELS: Record<string, string> = {
  COMPLETED: 'Selesai',
  HANDOVER: 'Serah Terima',
  ONGOING: 'Sedang Berjalan',
};

const COMPANY_ROLE_LABELS: Record<string, string> = {
  'Main Contractor': 'Kontraktor Utama',
  Subcontractor: 'Subkontraktor',
  'Joint Operation': 'Kerja Sama Operasi (KSO)',
  'Supplier / Specialist': 'Pemasok / Spesialis',
};

interface ExperiencePageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const ExperiencePage: React.FC<ExperiencePageProps> = ({ onNotify }) => {
  const { company, user } = useAuth();
  const canModify = Boolean(company && ['DRAFT', 'REVISION_REQUIRED'].includes(company.status));
  const [items, setItems] = useState<ContractorExperience[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    project_name: '',
    project_owner: '',
    location: '',
    work_year: String(new Date().getFullYear()),
    contract_value: '',
    work_type: '',
    company_role: 'Main Contractor',
    project_status: 'COMPLETED',
  });

  const load = useCallback(async () => {
    if (!company?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const client = requireSupabase();
    const { data, error } = await client
      .from('contractor_experiences')
      .select('*')
      .eq('company_id', company.id)
      .order('work_year', { ascending: false });
    if (error) {
      onNotify('error', 'Gagal memuat pengalaman proyek', error.message);
    } else {
      setItems((data as ContractorExperience[]) ?? []);
    }
    setLoading(false);
  }, [company?.id, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company?.id || !canModify) return;
    if (!form.project_name.trim() || !form.project_owner.trim() || !form.location.trim()) {
      onNotify('error', 'Data belum lengkap', 'Nama proyek, pemilik proyek, dan lokasi wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      let storagePath: string | null = null;
      let filename: string | null = null;

      if (evidenceFile) {
        if (evidenceFile.size > MAX_UPLOAD_BYTES) {
          throw new Error('Ukuran bukti pengalaman maksimum 10 MB.');
        }
        const path = `${company.id}/PENGALAMAN_PROYEK/exp_${Date.now()}_${sanitizeFilename(evidenceFile.name)}`;
        const { error: upErr } = await client.storage
          .from('fgi-contractor-documents')
          .upload(path, evidenceFile, { contentType: evidenceFile.type, upsert: false });
        if (upErr) throw new Error(upErr.message);
        storagePath = path;
        filename = evidenceFile.name;
      }

      const { error } = await client.from('contractor_experiences').insert({
        company_id: company.id,
        project_name: form.project_name.trim(),
        project_owner: form.project_owner.trim(),
        location: form.location.trim(),
        work_year: Number(form.work_year) || new Date().getFullYear(),
        contract_value: Number(form.contract_value) || 0,
        work_type: form.work_type.trim() || 'Konstruksi',
        company_role: form.company_role,
        project_status: form.project_status,
        evidence_storage_path: storagePath,
        evidence_filename: filename,
        created_by: user?.id,
        updated_by: user?.id,
      });
      if (error) throw new Error(error.message);

      setForm({
        project_name: '',
        project_owner: '',
        location: '',
        work_year: String(new Date().getFullYear()),
        contract_value: '',
        work_type: '',
        company_role: 'Main Contractor',
        project_status: 'COMPLETED',
      });
      setEvidenceFile(null);
      await load();
      onNotify('success', 'Pengalaman proyek ditambahkan');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan pengalaman', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: ContractorExperience) => {
    if (!canModify) return;
    try {
      const client = requireSupabase();
      const { error } = await client.from('contractor_experiences').delete().eq('id', item.id);
      if (error) throw new Error(error.message);
      if (item.evidence_storage_path) {
        await client.storage.from('fgi-contractor-documents').remove([item.evidence_storage_path]);
      }
      await load();
      onNotify('success', 'Pengalaman proyek dihapus');
    } catch (err) {
      onNotify('error', 'Gagal menghapus pengalaman', err instanceof Error ? err.message : undefined);
    }
  };

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center text-sm text-slate-600">
        Lengkapi profil perusahaan terlebih dahulu sebelum menambahkan pengalaman proyek.
      </div>
    );
  }

  const totalValue = items.reduce((sum, i) => sum + Number(i.contract_value || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Pengalaman Proyek Kontraktor
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Cantumkan riwayat proyek relevan yang dapat diverifikasi dengan SPK, kontrak, atau BAST.
          </p>
        </div>
        {!canModify && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#936D21]">
            <Lock className="w-4 h-4" />
            <span>Terkunci ({STATUS_META[company.status].label})</span>
          </span>
        )}
      </div>

      {canModify && (
        <form onSubmit={handleAdd} className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Tambah Pengalaman Proyek
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Proyek *</label>
              <input
                type="text"
                value={form.project_name}
                onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                placeholder="Pembangunan Gedung Perkantoran..."
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pemilik Proyek *</label>
              <input
                type="text"
                value={form.project_owner}
                onChange={(e) => setForm({ ...form, project_owner: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Lokasi *</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Kota / Provinsi"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tahun Pekerjaan *</label>
              <input
                type="number"
                min={1980}
                max={2100}
                value={form.work_year}
                onChange={(e) => setForm({ ...form, work_year: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nilai Kontrak (IDR)</label>
              <input
                type="number"
                min={0}
                step="1000"
                value={form.contract_value}
                onChange={(e) => setForm({ ...form, contract_value: e.target.value })}
                placeholder="0"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jenis Pekerjaan</label>
              <input
                type="text"
                value={form.work_type}
                onChange={(e) => setForm({ ...form, work_type: e.target.value })}
                placeholder="Gedung / Sipil / MEP"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Posisi Perusahaan</label>
              <select
                value={form.company_role}
                onChange={(e) => setForm({ ...form, company_role: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
              >
                <option value="Main Contractor">Kontraktor Utama</option>
                <option value="Subcontractor">Subkontraktor</option>
                <option value="Joint Operation">Kerja Sama Operasi (KSO)</option>
                <option value="Supplier / Specialist">Pemasok / Spesialis</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status Proyek</label>
              <select
                value={form.project_status}
                onChange={(e) => setForm({ ...form, project_status: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
              >
                <option value="COMPLETED">Selesai</option>
                <option value="HANDOVER">Serah Terima</option>
                <option value="ONGOING">Sedang Berjalan</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0B1F3A] border border-[#DFE4EC] px-3 py-2 rounded-md hover:bg-[#F4F6F9] cursor-pointer">
              <UploadCloud className="w-4 h-4" />
              <span>{evidenceFile ? evidenceFile.name : 'Lampirkan Bukti SPK / BAST (Opsional)'}</span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="sr-only"
                onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Tambah Pengalaman'}</span>
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DFE4EC] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Portofolio Tercatat ({items.length})
          </h2>
          <span className="text-xs font-mono font-semibold text-[#0B1F3A] tabular-nums">
            Total Nilai: {formatCurrencyIDR(totalValue)}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-10">
            Belum ada pengalaman proyek yang ditambahkan.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                  <th className="py-3 px-4">Nama Proyek</th>
                  <th className="py-3 px-4">Pemilik &amp; Lokasi</th>
                  <th className="py-3 px-4">Tahun</th>
                  <th className="py-3 px-4 text-right">Nilai Kontrak</th>
                  <th className="py-3 px-4">Peran / Status</th>
                  {canModify && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F4F6F9]/50">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#0B1F3A]">{item.project_name}</p>
                      <p className="text-slate-500 mt-0.5">{item.work_type}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-[#0F172A]">{item.project_owner}</p>
                      <p className="text-slate-500 mt-0.5">{item.location}</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{item.work_year}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right">
                      {formatCurrencyIDR(item.contract_value)}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {COMPANY_ROLE_LABELS[item.company_role] ?? item.company_role} ·{' '}
                      {PROJECT_STATUS_LABELS[item.project_status] ?? item.project_status}
                    </td>
                    {canModify && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="p-1.5 text-red-700 hover:bg-red-50 rounded"
                          aria-label={`Hapus ${item.project_name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
