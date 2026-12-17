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

  // Check if this unit is already assigned to the transaction currently being edited.
  // If so, its current "Sedang disewa" / "Disewa" status comes from THIS transaction and
  // MUST NOT block keeping, editing, removing, or re-adding this unit!
  const returnedPairs = buildReturnedPairSet(returns);
  const isOwnedByExcludedTx = Boolean(
    excludeTransactionId &&
      items.some(
        (item) =>
          item.transactionId === excludeTransactionId &&
          item.unitId === unit.id &&
          !returnedPairs.has(`${item.transactionId}::${unit.id}`)
      )
  );

  const openTxs = getOpenTransactionsForUnit({
    unitId: unit.id,
    transactions,
    items,
    returns,
    excludeTransactionId,
  });

  // If unit was manually set to Sedang disewa / Disewa without any linked open transaction
  // AND is NOT part of the transaction currently being edited, respect manual status.
  if (!isOwnedByExcludedTx && openTxs.length === 0 && MANUAL_RENTED_STATUSES.has(unit.statusUnit)) {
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

/**
 * Computes the updated FreezerUnit record after a transaction is created, edited, cancelled,
 * finished, or deleted (or after this unit is removed from an edited transaction).
 * - If another active rental occupies the unit today -> keeps `Sedang disewa` with that active tx's location/GPS.
 * - If no active rental occupies it -> restores `Tersedia`, resets location to `GUDANG SOLO` if previously rented,
 *   and clears stale rental GPS & customer metadata so deleted/finished history never lingers on maps!
 */
export function buildUnitUpdateAfterTxChange(params: {
  unit: FreezerUnit;
  remainingTransactions: Transaction[];
  remainingItems: TransactionUnitItem[];
  returns: FreezerReturn[];
  referenceDate: string;
  fallbackIfNoOpenTx?: UnitStatus;
}): FreezerUnit {
  const {
    unit,
    remainingTransactions,
    remainingItems,
    returns,
    referenceDate,
    fallbackIfNoOpenTx = 'Tersedia',
  } = params;

  if (NON_RENTABLE_UNIT_STATUSES.has(unit.statusUnit)) {
    return unit;
  }

  const resolved = resolveUnitStatusFromTransactions({
    unit,
    transactions: remainingTransactions,
    items: remainingItems,
    returns,
    referenceDate,
    fallbackIfNoOpenTx,
  });

  if (resolved.statusUnit === 'Sedang disewa' && resolved.activeTx) {
    const tx = resolved.activeTx;
    return {
      ...unit,
      statusUnit: 'Sedang disewa',
      lokasiUnit: tx.lokasiPenggunaan || unit.lokasiUnit,
      gpsLat: typeof tx.gpsLat === 'number' ? tx.gpsLat : unit.gpsLat ?? null,
      gpsLng: typeof tx.gpsLng === 'number' ? tx.gpsLng : unit.gpsLng ?? null,
      namaPelanggan: tx.customerNama || unit.namaPelanggan || '',
    };
  }

  return {
    ...unit,
    statusUnit: resolved.statusUnit,
    lokasiUnit: 'GUDANG SOLO',
    gpsLat: null,
    gpsLng: null,
    kodePelanggan: '',
    namaPelanggan: '',
  };
}

export interface ActiveRentalMapPoint {
  id: string;
  transactionId: string;
  unitId: string;
  kodeUnit: string;
  namaUnit: string;
  nomorInvoice: string;
  customerNama: string;
  lokasi: string;
  lat: number;
  lng: number;
  status: string;
}

/**
 * Builds the exact list of map pins for units currently in ACTIVE rental (`Dalam Penyewaan`).
 * Automatically excludes:
 * - Deleted transactions (no tx record in `transactions`)
 * - Finished (`Selesai`) or cancelled (`Dibatalkan`) transactions
 * - Returned units (`freezer_returns`)
 * - Unpaid future `Booking` transactions whose rental window hasn't started yet
 * - Units without valid finite GPS coordinates
 */
export function buildActiveRentalMapPoints(params: {
  transactions: Transaction[];
  items: TransactionUnitItem[];
  units: FreezerUnit[];
  customers: Array<{
    id: string;
    nama?: string;
    lokasiPenggunaanDefault?: string;
    lokasiPenggunaanLat?: number | null;
    lokasiPenggunaanLng?: number | null;
    gpsLat?: number | null;
    gpsLng?: number | null;
  }>;
  returns: FreezerReturn[];
  referenceDate: string;
}): ActiveRentalMapPoint[] {
  const { transactions, items, units, customers, returns, referenceDate } = params;
  const returnedPairs = buildReturnedPairSet(returns);
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const custMap = new Map(customers.map((c) => [c.id, c]));

  const points: ActiveRentalMapPoint[] = [];
  const seenUnitIds = new Set<string>();

  for (const tx of transactions) {
    if (tx.statusPenyewaan === 'Selesai' || tx.statusPenyewaan === 'Dibatalkan') continue;
    const effectiveStatus = resolveEffectiveRentalStatus(tx, referenceDate);
    if (effectiveStatus !== 'Dalam Penyewaan') continue;

    const cust = custMap.get(tx.customerId);
    const txItems = items.filter(
      (it) => it.transactionId === tx.id && !returnedPairs.has(`${tx.id}::${it.unitId}`)
    );

    if (txItems.length === 0) continue;

    for (const item of txItems) {
      if (seenUnitIds.has(item.unitId)) continue;
      const unit = unitMap.get(item.unitId);
      if (unit && NON_RENTABLE_UNIT_STATUSES.has(unit.statusUnit)) continue;

      const lat =
        typeof tx.gpsLat === 'number' && Number.isFinite(tx.gpsLat)
          ? tx.gpsLat
          : typeof unit?.gpsLat === 'number' && Number.isFinite(unit.gpsLat)
            ? unit.gpsLat
            : typeof cust?.lokasiPenggunaanLat === 'number' && Number.isFinite(cust.lokasiPenggunaanLat)
              ? cust.lokasiPenggunaanLat
              : typeof cust?.gpsLat === 'number' && Number.isFinite(cust.gpsLat)
                ? cust.gpsLat
                : null;

      const lng =
        typeof tx.gpsLng === 'number' && Number.isFinite(tx.gpsLng)
          ? tx.gpsLng
          : typeof unit?.gpsLng === 'number' && Number.isFinite(unit.gpsLng)
            ? unit.gpsLng
            : typeof cust?.lokasiPenggunaanLng === 'number' && Number.isFinite(cust.lokasiPenggunaanLng)
              ? cust.lokasiPenggunaanLng
              : typeof cust?.gpsLng === 'number' && Number.isFinite(cust.gpsLng)
                ? cust.gpsLng
                : null;

      if (lat === null || lng === null) continue;

      seenUnitIds.add(item.unitId);
      points.push({
        id: `${tx.id}_${item.unitId}`,
        transactionId: tx.id,
        unitId: item.unitId,
        kodeUnit: unit?.kodeUnit || item.kodeUnit,
        namaUnit: unit?.namaUnit || item.namaUnit,
        nomorInvoice: tx.nomorInvoice,
        customerNama: tx.customerNama || cust?.nama || '',
        lokasi: tx.lokasiPenggunaan || unit?.lokasiUnit || cust?.lokasiPenggunaanDefault || 'Solo Raya',
        lat,
        lng,
        status: 'Sedang disewa',
      });
    }
  }

  return points;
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

export interface RentalEndScheduleGroups {
  today: Transaction[];
  soon: Transaction[];
  overdue: Transaction[];
}

function diffCalendarDays(targetIso: string, referenceIso: string): number {
  const tNorm = normalizeIsoDate(targetIso);
  const rNorm = normalizeIsoDate(referenceIso);
  if (!tNorm || !rNorm) return Number.NaN;
  const [ty, tm, td] = tNorm.split('-').map(Number);
  const [ry, rm, rd] = rNorm.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetMs - refMs) / (1000 * 60 * 60 * 24));
}

