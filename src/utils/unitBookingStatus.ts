import type {
  FreezerReturn,
  FreezerUnit,
  RentalStatus,
  Transaction,
  TransactionUnitItem,
  UnitStatus,
} from '../types';

export const NON_RENTABLE_UNIT_STATUSES = new Set<string>([
  'Maintenance',
  'Perawatan',
  'Dalam Perbaikan',
  'Rusak',
  'Hilang',
  'Tidak Aktif',
]);

const MANUAL_RENTED_STATUSES = new Set<string>([
  'Sedang disewa',
  'Disewa',
  'Dalam pengiriman',
]);

export function normalizeIsoDate(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(trimmed);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  return '';
}

export function getTransactionDateRange(tx: Pick<Transaction, 'tanggalMulai' | 'tanggalAkhir' | 'tanggalJatuhTempo'>): {
  start: string;
  end: string;
} {
  const start = normalizeIsoDate(tx.tanggalMulai);
  const akhir = normalizeIsoDate(tx.tanggalAkhir);
  const due = normalizeIsoDate(tx.tanggalJatuhTempo);

  let end = '';
  if (akhir && due) {
    end = akhir >= due ? akhir : due;
  } else {
    end = due || akhir || start;
  }

  const effectiveStart = start || end;
  const effectiveEnd = end && effectiveStart && end < effectiveStart ? effectiveStart : end || effectiveStart;
  return { start: effectiveStart, end: effectiveEnd };
}

export function dateRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a1 = normalizeIsoDate(startA);
  const a2 = normalizeIsoDate(endA) || a1;
  const b1 = normalizeIsoDate(startB);
  const b2 = normalizeIsoDate(endB) || b1;
  if (!a1 || !b1) return false;
  const normAStart = a1 <= a2 ? a1 : a2;
  const normAEnd = a1 <= a2 ? a2 : a1;
  const normBStart = b1 <= b2 ? b1 : b2;
  const normBEnd = b1 <= b2 ? b2 : b1;
  return normAStart <= normBEnd && normBStart <= normAEnd;
}

export function isTransactionPaidOrDp(tx: Pick<Transaction, 'totalDibayar' | 'statusPembayaran'>): boolean {
  if ((Number(tx.totalDibayar) || 0) > 0) return true;
  return (
    tx.statusPembayaran === 'Lunas' ||
    tx.statusPembayaran === 'DP / Uang Muka' ||
    tx.statusPembayaran === 'Dibayar Sebagian'
  );
}

/**
 * Checks if `referenceDate` (YYYY-MM-DD) is inside the active rental window
 * from `tanggalMulai` through `max(tanggalAkhir, tanggalJatuhTempo)`.
 */
export function isDateWithinRentalWindow(
  tx: Pick<Transaction, 'tanggalMulai' | 'tanggalAkhir' | 'tanggalJatuhTempo'>,
  referenceDate: string
): boolean {
  const ref = normalizeIsoDate(referenceDate);
  if (!ref) return false;
  const { start, end } = getTransactionDateRange(tx);
  if (!start || !end) return false;
  return ref >= start && ref <= end;
}

/**
 * Determines whether a `Booking` transaction must automatically become active (`Dalam Penyewaan`)
 * and its units automatically become rented (`Sedang disewa`):
 * 1. Payment has been made (DP / Sebagian / Lunas), OR
 * 2. Today has entered the rental window (`tanggalMulai <= today <= max(tanggalAkhir, tanggalJatuhTempo)`).
 */
export function shouldBookingAutoActivate(
  tx: Pick<
    Transaction,
    'statusPenyewaan' | 'totalDibayar' | 'statusPembayaran' | 'tanggalMulai' | 'tanggalAkhir' | 'tanggalJatuhTempo'
  >,
  referenceDate: string
): boolean {
  if (tx.statusPenyewaan !== 'Booking') return false;
  if (isTransactionPaidOrDp(tx)) return true;
  if (isDateWithinRentalWindow(tx, referenceDate)) return true;
  return false;
}

/**
 * Resolves the effective RentalStatus of a transaction on `referenceDate`.
 */
export function resolveEffectiveRentalStatus(
  tx: Pick<
    Transaction,
    'statusPenyewaan' | 'totalDibayar' | 'statusPembayaran' | 'tanggalMulai' | 'tanggalAkhir' | 'tanggalJatuhTempo'
  >,
  referenceDate: string
): RentalStatus {
  if (shouldBookingAutoActivate(tx, referenceDate)) {
    return 'Dalam Penyewaan';
  }
  return tx.statusPenyewaan;
}

