import React, { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { ContractorAdmin, EvaluationSetting } from '../../types/contractor';
import { requireSupabase } from '../../lib/supabase';
import { ROLE_LABELS } from '../../lib/constants';

interface AdminSettingsPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const AdminSettingsPage: React.FC<AdminSettingsPageProps> = ({ onNotify }) => {
  const [settings, setSettings] = useState<EvaluationSetting[]>([]);
  const [admins, setAdmins] = useState<ContractorAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const client = requireSupabase();
    const [setRes, admRes] = await Promise.all([
      client.from('contractor_evaluation_settings').select('*').order('setting_key'),
      client.from('contractor_admins').select('*').order('created_at', { ascending: false }),
    ]);
    setSettings((setRes.data as EvaluationSetting[]) ?? []);
    setAdmins((admRes.data as ContractorAdmin[]) ?? []);
    setLoading(false);
  }, []);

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
      onNotify('error', 'Gagal menyimpan konfigurasi', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
          Pengaturan Sistem &amp; Petugas Internal
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Dikelola khusus oleh Super Admin untuk bobot evaluasi dan pemantauan akses petugas FGI.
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
        <div className="px-6 py-4 border-b border-[#DFE4EC]">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Daftar Petugas Internal FGI ({admins.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Penambahan akun admin baru dilakukan melalui Supabase Auth &amp; SQL Editor dengan
            prinsip least privilege.
          </p>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFE4EC]">
              {admins.map((adm) => (
                <tr key={adm.id}>
                  <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{adm.full_name}</td>
                  <td className="py-3 px-4 text-slate-600">{adm.email}</td>
                  <td className="py-3 px-4 font-medium text-[#0B1F3A]">{ROLE_LABELS[adm.role]}</td>
                  <td className="py-3 px-4 text-slate-600">{adm.department ?? '—'}</td>
                  <td className="py-3 px-4">{adm.is_active ? 'Aktif' : 'Nonaktif'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
