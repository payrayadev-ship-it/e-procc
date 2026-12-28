import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Save, ShieldCheck } from 'lucide-react';
import { AdminRole, ContractorAdmin, EvaluationSetting } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { formatSupabaseError, requireSupabase } from '../../lib/supabase';
import { ROLE_LABELS } from '../../lib/constants';
import { ConfirmModal } from '../../components/ConfirmModal';

interface AdminSettingsPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const ADMIN_ROLE_OPTIONS: AdminRole[] = [
  'PROCUREMENT',
  'TECHNICAL_REVIEWER',
  'FINANCE_REVIEWER',
  'APPROVER',
  'SUPER_ADMIN',
];

export const AdminSettingsPage: React.FC<AdminSettingsPageProps> = ({ onNotify }) => {
  const { adminProfile, refreshProfile } = useAuth();
  const isSuperAdmin = adminProfile?.role === 'SUPER_ADMIN';

  const [settings, setSettings] = useState<EvaluationSetting[]>([]);
  const [admins, setAdmins] = useState<ContractorAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const [editingAdmin, setEditingAdmin] = useState<ContractorAdmin | null>(null);
  const [adminForm, setAdminForm] = useState<{
    role: AdminRole;
    department: string;
    is_active: boolean;
  }>({
    role: 'PROCUREMENT',
    department: '',
    is_active: true,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const client = requireSupabase();
      const [setRes, admRes] = await Promise.all([
        client.from('contractor_evaluation_settings').select('*').order('setting_key'),
        client.from('contractor_admins').select('*').order('created_at', { ascending: false }),
      ]);
      setSettings((setRes.data as EvaluationSetting[]) ?? []);
      setAdmins((admRes.data as ContractorAdmin[]) ?? []);
    } catch (err) {
      onNotify('error', 'Gagal memuat pengaturan', formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveSetting = async (item: EvaluationSetting) => {
    setSavingId(item.id);
    try {
      const client = requireSupabase();
      const { error } = await client
        .from('contractor_evaluation_settings')
        .update({
          weight_percent: Number(item.weight_percent),
          minimum_passing_score: Number(item.minimum_passing_score),
          validity_months: Number(item.validity_months),
        })
        .eq('id', item.id);
      if (error) throw new Error(error.message);
      onNotify('success', 'Konfigurasi evaluasi diperbarui');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan konfigurasi', formatSupabaseError(err));
    } finally {
      setSavingId(null);
    }
  };

  const openEditAdmin = (adm: ContractorAdmin) => {
    setEditingAdmin(adm);
    setAdminForm({
      role: adm.role,
      department: adm.department ?? '',
      is_active: adm.is_active,
    });
  };

  const handleSaveAdmin = async () => {
    if (!editingAdmin) return;
    setSavingAdmin(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_contractor_admin', {
        p_admin_id: editingAdmin.id,
        p_role: adminForm.role,
        p_department: adminForm.department.trim() || null,
        p_is_active: adminForm.is_active,
      });
      if (error) {
        if (error.code === 'PGRST202' || /update_contractor_admin/i.test(error.message)) {
          throw new Error(
            'Jalankan migrasi supabase/migrations/011_tender_packages_and_admin_mgmt.sql di Supabase SQL Editor terlebih dahulu.'
          );
        }
        throw new Error(error.message);
      }

      const updated = data as ContractorAdmin | null;
      if (updated) {
        setAdmins((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      } else {
        await load();
      }
      if (editingAdmin.user_id === adminProfile?.user_id) {
        await refreshProfile();
      }
      setEditingAdmin(null);
      onNotify(
        'success',
        'Akses petugas diperbarui',
        `${editingAdmin.full_name} — ${ROLE_LABELS[adminForm.role]} (${
          adminForm.is_active ? 'Aktif' : 'Nonaktif'
        })`
      );
    } catch (err) {
      onNotify('error', 'Gagal memperbarui petugas', formatSupabaseError(err));
    } finally {
      setSavingAdmin(false);
    }
  };

  const isEditingSelf = Boolean(editingAdmin && editingAdmin.user_id === adminProfile?.user_id);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
          Pengaturan Sistem &amp; Petugas Internal
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Dikelola khusus oleh Super Admin untuk bobot evaluasi serta pengelolaan peran dan status
          aktif petugas internal FGI.
        </p>
      </div>

      {/* Configurable scoring */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-4">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
          Bobot &amp; Standar Kelulusan Evaluasi
        </h2>
        {loading ? (
          <div className="h-28 bg-slate-100 rounded animate-pulse" />
        ) : (
          <div className="divide-y divide-[#DFE4EC]">
            {settings.map((item) => (
              <div key={item.id} className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-5">
                  <p className="text-xs font-semibold text-[#0B1F3A]">{item.setting_label}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-0.5">{item.setting_key}</p>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-1">Bobot (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={item.weight_percent}
                    onChange={(e) =>
                      setSettings((prev) =>
                        prev.map((s) =>
                          s.id === item.id ? { ...s, weight_percent: Number(e.target.value) } : s
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-1">Skor Lulus</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={item.minimum_passing_score}
                    onChange={(e) =>
                      setSettings((prev) =>
                        prev.map((s) =>
                          s.id === item.id
                            ? { ...s, minimum_passing_score: Number(e.target.value) }
                            : s
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-1">Berlaku (Bln)</label>
                  <input
                    type="number"
                    min={6}
                    max={60}
                    value={item.validity_months}
                    onChange={(e) =>
                      setSettings((prev) =>
                        prev.map((s) =>
                          s.id === item.id ? { ...s, validity_months: Number(e.target.value) } : s
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md"
                  />
                </div>
                <div className="md:col-span-1">
                  <button
                    type="button"
                    disabled={savingId === item.id}
                    onClick={() => handleSaveSetting(item)}
                    className="w-full py-2 px-2 bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] flex items-center justify-center disabled:opacity-50"
                    title="Simpan"
                  >
                    <Save className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Internal Admins Table */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DFE4EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
              Daftar Petugas Internal FGI ({admins.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Super Admin dapat memperbarui peran, departemen, dan status aktif petugas. Penambahan
              akun baru tetap dilakukan melalui Supabase Auth &amp; SQL Editor.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#936D21] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Least Privilege &amp; Anti-Lockout</span>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                <th className="py-3 px-4">Nama Lengkap</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">Departemen</th>
                <th className="py-3 px-4">Status</th>
                {isSuperAdmin && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFE4EC]">
              {admins.map((adm) => {
                const isSelf = adm.user_id === adminProfile?.user_id;
                return (
                  <tr key={adm.id} className="hover:bg-[#F4F6F9]/50">
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                      {adm.full_name}
                      {isSelf && (
                        <span className="ml-1.5 text-[10px] font-mono text-[#936D21]">(Anda)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{adm.email}</td>
                    <td className="py-3 px-4 font-medium text-[#0B1F3A]">{ROLE_LABELS[adm.role]}</td>
                    <td className="py-3 px-4 text-slate-600">{adm.department ?? '—'}</td>
                    <td
                      className={`py-3 px-4 font-semibold ${
                        adm.is_active ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {adm.is_active ? 'Aktif' : 'Nonaktif'}
                    </td>
                    {isSuperAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditAdmin(adm)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#DFE4EC] text-[#0B1F3A] rounded hover:bg-slate-50"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit Akses</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Admin Role & Active Status Modal */}
      <ConfirmModal
        open={Boolean(editingAdmin)}
        title={editingAdmin ? `Edit Akses — ${editingAdmin.full_name}` : ''}
        description={
          editingAdmin
            ? `${editingAdmin.email}. Perubahan peran dan status aktif langsung berlaku pada otorisasi RLS Supabase.`
            : ''
        }
        confirmLabel="Simpan Perubahan"
        loading={savingAdmin}
        onConfirm={handleSaveAdmin}
        onClose={() => setEditingAdmin(null)}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Peran Petugas *
            </label>
            <select
              value={adminForm.role}
              disabled={isEditingSelf}
              onChange={(e) =>
                setAdminForm((prev) => ({ ...prev, role: e.target.value as AdminRole }))
              }
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white disabled:bg-slate-100 disabled:text-slate-500"
            >
              {ADMIN_ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            {isEditingSelf && (
              <p className="text-[11px] text-amber-700 mt-1">
                Peran Super Admin milik akun Anda sendiri tidak dapat diturunkan.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Departemen / Unit Kerja
            </label>
            <input
              type="text"
              value={adminForm.department}
              onChange={(e) => setAdminForm((prev) => ({ ...prev, department: e.target.value }))}
              placeholder="Contoh: Corporate Procurement / Engineering"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
            />
          </div>

          <label
            className={`flex items-start gap-2.5 text-xs ${
              isEditingSelf ? 'text-slate-400 cursor-not-allowed' : 'text-slate-700 cursor-pointer'
            }`}
          >
            <input
              type="checkbox"
              checked={adminForm.is_active}
              disabled={isEditingSelf}
              onChange={(e) =>
                setAdminForm((prev) => ({ ...prev, is_active: e.target.checked }))
              }
              className="mt-0.5 rounded border-slate-300 text-[#0B1F3A]"
            />
            <span>
              <strong className="text-[#0B1F3A]">Akun Aktif</strong> — bila dinonaktifkan, petugas
              tidak dapat mengakses portal internal FGI hingga diaktifkan kembali.
            </span>
          </label>
        </div>
      </ConfirmModal>
    </div>
  );
};
