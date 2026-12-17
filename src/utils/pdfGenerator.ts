import { jsPDF } from 'jspdf';
import type {
  CompanySettings,
  Customer,
  FreezerReturn,
  PaymentProof,
  Transaction,
  TransactionSignature,
  TransactionUnitItem,
} from '../types';
import { formatDateId, formatRupiah } from './format';
import { getCappedPaymentHistory } from './financials';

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

function detectJsPdfImageFormat(dataUrl: string): 'PNG' | 'WEBP' | 'JPEG' {
  const head = dataUrl.slice(0, 40).toLowerCase();
  if (head.includes('image/png')) return 'PNG';
  if (head.includes('image/webp')) return 'WEBP';
  return 'JPEG';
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
  const format = detectJsPdfImageFormat(dataUrl);
  try {
    pdf.addImage(dataUrl, format, x, y, w, h);
  } catch (err) {
    console.warn('Skipped invalid image in PDF:', err);
  }
}

function tryAddContainedImage(
  pdf: jsPDF,
  dataUrl: string | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  const format = detectJsPdfImageFormat(dataUrl);
  try {
    const props = pdf.getImageProperties(dataUrl);
    if (props && props.width > 0 && props.height > 0) {
      const ratio = Math.min(boxW / props.width, boxH / props.height);
      const drawW = props.width * ratio;
      const drawH = props.height * ratio;
      const drawX = boxX + (boxW - drawW) / 2;
      const drawY = boxY + (boxH - drawH) / 2;
      pdf.addImage(dataUrl, format, drawX, drawY, drawW, drawH);
      return;
    }
  } catch {
    // Fallback to direct fit below if properties cannot be parsed
  }
  tryAddImage(pdf, dataUrl, boxX, boxY, boxW, boxH);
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

function drawHeaderBackgroundImage(
  pdf: jsPDF,
  settings: CompanySettings,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const headerBgImg = settings.pdfTemplate?.headerBackgroundImage;
  if (!headerBgImg || !headerBgImg.startsWith('data:image/')) return;
  if (w <= 0 || h <= 0) return;

  const rawOpacity = settings.pdfTemplate?.headerBackgroundOpacity;
  const opacity =
    typeof rawOpacity === 'number' && Number.isFinite(rawOpacity)
      ? clamp(rawOpacity, 0.05, 1)
      : 0.4;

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
      tryAddImage(pdf, headerBgImg, x, y, w, h);
      pdfAny.restoreGraphicsState();
    } else {
      tryAddImage(pdf, headerBgImg, x, y, w, h);
    }
  } catch (err) {
    console.warn('Skipped PDF header background image:', err);
  }
}

export type SamplePaymentStatus = 'Lunas' | 'Dibayar Sebagian' | 'Belum Bayar';

interface InvoiceWatermarkSpec {
  lines: string[];
  strokeRgba: string;
  textRgba: string;
  tintRgba: string;
  fallbackRgb: Rgb;
}

