import { describe, expect, it } from 'vitest';
import { translations } from './translations';

type Tree = { [key: string]: string | Tree };

/** Flattens a translation tree to `section.key` → text. */
function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]).sort();

describe('translations', () => {
  const en = flatten(translations.en as Tree);
  const vi = flatten(translations.vi as Tree);

  it('has every key in both English and Vietnamese', () => {
    expect([...en.keys()].filter(k => !vi.has(k)), 'missing in vi').toEqual([]);
    expect([...vi.keys()].filter(k => !en.has(k)), 'missing in en').toEqual([]);
  });

  it('uses the same {{placeholders}} in both languages', () => {
    const mismatched = [...en].filter(([k, text]) =>
      vi.has(k) && placeholders(text).join() !== placeholders(vi.get(k)!).join());
    expect(mismatched.map(([k]) => k)).toEqual([]);
  });

  it('has no empty text', () => {
    const empty = [...en, ...vi].filter(([, text]) => text.trim() === '').map(([k]) => k);
    expect(empty).toEqual([]);
  });
});
