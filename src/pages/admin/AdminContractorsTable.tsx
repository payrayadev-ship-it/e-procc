import React, { useCallback, useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Search, FileSpreadsheet, FileDown, ArrowUpDown, ChevronLeft, ChevronRight, Award, RefreshCw, WifiOff } from 'lucide-react';
import { ContractorStatus, ContractorWithRelations } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { formatSupabaseError, requireSupabase } from '../../lib/supabase';
import { formatDateID, isExpiredDate, STATUS_META } from '../../lib/constants';
import { exportContractorCertificateByCompanyId } from '../../lib/certificate';
import { StatusLabel } from '../../components/StatusText';

interface AdminContractorsTableProps {
  onOpenContractor: (companyId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const PAGE_SIZE = 10;

export const AdminContractorsTable: React.FC<AdminContractorsTableProps> = ({
  onOpenContractor,
  onNotify,
}) => {
  const { categories, scopes } = useAuth();
  const [rows, setRows] = useState<ContractorWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [exportingCertId, setExportingCertId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleExportRowCertificate = async (row: ContractorWithRelations) => {
    setExportingCertId(row.id);
    try {
      const cert = await exportContractorCertificateByCompanyId(row.id);
      onNotify(
        'success',
        'Sertifikat PDF Landscape diekspor',
        `${row.company_name} (${cert.certificate_number})`
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengekspor sertifikat',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setExportingCertId(null);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const client = requireSupabase();
      const [compRes, scopeLinkRes] = await Promise.all([
        client
          .from('contractor_companies')
          .select('*')
          .order('created_at', { ascending: false }),
        client.from('contractor_company_scopes').select('company_id, scope_id'),
      ]);
      if (compRes.error) throw new Error(compRes.error.message);
      if (scopeLinkRes.error) throw new Error(scopeLinkRes.error.message);

      const scopeMap = new Map<string, string[]>();
      for (const link of scopeLinkRes.data ?? []) {
        const scName = scopes.find((s) => s.id === link.scope_id)?.name;
        if (!scName) continue;
        const arr = scopeMap.get(link.company_id) ?? [];
        arr.push(scName);
        scopeMap.set(link.company_id, arr);
      }

      const hydrated: ContractorWithRelations[] = ((compRes.data ?? []) as ContractorWithRelations[]).map((c) => ({
        ...c,
        category_name: categories.find((cat) => cat.id === c.category_id)?.name ?? '—',
        scope_names: scopeMap.get(c.id) ?? [],
      }));
      setRows(hydrated);
    } catch (err) {
      const friendly = formatSupabaseError(err);
      setLoadError(friendly);
      onNotify('error', 'Gagal memuat database kontraktor', friendly);
    } finally {
      setLoading(false);
    }
  }, [categories, scopes, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && r.category_id !== categoryFilter) return false;
      if (q) {
        const hay = `${r.company_name} ${r.registration_number ?? ''} ${r.application_number ?? ''} ${r.nib ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return result.sort((a, b) => {
      const tA = new Date(a.submitted_at ?? a.created_at).getTime();
      const tB = new Date(b.submitted_at ?? b.created_at).getTime();
      return sortAsc ? tA - tB : tB - tA;
    });
  }, [rows, search, statusFilter, categoryFilter, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const escapeCsvCell = (raw: string): string => {
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const exportExcel = () => {
    const headers = [
      'No. Registrasi / Aplikasi',
      'Nama Perusahaan',
      'NIB',
      'Kategori',
      'Bidang Pekerjaan',
      'Tanggal Pendaftaran',
      'Status Verifikasi',
      'Berlaku Hingga',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filtered.map((r) =>
        [
          r.registration_number ?? r.application_number ?? 'DRAF',
          r.company_name,
          r.nib ?? '',
          r.category_name ?? '',
          (r.scope_names ?? []).join('; '),
          formatDateID(r.submitted_at ?? r.created_at),
          STATUS_META[r.status]?.label ?? r.status,
          formatDateID(r.valid_until),
        ]
          .map((v) => escapeCsvCell(String(v)))
          .join(',')
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FGI_Kontraktor_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify('success', 'Ekspor Excel (CSV) berhasil');
  };

  const exportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text('PT Foresyndo Global Indonesia — Database Kontraktor', 14, 15);
    doc.setFontSize(9);
    doc.text(`Tanggal Ekspor: ${formatDateID(new Date().toISOString())}`, 14, 21);

    autoTable(doc, {
      startY: 26,
      head: [['No. Registrasi', 'Nama Perusahaan', 'NIB', 'Kategori', 'Bidang Pekerjaan', 'Tanggal', 'Status']],
      body: filtered.map((r) => [
        r.registration_number ?? r.application_number ?? 'DRAF',
        r.company_name,
        r.nib ?? '—',
        r.category_name ?? '—',
        (r.scope_names ?? []).join(', ') || '—',
        formatDateID(r.submitted_at ?? r.created_at),
        STATUS_META[r.status]?.label ?? r.status,
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [11, 31, 58] },
    });
    doc.save(`FGI_Kontraktor_${new Date().toISOString().slice(0, 10)}.pdf`);
    onNotify('success', 'Ekspor PDF berhasil');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Database Kontraktor
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Cari, filter, verifikasi, dan ekspor data seluruh kontraktor terdaftar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>Ekspor Excel</span>
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={exportPDF}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4 text-red-700" />
            <span>Ekspor PDF</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nama perusahaan, NIB, atau nomor registrasi..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#DFE4EC] rounded-md"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
          >
            <option value="ALL">Semua Status</option>
            {(Object.keys(STATUS_META) as ContractorStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_META[st].label}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white"
          >
            <option value="ALL">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-1">
          <button
            type="button"
            onClick={() => setSortAsc((prev) => !prev)}
            title="Urutkan tanggal"
            className="w-full h-full py-2 px-2 flex items-center justify-center border border-[#DFE4EC] rounded-md hover:bg-slate-50 text-slate-600"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : loadError ? (
          <div className="py-12 px-6 text-center space-y-3">
            <WifiOff className="w-7 h-7 text-rose-600 mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-semibold text-[#0B1F3A]">
                Koneksi ke Supabase Gagal
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">{loadError}</p>
            </div>
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        ) : paged.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-12">
            Tidak ada data kontraktor yang sesuai filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                  <th className="py-3 px-4">No. Registrasi / Aplikasi</th>
                  <th className="py-3 px-4">Nama Perusahaan</th>
                  <th className="py-3 px-4">NIB</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Bidang Pekerjaan</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EC]">
                {paged.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F4F6F9]/50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.registration_number ?? row.application_number ?? 'DRAF'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{row.company_name}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {row.nib ?? '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{row.category_name}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-[180px] truncate">
                      {(row.scope_names ?? []).join(', ') || '—'}
                    </td>
                    <td className="py-3 px-4 tabular-nums whitespace-nowrap text-slate-600">
                      {formatDateID(row.submitted_at ?? row.created_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={row.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {row.status === 'APPROVED' &&
                          row.registration_number &&
                          !isExpiredDate(row.valid_until) && (
                            <button
                              type="button"
                              disabled={exportingCertId === row.id}
                              onClick={() => handleExportRowCertificate(row)}
                              title="Ekspor Sertifikat PDF (Landscape)"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#936D21] border border-[#E5D3A8] bg-[#FCF9F0] rounded hover:bg-[#B88A2E] hover:text-white transition-colors disabled:opacity-50"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>{exportingCertId === row.id ? '...' : 'PDF'}</span>
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => onOpenContractor(row.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] border border-[#DFE4EC] rounded hover:bg-[#0B1F3A] hover:text-white transition-colors"
                        >
                          Detail
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#DFE4EC] flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">
            Menampilkan {paged.length} dari {filtered.length} kontraktor
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="p-1.5 border border-[#DFE4EC] rounded disabled:opacity-40 hover:bg-slate-50"
              aria-label="Halaman sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 border border-[#DFE4EC] rounded disabled:opacity-40 hover:bg-slate-50"
              aria-label="Halaman berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
