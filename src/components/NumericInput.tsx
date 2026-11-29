import React, { useEffect, useRef, useState } from 'react';
import {
  formatInitialDecimalDisplay,
  formatInitialIntegerDisplay,
  parseCleanIntegerInput,
  parseSignedDecimalInput,
} from '../utils/numericInput';

export interface NominalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | null | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}

/**
 * Controlled integer/nominal input that:
 * - Shows empty `""` when unfilled / `0`
 * - Allows editing and deleting every digit freely without snapping back to `0` or a fallback
 * - Strips leading zeros automatically (e.g. "0250000" -> "250000")
 * - Applies optional min/max clamping ONLY on blur when non-empty
 */
export const NominalInput: React.FC<NominalInputProps> = ({
  value,
  onChange,
  onBlur,
  min,
  max,
  inputMode = 'numeric',
  pattern = '[0-9]*',
  ...rest
}) => {
  const normalizeProp = (v: number | null | undefined): number =>
    v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;

  const [draft, setDraft] = useState<string>(() => formatInitialIntegerDisplay(value));
  const lastEmittedRef = useRef<number>(normalizeProp(value));

  useEffect(() => {
    const normalized = normalizeProp(value);
    if (normalized !== lastEmittedRef.current) {
      lastEmittedRef.current = normalized;
      setDraft(formatInitialIntegerDisplay(normalized));
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parseCleanIntegerInput(e.target.value);
    setDraft(parsed.display);
    lastEmittedRef.current = parsed.value;
    onChange(parsed.value);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    if (draft !== '') {
      let next = Number(draft);
      if (!Number.isFinite(next) || next <= 0) {
        setDraft('');
        lastEmittedRef.current = 0;
        if (value !== 0) onChange(0);
      } else {
        if (typeof min === 'number' && next < min) next = min;
        if (typeof max === 'number' && next > max) next = max;
        const nextStr = formatInitialIntegerDisplay(next);
        setDraft(nextStr);
        lastEmittedRef.current = next;
        if (next !== normalizeProp(value)) {
          onChange(next);
        }
      }
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode}
      pattern={pattern}
      value={draft}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
};

export interface DecimalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
}

/**
 * Controlled signed decimal input (for GPS Latitude / Longitude) that preserves
 * intermediate states like "-", "-7.", or "110.80" and allows clearing to empty `""`.
 */
export const DecimalInput: React.FC<DecimalInputProps> = ({
  value,
  onChange,
  onBlur,
  inputMode = 'decimal',
  ...rest
}) => {
  const normalizeProp = (v: number | null | undefined): number | null =>
    v !== null && v !== undefined && Number.isFinite(v) ? v : null;

  const [draft, setDraft] = useState<string>(() => formatInitialDecimalDisplay(value));
  const lastEmittedRef = useRef<number | null>(normalizeProp(value));

  useEffect(() => {
    const normalized = normalizeProp(value);
    if (normalized !== lastEmittedRef.current) {
      lastEmittedRef.current = normalized;
      setDraft(formatInitialDecimalDisplay(normalized));
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parseSignedDecimalInput(e.target.value);
    setDraft(parsed.display);
    lastEmittedRef.current = parsed.value;
    onChange(parsed.value);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    if (draft === '-' || draft === '.' || draft === '-.') {
      setDraft('');
      lastEmittedRef.current = null;
      if (normalizeProp(value) !== null) onChange(null);
    } else if (draft.endsWith('.')) {
      const cleaned = parseSignedDecimalInput(draft.slice(0, -1));
      setDraft(cleaned.display);
      lastEmittedRef.current = cleaned.value;
      if (cleaned.value !== normalizeProp(value)) onChange(cleaned.value);
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode}
      value={draft}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
};