function resolveInvoiceWatermarkSpec(transaction: Transaction): InvoiceWatermarkSpec {
  const status = transaction.statusPembayaran;

  if (status === 'Lunas') {
    // Hijau = Lunas
    return {
      lines: ['LUNAS'],
      strokeRgba: 'rgba(22, 163, 74, 0.24)',
      textRgba: 'rgba(22, 163, 74, 0.22)',
      tintRgba: 'rgba(34, 197, 94, 0.05)',
      fallbackRgb: [22, 163, 74],
    };
  }

  const isPartial =
    status === 'Dibayar Sebagian' ||
    status === 'DP / Uang Muka' ||
    ((status === 'Jatuh Tempo' || status === 'Terlambat') &&
      Number(transaction.totalDibayar || 0) > 0 &&
      Number(transaction.sisaTagihan || 0) > 0);

  if (isPartial) {
    // Kuning = Dibayar Sebagian
    return {
      lines: ['DIBAYAR', 'SEBAGIAN'],
      strokeRgba: 'rgba(202, 138, 4, 0.30)',
      textRgba: 'rgba(202, 138, 4, 0.28)',
      tintRgba: 'rgba(250, 204, 21, 0.09)',
      fallbackRgb: [234, 179, 8],
    };
  }

  // Merah = Belum Bayar (termasuk Jatuh Tempo / Terlambat yang belum dibayar)
  return {
    lines: ['BELUM BAYAR'],
    strokeRgba: 'rgba(220, 38, 38, 0.24)',
    textRgba: 'rgba(220, 38, 38, 0.22)',
    tintRgba: 'rgba(239, 68, 68, 0.05)',
    fallbackRgb: [220, 38, 38],
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawInvoicePaymentStatusWatermark(pdf: jsPDF, transaction: Transaction) {
  const spec = resolveInvoiceWatermarkSpec(transaction);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  // Half-page A4 watermark dimensions (~172mm x 148.5mm, centered on 210x297mm A4)
  const wmW = pageWidth * 0.82;
  const wmH = pageHeight * 0.5;
  const wmX = (pageWidth - wmW) / 2;
  const wmY = (pageHeight - wmH) / 2;

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1040;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((-27 * Math.PI) / 180);

        const isTwoLines = spec.lines.length > 1;
        const boxW = 860;
        const boxH = isTwoLines ? 340 : 255;
        const bx = -boxW / 2;
        const by = -boxH / 2;

        // Soft tint background inside stamp
        drawRoundedRectPath(ctx, bx, by, boxW, boxH, 32);
        ctx.fillStyle = spec.tintRgba;
        ctx.fill();

        // Thick outer double border
        ctx.lineWidth = 16;
        ctx.strokeStyle = spec.strokeRgba;
        ctx.stroke();

        // Inner crisp border
        drawRoundedRectPath(ctx, bx + 20, by + 20, boxW - 40, boxH - 40, 20);
        ctx.lineWidth = 5;
        ctx.strokeStyle = spec.strokeRgba;
        ctx.stroke();

        // Main bold uppercase status label
        ctx.fillStyle = spec.textRgba;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (isTwoLines) {
          ctx.font = '900 106px "Arial Black", "Helvetica Neue", Arial, sans-serif';
          ctx.fillText(spec.lines[0], 0, -56, boxW - 96);
          ctx.fillText(spec.lines[1], 0, 56, boxW - 96);
        } else {
          const singleFontSize = spec.lines[0].length > 8 ? 104 : 148;
          ctx.font = `900 ${singleFontSize}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
          ctx.fillText(spec.lines[0], 0, 4, boxW - 96);
        }

        ctx.restore();
        const pngDataUrl = canvas.toDataURL('image/png');
        tryAddImage(pdf, pngDataUrl, wmX, wmY, wmW, wmH);
        return;
      }
    } catch (err) {
      console.warn('Canvas invoice watermark fallback triggered:', err);
    }
  }

  // Vector fallback for non-DOM environments
  try {
    const pdfAny = pdf as unknown as {
      saveGraphicsState?: () => void;
      restoreGraphicsState?: () => void;
      setGState?: (gState: unknown) => void;
      GState?: new (opts: { opacity: number }) => unknown;
    };
    if (pdfAny.saveGraphicsState && pdfAny.setGState && pdfAny.GState && pdfAny.restoreGraphicsState) {
      pdfAny.saveGraphicsState();
      pdfAny.setGState(new pdfAny.GState({ opacity: 0.2 }));
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(46);
    pdf.setTextColor(...spec.fallbackRgb);
    pdf.text(spec.lines.join(' '), pageWidth / 2, pageHeight / 2, {
      align: 'center',
      angle: 27,
    });
    if (pdfAny.restoreGraphicsState) {
      pdfAny.restoreGraphicsState();
    }
  } catch (err) {
    console.warn('Skipped vector invoice watermark:', err);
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

export interface PdfAttachmentPhoto {
  label: string;
  subtitle?: string;
  src: string;
  category: 'documentation' | 'payment';
}

export function collectTransactionAttachmentPhotos(params: {
  transaction: Transaction;
  customer?: Customer;
  paymentProofs?: PaymentProof[];
}): PdfAttachmentPhoto[] {
  const { transaction, customer, paymentProofs = [] } = params;
  const photos: PdfAttachmentPhoto[] = [];

  if (customer?.fotoKtpDepan && customer.fotoKtpDepan.startsWith('data:image/')) {
    photos.push({ label: 'Foto KTP Pelanggan', src: customer.fotoKtpDepan, category: 'documentation' });
  }
  if (transaction.fotoUnitFreezer && transaction.fotoUnitFreezer.startsWith('data:image/')) {
    photos.push({ label: 'Foto Unit Freezer', src: transaction.fotoUnitFreezer, category: 'documentation' });
  }
  const frontLocation = transaction.fotoDepanLokasi || customer?.fotoLokasiDepan;
  if (frontLocation && frontLocation.startsWith('data:image/')) {
    photos.push({ label: 'Foto Depan Lokasi', src: frontLocation, category: 'documentation' });
  }
  if (transaction.fotoSerahTerima && transaction.fotoSerahTerima.startsWith('data:image/')) {
    photos.push({ label: 'Foto Serah Terima Unit', src: transaction.fotoSerahTerima, category: 'documentation' });
  }

  // Bukti pembayaran / transfer yang tercatat (dibatasi sampai status Lunas)
  const seenProofIds = new Set<string>();
  const seenProofSrcs = new Set<string>();
  const cappedPayments = getCappedPaymentHistory([transaction], paymentProofs).slice().sort((a, b) => {
    const aDate = (a.tanggalBayar || a.clientCreatedAt || '').slice(0, 10);
    const bDate = (b.tanggalBayar || b.clientCreatedAt || '').slice(0, 10);
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    return (a.clientCreatedAt || '').localeCompare(b.clientCreatedAt || '');
  });

  let payIdx = 0;
  for (const p of cappedPayments) {
    seenProofIds.add(p.id);
    if (!p.buktiFoto || !p.buktiFoto.startsWith('data:image/')) continue;
    payIdx += 1;
    seenProofSrcs.add(p.buktiFoto);
    const metaParts = [
      p.tanggalBayar ? formatDateId(p.tanggalBayar) : '',
      p.metode || '',
      p.nominal > 0 ? formatRupiah(p.nominal) : '',
      Number(p.nonUnitAlokasi) > 0
        ? `Biaya Tambahan: ${formatRupiah(Number(p.nonUnitAlokasi))}`
        : '',
      p.catatan || '',
    ].filter(Boolean);
    photos.push({
      label: `Bukti Pembayaran #${payIdx}`,
      subtitle: metaParts.join(' · '),
      src: p.buktiFoto,
      category: 'payment',
    });
  }

  // Sertakan bukti foto lampiran nominal 0 pada transaksi aktif (misal perpanjangan belum lunas yang sudah melampirkan bukti)
  if (transaction.statusPenyewaan !== 'Dibatalkan') {
    for (const p of paymentProofs) {
      if (
        p.transactionId !== transaction.id ||
        seenProofIds.has(p.id) ||
        (Number(p.nominal) || 0) > 0 ||
        !p.buktiFoto ||
        !p.buktiFoto.startsWith('data:image/') ||
        seenProofSrcs.has(p.buktiFoto)
      ) {
        continue;
      }
      payIdx += 1;
      seenProofIds.add(p.id);
      seenProofSrcs.add(p.buktiFoto);
      const metaParts = [
        p.tanggalBayar ? formatDateId(p.tanggalBayar) : '',
        p.metode || '',
        p.catatan || '',
      ].filter(Boolean);
      photos.push({
        label: `Bukti Transaksi #${payIdx}`,
        subtitle: metaParts.join(' · '),
        src: p.buktiFoto,
        category: 'payment',
      });
    }

    // Sertakan bukti transfer dari riwayat perpanjangan pada transaksi induk jika belum tercakup
    for (const ex of transaction.extensionHistory || []) {
      if (!ex?.buktiFoto || !ex.buktiFoto.startsWith('data:image/') || seenProofSrcs.has(ex.buktiFoto)) {
        continue;
      }
      payIdx += 1;
      seenProofSrcs.add(ex.buktiFoto);
      const metaParts = [
        ex.tanggalPerpanjangan ? formatDateId(ex.tanggalPerpanjangan) : '',
        ex.metodePembayaran || '',
        Number(ex.nominal) > 0 ? formatRupiah(Number(ex.nominal)) : '',
        ex.catatan || '',
      ].filter(Boolean);
      photos.push({
        label: `Bukti Perpanjangan (${ex.childInvoiceNumber || `#${payIdx}`})`,
        subtitle: metaParts.join(' · '),
        src: ex.buktiFoto,
        category: 'payment',
      });
    }
  }

  return photos;
}

