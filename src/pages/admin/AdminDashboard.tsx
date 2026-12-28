import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { AdminDashboardMetrics, AppRoute } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { formatDateID } from '../../lib/constants';
import { StatusLabel } from '../../components/StatusText';

interface AdminDashboardProps {
  onNavigate: (route: AppRoute) => void;
  onOpenContractor: (companyId: string) => void;
}

interface RecentRow {
  id: string;
  company_name: string;
  application_number: string | null;
  status: string;
  submitted_at: string | null;
  category_id: string | null;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onNavigate,
  onOpenContractor,
}) => {
  const { categories } = useAuth();
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [recent, setRecent] = useState<RecentRow[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<{ name: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const client = requireSupabase();
        const [metricsRes, listRes] = await Promise.all([
          client.rpc('get_admin_dashboard_metrics'),
          client
            .from('contractor_companies')
            .select('id, company_name, application_number, status, submitted_at, category_id')
            .order('submitted_at', { ascending: false, nullsFirst: false })
            .limit(100),
        ]);

        if (metricsRes.error) throw new Error(metricsRes.error.message);
        if (listRes.error) throw new Error(listRes.error.message);

        if (!active) return;
        setMetrics(metricsRes.data as AdminDashboardMetrics);
        const rows = (listRes.data as RecentRow[]) ?? [];
        setRecent(rows.slice(0, 6));

        const countsMap = new Map<string, number>();
        for (const cat of categories) countsMap.set(cat.id, 0);
        for (const row of rows) {
          if (row.category_id) {
            countsMap.set(row.category_id, (countsMap.get(row.category_id) ?? 0) + 1);
          }
        }
        setCategoryCounts(
          categories.map((cat) => ({
            name: cat.name.replace(' Contractor', ''),
            count: countsMap.get(cat.id) ?? 0,
          }))
        );
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [categories]);

  const statusChartData = metrics
    ? [
        { name: 'Menunggu', value: metrics.awaiting_verification },
        { name: 'Evaluasi', value: metrics.under_evaluation },
        { name: 'Revisi', value: metrics.revision_required },
        { name: 'Persetujuan', value: metrics.pending_approval },
        { name: 'Disetujui', value: metrics.verified_approved },
        { name: 'Ditolak', value: metrics.rejected },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Dashboard Administrasi FGI
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Ringkasan statistik kontraktor dan antrean verifikasi langsung dari database Supabase.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('admin-contractors')}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md whitespace-nowrap"
        >
          <span>Database Kontraktor</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* KPI Grid (9 core metrics) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Kontraktor', value: metrics?.total_contractors ?? 0, tone: 'text-[#0B1F3A]' },
          { label: 'Pendaftar Baru (30 Hari)', value: metrics?.new_registrations ?? 0, tone: 'text-[#0B1F3A]' },
          { label: 'Menunggu Verifikasi', value: metrics?.awaiting_verification ?? 0, tone: 'text-[#1E40AF]' },
          { label: 'Dalam Evaluasi', value: metrics?.under_evaluation ?? 0, tone: 'text-amber-700' },
          { label: 'Memerlukan Revisi', value: metrics?.revision_required ?? 0, tone: 'text-orange-700' },
          { label: 'Menunggu Persetujuan', value: metrics?.pending_approval ?? 0, tone: 'text-[#936D21]' },
          { label: 'Terverifikasi / Disetujui', value: metrics?.verified_approved ?? 0, tone: 'text-emerald-700' },
          { label: 'Ditolak', value: metrics?.rejected ?? 0, tone: 'text-red-700' },
          { label: 'Dokumen Kedaluwarsa / <30h', value: metrics?.expiring_documents ?? 0, tone: 'text-amber-800' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-[#DFE4EC] rounded-lg p-4">
            <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
            <p className={`font-display font-bold text-2xl mt-1 tabular-nums ${card.tone}`}>
              {loading ? '—' : card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Live Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A] mb-4">
            Distribusi Status Pendaftaran
          </h2>
          {loading ? (
            <div className="h-64 bg-slate-100 rounded animate-pulse" />
          ) : (metrics?.total_contractors ?? 0) === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-[#DFE4EC] rounded">
              Belum ada data kontraktor terdaftar di database.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E9F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#DFE4EC] rounded-lg p-6">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A] mb-4">
            Kontraktor per Kategori Utama
          </h2>
          {loading ? (
            <div className="h-64 bg-slate-100 rounded animate-pulse" />
          ) : (metrics?.total_contractors ?? 0) === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 border border-dashed border-[#DFE4EC] rounded">
              Grafik otomatis terisi ketika kontraktor mulai mendaftar.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryCounts} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E9F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#B88A2E" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Recent Applications */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DFE4EC] flex items-center justify-between gap-4">
          <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
            Pendaftaran Terbaru
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('admin-contractors')}
            className="text-xs font-semibold text-[#0B1F3A] hover:underline"
          >
            Lihat Semua
          </button>
        </div>
        {loading ? (
          <div className="p-6 h-32 animate-pulse bg-slate-50" />
        ) : recent.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-10">
            Belum ada pendaftaran kontraktor masuk.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Aplikasi</th>
                  <th className="py-3 px-4">Nama Perusahaan</th>
                  <th className="py-3 px-4">Tanggal Pengajuan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {recent.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F4F6F9]/50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {row.application_number ?? 'DRAF'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{row.company_name}</td>
                    <td className="py-3 px-4 tabular-nums text-slate-600">
                      {formatDateID(row.submitted_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={row.status as never} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenContractor(row.id)}
                        className="text-xs font-semibold text-[#0B1F3A] hover:underline"
                      >
                        Periksa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
