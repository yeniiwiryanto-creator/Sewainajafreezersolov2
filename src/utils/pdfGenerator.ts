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

export function generateInvoicePdf(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { transaction, items, customer, signature, settings, mode } = params;
  const margin = settings.pdfTemplate?.marginMm || 14;
  const baseFont = settings.pdfTemplate?.fontSizePt || 10;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  // Header Bar
  pdf.setFillColor(10, 37, 64); // #0A2540
  pdf.rect(margin, y, contentWidth, 24, 'F');

  if (settings.pdfTemplate?.showLogo && settings.companyLogo) {
    tryAddImage(pdf, settings.companyLogo, margin + 4, y + 3, 18, 18);
  }

  const textStartX = settings.pdfTemplate?.showLogo && settings.companyLogo ? margin + 26 : margin + 6;
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont + 4);
  pdf.text(settings.pdfTemplate?.headerTitle || settings.companyName, textStartX, y + 9);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(baseFont - 2);
  pdf.text(settings.companyTagline || 'Freezer Rental Management — Solo Raya', textStartX, y + 14.5);
  pdf.text(`${settings.companyAddress || ''} | Telp/WA: ${settings.companyPhone || '-'}`, textStartX, y + 19.5);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.text('INVOICE SEWA', pageWidth - margin - 5, y + 10, { align: 'right' });
  pdf.setFontSize(baseFont - 1);
  pdf.text(transaction.nomorInvoice, pageWidth - margin - 5, y + 16.5, { align: 'right' });

  y += 30;
  pdf.setTextColor(23, 43, 77);

  // Customer & Invoice Info 2-column
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont);
  pdf.text('Kepada Yth:', margin, y);
  pdf.text('Detail Transaksi:', margin + contentWidth * 0.55, y);

  y += 5;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(baseFont - 1);
  pdf.text(`Nama: ${transaction.customerNama || customer?.nama || '-'}`, margin, y);
  pdf.text(`Tanggal Mulai: ${formatDateId(transaction.tanggalMulai)}`, margin + contentWidth * 0.55, y);

  y += 5;
  pdf.text(`NIK: ${transaction.customerNik || customer?.nik || '-'}`, margin, y);
  pdf.text(`Tanggal Akhir: ${formatDateId(transaction.tanggalAkhir)}`, margin + contentWidth * 0.55, y);

  y += 5;
  pdf.text(`HP/WA: ${transaction.customerWa || customer?.noWa || '-'}`, margin, y);
  pdf.text(`Jatuh Tempo: ${formatDateId(transaction.tanggalJatuhTempo)}`, margin + contentWidth * 0.55, y);

  y += 5;
  const locLines = pdf.splitTextToSize(`Lokasi: ${transaction.lokasiPenggunaan || '-'}`, contentWidth * 0.5);
  pdf.text(locLines, margin, y);
  pdf.text(`Status Bayar: ${transaction.statusPembayaran}`, margin + contentWidth * 0.55, y);
  pdf.text(`Status Sewa: ${transaction.statusPenyewaan}`, margin + contentWidth * 0.55, y + 5);

  y += Math.max(locLines.length * 4.5, 11) + 4;

  // Unit Items Table Header
  pdf.setFillColor(241, 245, 249);
  pdf.rect(margin, y, contentWidth, 8, 'F');
  pdf.setDrawColor(203, 213, 225);
  pdf.rect(margin, y, contentWidth, 8);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont - 1);
  pdf.text('Kode & Unit Freezer', margin + 2, y + 5.3);
  pdf.text('Program', margin + contentWidth * 0.44, y + 5.3);
  pdf.text('Durasi', margin + contentWidth * 0.68, y + 5.3);
  pdf.text('Harga Sewa', pageWidth - margin - 2, y + 5.3, { align: 'right' });

  y += 8;
  pdf.setFont('helvetica', 'normal');

  for (const item of items) {
    const progLabel =
      item.programSewa === 'Sewa Hak Milik'
        ? `SHM (${item.pembayaranKe || 1}/${item.periodeHakMilikBulan || 12} bln)`
        : 'Sewa Reguler';
    pdf.rect(margin, y, contentWidth, 8);
    pdf.text(`${item.kodeUnit} - ${item.namaUnit}`.slice(0, 38), margin + 2, y + 5.3);
    pdf.text(progLabel, margin + contentWidth * 0.44, y + 5.3);
    pdf.text(`${item.durasiHari || transaction.durasiHari} hr`, margin + contentWidth * 0.68, y + 5.3);
    pdf.text(formatRupiah(item.hargaSewa), pageWidth - margin - 2, y + 5.3, { align: 'right' });
    y += 8;
  }

  y += 6;

  // Totals Summary Box (Right) + Payment Methods (Left)
  const leftStartY = y;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont - 1);
  pdf.text('Metode Pembayaran:', margin, y);
  y += 5;
  pdf.setFont('helvetica', 'normal');
  for (const bank of settings.paymentMethods?.banks || []) {
    pdf.text(`${bank.bankName}: ${bank.accountNumber} a.n ${bank.accountHolder}`, margin, y);
    y += 4.5;
  }
  if (settings.paymentMethods?.cashEnabled) {
    pdf.text('Tunai / Cash di lokasi / kantor', margin, y);
    y += 4.5;
  }
  if (settings.pdfTemplate?.showQris && settings.paymentMethods?.qrisEnabled && settings.paymentMethods?.qrisImage) {
    tryAddImage(pdf, settings.paymentMethods.qrisImage, margin, y + 1, 26, 26);
    y += 29;
  }

  let ry = leftStartY;
  const rxLabel = margin + contentWidth * 0.56;
  const rxVal = pageWidth - margin - 2;
  const summaryRows: Array<[string, string, boolean?]> = [
    ['Subtotal Sewa', formatRupiah(transaction.subtotalSewa)],
    ['Ongkos Kirim', formatRupiah(transaction.ongkir)],
    ['Deposit / Jaminan', formatRupiah(transaction.deposit)],
    ['Diskon', `- ${formatRupiah(transaction.diskon)}`],
    ['TOTAL TAGIHAN', formatRupiah(transaction.totalTagihan), true],
    ['Total Dibayar', formatRupiah(transaction.totalDibayar)],
    ['Sisa Tagihan', formatRupiah(transaction.sisaTagihan), true],
  ];

  for (const [label, val, bold] of summaryRows) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(bold ? baseFont : baseFont - 1);
    pdf.text(label, rxLabel, ry);
    pdf.text(val, rxVal, ry, { align: 'right' });
    ry += 5.5;
  }

  y = Math.max(y, ry) + 10;

  // Signatures section
  if (y > 235) {
    pdf.addPage();
    y = margin;
  }
  const colW = contentWidth / 3;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont - 1);
  pdf.text('Penyewa', margin + colW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Lapangan', margin + colW * 1.5, y, { align: 'center' });
  pdf.text(settings.ownerTitle || 'Pemilik / Owner', margin + colW * 2.5, y, { align: 'center' });

  const sigTop = y + 3;
  tryAddImage(pdf, signature?.customerSignature, margin + 6, sigTop, 38, 18);
  tryAddImage(pdf, signature?.officerSignature, margin + colW + 6, sigTop, 38, 18);

  const ownerSigImg = signature?.ownerSignatureSnapshot || settings.ownerSignature;
  const owW = settings.ownerSigWidth || 42;
  const owH = settings.ownerSigHeight || 18;
  const owX = margin + colW * 2 + (colW - owW) / 2 + (settings.ownerSigOffsetX || 0);
  const owY = sigTop + (settings.ownerSigOffsetY || 0);
  tryAddImage(pdf, ownerSigImg, owX, owY, owW, owH);

  pdf.setFont('helvetica', 'normal');
  pdf.text(`( ${signature?.customerName || transaction.customerNama || '...................'} )`, margin + colW * 0.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${signature?.officerName || transaction.namaPetugas || '...................'} )`, margin + colW * 1.5, sigTop + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, margin + colW * 2.5, sigTop + 23, { align: 'center' });

  // Footer note
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    settings.pdfTemplate?.footerNote || 'SEWAin Aja Freezer SOC — Solo Raya',
    pageWidth / 2,
    286,
    { align: 'center' }
  );

  if (mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(`Invoice_${transaction.nomorInvoice.replace(/\//g, '-')}.pdf`);
}

export function generateContractPdf(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer;
  signature?: TransactionSignature;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { transaction, items, customer, signature, settings, mode } = params;
  const margin = settings.pdfTemplate?.marginMm || 14;
  const baseFont = settings.pdfTemplate?.fontSizePt || 10;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(baseFont + 3);
  pdf.setTextColor(10, 37, 64);
  pdf.text('SURAT PERJANJIAN SEWA FREEZER', pageWidth / 2, y + 4, { align: 'center' });
  pdf.setFontSize(baseFont - 1);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${settings.companyName} — Nomor Ref: ${transaction.nomorInvoice}`, pageWidth / 2, y + 10, { align: 'center' });
  pdf.setDrawColor(2, 132, 199);
  pdf.setLineWidth(0.6);
  pdf.line(margin, y + 13, pageWidth - margin, y + 13);

  y += 20;
  pdf.setTextColor(23, 43, 77);
  pdf.setFontSize(baseFont - 0.5);

  const intro = `Pada hari ini, tanggal ${formatDateId(transaction.tanggalMulai)}, yang bertanda tangan di bawah ini:`;
  pdf.text(intro, margin, y);
  y += 6;

  pdf.setFont('helvetica', 'bold');
  pdf.text('PIHAK PERTAMA (Pemilik / Pengelola):', margin, y);
  y += 5;
  pdf.setFont('helvetica', 'normal');
  pdf.text(`Perusahaan / Nama: ${settings.companyName} (${settings.ownerName})`, margin + 4, y);
  y += 4.5;
  pdf.text(`Alamat / Telp: ${settings.companyAddress} | ${settings.companyPhone}`, margin + 4, y);
  y += 7;

  pdf.setFont('helvetica', 'bold');
  pdf.text('PIHAK KEDUA (Penyewa):', margin, y);
  y += 5;
  pdf.setFont('helvetica', 'normal');
  pdf.text(`Nama Lengkap: ${customer?.nama || transaction.customerNama || '-'}`, margin + 4, y);
  y += 4.5;
  pdf.text(`NIK: ${customer?.nik || transaction.customerNik || '-'}  |  HP/WA: ${customer?.noWa || transaction.customerWa || '-'}`, margin + 4, y);
  y += 4.5;
  const ktpAddr = pdf.splitTextToSize(
    `Alamat KTP: ${customer?.alamatKtp || '-'} RT/RW ${customer?.rtRw || '-'}, ${customer?.kelurahanDesa || ''}, ${customer?.kecamatan || ''}, ${customer?.kabupatenKota || ''}`,
    contentWidth - 4
  );
  pdf.text(ktpAddr, margin + 4, y);
  y += ktpAddr.length * 4.5 + 1;
  const locAddr = pdf.splitTextToSize(`Lokasi Penggunaan Freezer: ${transaction.lokasiPenggunaan || '-'}`, contentWidth - 4);
  pdf.text(locAddr, margin + 4, y);
  y += locAddr.length * 4.5 + 4;

  // Rented units
  pdf.setFont('helvetica', 'bold');
  pdf.text('OBJEK SEWA (UNIT FREEZER):', margin, y);
  y += 5;
  pdf.setFont('helvetica', 'normal');
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const extra =
      it.programSewa === 'Sewa Hak Milik'
        ? ` — Program Sewa Hak Milik (${it.periodeHakMilikBulan} bulan, pembayaran ke-${it.pembayaranKe})`
        : ' — Sewa Reguler';
    const line = `${i + 1}. [${it.kodeUnit}] ${it.namaUnit}${extra} — ${formatRupiah(it.hargaSewa)} / ${it.durasiHari} hari`;
    const wrapped = pdf.splitTextToSize(line, contentWidth - 4);
    pdf.text(wrapped, margin + 4, y);
    y += wrapped.length * 4.5;
  }

  y += 3;
  pdf.text(
    `Periode Sewa: ${formatDateId(transaction.tanggalMulai)} s.d. ${formatDateId(transaction.tanggalAkhir)} (Jatuh Tempo: ${formatDateId(transaction.tanggalJatuhTempo)}) | Total Tagihan: ${formatRupiah(transaction.totalTagihan)}`,
    margin,
    y
  );
  y += 8;

  // Contract Clauses
  pdf.setFont('helvetica', 'bold');
  pdf.text('PASAL & KETENTUAN PERJANJIAN:', margin, y);
  y += 5;
  pdf.setFont('helvetica', 'normal');

  const clauses = settings.contractClauses?.length ? settings.contractClauses : [];
  for (let i = 0; i < clauses.length; i += 1) {
    const wrapped = pdf.splitTextToSize(`${i + 1}. ${clauses[i]}`, contentWidth - 2);
    if (y + wrapped.length * 4.5 > 250) {
      pdf.addPage();
      y = margin;
    }
    pdf.text(wrapped, margin + 2, y);
    y += wrapped.length * 4.5 + 1.5;
  }

  y += 8;
  if (y > 235) {
    pdf.addPage();
    y = margin;
  }

  const colW = contentWidth / 3;
  pdf.setFont('helvetica', 'bold');
  pdf.text('PIHAK KEDUA (Penyewa)', margin + colW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Pengirim', margin + colW * 1.5, y, { align: 'center' });
  pdf.text('PIHAK PERTAMA (Owner)', margin + colW * 2.5, y, { align: 'center' });

  const sigY = y + 3;
  tryAddImage(pdf, signature?.customerSignature, margin + 6, sigY, 38, 18);
  tryAddImage(pdf, signature?.officerSignature, margin + colW + 6, sigY, 38, 18);
  const ownerSigImg = signature?.ownerSignatureSnapshot || settings.ownerSignature;
  const owW = settings.ownerSigWidth || 42;
  const owH = settings.ownerSigHeight || 18;
  tryAddImage(
    pdf,
    ownerSigImg,
    margin + colW * 2 + (colW - owW) / 2 + (settings.ownerSigOffsetX || 0),
    sigY + (settings.ownerSigOffsetY || 0),
    owW,
    owH
  );

  pdf.setFont('helvetica', 'normal');
  pdf.text(`( ${signature?.customerName || transaction.customerNama || '...................'} )`, margin + colW * 0.5, sigY + 23, { align: 'center' });
  pdf.text(`( ${signature?.officerName || transaction.namaPetugas || '...................'} )`, margin + colW * 1.5, sigY + 23, { align: 'center' });
  pdf.text(`( ${signature?.ownerName || settings.ownerName || 'Owner'} )`, margin + colW * 2.5, sigY + 23, { align: 'center' });

  if (mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(`Perjanjian_Sewa_${transaction.nomorInvoice.replace(/\//g, '-')}.pdf`);
}

export function generateReturnPdf(params: {
  ret: FreezerReturn;
  settings: CompanySettings;
  mode: 'download' | 'bloburl';
}): string | void {
  const { ret, settings, mode } = params;
  const margin = settings.pdfTemplate?.marginMm || 14;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  pdf.setFillColor(10, 37, 64);
  pdf.rect(margin, y, contentWidth, 22, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('BUKTI SERAH TERIMA PENGEMBALIAN FREEZER', margin + 6, y + 9);
  pdf.setFontSize(9.5);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${settings.companyName} | No. Dokumen: ${ret.nomorDokumen}`, margin + 6, y + 16);

  y += 30;
  pdf.setTextColor(23, 43, 77);
  pdf.setFontSize(10);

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
    pdf.setFont('helvetica', 'bold');
    pdf.text(`${k}:`, margin, y);
    pdf.setFont('helvetica', 'normal');
    const lines = pdf.splitTextToSize(v, contentWidth - 56);
    pdf.text(lines, margin + 56, y);
    y += Math.max(lines.length * 5, 6.5);
  }

  // Photos grid (up to 4)
  const validPhotos = (ret.fotoSlots || []).filter((p) => p && p.startsWith('data:image/'));
  if (validPhotos.length > 0) {
    y += 5;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Dokumentasi Foto Pengembalian:', margin, y);
    y += 4;
    const thumbW = (contentWidth - 6) / 2;
    const thumbH = 38;
    validPhotos.slice(0, 4).forEach((photo, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      tryAddImage(pdf, photo, margin + col * (thumbW + 6), y + row * (thumbH + 4), thumbW, thumbH);
    });
    y += Math.ceil(validPhotos.length / 2) * (thumbH + 4) + 4;
  }

  if (y > 235) {
    pdf.addPage();
    y = margin;
  }

  const halfW = contentWidth / 2;
  pdf.setFont('helvetica', 'bold');
  pdf.text('Pelanggan / Penyerah', margin + halfW * 0.5, y, { align: 'center' });
  pdf.text('Petugas Penerima', margin + halfW * 1.5, y, { align: 'center' });
  tryAddImage(pdf, ret.customerSignature, margin + halfW * 0.5 - 20, y + 3, 40, 18);
  tryAddImage(pdf, ret.officerSignature, margin + halfW * 1.5 - 20, y + 3, 40, 18);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`( ${ret.customerNama || '...................'} )`, margin + halfW * 0.5, y + 25, { align: 'center' });
  pdf.text(`( ${ret.namaPetugas || '...................'} )`, margin + halfW * 1.5, y + 25, { align: 'center' });

  if (mode === 'bloburl') {
    return String(pdf.output('bloburl'));
  }
  pdf.save(`Bukti_Pengembalian_${ret.nomorDokumen.replace(/\//g, '-')}.pdf`);
}
