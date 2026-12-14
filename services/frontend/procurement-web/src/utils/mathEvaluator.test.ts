import { describe, expect, it } from 'vitest';
import { evaluateArithmetic, evaluateMathExpression } from './mathEvaluator';

describe('evaluateMathExpression', () => {
  it('evaluates text formulas with units', () => {
    expect(evaluateMathExpression('2 machines * 3 heads * 2 shifts')).toBe(12);
    expect(evaluateMathExpression('(4 heads + 2 spares) / 2 lines')).toBe(3);
  });

  it('treats x and × between numbers as multiplication', () => {
    expect(evaluateMathExpression('4 heads x 2 spares')).toBe(8);
    expect(evaluateMathExpression('4x2')).toBe(8);
    expect(evaluateMathExpression('3 × 5')).toBe(15);
  });

  it('refuses ambiguous numbers instead of concatenating them', () => {
    expect(evaluateMathExpression('5 pcs for line 204')).toBeNull();
    expect(evaluateMathExpression('2 machines 3 heads')).toBeNull();
  });

  it('rounds and clamps to a minimum quantity of 1', () => {
    expect(evaluateMathExpression('1 / 3')).toBe(1);
    expect(evaluateMathExpression('7 / 2')).toBe(4);
    expect(evaluateMathExpression('2 - 5')).toBe(1);
  });

  it('rejects malformed or non-numeric input', () => {
    expect(evaluateMathExpression('')).toBeNull();
    expect(evaluateMathExpression('heads only')).toBeNull();
    expect(evaluateMathExpression('2 * (3 + 1')).toBeNull();
    expect(evaluateMathExpression('1.2.3')).toBeNull();
    expect(evaluateMathExpression('4 / 0')).toBeNull();
    expect(evaluateMathExpression('alert(1)')).toBe(1);
  });

  it('supports unary minus and precedence', () => {
    expect(evaluateArithmetic('-2 + 3 * 4')).toBe(10);
    expect(evaluateArithmetic('-(2 + 3)')).toBe(-5);
  });
});
