import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ProcurementTender } from '../types/contractor';
import {
  BID_STATUS_LABELS,
  FGI_ASSETS,
  formatCurrencyIDR,
  formatDateID,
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

export async function generateTenderAwardReportPDF(params: {
  tender: ProcurementTender;
  categoryName: string;
  rows: ComparedBidRow[];
  generatedByName: string;
  notes?: string;
}): Promise<void> {
  const { tender, categoryName, rows, generatedByName, notes } = params;
  const logoDataUrl = await loadImageAsDataUrl(FGI_ASSETS.logo);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: `Berita Acara Evaluasi & Penetapan Pemenang — ${tender.tender_number}`,
    subject: tender.title,
    author: 'PT Foresyndo Global Indonesia — Divisi Pengadaan Korporat',
    creator: 'FGI Construction E-Procurement System',
  });

  const w = doc.internal.pageSize.getWidth(); // 297mm
  const h = doc.internal.pageSize.getHeight(); // 210mm

  // Header band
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
  doc.text('PT FORESYNDO GLOBAL INDONESIA', logoDataUrl ? 37 : 14, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(232, 206, 136);
  doc.text('BERITA ACARA EVALUASI & PENETAPAN PEMENANG TENDER', logoDataUrl ? 37 : 14, 19.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  doc.text(tender.tender_number, w - 14, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(214, 224, 238);
  doc.text(`Status: ${TENDER_STATUS_LABELS[tender.status].label}`, w - 14, 19.5, { align: 'right' });

  // Tender Metadata summary grid
  doc.setFillColor(244, 246, 249);
  doc.setDrawColor(223, 228, 236);
  doc.roundedRect(14, 35, w - 28, 26, 1.5, 1.5, 'FD');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text('Judul Paket', 19, 42);
  doc.text('Jenis / Kategori', 19, 49);
  doc.text('Lokasi Proyek', 19, 56);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(`: ${tender.title}`, 52, 42);
  doc.text(`: ${TENDER_TYPE_LABELS[tender.tender_type]} · ${categoryName}`, 52, 49);
  doc.text(`: ${tender.location ?? '—'}`, 52, 56);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Estimasi Anggaran (HPS)', 182, 42);
  doc.text('Batas Penawaran', 182, 49);
  doc.text('Jumlah Penawar', 182, 56);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(
    `: ${tender.estimated_budget ? formatCurrencyIDR(tender.estimated_budget) : 'Tidak dicantumkan'}`,
    224,
    42
  );
  doc.text(`: ${formatDateID(tender.submission_deadline)}`, 224, 49);
  doc.text(`: ${rows.length} Perusahaan`, 224, 56);

  // Side-by-side comparison table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 31, 58);
  doc.text('Matriks Perbandingan Harga & Skor Evaluasi Antar Penawar', 14, 69);

  autoTable(doc, {
    startY: 72,
    margin: { left: 14, right: 14 },
    head: [[
      'Rank',
      'Nama Kontraktor & No. Reg',
      'Nilai Penawaran (IDR)',
      'vs HPS',
      'Skor Harga',
      'Skor Teknis',
      'Skor Keu.',
      'Skor Gab.',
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
      `${r.validity_days} hr`,
      BID_STATUS_LABELS[r.status].label,
    ]),
    styles: { fontSize: 7.8, cellPadding: 2.8, valign: 'middle' },
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [249, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 13 },
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'center' },
      9: { halign: 'center' },
    },
  });

  const afterTableY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120;

  // Winner / Recommendation Callout Box
  const winner = rows.find((r) => r.status === 'AWARDED') ?? rows[0];
  const calloutY = Math.min(afterTableY + 8, h - 54);

  if (winner) {
    doc.setFillColor(252, 249, 240);
    doc.setDrawColor(184, 138, 46);
    doc.setLineWidth(0.5);
    doc.roundedRect(14, calloutY, w - 28, 21, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(147, 109, 33);
    doc.text(
      winner.status === 'AWARDED'
        ? 'PEMENANG TENDER RESMI DITETAPKAN'
        : 'REKOMENDASI TERBAIK BERDASARKAN SKOR GABUNGAN',
      19,
      calloutY + 7
    );

    doc.setTextColor(11, 31, 58);
    doc.setFontSize(10.5);
    doc.text(
      `${winner.company_name} (${winner.registration_number ?? '—'})  —  ${formatCurrencyIDR(winner.bid_amount)}  ·  Skor Gabungan: ${winner.combined_score.toFixed(2)}`,
      19,
      calloutY + 14.5
    );
  }

  // Notes & Methodology
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Metodologi Pembobotan: Skor Gabungan dihitung proporsional dari Skor Harga (40%, harga terendah = 100), Skor Evaluasi Teknis (35%), dan Skor Evaluasi Keuangan (25%). Komponen belum tersedia dinormalisasi otomatis.',
    14,
    calloutY + 28
  );
  if (notes) {
    doc.text(`Catatan: ${notes}`, 14, calloutY + 33);
  }

  // Footer authorization line
  doc.setDrawColor(223, 228, 236);
  doc.line(14, h - 18, w - 14, h - 18);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dokumen rahasia internal PT Foresyndo Global Indonesia · Disusun oleh: ${generatedByName}`,
    14,
    h - 12
  );
  doc.text(`Dicetak pada: ${formatDateID(new Date().toISOString())}`, w - 14, h - 12, {
    align: 'right',
  });

  doc.save(`Berita_Acara_Tender_${tender.tender_number}.pdf`);
}