function buildReturnedPairSet(returns: FreezerReturn[]): Set<string> {
  const set = new Set<string>();
  for (const r of returns) {
    if (r.transactionId && r.unitId) {
      set.add(`${r.transactionId}::${r.unitId}`);
    }
  }
  return set;
}

/**
 * Returns all open (non-Selesai, non-Dibatalkan, unreturned) transactions linked to a given unit.
 */
export function getOpenTransactionsForUnit(params: {
  unitId: string;
  transactions: Transaction[];
  items: TransactionUnitItem[];
  returns: FreezerReturn[];
  excludeTransactionId?: string;
}): Transaction[] {
  const { unitId, transactions, items, returns, excludeTransactionId } = params;
  const returnedPairs = buildReturnedPairSet(returns);
  const txMap = new Map<string, Transaction>();
  for (const t of transactions) {
    txMap.set(t.id, t);
  }

  const seenTxIds = new Set<string>();
  const result: Transaction[] = [];

  for (const item of items) {
    if (item.unitId !== unitId) continue;
    if (excludeTransactionId && item.transactionId === excludeTransactionId) continue;
    if (seenTxIds.has(item.transactionId)) continue;
    if (returnedPairs.has(`${item.transactionId}::${unitId}`)) continue;

    const tx = txMap.get(item.transactionId);
    if (!tx) continue;
    if (tx.statusPenyewaan === 'Selesai' || tx.statusPenyewaan === 'Dibatalkan') continue;

    seenTxIds.add(tx.id);
    result.push(tx);
  }

  return result.sort((a, b) =>
    getTransactionDateRange(a).start.localeCompare(getTransactionDateRange(b).start)
  );
}

export interface UnitRangeAvailability {
  available: boolean;
  conflictTx: Transaction | null;
  upcomingBookings: Transaction[];
  reason?: string;
}

/**
 * Checks whether a freezer unit can be rented/booked during `[reqStart, reqEnd]`.
 * - Units in Maintenance / Rusak / Hilang / Tidak Aktif are never available.
 * - Units with future/other-date Bookings remain AVAILABLE for non-overlapping dates!
 * - Overlapping active/booking transactions block double-booking on the same dates.
 */
export function getUnitAvailabilityForRange(params: {
  unit: FreezerUnit;
  reqStart: string;
  reqEnd: string;
  transactions: Transaction[];
  items: TransactionUnitItem[];
  returns: FreezerReturn[];
  excludeTransactionId?: string;
}): UnitRangeAvailability {
  const { unit, reqStart, reqEnd, transactions, items, returns, excludeTransactionId } = params;

  if (NON_RENTABLE_UNIT_STATUSES.has(unit.statusUnit)) {
    return {
      available: false,
      conflictTx: null,
      upcomingBookings: [],
      reason: unit.statusUnit,
    };
  }

  const openTxs = getOpenTransactionsForUnit({
    unitId: unit.id,
    transactions,
    items,
    returns,
    excludeTransactionId,
  });

  // If unit was manually set to Sedang disewa / Disewa without any linked open transaction, respect manual status
  if (openTxs.length === 0 && MANUAL_RENTED_STATUSES.has(unit.statusUnit)) {
    return {
      available: false,
      conflictTx: null,
      upcomingBookings: [],
      reason: unit.statusUnit,
    };
  }

  const upcomingBookings: Transaction[] = [];
  for (const tx of openTxs) {
    const range = getTransactionDateRange(tx);
    if (dateRangesOverlap(reqStart, reqEnd, range.start, range.end)) {
      return {
        available: false,
        conflictTx: tx,
        upcomingBookings: [],
        reason: `Bentrok dengan ${tx.nomorInvoice} (${range.start} s.d. ${range.end})`,
      };
    }
    upcomingBookings.push(tx);
  }

  return {
    available: true,
    conflictTx: null,
    upcomingBookings,
  };
}

/**
 * Determines the desired `statusUnit` for a single freezer unit based on ALL its open transactions
 * (including any just-saved transaction) on `referenceDate`.
 */
