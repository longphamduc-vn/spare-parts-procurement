/**
 * Convention ratchet (.claude/rules/frontend-ui.md, i18n.md, config-and-hardcode.md).
 *
 * Counts known violations in src/ and fails when a count goes UP compared with
 * conventions-baseline.json. Old code is cleaned step by step: when a count goes down, the test
 * prints the new baseline; paste it into conventions-baseline.json in the same commit so the
 * violations cannot come back.
 */
import { describe, expect, it } from 'vitest';
import { translations } from '../i18n/translations';
import baselineJson from './conventions-baseline.json';

const baseline: Record<string, number> = baselineJson;

/** App sources (tests and src/test excluded), path relative to src/ → text. */
const SOURCES = Object.entries(
  import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**', '!../**/*.d.ts'],
    { query: '?raw', import: 'default', eager: true }),
).map(([path, text]) => [path.replace(/^\.\.\//, ''), text] as const);

function hasKey(tree: unknown, path: string): boolean {
  let node: unknown = tree;
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string';
}

type Check = (text: string, file: string) => number;
const count = (re: RegExp): Check => text => text.match(re)?.length ?? 0;

/** Each check counts violations in one file. */
const CHECKS: Record<string, Check> = {
  // frontend-ui.md: palette and scale
  hexColour: count(/(?<![&\w])#[0-9a-fA-F]{6}\b|\[#[0-9a-fA-F]{3}\]/g),
  redInsteadOfRose: count(/\b(?:bg|text|border|ring|from|to|fill|stroke|divide)-red-\d/g),
  offPaletteColour: count(/\b(?:bg|text|border|ring|from|to)-(?:gray|zinc|neutral|stone|green|teal|yellow|orange)-\d/g),
  text9px: count(/\btext-\[9px\]/g),
  // Computed geometry (bar widths, chart positions) is allowed inline (frontend-ui.md).
  inlineStyle: count(/style=\{\{(?!\s*(?:width|height|left|right|top|bottom|flex)\s*:)/g),
  colouredShadow: count(/\bshadow-[a-z]+-\d+\/\d+/g),
  handWrittenTablist: (text, file) => (!file.endsWith('.tsx') || file.endsWith('common/Tabs.tsx') ? 0 : text.match(/role="tablist"/g)?.length ?? 0),
  // Text below WCAG AA on white: slate-400 (2.6:1) outside icons, amber-500/600, emerald-600.
  lowContrastText: (text, file) => !file.endsWith('.tsx') ? 0 :
    (text.match(/["'`][^"'`\n]*["'`]/g) ?? []).reduce((n, lit) =>
      n + (lit.match(/(?<![\w:[-])text-(?:amber-[56]00|emerald-600)(?![\w/-])/g)?.length ?? 0)
        + (/(?<![\w:-])(?:w|h|size)-[0-9.]+(?![\w-])/.test(lit) ? 0
          : lit.match(/(?<![\w:[-])text-slate-400(?![\w/-])/g)?.length ?? 0), 0),
  lightWithoutDark: (text, file) => !file.endsWith('.tsx') ? 0 :
    (text.match(/["'`][^"'`\n]*(?<![\w:-])bg-white(?![\w/-])[^"'`\n]*["'`]/g) ?? []).filter(lit => !/dark:bg-/.test(lit)).length,
  // i18n.md
  inlineLanguageTernary: count(/\b(?:lang|language)\s*===?\s*['"](?:vi|en)['"]/g),
  translationKeyMissing: text =>
    [...text.matchAll(/\bt\(\s*['"]([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)['"]/g)]
      .filter(m => !hasKey(translations.en, m[1])).length,
  // config-and-hardcode.md
  hardcodedLocalUrl: count(/https?:\/\/(?:localhost|127\.0\.0\.1)/g),
};

function measure() {
  const totals: Record<string, number> = {};
  const byFile: Record<string, string[]> = {};
  for (const name of Object.keys(CHECKS)) { totals[name] = 0; byFile[name] = []; }
  for (const [file, text] of SOURCES) {
    for (const [name, check] of Object.entries(CHECKS)) {
      const n = check(text, file);
      if (n > 0) { totals[name] += n; byFile[name].push(`${file} (${n})`); }
    }
  }
  return { totals, byFile };
}

describe('code conventions', () => {
  const { totals, byFile } = measure();

  it('scans the app sources', () => {
    expect(SOURCES.length).toBeGreaterThan(50);
  });

  it.each(Object.keys(CHECKS))('%s does not grow', name => {
    const allowed = baseline[name] ?? 0;
    expect(totals[name], `${name}: ${totals[name]} > baseline ${allowed}\n  ${byFile[name].join('\n  ')}`)
      .toBeLessThanOrEqual(allowed);
  });

  it('baseline is up to date (lower it when violations are fixed)', () => {
    const stale = Object.keys(CHECKS).filter(n => totals[n] < (baseline[n] ?? 0))
      .map(n => `${n}: ${baseline[n]} -> ${totals[n]}`);
    expect(stale, `new conventions-baseline.json:\n${JSON.stringify(totals, null, 2)}`).toEqual([]);
  });
});
