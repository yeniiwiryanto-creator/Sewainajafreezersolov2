import { jsPDF } from 'jspdf';
import type {
  CompanySettings,
  Customer,
  FreezerReturn,
  Transaction,
  TransactionSignature,
  TransactionUnitItem,
} from '../types';
import { formatDateId, formatRupiah } from './format';

type Rgb = [number, number, number];
type PdfFont = 'helvetica' | 'times' | 'courier';

interface ResolvedPdfStyle {
  font: PdfFont;
  baseFont: number;
  margins: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
  textRgb: Rgb;
  mutedRgb: Rgb;
  headerBgRgb: Rgb;
  headerTextRgb: Rgb;
  accentRgb: Rgb;
  bgRgb: Rgb;
  bgFit: 'cover' | 'watermark';
  footerNote: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function tryAddImage(
  pdf: jsPDF,
  dataUrl: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  const format = dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
  try {
    pdf.addImage(dataUrl, format, x, y, w, h);
  } catch (err) {
    console.warn('Skipped invalid image in PDF:', err);
  }
}

function hexToRgb(hex?: string): Rgb | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function resolvePdfFont(font?: string): PdfFont {
  if (font === 'times' || font === 'courier' || font === 'helvetica') {
    return font;
  }
  return 'helvetica';
}

function resolvePdfStyle(settings: CompanySettings): ResolvedPdfStyle {
  const tpl = settings.pdfTemplate;
  const fallbackMargin = clamp(tpl?.marginMm ?? 14, 8, 35);

  return {
    font: resolvePdfFont(tpl?.fontFamily),
    baseFont: clamp(tpl?.fontSizePt ?? 10, 8, 13),
    margins: {
      top: clamp(tpl?.marginTopMm ?? fallbackMargin, 8, 35),
      bottom: clamp(tpl?.marginBottomMm ?? fallbackMargin, 8, 35),
      left: clamp(tpl?.marginLeftMm ?? fallbackMargin, 8, 35),
      right: clamp(tpl?.marginRightMm ?? fallbackMargin, 8, 35),
    },
    textRgb: hexToRgb(tpl?.textColor) || [23, 43, 77],
    mutedRgb: hexToRgb(tpl?.mutedTextColor) || [100, 116, 139],
    headerBgRgb: hexToRgb(tpl?.headerBgColor) || [10, 37, 64],
    headerTextRgb: hexToRgb(tpl?.headerTextColor) || [255, 255, 255],
    accentRgb: hexToRgb(tpl?.accentColor) || [2, 132, 199],
    bgRgb: hexToRgb(tpl?.backgroundColor) || [255, 255, 255],
    bgFit: tpl?.backgroundFit === 'watermark' ? 'watermark' : 'cover',
    footerNote: tpl?.footerNote || `${settings.companyName || 'SEWAin Aja Freezer SOC'} — Solo Raya`,
  };
}

function applyPdfPageBackground(pdf: jsPDF, settings: CompanySettings, style: ResolvedPdfStyle) {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const rgb = style.bgRgb;

  if (!(rgb[0] === 255 && rgb[1] === 255 && rgb[2] === 255)) {
    pdf.setFillColor(rgb[0], rgb[1], rgb[2]);
    pdf.rect(0, 0, pageWidth, pageHeight, 'F');
  }

  const bgImage = settings.pdfTemplate?.backgroundImage;
  if (bgImage && bgImage.startsWith('data:image/')) {
    const rawOpacity = settings.pdfTemplate?.backgroundOpacity;
    const opacity =
      typeof rawOpacity === 'number' && Number.isFinite(rawOpacity)
        ? clamp(rawOpacity, 0.05, 1)
        : 0.15;

    const drawBg = () => {
      if (style.bgFit === 'watermark') {
        const size = pageWidth * 0.56;
        const x = (pageWidth - size) / 2;
        const y = (pageHeight - size) / 2;
        tryAddImage(pdf, bgImage, x, y, size, size);
      } else {
        tryAddImage(pdf, bgImage, 0, 0, pageWidth, pageHeight);
      }
    };

    try {
      const pdfAny = pdf as unknown as {
        saveGraphicsState?: () => void;
        restoreGraphicsState?: () => void;
        setGState?: (gState: unknown) => void;
        GState?: new (opts: { opacity: number }) => unknown;
      };
      if (pdfAny.saveGraphicsState && pdfAny.setGState && pdfAny.GState && pdfAny.restoreGraphicsState) {
        pdfAny.saveGraphicsState();
        pdfAny.setGState(new pdfAny.GState({ opacity }));
        drawBg();
        pdfAny.restoreGraphicsState();
      } else {
        drawBg();
      }
    } catch (err) {
      console.warn('Skipped PDF background image:', err);
    }
  }
}

function drawFooter(pdf: jsPDF, style: ResolvedPdfStyle) {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const footerY = pageHeight - Math.max(7, style.margins.bottom * 0.5);
  const contentWidth = pageWidth - style.margins.left - style.margins.right;

  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.25);
  pdf.line(style.margins.left, footerY - 4, pageWidth - style.margins.right, footerY - 4);