/**
 * Computes "Jadwal Akhir Sewa & Pengingat" strictly from `tanggalAkhir` (end of rental period),
 * NEVER from `tanggalJatuhTempo` (payment due date).
 * - Excludes finished (`Selesai`), cancelled (`Dibatalkan`), and fully-returned transactions.
 * - `today`: rental ends today (`tanggalAkhir === referenceDate`).
 * - `soon`: upcoming rental end dates (`tanggalAkhir > referenceDate`), sorted nearest-first
 *   (e.g., H-1, H-2, H-3, ...), so newly created transactions' nearest rental end dates are always captured.
 * - `overdue`: rental end date already passed (`tanggalAkhir < referenceDate`) while still active/unreturned,
 *   sorted by oldest/most-overdue first.
 */
export function computeRentalEndSchedules(params: {
  transactions: Transaction[];
  items: TransactionUnitItem[];
  returns: FreezerReturn[];
  referenceDate: string;
}): RentalEndScheduleGroups {
  const { transactions, items, returns, referenceDate } = params;
  const ref = normalizeIsoDate(referenceDate);
  if (!ref) {
    return { today: [], soon: [], overdue: [] };
  }

  const returnedPairs = buildReturnedPairSet(returns);

  const activeWithEndDate: Array<{ tx: Transaction; delta: number; endIso: string }> = [];

  for (const tx of transactions) {
    if (tx.statusPenyewaan === 'Selesai' || tx.statusPenyewaan === 'Dibatalkan') continue;

    // Exclude transactions where all linked units have already been returned
    const txItems = items.filter((it) => it.transactionId === tx.id);
    if (
      txItems.length > 0 &&
      txItems.every((it) => returnedPairs.has(`${tx.id}::${it.unitId}`))
    ) {
      continue;
    }

    const endIso = normalizeIsoDate(tx.tanggalAkhir);
    if (!endIso) continue;

    const delta = diffCalendarDays(endIso, ref);
    if (!Number.isFinite(delta)) continue;

    activeWithEndDate.push({ tx, delta, endIso });
  }

  const today = activeWithEndDate
    .filter((entry) => entry.delta === 0)
    .sort((a, b) => a.tx.nomorInvoice.localeCompare(b.tx.nomorInvoice))
    .map((entry) => entry.tx);

  const soon = activeWithEndDate
    .filter((entry) => entry.delta > 0)
    .sort((a, b) => a.delta - b.delta || a.tx.nomorInvoice.localeCompare(b.tx.nomorInvoice))
    .map((entry) => entry.tx);

  const overdue = activeWithEndDate
    .filter((entry) => entry.delta < 0)
    .sort((a, b) => a.delta - b.delta || a.tx.nomorInvoice.localeCompare(b.tx.nomorInvoice))
    .map((entry) => entry.tx);

  return { today, soon, overdue };
}
