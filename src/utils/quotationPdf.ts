import { jsPDF } from 'jspdf';
import type { CompanySettings, Quotation } from '../types';
import { formatDateId, formatRupiah } from './format';
import { calculateQuotationTotals } from './quotation';
import type { PdfPreviewResult } from './pdfGenerator';
import { prepareTransparentPdfSignatures } from './signatureBgRemove';

const DEFAULT_APP_LOGO_URL = '/assets/aistudio/ic_sewain_freezer_logo_57c361c8.png';

let cachedDefaultLogoDataUrl: string | null = null;

async function resolveQuotationLogoDataUrl(settings: CompanySettings): Promise<string> {
  if (settings.companyLogo && settings.companyLogo.startsWith('data:image/')) {
    return settings.companyLogo;
  }
  if (cachedDefaultLogoDataUrl) return cachedDefaultLogoDataUrl;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return '';
  }

  try {
    const response = await fetch(DEFAULT_APP_LOGO_URL);
    if (!response.ok) return '';
    const blob = await response.blob();
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
    if (dataUrl.startsWith('data:image/')) {
      cachedDefaultLogoDataUrl = dataUrl;
      return dataUrl;
    }
  } catch {
    // Graceful fallback without crashing PDF export
  }
  return '';
}

function detectImageFormat(dataUrl: string): 'PNG' | 'WEBP' | 'JPEG' {
  const head = dataUrl.slice(0, 40).toLowerCase();
  if (head.includes('image/png')) return 'PNG';
  if (head.includes('image/webp')) return 'WEBP';
  return 'JPEG';
}

function safeAddImage(
  pdf: jsPDF,
  dataUrl: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number
) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return;
  try {
    pdf.addImage(dataUrl, detectImageFormat(dataUrl), x, y, w, h);
  } catch (err) {
    console.warn('Skipped invalid image in Quotation PDF:', err);
  }
}