  pdf.setFont(style.font, 'normal');
  pdf.setFontSize(Math.max(7.5, style.baseFont - 2));
  pdf.setTextColor(...style.mutedRgb);
  const footerLines = pdf.splitTextToSize(style.footerNote, contentWidth);
  pdf.text(footerLines[0] || style.footerNote, pageWidth / 2, footerY, { align: 'center' });
}

function addStyledPage(pdf: jsPDF, settings: CompanySettings, style: ResolvedPdfStyle) {
  pdf.addPage();
  applyPdfPageBackground(pdf, settings, style);
}

function appendDocumentationPhotosPage(params: {
  pdf: jsPDF;
  transaction: Transaction;
  customer?: Customer;
  settings: CompanySettings;
  style: ResolvedPdfStyle;
  docTitle: string;
}) {
  const { pdf, transaction, customer, settings, style, docTitle } = params;
  const photos: Array<{ label: string; src: string }> = [];

  if (customer?.fotoKtpDepan && customer.fotoKtpDepan.startsWith('data:image/')) {
    photos.push({ label: 'Foto KTP Pelanggan', src: customer.fotoKtpDepan });
  }
  if (transaction.fotoUnitFreezer && transaction.fotoUnitFreezer.startsWith('data:image/')) {
    photos.push({ label: 'Foto Unit Freezer', src: transaction.fotoUnitFreezer });
  }
  const frontLocation = transaction.fotoDepanLokasi || customer?.fotoLokasiDepan;
  if (frontLocation && frontLocation.startsWith('data:image/')) {
    photos.push({ label: 'Foto Depan Lokasi', src: frontLocation });
  }
  if (transaction.fotoSerahTerima && transaction.fotoSerahTerima.startsWith('data:image/')) {
    photos.push({ label: 'Foto Serah Terima Unit', src: transaction.fotoSerahTerima });
  }

  if (photos.length === 0) return;

  addStyledPage(pdf, settings, style);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const { left, right, top } = style.margins;
  const contentWidth = pageWidth - left - right;
  let y = top;

  pdf.setFillColor(...style.headerBgRgb);
  pdf.rect(left, y, contentWidth, 16, 'F');
  pdf.setFillColor(...style.accentRgb);
  pdf.rect(left, y + 16, contentWidth, 1.2, 'F');

  pdf.setTextColor(...style.headerTextRgb);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(style.baseFont + 1.5);
  pdf.text('LAMPIRAN DOKUMENTASI FOTO', left + 5, y + 7);
  pdf.setFont(style.font, 'normal');
  pdf.setFontSize(Math.max(7.5, style.baseFont - 2));
  pdf.text(
    `${docTitle} · ${transaction.nomorInvoice} · ${transaction.customerNama || customer?.nama || '-'}`,
    left + 5,
    y + 12.5
  );

  y += 23;
  pdf.setTextColor(...style.textRgb);

  const gap = 8;
  const colW = (contentWidth - gap) / 2;
  const imgH = 66;
  const cardH = imgH + 12;

  photos.forEach((photo, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = left + col * (colW + gap);
    const cardY = y + row * (cardH + 8);

    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(x, cardY, colW, cardH, 2, 2, 'FD');

    pdf.setFont(style.font, 'bold');
    pdf.setFontSize(Math.max(8, style.baseFont - 1));
    pdf.setTextColor(...style.headerBgRgb);
    pdf.text(`${idx + 1}. ${photo.label}`, x + 3, cardY + 6.5);

    tryAddImage(pdf, photo.src, x + 3, cardY + 9, colW - 6, imgH);
  });

  drawFooter(pdf, style);
}

export interface PdfPreviewResult {
  title: string;
  fileName: string;
  data: Uint8Array;
}

