import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  FileCheck2,
  Layers,
  ShieldCheck,
  SearchCheck,
  LogIn,
  Gavel,
} from 'lucide-react';
import { AppRoute, TenderType } from '../types/contractor';
import {
  FGI_ASSETS,
  formatDateID,
  PROGRESS_STEPS,
  PUBLIC_CATEGORIES,
  PUBLIC_SCOPES,
  TENDER_TYPE_LABELS,
} from '../lib/constants';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { FgiLogo } from '../components/FgiLogo';
import { SupabaseConfigBanner } from '../components/SupabaseConfigBanner';

interface PublicContractorRow {
  registration_number: string;
  company_name: string;
  legal_entity_type: string;
  category_name: string;
  scope_names: string[];
  city: string | null;
  province: string | null;
  valid_until: string | null;
}

interface PublicTenderRow {
  tender_number: string;
  title: string;
  tender_type: TenderType;
  category_name: string;
  location: string | null;
  submission_deadline: string;
  description: string;
}

interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigate,
  isAuthenticated,
  isAdmin,
}) => {
  const [publicTab, setPublicTab] = useState<'contractors' | 'tenders'>('contractors');
  const [publicContractors, setPublicContractors] = useState<PublicContractorRow[]>([]);
  const [publicTenders, setPublicTenders] = useState<PublicTenderRow[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(isSupabaseConfigured);

  const [publicMigrationPending, setPublicMigrationPending] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoadingPublic(false);
      return;
    }
    let active = true;
    const isMissingRpc = (err: { code?: string; message?: string } | null) =>
      Boolean(
        err &&
          (err.code === 'PGRST202' ||
            /could not find the function|does not exist|404/i.test(err.message ?? ''))
      );

    const loadPublic = async () => {
      setLoadingPublic(true);
      try {
        const client = requireSupabase();
        const [ctrRes, tndRes] = await Promise.all([
          client.rpc('get_public_approved_contractors'),
          client.rpc('get_public_open_tenders'),
        ]);
        if (!active) return;
        const missing = isMissingRpc(ctrRes.error) || isMissingRpc(tndRes.error);
        setPublicMigrationPending(missing);
        if (!ctrRes.error && Array.isArray(ctrRes.data)) {
          setPublicContractors(ctrRes.data as PublicContractorRow[]);
        }
        if (!tndRes.error && Array.isArray(tndRes.data)) {
          setPublicTenders(tndRes.data as PublicTenderRow[]);
        }
      } catch {
        if (active) setPublicMigrationPending(true);
      } finally {
        if (active) setLoadingPublic(false);
      }
    };
    loadPublic();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-white text-[#0F172A] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#DFE4EC]">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand mark */}
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="focus-visible:outline-offset-4 whitespace-nowrap shrink-0"
            aria-label="Beranda PT Foresyndo Global Indonesia"
          >
            <FgiLogo variant="dark" size="sm" />
          </button>

          {/* Zone 2: 4 concise single-line navigation links */}
          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#program"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Program
            </a>
            <a
              href="#persyaratan"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Persyaratan
            </a>
            <a
              href="#klasifikasi"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Klasifikasi
            </a>
            <a
              href="#alur"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Alur Registrasi
            </a>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  isAuthenticated
                    ? isAdmin
                      ? 'admin-dashboard'
                      : 'contractor-dashboard'
                    : 'register'
                )
              }
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#153156] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {isAuthenticated
                ? isAdmin
                  ? 'Buka Portal Internal'
                  : 'Buka Dashboard'
                : 'Daftar Kontraktor'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative bg-[#071528] text-white overflow-hidden">
          <div className="absolute inset-0">
            <img
              src={FGI_ASSETS.heroConstruction}
              alt="Proyek konstruksi gedung bertingkat modern pada waktu senja"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center opacity-55"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#071528]/95 via-[#0B1F3A]/85 to-[#071528]/55" />
          </div>

          <div className="relative max-w-[1280px] mx-auto px-6 py-20 lg:py-28">
            <div className="max-w-2xl">
              <p className="text-xs font-medium tracking-[0.06em] text-[#E6C981] mb-4">
                PT Foresyndo Global Indonesia · E-Procurement Konstruksi
              </p>
              <h1
                className="font-display font-bold text-white leading-[1.12] tracking-tight"
                style={{ fontSize: 'clamp(2.2rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Portal Pendaftaran &amp; Verifikasi Kontraktor Resmi
              </h1>
              <p className="mt-5 text-base lg:text-[17px] text-slate-200 leading-relaxed max-w-[60ch]">
                Platform terintegrasi untuk registrasi legalitas badan usaha, evaluasi kualifikasi
                teknis dan keuangan, serta penerbitan nomor registrasi kontraktor terverifikasi bagi
                peluang tender proyek FGI.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Daftar Kontraktor</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Masuk Portal</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('status')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-100 hover:text-white underline underline-offset-4 decoration-[#E6C981]/60 hover:decoration-[#E6C981] transition-colors whitespace-nowrap shrink-0"
                >
                  <SearchCheck className="w-4 h-4" />
                  <span>Cek Status Registrasi</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Key Program Facts Strip */}
        <section id="program" className="bg-[#F4F6F9] border-b border-[#DFE4EC]">
          <div className="max-w-[1280px] mx-auto px-6 py-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 lg:divide-x lg:divide-[#DFE4EC]">
              <div className="lg:pr-6">
                <p className="font-display font-bold text-2xl text-[#0B1F3A] tabular-nums">5 Kategori</p>
                <p className="text-xs text-slate-600 mt-1">
                  General, MEP, Civil, Specialist, dan Equipment &amp; Service
                </p>
              </div>
              <div className="lg:px-6">
                <p className="font-display font-bold text-2xl text-[#0B1F3A] tabular-nums">10 Bidang</p>
                <p className="text-xs text-slate-600 mt-1">
                  Dukungan multi-pilihan bidang pekerjaan sesuai SBU perusahaan
                </p>
              </div>
              <div className="lg:px-6">
                <p className="font-display font-bold text-2xl text-[#0B1F3A] tabular-nums">9 Tahap</p>
                <p className="text-xs text-slate-600 mt-1">
                  Verifikasi berjenjang dengan pemisahan wewenang (SoD)
                </p>
              </div>
              <div className="lg:pl-6">
                <p className="font-display font-bold text-2xl text-[#0B1F3A] tabular-nums">24 Bulan</p>
                <p className="text-xs text-slate-600 mt-1">
                  Masa berlaku nomor registrasi sebelum perpanjangan berkala
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Config Notice if Supabase env vars missing */}
        <div className="max-w-[1280px] mx-auto px-6 pt-8">
          <SupabaseConfigBanner />
        </div>

        {/* Requirements Section */}
        <section id="persyaratan" className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-2">
                Standar Kualifikasi Vendor
              </p>
              <h2
                className="font-display font-bold text-[#0B1F3A] text-3xl leading-tight tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                Persyaratan Pendaftaran Kontraktor FGI
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed mt-4">
                Setiap calon mitra kontraktor wajib menyiapkan dokumen legalitas asli, bukti
                pengalaman proyek relevan, serta data kapasitas keuangan. Seluruh berkas disimpan
                pada penyimpanan privat terenkripsi dan tidak pernah dipublikasikan.
              </p>
              <div className="mt-8 grid grid-cols-2 gap-4">
                <div className="aspect-[4/3] rounded-md overflow-hidden border border-[#DFE4EC] bg-gradient-to-br from-[#0B1F3A] to-[#153156]">
                  <img
                    src={FGI_ASSETS.civilInfrastructure}
                    alt="Proyek jalan layang dan infrastruktur sipil beton prategang"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
                <div className="aspect-[4/3] rounded-md overflow-hidden border border-[#DFE4EC] bg-gradient-to-br from-[#0B1F3A] to-[#153156]">
                  <img
                    src={FGI_ASSETS.mepFacility}
                    alt="Instalasi fasilitas mekanikal dan elektrikal gedung komersial"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 divide-y divide-[#DFE4EC] border-t border-b border-[#DFE4EC]">
              <div className="py-6 flex gap-4">
                <FileCheck2 className="w-5 h-5 text-[#0B1F3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    01. Legalitas Badan Usaha
                  </h3>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Akta pendirian beserta perubahan terakhir, SK Kemenkumham (jika relevan), Nomor
                    Induk Berusaha (NIB 13 digit), NPWP perusahaan, dan Sertifikat Badan Usaha (SBU)
                    aktif sesuai bidang pekerjaan yang didaftarkan.
                  </p>
                </div>
              </div>

              <div className="py-6 flex gap-4">
                <Layers className="w-5 h-5 text-[#0B1F3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    02. Pengalaman, Personel &amp; Peralatan
                  </h3>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Portofolio proyek yang telah diselesaikan beserta nilai kontrak dan bukti SPK atau
                    BAST, daftar tenaga ahli bersertifikat SKK, serta daftar peralatan milik sendiri
                    atau kontrak sewa aktif.
                  </p>
                </div>
              </div>

              <div className="py-6 flex gap-4">
                <ShieldCheck className="w-5 h-5 text-[#0B1F3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    03. Kapasitas Keuangan Terlindungi
                  </h3>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Modal disetor, kemampuan keuangan, laporan keuangan terakhir, dan surat referensi
                    bank. Data finansial dipisahkan pada tingkat kebijakan akses database sehingga
                    hanya dapat diakses oleh Finance Reviewer dan Approver berwenang.
                  </p>
                </div>
              </div>

              <div className="py-6 flex gap-4">
                <Building2 className="w-5 h-5 text-[#0B1F3A] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0B1F3A]">
                    04. Format &amp; Batas Unggah Dokumen
                  </h3>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Format PDF, JPG, atau PNG dengan ukuran maksimum 10 MB per file. Semua dokumen
                    wajib diunduh menggunakan tautan sementara (signed URL) berjangka waktu singkat.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Classifications & Scopes */}
        <section id="klasifikasi" className="bg-[#F4F6F9] border-t border-b border-[#DFE4EC] py-16 lg:py-20">
          <div className="max-w-[1280px] mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-2">
                Klasifikasi Rekanan
              </p>
              <h2 className="font-display font-bold text-[#0B1F3A] text-3xl tracking-tight">
                Kategori Kontraktor yang Diterima
              </h2>
              <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                Pilih satu kategori utama dan satu atau lebih bidang pekerjaan yang relevan saat
                mengisi profil perusahaan.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {PUBLIC_CATEGORIES.map((cat, idx) => (
                <div
                  key={cat.code}
                  className={`bg-white border border-[#DFE4EC] rounded-lg p-6 ${
                    idx === 0 ? 'lg:col-span-2' : ''
                  }`}
                >
                  <p className="text-xs font-mono text-[#936D21] mb-2 tabular-nums">
                    0{idx + 1} · {cat.code}
                  </p>
                  <h3 className="font-display font-semibold text-lg text-[#0B1F3A]">
                    {cat.name}
                  </h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{cat.description}</p>
                </div>
              ))}
            </div>

            <div className="mt-10 pt-8 border-t border-[#DFE4EC]">
              <h3 className="font-display font-semibold text-sm text-[#0B1F3A] mb-4">
                Cakupan Bidang Pekerjaan (Multi-Pilihan)
              </h3>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-700">
                {PUBLIC_SCOPES.map((scope, index) => (
                  <React.Fragment key={scope}>
                    <span>{scope}</span>
                    {index < PUBLIC_SCOPES.length - 1 && (
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Registration & Verification Flow */}
        <section id="alur" className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-2">
              Transparansi Proses
            </p>
            <h2 className="font-display font-bold text-[#0B1F3A] text-3xl tracking-tight">
              Alur Registrasi &amp; Verifikasi 9 Tahap
            </h2>
            <p className="text-sm text-slate-600 mt-3 leading-relaxed">
              Setiap tahap dicatat pada log audit yang tidak dapat diubah oleh pendaftar. Nomor
              registrasi unik diterbitkan secara atomik di server hanya setelah seluruh evaluasi
              selesai.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-8">
            {PROGRESS_STEPS.map((item) => (
              <div key={item.step} className="border-t border-[#DFE4EC] pt-4">
                <span className="font-mono text-xs font-semibold text-[#B88A2E] tabular-nums">
                  0{item.step}
                </span>
                <h3 className="font-display font-semibold text-base text-[#0B1F3A] mt-1">
                  {item.label}
                </h3>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>

          {/* Live Public Directory (Non-sensitive data only) */}
          <div id="direktori-publik" className="mt-16 pt-12 border-t border-[#DFE4EC]">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-1.5">
                  Transparansi Publik
                </p>
                <h2 className="font-display font-bold text-[#0B1F3A] text-2xl tracking-tight">
                  Direktori Rekanan Resmi &amp; Tender Terbuka
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Hanya menampilkan informasi publik non-sensitif (tanpa NPWP, NIB, kontak PIC, HPS, maupun nilai penawaran).
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setPublicTab('contractors')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    publicTab === 'contractors'
                      ? 'bg-white text-[#0B1F3A] shadow-sm'
                      : 'text-slate-600 hover:text-[#0B1F3A]'
                  }`}
                >
                  Kontraktor Aktif ({publicContractors.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPublicTab('tenders')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    publicTab === 'tenders'
                      ? 'bg-white text-[#0B1F3A] shadow-sm'
                      : 'text-slate-600 hover:text-[#0B1F3A]'
                  }`}
                >
                  Tender Terbuka ({publicTenders.length})
                </button>
              </div>
            </div>

            <div className="bg-white border border-[#DFE4EC] rounded-lg overflow-hidden">
              {!isSupabaseConfigured ? (
                <p className="text-xs text-slate-500 text-center py-8 px-4">
                  Hubungkan kredensial Supabase dan jalankan migrasi <code className="font-mono">008_public_read_directory.sql</code> untuk menampilkan data publik secara langsung.
                </p>
              ) : loadingPublic ? (
                <div className="p-6 h-28 animate-pulse bg-slate-50" />
              ) : publicMigrationPending ? (
                <p className="text-xs text-slate-600 text-center py-8 px-4">
                  Fungsi direktori publik belum tersedia di database Supabase Anda. Jalankan migrasi{' '}
                  <code className="font-mono text-[#0B1F3A]">supabase/migrations/008_public_read_directory.sql</code>{' '}
                  di Supabase SQL Editor untuk mengaktifkannya.
                </p>
              ) : publicTab === 'contractors' ? (
                publicContractors.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8 px-4">
                    Belum ada kontraktor berstatus Disetujui (aktif) pada direktori publik.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F4F6F9] border-b border-[#DFE4EC] font-semibold text-slate-600">
                          <th className="py-3 px-4">No. Registrasi</th>
                          <th className="py-3 px-4">Nama Perusahaan</th>
                          <th className="py-3 px-4">Kategori</th>
                          <th className="py-3 px-4">Domisili</th>
                          <th className="py-3 px-4">Berlaku Hingga</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFE4EC]">
                        {publicContractors.map((c) => (
                          <tr key={c.registration_number} className="hover:bg-[#F4F6F9]/50">
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {c.registration_number}
                            </td>
                            <td className="py-3 px-4 font-semibold text-[#0B1F3A]">
                              {c.company_name}
                              <span className="block font-normal text-slate-500">
                                {c.legal_entity_type}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-700">
                              {c.category_name}
                              {c.scope_names.length > 0 && (
                                <span className="block text-[11px] text-slate-500 truncate max-w-[220px]">
                                  {c.scope_names.join(', ')}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {[c.city, c.province].filter(Boolean).join(', ') || '—'}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatDateID(c.valid_until)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : publicTenders.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8 px-4">
                  Saat ini belum ada paket tender atau RFQ terbuka yang dipublikasikan.
                </p>
              ) : (
                <div className="divide-y divide-[#DFE4EC]">
                  {publicTenders.map((t) => (
                    <div
                      key={t.tender_number}
                      className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 hover:bg-[#F4F6F9]/50"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] font-mono text-[#936D21] tabular-nums">
                          {t.tender_number} · {TENDER_TYPE_LABELS[t.tender_type]} · {t.category_name}
                        </p>
                        <h3 className="font-display font-semibold text-sm text-[#0B1F3A] flex items-center gap-2">
                          <Gavel className="w-3.5 h-3.5 text-[#B88A2E] shrink-0" />
                          <span className="truncate">{t.title}</span>
                        </h3>
                        <p className="text-xs text-slate-600 line-clamp-2">{t.description}</p>
                      </div>
                      <div className="sm:text-right shrink-0 space-y-2">
                        <p className="text-xs text-slate-500 tabular-nums">
                          Batas: <strong className="text-[#0B1F3A]">{formatDateID(t.submission_deadline)}</strong>
                        </p>
                        <button
                          type="button"
                          onClick={() => onNavigate('login')}
                          className="px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#153156]"
                        >
                          Masuk untuk Menawar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Final Call to Action */}
          <div className="mt-16 bg-[#0B1F3A] text-white rounded-lg p-8 lg:p-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="max-w-xl">
              <h3 className="font-display font-bold text-2xl text-white">
                Siap Mendaftarkan Perusahaan Anda?
              </h3>
              <p className="text-sm text-slate-200 mt-2 leading-relaxed">
                Buat akun kontraktor menggunakan email resmi perusahaan untuk memulai pengisian
                profil, pengunggahan dokumen legalitas, dan pemantauan status verifikasi secara
                langsung.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="px-5 py-2.5 text-sm font-semibold bg-[#B88A2E] hover:bg-[#936D21] text-white rounded-md transition-colors whitespace-nowrap"
              >
                Daftar Kontraktor
              </button>
              <button
                type="button"
                onClick={() => onNavigate('status')}
                className="px-5 py-2.5 text-sm font-medium text-white border border-white/25 hover:bg-white/10 rounded-md transition-colors whitespace-nowrap"
              >
                Cek Status
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Corporate Footer */}
      <footer className="bg-[#071528] text-slate-300 border-t border-white/10">
        <div className="max-w-[1280px] mx-auto px-6 py-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div>
            <FgiLogo variant="light" size="sm" showFullName />
            <p className="text-xs text-slate-400 mt-2">
              E-Procurement Konstruksi · Sistem Pendaftaran &amp; Verifikasi Kontraktor
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-300">
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="hover:text-white transition-colors"
            >
              Daftar Kontraktor
            </button>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="hover:text-white transition-colors"
            >
              Masuk Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="hover:text-white transition-colors"
            >
              Cek Status
            </button>
            <button
              type="button"
              onClick={() => onNavigate('verify')}
              className="hover:text-white transition-colors"
            >
              Verifikasi Sertifikat
            </button>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="text-[#E6C981] hover:text-white transition-colors"
            >
              Portal Internal FGI
            </button>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="max-w-[1280px] mx-auto px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} PT Foresyndo Global Indonesia. Seluruh hak cipta dilindungi.</span>
            <span>Keamanan data didukung autentikasi terenkripsi &amp; penyimpanan dokumen privat.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
