import type { PaymentProof, Transaction, TransactionUnitItem } from '../types';

export interface CappedPaymentEntry extends PaymentProof {
  originalNominal: number;
  reachedLunas: boolean;
}

/**
 * Menghitung kas masuk tercatat untuk satu invoice (transaksi),
 * dibatasi maksimal sebesar totalTagihan (omzet tagihan) dan mengabaikan
 * transaksi yang dibatalkan.
 */
export function computeTransactionCashIn(
  tx: Transaction,
  paymentProofs: PaymentProof[]
): number {
  if (!tx || tx.statusPenyewaan === 'Dibatalkan') return 0;

  const totalTagihan = Math.max(0, Number(tx.totalTagihan) || 0);
  if (totalTagihan <= 0) return 0;

  const proofsSum = paymentProofs
    .filter((p) => p.transactionId === tx.id)
    .reduce((sum, p) => sum + Math.max(0, Number(p.nominal) || 0), 0);

  const recordedPaid = Math.max(0, Number(tx.totalDibayar) || 0);

  // Jika status sudah Lunas, kas masuk per invoice diselaraskan tepat ke omzet tagihan
  if (tx.statusPembayaran === 'Lunas') {
    return totalTagihan;
  }

  return Math.min(totalTagihan, Math.max(proofsSum, recordedPaid));
}

/**
 * Total Kas Masuk Tercatat dihitung per invoice agar tidak pernah melebihi
 * total omzet tagihan akibat overpayment, duplikasi bukti, atau transaksi dibatalkan.
 */
export function computeTotalCashIn(
  transactions: Transaction[],
  paymentProofs: PaymentProof[]
): number {
  let total = 0;
  for (const tx of transactions) {
    total += computeTransactionCashIn(tx, paymentProofs);
  }
  return total;
}

/**
 * Mengembalikan riwayat pembayaran yang dicatat hanya sampai status bayar Lunas
 * (akumulasi pembayaran per invoice berhenti dan dibatasi maksimal sebesar totalTagihan).
 * Transaksi yang dibatalkan atau bukti pembayaran yatim (tanpa invoice valid) diabaikan.
 */
export function getCappedPaymentHistory(
  transactions: Transaction[],
  paymentProofs: PaymentProof[]
): CappedPaymentEntry[] {
  const txMap = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (tx.statusPenyewaan !== 'Dibatalkan' && (Number(tx.totalTagihan) || 0) > 0) {
      txMap.set(tx.id, tx);
    }
  }

  const proofsByTx = new Map<string, PaymentProof[]>();
  for (const p of paymentProofs) {
    if (!txMap.has(p.transactionId)) continue;
    const list = proofsByTx.get(p.transactionId) || [];
    list.push(p);
    proofsByTx.set(p.transactionId, list);
  }

  const result: CappedPaymentEntry[] = [];

  for (const [txId, proofs] of proofsByTx.entries()) {
    const tx = txMap.get(txId);
    if (!tx) continue;

    const totalTagihan = Math.max(0, Number(tx.totalTagihan) || 0);
    let remaining = totalTagihan;

    const sortedAsc = [...proofs].sort((a, b) => {
      const aDate = (a.tanggalBayar || a.clientCreatedAt || '').slice(0, 10);
      const bDate = (b.tanggalBayar || b.clientCreatedAt || '').slice(0, 10);
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return (a.clientCreatedAt || '').localeCompare(b.clientCreatedAt || '');
    });

    for (const p of sortedAsc) {
      if (remaining <= 0) break;
      const rawNominal = Math.max(0, Number(p.nominal) || 0);
      if (rawNominal <= 0) continue;

      const effectiveNominal = Math.min(rawNominal, remaining);
      remaining -= effectiveNominal;

      result.push({
        ...p,
        nominal: effectiveNominal,
        originalNominal: rawNominal,
        reachedLunas: remaining === 0,
      });
    }
  }

  // Urutkan terbaru ke terlama untuk tampilan riwayat & laporan
  return result.sort((a, b) => {
    const aDate = (a.tanggalBayar || a.clientCreatedAt || '').slice(0, 10);
    const bDate = (b.tanggalBayar || b.clientCreatedAt || '').slice(0, 10);
    if (aDate !== bDate) return bDate.localeCompare(aDate);
    return (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || '');
  });
}

const ID_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

const ID_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export interface MonthlyFinancialSummary {
  monthKey: string;
  label: string;
  fullLabel: string;
  invoiceCount: number;
  omzetTagihan: number;
  kasMasuk: number;
}

/**
 * Mengekstrak kunci bulan kalender lokal `YYYY-MM` secara aman dari berbagai format tanggal
 * (`YYYY-MM-DD`, `YYYY/MM/DD`, `DD-MM-YYYY`, ISO timestamp UTC, atau Firestore Timestamp).
 */