function buildInvoicePdfDoc(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
}): { pdf: jsPDF; fileName: string; title: string } {
  const { transaction, items, customer, signature, settings } = params;
  const style = resolvePdfStyle(settings);
  const { left, right, top, bottom } = style.margins;
  const baseFont = style.baseFont;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  applyPdfPageBackground(pdf, settings, style);

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - left - right;
  const rightEdge = pageWidth - right;
  const safeBottomLimit = pageHeight - bottom - 42;
  let y = top;

  // Header Banner
  pdf.setFillColor(...style.headerBgRgb);
  pdf.rect(left, y, contentWidth, 24, 'F');
  pdf.setFillColor(...style.accentRgb);
  pdf.rect(left, y + 24, contentWidth, 1.5, 'F');

  if (settings.pdfTemplate?.showLogo && settings.companyLogo) {
    tryAddImage(pdf, settings.companyLogo, left + 4, y + 3, 18, 18);
  }

  const textStartX = settings.pdfTemplate?.showLogo && settings.companyLogo ? left + 26 : left + 6;
  pdf.setTextColor(...style.headerTextRgb);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 4);
  pdf.text(settings.pdfTemplate?.headerTitle || settings.companyName, textStartX, y + 9);

  pdf.setFont(style.font, 'normal');
  pdf.setFontSize(Math.max(7.5, baseFont - 2));
  pdf.text(settings.companyTagline || 'Freezer Rental Management — Solo Raya', textStartX, y + 14.5);
  pdf.text(`${settings.companyAddress || ''} | Telp/WA: ${settings.companyPhone || '-'}`, textStartX, y + 19.5);

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.text('INVOICE SEWA', rightEdge - 5, y + 10, { align: 'right' });
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.text(transaction.nomorInvoice, rightEdge - 5, y + 16.5, { align: 'right' });

  y += 31;
  pdf.setTextColor(...style.textRgb);

  // Customer & Invoice Info 2-column
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont);
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('Kepada Yth:', left, y);
  pdf.text('Detail Transaksi:', left + contentWidth * 0.54, y);

  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.textRgb);
  pdf.text(`Nama: ${transaction.customerNama || customer?.nama || '-'}`, left, y);
  pdf.text(`Tanggal Mulai: ${formatDateId(transaction.tanggalMulai)}`, left + contentWidth * 0.54, y);

  y += 5;
  pdf.text(`NIK: ${transaction.customerNik || customer?.nik || '-'}`, left, y);
  pdf.text(`Tanggal Akhir: ${formatDateId(transaction.tanggalAkhir)}`, left + contentWidth * 0.54, y);

  y += 5;
  pdf.text(`HP/WA: ${transaction.customerWa || customer?.noWa || '-'}`, left, y);
  pdf.text(`Jatuh Tempo: ${formatDateId(transaction.tanggalJatuhTempo)}`, left + contentWidth * 0.54, y);

  y += 5;
  const locLines = pdf.splitTextToSize(`Lokasi: ${transaction.lokasiPenggunaan || '-'}`, contentWidth * 0.5);
  pdf.text(locLines, left, y);
  pdf.text(`Status Bayar: ${transaction.statusPembayaran}`, left + contentWidth * 0.54, y);
  pdf.text(`Status Sewa: ${transaction.statusPenyewaan}`, left + contentWidth * 0.54, y + 5);

  y += Math.max(locLines.length * 4.5, 11) + 4;

  // Unit Items Table Header
  pdf.setFillColor(241, 245, 249);
  pdf.rect(left, y, contentWidth, 8, 'F');
  pdf.setDrawColor(...style.accentRgb);
  pdf.setLineWidth(0.35);
  pdf.rect(left, y, contentWidth, 8);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('Kode & Unit Freezer', left + 2, y + 5.3);
  pdf.text('Program', left + contentWidth * 0.44, y + 5.3);
  pdf.text('Durasi', left + contentWidth * 0.68, y + 5.3);
  pdf.text('Harga Sewa', rightEdge - 2, y + 5.3, { align: 'right' });

  y += 8;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);

  for (const item of items) {
    if (y > pageHeight - bottom - 30) {
      drawFooter(pdf, style);
      addStyledPage(pdf, settings, style);
      y = top;
    }
    const progLabel =
      item.programSewa === 'Sewa Hak Milik'
        ? `SHM (${item.pembayaranKe || 1}/${item.periodeHakMilikBulan || 12} bln)`
        : 'Sewa Reguler';
    pdf.rect(left, y, contentWidth, 8);
    pdf.text(`${item.kodeUnit} - ${item.namaUnit}`.slice(0, 38), left + 2, y + 5.3);
    pdf.text(progLabel, left + contentWidth * 0.44, y + 5.3);
    pdf.text(`${item.durasiHari || transaction.durasiHari} hr`, left + contentWidth * 0.68, y + 5.3);
    pdf.text(formatRupiah(item.hargaSewa), rightEdge - 2, y + 5.3, { align: 'right' });
    y += 8;
  }

  y += 6;

  // Totals Summary Box (Right) + Payment Methods (Left)
  const leftStartY = y;
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('Metode Pembayaran:', left, y);
  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  for (const bank of settings.paymentMethods?.banks || []) {
    pdf.text(`${bank.bankName}: ${bank.accountNumber} a.n ${bank.accountHolder}`, left, y);
    y += 4.5;
  }
  if (settings.paymentMethods?.cashEnabled) {
    pdf.text('Tunai / Cash di lokasi / kantor', left, y);
    y += 4.5;
  }
  if (settings.pdfTemplate?.showQris && settings.paymentMethods?.qrisEnabled && settings.paymentMethods?.qrisImage) {
    tryAddImage(pdf, settings.paymentMethods.qrisImage, left, y + 1, 26, 26);
    y += 29;
  }

  let ry = leftStartY;
  const rxLabel = left + contentWidth * 0.55;
  const rxVal = rightEdge - 2;
  const summaryRows: Array<[string, string, boolean?, boolean?]> = [
    ['Subtotal Sewa', formatRupiah(transaction.subtotalSewa)],
    ['Ongkos Kirim', formatRupiah(transaction.ongkir)],
    ['Deposit / Jaminan', formatRupiah(transaction.deposit)],
    ['Diskon', `- ${formatRupiah(transaction.diskon)}`],
    ['TOTAL TAGIHAN', formatRupiah(transaction.totalTagihan), true, true],
    ['Total Dibayar', formatRupiah(transaction.totalDibayar)],
    ['Sisa Tagihan', formatRupiah(transaction.sisaTagihan), true, false],
  ];

  for (const [label, val, bold, highlight] of summaryRows) {
    if (highlight) {
      pdf.setDrawColor(...style.accentRgb);
      pdf.setLineWidth(0.35);
      pdf.line(rxLabel - 1, ry - 3.6, rightEdge, ry - 3.6);
    }
    pdf.setFont(style.font, bold ? 'bold' : 'normal');
    pdf.setFontSize(bold ? baseFont : Math.max(8, baseFont - 1));
    pdf.setTextColor(...(highlight ? style.accentRgb : bold ? style.headerBgRgb : style.textRgb));
    pdf.text(label, rxLabel, ry);
    pdf.text(val, rxVal, ry, { align: 'right' });
    ry += 5.6;
  }

  y = Math.max(y, ry) + 10;

  // Signatures section
  if (y > safeBottomLimit) {
    drawFooter(pdf, style);
    addStyledPage(pdf, settings, style);
    y = top;
  }
  const colW = contentWidth / 3;
  const sigW = Math.min(38, Math.max(24, colW - 8));
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('Penyewa', left + colW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Lapangan', left + colW * 1.5, y, { align: 'center' });
  pdf.text(settings.ownerTitle || 'Pemilik / Owner', left + colW * 2.5, y, { align: 'center' });

  const sigTop = y + 3;
  tryAddImage(pdf, signature?.customerSignature, left + (colW - sigW) / 2, sigTop, sigW, 18);
  tryAddImage(pdf, signature?.officerSignature, left + colW + (colW - sigW) / 2, sigTop, sigW, 18);

  const ownerSigImg = signature?.ownerSignatureSnapshot || settings.ownerSignature;
  const owW = Math.min(settings.ownerSigWidth || 42, colW - 4);
  const owH = settings.ownerSigHeight || 18;
  const owX = left + colW * 2 + (colW - owW) / 2 + (settings.ownerSigOffsetX || 0);
  const owY = sigTop + (settings.ownerSigOffsetY || 0);
  tryAddImage(pdf, ownerSigImg, owX, owY, owW, owH);

  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`( ${signature?.customerName || transaction.customerNama || '...................'} )`, left + colW * 0.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${signature?.officerName || transaction.namaPetugas || '...................'} )`, left + colW * 1.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, left + colW * 2.5, sigTop + 23, { align: 'center' });

  // Footer note
  drawFooter(pdf, style);

  // Attach KTP, Freezer Unit, and Front Location documentation photos
  appendDocumentationPhotosPage({
    pdf,
    transaction,
    customer,
    settings,
    style,
    docTitle: 'Invoice Sewa',
  });

  return {
    pdf,
    fileName: `Invoice_${transaction.nomorInvoice.replace(/\//g, '-')}.pdf`,
    title: `Pratinjau Invoice — ${transaction.nomorInvoice}`,
  };
}

