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

type UnitKind = 'mm' | 'cm' | 'in' | 'ft';

type LengthToken =
  | { type: 'num'; value: number; isInt: boolean }
  | { type: 'unit'; unit: UnitKind }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '(' | ')' };

interface EvalQuantity {
  value: number;
  hasUnit: boolean;
}

function unitKindToMm(val: number, kind: UnitKind): number {
  switch (kind) {
    case 'mm':
      return val;
    case 'cm':
      return val * 10;
    case 'in':
      return val * 25.4;
    case 'ft':
      return val * 304.8;
  }
}

function tokenizeLengthExpr(input: string): LengthToken[] | null {
  const tokens: LengthToken[] = [];
  const normalized = input
    .replace(/\u2033|\u201c|\u201d/g, '"')
    .replace(/\u2032|\u2018|\u2019/g, "'")
    .replace(/\u00d7/g, '*')
    .replace(/\u00f7/g, '/');

  let i = 0;
  const n = normalized.length;
  while (i < n) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '(' ||
      ch === ')'
    ) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '"') {
      tokens.push({ type: 'unit', unit: 'in' });
      i += 1;
      continue;
    }
    if (ch === "'") {
      tokens.push({ type: 'unit', unit: 'ft' });
      i += 1;
      continue;
    }
    if (/\d|\./.test(ch)) {
      const numMatch = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(normalized.slice(i));
      if (!numMatch) return null;
      const rawNum = numMatch[0];
      const value = Number(rawNum);
      if (!Number.isFinite(value)) return null;
      const isInt = /^\d+$/.test(rawNum);
      tokens.push({ type: 'num', value, isInt });
      i += rawNum.length;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      const wordMatch = /^[a-zA-Z]+/.exec(normalized.slice(i));
      if (!wordMatch) return null;
      const word = wordMatch[0].toLowerCase();
      if (word === 'mm' || word === 'cm' || word === 'in' || word === 'ft') {
        tokens.push({ type: 'unit', unit: word });
        i += wordMatch[0].length;
        continue;
      }
      return null;
    }
    return null;
  }
  return tokens.length > 0 ? tokens : null;
}

/**
 * Parses a user length input supporting plain numbers, mixed fractions (`"3/4"`, `"1 1/2"`,
 * `"3/4\""`, `"1 3/8 in"`, `"2' 6\""`), unit suffixes (`mm`, `cm`, `in`, `"`, `'`, `ft`),
 * and safe craft arithmetic (`+`, `-`, `*`, `/`, unary `+/-`, parentheses `()`) without `eval`.
 * Terms without an explicit unit suffix use `unit`. Returns finite millimeters, or `null` if invalid.
 */
