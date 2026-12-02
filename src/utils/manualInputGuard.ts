export interface ConfirmableFieldCandidate<K extends string = string> {
  key: K;
  label: string;
  value: string;
  confidence?: number;
}

export interface PartitionedFieldUpdates<T extends Record<string, unknown>, K extends string = string> {
  safeEmptyUpdates: Partial<T>;
  conflictCandidates: Array<ConfirmableFieldCandidate<K> & { existingValue: string }>;
}

/**
 * Separates automated field suggestions (e.g., from OCR, customer preset, or KTP copy)
 * into:
 * - `safeEmptyUpdates`: fields currently blank in `currentRecord`
 * - `conflictCandidates`: fields where the user ALREADY typed/has a different non-empty value,
 *   which MUST NOT be overwritten silently without explicit user confirmation.
 */
export function partitionAutomatedUpdates<
  T extends Record<string, unknown>,
  K extends Extract<keyof T, string>,
>(
  currentRecord: T,
  candidates: Array<ConfirmableFieldCandidate<K>>
): PartitionedFieldUpdates<T, K> {
  const safeEmptyUpdates: Partial<T> = {};
  const conflictCandidates: Array<ConfirmableFieldCandidate<K> & { existingValue: string }> = [];

  for (const cand of candidates) {
    const incoming = String(cand.value ?? '').trim();
    if (!incoming) continue;

    const currentRaw = currentRecord[cand.key];
    const currentStr = currentRaw === null || currentRaw === undefined ? '' : String(currentRaw).trim();

    if (!currentStr) {
      safeEmptyUpdates[cand.key] = incoming as T[K];
    } else if (currentStr.toLowerCase() !== incoming.toLowerCase()) {
      conflictCandidates.push({
        ...cand,
        value: incoming,
        existingValue: currentStr,
      });
    }
  }

  return { safeEmptyUpdates, conflictCandidates };
}

/**
 * Determines whether remote settings snapshot should replace local form state.
 * Never overwrites local form state while the user has unsaved manual edits.
 */
export function shouldSyncSettingsSnapshot(
  currentFormSnapshot: string,
  incomingSettingsSnapshot: string,
  lastSyncedSnapshot: string
): boolean {
  if (incomingSettingsSnapshot === lastSyncedSnapshot) return false;
  const formHasUnsavedManualEdits = currentFormSnapshot !== lastSyncedSnapshot;
  return !formHasUnsavedManualEdits;
}
