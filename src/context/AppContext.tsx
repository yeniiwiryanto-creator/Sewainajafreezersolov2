import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from '../firebase';
import {
  ALL_COLLECTIONS,
  type AppDataState,
  type BaseEntity,
  type CollectionName,
  type CompanySettings,
  type FactoryResetScope,
  type MainTab,
  type SyncQueueItem,
} from '../types';
import {
  clearLocalCollections,
  clearSyncQueueForCollections,
  enqueueSyncItem,
  getPendingSyncQueue,
  loadAllLocalData,
} from '../services/offlineDb';
import {
  createDefaultSettings,
  deleteCollectionFromCloud,
  deleteOfflineFirst,
  flushSyncQueue,
  subscribeUserCollections,
  upsertOfflineFirst,
} from '../services/syncEngine';
import { generateId, todayIsoDate } from '../utils/format';
import { computeAutoReconciliationUpdates } from '../utils/unitBookingStatus';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}

export interface NavigationIntent {
  tab: MainTab;
  entityId?: string;
  action?: string;
}

const EMPTY_DATA: AppDataState = {
  customers: [],
  freezer_units: [],
  transactions: [],
  transaction_unit_items: [],
  payment_proofs: [],
  unit_payment_allocations: [],
  transaction_signatures: [],
  freezer_returns: [],
  quotations: [],
  photo_metadata: [],
  company_settings: [],
  migration_state: [],
  backup_metadata: [],
  backup_audit_logs: [],
};

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  data: AppDataState;
  settings: CompanySettings;
  syncStatus: SyncStatus;
  pendingSyncCount: number;
  pendingSyncItems: SyncQueueItem[];
  lastSyncedAt: string | null;
  isOnline: boolean;
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  navIntent: NavigationIntent | null;
  navigateWithIntent: (intent: NavigationIntent) => void;
  clearNavIntent: () => void;
  upsertRecord: <T extends BaseEntity>(col: CollectionName, record: T) => Promise<T>;
  deleteRecord: (col: CollectionName, id: string) => Promise<void>;
  saveSettings: (next: Partial<CompanySettings>) => Promise<void>;
  syncNow: () => Promise<void>;
  logAudit: (action: string, detail: string, status: 'SUCCESS' | 'WARNING' | 'FAILED', checksum?: string) => Promise<void>;
  factoryReset: (scope: FactoryResetScope) => Promise<void>;
  restoreFromBackup: (backupData: AppDataState) => Promise<void>;
  toasts: ToastMessage[];
  notify: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const THEME_PALETTES: Record<
  CompanySettings['themePreset'],
  { primary: string; navy: string; accent: string; bg: string }
