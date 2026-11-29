/**
 * Variable-data (CSV merge) helpers - pure functions, no DB access:
 *  - safe CSV parsing (BOM, trimming, row cap, prototype-pollution guard)
 *  - fuzzy placeholder -> column mapping suggestions
 *  - per-row validation using the real font metrics and the template's fit rules
 */
import { parse } from 'csv-parse/sync';
import { ApiError } from '../../utils/ApiError';
import { extractPlaceholders, fitText, type FitLimits, type TextElementLike } from './text';
import { getFont } from './fonts';
import { missingGlyphs, resolveText } from './text';

export const MAX_CSV_ROWS = 5000;
export const MAX_VALUE_LENGTH = 200;
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ParsedCsv {
  columns: string[];
  rows: Record<string, string>[];
}

export function parseCsv(buf: Buffer): ParsedCsv {
  let columns: string[] = [];
  let records: Record<string, string>[];
  try {
    records = parse(buf, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true,
      to: MAX_CSV_ROWS + 1,
      columns: (header: string[]) => {
        const seen = new Set<string>();
        columns = header.map((raw, i) => {
          // Mongo-safe keys: no dots, no leading $
          const h = String(raw ?? '').trim().replace(/\./g, '_').replace(/^\$+/, '') || `column_${i + 1}`;
          if (RESERVED_KEYS.has(h.toLowerCase())) throw new ApiError(422, 'CSV_INVALID', `Column name "${h}" is not allowed`);
          if (seen.has(h.toLowerCase())) throw new ApiError(422, 'CSV_INVALID', `Duplicate column "${h}" in the header row`);
          seen.add(h.toLowerCase());
          return h;
        });
        return columns;
      },
    }) as Record<string, string>[];
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(422, 'CSV_INVALID', `CSV could not be parsed: ${(err as Error).message}`);
  }
  if (!columns.length) throw new ApiError(422, 'CSV_INVALID', 'The CSV has no header row');
  if (records.length > MAX_CSV_ROWS) throw new ApiError(422, 'CSV_TOO_LARGE', `CSV has more than ${MAX_CSV_ROWS} data rows`);
  if (!records.length) throw new ApiError(422, 'CSV_INVALID', 'The CSV has a header but no data rows');
  // Re-build every row as a plain object containing only known columns (string values).
  const rows = records.map((rec) => {
    const out: Record<string, string> = {};
    for (const c of columns) out[c] = Object.prototype.hasOwnProperty.call(rec, c) && rec[c] != null ? String(rec[c]) : '';
    return out;
  });
  return { columns, rows };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const SYNONYMS: Record<string, string[]> = {
  bib: ['bibno', 'bibnumber', 'racenumber', 'number', 'no', 'num'],
  number: ['no', 'num', 'bib', 'bibno', 'platenumber', 'plate', 'racenumber', 'ridernumber'],
  name: ['fullname', 'participant', 'participantname', 'firstname', 'ridername', 'runner', 'athlete'],
  rider: ['ridername', 'name', 'fullname', 'racer'],
  role: ['type', 'category', 'title', 'position', 'access'],
};

