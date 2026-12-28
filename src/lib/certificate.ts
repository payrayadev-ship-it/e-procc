import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import { ContractorCertificate } from '../types/contractor';
import { FGI_ASSETS, formatDateID, isExpiredDate } from './constants';
import { requireSupabase } from './supabase';

export function buildCertificateVerifyUrl(verificationToken: string): string {
  return `${window.location.origin}/verifikasi?token=${encodeURIComponent(verificationToken)}`;
}

export async function generateCertificateQrDataUrl(
  verificationToken: string,
  width = 360
): Promise<string> {
  const verifyUrl = buildCertificateVerifyUrl(verificationToken);
  return QRCode.toDataURL(verifyUrl, {
    width,
    margin: 1,
    errorCorrectionLevel: 'H',
    color: { dark: '#0B1F3A', light: '#FFFFFF' },
  });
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

function drawGoldCornerBracket(
  doc: jsPDF,
  x: number,
  y: number,
  dx: number,
  dy: number,
  len = 7
): void {
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(1.0);
  doc.line(x, y, x + dx * len, y);
  doc.line(x, y, x, y + dy * len);
  doc.setFillColor(184, 138, 46);
  doc.circle(x + dx * 1.2, y + dy * 1.2, 0.55, 'F');
}

function drawOfficialSeal(doc: jsPDF, cx: number, cy: number): void {
  // Outer navy ring
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.75);
  doc.circle(cx, cy, 13.5, 'S');

  // Gold dotted-feel inner ring
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, 11.2, 'S');

  // Subtle soft fill center
  doc.setFillColor(247, 241, 227);
  doc.circle(cx, cy, 9.6, 'F');

  // Center text
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.4);
  doc.text('TERVERIFIKASI', cx, cy - 3.0, { align: 'center' });

  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.35);
  doc.line(cx - 6.8, cy - 1.4, cx + 6.8, cy - 1.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(147, 109, 33);
  doc.text('FGI', cx, cy + 2.3, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(4.4);
  doc.setTextColor(11, 31, 58);
  doc.text('E-PROCUREMENT', cx, cy + 5.2, { align: 'center' });
}

export async function generateContractorCertificatePDF(
  certificate: ContractorCertificate
): Promise<void> {
  if (!certificate.is_active || certificate.revoked_at) {
    throw new Error('Sertifikat ini tidak lagi aktif atau telah dicabut.');
  }
  if (isExpiredDate(certificate.valid_until_snapshot)) {
    throw new Error('Masa berlaku sertifikat telah berakhir. Ajukan perpanjangan terlebih dahulu.');
  }

  const [logoDataUrl, qrDataUrl] = await Promise.all([
    loadImageAsDataUrl(FGI_ASSETS.logo),
    generateCertificateQrDataUrl(certificate.verification_token, 400),
  ]);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // Enterprise PDF document metadata
  doc.setProperties({
    title: `Sertifikat Registrasi Kontraktor FGI - ${certificate.registration_number}`,
    subject: `Sertifikat resmi rekanan konstruksi PT Foresyndo Global Indonesia (${certificate.company_name_snapshot})`,
    author: 'PT Foresyndo Global Indonesia — E-Procurement System',
    keywords: `FGI, Kontraktor, E-Procurement, ${certificate.registration_number}, ${certificate.certificate_number}`,
    creator: 'FGI Contractor Registration & Verification System',
  });

  const w = doc.internal.pageSize.getWidth(); // 297mm
  const h = doc.internal.pageSize.getHeight(); // 210mm

  // Pure white A4 landscape canvas
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, w, h, 'F');

  // Subtle architectural grid watermark in body area
  doc.setDrawColor(238, 241, 246);
  doc.setLineWidth(0.2);
  for (let gx = 18; gx < w - 16; gx += 16) {
    doc.line(gx, 46, gx, h - 28);
  }
  for (let gy = 52; gy < h - 28; gy += 16) {
    doc.line(16, gy, w - 16, gy);
  }

  // Soft diagonal authenticity watermark
  doc.setTextColor(235, 239, 246);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(34);
  doc.text('FORESYNDO GLOBAL INDONESIA', w / 2, h / 2 + 12, {
    align: 'center',
    angle: 18,
  });

  // Outer deep navy enterprise frame
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(2.6);
  doc.rect(8.5, 8.5, w - 17, h - 17);

  // Inner corporate gold hairline border
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.75);
  doc.rect(12, 12, w - 24, h - 24);

  // Decorative gold corner brackets inside body
  drawGoldCornerBracket(doc, 15.5, 48.5, 1, 1, 6.5);
  drawGoldCornerBracket(doc, w - 15.5, 48.5, -1, 1, 6.5);
  drawGoldCornerBracket(doc, 15.5, h - 15.5, 1, -1, 6.5);
  drawGoldCornerBracket(doc, w - 15.5, h - 15.5, -1, -1, 6.5);

  // Corporate Navy header band
  doc.setFillColor(11, 31, 58);
  doc.rect(12.4, 12.4, w - 24.8, 31, 'F');

  // Solid gold bar under header
  doc.setFillColor(184, 138, 46);
  doc.rect(12.4, 43.4, w - 24.8, 2, 'F');

  // Official FGI logo inside crisp white rounded badge
  if (logoDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(20, 16.5, 23, 23, 2, 2, 'F');
    doc.addImage(logoDataUrl, 'PNG', 21.5, 18, 20, 20);
  }

  // Header company wordmark
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('PT FORESYNDO GLOBAL INDONESIA', logoDataUrl ? 48.5 : 22, 25.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(232, 206, 136);
  doc.text(
    'SISTEM E-PROCUREMENT KONSTRUKSI  ·  DIVISI PENGADAAN KORPORAT',
    logoDataUrl ? 48.5 : 22,
    32
  );
  doc.setFontSize(7.6);
  doc.setTextColor(203, 213, 225);
  doc.text(
    'Dokumen Resmi Registrasi & Kualifikasi Rekanan Konstruksi',
    logoDataUrl ? 48.5 : 22,
    37.2
  );

  // Header right registration identifier block
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.35);
  doc.line(w - 92, 17, w - 92, 39);

  doc.setTextColor(214, 224, 238);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text('NOMOR REGISTRASI KONTRAKTOR', w - 21, 22.5, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12.5);
  doc.text(certificate.registration_number, w - 21, 29.8, { align: 'right' });

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(232, 206, 136);
  doc.text(`No. Sertifikat: ${certificate.certificate_number}`, w - 21, 36.2, { align: 'right' });

  // Certificate title block
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('SERTIFIKAT REGISTRASI KONTRAKTOR', w / 2, 59.5, { align: 'center' });

  doc.setTextColor(147, 109, 33);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.8);
  doc.text(
    'Bukti Resmi Kelulusan Verifikasi Administrasi, Evaluasi Teknis, dan Evaluasi Keuangan',
    w / 2,
    66,
    { align: 'center' }
  );

  // Gold center accent rule with diamond node
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.55);
  doc.line(w / 2 - 52, 70.5, w / 2 - 3, 70.5);
  doc.line(w / 2 + 3, 70.5, w / 2 + 52, 70.5);
  doc.setFillColor(184, 138, 46);
  doc.circle(w / 2, 70.5, 1.0, 'F');

  // Award statement & company name
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text(
    'Dengan ini PT Foresyndo Global Indonesia menyatakan bahwa badan usaha berikut telah terdaftar dan terverifikasi aktif:',
    w / 2,
    79,
    { align: 'center' }
  );

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19.5);
  const nameLines = doc.splitTextToSize(certificate.company_name_snapshot.toUpperCase(), 218);
  doc.text(nameLines, w / 2, 89.5, { align: 'center' });

  const nameBottomY = 89.5 + (nameLines.length - 1) * 7.2 + 3.5;
  doc.setDrawColor(184, 138, 46);
  doc.setLineWidth(0.45);
  doc.line(w / 2 - 74, nameBottomY, w / 2 + 74, nameBottomY);

  // Structured details column (strictly NO NPWP, NIB, address, PIC email/phone, or financials)
  const leftX = 26;
  const valX = 76;
  const contentTopY = Math.max(nameBottomY + 10, 104);
  let y = contentTopY;

  const scopesText =
    certificate.scope_names_snapshot && certificate.scope_names_snapshot.length > 0
      ? certificate.scope_names_snapshot.join(', ')
      : '—';

  const details: [string, string][] = [
    ['Bentuk Badan Usaha', certificate.legal_entity_snapshot || '—'],
    ['Kategori Utama', certificate.category_name_snapshot || '—'],
    ['Bidang Pekerjaan', scopesText],
    ['Domisili Perusahaan', certificate.domicile_snapshot || '—'],
    ['Tanggal Persetujuan', formatDateID(certificate.approved_at_snapshot)],
    ['Berlaku Hingga', formatDateID(certificate.valid_until_snapshot)],
    ['Status Keanggotaan', 'AKTIF — MEMENUHI SYARAT TENDER FGI'],
  ];

  // Subtle detail backdrop card
  doc.setFillColor(250, 251, 253);
  doc.setDrawColor(223, 228, 236);
  doc.setLineWidth(0.35);
  doc.roundedRect(leftX - 4, contentTopY - 5.5, 178, 59, 1.5, 1.5, 'FD');

  details.forEach(([label, value], idx) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(label, leftX, y);
    doc.text(':', valX - 3.5, y);

    if (label === 'Status Keanggotaan') {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(21, 128, 61);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
    }

    const wrapped = doc.splitTextToSize(value, 118);
    const maxLines = idx === 2 ? 2 : 1;
    doc.text(wrapped.slice(0, maxLines), valX, y);
    y += Math.max(7.2, Math.min(wrapped.length, maxLines) * 4.4 + 2.6);
  });

  // Right QR verification box (tamper-evident server token)
  const qrBoxW = 59;
  const qrBoxH = 71;
  const qrBoxX = w - 22 - qrBoxW;
  const qrBoxY = contentTopY - 5.5;

  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.55);
  doc.setFillColor(244, 246, 249);
  doc.roundedRect(qrBoxX, qrBoxY, qrBoxW, qrBoxH, 2, 2, 'FD');

  // Gold top accent bar inside QR box
  doc.setFillColor(184, 138, 46);
  doc.rect(qrBoxX + 0.3, qrBoxY + 0.3, qrBoxW - 0.6, 1.8, 'F');

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(223, 228, 236);
  doc.setLineWidth(0.3);
  doc.roundedRect(qrBoxX + 7.5, qrBoxY + 6, 44, 44, 1.5, 1.5, 'FD');
  doc.addImage(qrDataUrl, 'PNG', qrBoxX + 9, qrBoxY + 7.5, 41, 41);

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('VERIFIKASI KEASLIAN QR', qrBoxX + qrBoxW / 2, qrBoxY + 55.2, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(147, 109, 33);
  doc.text(certificate.verification_code, qrBoxX + qrBoxW / 2, qrBoxY + 60.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(71, 85, 105);
  doc.text('Pindai QR untuk validasi real-time', qrBoxX + qrBoxW / 2, qrBoxY + 65, { align: 'center' });
  doc.text('di portal resmi PT FGI', qrBoxX + qrBoxW / 2, qrBoxY + 68.5, { align: 'center' });

  // Official authorization / electronic seal row directly below details box
  const sealRowY = Math.max(contentTopY + 60, h - 41);
  drawOfficialSeal(doc, leftX + 16, sealRowY + 4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(11, 31, 58);
  doc.text('Diterbitkan & Disetujui Secara Elektronik Oleh:', leftX + 35, sealRowY - 1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(147, 109, 33);
  doc.text('Divisi Pengadaan Korporat — PT Foresyndo Global Indonesia', leftX + 35, sealRowY + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Dokumen ini sah tanpa tanda tangan basah dan tercatat dengan tanda tangan integritas kriptografis SHA-256.',
    leftX + 35,
    sealRowY + 8.8
  );

  // Bottom legal & integrity footer strip
  doc.setDrawColor(223, 228, 236);
  doc.setLineWidth(0.4);
  doc.line(22, h - 25.5, w - 22, h - 25.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `SHA-256: ${certificate.sha256_fingerprint.slice(0, 40).toUpperCase()}...   |   KODE: ${certificate.verification_code}   |   NO: ${certificate.certificate_number}`,
    22,
    h - 19.5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Terbit: ${formatDateID(certificate.issued_at)}  ·  Cetak: ${formatDateID(new Date().toISOString())}`,
    w - 22,
    h - 19.5,
    { align: 'right' }
  );

  doc.save(`Sertifikat_FGI_${certificate.registration_number}.pdf`);
}

/**
 * Convenience helper to fetch/issue the official server-signed certificate
 * and immediately export it as an enterprise A4 landscape PDF.
 */
export async function exportContractorCertificateByCompanyId(
  companyId: string
): Promise<ContractorCertificate> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('issue_or_get_contractor_certificate', {
    p_company_id: companyId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const cert = data as ContractorCertificate;
  await generateContractorCertificatePDF(cert);
  return cert;
}
