import { describe, expect, it } from 'vitest';
import type { StepRunRecord } from '../../types/ops';
import { parseWireData } from './wireParse';

const step: StepRunRecord = { step_id: 'fetch_item_master', status: 'success', attempt: 1, latency_ms: 42 };

describe('parseWireData', () => {
  it('reads the request and response lines of a call step', () => {
    const logs = [
      '[2026-12-14 10:00:00] [STEP: START] id=fetch_item_master type=call {"operation": "item.search"}',
      '[2026-12-14 10:00:01] [WIRE: REQ] connector=ems POST http://ems.example/svc/item.search headers={"a": "1"} body=<Root><X/></Root>',
      '[2026-12-14 10:00:02] [WIRE: RESP] item.search status=200 latency=40ms body=<Root/>',
    ].join('\n');
    const wire = parseWireData({ stepId: 'fetch_item_master', step, logs, isFailed: false });
    expect(wire.hasWireCall).toBe(true);
    expect(wire.method).toBe('POST');
    expect(wire.url).toBe('http://ems.example/svc/item.search');
    expect(wire.reqHeaders).toBe('{"a": "1"}');
    expect(wire.reqBody).toContain('<X/>');
    expect(wire.status).toBe('200');
    expect(wire.latency).toBe('40ms');
    expect(wire.isReqSynthesized).toBe(false);
  });

  it('finds the response before a [RESP] line at the top of the log', () => {
    const logs = '[2026-12-14 10:00:00] [RESP] item.search ok';
    const wire = parseWireData({ stepId: 'fetch_item_master', step, logs, isFailed: false });
    expect(wire.respBody).toBe('');
    expect(wire.latency).toBe('42ms');
  });

  it('shows the logical operation when the log has no URL', () => {
    const logs = '[2026-12-14 10:00:00] [STEP: START] id=fetch_item_master type=call {"operation": "item.search"}';
    const wire = parseWireData({ stepId: 'fetch_item_master', step, logs, isFailed: false });
    expect(wire.url).toBe('item.search');
  });

  it('describes an engine step from its log line', () => {
    const logs = '[2026-12-14 10:00:00] [JOIN] join_rows matched 3 rows';
    const wire = parseWireData({ stepId: 'join_rows', step: { ...step, step_id: 'join_rows' }, logs, isFailed: false });
    expect(wire.stepType).toBe('join');
    expect(wire.hasWireCall).toBe(false);
    expect(wire.internalInfo?.summary).toContain('matched 3 rows');
  });
});