export function generateInvoicePdf(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { pdf, fileName } = buildInvoicePdfDoc(params);
  if (params.mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(fileName);
}

export function generateInvoicePdfPreview(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
}): PdfPreviewResult {
  const { pdf, fileName, title } = buildInvoicePdfDoc(params);
  return {
    title,
    fileName,
    data: new Uint8Array(pdf.output('arraybuffer')),
  };
}

function buildContractPdfDoc(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
}): { pdf: jsPDF; fileName: string; title: string } {
  const { transaction, items, customer, signature, settings } = params;
  const style = resolvePdfStyle(settings);
  const { left, right, top, bottom } = style.margins;
  const baseFont = style.baseFont;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  applyPdfPageBackground(pdf, settings, style);

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - left - right;
  const rightEdge = pageWidth - right;
  const clauseBreakLimit = pageHeight - bottom - 18;
  const sigBreakLimit = pageHeight - bottom - 42;
  let y = top;

  // Formal Letterhead / Contract Header
  const hasLogo = Boolean(settings.pdfTemplate?.showLogo && settings.companyLogo);
  if (hasLogo) {
    tryAddImage(pdf, settings.companyLogo, left, y, 16, 16);
  }

  const contractHeading = settings.pdfTemplate?.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER';
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text(contractHeading, pageWidth / 2, y + 5, { align: 'center' });

  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.mutedRgb);
  pdf.text(
    `${settings.pdfTemplate?.headerTitle || settings.companyName} — Nomor Ref: ${transaction.nomorInvoice}`,
    pageWidth / 2,
    y + 10.5,
    { align: 'center' }
  );
  pdf.setFontSize(Math.max(7.5, baseFont - 2));
  pdf.text(
    `${settings.companyAddress || ''} | Telp/WA: ${settings.companyPhone || '-'}`,
    pageWidth / 2,
    y + 14.8,
    { align: 'center' }
  );

  pdf.setDrawColor(...style.accentRgb);
  pdf.setLineWidth(0.8);
  pdf.line(left, y + 18, rightEdge, y + 18);
  pdf.setDrawColor(...style.headerBgRgb);
  pdf.setLineWidth(0.25);
  pdf.line(left, y + 19.3, rightEdge, y + 19.3);

  y += 26;
  pdf.setTextColor(...style.textRgb);
  pdf.setFontSize(Math.max(8, baseFont - 0.5));

  const intro = `Pada hari ini, tanggal ${formatDateId(transaction.tanggalMulai)}, yang bertanda tangan di bawah ini:`;
  pdf.text(intro, left, y);
  y += 6.5;

  pdf.setFont(style.font, 'bold');
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('PIHAK PERTAMA (Pemilik / Pengelola):', left, y);
  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`Perusahaan / Nama: ${settings.companyName} (${settings.ownerName})`, left + 4, y);
  y += 4.5;
  pdf.text(`Alamat / Telp: ${settings.companyAddress} | ${settings.companyPhone}`, left + 4, y);
  y += 7;

  pdf.setFont(style.font, 'bold');
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('PIHAK KEDUA (Penyewa):', left, y);
  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`Nama Lengkap: ${customer?.nama || transaction.customerNama || '-'}`, left + 4, y);
  y += 4.5;
  pdf.text(`NIK: ${customer?.nik || transaction.customerNik || '-'}  |  HP/WA: ${customer?.noWa || transaction.customerWa || '-'}`, left + 4, y);
  y += 4.5;
  const ktpAddr = pdf.splitTextToSize(
    `Alamat KTP: ${customer?.alamatKtp || '-'} RT/RW ${customer?.rtRw || '-'}, ${customer?.kelurahanDesa || ''}, ${customer?.kecamatan || ''}, ${customer?.kabupatenKota || ''}`,
    contentWidth - 4
  );
  pdf.text(ktpAddr, left + 4, y);
  y += ktpAddr.length * 4.5 + 1;
  const locAddr = pdf.splitTextToSize(`Lokasi Penggunaan Freezer: ${transaction.lokasiPenggunaan || '-'}`, contentWidth - 4);
  pdf.text(locAddr, left + 4, y);
  y += locAddr.length * 4.5 + 4;

  // Rented units
  pdf.setFont(style.font, 'bold');
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('OBJEK SEWA (UNIT FREEZER):', left, y);
  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const extra =
      it.programSewa === 'Sewa Hak Milik'
        ? ` — Program Sewa Hak Milik (${it.periodeHakMilikBulan} bulan, pembayaran ke-${it.pembayaranKe})`
        : ' — Sewa Reguler';
    const line = `${i + 1}. [${it.kodeUnit}] ${it.namaUnit}${extra} — ${formatRupiah(it.hargaSewa)} / ${it.durasiHari} hari`;
    const wrapped = pdf.splitTextToSize(line, contentWidth - 4);
    if (y + wrapped.length * 4.5 > clauseBreakLimit) {
      drawFooter(pdf, style);
      addStyledPage(pdf, settings, style);
      y = top;
    }
    pdf.text(wrapped, left + 4, y);
    y += wrapped.length * 4.5;
  }

  y += 3;
  const periodLines = pdf.splitTextToSize(
    `Periode Sewa: ${formatDateId(transaction.tanggalMulai)} s.d. ${formatDateId(transaction.tanggalAkhir)} (Jatuh Tempo: ${formatDateId(transaction.tanggalJatuhTempo)}) | Total Tagihan: ${formatRupiah(transaction.totalTagihan)}`,
    contentWidth
  );
  pdf.text(periodLines, left, y);
  y += periodLines.length * 4.5 + 4;

  // Contract Clauses
  pdf.setFont(style.font, 'bold');
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('PASAL & KETENTUAN PERJANJIAN:', left, y);
  y += 5;
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);

  const clauses = settings.contractClauses?.length ? settings.contractClauses : [];
  for (let i = 0; i < clauses.length; i += 1) {
    const wrapped = pdf.splitTextToSize(`${i + 1}. ${clauses[i]}`, contentWidth - 2);
    if (y + wrapped.length * 4.5 > clauseBreakLimit) {
      drawFooter(pdf, style);
      addStyledPage(pdf, settings, style);
      y = top;
      pdf.setFont(style.font, 'normal');
      pdf.setFontSize(Math.max(8, baseFont - 0.5));
      pdf.setTextColor(...style.textRgb);
    }
    pdf.text(wrapped, left + 2, y);
    y += wrapped.length * 4.5 + 1.5;
  }

  y += 8;
  if (y > sigBreakLimit) {
    drawFooter(pdf, style);
    addStyledPage(pdf, settings, style);
    y = top;
  }

  const colW = contentWidth / 3;
  const sigW = Math.min(38, Math.max(24, colW - 8));
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('PIHAK KEDUA (Penyewa)', left + colW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Pengirim', left + colW * 1.5, y, { align: 'center' });
  pdf.text('PIHAK PERTAMA (Owner)', left + colW * 2.5, y, { align: 'center' });

  const sigY = y + 3;
  tryAddImage(pdf, signature?.customerSignature, left + (colW - sigW) / 2, sigY, sigW, 18);
  tryAddImage(pdf, signature?.officerSignature, left + colW + (colW - sigW) / 2, sigY, sigW, 18);
  const ownerSigImg = signature?.ownerSignatureSnapshot || settings.ownerSignature;
  const owW = Math.min(settings.ownerSigWidth || 42, colW - 4);
  const owH = settings.ownerSigHeight || 18;
  tryAddImage(
    pdf,
    ownerSigImg,
    left + colW * 2 + (colW - owW) / 2 + (settings.ownerSigOffsetX || 0),
    sigY + (settings.ownerSigOffsetY || 0),
    owW,
    owH
  );

  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`( ${signature?.customerName || transaction.customerNama || '...................'} )`, left + colW * 0.5, sigY + 23, { align: 'center' });
  pdf.text(`( ${signature?.officerName || transaction.namaPetugas || '...................'} )`, left + colW * 1.5, sigY + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, left + colW * 2.5, sigY + 23, { align: 'center' });

  drawFooter(pdf, style);

  // Attach KTP, Freezer Unit, and Front Location documentation photos
  appendDocumentationPhotosPage({
    pdf,
    transaction,
    customer,
    settings,
    style,
    docTitle: contractHeading,
  });

  return {
    pdf,
    fileName: `Perjanjian_Sewa_${transaction.nomorInvoice.replace(/\//g, '-')}.pdf`,
    title: `Pratinjau Surat Perjanjian — ${transaction.nomorInvoice}`,
  };
}

