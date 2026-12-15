import { describe, expect, it } from 'vitest';
import { stampedFileName } from './csv';

describe('stampedFileName', () => {
  it('adds the local date and time before the extension', () => {
    expect(stampedFileName('em_no_template', 'xlsx', new Date(2026, 11, 5, 9, 7))).toBe('em_no_template_20261205-0907.xlsx');
  });
});
