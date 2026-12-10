import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  CloudOff,
  RefreshCw,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { CollectionName, SyncQueueItem } from '../types';
import type { SyncStatus } from '../context/AppContext';

interface SyncStatusPopoverProps {
  isOnline: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  pendingSyncItems: SyncQueueItem[];
  onSyncNow: () => Promise<void> | void;
}

const COLLECTION_LABELS: Record<CollectionName, string> = {
  customers: 'Pelanggan',
  freezer_units: 'Unit Freezer',
  transactions: 'Transaksi Sewa',
  transaction_unit_items: 'Item Unit Transaksi',
  payment_proofs: 'Bukti Pembayaran',
  unit_payment_allocations: 'Alokasi Pembayaran',
  transaction_signatures: 'Tanda Tangan',
  freezer_returns: 'Pengembalian Unit',
  quotations: 'Quotation / Penawaran',
  photo_metadata: 'Metadata Foto',
  company_settings: 'Pengaturan Perusahaan',
  migration_state: 'Status Migrasi',
  backup_metadata: 'Metadata Backup',
  backup_audit_logs: 'Log Audit',
};

function formatFullTimestamp(iso: string | null): string {
  if (!iso) return 'Belum pernah tersinkronisasi';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Belum pernah tersinkronisasi';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(dt);
}

function formatShortTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(dt);
}

function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - dt.getTime()) / 1000));
  if (diffSec < 10) return 'baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} hari lalu`;
}

function describePendingItem(item: SyncQueueItem): string {
  const p = item.payload as Record<string, unknown> | undefined;
  if (p) {
    const candidates = [
      p.namaLengkap,
      p.kodePelanggan,
      p.kodeUnit && p.namaUnit ? `${String(p.kodeUnit)} · ${String(p.namaUnit)}` : p.kodeUnit || p.namaUnit,
      p.nomorKontrak,
      p.nomorQuotation,
      p.nomorPengembalian,
      p.customerNama,
      p.companyName,
      p.fileName,
      p.action,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim().length > 0) {
        return c.trim();
      }
    }
  }
  return item.docId;
}

export const SyncStatusPopover: React.FC<SyncStatusPopoverProps> = ({
  isOnline,
  syncStatus,
  lastSyncedAt,
  pendingSyncItems,
  onSyncNow,
}) => {
  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => setNowMs(Date.now()), 15000);

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const pendingCount = pendingSyncItems.length;

  const statusMeta = useMemo(() => {
    if (!isOnline || syncStatus === 'offline') {
      return {
        label: pendingCount > 0 ? `Offline · ${pendingCount} tertunda` : 'Offline (Lokal)',
        panelTitle: 'Mode Offline (Penyimpanan Lokal)',
        dotClass: 'bg-[#F59E0B]',
        icon: <CloudOff className="w-3 h-3 text-[#F59E0B] shrink-0" />,
      };
    }
    if (syncStatus === 'syncing') {
      return {
        label: 'Menyinkronkan...',
        panelTitle: 'Sedang Menyinkronkan ke Cloud',
        dotClass: 'bg-[#38BDF8] animate-pulse',
        icon: <RefreshCw className="w-3 h-3 animate-spin text-[#38BDF8] shrink-0" />,
      };
    }
    if (syncStatus === 'error') {
      return {
        label: pendingCount > 0 ? `Sync Tertunda (${pendingCount})` : 'Sync Bermasalah',
        panelTitle: 'Sinkronisasi Memerlukan Perhatian',
        dotClass: 'bg-[#EF4444]',
        icon: <AlertCircle className="w-3 h-3 text-[#F87171] shrink-0" />,
      };
    }
    if (pendingCount > 0) {
      return {
        label: `Cloud Sync · ${pendingCount} tertunda`,
        panelTitle: 'Menunggu Sinkronisasi ke Cloud',
        dotClass: 'bg-[#F59E0B]',
        icon: <UploadCloud className="w-3 h-3 text-[#F59E0B] shrink-0" />,
      };
    }
    return {
      label: 'Cloud Sync Aktif',
      panelTitle: 'Tersinkronisasi dengan Cloud',
      dotClass: 'bg-[#10B981]',
      icon: <Cloud className="w-3 h-3 text-[#10B981] shrink-0" />,
    };
  }, [isOnline, syncStatus, pendingCount]);

  const tooltipText = `Sinkronisasi terakhir: ${formatFullTimestamp(lastSyncedAt)} · Antrean tertunda: ${pendingCount}`;
  const relativeText = formatRelativeTime(lastSyncedAt, nowMs);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={tooltipText}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="text-[11px] text-sky-200 hover:text-white inline-flex items-center gap-1 leading-tight rounded px-1 -mx-1 py-0.5 hover:bg-white/10 transition-colors cursor-pointer max-w-full"
      >
        {statusMeta.icon}
        <span className="truncate">{statusMeta.label}</span>
        <ChevronDown
          className={`w-3 h-3 text-sky-300/80 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Detail Status Sinkronisasi"
          className="absolute left-0 mt-2 w-[290px] sm:w-[340px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#0B152C]/98 backdrop-blur-xl text-[#F8FAFC] border border-sky-400/30 shadow-[0_18px_48px_rgba(0,0,0,0.65)] z-50 overflow-hidden"
        >
          {/* Status & Last Sync Timestamp */}
          <div className="p-3.5 bg-[#091226] border-b border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusMeta.dotClass}`} />
                <span className="text-xs font-bold text-white truncate">
                  {statusMeta.panelTitle}
                </span>
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
                {isOnline ? 'Online' : 'Offline'}
              </span>
            </div>

            <div className="flex items-start gap-2 text-[11px] text-slate-300">
              <Clock className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Sinkronisasi Berhasil Terakhir
                </div>
                <div className="font-semibold text-white tabular-nums">
                  {formatFullTimestamp(lastSyncedAt)}
                </div>
                {relativeText && (
                  <div className="text-[10px] text-slate-400">({relativeText})</div>
                )}
              </div>
            </div>
          </div>

          {/* Pending Synchronization Tasks */}
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-sky-100">
                Tugas Sinkronisasi Tertunda
              </span>
              <span
                className={`text-[11px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded ${
                  pendingCount > 0
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {pendingCount}
              </span>
            </div>

            {pendingCount === 0 ? (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-2 text-[11px] text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Semua data sudah sinkron. Tidak ada antrean tertunda.</span>
              </div>
            ) : (
              <ul className="max-h-56 overflow-y-auto divide-y divide-white/10 border border-white/10 rounded-lg bg-[#081022]">
                {pendingSyncItems.map((item) => {
                  const isDelete = item.action === 'delete';
                  const colLabel = COLLECTION_LABELS[item.collectionName] || item.collectionName;
                  const targetLabel = describePendingItem(item);
                  return (
                    <li
                      key={item.id}
                      className="px-2.5 py-2 flex items-start gap-2 text-[11px] hover:bg-white/[0.04]"
                    >
                      {isDelete ? (
                        <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      ) : (
                        <UploadCloud className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold text-white truncate">
                            {isDelete ? 'Hapus' : 'Simpan'} {colLabel}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                            {formatShortTime(item.createdAt)}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate" title={targetLabel}>
                          {targetLabel}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Action Footer */}
          <div className="px-3.5 py-2.5 bg-[#091226] border-t border-white/10 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                void onSyncNow();
              }}
              disabled={!isOnline || syncStatus === 'syncing'}
              className="min-h-[34px] px-3 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-500 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              {syncStatus === 'syncing' ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
