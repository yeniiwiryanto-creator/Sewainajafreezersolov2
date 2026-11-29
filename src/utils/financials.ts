import type { PaymentProof, Transaction } from '../types';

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

/**
 * Menghitung pendapatan bulanan per invoice (dibatasi sampai Lunas) agar grafik
 * sejalan dengan Kas Masuk Tercatat per invoice.
 */
export function getMonthlyRevenuePerInvoice(
  transactions: Transaction[],
  paymentProofs: PaymentProof[],
  months: Array<{ key: string; label: string; pendapatan: number }>
): Array<{ key: string; label: string; pendapatan: number }> {
  const buckets = months.map((m) => ({ ...m, pendapatan: 0 }));
  const map = new Map(buckets.map((m) => [m.key, m]));

  const cappedProofs = getCappedPaymentHistory(transactions, paymentProofs);
  const cappedByTx = new Map<string, number>();

  for (const p of cappedProofs) {
    cappedByTx.set(p.transactionId, (cappedByTx.get(p.transactionId) || 0) + p.nominal);
    const key = (p.tanggalBayar || p.clientCreatedAt || '').slice(0, 7);
    const bucket = map.get(key);
    if (bucket) bucket.pendapatan += p.nominal;
  }

  // Untuk transaksi Lunas/terbayar yang belum memiliki payment_proof lengkap
  for (const tx of transactions) {
    const txCashIn = computeTransactionCashIn(tx, paymentProofs);
    const fromProofs = cappedByTx.get(tx.id) || 0;
    const unloggedDelta = Math.max(0, txCashIn - fromProofs);
    if (unloggedDelta > 0) {
      const key = (tx.tanggalMulai || tx.clientCreatedAt || '').slice(0, 7);
      const bucket = map.get(key);
      if (bucket) bucket.pendapatan += unloggedDelta;
    }
  }

  return buckets;
}
