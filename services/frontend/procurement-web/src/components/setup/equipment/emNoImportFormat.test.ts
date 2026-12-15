import { describe, expect, it } from 'vitest';
import { EM_NO_TEMPLATE } from './emNoImportFormat';

describe('EM No template', () => {
  it('has only the typed columns: what the code says is worked out on save', () => {
    const [header] = EM_NO_TEMPLATE;
    for (const derived of ['factory', 'shop', 'zone', 'group_line', 'floor', 'line']) expect(header).not.toContain(derived);
    expect(header.slice(0, 2)).toEqual(['em_no', 'process']);
  });
});
