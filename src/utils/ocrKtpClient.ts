import type { KtpOcrResult } from '../types';

export const OCR_RETRY_DELAYS_MS = [2000, 4000, 8000] as const;
export const OCR_MAX_RETRIES = OCR_RETRY_DELAYS_MS.length;
export const OCR_BUSY_MESSAGE = 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.';
export const OCR_PER_ATTEMPT_TIMEOUT_MS = 28000;

export class OcrKtpError extends Error {
  status?: number;
  retryable: boolean;
  attempts: number;
  isUserAborted: boolean;

  constructor(
    message: string,
    opts?: { status?: number; retryable?: boolean; attempts?: number; isUserAborted?: boolean }
  ) {
    super(message);
    this.name = 'OcrKtpError';
    this.status = opts?.status;
    this.retryable = Boolean(opts?.retryable);
    this.attempts = opts?.attempts ?? 1;
    this.isUserAborted = Boolean(opts?.isUserAborted);
  }
}

export function isTransientHttpStatus(status?: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

function looksLikeRawJsonOrHtml(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return true;
  if (/^\s*<(?:!doctype|html|head|body)/i.test(trimmed)) return true;
  if (/\{\s*"error"\s*:/i.test(trimmed)) return true;
  return false;
}

export function isTransientErrorText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('service unavailable') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('resource exhausted') ||
    lower.includes('too many requests') ||
    lower.includes('bad gateway') ||
    lower.includes('gateway timeout') ||
    lower.includes('waktu tunggu habis') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('sibuk')
  );
}

