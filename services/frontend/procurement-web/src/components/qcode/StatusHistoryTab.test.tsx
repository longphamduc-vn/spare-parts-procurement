import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StatusHistoryTab } from './StatusHistoryTab';
import { itemsApi } from '../../services/itemsApi';
import { qcodeStatusLabels } from '../../utils/qcodeStatusLabels';

// getToken is stable in the app (useCallback); a new function per render would re-read on every render.
const getToken = () => 't';
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../data/dataMode', async (orig) => ({ ...(await orig<typeof import('../../data/dataMode')>()), isSsoDataMode: () => true }));

describe('StatusHistoryTab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists each EMS field change with its old and new value', async () => {
    const spy = vi.spyOn(itemsApi, 'getItemHistory').mockResolvedValue({
      items: [{ id: 1, changed_at: '2026-12-14T08:00:00Z', field: 'stop_po', old_value: 'N', new_value: 'Y', source: 'daily' }],
    } as unknown as Awaited<ReturnType<typeof itemsApi.getItemHistory>>);
    const labels = qcodeStatusLabels('en');
    render(<StatusHistoryTab code="QA1" checkedAt="x" labels={labels} />);
    expect(await screen.findByText('stop_po')).toBeTruthy();
    expect(screen.getByText('Y')).toBeTruthy();
    expect(screen.getByText(labels.sourceDaily)).toBeTruthy();
    expect(spy).toHaveBeenCalledWith('t', 'QA1', 100, 0);
  });

  it('says when there is no history', async () => {
    vi.spyOn(itemsApi, 'getItemHistory').mockResolvedValue({ items: [] } as unknown as Awaited<ReturnType<typeof itemsApi.getItemHistory>>);
    const labels = qcodeStatusLabels('en');
    render(<StatusHistoryTab code="QA1" checkedAt="x" labels={labels} />);
    expect(await screen.findByText(labels.noStatusHistory)).toBeTruthy();
  });
});
