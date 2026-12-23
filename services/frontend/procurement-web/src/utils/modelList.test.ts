import { describe, expect, it } from 'vitest';
import { modelLines, parseModelList } from './modelList';

describe('parseModelList', () => {
  it('splits on commas, semicolons, tabs and lines, keeping spaces inside a model', () => {
    expect(parseModelList('DDP-222414, SMC CDQ2B;KV-8000\tX1\r\nX2\n')).toEqual([
      'DDP-222414',
      'SMC CDQ2B',
      'KV-8000',
      'X1',
      'X2',
    ]);
  });

  it('drops blanks and repeats, case ignored, first spelling kept', () => {
    expect(parseModelList(' ab-1 ,, AB-1; cd-2 ,')).toEqual(['ab-1', 'cd-2']);
  });

  it('returns nothing for an empty box', () => {
    expect(parseModelList('  ')).toEqual([]);
  });
});

describe('modelLines', () => {
  it('puts one model per line while typing, keeping spaces inside a model', () => {
    expect(modelLines('A-1, SMC CDQ;B-2\tC-3\r\n\r\nD-4')).toBe('A-1\nSMC CDQ\nB-2\nC-3\nD-4');
  });

  it('keeps a trailing space so a model with spaces can be typed', () => {
    expect(modelLines('SMC ')).toBe('SMC ');
  });
});