> = {
  'blue-ocean': { primary: '#0284C7', navy: '#0A2540', accent: '#38BDF8', bg: '#060B18' },
  'emerald-mint': { primary: '#059669', navy: '#064E3B', accent: '#34D399', bg: '#051218' },
  'slate-graphite': { primary: '#334155', navy: '#0F172A', accent: '#64748B', bg: '#070B14' },
  'royal-indigo': { primary: '#4F46E5', navy: '#1E1B4B', accent: '#818CF8', bg: '#09091E' },
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [data, setData] = useState<AppDataState>(EMPTY_DATA);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [pendingSyncItems, setPendingSyncItems] = useState<SyncQueueItem[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('dashboard');
  const [navIntent, setNavIntent] = useState<NavigationIntent | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pendingSyncCount = pendingSyncItems.length;

  const notify = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    let displayText = text;
    if (typeof text === 'string' && text.trim().startsWith('{') && text.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(text) as {
          error?: string;
          errorCode?: string;
          collection?: string | null;
          operationType?: string;
          path?: string | null;
          missingKeys?: string[];
          invalidKeys?: string[];
        };
        const code = parsed.errorCode || 'firestore-error';
        const op = (parsed.operationType || 'write').toUpperCase();
        const target = parsed.path || parsed.collection || 'firestore';
        const rawMsg = parsed.error || 'Terjadi kesalahan saat menulis ke Firestore.';
        const diagParts: string[] = [];
        if (parsed.missingKeys?.length) diagParts.push(`missing: ${parsed.missingKeys.join(', ')}`);
        if (parsed.invalidKeys?.length) diagParts.push(`invalid: ${parsed.invalidKeys.join(', ')}`);
        const diagSuffix = diagParts.length > 0 ? ` (${diagParts.join(' | ')})` : '';
        displayText = `Firebase [${code}] ${op} ${target}: ${rawMsg}${diagSuffix}`;
      } catch {
        // Keep original message
      }
    }
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, text: displayText }]);
    const durationMs = type === 'error' ? 9500 : 4500;
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recordSuccessfulSync = useCallback((uid?: string | null) => {
    const nowIso = new Date().toISOString();
    setLastSyncedAt(nowIso);
    if (uid && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`sewain_last_synced_at_${uid}`, nowIso);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  const refreshQueueCount = useCallback(async () => {
    const q = await getPendingSyncQueue();
    setPendingSyncItems(q);
    return q;
  }, []);

  // Online/Offline listener + Firestore startup test
  useEffect(() => {
    testFirestoreConnection().then((res) => {
      if (!res.online) setSyncStatus('offline');
    });

    const handleOnline = () => {
      setIsOnline(true);
      if (auth.currentUser) {
        const uid = auth.currentUser.uid;
        setSyncStatus('syncing');
        flushSyncQueue(uid)
          .then(async (count) => {
            const remaining = await refreshQueueCount();
            if (remaining.length === 0) {
              setSyncStatus('synced');
              recordSuccessfulSync(uid);
            } else {
              setSyncStatus('error');
            }
            if (count > 0) notify(`${count} perubahan offline tersinkronkan ke cloud.`, 'success');
          })
          .catch(() => setSyncStatus('error'));
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [notify, refreshQueueCount, recordSuccessfulSync]);

  // Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Hydrate IndexedDB & attach real-time Firestore listeners once authenticated
  useEffect(() => {
    if (!user) {
      setData(EMPTY_DATA);
      setLastSyncedAt(null);
      setPendingSyncItems([]);
      return;
    }

    let active = true;
    setSyncStatus(navigator.onLine ? 'syncing' : 'offline');

    if (typeof window !== 'undefined') {
      try {
        const savedTs = window.localStorage.getItem(`sewain_last_synced_at_${user.uid}`);
        if (savedTs) setLastSyncedAt(savedTs);
      } catch {
        // Ignore storage errors
      }
    }

    loadAllLocalData(user.uid)
      .then((local) => {
        if (active) setData(local);
      })
      .catch((e) => console.warn('Local IndexedDB load error:', e));

    void refreshQueueCount();

    if (navigator.onLine) {
      flushSyncQueue(user.uid).then(async (flushed) => {
        if (!active) return;
        const remaining = await refreshQueueCount();
        if (flushed > 0 && remaining.length === 0) {
          recordSuccessfulSync(user.uid);
        }
      });
    }

    const unsubCloud = subscribeUserCollections(
      user.uid,
      (colName, records) => {
        if (!active) return;
        setData((prev) => ({ ...prev, [colName]: records }));
        if (navigator.onLine) {
          setSyncStatus('synced');
          recordSuccessfulSync(user.uid);
        } else {
          setSyncStatus('offline');
        }
      },
      (err) => {
        console.error('Firestore listener error:', err);
        if (active) setSyncStatus('error');
      }
    );

    return () => {
      active = false;
      unsubCloud();
    };
  }, [user, refreshQueueCount, recordSuccessfulSync]);

  const settings = useMemo<CompanySettings>(() => {
    const uid = user?.uid || 'local';
    const existing = data.company_settings.find((s) => s.id === 'default') || data.company_settings[0];
    if (!existing) return createDefaultSettings(uid);
    return {
      ...createDefaultSettings(uid),
      ...existing,
      pdfTemplate: {
        ...createDefaultSettings(uid).pdfTemplate,
        ...(existing.pdfTemplate || {}),
      },
      paymentMethods: {
        ...createDefaultSettings(uid).paymentMethods,
        ...(existing.paymentMethods || {}),
      },
      notifications: {
        ...createDefaultSettings(uid).notifications,
        ...(existing.notifications || {}),
      },
      photoCompression: {
        ...createDefaultSettings(uid).photoCompression,
        ...(existing.photoCompression || {}),
      },
    };
  }, [data.company_settings, user?.uid]);

  // Apply dynamic theme preset & background to root CSS variables
  useEffect(() => {
    const palette = THEME_PALETTES[settings.themePreset] || THEME_PALETTES['blue-ocean'];
    const root = document.documentElement;
    const rawCustomBg = (settings.customBgColor || '').trim().toLowerCase();
    const effectiveBg =
      !rawCustomBg || rawCustomBg === '#f8fafc' || rawCustomBg === '#ffffff' || rawCustomBg === '#fff'
        ? palette.bg
        : settings.customBgColor;
    root.style.setProperty('--brand-primary', palette.primary);
    root.style.setProperty('--brand-navy', palette.navy);
    root.style.setProperty('--brand-accent', palette.accent);
    root.style.setProperty('--brand-bg', effectiveBg);
    document.body.style.backgroundColor = effectiveBg;
    document.body.style.fontFamily =
      settings.fontFamily === 'System Sans'
        ? 'system-ui, -apple-system, sans-serif'
        : "'Plus Jakarta Sans', system-ui, sans-serif";
  }, [settings.themePreset, settings.customBgColor, settings.fontFamily]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      notify('Berhasil masuk dengan akun Google.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      setAuthError(msg);
      notify(msg, 'error');
    }
  }, [notify]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setActiveTab('dashboard');
    notify('Anda telah keluar dari akun.', 'info');
  }, [notify]);

  const upsertRecord = useCallback(
    async <T extends BaseEntity>(col: CollectionName, record: T): Promise<T> => {
      if (!user) throw new Error('Pengguna belum login.');
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      try {
        const saved = await upsertOfflineFirst(user.uid, col, {
          ...record,
          userId: user.uid,
        });
        setData((prev) => {
          const list = prev[col] as unknown as BaseEntity[];
          const idx = list.findIndex((i) => i.id === saved.id);
          const nextList =
            idx >= 0 ? [...list.slice(0, idx), saved, ...list.slice(idx + 1)] : [saved, ...list];
          return { ...prev, [col]: nextList };
        });
        const remaining = await refreshQueueCount();
        if (navigator.onLine) {
          setSyncStatus('synced');
          if (remaining.length === 0) {
            recordSuccessfulSync(user.uid);
          }
        } else {
          setSyncStatus('offline');
        }
        return saved;
      } catch (err) {
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        await refreshQueueCount();
        throw err;
      }
    },
    [user, refreshQueueCount, recordSuccessfulSync]
  );

  // Automatic date & payment status reconciler:
  // - Keeps future unpaid bookings' units "Tersedia" outside their booked dates
  // - Automatically switches bookings to "Dalam Penyewaan" & units to "Sedang disewa"
  //   as soon as the rental period starts (through due date) OR any payment is recorded.
  const [todayDateKey, setTodayDateKey] = useState<string>(() => todayIsoDate());
  const reconcilingRef = useRef(false);
  const lastReconcileSigRef = useRef('');

  useEffect(() => {
    const checkDate = () => {
      const next = todayIsoDate();
      setTodayDateKey((prev) => (prev === next ? prev : next));
    };
    const interval = setInterval(checkDate, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkDate();
    };
    window.addEventListener('focus', checkDate);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', checkDate);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!user || reconcilingRef.current) return;
    if (data.freezer_units.length === 0 || data.transactions.length === 0) return;

    const plan = computeAutoReconciliationUpdates({
      transactions: data.transactions,
      items: data.transaction_unit_items,
      units: data.freezer_units,
      returns: data.freezer_returns,
      referenceDate: todayDateKey,
    });

    if (plan.transactionsToUpdate.length === 0 && plan.unitsToUpdate.length === 0) {
      lastReconcileSigRef.current = '';
      return;
    }

    const sig = [
      todayDateKey,
      ...plan.transactionsToUpdate.map((t) => `tx:${t.id}:${t.statusPenyewaan}`),
      ...plan.unitsToUpdate.map((u) => `u:${u.id}:${u.statusUnit}`),
    ].join('|');

    if (lastReconcileSigRef.current === sig) return;
    lastReconcileSigRef.current = sig;
    reconcilingRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        for (const tx of plan.transactionsToUpdate) {
          if (cancelled) return;
          await upsertRecord('transactions', tx);
        }
        for (const unit of plan.unitsToUpdate) {
          if (cancelled) return;
          await upsertRecord('freezer_units', unit);
        }
      } catch (err) {
        console.warn('Auto booking/unit status reconciliation skipped:', err);
        lastReconcileSigRef.current = '';
      } finally {
        reconcilingRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    user,
    todayDateKey,
    data.transactions,
    data.transaction_unit_items,
    data.freezer_units,
    data.freezer_returns,
    upsertRecord,
  ]);

  const deleteRecord = useCallback(
    async (col: CollectionName, id: string): Promise<void> => {
      if (!user) throw new Error('Pengguna belum login.');
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      try {
        await deleteOfflineFirst(user.uid, col, id);
        setData((prev) => ({
          ...prev,
          [col]: (prev[col] as unknown as BaseEntity[]).filter((i) => i.id !== id),
        }));
        const remaining = await refreshQueueCount();
        if (navigator.onLine) {
          setSyncStatus('synced');
          if (remaining.length === 0) {
            recordSuccessfulSync(user.uid);
          }
        } else {
          setSyncStatus('offline');
        }
      } catch (err) {
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        throw err;
      }
    },
    [user, refreshQueueCount, recordSuccessfulSync]
  );

  const saveSettings = useCallback(
    async (next: Partial<CompanySettings>) => {
      if (!user) return;
      const merged: CompanySettings = {
        ...settings,
        ...next,
        id: 'default',
        userId: user.uid,
      };
      await upsertRecord('company_settings', merged);
      notify('Pengaturan berhasil disimpan.', 'success');
    },
    [user, settings, upsertRecord, notify]
  );

  const syncNow = useCallback(async () => {
    if (!user) return;
    if (!navigator.onLine) {
      setSyncStatus('offline');
      notify('Perangkat sedang offline. Data tersimpan lokal di IndexedDB.', 'warning');
      return;
    }
    setSyncStatus('syncing');
    try {
      const flushed = await flushSyncQueue(user.uid);
      const remaining = await refreshQueueCount();
      if (remaining.length === 0) {
        setSyncStatus('synced');
        recordSuccessfulSync(user.uid);
        notify(
          flushed > 0
            ? `Sinkronisasi selesai (${flushed} antrean terkirim).`
            : 'Semua data sudah sinkron dengan Firestore.',
          'success'
        );
      } else {
        setSyncStatus('error');
        notify(
          `${remaining.length} tugas masih tertunda karena kendala jaringan. Coba lagi nanti.`,
          'warning'
        );
      }
    } catch {
      setSyncStatus('error');
      notify('Gagal menyinkronkan beberapa item.', 'error');
    }
  }, [user, refreshQueueCount, recordSuccessfulSync, notify]);

  const logAudit = useCallback(
    async (
      action: string,
      detail: string,
      status: 'SUCCESS' | 'WARNING' | 'FAILED',
      checksum = ''
    ) => {
      if (!user) return;
      await upsertRecord('backup_audit_logs', {
        id: generateId('audit'),
        userId: user.uid,
        action,
        detail,
        checksum,
        status,
      });
    },
    [user, upsertRecord]
  );

  const factoryReset = useCallback(
    async (scope: FactoryResetScope) => {
      if (!user) throw new Error('Pengguna belum login.');
      const targetCollections: CollectionName[] =
        scope === 'settings'
          ? ['company_settings']
          : scope === 'customers'
            ? ['customers']
            : scope === 'units'
              ? ['freezer_units']
              : scope === 'customers_units'
                ? ['customers', 'freezer_units']
                : scope === 'transactions'
                  ? [
                      'transactions',
                      'transaction_unit_items',
                      'payment_proofs',
                      'unit_payment_allocations',
                      'transaction_signatures',
                      'freezer_returns',
                    ]
                  : ALL_COLLECTIONS.filter((c) => c !== 'backup_audit_logs');

      const scopeLabelMap: Record<FactoryResetScope, string> = {
        settings: 'Pengaturan',
        customers: 'Data Pelanggan',
        units: 'Data Unit Freezer',
        customers_units: 'Data Pelanggan & Unit',
        transactions: 'Transaksi & Pengembalian',
        all: 'Semua Data',
      };

      try {
        await clearSyncQueueForCollections(targetCollections);

        let totalDeletedCount = 0;
        for (const col of targetCollections) {
          const docs = (data[col] as unknown as BaseEntity[]) || [];
          const knownIds = docs.map((d) => d.id).filter(Boolean);
          if (navigator.onLine) {
            const deleted = await deleteCollectionFromCloud(user.uid, col, knownIds);
            totalDeletedCount += deleted;
          } else {
            const now = new Date().toISOString();
            for (const docId of knownIds) {
              await enqueueSyncItem({
                id: generateId('sync'),
                collectionName: col,
                docId,
                action: 'delete',
                createdAt: now,
              });
            }
            totalDeletedCount += knownIds.length;
          }
        }

        await clearLocalCollections(targetCollections, user.uid);
        setData((prev) => {
          const next = { ...prev };
          for (const col of targetCollections) {
            (next as unknown as Record<string, BaseEntity[]>)[col] = [];
          }
          return next;
        });

        await refreshQueueCount();
        await logAudit(
          'FACTORY_RESET',
          `Reset ${scopeLabelMap[scope]} (${totalDeletedCount} rekaman)`,
          'WARNING'
        );
        notify(
          `Factory reset (${scopeLabelMap[scope]}) berhasil dilaksanakan.`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menjalankan factory reset.';
        await logAudit('FACTORY_RESET_FAILED', `${scopeLabelMap[scope]}: ${msg}`, 'FAILED').catch(
          () => {}
        );
        notify(msg, 'error');
        throw err;
      }
    },
    [user, data, logAudit, notify, refreshQueueCount]
  );

  const restoreFromBackup = useCallback(
    async (backupData: AppDataState) => {
      if (!user) return;
      for (const col of ALL_COLLECTIONS) {
        const items = (backupData[col] || []) as unknown as BaseEntity[];
        for (const item of items) {
          await upsertOfflineFirst(user.uid, col, {
            ...item,
            id: item.id || generateId(col.slice(0, 4)),
            userId: user.uid,
          });
        }
      }
      const hydrated = await loadAllLocalData(user.uid);
      setData(hydrated);
      notify('Data berhasil dipulihkan dari arsip backup.', 'success');
    },
    [user, notify]
  );

  const navigateWithIntent = useCallback((intent: NavigationIntent) => {
    setNavIntent(intent);
    setActiveTab(intent.tab);
  }, []);

  const clearNavIntent = useCallback(() => setNavIntent(null), []);

  const value: AppContextValue = {
    user,
    authReady,
    authError,
    loginWithGoogle,
    logout,
    data,
    settings,
    syncStatus,
    pendingSyncCount,
    pendingSyncItems,
    lastSyncedAt,
    isOnline,
    activeTab,
    setActiveTab,
    navIntent,
    navigateWithIntent,
    clearNavIntent,
    upsertRecord,
    deleteRecord,
    saveSettings,
    syncNow,
    logAudit,
    factoryReset,
    restoreFromBackup,
    toasts,
    notify,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
