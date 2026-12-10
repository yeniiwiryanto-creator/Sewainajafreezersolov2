import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Check, ImagePlus, Loader2, Sparkles } from 'lucide-react';
import {
  removeSignatureBackgroundFromDataUrl,
  removeSignatureBackgroundFromFile,
} from '../utils/signatureBgRemove';

interface SignaturePadProps {
  label: string;
  value: string;
  onChange: (dataUrl: string) => void;
  height?: number;
}

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundColor: '#FFFFFF',
  backgroundImage:
    'linear-gradient(45deg, #F1F5F9 25%, transparent 25%), linear-gradient(-45deg, #F1F5F9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #F1F5F9 75%), linear-gradient(-45deg, transparent 75%, #F1F5F9 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
};

export const SignaturePad: React.FC<SignaturePadProps> = ({
  label,
  value,
  onChange,
  height = 140,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(!!value);
  const [processingBg, setProcessingBg] = useState(false);
  const [bgStatus, setBgStatus] = useState<string>('');
  const lastAutoCleanedRef = useRef<string>('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Keep canvas strictly transparent (no white rectangle fill)
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (value && value.startsWith('data:image/')) {
      let cancelled = false;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // Preserve aspect ratio centered inside transparent canvas
        const pad = 10;
        const maxW = canvas.width - pad * 2;
        const maxH = canvas.height - pad * 2;
        const ratio = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        const dx = (canvas.width - drawW) / 2;
        const dy = (canvas.height - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);
        setHasStroke(true);

        // Automatically strip opaque white backgrounds from legacy saved signatures
        if (lastAutoCleanedRef.current !== value) {
          lastAutoCleanedRef.current = value;
          void removeSignatureBackgroundFromDataUrl(value).then((cleaned) => {
            if (!cancelled && cleaned && cleaned !== value) {
              lastAutoCleanedRef.current = cleaned;
              setBgStatus('Background putih dihapus otomatis');
              onChange(cleaned);
            }
          });
        }
      };
      img.src = value;
      return () => {
        cancelled = true;
      };
    } else {
      setHasStroke(false);
      setBgStatus('');
    }
  }, [value, onChange]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.strokeStyle = '#0A2540';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
    setHasStroke(true);
    setBgStatus('Transparan (PNG)');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    setDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const png = canvas.toDataURL('image/png');
      lastAutoCleanedRef.current = png;
      onChange(png);
    }
  };

  const handleGalleryUpload = async (file?: File) => {
    if (!file) return;
    setProcessingBg(true);
    setBgStatus('Menghapus background otomatis...');
    try {
      const transparentPng = await removeSignatureBackgroundFromFile(file);
      lastAutoCleanedRef.current = transparentPng;
      setHasStroke(true);
      setBgStatus('Background dihapus otomatis (Transparan PNG)');
      onChange(transparentPng);
    } catch {
      setBgStatus('Gagal memproses gambar tanda tangan.');
    } finally {
      setProcessingBg(false);
    }
  };

  const handleManualRemoveBg = async () => {
    if (!value) return;
    setProcessingBg(true);
    setBgStatus('Membersihkan background...');
    try {
      const transparentPng = await removeSignatureBackgroundFromDataUrl(value, { force: true });
      lastAutoCleanedRef.current = transparentPng;
      setBgStatus('Background bersih (Transparan PNG)');
      onChange(transparentPng);
    } finally {
      setProcessingBg(false);
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    lastAutoCleanedRef.current = '';
    setHasStroke(false);
    setBgStatus('');
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-sky-100">{label}</label>
        <div className="flex flex-wrap items-center gap-1.5">
          {hasStroke && !processingBg && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
              <Check className="w-3.5 h-3.5" /> Transparan
            </span>
          )}
          <label className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer">
            {processingBg ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImagePlus className="w-3.5 h-3.5" />
            )}
            {processingBg ? 'Hapus BG...' : 'Galeri HP'}
            <input
              type="file"
              accept="image/*"
              disabled={processingBg}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = '';
                void handleGalleryUpload(file);
              }}
            />
          </label>
          {hasStroke && (
            <button
              type="button"
              disabled={processingBg}
              onClick={() => void handleManualRemoveBg()}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
              title="Hapus background putih tanda tangan agar transparan di PDF"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Hapus BG
            </button>
          )}
          <button
            type="button"
            disabled={processingBg}
            onClick={handleClear}
            className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-white/10 disabled:opacity-50"
          >
            <Eraser className="w-3.5 h-3.5" />
            Hapus
          </button>
        </div>
      </div>

      <div
        className="relative rounded-xl border border-sky-400/35 overflow-hidden touch-none shadow-inner"
        style={CHECKERBOARD_STYLE}
      >
        <canvas
          ref={canvasRef}
          width={520}
          height={Math.round(height * 1.4)}
          style={{ height: `${height}px` }}
          className="w-full block cursor-crosshair touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {processingBg && (
          <div className="absolute inset-0 bg-[#0B152C]/80 flex items-center justify-center gap-2 text-xs font-semibold text-cyan-300">
            <Loader2 className="w-4 h-4 animate-spin" />
            Menghapus background tanda tangan...
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-400">
        {bgStatus
          ? `${bgStatus} · Siap ditempel ke PDF tanpa latar putih.`
          : 'Goreskan tanda tangan atau unggah dari "Galeri HP" — background putih otomatis dihapus (PNG transparan) agar rapi di PDF.'}
      </p>
    </div>
  );
};
