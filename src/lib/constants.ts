import {
  AdminRole,
  BidDocumentType,
  BidStatus,
  ContractorStatus,
  DocumentType,
  DocumentVerificationStatus,
  TenderDocumentType,
  TenderStatus,
  TenderType,
} from '../types/contractor';

import heroConstructionImg from '../assets/images/fgi_hero_construction_1798441167411.jpg';
import civilInfrastructureImg from '../assets/images/fgi_civil_infrastructure_1798441166125.jpg';
import mepFacilityImg from '../assets/images/fgi_mep_facility_1798441167519.jpg';

export const FGI_ASSETS = {
  logo: '/assets/aistudio/android-chrome-512x512_fbf2dc87.png',
  heroConstruction: heroConstructionImg,
  civilInfrastructure: civilInfrastructureImg,
  mepFacility: mepFacilityImg,
};

export const LEGAL_ENTITY_TYPES = [
  'PT',
  'CV',
  'Firma',
  'Koperasi',
  'BUMN',
  'BUMD',
  'PMA',
  'Persekutuan Perdata',
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const MAX_TENDER_DOC_BYTES = 20 * 1024 * 1024; // 20 MB
export const ALLOWED_TENDER_DOC_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'image/jpeg',
  'image/png',
] as const;

export const TENDER_DOC_ACCEPT =
  '.pdf,.xlsx,.xls,.docx,.doc,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/jpeg,image/png';

export const BID_DOCUMENT_CATALOG: {
  type: BidDocumentType;
  label: string;
  description: string;
  required: boolean;
}[] = [
  {
    type: 'RAB',
    label: 'RAB (Rencana Anggaran Biaya)',
    description: 'Rincian volume dan harga penawaran pekerjaan (PDF / Excel).',
    required: true,
  },
  {
    type: 'AHSP',
    label: 'AHSP (Analisa Harga Satuan Pekerjaan)',
    description: 'Analisa koefisien material, upah, dan alat (PDF / Excel).',
    required: true,
  },
  {
    type: 'TIME_SCHEDULE',
    label: 'Time Schedule / Kurva S',
    description: 'Jadwal pelaksanaan dan bobot mingguan proyek (PDF / Excel / Gambar).',
    required: true,
  },
  {
    type: 'METODE_KERJA',
    label: 'Metode Pelaksanaan Kerja',
    description: 'Tahapan teknis pelaksanaan, K3, dan urutan pekerjaan (PDF / Word).',
    required: true,
  },
];

export const BID_DOC_TYPE_LABELS: Record<BidDocumentType, string> = {
  RAB: 'RAB',
  AHSP: 'AHSP',
  TIME_SCHEDULE: 'Time Schedule / Kurva S',
  METODE_KERJA: 'Metode Kerja',
  LAINNYA: 'Dokumen Pendukung Lainnya',
};

export const MAX_TENDER_PACKAGE_BYTES = 25 * 1024 * 1024; // 25 MB
export const ALLOWED_TENDER_PACKAGE_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'image/jpeg',
  'image/png',
  'application/zip',
  'application/x-zip-compressed',
] as const;

export const TENDER_PACKAGE_ACCEPT =
  '.pdf,.xlsx,.xls,.docx,.doc,.jpg,.jpeg,.png,.zip,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/jpeg,image/png,application/zip';

export const TENDER_PACKAGE_DOC_LABELS: Record<TenderDocumentType, string> = {
  RKS: 'RKS (Rencana Kerja & Syarat)',
  BOQ_KOSONG: 'BOQ Kosong',
  GAMBAR_KERJA: 'Gambar Kerja / DED',
  LAINNYA: 'Lampiran Lainnya',
};

export function isInlinePreviewable(mimeType: string, filename = ''): 'pdf' | 'image' | null {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = filename.toLowerCase();
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (
    lowerMime === 'image/jpeg' ||
    lowerMime === 'image/png' ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.png')
  ) {
    return 'image';
  }
  return null;
}

