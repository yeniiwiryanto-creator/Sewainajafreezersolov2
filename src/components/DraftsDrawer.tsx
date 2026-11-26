import React from 'react';
import { FileClock, Trash2, ArrowRight, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { DraftType, MainTab } from '../types';

const DRAFT_TAB_MAP: Record<DraftType, MainTab> = {
  unit: 'units',
  customer: 'customers',
  transaction: 'transactions',
  return: 'returns',
  location: 'locations',
};

const DRAFT_LABEL: Record<DraftType, string> = {
  unit: 'Unit Freezer',
  customer: 'Pelanggan',
  transaction: 'Transaksi Sewa',
  return: 'Pengembalian Freezer',
  location: 'Lokasi Penggunaan',
};

export const DraftsDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { drafts, removeFormDraft, navigateWithIntent } = useApp();

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white h-full flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileClock className="w-5 h-5 text-[#0284C7]" />
            <div>
              <h2 className="text-base font-bold text-[#172B4D]">Daftar Draft Tersimpan</h2>
              <p className="text-xs text-slate-500">Auto-save lokal di IndexedDB ({drafts.length})</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Tutup daftar draft"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {drafts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
              <FileClock className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-semibold text-[#172B4D]">Belum ada draft tersimpan</p>
              <p className="mt-1 text-xs text-slate-500">
                Saat Anda mengisi form Unit, Pelanggan, Transaksi, atau Pengembalian, perubahan otomatis tersimpan sebagai draft lokal.
              </p>
            </div>
          ) : (
            drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#0284C7]">
                    {DRAFT_LABEL[d.type]} · {new Date(d.updatedAt).toLocaleString('id-ID')}
                  </div>
                  <div className="text-sm font-bold text-[#172B4D] truncate mt-0.5">{d.title}</div>
                  {d.subtitle && <div className="text-xs text-slate-500 truncate">{d.subtitle}</div>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      navigateWithIntent({
                        tab: DRAFT_TAB_MAP[d.type],
                        action: 'resume-draft',
                        draft: d,
                      });
                      onClose();
                    }}
                    className="min-h-[40px] px-3 rounded-lg bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#0369A1]"
                  >
                    Lanjutkan
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFormDraft(d.id)}
                    className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"
                    aria-label="Hapus draft"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
