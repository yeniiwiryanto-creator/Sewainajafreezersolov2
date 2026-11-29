export interface CleanIntegerParseResult {
  display: string;
  value: number;
}

export interface SignedDecimalParseResult {
  display: string;
  value: number | null;
  isPartial: boolean;
}

/**
 * Formats a numeric value for display inside an unfilled/editable integer input.
 * Any value <= 0 (or non-finite / null / undefined) renders as completely empty `""`
 * so unfilled columns never show a leftover `"0"`.
 */
export const formatInitialIntegerDisplay = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return '';
  }
  return String(Math.trunc(value));
};

/**
 * Parses an integer/nominal input string:
 * - Strips all non-digit characters
 * - Strips ALL leading zeros (including lone "0" / "00") so no stubborn "0" stays behind
 * - Returns pure Number value (0 when empty)
 */
export const parseCleanIntegerInput = (raw: string): CleanIntegerParseResult => {
  const digitsOnly = String(raw ?? '').replace(/[^\d]/g, '');
  const stripped = digitsOnly.replace(/^0+/, '');
  if (stripped === '') {
    return { display: '', value: 0 };
  }
  const parsed = Number(stripped);
  return {
    display: stripped,
    value: Number.isFinite(parsed) ? parsed : 0,
  };
};

/**
 * Formats a nullable coordinate / signed decimal number for initial display.
 */
export const formatInitialDecimalDisplay = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }
  return String(value);
};

/**
 * Parses a signed decimal input (e.g. GPS Latitude / Longitude) while preserving
 * intermediate typing states such as "-", "-.", "-7.", or "110.80" so the user
 * can freely edit or clear all characters without cursor/value snap-back.
 */
export const parseSignedDecimalInput = (raw: string): SignedDecimalParseResult => {
  const normalized = String(raw ?? '').replace(/,/g, '.');
  let sign = '';
  let body = '';
  let hasDot = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === '-' && sign === '' && body === '' && !hasDot) {
      sign = '-';
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      body += ch;
      continue;
    }
    if (ch === '.' && !hasDot) {
      hasDot = true;
      body += '.';
    }
  }

  // Strip redundant leading zeros before digits (e.g. "007.5" -> "7.5"), keep "0.5" intact
  if (body.length > 1) {
    const [intPart, ...rest] = body.split('.');
    const cleanInt = intPart === '' ? '' : intPart.replace(/^0+(?=\d)/, '');
    body = rest.length > 0 ? `${cleanInt}.${rest.join('')}` : cleanInt;
  }

  const display = `${sign}${body}`;
  if (display === '') {
    return { display: '', value: null, isPartial: false };
  }

  if (display === '-' || display === '.' || display === '-.' || display.endsWith('.')) {
    const candidate = display.endsWith('.') ? display.slice(0, -1) : '';
    const parsedCandidate =
      candidate && candidate !== '-' && Number.isFinite(Number(candidate))
        ? Number(candidate)
        : null;
    return {
      display,
      value: parsedCandidate,
      isPartial: true,
    };
  }

  const parsed = Number(display);
  return {
    display,
    value: Number.isFinite(parsed) ? parsed : null,
    isPartial: false,
  };
};