export const DOCUMENT_TYPE_CATALOG: {
  type: DocumentType;
  label: string;
  description: string;
  financialRestricted?: boolean;
  defaultRequired?: boolean;
}[] = [
  {
    type: 'AKTA_PENDIRIAN',
    label: 'Akta Pendirian Perusahaan',
    description: 'Salinan lengkap akta pendirian notaris beserta lampiran.',
    defaultRequired: true,
  },
  {
    type: 'AKTA_PERUBAHAN',
    label: 'Akta Perubahan Terakhir',
    description: 'Jika terdapat perubahan susunan pengurus, modal, atau bidang usaha.',
  },
  {
    type: 'SK_KEMENKUMHAM',
    label: 'SK Kemenkumham',
    description: 'Pengesahan badan hukum dari Kementerian Hukum dan HAM jika relevan.',
  },
  {
    type: 'NIB',
    label: 'Nomor Induk Berusaha (NIB)',
    description: 'Dokumen NIB resmi yang diterbitkan melalui sistem OSS.',
    defaultRequired: true,
  },
  {
    type: 'NPWP',
    label: 'NPWP Perusahaan',
    description: 'Kartu atau surat keterangan terdaftar NPWP badan usaha.',
    defaultRequired: true,
  },
  {
    type: 'SBU',
    label: 'Sertifikat Badan Usaha (SBU)',
    description: 'SBU aktif yang sesuai dengan klasifikasi dan bidang pekerjaan.',
    defaultRequired: true,
  },
  {
    type: 'SKK_TENAGA_AHLI',
    label: 'SKK Tenaga Ahli',
    description: 'Sertifikat Kompetensi Kerja tenaga ahli utama sesuai persyaratan.',
  },
  {
    type: 'LAPORAN_KEUANGAN',
    label: 'Laporan Keuangan',
    description: 'Neraca dan laporan laba rugi 2 tahun terakhir (rahasia — hanya Keuangan/Penyetuju).',
    financialRestricted: true,
    defaultRequired: true,
  },
  {
    type: 'PENGALAMAN_PROYEK',
    label: 'Bukti Pengalaman Proyek',
    description: 'Kontrak, SPK, atau berita acara serah terima (BAST) proyek sejenis.',
    defaultRequired: true,
  },
  {
    type: 'DAFTAR_PERALATAN',
    label: 'Daftar & Bukti Peralatan',
    description: 'Inventaris peralatan milik sendiri maupun kontrak sewa aktif.',
  },
  {
    type: 'DAFTAR_TENAGA_AHLI',
    label: 'Daftar Tenaga Ahli & CV',
    description: 'Ringkasan personel inti beserta struktur organisasi proyek.',
  },
  {
    type: 'REFERENSI_BANK',
    label: 'Surat Referensi Bank',
    description: 'Surat dukungan atau referensi bank resmi (rahasia — hanya Keuangan/Penyetuju).',
    financialRestricted: true,
  },
  {
    type: 'DOKUMEN_PENDUKUNG',
    label: 'Dokumen Pendukung Lainnya',
    description: 'ISO, SMK3, penghargaan keselamatan kerja, atau dokumen relevan lainnya.',
  },
];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = Object.fromEntries(
  DOCUMENT_TYPE_CATALOG.map((item) => [item.type, item.label])
) as Record<DocumentType, string>;

export const PROGRESS_STEPS = [
  { step: 1, label: 'Akun Dibuat', description: 'Akun kontraktor aktif dan email terverifikasi' },
  { step: 2, label: 'Profil Perusahaan Lengkap', description: 'Identitas legalitas & klasifikasi lengkap' },
  { step: 3, label: 'Dokumen Diunggah', description: 'Dokumen persyaratan diunggah ke penyimpanan privat' },
  { step: 4, label: 'Pendaftaran Diajukan', description: 'Pengajuan resmi dengan nomor aplikasi' },
  { step: 5, label: 'Pemeriksaan Administrasi', description: 'Verifikasi legalitas oleh tim Pengadaan' },
  { step: 6, label: 'Evaluasi Teknis', description: 'Penilaian pengalaman, personel, dan peralatan' },
  { step: 7, label: 'Evaluasi Keuangan', description: 'Verifikasi kapasitas finansial oleh tim Keuangan' },
  { step: 8, label: 'Persetujuan Akhir', description: 'Keputusan akhir dengan pemisahan wewenang' },
  { step: 9, label: 'Kontraktor Terverifikasi', description: 'Nomor registrasi & sertifikat FGI terbit' },
];

export const STATUS_META: Record<
  ContractorStatus,
  { label: string; textClass: string; dotColor: string; description: string }