export function generateContractPdf(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { pdf, fileName } = buildContractPdfDoc(params);
  if (params.mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(fileName);
}

export function generateContractPdfPreview(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
}): PdfPreviewResult {
  const { pdf, fileName, title } = buildContractPdfDoc(params);
  return {
    title,
    fileName,
    data: new Uint8Array(pdf.output('arraybuffer')),
  };
}

function buildReturnPdfDoc(params: {
  ret: FreezerReturn;
  settings: CompanySettings;
}): { pdf: jsPDF; fileName: string; title: string } {
  const { ret, settings } = params;
  const style = resolvePdfStyle(settings);
  const { left, right, top, bottom } = style.margins;
  const baseFont = style.baseFont;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  applyPdfPageBackground(pdf, settings, style);

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - left - right;
  const sigBreakLimit = pageHeight - bottom - 42;
  let y = top;

  pdf.setFillColor(...style.headerBgRgb);
  pdf.rect(left, y, contentWidth, 22, 'F');
  pdf.setFillColor(...style.accentRgb);
  pdf.rect(left, y + 22, contentWidth, 1.5, 'F');

  pdf.setTextColor(...style.headerTextRgb);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.text('BUKTI SERAH TERIMA PENGEMBALIAN FREEZER', left + 6, y + 9);
  pdf.setFontSize(Math.max(8, baseFont - 0.5));
  pdf.setFont(style.font, 'normal');
  pdf.text(`${settings.pdfTemplate?.headerTitle || settings.companyName} | No. Dokumen: ${ret.nomorDokumen}`, left + 6, y + 16);

  y += 31;
  pdf.setTextColor(...style.textRgb);
  pdf.setFontSize(baseFont);

  const rows: Array<[string, string]> = [
    ['Nomor Dokumen', ret.nomorDokumen],
    ['Tanggal Pengembalian', formatDateId(ret.tanggalPengembalian)],
    ['Nomor Invoice Transaksi', ret.nomorInvoice || '-'],
    ['Nama Pelanggan', ret.customerNama || '-'],
    ['Kode & Nama Unit', `${ret.kodeUnit} — ${ret.namaUnit}`],
    ['Hasil Checklist Kondisi', ret.kondisiKembali],
    ['Status Unit Setelah Kembali', ret.statusUnitBaru],
    ['Petugas Penerima', ret.namaPetugas || '-'],
    ['Catatan Kondisi', ret.catatanKondisi || '-'],
  ];

  for (const [k, v] of rows) {
    pdf.setFont(style.font, 'bold');
    pdf.setTextColor(...style.headerBgRgb);
    pdf.text(`${k}:`, left, y);
    pdf.setFont(style.font, 'normal');
    pdf.setTextColor(...style.textRgb);
    const lines = pdf.splitTextToSize(v, Math.max(40, contentWidth - 56));
    pdf.text(lines, left + 56, y);
    y += Math.max(lines.length * 5, 6.5);
  }

  // Photos grid (up to 4)
  const validPhotos = (ret.fotoSlots || []).filter((p) => p && p.startsWith('data:image/'));
  if (validPhotos.length > 0) {
    y += 5;
    pdf.setFont(style.font, 'bold');
    pdf.setTextColor(...style.headerBgRgb);
    pdf.text('Dokumentasi Foto Pengembalian:', left, y);
    y += 4;
    const thumbW = (contentWidth - 6) / 2;
    const thumbH = 38;
    validPhotos.slice(0, 4).forEach((photo, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      tryAddImage(pdf, photo, left + col * (thumbW + 6), y + row * (thumbH + 4), thumbW, thumbH);
    });
    y += Math.ceil(validPhotos.length / 2) * (thumbH + 4) + 4;
  }

  if (y > sigBreakLimit) {
    drawFooter(pdf, style);
    addStyledPage(pdf, settings, style);
    y = top;
  }

  const halfW = contentWidth / 2;
  pdf.setFont(style.font, 'bold');
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text('Pelanggan / Penyerah', left + halfW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Penerima', left + halfW * 1.5, y, { align: 'center' });
  tryAddImage(pdf, ret.customerSignature, left + halfW * 0.5 - 20, y + 3, 40, 18);
  tryAddImage(pdf, ret.officerSignature, left + halfW * 1.5 - 20, y + 3, 40, 18);
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`( ${ret.customerNama || '...................'} )`, left + halfW * 0.5, y + 25, { align: 'center' });
  pdf.text(`( ${ret.namaPetugas || '...................'} )`, left + halfW * 1.5, y + 25, { align: 'center' });

  drawFooter(pdf, style);

  return {
    pdf,
    fileName: `Bukti_Pengembalian_${ret.nomorDokumen.replace(/\//g, '-')}.pdf`,
    title: `Pratinjau Bukti Pengembalian — ${ret.nomorDokumen}`,
  };
}

