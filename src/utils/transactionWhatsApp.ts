import type { Customer, FreezerUnit, Transaction, TransactionUnitItem } from '../types';
import { formatDateId, formatRupiah } from './format';

export interface BuildTransactionWhatsAppParams {
  tx: Transaction;
  items: TransactionUnitItem[];
  customer?: Customer | null;
  companyName?: string;
}

export interface BuildDueReminderWhatsAppParams {
  tx: Transaction;
  items: TransactionUnitItem[];
  units: FreezerUnit[];
  customer?: Customer | null;
  companySignature?: string;
}

function buildCustomerAlamatKtp(customer?: Customer | null): string {
  if (!customer) return '';
  const base = (customer.alamatKtp || '').trim();
  const rtRw = (customer.rtRw || '').trim();
  const kel = (customer.kelurahanDesa || '').trim();
  const kec = (customer.kecamatan || '').trim();
  const kab = (customer.kabupatenKota || '').trim();
  const prov = (customer.provinsi || '').trim();

  const parts: string[] = [];
  if (base) parts.push(base);

  const joinedLower = () => parts.join(' ').toLowerCase();

  if (rtRw && !joinedLower().includes(rtRw.toLowerCase())) {
    parts.push(`RT/RW ${rtRw}`);
  }
  for (const seg of [kel, kec, kab, prov]) {
    if (seg && !joinedLower().includes(seg.toLowerCase())) {
      parts.push(seg);
    }
  }

  return parts.join(', ').trim();
}

function resolveDurasiHari(tx: Transaction, items: TransactionUnitItem[]): number {
  const fromTx = Number(tx.durasiHari);
  if (Number.isFinite(fromTx) && fromTx > 0) return Math.round(fromTx);

  const fromItem = Number(items[0]?.durasiHari);
  if (Number.isFinite(fromItem) && fromItem > 0) return Math.round(fromItem);

  if (tx.tanggalMulai && tx.tanggalAkhir) {
    const start = new Date(`${tx.tanggalMulai.slice(0, 10)}T00:00:00`);
    const end = new Date(`${tx.tanggalAkhir.slice(0, 10)}T00:00:00`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      if (diff > 0) return diff;
    }
  }

  return 0;
}

function resolveProgramLabel(items: TransactionUnitItem[]): string {
  const uniquePrograms: string[] = [];
  for (const item of items) {
    const prog = (item.programSewa || '').trim();
    if (prog && !uniquePrograms.includes(prog)) {
      uniquePrograms.push(prog);
    }
  }
  return uniquePrograms.length > 0 ? uniquePrograms.join(', ') : '-';
}

function resolvePembayaranKeLabel(items: TransactionUnitItem[]): string {
  const shmItems = items.filter(
    (it) => it.programSewa === 'Sewa Hak Milik' || Number(it.periodeHakMilikBulan) > 0
  );

  if (shmItems.length > 0) {
    const ratios = shmItems.map((it) => {
      const ke = Math.max(1, Number(it.pembayaranKe) || 1);
      const total = Math.max(1, Number(it.periodeHakMilikBulan) || 12);
      return {
        kodeUnit: (it.kodeUnit || '').trim(),
        ratio: `${ke}/${total}`,
      };
    });

    const uniqueRatios = Array.from(new Set(ratios.map((r) => r.ratio)));
    if (uniqueRatios.length === 1) {
      return uniqueRatios[0];
    }
    return ratios
      .map((r) => (r.kodeUnit ? `${r.kodeUnit}: ${r.ratio}` : r.ratio))
      .join(', ');
  }

  const nonZeroPayments = items
    .map((it) => Number(it.pembayaranKe))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (nonZeroPayments.length > 0) {
    return String(nonZeroPayments[0]);
  }

  return '-';
}

/**
 * Formats the automated WhatsApp share message for a rental transaction,
 * dynamically populated from the transaction, customer KTP profile, and unit items.
 */
