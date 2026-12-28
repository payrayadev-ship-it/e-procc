import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ProcurementBidDocument,
  ProcurementTender,
  ProcurementTenderDocument,
} from '../types/contractor';
import {
  BID_STATUS_LABELS,
  FGI_ASSETS,
  formatCurrencyIDR,
  formatDateID,
  TENDER_PACKAGE_DOC_LABELS,
  TENDER_STATUS_LABELS,
  TENDER_TYPE_LABELS,
} from './constants';

export interface ComparedBidRow {
  id: string;
  company_id: string;
  company_name: string;
  registration_number: string | null;
  bid_amount: number;
  validity_days: number;
  technical_notes: string | null;
  status: keyof typeof BID_STATUS_LABELS;
  submitted_at: string;
  variance_percent: number | null;
  price_score: number;
  technical_score: number | null;
  financial_score: number | null;
  combined_score: number;
  rank: number;
}

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 256;
        canvas.height = img.naturalHeight || 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function summarizeBidCompliance(docs: ProcurementBidDocument[]): string {
  const present = new Set(docs.map((d) => d.doc_type));
  const codes: string[] = [];
  if (present.has('RAB')) codes.push('RAB');
  if (present.has('AHSP')) codes.push('AHSP');
  if (present.has('TIME_SCHEDULE')) codes.push('TS');
  if (present.has('METODE_KERJA')) codes.push('MK');
  const extras = docs.filter((d) => d.doc_type === 'LAINNYA').length;
  if (codes.length === 0 && extras === 0) return 'Belum ada';
  const base = `${codes.length}/4 (${codes.join(',')})`;
  return extras > 0 ? `${base} +${extras}` : base;
}

export function buildDefaultMinutesNumber(tenderNumber: string, prefix = 'BA-EVAL'): string {
  const year = new Date().getFullYear();
  const suffix = tenderNumber.replace(/^FGI-TND-\d{4}-/, '').replace(/[^A-Z0-9-]/gi, '') || '001';
  return `${prefix}/FGI/${year}/${suffix}`;
}

