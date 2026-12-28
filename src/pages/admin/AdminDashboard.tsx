import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { ArrowRight, AlertTriangle, BellRing } from 'lucide-react';
import { AdminDashboardMetrics, AppRoute, DocumentType } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { DOCUMENT_TYPE_LABELS, formatDateID } from '../../lib/constants';
import { StatusLabel } from '../../components/StatusText';

interface AdminDashboardProps {
  onNavigate: (route: AppRoute) => void;
  onOpenContractor: (companyId: string) => void;
  onNotify?: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

interface RecentRow {
  id: string;
  company_name: string;
  application_number: string | null;
  status: string;
  submitted_at: string | null;
  category_id: string | null;
}

interface ExpiringDocRow {
  document_id: string;
  company_id: string;
  company_name: string;
  registration_number: string | null;
  company_status: string;
  document_type: DocumentType;
  original_filename: string;
  expiry_date: string;
  days_remaining: number;
  is_expired: boolean;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onNavigate,
  onOpenContractor,
  onNotify,
}) => {
  const { categories, adminProfile } = useAuth();
  const canSendReminder = Boolean(
    adminProfile && ['PROCUREMENT', 'FINANCE_REVIEWER', 'APPROVER', 'SUPER_ADMIN'].includes(adminProfile.role)
  );
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [recent, setRecent] = useState<RecentRow[]>([]);
  const [expiringDocs, setExpiringDocs] = useState<ExpiringDocRow[]>([]);
  const [expiringFilter, setExpiringFilter] = useState<'all' | 'expired' | 'soon'>('all');
  const [expiringNotice, setExpiringNotice] = useState<string | null>(null);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [categoryCounts, setCategoryCounts] = useState<{ name: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExpiring = useCallback(async () => {
    try {
      const client = requireSupabase();
      const { data, error: expErr } = await client.rpc('get_expiring_documents_report', {
        p_days_ahead: 30,
      });
      if (expErr) {
        if (expErr.message.includes('get_expiring_documents_report')) {
          setExpiringNotice(
            'Jalankan migrasi supabase/migrations/007_expiry_reminders.sql untuk mengaktifkan daftar pemantauan & pengingat masa berlaku dokumen.'
          );
          setExpiringDocs([]);
          return;
        }
        throw new Error(expErr.message);
      }
      setExpiringNotice(null);
      setExpiringDocs((data as ExpiringDocRow[]) ?? []);
    } catch {
      setExpiringDocs([]);
    }
  }, []);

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
          loadExpiring(),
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
  }, [categories, loadExpiring]);

  const handleSendReminder = async (doc: ExpiringDocRow) => {
    setSendingReminderId(doc.document_id);
    try {
      const client = requireSupabase();
      const { error: remErr } = await client.rpc('send_document_expiry_reminder', {
        p_document_id: doc.document_id,
      });
      if (remErr) throw new Error(remErr.message);
      onNotify?.(
        'success',
        'Pengingat dikirim',
        `Notifikasi pembaruan ${DOCUMENT_TYPE_LABELS[doc.document_type] ?? doc.document_type} dikirim ke ${doc.company_name}.`
      );
    } catch (err) {
      onNotify?.(
        'error',
        'Gagal mengirim pengingat',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSendingReminderId(null);
    }
  };

  const filteredExpiring = expiringDocs.filter((d) => {
    if (expiringFilter === 'expired') return d.is_expired;
    if (expiringFilter === 'soon') return !d.is_expired;
    return true;
  });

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
            Ringkasan statistik kontraktor, antrean verifikasi, dan pengawasan masa berlaku dokumen.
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

      {/* Expiring Documents Compliance Panel */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DFE4EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <div>
              <h2 className="font-display font-semibold text-base text-[#0B1F3A]">
                Dokumen Kedaluwarsa &amp; Hampir Kedaluwarsa (≤ 30 Hari)
              </h2>
              <p className="text-xs text-slate-500">
                Pantau masa berlaku SBU, SKK, dan legalitas rekanan serta kirim pengingat pembaruan langsung.
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto">
            {[
              { id: 'all' as const, label: `Semua (${expiringDocs.length})` },
              {
                id: 'expired' as const,
                label: `Kedaluwarsa (${expiringDocs.filter((d) => d.is_expired).length})`,
              },
              {
                id: 'soon' as const,
                label: `≤ 30 Hari (${expiringDocs.filter((d) => !d.is_expired).length})`,
              },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setExpiringFilter(f.id)}
                className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  expiringFilter === f.id
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-[#0B1F3A]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {expiringNotice ? (
          <p className="text-xs text-amber-800 bg-amber-50 px-6 py-4">{expiringNotice}</p>
        ) : loading ? (
          <div className="p-6 h-24 animate-pulse bg-slate-50" />
        ) : filteredExpiring.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">
            Tidak ada dokumen kedaluwarsa atau yang akan berakhir dalam 30 hari ke depan.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                  <th className="py-3 px-4">Perusahaan</th>
                  <th className="py-3 px-4">Jenis Dokumen</th>
                  <th className="py-3 px-4">Tanggal Berakhir</th>
                  <th className="py-3 px-4">Sisa Waktu</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {filteredExpiring.map((doc) => (
                  <tr key={doc.document_id} className="hover:bg-[#F4F6F9]/50">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#0B1F3A]">{doc.company_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {doc.registration_number ?? 'Belum Terbit'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#0F172A]">
                        {DOCUMENT_TYPE_LABELS[doc.document_type] ?? doc.document_type}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate max-w-[200px]">
                        {doc.original_filename}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateID(doc.expiry_date)}
                    </td>
                    <td
                      className={`py-3 px-4 font-semibold tabular-nums whitespace-nowrap ${
                        doc.is_expired ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {doc.is_expired
                        ? `Terlambat ${Math.abs(doc.days_remaining)} hari`
                        : `${doc.days_remaining} hari lagi`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canSendReminder && (
                          <button
                            type="button"
                            disabled={sendingReminderId === doc.document_id}
                            onClick={() => handleSendReminder(doc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#FCF9F0] border border-[#E5D3A8] text-[#936D21] rounded hover:bg-[#B88A2E] hover:text-white transition-colors disabled:opacity-50"
                          >
                            <BellRing className="w-3 h-3" />
                            <span>
                              {sendingReminderId === doc.document_id ? 'Mengirim...' : 'Pengingat'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenContractor(doc.company_id)}
                          className="text-xs font-semibold text-[#0B1F3A] hover:underline"
                        >
                          Periksa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