export async function buildQuotationPdfResult(params: {
  quotation: Quotation;
  settings: CompanySettings;
}): Promise<PdfPreviewResult> {
  const { quotation, settings } = params;
  const [logoDataUrl, sigs] = await Promise.all([
    resolveQuotationLogoDataUrl(settings),
    prepareTransparentPdfSignatures({ settings }),
  ]);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = pdf.internal.pageSize.getWidth(); // 210mm
  const pageH = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182mm
  const rightEdge = pageW - marginX;
  const footerReserve = 16;
  const maxContentY = pageH - footerReserve;

  // Ocean Blue & Crisp White Corporate Palette
  const NAVY: [number, number, number] = [10, 37, 64]; // #0A2540
  const OCEAN: [number, number, number] = [2, 132, 199]; // #0284C7
  const SKY_BG: [number, number, number] = [240, 249, 255]; // #F0F9FF
  const SLATE_BG: [number, number, number] = [248, 250, 252]; // #F8FAFC
  const BORDER: [number, number, number] = [203, 213, 225]; // #CBD5E1
  const TEXT_DARK: [number, number, number] = [23, 43, 77]; // #172B4D
  const TEXT_MUTED: [number, number, number] = [100, 116, 139]; // #64748B

  const ensureSpace = (neededMm: number, currentY: number): number => {
    if (currentY + neededMm > maxContentY) {
      pdf.addPage();
      return 16;
    }
    return currentY;
  };

  let y = 12;

  // =========================================================================
  // 1. OCEAN BLUE CORPORATE HEADER BAND
  // =========================================================================
  const companyName = settings.companyName || 'SEWAin Aja Freezer SOC';
  const companyTagline =
    settings.companyTagline || 'Layanan Sewa Freezer Profesional Wilayah Solo Raya';
  const companyAddress = settings.companyAddress || 'Surakarta / Solo Raya, Jawa Tengah';
  const companyPhone = settings.companyPhone || '-';
  const companyEmail = settings.companyEmail || '';

  const hasLogo = Boolean(logoDataUrl);
  const leftTextX = hasLogo ? marginX + 25 : marginX + 5;
  const leftTextMaxW = 92;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  const addrLines = pdf.splitTextToSize(companyAddress, leftTextMaxW) as string[];
  const contactLine = [
    companyPhone ? `WA/Telp: ${companyPhone}` : '',
    companyEmail ? `Email: ${companyEmail}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  const contactLines = contactLine
    ? (pdf.splitTextToSize(contactLine, leftTextMaxW) as string[])
    : [];

  const headerH = Math.max(32, 17 + addrLines.length * 3.8 + contactLines.length * 3.8 + 4);

  // Navy header card
  pdf.setFillColor(...NAVY);
  pdf.roundedRect(marginX, y, contentW, headerH, 2.5, 2.5, 'F');
  // Ocean-blue bottom accent bar
  pdf.setFillColor(...OCEAN);
  pdf.rect(marginX, y + headerH - 2, contentW, 2.2, 'F');

  if (hasLogo) {
    // Crisp white/navy framed logo container
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(marginX + 4, y + (headerH - 20) / 2 - 0.5, 19, 19, 2, 2, 'F');
    safeAddImage(pdf, logoDataUrl, marginX + 4.5, y + (headerH - 20) / 2, 18, 18);
  }

  // Left: Company Identity
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(companyName, leftTextX, y + 8.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(186, 230, 253); // Sky-200
  pdf.text(companyTagline, leftTextX, y + 13.2);

  pdf.setTextColor(226, 232, 240);
  pdf.setFontSize(7.8);
  let infoY = y + 18;
  pdf.text(addrLines, leftTextX, infoY);
  infoY += addrLines.length * 3.8 + 0.5;
  if (contactLines.length > 0) {
    pdf.text(contactLines, leftTextX, infoY);
  }

  // Right: Document Title
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.text('QUOTATION', rightEdge - 5, y + 11.5, { align: 'right' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(125, 211, 252);
  pdf.text('PENAWARAN HARGA SEWA FREEZER', rightEdge - 5, y + 17, { align: 'right' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(255, 255, 255);
  pdf.text(quotation.nomorQuotation, rightEdge - 5, y + 23.5, { align: 'right' });

  y += headerH + 6;

  // =========================================================================
  // 2. CUSTOMER & QUOTATION METADATA CARDS (2 COLUMNS)
  // =========================================================================
  const gap = 5;
  const colW = (contentW - gap) / 2;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  const custAddrLines = pdf.splitTextToSize(
    quotation.alamatPelanggan || '-',
    colW - 8
  ) as string[];
  const cardH = Math.max(29, 19 + custAddrLines.length * 4 + 3);

  // Left card: Kepada Yth.
  pdf.setFillColor(...SLATE_BG);
  pdf.setDrawColor(...BORDER);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(marginX, y, colW, cardH, 2, 2, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...OCEAN);
  pdf.text('KEPADA YTH. / INFORMASI PELANGGAN', marginX + 4, y + 5.5);

  pdf.setTextColor(...TEXT_DARK);
  pdf.setFontSize(10);
  const primaryTitle = quotation.namaPerusahaan || quotation.namaPic || '-';
  pdf.text(primaryTitle.slice(0, 42), marginX + 4, y + 11);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.3);
  let cy = y + 15.5;
  if (quotation.namaPic && quotation.namaPerusahaan) {
    pdf.text(`PIC: ${quotation.namaPic}`, marginX + 4, cy);
    cy += 4.2;
  }
  if (quotation.noWa) {
    pdf.text(`WhatsApp: ${quotation.noWa}`, marginX + 4, cy);
    cy += 4.2;
  }
  pdf.setTextColor(...TEXT_MUTED);
  pdf.text(custAddrLines, marginX + 4, cy);

  // Right card: Informasi Quotation
  const rightCardX = marginX + colW + gap;
  pdf.setFillColor(...SKY_BG);
  pdf.setDrawColor(186, 230, 253);
  pdf.roundedRect(rightCardX, y, colW, cardH, 2, 2, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...OCEAN);
  pdf.text('DETAIL PENAWARAN', rightCardX + 4, y + 5.5);

  const metaRows: Array<[string, string]> = [
    ['No. Quotation', quotation.nomorQuotation || '-'],
    ['Tanggal Penawaran', formatDateId(quotation.tanggalQuotation)],
    [
      'Berlaku Hingga',
      `${formatDateId(quotation.berlakuHingga)}${quotation.masaBerlakuHari ? ` (${quotation.masaBerlakuHari} Hari)` : ''}`,
    ],
    ['Status', quotation.status || 'DRAFT'],
  ];

  let my = y + 11;
  for (const [label, value] of metaRows) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...TEXT_MUTED);
    pdf.text(label, rightCardX + 4, my);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(...TEXT_DARK);
    pdf.text(value, rightCardX + colW - 4, my, { align: 'right' });
    my += 4.7;
  }

  y += cardH + 6;

  // =========================================================================
  // 3. UNIT TABLE (RINCIAN PENAWARAN UNIT FREEZER)
  // =========================================================================
  const cols = [
    { label: 'No', w: 9, align: 'center' as const },
    { label: 'Spesifikasi Unit Freezer', w: 60, align: 'left' as const },
    { label: 'Kapasitas', w: 17, align: 'center' as const },
    { label: 'Jml', w: 11, align: 'center' as const },
    { label: 'Durasi', w: 17, align: 'center' as const },
    { label: 'Harga Satuan', w: 23, align: 'right' as const },
    { label: 'Diskon', w: 20, align: 'right' as const },
    { label: 'Subtotal', w: 25, align: 'right' as const },
  ]; // total = 182mm

  const drawTableHeader = (startY: number): number => {
    pdf.setFillColor(...NAVY);
    pdf.rect(marginX, startY, contentW, 8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.8);
    pdf.setTextColor(255, 255, 255);

    let cx = marginX;
    for (const col of cols) {
      const tx =
        col.align === 'center'
          ? cx + col.w / 2
          : col.align === 'right'
            ? cx + col.w - 2
            : cx + 2;
      pdf.text(col.label, tx, startY + 5.2, { align: col.align });
      cx += col.w;
    }
    return startY + 8;
  };

  y = ensureSpace(24, y);
  y = drawTableHeader(y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.2);

  quotation.items.forEach((item, index) => {
    const titleParts = [item.jenisUnit, item.merek, item.tipeModel].filter(Boolean);
    const unitMain = titleParts.join(' — ') || 'Unit Freezer';
    const unitSub = [
      item.kodeUnit ? `Kode: ${item.kodeUnit}` : '',
      item.catatanItem ? item.catatanItem : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const mainLines = pdf.splitTextToSize(unitMain, cols[1].w - 4) as string[];
    const subLines = unitSub ? (pdf.splitTextToSize(unitSub, cols[1].w - 4) as string[]) : [];
    const rowH = Math.max(9.5, mainLines.length * 4 + subLines.length * 3.4 + 3.5);

    if (y + rowH > maxContentY) {
      pdf.addPage();
      y = 16;
      y = drawTableHeader(y);
    }

    if (index % 2 === 1) {
      pdf.setFillColor(...SLATE_BG);
      pdf.rect(marginX, y, contentW, rowH, 'F');
    }

    // Bottom hairline
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.2);
    pdf.line(marginX, y + rowH, rightEdge, y + rowH);

    let cx = marginX;
    const textMidY = y + 5.2;

    // No
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...TEXT_MUTED);
    pdf.text(String(index + 1), cx + cols[0].w / 2, textMidY, { align: 'center' });
    cx += cols[0].w;

    // Spesifikasi Unit
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...TEXT_DARK);
    pdf.text(mainLines, cx + 2, y + 4.7);
    if (subLines.length > 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.2);
      pdf.setTextColor(...TEXT_MUTED);
      pdf.text(subLines, cx + 2, y + 4.7 + mainLines.length * 3.8);
    }
    cx += cols[1].w;

    // Kapasitas
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...TEXT_DARK);
    pdf.text(
      item.kapasitasLiter > 0 ? `${item.kapasitasLiter} L` : '-',
      cx + cols[2].w / 2,
      textMidY,
      { align: 'center' }
    );
    cx += cols[2].w;

    // Jumlah
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${item.jumlahUnit} unit`, cx + cols[3].w / 2, textMidY, { align: 'center' });
    cx += cols[3].w;

    // Durasi
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${item.durasiHari} hr`, cx + cols[4].w / 2, textMidY, { align: 'center' });
    cx += cols[4].w;

    // Harga Satuan
    pdf.text(formatRupiah(item.hargaSewaPerUnit), cx + cols[5].w - 2, textMidY, { align: 'right' });
    cx += cols[5].w;

    // Diskon Item
    pdf.setTextColor(item.diskonItem > 0 ? 185 : 148, item.diskonItem > 0 ? 28 : 163, item.diskonItem > 0 ? 28 : 184);
    pdf.text(
      item.diskonItem > 0 ? `-${formatRupiah(item.diskonItem)}` : '-',
      cx + cols[6].w - 2,
      textMidY,
      { align: 'right' }
    );
    cx += cols[6].w;

    // Subtotal
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(...TEXT_DARK);
    pdf.text(formatRupiah(item.subtotal), cx + cols[7].w - 2, textMidY, { align: 'right' });

    y += rowH;
  });

  // Outer table border
  pdf.setDrawColor(...BORDER);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, y, rightEdge, y);

  y += 5;

  // =========================================================================
  // 4. COST SUMMARY (RIGHT) & NOTES + BANK INFO (LEFT)
  // =========================================================================
  const totals = calculateQuotationTotals({
    items: quotation.items,
    biayaPengiriman: quotation.biayaPengiriman,
    biayaInstalasi: quotation.biayaInstalasi,
    biayaTambahanLain: quotation.biayaTambahanLain,
    diskonKeseluruhan: quotation.diskonKeseluruhan,
    manualGrandTotalOverride: quotation.manualGrandTotalOverride,
    manualGrandTotalValue: quotation.grandTotal,
  });

  const summaryRows: Array<{ label: string; value: string; isDiscount?: boolean }> = [
    { label: `Subtotal Sewa (${totals.totalUnitCount} Unit)`, value: formatRupiah(totals.subtotalUnit) },
  ];
  if (totals.biayaPengiriman > 0) {
    summaryRows.push({ label: 'Biaya Pengiriman', value: formatRupiah(totals.biayaPengiriman) });
  }
  if (totals.biayaInstalasi > 0) {
    summaryRows.push({ label: 'Biaya Instalasi', value: formatRupiah(totals.biayaInstalasi) });
  }
  if (totals.biayaTambahanLain > 0) {
    summaryRows.push({ label: 'Biaya Tambahan Lainnya', value: formatRupiah(totals.biayaTambahanLain) });
  }
  if (totals.diskonKeseluruhan > 0) {
    summaryRows.push({
      label: 'Diskon Keseluruhan',
      value: `-${formatRupiah(totals.diskonKeseluruhan)}`,
      isDiscount: true,
    });
  }
  if (totals.totalDiskonItem > 0 && totals.diskonKeseluruhan === 0) {
    summaryRows.push({
      label: 'Total Diskon Item (terhitung)',
      value: `-${formatRupiah(totals.totalDiskonItem)}`,
      isDiscount: true,
    });
  }

  const summaryBoxW = 78;
  const summaryBoxX = rightEdge - summaryBoxW;
  const summaryBoxH = summaryRows.length * 5.6 + 15;

  const leftInfoW = contentW - summaryBoxW - 6;
  const banks = settings.paymentMethods?.banks || [];

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  const noteLines = quotation.catatanBiaya
    ? (pdf.splitTextToSize(quotation.catatanBiaya, leftInfoW - 6) as string[])
    : [];
  const leftInfoH = Math.max(
    summaryBoxH,
    (noteLines.length > 0 ? 10 + noteLines.length * 3.8 : 0) +
      (banks.length > 0 ? 10 + Math.min(banks.length, 3) * 4.2 : 0) +
      6
  );

  y = ensureSpace(Math.max(summaryBoxH, leftInfoH) + 6, y);

  // Left: Catatan Biaya & Rekening Pembayaran
  let ly = y;
  if (noteLines.length > 0) {
    const noteH = 8 + noteLines.length * 3.8 + 3;
    pdf.setFillColor(...SLATE_BG);
    pdf.setDrawColor(...BORDER);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, ly, leftInfoW, noteH, 2, 2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.6);
    pdf.setTextColor(...OCEAN);
    pdf.text('CATATAN BIAYA / PENAWARAN', marginX + 3.5, ly + 5);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...TEXT_DARK);
    pdf.text(noteLines, marginX + 3.5, ly + 9.2);
    ly += noteH + 3;
  }

  if (banks.length > 0) {
    const visibleBanks = banks.slice(0, 3);
    const bankH = 8 + visibleBanks.length * 4.4 + 2.5;
    pdf.setFillColor(...SKY_BG);
    pdf.setDrawColor(186, 230, 253);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, ly, leftInfoW, bankH, 2, 2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.6);
    pdf.setTextColor(...OCEAN);
    pdf.text('REKENING PEMBAYARAN RESMI', marginX + 3.5, ly + 5);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...TEXT_DARK);
    visibleBanks.forEach((b, idx) => {
      pdf.text(
        `${b.bankName} — ${b.accountNumber} (a.n. ${b.accountHolder})`,
        marginX + 3.5,
        ly + 9.4 + idx * 4.4
      );
    });
    ly += bankH;
  }

  // Right: Summary Card
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(...BORDER);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(summaryBoxX, y, summaryBoxW, summaryBoxH, 2, 2, 'FD');

  let sy = y + 6;
  for (const row of summaryRows) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...TEXT_MUTED);
    pdf.text(row.label, summaryBoxX + 3.5, sy);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(row.isDiscount ? 185 : TEXT_DARK[0], row.isDiscount ? 28 : TEXT_DARK[1], row.isDiscount ? 28 : TEXT_DARK[2]);
    pdf.text(row.value, summaryBoxX + summaryBoxW - 3.5, sy, { align: 'right' });
    sy += 5.6;
  }

  // Grand Total Ocean Blue Bar
  const gtY = y + summaryBoxH - 11.5;
  pdf.setFillColor(...NAVY);
  pdf.roundedRect(summaryBoxX, gtY, summaryBoxW, 11.5, 1.5, 1.5, 'F');
  pdf.setFillColor(...OCEAN);
  pdf.rect(summaryBoxX, gtY, 2.2, 11.5, 'F');

  pdf.setTextColor(186, 230, 253);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.text('GRAND TOTAL', summaryBoxX + 5, gtY + 4.3);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(formatRupiah(totals.grandTotal), summaryBoxX + summaryBoxW - 3.5, gtY + 8.3, {
    align: 'right',
  });

  y = Math.max(y + summaryBoxH, ly) + 7;

  // =========================================================================
  // 5. SYARAT DAN KETENTUAN
  // =========================================================================
  const termEntries: Array<{ title: string; body: string }> = [
    { title: 'Pembayaran', body: quotation.ketentuanPembayaran },
    { title: 'Pengiriman', body: quotation.ketentuanPengiriman },
    { title: 'Penggunaan Unit', body: quotation.ketentuanPenggunaan },
    { title: 'Perawatan Freezer', body: quotation.ketentuanPerawatan },
    { title: 'Masa Berlaku Penawaran', body: quotation.ketentuanMasaBerlaku },
    { title: 'Ketentuan Lain', body: quotation.ketentuanLain },
  ].filter((t) => Boolean(t.body && t.body.trim()));

  if (termEntries.length > 0) {
    y = ensureSpace(22, y);

    pdf.setFillColor(...SKY_BG);
    pdf.rect(marginX, y, contentW, 6.5, 'F');
    pdf.setFillColor(...OCEAN);
    pdf.rect(marginX, y, 2, 6.5, 'F');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(...NAVY);
    pdf.text('SYARAT DAN KETENTUAN PENAWARAN', marginX + 5, y + 4.5);
    y += 9;

    termEntries.forEach((entry, idx) => {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      const prefix = `${idx + 1}. ${entry.title}: `;
      const wrapped = pdf.splitTextToSize(`${prefix}${entry.body.trim()}`, contentW - 4) as string[];
      const blockH = wrapped.length * 3.9 + 1.8;
      y = ensureSpace(blockH + 2, y);

      pdf.setTextColor(...TEXT_DARK);
      pdf.text(wrapped, marginX + 2, y);
      y += blockH;
    });

    y += 4;
  }

  // =========================================================================
  // 6. SIGNATURE AREA (SEWAin Aja Freezer & PELANGGAN)
  // =========================================================================
  y = ensureSpace(42, y);

  pdf.setDrawColor(...BORDER);
  pdf.setLineWidth(0.25);
  pdf.line(marginX, y, rightEdge, y);
  y += 5;

  const sigColW = contentW / 2;
  const leftCenterX = marginX + sigColW / 2;
  const rightCenterX = marginX + sigColW + sigColW / 2;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.2);
  pdf.setTextColor(...TEXT_MUTED);
  pdf.text('Hormat Kami,', leftCenterX, y, { align: 'center' });
  pdf.text('Menyetujui / Pelanggan,', rightCenterX, y, { align: 'center' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.8);
  pdf.setTextColor(...NAVY);
  pdf.text(companyName, leftCenterX, y + 4.5, { align: 'center' });
  pdf.text(
    (quotation.namaPerusahaan || quotation.namaPic || 'Pihak Pelanggan').slice(0, 38),
    rightCenterX,
    y + 4.5,
    { align: 'center' }
  );

  // Embed owner signature transparently if available
  const sigTopY = y + 7;
  const cleanOwnerSig = sigs.settings.ownerSignature;
  if (cleanOwnerSig) {
    const owW = Math.min(50, Math.max(28, settings.ownerSigWidth || 40));
    const owH = Math.min(20, Math.max(12, settings.ownerSigHeight || 16));
    safeAddImage(pdf, cleanOwnerSig, leftCenterX - owW / 2, sigTopY, owW, owH);
  }

  const lineY = sigTopY + 21;
  pdf.setDrawColor(...NAVY);
  pdf.setLineWidth(0.35);
  pdf.line(leftCenterX - 28, lineY, leftCenterX + 28, lineY);
  pdf.line(rightCenterX - 28, lineY, rightCenterX + 28, lineY);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...TEXT_DARK);
  pdf.text(settings.ownerName || 'Pengelola SEWAin Aja Freezer', leftCenterX, lineY + 4.5, {
    align: 'center',
  });
  pdf.text(quotation.namaPic || quotation.namaPerusahaan || '________________________', rightCenterX, lineY + 4.5, {
    align: 'center',
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.6);
  pdf.setTextColor(...TEXT_MUTED);
  pdf.text(settings.ownerTitle || 'Owner / Marketing', leftCenterX, lineY + 8.5, {
    align: 'center',
  });
  pdf.text('PIC / Penerima Penawaran', rightCenterX, lineY + 8.5, {
    align: 'center',
  });

  // =========================================================================
  // 7. FOOTER ON ALL PAGES
  // =========================================================================
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    pdf.setPage(p);
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.25);
    pdf.line(marginX, pageH - 12, rightEdge, pageH - 12);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.4);
    pdf.setTextColor(...TEXT_MUTED);
    const footerLeft = `${companyName} · ${companyPhone}${companyEmail ? ` · ${companyEmail}` : ''}`;
    pdf.text(footerLeft.slice(0, 95), marginX, pageH - 7.5);
    pdf.text(`Halaman ${p} dari ${totalPages}`, rightEdge, pageH - 7.5, { align: 'right' });
  }

  const safeNum = (quotation.nomorQuotation || 'QUOTATION').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Quotation_${safeNum}.pdf`;

  return {
    title: `Quotation ${quotation.nomorQuotation}`,
    fileName,
    data: new Uint8Array(pdf.output('arraybuffer')),
  };
}
