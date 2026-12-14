import { describe, expect, it } from 'vitest';
import { translator } from '../../i18n/translate';
import type { RunRecord } from '../../types/ops';
import { runOriginText, runStartedBy } from './RunOrigin';

const base: RunRecord = {
  run_id: 'run_1', workflow_name: 'item-catalog-lookup', status: 'success', inputs: {}, outputs: {},
  created_at: '2026-12-10T06:09:10Z',
};

const t = translator('en');

describe('RunOrigin', () => {
  it('names the user, the system or the API key', () => {
    expect(runStartedBy({ ...base, actor_id: 'alice01', actor_name: 'VH000002 Alice' }, t)).toBe('VH000002 Alice');
    expect(runStartedBy({ ...base, actor_id: 'alice01' }, t)).toBe('alice01');
    expect(runStartedBy({ ...base, trigger: 'cron' }, t)).toBe('system');
    expect(runStartedBy({ ...base, trigger: 'api', consumer_id: 'procurement-api' }, t)).toBe('key: procurement-api');
    expect(runStartedBy(base, t)).toBe('—');
  });

  it('lets the filters search user, action and screen', () => {
    const text = runOriginText({ ...base, actor_name: 'VH000002 Alice', action: 'Look up items in EMS', screen: '/qcode' });
    expect(text).toContain('alice');
    expect(text).toContain('look up items');
    expect(text).toContain('/qcode');
  });
});
