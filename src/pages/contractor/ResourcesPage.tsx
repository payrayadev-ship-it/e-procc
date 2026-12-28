import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Lock } from 'lucide-react';
import { ContractorEquipment, ContractorPersonnel } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { formatDateID, STATUS_META } from '../../lib/constants';

const OWNERSHIP_LABELS: Record<string, string> = {
  OWNED: 'Milik Sendiri',
  LEASED: 'Sewa Jangka Panjang',
  RENTAL: 'Sewa Proyek',
};

interface ResourcesPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const ResourcesPage: React.FC<ResourcesPageProps> = ({ onNotify }) => {
  const { company, user } = useAuth();
  const canModify = Boolean(company && ['DRAFT', 'REVISION_REQUIRED'].includes(company.status));
  const [tab, setTab] = useState<'equipment' | 'personnel'>('equipment');
  const [equipment, setEquipment] = useState<ContractorEquipment[]>([]);
  const [personnel, setPersonnel] = useState<ContractorPersonnel[]>([]);
  const [loading, setLoading] = useState(true);

  const [eqForm, setEqForm] = useState({
    equipment_name: '',
    quantity: '1',
    unit: 'Unit',
    ownership_status: 'OWNED' as 'OWNED' | 'LEASED' | 'RENTAL',
    capacity: '',
    brand_model: '',
  });
  const [hrForm, setHrForm] = useState({
    full_name: '',
    position: '',
    expertise: '',
    certificate_number: '',
    certificate_expiry: '',
  });