function appendDocumentationPhotosPage(params: {
  pdf: jsPDF;
  transaction: Transaction;
  customer?: Customer;
  paymentProofs?: PaymentProof[];
  settings: CompanySettings;
  style: ResolvedPdfStyle;
  docTitle: string;
}) {
  const { pdf, transaction, customer, paymentProofs, settings, style, docTitle } = params;
  const photos = collectTransactionAttachmentPhotos({
    transaction,
    customer,
    paymentProofs,
  });

  if (photos.length === 0) return;

  const hasDocPhotos = photos.some((p) => p.category === 'documentation');
  const hasPayPhotos = photos.some((p) => p.category === 'payment');
  const baseHeading =
    hasDocPhotos && hasPayPhotos
      ? 'LAMPIRAN DOKUMENTASI & BUKTI PEMBAYARAN'
      : hasPayPhotos
        ? 'LAMPIRAN BUKTI TRANSAKSI & PEMBAYARAN'
        : 'LAMPIRAN DOKUMENTASI FOTO';

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const { left, right, top, bottom } = style.margins;
  const contentWidth = pageWidth - left - right;
  const perPage = 4;
  const totalPages = Math.ceil(photos.length / perPage);

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    addStyledPage(pdf, settings, style);
    let y = top;

    pdf.setFillColor(...style.headerBgRgb);
    pdf.rect(left, y, contentWidth, 16, 'F');
    drawHeaderBackgroundImage(pdf, settings, left, y, contentWidth, 16);
    pdf.setFillColor(...style.accentRgb);
    pdf.rect(left, y + 16, contentWidth, 1.2, 'F');

    pdf.setTextColor(...style.headerTextRgb);
    pdf.setFont(style.font, 'bold');
    pdf.setFontSize(style.baseFont + 1.5);
    const headingText = totalPages > 1 ? `${baseHeading} (${pageIdx + 1}/${totalPages})` : baseHeading;
    pdf.text(headingText, left + 5, y + 7);
    pdf.setFont(style.font, 'bold');
    pdf.setFontSize(Math.max(7.5, style.baseFont - 2));
    pdf.text(
      `${docTitle} · ${transaction.nomorInvoice} · ${transaction.customerNama || customer?.nama || '-'}`,
      left + 5,
      y + 12.5
    );

    y += 22;
    pdf.setTextColor(...style.textRgb);

    const chunk = photos.slice(pageIdx * perPage, (pageIdx + 1) * perPage);
    const gap = 8;
    const rowGap = 6;
    const colW = (contentWidth - gap) / 2;
    const footerSafeBottom = pageHeight - Math.max(14, bottom) - 8;
    const availableH = Math.max(110, footerSafeBottom - y);
    const maxCardH = Math.min(92, Math.floor((availableH - rowGap) / 2));

    chunk.forEach((photo, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = left + col * (colW + gap);
      const cardY = y + row * (maxCardH + rowGap);
      const hasSubtitle = Boolean(photo.subtitle);
      const headerZone = hasSubtitle ? 13.5 : 10;
      const imgH = Math.max(30, maxCardH - headerZone - 3);
      const globalNumber = pageIdx * perPage + idx + 1;

      pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(203, 213, 225);
      pdf.roundedRect(x, cardY, colW, maxCardH, 2, 2, 'FD');

      pdf.setFont(style.font, 'bold');
      pdf.setFontSize(Math.max(7.5, style.baseFont - 1));
      pdf.setTextColor(...style.headerBgRgb);
      const titleLines = pdf.splitTextToSize(`${globalNumber}. ${photo.label}`, colW - 6) as string[];
      pdf.text(titleLines[0] || `${globalNumber}. ${photo.label}`, x + 3, cardY + 5.8);

      if (photo.subtitle) {
        pdf.setFont(style.font, 'normal');
        pdf.setFontSize(Math.max(6.5, style.baseFont - 2.5));
        pdf.setTextColor(...style.mutedRgb);
        const subLines = pdf.splitTextToSize(photo.subtitle, colW - 6) as string[];
        pdf.text(subLines[0] || photo.subtitle, x + 3, cardY + 10.2);
      }

      tryAddContainedImage(pdf, photo.src, x + 3, cardY + headerZone, colW - 6, imgH);
    });

    drawFooter(pdf, style);
  }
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
  paymentProofs?: PaymentProof[];
  settings: CompanySettings;
}): { pdf: jsPDF; fileName: string; title: string } {
  const { transaction, items, customer, signature, paymentProofs, settings } = params;
  const style = resolvePdfStyle(settings);
  const { left, right, top, bottom } = style.margins;
  const baseFont = style.baseFont;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  applyPdfPageBackground(pdf, settings, style);
  drawInvoicePaymentStatusWatermark(pdf, transaction);

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - left - right;
  const rightEdge = pageWidth - right;
  const safeBottomLimit = pageHeight - bottom - 42;
  let y = top;

  // Header Banner (all header text bold; Telp/WA strictly on its own line below address)
  const hasLogo = Boolean(settings.pdfTemplate?.showLogo && settings.companyLogo);
  const textStartX = hasLogo ? left + 26 : left + 6;
  const rightColReserve = 46;
  const leftTextMaxW = Math.max(55, contentWidth - (textStartX - left) - rightColReserve);
  const headerSubFont = Math.max(7.5, baseFont - 2);
  const subLineHeight = 4.2;

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(headerSubFont);
  const taglineText = (settings.companyTagline || 'Freezer Rental Management — Solo Raya').trim();
  const addressText = (settings.companyAddress || '-').trim();
  const phoneText = `Telp/WA: ${(settings.companyPhone || '-').trim()}`;

  const taglineLines = taglineText ? (pdf.splitTextToSize(taglineText, leftTextMaxW) as string[]) : [];
  const addressLines = pdf.splitTextToSize(addressText, leftTextMaxW) as string[];

  const taglineStartY = y + 13.5;
  const addressStartY = taglineStartY + taglineLines.length * subLineHeight + 0.5;
  const phoneStartY = addressStartY + addressLines.length * subLineHeight + 0.5;
  const headerBannerH = Math.max(29, phoneStartY - y + 4.5);

  pdf.setFillColor(...style.headerBgRgb);
  pdf.rect(left, y, contentWidth, headerBannerH, 'F');
  drawHeaderBackgroundImage(pdf, settings, left, y, contentWidth, headerBannerH);
  pdf.setFillColor(...style.accentRgb);
  pdf.rect(left, y + headerBannerH, contentWidth, 1.5, 'F');

  if (hasLogo) {
    tryAddImage(pdf, settings.companyLogo, left + 4, y + Math.max(3, (headerBannerH - 18) / 2), 18, 18);
  }

  pdf.setTextColor(...style.headerTextRgb);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 4);
  pdf.text(settings.pdfTemplate?.headerTitle || settings.companyName, textStartX, y + 8.5);

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(headerSubFont);
  if (taglineLines.length > 0) {
    pdf.text(taglineLines, textStartX, taglineStartY);
  }
  pdf.text(addressLines, textStartX, addressStartY);
  pdf.text(phoneText, textStartX, phoneStartY);

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.text('INVOICE SEWA', rightEdge - 5, y + 10, { align: 'right' });
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.text(transaction.nomorInvoice, rightEdge - 5, y + 16.5, { align: 'right' });

  y += headerBannerH + 7;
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
  pdf.text(`Tanggal Mulai Sewa: ${formatDateId(transaction.tanggalMulai)}`, left + contentWidth * 0.54, y);

  y += 5;
  pdf.text(`NIK: ${transaction.customerNik || customer?.nik || '-'}`, left, y);
  pdf.text(`Tanggal Akhir Sewa: ${formatDateId(transaction.tanggalAkhir)}`, left + contentWidth * 0.54, y);

  y += 5;
  pdf.text(`HP/WA: ${transaction.customerWa || customer?.noWa || '-'}`, left, y);
  pdf.text(`Tanggal Jatuh Tempo Pembayaran: ${formatDateId(transaction.tanggalJatuhTempo)}`, left + contentWidth * 0.54, y);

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
    ['Biaya Lain', formatRupiah(transaction.biayaLain || 0)],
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

  y = Math.max(y, ry) + 6;

  if (transaction.catatanBiayaLain || transaction.catatan) {
    pdf.setFont(style.font, 'normal');
    pdf.setFontSize(Math.max(8, baseFont - 1.5));
    pdf.setTextColor(...style.textRgb);
    const noteTexts: string[] = [];
    if (transaction.catatanBiayaLain) {
      noteTexts.push(`Catatan Biaya Lain: ${transaction.catatanBiayaLain}`);
    }
    if (transaction.catatan) {
      noteTexts.push(`Catatan Transaksi: ${transaction.catatan}`);
    }
    const wrappedNotes = pdf.splitTextToSize(noteTexts.join(' | '), contentWidth) as string[];
    if (y + wrappedNotes.length * 4.5 > safeBottomLimit) {
      drawFooter(pdf, style);
      addStyledPage(pdf, settings, style);
      y = top;
    }
    pdf.text(wrappedNotes, left, y);
    y += wrappedNotes.length * 4.5 + 5;
  } else {
    y += 4;
  }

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
  tryAddImage(
    pdf,
    signature?.customerSignature || customer?.customerSignature,
    left + (colW - sigW) / 2,
    sigTop,
    sigW,
    18
  );
  const officerSigImg = settings.officerSignature || signature?.officerSignature;
  tryAddImage(pdf, officerSigImg, left + colW + (colW - sigW) / 2, sigTop, sigW, 18);

  const ownerSigImg = signature?.ownerSignatureSnapshot || settings.ownerSignature;
  const owW = Math.min(settings.ownerSigWidth || 42, colW - 4);
  const owH = settings.ownerSigHeight || 18;
  const owX = left + colW * 2 + (colW - owW) / 2 + (settings.ownerSigOffsetX || 0);
  const owY = sigTop + (settings.ownerSigOffsetY || 0);
  tryAddImage(pdf, ownerSigImg, owX, owY, owW, owH);

  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`( ${signature?.customerName || transaction.customerNama || '...................'} )`, left + colW * 0.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${settings.officerName?.trim() || signature?.officerName || transaction.namaPetugas || '...................'} )`, left + colW * 1.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, left + colW * 2.5, sigTop + 23, { align: 'center' });

  // Footer note
  drawFooter(pdf, style);

  // Attach KTP, Freezer Unit, Front Location, and Payment/Transfer Proof photos
  appendDocumentationPhotosPage({
    pdf,
    transaction,
    customer,
    paymentProofs,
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
  paymentProofs?: PaymentProof[];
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
  paymentProofs?: PaymentProof[];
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
  paymentProofs?: PaymentProof[];
  settings: CompanySettings;
}): { pdf: jsPDF; fileName: string; title: string } {
  const { transaction, items, customer, signature, paymentProofs, settings } = params;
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

  // Formal Letterhead / Contract Header (all header text bold; Telp/WA strictly below address)
  const hasLogo = Boolean(settings.pdfTemplate?.showLogo && settings.companyLogo);
  const contractHeading = settings.pdfTemplate?.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER';
  const centerMaxW = hasLogo ? Math.max(80, contentWidth - 40) : contentWidth;

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(7.5, baseFont - 2));
  const contractAddrLines = pdf.splitTextToSize(
    (settings.companyAddress || '-').trim(),
    centerMaxW
  ) as string[];
  const addrY = y + 14.6;
  const phoneY = addrY + contractAddrLines.length * 4.1 + 0.4;
  const dividerY = Math.max(y + 19, phoneY + 3.2);

  // Optional custom header background image behind letterhead
  drawHeaderBackgroundImage(pdf, settings, left, y - 1, contentWidth, dividerY - y + 1);

  if (hasLogo) {
    tryAddImage(pdf, settings.companyLogo, left + 2, y + 1, 16, 16);
  }

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.setTextColor(...style.headerBgRgb);
  pdf.text(contractHeading, pageWidth / 2, y + 5, { align: 'center' });

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 1));
  pdf.setTextColor(...style.mutedRgb);
  pdf.text(
    `${settings.pdfTemplate?.headerTitle || settings.companyName} — Nomor Ref: ${transaction.nomorInvoice}`,
    pageWidth / 2,
    y + 10.2,
    { align: 'center' }
  );

  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(7.5, baseFont - 2));
  pdf.text(contractAddrLines, pageWidth / 2, addrY, { align: 'center' });
  pdf.text(`Telp/WA: ${(settings.companyPhone || '-').trim()}`, pageWidth / 2, phoneY, {
    align: 'center',
  });

  pdf.setDrawColor(...style.accentRgb);
  pdf.setLineWidth(0.8);
  pdf.line(left, dividerY, rightEdge, dividerY);
  pdf.setDrawColor(...style.headerBgRgb);
  pdf.setLineWidth(0.25);
  pdf.line(left, dividerY + 1.3, rightEdge, dividerY + 1.3);

  y = dividerY + 7.5;
  pdf.setFont(style.font, 'normal');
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
  const extraFeeDetails = [
    Number(transaction.ongkir || 0) > 0 ? `Ongkir ${formatRupiah(transaction.ongkir)}` : '',
    Number(transaction.deposit || 0) > 0 ? `Deposit ${formatRupiah(transaction.deposit)}` : '',
    Number(transaction.biayaLain || 0) > 0
      ? `Biaya Lain ${formatRupiah(transaction.biayaLain || 0)}${
          transaction.catatanBiayaLain ? ` (${transaction.catatanBiayaLain})` : ''
        }`
      : '',
    Number(transaction.diskon || 0) > 0 ? `Diskon -${formatRupiah(transaction.diskon)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const periodSummaryText =
    `Periode Sewa: ${formatDateId(transaction.tanggalMulai)} s.d. ${formatDateId(transaction.tanggalAkhir)} (Jatuh Tempo: ${formatDateId(transaction.tanggalJatuhTempo)}) | Total Tagihan: ${formatRupiah(transaction.totalTagihan)}` +
    (extraFeeDetails ? ` | Rincian Biaya: ${extraFeeDetails}` : '') +
    (transaction.catatan ? ` | Catatan: ${transaction.catatan}` : '');
  const periodLines = pdf.splitTextToSize(periodSummaryText, contentWidth);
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
  tryAddImage(
    pdf,
    signature?.customerSignature || customer?.customerSignature,
    left + (colW - sigW) / 2,
    sigY,
    sigW,
    18
  );
  const contractOfficerSigImg = settings.officerSignature || signature?.officerSignature;
  tryAddImage(pdf, contractOfficerSigImg, left + colW + (colW - sigW) / 2, sigY, sigW, 18);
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
  pdf.text(`( ${settings.officerName?.trim() || signature?.officerName || transaction.namaPetugas || '...................'} )`, left + colW * 1.5, sigY + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, left + colW * 2.5, sigY + 23, { align: 'center' });

  drawFooter(pdf, style);

  // Attach KTP, Freezer Unit, Front Location, and Payment/Transfer Proof photos
  appendDocumentationPhotosPage({
    pdf,
    transaction,
    customer,
    paymentProofs,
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
  paymentProofs?: PaymentProof[];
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
  paymentProofs?: PaymentProof[];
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

  // Return Receipt Header (all bold; Telp/WA strictly below address)
  const retHeaderSubFont = Math.max(7.5, baseFont - 2);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(retHeaderSubFont);
  const retAddrLines = pdf.splitTextToSize(
    (settings.companyAddress || '-').trim(),
    contentWidth - 12
  ) as string[];
  const retAddrY = y + 19.5;
  const retPhoneY = retAddrY + retAddrLines.length * 4 + 0.4;
  const retBannerH = Math.max(28, retPhoneY - y + 4);

  pdf.setFillColor(...style.headerBgRgb);
  pdf.rect(left, y, contentWidth, retBannerH, 'F');
  drawHeaderBackgroundImage(pdf, settings, left, y, contentWidth, retBannerH);
  pdf.setFillColor(...style.accentRgb);
  pdf.rect(left, y + retBannerH, contentWidth, 1.5, 'F');

  pdf.setTextColor(...style.headerTextRgb);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.text('BUKTI SERAH TERIMA PENGEMBALIAN FREEZER', left + 6, y + 8.5);
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(Math.max(8, baseFont - 0.5));
  pdf.text(
    `${settings.pdfTemplate?.headerTitle || settings.companyName} · No. Dokumen: ${ret.nomorDokumen}`,
    left + 6,
    y + 14.5
  );
  pdf.setFont(style.font, 'bold');
  pdf.setFontSize(retHeaderSubFont);
  pdf.text(retAddrLines, left + 6, retAddrY);
  pdf.text(`Telp/WA: ${(settings.companyPhone || '-').trim()}`, left + 6, retPhoneY);

  y += retBannerH + 7;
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
  const returnOfficerName = ret.namaPetugas || settings.officerName?.trim() || '...................';
  const returnOfficerSig = ret.officerSignature || settings.officerSignature;
  tryAddImage(pdf, ret.customerSignature, left + halfW * 0.5 - 20, y + 3, 40, 18);
  tryAddImage(pdf, returnOfficerSig, left + halfW * 1.5 - 20, y + 3, 40, 18);
  pdf.setFont(style.font, 'normal');
  pdf.setTextColor(...style.textRgb);
  pdf.text(`( ${ret.customerNama || '...................'} )`, left + halfW * 0.5, y + 25, { align: 'center' });
  pdf.text(`( ${returnOfficerName} )`, left + halfW * 1.5, y + 25, { align: 'center' });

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

function getSamplePdfParams(
  settings: CompanySettings,
  sampleStatus: SamplePaymentStatus = 'Lunas'
) {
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
    customerSignature: '',
    catatan: '',
  };

  const totalTagihan = 475000;
  const totalDibayar =
    sampleStatus === 'Lunas' ? totalTagihan : sampleStatus === 'Dibayar Sebagian' ? 200000 : 0;
  const sisaTagihan = totalTagihan - totalDibayar;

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
    biayaLain: 0,
    catatanBiayaLain: '',
    diskon: 0,
    totalTagihan,
    totalDibayar,
    sisaTagihan,
    statusPembayaran: sampleStatus,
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
      dibayarAlokasi: totalDibayar,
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
  mode: 'download' | 'bloburl' = 'download',
  sampleStatus: SamplePaymentStatus = 'Lunas'
): string | void {
  const sample = getSamplePdfParams(settings, sampleStatus);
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
  settings: CompanySettings,
  sampleStatus: SamplePaymentStatus = 'Lunas'
): PdfPreviewResult {
  const sample = getSamplePdfParams(settings, sampleStatus);
  if (docType === 'contract') {
    return generateContractPdfPreview(sample);
  }
  return generateInvoicePdfPreview(sample);
}