function levenshtein(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Suggest placeholder -> column; each column is used at most once, best matches first. */
export function suggestMapping(placeholders: string[], columns: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const used = new Set<string>();
  const score = (ph: string, col: string) => {
    const p = norm(ph);
    const c = norm(col);
    if (!p || !c) return 0;
    if (p === c) return 100;
    if ((SYNONYMS[p] ?? []).includes(c)) return 80;
    if (c.startsWith(p) || c.endsWith(p)) return 60;
    if (c.includes(p) || p.includes(c)) return 50;
    const d = levenshtein(p, c);
    return d <= 2 && Math.min(p.length, c.length) > 3 ? 40 - d : 0;
  };
  const pairs: { ph: string; col: string; s: number }[] = [];
  for (const ph of placeholders) for (const col of columns) pairs.push({ ph, col, s: score(ph, col) });
  pairs.sort((a, b) => b.s - a.s);
  for (const { ph, col, s } of pairs) {
    if (s <= 0 || result[ph] || used.has(col)) continue;
    result[ph] = col;
    used.add(col);
  }
  return result;
}

export interface RowIssue {
  field?: string;
  code: 'MISSING_VALUE' | 'DUPLICATE' | 'TEXT_OVERFLOW' | 'TOO_LONG' | 'INVALID_CHARACTERS' | 'RENDER_FAILED';
  message: string;
}

export function variablesFor(row: Record<string, string>, mapping: Record<string, string>) {
  const vars: Record<string, string> = {};
  for (const [ph, col] of Object.entries(mapping)) vars[ph] = (Object.prototype.hasOwnProperty.call(row, col) ? row[col] : '') ?? '';
  return vars;
}

export interface RowValidationContext {
  textElements: (TextElementLike & { name?: string | null })[];
  mapping: Record<string, string>;
  required: string[];
  uniqueColumn?: string;
  limits: FitLimits;
}

/** Validate every row; duplicates are flagged on every occurrence after the first. */
export function validateRows(rows: { rowIndex: number; data: Record<string, string> }[], ctx: RowValidationContext) {
  const firstSeen = new Map<string, number>();
  const relevant = ctx.textElements.filter((el) => extractPlaceholders(el.text).length);
  return rows.map(({ rowIndex, data }) => {
    const issues: RowIssue[] = [];
    const warnings: string[] = [];
    const fit: Record<string, number> = {};
    const vars = variablesFor(data, ctx.mapping);
    for (const ph of ctx.required) {
      if (!(vars[ph] ?? '').trim()) issues.push({ field: ph, code: 'MISSING_VALUE', message: `No value for {{${ph}}} (column "${ctx.mapping[ph] ?? 'unmapped'}")` });
    }
    for (const [ph, v] of Object.entries(vars)) {
      if (v.length > MAX_VALUE_LENGTH) issues.push({ field: ph, code: 'TOO_LONG', message: `{{${ph}}} is ${v.length} characters (max ${MAX_VALUE_LENGTH})` });
    }
    if (ctx.uniqueColumn) {
      const key = (data[ctx.uniqueColumn] ?? '').trim().toLowerCase();
      if (key) {
        const prev = firstSeen.get(key);
        if (prev !== undefined) issues.push({ field: ctx.uniqueColumn, code: 'DUPLICATE', message: `Duplicate ${ctx.uniqueColumn} "${data[ctx.uniqueColumn]}" (first used in row ${prev})` });
        else firstSeen.set(key, rowIndex);
      }
    }
    for (const el of relevant) {
      const phs = extractPlaceholders(el.text);
      const label = el.name ? `"${el.name}"` : el.id;
      const font = getFont(el.fontFamily, el.fontWeight);
      const missing = missingGlyphs(font, resolveText(el, vars));
      if (missing.length) {
        issues.push({ field: phs.join(','), code: 'INVALID_CHARACTERS', message: `Characters not available in ${font.family}: ${missing.join(' ')}` });
      }
      const f = fitText(el, vars, ctx.limits);
      for (const ph of phs) fit[ph] = Math.min(fit[ph] ?? Infinity, f.finalSize);
      if (f.overflow) {
        issues.push({ field: phs.join(','), code: 'TEXT_OVERFLOW', message: `Text in ${label} does not fit even at ${f.finalSize}pt` });
      } else if (f.finalSize < f.requestedSize) {
        warnings.push(`${label} shrunk from ${f.requestedSize}pt to ${f.finalSize}pt`);
      }
    }
    return { rowIndex, issues, warnings, fit, status: issues.length ? ('invalid' as const) : ('valid' as const) };
  });
}

/** Excel-safe CSV cell (quotes + formula-injection guard). */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