export async function generateTenderAwardReportPDF(params: {
  tender: ProcurementTender;
  categoryName: string;
  rows: ComparedBidRow[];
  generatedByName: string;
  minutesNumber?: string;
  notes?: string;
  packageDocs?: ProcurementTenderDocument[];
  bidDocsByCompany?: Record<string, ProcurementBidDocument[]>;
}): Promise<string> {
  const {
    tender,
    categoryName,
    rows,
    generatedByName,
    notes,
    packageDocs = [],
    bidDocsByCompany = {},
  } = params;
  const docNumber = params.minutesNumber?.trim() || buildDefaultMinutesNumber(tender.tender_number);
  const logoDataUrl = await loadImageAsDataUrl(FGI_ASSETS.logo);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: `Berita Acara Evaluasi Penawaran — ${tender.tender_number}`,
    subject: tender.title,
    author: 'PT Foresyndo Global Indonesia — Divisi Pengadaan Korporat',
    creator: 'FGI Construction E-Procurement System',
  });

  const w = doc.internal.pageSize.getWidth(); // 297mm
  const h = doc.internal.pageSize.getHeight(); // 210mm

  // Official corporate header band
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, w, 28, 'F');
  doc.setFillColor(184, 138, 46);
  doc.rect(0, 28, w, 1.5, 'F');

  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 5, 18, 18, 1.5, 1.5, 'F');
    doc.addImage(logoDataUrl, 'PNG', 15, 6, 16, 16);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('PT FORESYNDO GLOBAL INDONESIA', logoDataUrl ? 37 : 14, 12.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(232, 206, 136);
  doc.text('BERITA ACARA EVALUASI PENAWARAN & PENETAPAN PEMENANG TENDER', logoDataUrl ? 37 : 14, 18.8);
  doc.setFontSize(6.8);
  doc.setTextColor(200, 212, 228);
  doc.text('ARSIP RESMI INTERNAL · KLASIFIKASI: RAHASIA', logoDataUrl ? 37 : 14, 23.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.text(docNumber, w - 14, 12.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(214, 224, 238);
  doc.text(`Ref. Paket: ${tender.tender_number}`, w - 14, 18.3, { align: 'right' });
  doc.text(`Status: ${TENDER_STATUS_LABELS[tender.status].label}`, w - 14, 23.3, { align: 'right' });

  // Formal opening paragraph
  const printDateStr = formatDateID(new Date().toISOString());
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  const openingText = `Pada hari ini tanggal ${printDateStr}, Tim Pengadaan Korporat PT Foresyndo Global Indonesia telah melaksanakan evaluasi administrasi, kelengkapan dokumen teknis/biaya, serta perbandingan harga penawaran untuk paket pengadaan berikut:`;
  const openingLines = doc.splitTextToSize(openingText, w - 28);
  doc.text(openingLines, 14, 35.5);

  // Tender Metadata & Summary Grid
  const metaY = 44.5;
  doc.setFillColor(244, 246, 249);
  doc.setDrawColor(223, 228, 236);
  doc.roundedRect(14, metaY, w - 28, 27, 1.5, 1.5, 'FD');

  doc.setFontSize(7.6);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Judul Paket', 19, metaY + 6.5);
  doc.text('Jenis / Kategori', 19, metaY + 13);
  doc.text('Lokasi Proyek', 19, metaY + 19.5);
  doc.text('Dokumen Acuan Paket', 19, metaY + 24.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  const titleTrimmed = tender.title.length > 72 ? `${tender.title.slice(0, 69)}...` : tender.title;
  doc.text(`: ${titleTrimmed}`, 55, metaY + 6.5);
  doc.text(`: ${TENDER_TYPE_LABELS[tender.tender_type]} · ${categoryName}`, 55, metaY + 13);
  doc.text(`: ${tender.location ?? '—'}`, 55, metaY + 19.5);

  const pkgSummary =
    packageDocs.length > 0
      ? packageDocs
          .map((d) => d.doc_label || TENDER_PACKAGE_DOC_LABELS[d.doc_type].split(' (')[0])
          .slice(0, 4)
          .join(', ') + (packageDocs.length > 4 ? ` (+${packageDocs.length - 4} lain)` : '')
      : 'Tidak ada lampiran paket tambahan';
  doc.text(`: ${pkgSummary}`, 55, metaY + 24.5);

  const amounts = rows.map((r) => r.bid_amount);
  const lowestAmount = amounts.length > 0 ? Math.min(...amounts) : 0;
  const highestAmount = amounts.length > 0 ? Math.max(...amounts) : 0;
  const avgAmount = amounts.length > 0 ? amounts.reduce((a, b) => a + b, 0) / amounts.length : 0;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Estimasi Anggaran (HPS)', 186, metaY + 6.5);
  doc.text('Batas Penawaran', 186, metaY + 13);
  doc.text('Jumlah Penawar', 186, metaY + 19.5);
  doc.text('Rentang / Rata-rata', 186, metaY + 24.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(
    `: ${tender.estimated_budget ? formatCurrencyIDR(tender.estimated_budget) : 'Tidak dicantumkan'}`,
    227,
    metaY + 6.5
  );
  doc.text(`: ${formatDateID(tender.submission_deadline)}`, 227, metaY + 13);
  doc.text(`: ${rows.length} Perusahaan`, 227, metaY + 19.5);
  doc.text(
    rows.length > 0
      ? `: ${formatCurrencyIDR(lowestAmount)} – ${formatCurrencyIDR(highestAmount)} (Ø ${formatCurrencyIDR(avgAmount)})`
      : ': —',
    227,
    metaY + 24.5
  );

  // Side-by-side comparison table including mandatory bid document compliance
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(11, 31, 58);
  doc.text('I. Matriks Perbandingan Harga, Skor Evaluasi & Kelengkapan Dokumen Penawar', 14, metaY + 34.5);

  autoTable(doc, {
    startY: metaY + 37.5,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [[
      'Rank',
      'Nama Kontraktor & No. Reg',
      'Nilai Penawaran',
      'vs HPS',
      'Harga',
      'Teknis',
      'Keu.',
      'Skor Gab.',
      'Dok. Wajib',
      'Berlaku',
      'Status',
    ]],
    body: rows.map((r) => [
      `#${r.rank}`,
      `${r.company_name}\n${r.registration_number ?? '—'}`,
      formatCurrencyIDR(r.bid_amount),
      r.variance_percent === null
        ? '—'
        : `${r.variance_percent > 0 ? '+' : ''}${r.variance_percent.toFixed(1)}%`,
      r.price_score.toFixed(1),
      r.technical_score !== null ? r.technical_score.toFixed(1) : '—',
      r.financial_score !== null ? r.financial_score.toFixed(1) : '—',
      r.combined_score.toFixed(2),
      summarizeBidCompliance(bidDocsByCompany[r.company_id] ?? []),
      `${r.validity_days} hr`,
      BID_STATUS_LABELS[r.status].label,
    ]),
    styles: { fontSize: 7.3, cellPadding: 2.5, valign: 'middle' },
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 11 },
      1: { cellWidth: 58 },
      2: { halign: 'right', fontStyle: 'bold', cellWidth: 32 },
      3: { halign: 'right', cellWidth: 16 },
      4: { halign: 'right', cellWidth: 14 },
      5: { halign: 'right', cellWidth: 14 },
      6: { halign: 'right', cellWidth: 13 },
      7: { halign: 'right', fontStyle: 'bold', cellWidth: 17 },
      8: { halign: 'center', cellWidth: 32 },
      9: { halign: 'center', cellWidth: 15 },
      10: { halign: 'center', cellWidth: 23 },
    },
  });

  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120) + 7;

  // Check if we need a fresh page for Winner box + Notes + 3-column signature block
  const requiredBottomSpace = 72;
  if (cursorY + requiredBottomSpace > h - 14) {
    doc.addPage();
    cursorY = 18;
  }

  // Winner / Recommendation Callout Box
  const winner = rows.find((r) => r.status === 'AWARDED') ?? rows[0];
  if (winner) {
    doc.setFillColor(252, 249, 240);
    doc.setDrawColor(184, 138, 46);
    doc.setLineWidth(0.5);
    doc.roundedRect(14, cursorY, w - 28, 20, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(147, 109, 33);
    doc.text(
      winner.status === 'AWARDED'
        ? 'II. KEPUTUSAN PENETAPAN PEMENANG TENDER'
        : 'II. REKOMENDASI PEMENANG BERDASARKAN SKOR GABUNGAN TERTINGGI',
      19,
      cursorY + 6.5
    );

    doc.setTextColor(11, 31, 58);
    doc.setFontSize(10);
    doc.text(
      `${winner.company_name} (${winner.registration_number ?? '—'})  —  ${formatCurrencyIDR(winner.bid_amount)}  ·  Skor Gabungan: ${winner.combined_score.toFixed(2)}`,
      19,
      cursorY + 14
    );
    cursorY += 25;
  }

  // Methodology & Committee Notes
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Metodologi Pembobotan: Skor Gabungan = Harga (40%, terendah = 100) + Evaluasi Teknis (35%) + Evaluasi Keuangan (25%), dinormalisasi otomatis atas komponen tersedia. Singkatan Dok. Wajib: RAB, AHSP, TS (Time Schedule), MK (Metode Kerja).',
    14,
    cursorY
  );
  cursorY += 4.5;
  if (notes?.trim()) {
    const noteLines = doc.splitTextToSize(`Catatan Panitia: ${notes.trim()}`, w - 28);
    doc.setTextColor(30, 41, 59);
    doc.text(noteLines, 14, cursorY);
    cursorY += noteLines.length * 3.8 + 2;
  } else {
    cursorY += 3;
  }

  // 3-column formal signature block
  const sigY = Math.max(cursorY + 4, h - 47);
  const colW = (w - 28) / 3;
  const cols = [
    {
      role: 'Disusun Oleh',
      unit: 'Tim Procurement Korporat',
      name: generatedByName || '( ................................ )',
    },
    {
      role: 'Diperiksa Oleh',
      unit: 'Evaluator Teknis & Keuangan',
      name: '( ................................ )',
    },
    {
      role: 'Disetujui & Ditetapkan Oleh',
      unit: 'Approver / Manajemen FGI',
      name: '( ................................ )',
    },
  ];

  cols.forEach((col, i) => {
    const x = 14 + colW * i + colW / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(11, 31, 58);
    doc.text(col.role, x, sigY, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(col.unit, x, sigY + 4, { align: 'center' });
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(x - 32, sigY + 21, x + 32, sigY + 21);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text(col.name, x, sigY + 25.5, { align: 'center' });
  });

  // Footer pagination on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(223, 228, 236);
    doc.setLineWidth(0.3);
    doc.line(14, h - 14, w - 14, h - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Arsip Rahasia PT Foresyndo Global Indonesia · ${docNumber} · Dicetak: ${printDateStr}`,
      14,
      h - 8.5
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, w - 14, h - 8.5, { align: 'right' });
  }

  const filename = `Berita_Acara_Evaluasi_${tender.tender_number}.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Generates an official A4 Portrait Winner Announcement Letter PDF suitable
 * for external publication and vendor notification — intentionally excludes
 * competing bidders' prices, scores, and internal evaluation notes.
 */
export async function generateWinnerAnnouncementPDF(params: {
  tender: ProcurementTender;
  categoryName: string;
  winner: ComparedBidRow;
  announcementNumber?: string;
  notes?: string;
  signerName: string;
}): Promise<string> {
  const { tender, categoryName, winner, notes, signerName } = params;
  const docNumber =
    params.announcementNumber?.trim() || buildDefaultMinutesNumber(tender.tender_number, 'PENG-WIN');
  const logoDataUrl = await loadImageAsDataUrl(FGI_ASSETS.logo);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: `Pengumuman Pemenang Tender — ${tender.tender_number}`,
    subject: tender.title,
    author: 'PT Foresyndo Global Indonesia — Divisi Pengadaan Korporat',
    creator: 'FGI Construction E-Procurement System',
  });

  const w = doc.internal.pageSize.getWidth(); // 210mm
  const h = doc.internal.pageSize.getHeight(); // 297mm

  // Corporate letterhead
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, w, 32, 'F');
  doc.setFillColor(184, 138, 46);
  doc.rect(0, 32, w, 2, 'F');

  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(16, 6.5, 19, 19, 1.5, 1.5, 'F');
    doc.addImage(logoDataUrl, 'PNG', 17, 7.5, 17, 17);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('PT FORESYNDO GLOBAL INDONESIA', logoDataUrl ? 41 : 16, 15.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(232, 206, 136);
  doc.text('DIVISI PENGADAAN & E-PROCUREMENT KONSTRUKSI', logoDataUrl ? 41 : 16, 22);

  // Title block
  const printDate = formatDateID(new Date().toISOString());
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('PENGUMUMAN PEMENANG TENDER', w / 2, 50, { align: 'center' });
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.6);
  doc.line(w / 2 - 42, 53, w / 2 + 42, 53);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Nomor: ${docNumber}`, w / 2, 59.5, { align: 'center' });

  // Formal body
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.8);
  doc.setTextColor(30, 41, 59);
  const intro = `Berdasarkan hasil evaluasi administrasi, teknis, dan komersial atas penawaran yang masuk untuk paket pengadaan ${TENDER_TYPE_LABELS[tender.tender_type]} di bawah ini, Manajemen PT Foresyndo Global Indonesia dengan ini mengumumkan pemenang resmi sebagai berikut:`;
  const introLines = doc.splitTextToSize(intro, w - 36);
  doc.text(introLines, 18, 74);

  // Package summary box
  doc.setFillColor(244, 246, 249);
  doc.setDrawColor(223, 228, 236);
  doc.roundedRect(18, 92, w - 36, 40, 2, 2, 'FD');

  const metaRows: [string, string][] = [
    ['Nomor Paket', tender.tender_number],
    ['Nama Pekerjaan', tender.title],
    ['Jenis / Kategori', `${TENDER_TYPE_LABELS[tender.tender_type]} · ${categoryName}`],
    ['Lokasi Proyek', tender.location ?? '—'],
    ['Tanggal Penetapan', tender.awarded_at ? formatDateID(tender.awarded_at) : printDate],
  ];

  metaRows.forEach(([label, value], idx) => {
    const ry = 100.5 + idx * 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(label, 24, ry);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const trimmed = value.length > 62 ? `${value.slice(0, 59)}...` : value;
    doc.text(`: ${trimmed}`, 62, ry);
  });

  // Winner Highlight Box
  doc.setFillColor(252, 249, 240);
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.7);
  doc.roundedRect(18, 142, w - 36, 40, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(147, 109, 33);
  doc.text('PEMENANG TENDER RESMI', w / 2, 152, { align: 'center' });

  doc.setFontSize(15);
  doc.setTextColor(11, 31, 58);
  const nameLines = doc.splitTextToSize(winner.company_name.toUpperCase(), w - 50);
  doc.text(nameLines, w / 2, 162, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `No. Registrasi Rekanan: ${winner.registration_number ?? '—'}`,
    w / 2,
    173,
    { align: 'center' }
  );

  // Closing & next steps
  let y = 196;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const closing =
    'Pemenang yang ditunjuk akan dihubungi secara resmi oleh Divisi Pengadaan Korporat PT Foresyndo Global Indonesia untuk tahapan klarifikasi akhir, penerbitan Surat Penunjukan Penyedia Jasa (SPPJ), serta penandatanganan kontrak kerja. Kepada seluruh peserta lain yang telah berpartisipasi, kami menyampaikan terima kasih dan mengundang untuk berpartisipasi kembali pada paket pengadaan berikutnya.';
  const closingLines = doc.splitTextToSize(closing, w - 36);
  doc.text(closingLines, 18, y);
  y += closingLines.length * 5.2 + 6;

  if (notes?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(11, 31, 58);
    doc.text('Keterangan Tambahan:', 18, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const noteLines = doc.splitTextToSize(notes.trim(), w - 36);
    doc.text(noteLines, 18, y);
    y += noteLines.length * 4.8 + 8;
  }

  // Signature block
  const sigX = w - 58;
  const sigY = Math.max(y + 10, 232);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`Jakarta, ${printDate}`, sigX, sigY, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(11, 31, 58);
  doc.text('Divisi Pengadaan Korporat', sigX, sigY + 6, { align: 'center' });
  doc.setDrawColor(148, 163, 184);
  doc.line(sigX - 28, sigY + 26, sigX + 28, sigY + 26);
  doc.setFontSize(9);
  doc.text(signerName || 'Manajemen Pengadaan FGI', sigX, sigY + 31.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text('PT Foresyndo Global Indonesia', sigX, sigY + 36, { align: 'center' });

  // Bottom notice
  doc.setDrawColor(223, 228, 236);
  doc.line(18, h - 18, w - 18, h - 18);
  doc.setFontSize(7.3);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Dokumen resmi ini diterbitkan melalui FGI Construction E-Procurement System dan tidak memuat data harga atau skor peserta lain.',
    w / 2,
    h - 11.5,
    { align: 'center' }
  );

  const filename = `Pengumuman_Pemenang_${tender.tender_number}.pdf`;
  doc.save(filename);
  return filename;
}