export function buildTransactionWhatsAppMessage({
  tx,
  items,
  customer,
  companyName,
}: BuildTransactionWhatsAppParams): string {
  const safeCompany = (companyName || 'SEWAin AJA FREEZER SOLO').trim();
  const customerName = (tx.customerNama || customer?.nama || '-').trim();
  const nik = (tx.customerNik || customer?.nik || '').trim();
  const alamatKtp = buildCustomerAlamatKtp(customer);
  const durasiHari = resolveDurasiHari(tx, items);
  const programLabel = resolveProgramLabel(items);
  const pembayaranKeLabel = resolvePembayaranKeLabel(items);

  const unitLines =
    items.length > 0
      ? items
          .map((item) => {
            const kode = (item.kodeUnit || '').trim();
            const nama = (item.namaUnit || '').trim();
            if (kode && nama) return `- ${kode} (${nama})`;
            return `- ${kode || nama || '-'}`;
          })
          .join('\n')
      : '-';

  return [
    '[Pesan Otomatis]',
    `*${safeCompany}*`,
    `Invoice: *${tx.nomorInvoice}*`,
    `Pelanggan: ${customerName}`,
    nik ? `NIK: ${nik}` : 'NIK:',
    alamatKtp ? `Alamat KTP: ${alamatKtp}` : 'Alamat KTP:',
    `Durasi: ${durasiHari} Hari`,
    `Periode: ${formatDateId(tx.tanggalMulai)} s.d. ${formatDateId(tx.tanggalAkhir)}`,
    `Jatuh Tempo: ${formatDateId(tx.tanggalJatuhTempo)}`,
    `Program : ${programLabel}`,
    `Pembayaran Ke : ${pembayaranKeLabel}`,
    `Unit:\n${unitLines}`,
    `Total Tagihan: *${formatRupiah(tx.totalTagihan)}*`,
    `Dibayar: ${formatRupiah(tx.totalDibayar)} | Sisa: *${formatRupiah(tx.sisaTagihan)}*`,
    `Status: ${tx.statusPembayaran} (${tx.statusPenyewaan})`,
  ].join('\n');
}

function formatCapacityLiter(value: number): string {
  const clean = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
  return `${clean} Liter`;
}

/**
 * Formats the WhatsApp reminder message for "Jadwal Jatuh Tempo & Pengingat",
 * dynamically populated from the transaction, customer, and linked freezer unit(s).
 */
export function buildDueReminderWhatsAppMessage({
  tx,
  items,
  units,
  customer,
  companySignature,
}: BuildDueReminderWhatsAppParams): string {
  const customerName = (tx.customerNama || customer?.nama || '-').trim();
  const dueDate = formatDateId(tx.tanggalJatuhTempo);

  const unitNames: string[] = [];
  const capacities: string[] = [];

  for (const item of items) {
    const matchedUnit = units.find(
      (u) =>
        (item.unitId && u.id === item.unitId) ||
        (item.kodeUnit && u.kodeUnit.trim().toLowerCase() === item.kodeUnit.trim().toLowerCase())
    );

    const displayName = (
      item.namaUnit ||
      matchedUnit?.namaUnit ||
      [matchedUnit?.merek, matchedUnit?.model].filter(Boolean).join(' ') ||
      item.kodeUnit ||
      ''
    ).trim();
    if (displayName) {
      unitNames.push(displayName);
    }

    const cap = Number(matchedUnit?.kapasitasLiter || matchedUnit?.kapasitas || 0);
    if (Number.isFinite(cap) && cap > 0) {
      capacities.push(formatCapacityLiter(cap));
    }
  }

  const unitLabel = unitNames.length > 0 ? unitNames.join(', ') : '-';
  const uniqueCapacities = Array.from(new Set(capacities));
  const ukuranLabel =
    capacities.length === 0
      ? '-'
      : uniqueCapacities.length === 1
        ? uniqueCapacities[0]
        : capacities.join(', ');

  const rawSig = (companySignature || '').trim();
  const isDefaultSoloBrand =
    !rawSig ||
    rawSig.toLowerCase() === 'sewain aja freezer solo' ||
    rawSig.toLowerCase() === 'sewain aja freezer soc';
  const signature = isDefaultSoloBrand ? 'SEWAin Aja Freezer Solo' : rawSig;

  return [
    `Halo *${customerName}* pengingat sewa freezer invoice ${tx.nomorInvoice} jatuh tempo *${dueDate}*.`,
    `Unit freezer: *${unitLabel}*`,
    `Ukuran: *${ukuranLabel}*`,
    `Mohon Konfirmasi : *Pengembalian Unit /Perpanjang Sewa*`,
    '',
    `Konfirmasi maks *1x24 Jam* setelah pesan ini terkirim`,
    '',
    ' Terima kasih ',
    `_${signature}_`,
  ].join('\n');
}
