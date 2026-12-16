import type { DisplayUnit } from '../types/project';

/**
 * Converts a millimeter measurement into the target display unit.
 */
export function mmToUnit(mm: number, unit: DisplayUnit): number {
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / 10;
    case 'in':
      return mm / 25.4;
  }
}

/**
 * Converts a value in the given display unit into millimeters.
 */
export function unitToMm(val: number, unit: DisplayUnit): number {
  switch (unit) {
    case 'mm':
      return val;
    case 'cm':
      return val * 10;
    case 'in':
      return val * 25.4;
  }
}

/**
 * Formats a millimeter length into a clean human-readable string in `unit`.
 * Uses 0-1 decimal places for mm and up to 2 decimal places for cm/in,
 * stripping trailing zeros. Appends ` mm`/` cm`/` in` unless `includeUnit === false`.
 */
export function formatLength(
  mm: number,
  unit: DisplayUnit,
  includeUnit = true
): string {
  if (!Number.isFinite(mm)) {
    return includeUnit ? `0 ${unit}` : '0';
  }
  const converted = mmToUnit(mm, unit);
  const decimals = unit === 'mm' ? 1 : 2;
  const factor = 10 ** decimals;
  const rounded = Math.round(converted * factor) / factor;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  const numStr = clean.toFixed(decimals).replace(/\.?0+$/, '');
  return includeUnit ? `${numStr} ${unit}` : numStr;
}

/**
 * Parses a user length input (plain number or number with `mm`, `cm`, `in`, or `"` suffix)
 * and returns the value in millimeters, or `null` if invalid.
 */
export function parseLengthInput(
  raw: string,
  unit: DisplayUnit
): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(mm|cm|in|")?$/i.exec(trimmed);
  if (!match) return null;

  const numeric = Number(match[1]);
  if (!Number.isFinite(numeric)) return null;

  const suffix = match[2]?.toLowerCase();
  let effectiveUnit: DisplayUnit = unit;
  if (suffix === 'mm') effectiveUnit = 'mm';
  else if (suffix === 'cm') effectiveUnit = 'cm';
  else if (suffix === 'in' || suffix === '"') effectiveUnit = 'in';

  return unitToMm(numeric, effectiveUnit);
}

/**
 * Snaps a millimeter coordinate/length to `snapMm`.
 * If `snapMm <= 0`, rounds cleanly to `0.1`mm.
 */
export function snapValue(mm: number, snapMm: number): number {
  if (!Number.isFinite(mm)) return 0;
  if (!Number.isFinite(snapMm) || snapMm <= 0) {
    const rounded = Math.round(mm * 10) / 10;
    return Math.abs(rounded) < 1e-9 ? 0 : rounded;
  }
  const snapped = Math.round(mm / snapMm) * snapMm;
  const clean = Number(snapped.toFixed(6));
  return Math.abs(clean) < 1e-9 ? 0 : clean;
}
