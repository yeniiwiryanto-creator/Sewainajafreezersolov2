import { useEffect, useState } from 'react';

const AUTO_OPEN_STORAGE_KEY = 'sewain_pdf_auto_open_v1';
const AUTO_OPEN_EVENT = 'sewain:pdf-auto-open-change';

export function getPdfAutoOpenPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUTO_OPEN_STORAGE_KEY);
    if (raw === null) return true; // Enabled by default
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setPdfAutoOpenPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_OPEN_STORAGE_KEY, String(enabled));
    window.dispatchEvent(new CustomEvent(AUTO_OPEN_EVENT, { detail: enabled }));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function usePdfAutoOpenPreference(): [boolean, (next: boolean) => void] {
  const [autoOpen, setAutoOpen] = useState<boolean>(() => getPdfAutoOpenPreference());

  useEffect(() => {
    const handleSync = (evt: Event) => {
      const custom = evt as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setAutoOpen(custom.detail);
      } else {
        setAutoOpen(getPdfAutoOpenPreference());
      }
    };
    window.addEventListener(AUTO_OPEN_EVENT, handleSync);
    return () => window.removeEventListener(AUTO_OPEN_EVENT, handleSync);
  }, []);

  const update = (next: boolean) => {
    setAutoOpen(next);
    setPdfAutoOpenPreference(next);
  };

  return [autoOpen, update];
}

export function createPdfBlobUrl(bytes: Uint8Array): string {
  const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

/**
 * Triggers native browser printing for a PDF Blob URL via a hidden iframe,
 * keeping the user in-app without leaving the page or using window.open().
 */
export function printPdfBlobViaHiddenIframe(blobUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(false);
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let settled = false;
    const cleanup = (ok: boolean) => {
      if (settled) return;
      settled = true;
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 2000);
      resolve(ok);
    };

    const timeoutId = window.setTimeout(() => cleanup(false), 6000);

    iframe.onload = () => {
      window.clearTimeout(timeoutId);
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup(false);
          return;
        }
        win.focus();
        win.print();
        cleanup(true);
      } catch {
        cleanup(false);
      }
    };

    iframe.onerror = () => {
      window.clearTimeout(timeoutId);
      cleanup(false);
    };

    iframe.src = blobUrl;
    document.body.appendChild(iframe);
  });
}

/**
 * Opens a Blob URL in a new browser tab using an anchor element click
 * (avoids window.open() popup blockers while preserving user-gesture navigation).
 */
export function openBlobUrlInNewTab(blobUrl: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = blobUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
