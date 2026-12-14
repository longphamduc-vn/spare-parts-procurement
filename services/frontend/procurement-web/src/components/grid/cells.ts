import type { GridColumn, GridValue } from './types';

/** Engine cell value: text, number or boolean (multiselect: "A;B"). */
export type CellValue = string | number | boolean;

const TRUE = new Set(['true', '1', 'x', 'yes', 'y', 'có', 'active', 'on']);

export function toCell<T>(col: GridColumn<T>, value: GridValue | undefined | null): CellValue {
  if (value === undefined || value === null) return col.type === 'checkbox' ? false : '';
  if (Array.isArray(value)) return value.join(';');
  return value;
}

function option<T>(col: GridColumn<T>, raw: string): string {
  const s = raw.trim();
  const found = col.options?.find((o) => o.value.toLowerCase() === s.toLowerCase() || o.label.toLowerCase() === s.toLowerCase());
  return found ? found.value : col.upper ? s.toUpperCase() : s;
}

/** A cell as typed or pasted, cleaned up: trimmed, capitals for codes, labels turned into values. */
export function fromCell<T>(col: GridColumn<T>, raw: CellValue | null | undefined): GridValue {
  if (col.type === 'checkbox') return typeof raw === 'boolean' ? raw : TRUE.has(String(raw ?? '').trim().toLowerCase());
  const s = raw === null || raw === undefined ? '' : String(raw).trim();
  if (col.type === 'number') {
    if (s === '') return '';
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : s; // a text left in a number cell is reported by validate
  }
  if (col.type === 'multiselect') {
    const out: string[] = [];
    for (const part of s.split(/[;,\n]/)) {
      const v = part.trim() ? option(col, part) : '';
      if (v && !out.includes(v)) out.push(v);
    }
    return out;
  }
  if (col.type === 'select') return s ? option(col, s) : '';
  return col.upper ? s.toUpperCase() : s;
}

export function isBlank(value: GridValue): boolean {
  return value === '' || value === false || (Array.isArray(value) && value.length === 0);
}

export function sameValue(a: GridValue, b: GridValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : [];
    const y = Array.isArray(b) ? b : [];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return a === b;
}