> = {
  DRAFT: {
    label: 'Draf',
    textClass: 'text-slate-600',
    dotColor: '#64748B',
    description: 'Sedang melengkapi profil dan dokumen persyaratan.',
  },
  SUBMITTED: {
    label: 'Diajukan',
    textClass: 'text-[#0B1F3A]',
    dotColor: '#1E40AF',
    description: 'Telah diajukan dan menunggu pemeriksaan administrasi.',
  },
  UNDER_REVIEW: {
    label: 'Dalam Evaluasi',
    textClass: 'text-amber-700',
    dotColor: '#B45309',
    description: 'Sedang dalam evaluasi administrasi, teknis, atau keuangan.',
  },
  REVISION_REQUIRED: {
    label: 'Perlu Revisi',
    textClass: 'text-orange-700',
    dotColor: '#C2410C',
    description: 'Memerlukan perbaikan data atau pengunggahan ulang dokumen.',
  },
  PENDING_APPROVAL: {
    label: 'Menunggu Persetujuan',
    textClass: 'text-[#936D21]',
    dotColor: '#B88A2E',
    description: 'Seluruh evaluasi selesai dan menunggu keputusan akhir Penyetuju.',
  },
  APPROVED: {
    label: 'Disetujui',
    textClass: 'text-emerald-700',
    dotColor: '#15803D',
    description: 'Terverifikasi aktif dan memenuhi syarat mengikuti tender FGI.',
  },
  REJECTED: {
    label: 'Ditolak',
    textClass: 'text-red-700',
    dotColor: '#B91C1C',
    description: 'Pengajuan ditolak dan tidak memenuhi kualifikasi.',
  },
  SUSPENDED: {
    label: 'Ditangguhkan',
    textClass: 'text-red-800',
    dotColor: '#991B1B',
    description: 'Status kontraktor ditangguhkan sementara oleh FGI.',
  },
  EXPIRED: {
    label: 'Kedaluwarsa',
    textClass: 'text-slate-600',
    dotColor: '#475569',
    description: 'Masa berlaku registrasi telah berakhir dan perlu diperpanjang.',
  },
};

export const DOC_STATUS_META: Record<
  DocumentVerificationStatus,
  { label: string; textClass: string }
> = {
  PENDING: { label: 'Menunggu Verifikasi', textClass: 'text-slate-600' },
  VERIFIED: { label: 'Terverifikasi', textClass: 'text-emerald-700' },
  REVISION_REQUIRED: { label: 'Perlu Revisi', textClass: 'text-orange-700' },
  REJECTED: { label: 'Ditolak', textClass: 'text-red-700' },
};

export const ROLE_LABELS: Record<AdminRole, string> = {
  PROCUREMENT: 'Pemeriksa Pengadaan',
  TECHNICAL_REVIEWER: 'Evaluator Teknis',
  FINANCE_REVIEWER: 'Evaluator Keuangan',
  APPROVER: 'Penyetuju Akhir',
  SUPER_ADMIN: 'Super Admin',
};

export const TENDER_TYPE_LABELS: Record<TenderType, string> = {
  PUBLIC_TENDER: 'Tender Terbuka',
  RFQ: 'Permintaan Penawaran (RFQ)',
};

export const TENDER_STATUS_LABELS: Record<TenderStatus, { label: string; textClass: string }> = {
  DRAFT: { label: 'Draf', textClass: 'text-slate-600' },
  PUBLISHED: { label: 'Dibuka', textClass: 'text-emerald-700' },
  CLOSED: { label: 'Ditutup', textClass: 'text-amber-700' },
  AWARDED: { label: 'Ditetapkan', textClass: 'text-[#0B1F3A]' },
  CANCELLED: { label: 'Dibatalkan', textClass: 'text-red-700' },
};

export const BID_STATUS_LABELS: Record<BidStatus, { label: string; textClass: string }> = {
  SUBMITTED: { label: 'Diajukan', textClass: 'text-[#0B1F3A]' },
  UNDER_EVALUATION: { label: 'Dievaluasi', textClass: 'text-amber-700' },
  AWARDED: { label: 'Pemenang', textClass: 'text-emerald-700' },
  NOT_SELECTED: { label: 'Tidak Terpilih', textClass: 'text-slate-600' },
  WITHDRAWN: { label: 'Ditarik', textClass: 'text-red-700' },
};

export const REVIEW_STAGE_LABELS: Record<string, string> = {
  ADMINISTRATIVE: 'Administrasi',
  TECHNICAL: 'Teknis',
  FINANCIAL: 'Keuangan',
  FINAL_APPROVAL: 'Persetujuan Akhir',
};

export const REVIEW_DECISION_LABELS: Record<string, string> = {
  IN_PROGRESS: 'Berjalan',
  PASSED: 'Lulus',
  REVISION_REQUIRED: 'Perlu Revisi',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  SUSPENDED: 'Ditangguhkan',
};

