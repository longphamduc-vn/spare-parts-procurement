import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../../types/requisition';
import { deliveryChange, deliveryErrors, usageErrors } from './progressPlanForms';

const req = (o: Partial<RequisitionItem> = {}) => ({ id: 'r1', code: 'R1', usageStart: '2099-01-10', usageEnd: '2099-01-20', ...o }) as RequisitionItem;
const form = { replanStart: '', replanEnd: '', replanNote: '', etd: '', eta: '' };

describe('progress plan forms', () => {
  it('checks the usage dates', () => {
    expect(usageErrors('2099-01-10', '2099-01-05')).toEqual(['Usage end is before usage start.']);
    expect(usageErrors('2000-01-01', '')).toEqual(['Usage start is in the past.']);
  });

  it('checks the re-schedule against the usage plan and ETA against ETD', () => {
    expect(deliveryErrors({ ...form, replanEnd: '2099-01-05' }, req())).toEqual(['Re-scheduled end is before its start.']);
    expect(deliveryErrors({ ...form, etd: '2099-01-10', eta: '2099-01-09' }, req())).toEqual(['ETA is before ETD.']);
  });

  it('stamps who changed the delivery and writes the note for the engineer', () => {
    const c = deliveryChange({ ...form, etd: '2099-01-01', eta: '2099-01-05' }, req(), 'LEC');
    expect(c.changed).toBe(true);
    expect(c.patch).toMatchObject({ etd: '2099-01-01', eta: '2099-01-05', deliveryUpdatedBy: 'LEC' });
    expect(c.patch.replannedBy).toBeUndefined();
    expect(c.message).toBe('ETD 2099-01-01, ETA 2099-01-05');
    expect(deliveryChange(form, req(), 'LEC').changed).toBe(false);
  });
});
