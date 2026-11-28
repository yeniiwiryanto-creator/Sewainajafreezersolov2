import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Check, ImagePlus } from 'lucide-react';

interface SignaturePadProps {
  label: string;
  value: string;
  onChange: (dataUrl: string) => void;
  height?: number;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({
  label,
  value,
  onChange,
  height = 140,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(!!value);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (value && value.startsWith('data:image/')) {
      const img = new Image();
      img.onload = () => {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setHasStroke(true);
      };
      img.src = value;
    } else {
      setHasStroke(false);
    }
  }, [value]);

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
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
    setHasStroke(true);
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
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleGalleryUpload = (file?: File) => {
    if (!file) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Fit image nicely inside canvas preserving aspect ratio with margin
        const pad = 12;
        const maxW = canvas.width - pad * 2;
        const maxH = canvas.height - pad * 2;
        const ratio = Math.min(maxW / img.width, maxH / img.height);
        const drawW = img.width * ratio;
        const drawH = img.height * ratio;
        const dx = (canvas.width - drawW) / 2;
        const dy = (canvas.height - drawH) / 2;

        ctx.drawImage(img, dx, dy, drawW, drawH);

        // Keep data URL safely below Firestore's 200KB signature field limit
        let out = canvas.toDataURL('image/png');
        if (out.length > 180000) {
          out = canvas.toDataURL('image/jpeg', 0.8);
        }
        setHasStroke(true);
        onChange(out);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };
    img.src = objectUrl;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-[#172B4D]">{label}</label>
        <div className="flex items-center gap-1.5">
          {hasStroke && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981]">
              <Check className="w-3.5 h-3.5" /> Tersimpan
            </span>
          )}
          <label className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-[#0284C7] bg-sky-50 px-2.5 py-1 text-xs font-semibold text-[#0284C7] hover:bg-sky-100 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5" />
            Galeri HP
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = '';
                handleGalleryUpload(file);
              }}
            />
          </label>
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <Eraser className="w-3.5 h-3.5" />
            Hapus
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-300 bg-white overflow-hidden touch-none">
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
      </div>
      <p className="text-[11px] text-slate-500">
        Goreskan tanda tangan dengan jari/stylus di area putih atau klik &ldquo;Galeri HP&rdquo; untuk mengunggah gambar tanda tangan.
      </p>
    </div>
  );
};