export function sanitizeOcrErrorMessage(rawMessage?: string | null, status?: number): string {
  const msg = String(rawMessage ?? '').trim();

  if (isTransientHttpStatus(status) || isTransientErrorText(msg)) {
    return OCR_BUSY_MESSAGE;
  }

  if (status === 404) {
    return 'Layanan pemindaian KTP (/api/ocr-ktp) sedang tidak aktif. Silakan isi biodata pelanggan secara manual.';
  }

  if (status === 413) {
    return 'Ukuran foto KTP terlalu besar. Pilih atau ambil foto dengan ukuran lebih kecil.';
  }

  if (status === 401 || status === 403) {
    return 'Layanan pemindaian AI belum dapat diakses saat ini. Silakan isi biodata pelanggan secara manual.';
  }

  if (status === 400) {
    if (msg && !looksLikeRawJsonOrHtml(msg) && msg.length <= 220) {
      return msg;
    }
    return 'Foto KTP tidak dapat diproses. Pastikan gambar jelas lalu coba lagi, atau isi biodata secara manual.';
  }

  if (!msg || looksLikeRawJsonOrHtml(msg)) {
    return status && status >= 500
      ? OCR_BUSY_MESSAGE
      : 'Pemindaian foto KTP gagal. Silakan coba kembali atau isi biodata secara manual.';
  }

  return msg;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RequestKtpOcrParams {
  imageBase64: string;
  mimeType: string;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  retryDelaysMs?: readonly number[];
  perAttemptTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export interface RequestKtpOcrResponse {
  data: KtpOcrResult;
  model?: string;
  elapsedMs?: number;
  attempts: number;
}

export async function requestKtpOcrWithRetry({
  imageBase64,
  mimeType,
  signal,
  onStatus,
  retryDelaysMs = OCR_RETRY_DELAYS_MS,
  perAttemptTimeoutMs = OCR_PER_ATTEMPT_TIMEOUT_MS,
  fetchImpl = fetch,
  sleepImpl = sleepWithSignal,
}: RequestKtpOcrParams): Promise<RequestKtpOcrResponse> {
  const maxAttempts = 1 + retryDelaysMs.length;
  let lastStatus: number | undefined;
  let lastRawMessage = '';

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new OcrKtpError('Pemindaian dibatalkan.', {
        retryable: false,
        attempts: attempt,
        isUserAborted: true,
      });
    }

    const attemptController = new AbortController();
    let timedOut = false;

    const handleOuterAbort = () => {
      attemptController.abort();
    };
    signal?.addEventListener('abort', handleOuterAbort, { once: true });

    const attemptTimer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, perAttemptTimeoutMs);

    try {
      if (attempt === 0) {
        onStatus?.('Memindai data e-KTP dengan Gemini Vision...');
      } else {
        onStatus?.(`Memindai ulang e-KTP (percobaan ${attempt}/${retryDelaysMs.length})...`);
      }

      const res = await fetchImpl('/api/ocr-ktp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType }),
        signal: attemptController.signal,
      });

      const rawBody = await res.text();
      let parsedBody: {
        success?: boolean;
        data?: KtpOcrResult;
        error?: string | { message?: string; code?: number; status?: string };
        retryable?: boolean;
        model?: string;
        elapsedMs?: number;
      } = {};
      let jsonParseFailed = false;

      try {
        parsedBody = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        jsonParseFailed = true;
      }

      if (res.ok && !jsonParseFailed && parsedBody.success && parsedBody.data) {
        return {
          data: parsedBody.data,
          model: parsedBody.model,
          elapsedMs: parsedBody.elapsedMs,
          attempts: attempt + 1,
        };
      }

      lastStatus = res.status;
      const bodyErrorStr =
        typeof parsedBody.error === 'string'
          ? parsedBody.error
          : parsedBody.error && typeof parsedBody.error === 'object'
            ? String(parsedBody.error.message || '')
            : '';
      lastRawMessage = bodyErrorStr || (jsonParseFailed ? rawBody : '');

      const canRetry =
        isTransientHttpStatus(res.status) ||
        parsedBody.retryable === true ||
        (res.status >= 500 &&
          (jsonParseFailed || isTransientErrorText(lastRawMessage) || res.status === 500));

      if (!canRetry || attempt >= retryDelaysMs.length) {
        throw new OcrKtpError(
          canRetry ? OCR_BUSY_MESSAGE : sanitizeOcrErrorMessage(lastRawMessage, res.status),
          {
            status: res.status,
            retryable: canRetry,
            attempts: attempt + 1,
          }
        );
      }
    } catch (err) {
      if (signal?.aborted) {
        throw new OcrKtpError('Pemindaian dibatalkan.', {
          retryable: false,
          attempts: attempt + 1,
          isUserAborted: true,
        });
      }

      if (err instanceof OcrKtpError) {
        throw err;
      }

      const errMsg = err instanceof Error ? err.message : String(err ?? '');
      lastRawMessage = timedOut ? 'Waktu tunggu habis saat menghubungi server AI.' : errMsg;
      lastStatus = timedOut ? 504 : lastStatus;

      const isTransientNetworkOrTimeout =
        timedOut ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        err instanceof TypeError ||
        isTransientErrorText(errMsg);

      if (!isTransientNetworkOrTimeout || attempt >= retryDelaysMs.length) {
        throw new OcrKtpError(
          isTransientNetworkOrTimeout
            ? OCR_BUSY_MESSAGE
            : sanitizeOcrErrorMessage(lastRawMessage, lastStatus),
          {
            status: lastStatus,
            retryable: isTransientNetworkOrTimeout,
            attempts: attempt + 1,
          }
        );
      }
    } finally {
      clearTimeout(attemptTimer);
      signal?.removeEventListener('abort', handleOuterAbort);
    }

    const waitMs = retryDelaysMs[attempt] ?? 8000;
    const waitSec = Math.round(waitMs / 1000);
    onStatus?.(
      `Server AI sedang sibuk. Mencoba ulang otomatis dalam ${waitSec} detik (${attempt + 1}/${retryDelaysMs.length})...`
    );

    try {
      await sleepImpl(waitMs, signal);
    } catch {
      throw new OcrKtpError('Pemindaian dibatalkan.', {
        retryable: false,
        attempts: attempt + 1,
        isUserAborted: true,
      });
    }
  }

  throw new OcrKtpError(OCR_BUSY_MESSAGE, {
    status: lastStatus ?? 503,
    retryable: true,
    attempts: maxAttempts,
  });
}
