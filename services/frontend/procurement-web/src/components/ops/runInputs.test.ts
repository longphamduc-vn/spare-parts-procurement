import { describe, expect, it } from 'vitest';
import type { WorkflowSummary } from '../../types/ops';
import { formValuesOf, inputsFromForm } from './runInputs';

const wf: WorkflowSummary = {
  name: 'item-check', version: '1', trigger_type: 'manual',
  inputs: {
    codes: { type: 'list', required: true, default: ['QC-S0001', 'QC-S0002'] },
    limit: { type: 'int', default: 10 },
    dry: { type: 'bool', default: false },
    note: { type: 'string' },
    extra: { type: 'object' },
  },
};

describe('run inputs', () => {
  it('fills the form with the defaults', () => {
    expect(formValuesOf(wf)).toEqual({ codes: 'QC-S0001\nQC-S0002', limit: '10', dry: 'false', note: '', extra: '' });
  });

  it('types each input by its schema and leaves empty optional ones out', () => {
    const r = inputsFromForm(wf, { codes: 'A, B\nC', limit: '5', dry: 'true', note: ' hi ', extra: '{"a":1}' });
    expect(r).toEqual({ inputs: { codes: ['A', 'B', 'C'], limit: 5, dry: true, note: 'hi', extra: { a: 1 } } });
    expect(inputsFromForm(wf, { codes: '["X"]' })).toEqual({ inputs: { codes: ['X'] } });
  });

  it('names a missing or a wrong input', () => {
    expect(inputsFromForm(wf, { codes: '' })).toEqual({ missing: 'codes' });
    expect(inputsFromForm(wf, { codes: 'A', limit: 'ten' })).toEqual({ invalid: 'limit' });
    expect(inputsFromForm(wf, { codes: 'A', extra: '{bad' })).toEqual({ invalid: 'extra' });
  });
});