export function generateReturnPdf(params: {
  ret: FreezerReturn;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { pdf, fileName } = buildReturnPdfDoc(params);
  if (params.mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(fileName);
}

export function generateReturnPdfPreview(params: {
  ret: FreezerReturn;
  settings: CompanySettings;
}): PdfPreviewResult {
  const { pdf, fileName, title } = buildReturnPdfDoc(params);
  return {
    title,
    fileName,
    data: new Uint8Array(pdf.output('arraybuffer')),
  };
}

function getSamplePdfParams(settings: CompanySettings) {
  const today = new Date().toISOString().slice(0, 10);
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const sampleCustomer: Customer = {
    id: 'sample-cust',
    userId: settings.userId || 'sample',
    kodePelanggan: 'CUST/SAF/0001',
    nik: '3372011205880001',
    nama: 'Budi Santoso',
    noHp: '081234567890',
    noWa: '081234567890',
    tempatLahir: 'Surakarta',
    tanggalLahir: '12-05-1988',
    jenisKelamin: 'Laki-laki',
    alamatKtp: 'Jl. Slamet Riyadi No. 128',
    rtRw: '002/005',
    kelurahanDesa: 'Laweyan',
    kecamatan: 'Laweyan',
    kabupatenKota: 'Kota Surakarta',
    provinsi: 'Jawa Tengah',
    agama: 'Islam',
    statusPerkawinan: 'Kawin',
    pekerjaan: 'Wiraswasta',
    kewarganegaraan: 'WNI',
    berlakuHingga: 'SEUMUR HIDUP',
    lokasiPenggunaanDefault: 'Toko Frozen Food Berkah, Jl. Adi Sucipto No. 45, Surakarta',
    namaUsaha: 'Toko Frozen Food Berkah',
    googleMapsUrl: '',
    fotoKtpDepan: '',
    fotoKtpBelakang: '',
    fotoPelanggan: '',
    fotoLokasiFreezer: '',
    fotoLokasiDepan: '',
    catatan: '',
  };

  const sampleTx: Transaction = {
    id: 'sample-tx',
    userId: settings.userId || 'sample',
    nomorInvoice: 'INV/SAF/CONTOH/0001',
    customerId: sampleCustomer.id,
    customerNama: sampleCustomer.nama,
    customerNik: sampleCustomer.nik,
    customerWa: sampleCustomer.noWa,
    lokasiPenggunaan: sampleCustomer.lokasiPenggunaanDefault,
    tanggalMulai: today,
    tanggalAkhir: nextMonth,
    tanggalJatuhTempo: nextMonth,
    durasiHari: 30,
    subtotalSewa: 350000,
    ongkir: 25000,
    deposit: 100000,
    diskon: 0,
    totalTagihan: 475000,
    totalDibayar: 475000,
    sisaTagihan: 0,
    statusPembayaran: 'Lunas',
    statusPenyewaan: 'Dalam Penyewaan',
    namaPetugas: 'Andi Pratama',
    metodePembayaran: 'Transfer Bank',
    parentTransactionId: '',
    isExtension: false,
    extensionHistory: [],
    officerAuditLogs: [],
    catatan: 'Dokumen contoh hasil kustomisasi template PDF.',
  };

  const sampleItems: TransactionUnitItem[] = [
    {
      id: 'sample-item-1',
      userId: settings.userId || 'sample',
      transactionId: sampleTx.id,
      unitId: 'sample-unit-1',
      kodeUnit: 'FRZ-CF-001',
      namaUnit: 'Chest Freezer Gea AB-318-R (300L)',
      programSewa: 'Sewa Reguler',
      periodeHakMilikBulan: 0,
      pembayaranKe: 1,
      statusHakMilik: '',
      durasiHari: 30,
      hargaSewa: 350000,
      dibayarAlokasi: 350000,
      catatan: '',
    },
  ];

  return {
    transaction: sampleTx,
    items: sampleItems,
    customer: sampleCustomer,
    settings,
  };
}

export function generateSamplePdf(
  docType: 'invoice' | 'contract',
  settings: CompanySettings,
  mode: 'download' | 'bloburl' = 'download'
): string | void {
  const sample = getSamplePdfParams(settings);
  if (docType === 'contract') {
    return generateContractPdf({
      ...sample,
      mode,
    });
  }

  return generateInvoicePdf({
    ...sample,
    mode,
  });
}

export function generateSamplePdfPreview(
  docType: 'invoice' | 'contract',
  settings: CompanySettings
): PdfPreviewResult {
  const sample = getSamplePdfParams(settings);
  if (docType === 'contract') {
    return generateContractPdfPreview(sample);
  }
  return generateInvoicePdfPreview(sample);
}
