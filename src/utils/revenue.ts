import type { PaymentProof, Transaction } from '../types';

export function getInvoiceCashCollected(
  tx: Transaction,
  invoiceProofs: PaymentProof[]
): number {
  if (tx.statusPenyewaan === 'Dibatalkan') return 0;

  const totalTagihan = Math.max(0, Number(tx.totalTagihan || 0));
  const totalDibayar = Math.max(0, Number(tx.totalDibayar || 0));
  const proofsSum = invoiceProofs.reduce(
    (sum, p) => sum + Math.max(0, Number(p.nominal || 0)),
    0
  );

  if (tx.statusPembayaran === 'Lunas') {
    if (totalTagihan > 0) return totalTagihan;
    return Math.max(totalDibayar, proofsSum);
  }

  const rawPaid = Math.max(totalDibayar, proofsSum);
  return totalTagihan > 0 ? Math.min(totalTagihan, rawPaid) : rawPaid;
}

export function calculateDashboardRevenueStats(
  transactions: Transaction[],
  paymentProofs: PaymentProof[]
): {
  aktif: number;
  selesai: number;
  totalTagihanAktif: number;
  totalKasMasuk: number;
} {
  const aktif = transactions.filter(
    (t) => t.statusPenyewaan === 'Dalam Penyewaan' || t.statusPenyewaan === 'Booking'
  ).length;
  const selesai = transactions.filter((t) => t.statusPenyewaan === 'Selesai').length;

  const proofsByTx = new Map<string, PaymentProof[]>();
  for (const p of paymentProofs) {
    const list = proofsByTx.get(p.transactionId);
    if (list) {
      list.push(p);
    } else {
      proofsByTx.set(p.transactionId, [p]);
    }
  }

  let totalTagihanAktif = 0;
  let totalKasMasuk = 0;

  for (const tx of transactions) {
    if (tx.statusPenyewaan === 'Dibatalkan') continue;
    totalTagihanAktif += Math.max(0, Number(tx.totalTagihan || 0));
    totalKasMasuk += getInvoiceCashCollected(tx, proofsByTx.get(tx.id) || []);
  }

  return { aktif, selesai, totalTagihanAktif, totalKasMasuk };
}

export function calculateMonthlyCashRevenue(
  transactions: Transaction[],
  paymentProofs: PaymentProof[],
  months: Array<{ key: string; label: string }>
): Array<{ key: string; label: string; pendapatan: number }> {
  const buckets = months.map((m) => ({ ...m, pendapatan: 0 }));
  const map = new Map(buckets.map((b) => [b.key, b]));

  const proofsByTx = new Map<string, PaymentProof[]>();
  for (const p of paymentProofs) {
    const list = proofsByTx.get(p.transactionId);
    if (list) {
      list.push(p);
    } else {
      proofsByTx.set(p.transactionId, [p]);
    }
  }

  for (const tx of transactions) {
    if (tx.statusPenyewaan === 'Dibatalkan') continue;
    const txProofs = proofsByTx.get(tx.id) || [];
    const invoiceCash = getInvoiceCashCollected(tx, txProofs);
    if (invoiceCash <= 0) continue;

    let remaining = invoiceCash;
    for (const p of txProofs) {
      if (remaining <= 0) break;
      const amt = Math.min(remaining, Math.max(0, Number(p.nominal || 0)));
      if (amt <= 0) continue;
      const key = (p.tanggalBayar || p.clientCreatedAt || tx.tanggalMulai || '').slice(0, 7);
      const bucket = map.get(key);
      if (bucket) bucket.pendapatan += amt;
      remaining -= amt;
    }

    if (remaining > 0) {
      const key = (tx.tanggalMulai || tx.clientCreatedAt || '').slice(0, 7);
      const bucket = map.get(key);
      if (bucket) bucket.pendapatan += remaining;
    }
  }

  return buckets;
}

export interface InvoiceCashEntry {
  id: string;
  transactionId: string;
  tanggalBayar: string;
  nominal: number;
  metode: string;
  catatan: string;
}

export function buildInvoiceCashLedger(
  transactions: Transaction[],
  paymentProofs: PaymentProof[]
): InvoiceCashEntry[] {
  const proofsByTx = new Map<string, PaymentProof[]>();
  for (const p of paymentProofs) {
    const list = proofsByTx.get(p.transactionId);
    if (list) {
      list.push(p);
    } else {
      proofsByTx.set(p.transactionId, [p]);
    }
  }

  const entries: InvoiceCashEntry[] = [];
  for (const tx of transactions) {
    if (tx.statusPenyewaan === 'Dibatalkan') continue;
    const txProofs = proofsByTx.get(tx.id) || [];
    const invoiceCash = getInvoiceCashCollected(tx, txProofs);
    if (invoiceCash <= 0) continue;

    let remaining = invoiceCash;
    for (const p of txProofs) {
      if (remaining <= 0) break;
      const amt = Math.min(remaining, Math.max(0, Number(p.nominal || 0)));
      if (amt <= 0) continue;
      entries.push({
        id: p.id,
        transactionId: tx.id,
        tanggalBayar: (p.tanggalBayar || tx.tanggalMulai || '').slice(0, 10),
        nominal: amt,
        metode: p.metode || tx.metodePembayaran || 'Transfer Bank',
        catatan: p.catatan || '',
      });
      remaining -= amt;
    }

    if (remaining > 0) {
      entries.push({
        id: `inv_cash_${tx.id}`,
        transactionId: tx.id,
        tanggalBayar: (tx.tanggalMulai || tx.clientCreatedAt || '').slice(0, 10),
        nominal: remaining,
        metode: tx.metodePembayaran || 'Transfer Bank',
        catatan:
          tx.statusPembayaran === 'Lunas'
            ? 'Pelunasan tercatat pada invoice'
            : 'Pembayaran tercatat pada invoice',
      });
    }
  }

  return entries.sort((a, b) => b.tanggalBayar.localeCompare(a.tanggalBayar));
}