export function extractYearMonthKey(dateInput?: unknown): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') return '';

  if (typeof dateInput === 'object') {
    const maybeTs = dateInput as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
    }
    if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds)) {
      const d = new Date(maybeTs.seconds * 1000);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      }
    }
    return '';
  }

  const raw = String(dateInput).trim();
  if (!raw) return '';

  // Calendar date without time: YYYY-MM or YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = /^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/.exec(raw);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    if (year >= 1900 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return '';
  }

  // Indonesian DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(raw);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
    return '';
  }

  // Full ISO timestamp or parsable date string -> convert to local calendar YYYY-MM
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }

  return '';
}

export function getCurrentYearMonthKey(referenceDate: Date = new Date()): string {
  return `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
}

export function formatYearMonthId(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const monthName = ID_MONTH_NAMES[monthIdx];
  return monthName ? `${monthName} ${year}` : monthKey;
}

export function formatYearMonthShortId(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const shortYear = m[1].slice(-2);
  const monthIdx = Number(m[2]) - 1;
  const monthName = ID_MONTH_SHORT[monthIdx];
  return monthName ? `${monthName} ${shortYear}` : monthKey;
}

export function buildRecentYearMonthKeys(
  count: number,
  referenceDate: Date = new Date()
): string[] {
  const safeCount = Math.max(1, Math.trunc(count));
  const keys: string[] = [];
  for (let i = safeCount - 1; i >= 0; i -= 1) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1);
    keys.push(getCurrentYearMonthKey(d));
  }
  return keys;
}

/**
 * Menghitung Total Omzet Tagihan dan Kas Masuk Tercatat per bulan secara konsisten:
 * - Total Omzet Tagihan bulan M = jumlah totalTagihan seluruh transaksi non-Dibatalkan pada bulan M.
 * - Kas Masuk Tercatat bulan M = jumlah pembayaran masuk (dibatasi sampai Lunas per invoice)
 *   pada bulan M ditambah penyesuaian invoice Lunas/terbayar tanpa bukti bayar pada bulan transaksi.
 */
export function computeMonthlyFinancialBreakdown(
  transactions: Transaction[],
  paymentProofs: PaymentProof[],
  targetMonthKeys?: string[]
): MonthlyFinancialSummary[] {
  const map = new Map<string, MonthlyFinancialSummary>();
  const ensureBucket = (monthKey: string): MonthlyFinancialSummary | null => {
    if (!monthKey) return null;
    if (targetMonthKeys && !map.has(monthKey)) return null;
    let entry = map.get(monthKey);
    if (!entry) {
      entry = {
        monthKey,
        label: formatYearMonthShortId(monthKey),
        fullLabel: formatYearMonthId(monthKey),
        invoiceCount: 0,
        omzetTagihan: 0,
        kasMasuk: 0,
      };
      map.set(monthKey, entry);
    }
    return entry;
  };

  if (targetMonthKeys) {
    for (const key of targetMonthKeys) {
      if (!key || map.has(key)) continue;
      map.set(key, {
        monthKey: key,
        label: formatYearMonthShortId(key),
        fullLabel: formatYearMonthId(key),
        invoiceCount: 0,
        omzetTagihan: 0,
        kasMasuk: 0,
      });
    }
  }

  const txById = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!tx || tx.statusPenyewaan === 'Dibatalkan') continue;
    txById.set(tx.id, tx);

    const txMonth = extractYearMonthKey(tx.tanggalMulai || tx.clientCreatedAt);
    const bucket = ensureBucket(txMonth);
    if (bucket) {
      bucket.invoiceCount += 1;
      bucket.omzetTagihan += Math.max(0, Number(tx.totalTagihan) || 0);
    }
  }

  const cappedProofs = getCappedPaymentHistory(transactions, paymentProofs);
  const cappedByTx = new Map<string, number>();

  for (const p of cappedProofs) {
    cappedByTx.set(p.transactionId, (cappedByTx.get(p.transactionId) || 0) + p.nominal);
    const parentTx = txById.get(p.transactionId);
    const payMonth = extractYearMonthKey(
      p.tanggalBayar || p.clientCreatedAt || parentTx?.tanggalMulai || parentTx?.clientCreatedAt
    );
    const bucket = ensureBucket(payMonth);
    if (bucket) {
      bucket.kasMasuk += p.nominal;
    }
  }

  // Untuk transaksi Lunas/terbayar yang belum memiliki payment_proof lengkap
  for (const tx of transactions) {
    if (!tx || tx.statusPenyewaan === 'Dibatalkan') continue;
    const txCashIn = computeTransactionCashIn(tx, paymentProofs);
    const fromProofs = cappedByTx.get(tx.id) || 0;
    const unloggedDelta = Math.max(0, txCashIn - fromProofs);
    if (unloggedDelta > 0) {
      const txMonth = extractYearMonthKey(tx.tanggalMulai || tx.clientCreatedAt);
      const bucket = ensureBucket(txMonth);
      if (bucket) {
        bucket.kasMasuk += unloggedDelta;
      }
    }
  }

  if (targetMonthKeys) {
    return targetMonthKeys.map((key) => map.get(key)!).filter(Boolean);
  }

  return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

export function computeCurrentMonthSummary(
  transactions: Transaction[],
  paymentProofs: PaymentProof[],
  referenceDate: Date = new Date()
): MonthlyFinancialSummary {
  const currentKey = getCurrentYearMonthKey(referenceDate);
  const [summary] = computeMonthlyFinancialBreakdown(transactions, paymentProofs, [currentKey]);
  return (
    summary || {
      monthKey: currentKey,
      label: formatYearMonthShortId(currentKey),
      fullLabel: formatYearMonthId(currentKey),
      invoiceCount: 0,
      omzetTagihan: 0,
      kasMasuk: 0,
    }
  );
}

/**
 * Menghitung pendapatan bulanan per invoice (dibatasi sampai Lunas) agar grafik
 * sejalan dengan Kas Masuk Tercatat per invoice.
 */
export function getMonthlyRevenuePerInvoice(
  transactions: Transaction[],
  paymentProofs: PaymentProof[],
  months: Array<{ key: string; label: string; pendapatan: number }>
): Array<{ key: string; label: string; pendapatan: number }> {
  const summary = computeMonthlyFinancialBreakdown(
    transactions,
    paymentProofs,
    months.map((m) => m.key)
  );
  const summaryMap = new Map(summary.map((s) => [s.monthKey, s]));
  return months.map((m) => ({
    ...m,
    pendapatan: summaryMap.get(m.key)?.kasMasuk ?? 0,
  }));
}

export function calculateTransactionTotal(params: {
  subtotalSewa?: number;
  ongkir?: number;
  deposit?: number;
  biayaLain?: number;
  diskon?: number;
}): number {
  const sub = Math.max(0, Number(params.subtotalSewa) || 0);
  const ongkir = Math.max(0, Number(params.ongkir) || 0);
  const deposit = Math.max(0, Number(params.deposit) || 0);
  const biayaLain = Math.max(0, Number(params.biayaLain) || 0);
  const diskon = Math.max(0, Number(params.diskon) || 0);
  return Math.max(0, sub + ongkir + deposit + biayaLain - diskon);
}

export interface PaymentModalState {
  totalTagihan: number;
  prevTotalDibayar: number;
  remainingBill: number;
  unitRemainingSum: number;
  nonUnitGross: number;
  nonUnitRemaining: number;
  hasNonUnitCosts: boolean;
  suggestedUnitAllocations: Record<string, number>;
  suggestedNonUnitAllocation: number;
}

/**
 * Menghitung saran alokasi pembayaran untuk unit DAN biaya non-unit
 * (Ongkir, Deposit, Biaya Lain, net setelah Diskon) sehingga seluruh sisa
 * tagihan invoice (termasuk ongkir/biaya lain) dapat dicatat hingga Lunas.
 */
export function computePaymentModalState(params: {
  transaction: Transaction;
  items: TransactionUnitItem[];
}): PaymentModalState {
  const { transaction, items } = params;
  const totalTagihan = Math.max(0, Number(transaction.totalTagihan) || 0);
  const prevTotalDibayar = Math.max(0, Number(transaction.totalDibayar) || 0);
  const remainingBill = Math.max(0, totalTagihan - prevTotalDibayar);

  const unitRemainingSum = items.reduce(
    (sum, it) => sum + Math.max(0, (Number(it.hargaSewa) || 0) - (Number(it.dibayarAlokasi) || 0)),
    0
  );

  const nonUnitGross =
    Math.max(0, Number(transaction.ongkir) || 0) +
    Math.max(0, Number(transaction.deposit) || 0) +
    Math.max(0, Number(transaction.biayaLain) || 0);

  const nonUnitRemaining = Math.max(0, remainingBill - unitRemainingSum);

  const suggestedUnitAllocations: Record<string, number> = {};
  let budgetLeft = remainingBill;
  for (const it of items) {
    const unitRemaining = Math.max(
      0,
      (Number(it.hargaSewa) || 0) - (Number(it.dibayarAlokasi) || 0)
    );
    const suggested = Math.min(unitRemaining, budgetLeft);
    budgetLeft = Math.max(0, budgetLeft - suggested);
    suggestedUnitAllocations[it.id] = suggested;
  }

  const suggestedNonUnitAllocation = Math.min(nonUnitRemaining, budgetLeft);

  return {
    totalTagihan,
    prevTotalDibayar,
    remainingBill,
    unitRemainingSum,
    nonUnitGross,
    nonUnitRemaining,
    hasNonUnitCosts: nonUnitGross > 0 || nonUnitRemaining > 0,
    suggestedUnitAllocations,
    suggestedNonUnitAllocation,
  };
}