export function parseLengthInput(
  raw: string,
  unit: DisplayUnit
): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const tokens = tokenizeLengthExpr(trimmed);
  if (!tokens) return null;

  let pos = 0;
  const peek = (offset = 0): LengthToken | undefined => tokens[pos + offset];

  const parseInchesAfterFeet = (): number | null => {
    const first = peek(0);
    if (!first || first.type !== 'num') return null;
    pos += 1;

    let inches = first.value;
    const next0 = peek(0);
    const next1 = peek(1);
    const next2 = peek(2);

    if (
      first.isInt &&
      next0?.type === 'num' &&
      next0.isInt &&
      next1?.type === 'op' &&
      next1.value === '/' &&
      next2?.type === 'num' &&
      next2.isInt
    ) {
      if (next2.value <= 0) return null;
      inches = first.value + next0.value / next2.value;
      pos += 3;
    } else if (
      next0?.type === 'op' &&
      next0.value === '/' &&
      next1?.type === 'num'
    ) {
      if (next1.value === 0) return null;
      inches = first.value / next1.value;
      pos += 2;
    }

    const maybeUnit = peek(0);
    if (maybeUnit?.type === 'unit') {
      if (maybeUnit.unit !== 'in') return null;
      pos += 1;
    }
    return unitKindToMm(inches, 'in');
  };

  const parseSimpleMeasurement = (): EvalQuantity | null => {
    const first = peek(0);
    if (!first || first.type !== 'num') return null;
    pos += 1;

    let val = first.value;
    const next0 = peek(0);
    const next1 = peek(1);
    const next2 = peek(2);

    if (
      first.isInt &&
      next0?.type === 'num' &&
      next0.isInt &&
      next1?.type === 'op' &&
      next1.value === '/' &&
      next2?.type === 'num' &&
      next2.isInt
    ) {
      if (next2.value <= 0) return null;
      val = first.value + next0.value / next2.value;
      pos += 3;
    } else if (
      next0?.type === 'op' &&
      next0.value === '/' &&
      next1?.type === 'num' &&
      next2?.type === 'unit'
    ) {
      if (next1.value === 0) return null;
      val = first.value / next1.value;
      pos += 2;
    }

    const unitTok = peek(0);
    if (unitTok?.type === 'unit') {
      pos += 1;
      let mm = unitKindToMm(val, unitTok.unit);
      if (unitTok.unit === 'ft' && peek(0)?.type === 'num') {
        const extraInchesMm = parseInchesAfterFeet();
        if (extraInchesMm === null) return null;
        mm += extraInchesMm;
      }
      return { value: mm, hasUnit: true };
    }

    return { value: val, hasUnit: false };
  };

  const parsePrimary = (): EvalQuantity | null => {
    const tok = peek(0);
    if (!tok) return null;

    if (tok.type === 'op' && tok.value === '(') {
      pos += 1;
      const inner = parseAddSub();
      if (!inner) return null;
      const close = peek(0);
      if (!close || close.type !== 'op' || close.value !== ')') return null;
      pos += 1;

      const trailingUnit = peek(0);
      if (trailingUnit?.type === 'unit') {
        if (inner.hasUnit) return null;
        pos += 1;
        return {
          value: unitKindToMm(inner.value, trailingUnit.unit),
          hasUnit: true,
        };
      }
      return inner;
    }

    if (tok.type === 'num') {
      return parseSimpleMeasurement();
    }

    return null;
  };

  const parseUnary = (): EvalQuantity | null => {
    const tok = peek(0);
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      pos += 1;
      const operand = parseUnary();
      if (!operand) return null;
      return {
        value: tok.value === '-' ? -operand.value : operand.value,
        hasUnit: operand.hasUnit,
      };
    }
    return parsePrimary();
  };

  const parseMulDiv = (): EvalQuantity | null => {
    let left = parseUnary();
    if (!left) return null;

    while (true) {
      const tok = peek(0);
      if (!tok || tok.type !== 'op' || (tok.value !== '*' && tok.value !== '/')) {
        break;
      }
      pos += 1;
      const right = parseUnary();
      if (!right) return null;

      if (tok.value === '*') {
        if (left.hasUnit && right.hasUnit) return null;
        left = {
          value: left.value * right.value,
          hasUnit: left.hasUnit || right.hasUnit,
        };
      } else {
        if (right.value === 0) return null;
        if (left.hasUnit && right.hasUnit) {
          left = { value: left.value / right.value, hasUnit: false };
        } else if (!left.hasUnit && right.hasUnit) {
          left = {
            value: unitToMm(left.value, unit) / right.value,
            hasUnit: false,
          };
        } else {
          left = {
            value: left.value / right.value,
            hasUnit: left.hasUnit,
          };
        }
      }
    }
    return left;
  };

  const parseAddSub = (): EvalQuantity | null => {
    let left = parseMulDiv();
    if (!left) return null;

    while (true) {
      const tok = peek(0);
      if (!tok || tok.type !== 'op' || (tok.value !== '+' && tok.value !== '-')) {
        break;
      }
      pos += 1;
      const right = parseMulDiv();
      if (!right) return null;

      const sign = tok.value === '+' ? 1 : -1;
      if (!left.hasUnit && !right.hasUnit) {
        left = { value: left.value + sign * right.value, hasUnit: false };
      } else {
        const leftMm: number = left.hasUnit
          ? left.value
          : unitToMm(left.value, unit);
        const rightMm: number = right.hasUnit
          ? right.value
          : unitToMm(right.value, unit);
        left = { value: leftMm + sign * rightMm, hasUnit: true };
      }
    }
    return left;
  };

  const result = parseAddSub();
  if (!result || pos !== tokens.length) return null;

  const finalMm = result.hasUnit ? result.value : unitToMm(result.value, unit);
  if (!Number.isFinite(finalMm)) return null;
  return Math.abs(finalMm) < 1e-12 ? 0 : finalMm;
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
