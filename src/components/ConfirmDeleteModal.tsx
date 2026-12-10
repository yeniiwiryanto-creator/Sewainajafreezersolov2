import React, { useEffect } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';

interface ConfirmDeleteModalProps {
  open: boolean;
  title: string;
  itemLabel: string;
  description?: string;
  warningNote?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  open,
  title,
  itemLabel,
  description,
  warningNote,
  loading = false,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!open || loading) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!loading) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full sm:max-w-md bg-[#0B152C] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Tutup dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:bg-white/10 hover:text-white flex items-center justify-center disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-sm text-slate-300">
          <div className="rounded-xl bg-[#091226] border border-sky-400/20 px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Data yang akan dihapus
            </p>
            <p className="text-sm font-bold text-white mt-0.5 break-words">{itemLabel}</p>
          </div>

          {description && <p className="text-xs text-slate-300 leading-relaxed">{description}</p>}

          {warningNote && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 leading-relaxed">
              {warningNote}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 bg-[#081022] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/[0.06] text-sm font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className="min-h-[44px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-rose-500 shadow-[0_0_16px_rgba(244,63,94,0.35)] disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Menghapus...
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4" />
                Ya, Hapus
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
