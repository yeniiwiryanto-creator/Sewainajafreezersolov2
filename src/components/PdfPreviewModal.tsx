import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPreviewResult } from '../utils/pdfGenerator';
import {
  createPdfBlobUrl,
  openBlobUrlInNewTab,
  printPdfBlobViaHiddenIframe,
} from '../utils/pdfAutoOpen';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface PdfPreviewDoc {
  title: string;
  fileName?: string;
  data?: Uint8Array;
  blobUrl?: string;
  /** Deferred generator so the A4 loading skeleton & progress bar render immediately before jsPDF builds the PDF. */
  generate?: () => PdfPreviewResult | Promise<PdfPreviewResult>;
  /** When true, also attempts to open the generated Blob URL in a new browser tab automatically. */
  autoOpenNewTab?: boolean;
}

interface RenderedPage {
  pageNumber: number;
  imageUrl: string;
  width: number;
  height: number;
}

interface PdfPreviewModalProps {
  doc: PdfPreviewDoc | null;
  onClose: () => void;
}

const ZOOM_STEPS = [75, 100, 125, 150, 200];

const A4PageSkeleton: React.FC<{ pageLabel: string; statusText: string; progress: number }> = ({
  pageLabel,
  statusText,
  progress,
}) => (
  <div className="w-full max-w-[760px] bg-white rounded-lg shadow-md ring-1 ring-slate-300/80 overflow-hidden">
    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500">
      <span className="font-medium inline-flex items-center gap-1.5">
        <Loader2 className="w-3 h-3 animate-spin text-[#0284C7]" />
        {pageLabel}
      </span>
      <span className="font-mono text-[10px] font-semibold text-[#0284C7]">{progress}%</span>
    </div>

    <div className="p-5 sm:p-8 space-y-6 animate-pulse">
      {/* Letterhead skeleton */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-slate-200 shrink-0" />
          <div className="space-y-2">
            <div className="h-4 w-40 sm:w-52 rounded bg-slate-200" />
            <div className="h-2.5 w-32 sm:w-44 rounded bg-slate-100" />
            <div className="h-2.5 w-24 sm:w-36 rounded bg-slate-100" />
          </div>
        </div>
        <div className="space-y-2 text-right">
          <div className="h-5 w-24 rounded bg-sky-100 ml-auto" />
          <div className="h-2.5 w-28 rounded bg-slate-100 ml-auto" />
        </div>
      </div>

      {/* Customer & invoice info skeleton */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="h-2.5 w-20 rounded bg-slate-200" />
          <div className="h-3.5 w-36 rounded bg-slate-200" />
          <div className="h-2.5 w-44 rounded bg-slate-100" />
          <div className="h-2.5 w-32 rounded bg-slate-100" />
        </div>
        <div className="space-y-2">
          <div className="h-2.5 w-20 rounded bg-slate-200" />
          <div className="h-3.5 w-32 rounded bg-slate-200" />
          <div className="h-2.5 w-40 rounded bg-slate-100" />
          <div className="h-2.5 w-28 rounded bg-slate-100" />
        </div>
      </div>

      {/* Itemized table skeleton */}
      <div className="rounded-lg border border-slate-200 overflow-hidden">
        <div className="h-8 bg-slate-200/80" />
        <div className="divide-y divide-slate-100">
          {[1, 2, 3].map((row) => (
            <div key={row} className="px-3 py-3 flex items-center justify-between gap-3">
              <div className="h-3 w-2/5 rounded bg-slate-100" />
              <div className="h-3 w-1/5 rounded bg-slate-100" />
              <div className="h-3 w-1/5 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      </div>

      {/* Summary & status callout */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200/70 text-xs font-medium text-[#0284C7] not-italic animate-none">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{statusText}</span>
        </div>
        <div className="w-full sm:w-48 space-y-2 ml-auto">
          <div className="h-3 w-full rounded bg-slate-100" />
          <div className="h-3 w-4/5 rounded bg-slate-100 ml-auto" />
          <div className="h-5 w-full rounded bg-slate-200" />
        </div>
      </div>

      {/* Dual signature blocks skeleton */}
      <div className="grid grid-cols-2 gap-6 pt-4 border-t border-slate-100">
        <div className="space-y-3 flex flex-col items-center">
          <div className="h-2.5 w-24 rounded bg-slate-200" />
          <div className="h-14 w-32 rounded-lg bg-slate-100" />
          <div className="h-2.5 w-28 rounded bg-slate-200" />
        </div>
        <div className="space-y-3 flex flex-col items-center">
          <div className="h-2.5 w-24 rounded bg-slate-200" />
          <div className="h-14 w-32 rounded-lg bg-slate-100" />
          <div className="h-2.5 w-28 rounded bg-slate-200" />
        </div>
      </div>
    </div>
  </div>
);

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({ doc, onClose }) => {
  const [resolvedTitle, setResolvedTitle] = useState<string>('');
  const [resolvedFileName, setResolvedFileName] = useState<string>('dokumen.pdf');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'native'>('canvas');
  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('Menyiapkan dokumen PDF...');
  const [hasBytes, setHasBytes] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [sharing, setSharing] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);
  const rawBytesRef = useRef<Uint8Array | null>(null);
  const createdImageUrlsRef = useRef<string[]>([]);
  const managedBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const cleanupResources = () => {
      createdImageUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      createdImageUrlsRef.current = [];
      if (managedBlobUrlRef.current) {
        URL.revokeObjectURL(managedBlobUrlRef.current);
        managedBlobUrlRef.current = null;
      }
    };

    if (!doc) {
      cleanupResources();
      setResolvedTitle('');
      setResolvedFileName('dokumen.pdf');
      setPdfBlobUrl(null);
      setViewMode('canvas');
      setPages([]);
      setTotalPages(0);
      setError(null);
      setLoading(false);
      setProgress(0);
      setHasBytes(false);
      rawBytesRef.current = null;
      return;
    }

    let cancelled = false;
    setResolvedTitle(doc.title);
    setResolvedFileName(doc.fileName || 'dokumen.pdf');
    setPdfBlobUrl(null);
    setViewMode('canvas');
    setLoading(true);
    setError(null);
    setPages([]);
    setTotalPages(0);
    setHasBytes(false);
    setZoomPercent(100);
    setProgress(12);
    setStatusMessage('Menyusun dokumen PDF A4...');

    const yieldToBrowserPaint = () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 28);
        });
      });

    const renderAllPages = async () => {
      try {
        // Yield once so the A4 skeleton & progress bar paint immediately before synchronous jsPDF work
        await yieldToBrowserPaint();
        if (cancelled) return;

        let sourceBytes: Uint8Array;
        if (doc.generate) {
          setProgress(22);
          setStatusMessage('Menyusun tata letak, foto & tanda tangan PDF...');
          await yieldToBrowserPaint();
          if (cancelled) return;

          const generated = await doc.generate();
          if (cancelled) return;
          setResolvedTitle(generated.title);
          setResolvedFileName(generated.fileName);
          sourceBytes = generated.data.slice();
        } else if (doc.data && doc.data.byteLength > 0) {
          sourceBytes = doc.data.slice();
        } else if (doc.blobUrl) {
          setProgress(25);
          setStatusMessage('Mengambil data dokumen PDF...');
          const resp = await fetch(doc.blobUrl);
          if (!resp.ok) throw new Error('Gagal membaca berkas pratinjau PDF.');
          sourceBytes = new Uint8Array(await resp.arrayBuffer());
        } else {
          throw new Error('Data dokumen PDF kosong.');
        }

        if (cancelled) return;
        rawBytesRef.current = sourceBytes.slice();

        // Create managed Blob URL for new-tab auto-open, native iframe view, and hidden-iframe print
        const nextBlobUrl = createPdfBlobUrl(sourceBytes);
        managedBlobUrlRef.current = nextBlobUrl;
        setPdfBlobUrl(nextBlobUrl);
        setHasBytes(true);

        if (doc.autoOpenNewTab) {
          openBlobUrlInNewTab(nextBlobUrl);
        }

        setProgress(40);
        setStatusMessage('Memuat struktur halaman PDF...');

        const loadingTask = pdfjsLib.getDocument({
          data: sourceBytes.slice(),
          useSystemFonts: true,
        });

        const pdf = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        setTotalPages(pdf.numPages);
        setProgress(48);

        // Render at high resolution so A4 text & tables stay razor-sharp on mobile Retina screens
        const dpr = Math.min(window.devicePixelRatio || 1.5, 2.25);
        const renderScale = Math.max(1.8, dpr * 1.15);
        const rendered: RenderedPage[] = [];

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
          if (cancelled) break;
          setStatusMessage(`Merender halaman ${pageNum} dari ${pdf.numPages}...`);

          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale: renderScale });

          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) throw new Error('Canvas tidak didukung di browser ini.');

          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);

          // White paper background
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvasContext: ctx,
            viewport,
            canvas,
          }).promise;

          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/png')
          );

          if (cancelled) break;

          const imageUrl = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
          if (blob) {
            createdImageUrlsRef.current.push(imageUrl);
          }

          rendered.push({
            pageNumber: pageNum,
            imageUrl,
            width: viewport.width,
            height: viewport.height,
          });

          const nextPercent = Math.min(98, 48 + Math.round((pageNum / pdf.numPages) * 50));
          setProgress(nextPercent);

          // Stream each rendered page immediately so page 1 appears right away
          setPages([...rendered]);

          // Release canvas memory
          canvas.width = 0;
          canvas.height = 0;
        }

        await loadingTask.destroy();
        if (!cancelled) {
          setProgress(100);
          setStatusMessage('Dokumen siap ditampilkan');
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : 'Gagal menampilkan pratinjau dokumen PDF.';
          setError(message);
          setLoading(false);
        }
      }
    };

    renderAllPages();

    return () => {
      cancelled = true;
      cleanupResources();
    };
  }, [doc]);

  // Close on Escape key
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  const activeTitle = resolvedTitle || doc.title;
  const activeFileName = resolvedFileName || doc.fileName || 'dokumen.pdf';

  const handleDownload = () => {
    if (pdfBlobUrl) {
      const a = document.createElement('a');
      a.href = pdfBlobUrl;
      a.download = activeFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    const bytes = rawBytesRef.current || doc.data;
    if (!bytes) return;
    const url = createPdfBlobUrl(bytes);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handlePrintHiddenIframe = async () => {
    if (!pdfBlobUrl) return;
    setPrinting(true);
    try {
      const printed = await printPdfBlobViaHiddenIframe(pdfBlobUrl);
      if (!printed) {
        // Fallback for browsers that disallow printing embedded PDF blobs
        openBlobUrlInNewTab(pdfBlobUrl);
      }
    } finally {
      setPrinting(false);
    }
  };

  const canWebShareFile = () => {
    if (typeof navigator === 'undefined' || !navigator.share || !navigator.canShare) return false;
    try {
      const testFile = new File(['pdf'], activeFileName, { type: 'application/pdf' });
      return navigator.canShare({ files: [testFile] });
    } catch {
      return false;
    }
  };

  const handleShare = async () => {
    const bytes = rawBytesRef.current || doc.data;
    if (!bytes || !navigator.share) return;
    setSharing(true);
    try {
      const file = new File([bytes.slice().buffer], activeFileName, { type: 'application/pdf' });
      await navigator.share({
        title: activeTitle,
        files: [file],
      });
    } catch {
      // User dismissed share sheet
    } finally {
      setSharing(false);
    }
  };

  const handleZoomIn = () => {
    const next = ZOOM_STEPS.find((z) => z > zoomPercent);
    if (next) setZoomPercent(next);
  };

  const handleZoomOut = () => {
    const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoomPercent);
    if (prev) setZoomPercent(prev);
  };

  const showShareBtn = canWebShareFile();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={activeTitle}
    >
      <div
        className="w-full max-w-4xl h-[92vh] sm:h-[88vh] bg-[#0B152C] text-[#F8FAFC] border border-sky-400/30 rounded-2xl overflow-hidden flex flex-col shadow-[0_24px_70px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-white/10 bg-[#081022] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 text-cyan-300 flex items-center justify-center shrink-0">
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-white truncate">{activeTitle}</h3>
              <p className="text-[11px] text-slate-400 truncate">
                {loading
                  ? `${statusMessage} (${progress}%)`
                  : totalPages > 0
                  ? `A4 · ${totalPages} halaman · Blob Preview Siap`
                  : 'Dokumen PDF (A4)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* View Mode Toggle: Universal Canvas vs Browser Blob Frame */}
            {pdfBlobUrl && (
              <div className="hidden sm:flex items-center rounded-lg border border-white/15 bg-white/[0.05] p-0.5 mr-1">
                <button
                  type="button"
                  onClick={() => setViewMode('canvas')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    viewMode === 'canvas'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Halaman A4
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('native')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    viewMode === 'native'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Browser PDF
                </button>
              </div>
            )}

            {viewMode === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={zoomPercent <= ZOOM_STEPS[0] || pages.length === 0}
                  aria-label="Perkecil"
                  className="min-h-[38px] min-w-[38px] rounded-lg border border-white/15 bg-white/[0.05] text-slate-200 flex items-center justify-center hover:bg-white/10 disabled:opacity-40"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPercent(100)}
                  disabled={pages.length === 0}
                  aria-label="Reset zoom"
                  className="min-h-[38px] px-2 rounded-lg border border-white/15 bg-white/[0.05] text-[11px] font-mono font-semibold text-white hover:bg-white/10 disabled:opacity-40"
                >
                  {zoomPercent}%
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={zoomPercent >= ZOOM_STEPS[ZOOM_STEPS.length - 1] || pages.length === 0}
                  aria-label="Perbesar"
                  className="min-h-[38px] min-w-[38px] rounded-lg border border-white/15 bg-white/[0.05] text-slate-200 flex items-center justify-center hover:bg-white/10 disabled:opacity-40"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau"
              className="min-h-[40px] min-w-[40px] ml-1 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Determinate Progress Bar while generating/rendering */}
        {loading && !error && (
          <div
            className="w-full h-1.5 bg-white/10 overflow-hidden shrink-0"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full bg-gradient-to-r from-sky-500 via-cyan-300 to-sky-500 transition-all duration-300 ease-out"
              style={{ width: `${Math.max(8, progress)}%` }}
            />
          </div>
        )}

        {/* Scrollable Rendered Pages Viewport or Native Browser Blob Frame */}
        {viewMode === 'native' && pdfBlobUrl ? (
          <div className="flex-1 flex flex-col bg-[#060B18] min-h-0">
            <iframe
              src={pdfBlobUrl}
              title={activeTitle}
              className="w-full flex-1 border-0 bg-white"
            />
          </div>
        ) : (
          <div className="flex-1 overflow-auto bg-[#060B18] p-3 sm:p-5">
            {error ? (
              <div className="max-w-md mx-auto my-8 rounded-2xl bg-[#0D1A35] border border-rose-400/35 p-5 text-center space-y-3 shadow-lg">
                <div className="w-11 h-11 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">Gagal Merender Pratinjau PDF</p>
                  <p className="text-xs text-slate-300">{error}</p>
                </div>
                {hasBytes && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {pdfBlobUrl && (
                      <a
                        href={pdfBlobUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/[0.06] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Buka di Tab Baru
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="min-h-[42px] px-4 rounded-xl bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" />
                      Unduh File PDF
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 min-h-full">
                {pages.map((page) => (
                  <div
                    key={page.pageNumber}
                    className="bg-white rounded-lg shadow-xl ring-1 ring-sky-400/25 overflow-hidden transition-[width] duration-150"
                    style={{
                      width: zoomPercent === 100 ? '100%' : `${zoomPercent}%`,
                      maxWidth: zoomPercent === 100 ? '760px' : `${Math.round(7.6 * zoomPercent)}px`,
                    }}
                  >
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-medium">
                        Halaman {page.pageNumber}
                        {totalPages > 0 ? ` dari ${totalPages}` : ''}
                      </span>
                      <span className="font-mono text-[10px]">A4</span>
                    </div>
                    <img
                      src={page.imageUrl}
                      alt={`${activeTitle} - Halaman ${page.pageNumber}`}
                      className="w-full h-auto block select-none"
                      draggable={false}
                    />
                  </div>
                ))}

                {loading && (
                  <A4PageSkeleton
                    pageLabel={
                      totalPages > 0
                        ? `Merender Halaman ${pages.length + 1} dari ${totalPages}`
                        : 'Menyiapkan Halaman A4'
                    }
                    statusText={statusMessage}
                    progress={progress}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* Bottom Action Footer */}
        <div className="px-3 sm:px-4 py-2.5 border-t border-white/10 bg-[#081022] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {viewMode === 'canvas' && zoomPercent !== 100 && (
              <button
                type="button"
                onClick={() => setZoomPercent(100)}
                className="min-h-[40px] px-3 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 hover:bg-white/10"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Pas Layar
              </button>
            )}
            <span className="hidden md:inline text-[11px] font-mono text-slate-400 truncate max-w-[220px]">
              {activeFileName}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {pdfBlobUrl && (
              <a
                href={pdfBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 rounded-xl border border-sky-400/30 bg-white/[0.06] text-sky-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/10"
              >
                <ExternalLink className="w-3.5 h-3.5 text-cyan-300" />
                Tab Baru
              </a>
            )}
            <button
              type="button"
              onClick={handlePrintHiddenIframe}
              disabled={!pdfBlobUrl || printing}
              className="min-h-[42px] px-3 rounded-xl border border-sky-400/30 bg-white/[0.06] text-sky-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/10 disabled:opacity-50"
            >
              {printing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
              ) : (
                <Printer className="w-3.5 h-3.5 text-cyan-300" />
              )}
              Cetak
            </button>
            {showShareBtn && (
              <button
                type="button"
                onClick={handleShare}
                disabled={sharing || !hasBytes}
                className="min-h-[42px] px-3 rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                {sharing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-300" />
                ) : (
                  <Share2 className="w-4 h-4 text-emerald-300" />
                )}
                {sharing ? 'Membagikan...' : 'Bagikan'}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={!hasBytes}
              className="min-h-[42px] px-4 rounded-xl bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-50"
            >
              {!hasBytes ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {!hasBytes ? 'Menyiapkan...' : 'Unduh PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