// Official Weighted Evaluation Rubrics (total weight = 100%)
export interface RubricCriterion {
  key: string;
  label: string;
  weightPercent: number;
  description: string;
}

export const TECHNICAL_RUBRIC: RubricCriterion[] = [
  {
    key: 'pengalaman_proyek',
    label: 'Pengalaman Proyek Relevan',
    weightPercent: 35,
    description: 'Keserupaan jenis pekerjaan, nilai kontrak, dan bukti BAST/SPK.',
  },
  {
    key: 'kompetensi_personel',
    label: 'Kompetensi Personel & SKK',
    weightPercent: 30,
    description: 'Kualifikasi tenaga ahli inti serta masa berlaku sertifikat SKK.',
  },
  {
    key: 'peralatan',
    label: 'Ketersediaan & Kapasitas Peralatan',
    weightPercent: 20,
    description: 'Kepemilikan alat atau dukungan sewa sesuai kebutuhan lapangan.',
  },
  {
    key: 'kesesuaian_klasifikasi',
    label: 'Kesesuaian Klasifikasi & SBU',
    weightPercent: 15,
    description: 'Kesesuaian SBU aktif terhadap kategori dan bidang yang dipilih.',
  },
];

export const FINANCIAL_RUBRIC: RubricCriterion[] = [
  {
    key: 'modal_ekuitas',
    label: 'Modal Disetor & Ekuitas',
    weightPercent: 25,
    description: 'Kecukupan permodalan terhadap skala paket pekerjaan.',
  },
  {
    key: 'kemampuan_keuangan',
    label: 'Kemampuan Keuangan & Pendapatan',
    weightPercent: 30,
    description: 'Stabilitas pendapatan tahunan dan likuiditas laporan keuangan.',
  },
  {
    key: 'referensi_bank',
    label: 'Surat Referensi & Dukungan Bank',
    weightPercent: 25,
    description: 'Keabsahan dan reputasi bank pemberi referensi.',
  },
  {
    key: 'rekam_jejak_kontrak',
    label: 'Rekam Jejak Nilai Kontrak',
    weightPercent: 20,
    description: 'Kapasitas penyelesaian kontrak tertinggi tanpa risiko gagal bayar.',
  },
];

export const PUBLIC_CATEGORIES = [
  {
    code: 'GENERAL',
    name: 'Kontraktor Umum (General Contractor)',
    description: 'Pembangunan gedung komersial, perkantoran, fasilitas industri, dan konstruksi terpadu.',
  },
  {
    code: 'MEP',
    name: 'Kontraktor MEP',
    description: 'Instalasi mekanikal, elektrikal, tata udara (HVAC), proteksi kebakaran, dan perpipaan.',
  },
  {
    code: 'CIVIL',
    name: 'Kontraktor Sipil',
    description: 'Struktur beton, pondasi dalam, jembatan, jalan kawasan, dan pekerjaan sipil berat.',
  },
  {
    code: 'SPECIALIST',
    name: 'Kontraktor Spesialis',
    description: 'Interior fit-out, fasad aluminium, struktur baja, waterproofing, dan lansekap.',
  },
  {
    code: 'EQUIPMENT',
    name: 'Peralatan & Jasa Konstruksi',
    description: 'Penyewaan alat berat, scaffolding, crane, serta jasa dukungan teknis konstruksi.',
  },
];

export const PUBLIC_SCOPES = [
  'Gedung',
  'Sipil',
  'Jalan dan infrastruktur',
  'Mechanical Electrical Plumbing',
  'Interior dan finishing',
  'Facade dan aluminium',
  'Landscape',
  'Waterproofing',
  'Struktur baja',
  'Penyewaan alat berat',
];

export function calculateWeightedScore(
  rubric: RubricCriterion[],
  scores: Record<string, number>
): number {
  const total = rubric.reduce((acc, item) => {
    const val = Math.min(Math.max(Number(scores[item.key] ?? 0), 0), 100);
    return acc + (val * item.weightPercent) / 100;
  }, 0);
  return Math.round(total * 100) / 100;
}

export function formatCurrencyIDR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDateID(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFilename(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

export function isExpiringWithinDays(dateStr: string | null | undefined, days = 30): boolean {
  if (!dateStr) return false;
  const target = new Date(dateStr).getTime();
  if (Number.isNaN(target)) return false;
  const now = Date.now();
  const limit = now + days * 24 * 60 * 60 * 1000;
  return target >= now && target <= limit;
}

export function isExpiredDate(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  const target = new Date(dateStr).getTime();
  if (Number.isNaN(target)) return false;
  return target < Date.now();
}
