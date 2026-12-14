/**
 * Safe mathematical expression evaluator for text-to-quantity logic.
 *
 * Evaluates free text such as "2 machines * 3 heads * 2 shifts" -> 12 or
 * "4 heads x 2 spares" -> 8. Words are ignored, `x` / `×` / `·` between numbers
 * mean multiplication and `÷` means division. Numbers that are not separated by
 * an operator ("5 pcs for line 204") are ambiguous and yield `null` instead of
 * being concatenated.
 *
 * A small recursive-descent parser is used (no `eval` / `new Function`), so it
 * also works under a strict Content Security Policy.
 *
 * The result is rounded and clamped to a minimum of 1 (a quantity).
 */

type Token = { kind: 'num'; value: number } | { kind: 'op'; value: string };

const OPERATORS = new Set(['+', '-', '*', '/', '(', ')']);

function tokenize(text: string): Token[] | null {
  const normalized = text
    .replace(/[×·✕]/g, '*')
    .replace(/÷/g, '/')
    // a standalone x / X ("4 x 2", "4x2", "4 heads x 2") means multiply;
    // an x inside a word ("box", "max") is left alone and ignored as text
    .replace(/(^|[\s\d)])[xX](?=[\s\d(]|$)/g, '$1*');

  const tokens: Token[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(normalized[i + 1] ?? ''))) {
      let j = i;
      while (j < normalized.length && /[\d.]/.test(normalized[j])) j++;
      const raw = normalized.slice(i, j);
      if ((raw.match(/\./g) ?? []).length > 1) return null;
      const prev = tokens[tokens.length - 1];
      if (prev && (prev.kind === 'num' || prev.value === ')')) return null; // ambiguous "2 3"
      tokens.push({ kind: 'num', value: Number(raw) });
      i = j;
    } else if (OPERATORS.has(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
    } else {
      i++; // words, units and whitespace are ignored
    }
  }
  return tokens;
}

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): number | null {
    const value = this.expression();
    if (value === null || this.pos !== this.tokens.length) return null;
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private expression(): number | null {
    let left = this.term();
    while (left !== null) {
      const t = this.peek();
      if (!t || t.kind !== 'op' || (t.value !== '+' && t.value !== '-')) break;
      this.pos++;
      const right = this.term();
      if (right === null) return null;
      left = t.value === '+' ? left + right : left - right;
    }
    return left;
  }

  private term(): number | null {
    let left = this.factor();
    while (left !== null) {
      const t = this.peek();
      if (!t || t.kind !== 'op' || (t.value !== '*' && t.value !== '/')) break;
      this.pos++;
      const right = this.factor();
      if (right === null) return null;
      left = t.value === '*' ? left * right : left / right;
    }
    return left;
  }

  private factor(): number | null {
    const t = this.peek();
    if (!t) return null;
    if (t.kind === 'num') {
      this.pos++;
      return t.value;
    }
    if (t.value === '-' || t.value === '+') {
      this.pos++;
      const inner = this.factor();
      return inner === null ? null : t.value === '-' ? -inner : inner;
    }
    if (t.value === '(') {
      this.pos++;
      const inner = this.expression();
      const close = this.peek();
      if (inner === null || !close || close.value !== ')') return null;
      this.pos++;
      return inner;
    }
    return null;
  }
}

/** Evaluate a raw arithmetic result (no rounding / clamping). */
export function evaluateArithmetic(text: string): number | null {
  const tokens = tokenize(text);
  if (!tokens || tokens.length === 0) return null;
  const result = new Parser(tokens).parse();
  if (result === null || !Number.isFinite(result)) return null;
  return result;
}

export function evaluateMathExpression(text: string): number | null {
  const result = evaluateArithmetic(text);
  if (result === null) return null;
  return Math.max(1, Math.round(result));
}