export function resolveUnitStatusFromTransactions(params: {
  unit: FreezerUnit;
  transactions: Transaction[];
  items: TransactionUnitItem[];
  returns: FreezerReturn[];
  referenceDate: string;
  fallbackIfNoOpenTx?: UnitStatus;
}): {
  statusUnit: UnitStatus;
  activeTx: Transaction | null;
  futureBookings: Transaction[];
} {
  const { unit, transactions, items, returns, referenceDate, fallbackIfNoOpenTx } = params;

  if (NON_RENTABLE_UNIT_STATUSES.has(unit.statusUnit)) {
    return { statusUnit: unit.statusUnit, activeTx: null, futureBookings: [] };
  }

  const openTxs = getOpenTransactionsForUnit({
    unitId: unit.id,
    transactions,
    items,
    returns,
  });

  let activeTx: Transaction | null = null;
  const futureBookings: Transaction[] = [];

  for (const tx of openTxs) {
    const effectiveStatus = resolveEffectiveRentalStatus(tx, referenceDate);
    if (effectiveStatus === 'Dalam Penyewaan') {
      if (!activeTx) activeTx = tx;
    } else if (effectiveStatus === 'Booking') {
      futureBookings.push(tx);
    }
  }

  if (activeTx) {
    return { statusUnit: 'Sedang disewa', activeTx, futureBookings };
  }

  if (futureBookings.length > 0) {
    // Future unpaid booking(s) only: unit remains Tersedia outside the booking dates!
    return { statusUnit: 'Tersedia', activeTx: null, futureBookings };
  }

  if (fallbackIfNoOpenTx) {
    return { statusUnit: fallbackIfNoOpenTx, activeTx: null, futureBookings: [] };
  }

  return { statusUnit: unit.statusUnit, activeTx: null, futureBookings: [] };
}

export interface AutoReconciliationPlan {
  transactionsToUpdate: Transaction[];
  unitsToUpdate: FreezerUnit[];
}

/**
 * Computes all automatic status transitions needed on `referenceDate`:
 * 1. Any `Booking` transaction that has payment OR whose rental period [tanggalMulai .. jatuhTempo] is active
 *    automatically upgrades to `Dalam Penyewaan`.
 * 2. Any unreturned unit linked to an active/paid transaction automatically becomes `Sedang disewa`.
 * 3. Any unit stuck in `Dipesan` whose only bookings are unpaid future bookings (outside today's date)
 *    automatically becomes `Tersedia` so it can be rented outside the reserved dates.
 */
export function computeAutoReconciliationUpdates(params: {
  transactions: Transaction[];
  items: TransactionUnitItem[];
  units: FreezerUnit[];
  returns: FreezerReturn[];
  referenceDate: string;
}): AutoReconciliationPlan {
  const { transactions, items, units, returns, referenceDate } = params;
  const ref = normalizeIsoDate(referenceDate);
  if (!ref) {
    return { transactionsToUpdate: [], unitsToUpdate: [] };
  }

  const transactionsToUpdate: Transaction[] = [];
  const effectiveTransactions: Transaction[] = transactions.map((tx) => {
    if (shouldBookingAutoActivate(tx, ref)) {
      const upgraded: Transaction = {
        ...tx,
        statusPenyewaan: 'Dalam Penyewaan',
      };
      transactionsToUpdate.push(upgraded);
      return upgraded;
    }
    return tx;
  });

  const unitsToUpdate: FreezerUnit[] = [];
  for (const unit of units) {
    if (NON_RENTABLE_UNIT_STATUSES.has(unit.statusUnit)) continue;

    const { statusUnit: desiredStatus, activeTx, futureBookings } = resolveUnitStatusFromTransactions({
      unit,
      transactions: effectiveTransactions,
      items,
      returns,
      referenceDate: ref,
    });

    if (activeTx && unit.statusUnit !== 'Sedang disewa') {
      unitsToUpdate.push({
        ...unit,
        statusUnit: 'Sedang disewa',
        lokasiUnit: activeTx.lokasiPenggunaan || unit.lokasiUnit,
        gpsLat: typeof activeTx.gpsLat === 'number' ? activeTx.gpsLat : unit.gpsLat,
        gpsLng: typeof activeTx.gpsLng === 'number' ? activeTx.gpsLng : unit.gpsLng,
      });
    } else if (!activeTx && futureBookings.length > 0 && unit.statusUnit === 'Dipesan') {
      unitsToUpdate.push({
        ...unit,
        statusUnit: desiredStatus,
      });
    }
  }

  return { transactionsToUpdate, unitsToUpdate };
}