  const load = useCallback(async () => {
    if (!company?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const client = requireSupabase();
    const [eqRes, hrRes] = await Promise.all([
      client.from('contractor_equipment').select('*').eq('company_id', company.id).order('created_at', { ascending: false }),
      client.from('contractor_personnel').select('*').eq('company_id', company.id).order('created_at', { ascending: false }),
    ]);
    setEquipment((eqRes.data as ContractorEquipment[]) ?? []);
    setPersonnel((hrRes.data as ContractorPersonnel[]) ?? []);
    setLoading(false);
  }, [company?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company?.id || !canModify || !eqForm.equipment_name.trim()) return;
    try {
      const client = requireSupabase();
      const { error } = await client.from('contractor_equipment').insert({
        company_id: company.id,
        equipment_name: eqForm.equipment_name.trim(),
        quantity: Number(eqForm.quantity) || 1,
        unit: eqForm.unit.trim() || 'Unit',
        ownership_status: eqForm.ownership_status,
        capacity: eqForm.capacity.trim() || null,
        brand_model: eqForm.brand_model.trim() || null,
        created_by: user?.id,
        updated_by: user?.id,
      });
      if (error) throw new Error(error.message);
      setEqForm({ equipment_name: '', quantity: '1', unit: 'Unit', ownership_status: 'OWNED', capacity: '', brand_model: '' });
      await load();
      onNotify('success', 'Peralatan ditambahkan');
    } catch (err) {
      onNotify('error', 'Gagal menambah peralatan', err instanceof Error ? err.message : undefined);
    }
  };

  const handleAddPersonnel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company?.id || !canModify || !hrForm.full_name.trim() || !hrForm.position.trim()) return;
    try {
      const client = requireSupabase();
      const { error } = await client.from('contractor_personnel').insert({
        company_id: company.id,
        full_name: hrForm.full_name.trim(),
        position: hrForm.position.trim(),
        expertise: hrForm.expertise.trim() || '-',
        certificate_number: hrForm.certificate_number.trim() || null,
        certificate_expiry: hrForm.certificate_expiry || null,
        created_by: user?.id,
        updated_by: user?.id,
      });
      if (error) throw new Error(error.message);
      setHrForm({ full_name: '', position: '', expertise: '', certificate_number: '', certificate_expiry: '' });
      await load();
      onNotify('success', 'Tenaga ahli ditambahkan');
    } catch (err) {
      onNotify('error', 'Gagal menambah personel', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (table: 'contractor_equipment' | 'contractor_personnel', id: string) => {
    if (!canModify) return;
    const client = requireSupabase();
    const { error } = await client.from(table).delete().eq('id', id);
    if (error) {
      onNotify('error', 'Gagal menghapus data', error.message);
    } else {
      await load();
      onNotify('success', 'Data berhasil dihapus');
    }
  };

  if (!company) {
    return (
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-8 text-center text-sm text-slate-600">
        Lengkapi profil perusahaan terlebih dahulu sebelum mengelola peralatan dan personel.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Peralatan &amp; Sumber Daya Manusia
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Daftar peralatan kerja dan tenaga ahli bersertifikat sebagai bahan evaluasi teknis FGI.
          </p>
        </div>
        {!canModify && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#936D21]">
            <Lock className="w-4 h-4" />
            <span>Terkunci ({STATUS_META[company.status].label})</span>
          </span>
        )}
      </div>

      {/* Segmented interactive tab control */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('equipment')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'equipment' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-[#0B1F3A]'
          }`}
        >
          Daftar Peralatan ({equipment.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('personnel')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            tab === 'personnel' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-[#0B1F3A]'
          }`}
        >
          Daftar Personel ({personnel.length})
        </button>
      </div>

      {tab === 'equipment' ? (
        <div className="space-y-6">
          {canModify && (
            <form onSubmit={handleAddEquipment} className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">Tambah Peralatan</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Alat *</label>
                  <input
                    type="text"
                    value={eqForm.equipment_name}
                    onChange={(e) => setEqForm({ ...eqForm, equipment_name: e.target.value })}
                    placeholder="Tower Crane / Excavator / Concrete Mixer"
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jumlah *</label>
                  <input
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={eqForm.quantity}
                    onChange={(e) => setEqForm({ ...eqForm, quantity: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status Kepemilikan</label>
                  <select
                    value={eqForm.ownership_status}
                    onChange={(e) =>
                      setEqForm({ ...eqForm, ownership_status: e.target.value as 'OWNED' | 'LEASED' | 'RENTAL' })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
                  >
                    <option value="OWNED">Milik Sendiri</option>
                    <option value="LEASED">Sewa Jangka Panjang</option>
                    <option value="RENTAL">Sewa Proyek</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kapasitas</label>
                  <input
                    type="text"
                    value={eqForm.capacity}
                    onChange={(e) => setEqForm({ ...eqForm, capacity: e.target.value })}
                    placeholder="Contoh: 20 Ton / 1.2 m3"
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Merek / Tipe</label>
                  <input
                    type="text"
                    value={eqForm.brand_model}
                    onChange={(e) => setEqForm({ ...eqForm, brand_model: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Alat</span>
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
            {loading ? (
              <div className="p-6 h-24 animate-pulse bg-slate-50" />
            ) : equipment.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-10">Belum ada daftar peralatan.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                    <th className="py-3 px-4">Nama Alat</th>
                    <th className="py-3 px-4 text-right">Jumlah</th>
                    <th className="py-3 px-4">Kepemilikan</th>
                    <th className="py-3 px-4">Kapasitas</th>
                    {canModify && <th className="py-3 px-4 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE4EC]">
                  {equipment.map((eq) => (
                    <tr key={eq.id}>
                      <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                        {eq.equipment_name}
                        {eq.brand_model && <span className="block font-normal text-slate-500">{eq.brand_model}</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {eq.quantity} {eq.unit}
                      </td>
                      <td className="py-3 px-4">{OWNERSHIP_LABELS[eq.ownership_status] ?? eq.ownership_status}</td>
                      <td className="py-3 px-4">{eq.capacity ?? '—'}</td>
                      {canModify && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDelete('contractor_equipment', eq.id)}
                            className="p-1.5 text-red-700 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {canModify && (
            <form onSubmit={handleAddPersonnel} className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">Tambah Tenaga Ahli</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Lengkap *</label>
                  <input
                    type="text"
                    value={hrForm.full_name}
                    onChange={(e) => setHrForm({ ...hrForm, full_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jabatan *</label>
                  <input
                    type="text"
                    value={hrForm.position}
                    onChange={(e) => setHrForm({ ...hrForm, position: e.target.value })}
                    placeholder="Project Manager / Site Engineer"
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Keahlian *</label>
                  <input
                    type="text"
                    value={hrForm.expertise}
                    onChange={(e) => setHrForm({ ...hrForm, expertise: e.target.value })}
                    placeholder="Struktur Gedung / MEP"
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nomor Sertifikat (SKK)</label>
                  <input
                    type="text"
                    value={hrForm.certificate_number}
                    onChange={(e) => setHrForm({ ...hrForm, certificate_number: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Masa Berlaku Sertifikat</label>
                  <input
                    type="date"
                    value={hrForm.certificate_expiry}
                    onChange={(e) => setHrForm({ ...hrForm, certificate_expiry: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Personel</span>
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
            {loading ? (
              <div className="p-6 h-24 animate-pulse bg-slate-50" />
            ) : personnel.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-10">Belum ada daftar tenaga ahli.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                    <th className="py-3 px-4">Nama</th>
                    <th className="py-3 px-4">Jabatan &amp; Keahlian</th>
                    <th className="py-3 px-4">No. Sertifikat</th>
                    <th className="py-3 px-4">Berlaku Hingga</th>
                    {canModify && <th className="py-3 px-4 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE4EC]">
                  {personnel.map((hr) => (
                    <tr key={hr.id}>
                      <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{hr.full_name}</td>
                      <td className="py-3 px-4">
                        {hr.position} · <span className="text-slate-500">{hr.expertise}</span>
                      </td>
                      <td className="py-3 px-4 font-mono">{hr.certificate_number ?? '—'}</td>
                      <td className="py-3 px-4 tabular-nums">{formatDateID(hr.certificate_expiry)}</td>
                      {canModify && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDelete('contractor_personnel', hr.id)}
                            className="p-1.5 text-red-700 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
