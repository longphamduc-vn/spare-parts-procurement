import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { EmNoRecord } from '../../../types/equipment';
import type { LineConfig } from '../../../types/masterData';
import type { MasterError } from '../../../services/masterApi';
import { useEquipment } from './useEquipment';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../hooks/useViewState', async () => {
  const { useState } = await import('react');
  return { useViewState: <T,>(_key: string, initial: T) => useState<T>(initial) };
});
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
const confirm = vi.fn(async () => true);
vi.mock('../../common/Confirm', () => ({ useConfirm: () => confirm }));

const em = (n: string, over: Partial<EmNoRecord> = {}): EmNoRecord => ({
  id: `E${n}`, emNo: `HWBMTL21EC010${n}`, factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201', modelProduct: '',
  process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: '', element: '', team: '', ...over,
});
const emNos = [em('1'), em('2', { machine: 'BONDER' })];
const line: LineConfig = { id: '#201', factoryId: 'HW', processes: ['PA'], active: true };
const saveBatch = vi.fn(async (): Promise<MasterError[]> => []);
const master = { teams: [], emNos, lines: [line], processes: [] };
const sync = { mode: 'server', error: null, problems: [], saving: false };
const reload = vi.fn();
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ master, lines: [line], processes: [], integrity: [], saveBatch, reload, sync }),
}));

describe('useEquipment', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('finds, offers a reset and opens a line or an EM No', () => {
    const { result } = renderHook(() => useEquipment());
    expect(result.current.reset).toBeUndefined();
    act(() => result.current.setFind('bonder'));
    expect(result.current.rows.map((r) => r.id)).toEqual(['E2']);
    act(() => result.current.reset?.());
    expect(result.current.rows).toHaveLength(2);
    act(() => result.current.openLine('#201'));
    expect(result.current.openLineConfig?.id).toBe('#201');
    act(() => result.current.openEmNo(emNos[0]));
    expect(result.current.emNoDraft?.emNo).toBe('HWBMTL21EC0101');
    expect(result.current.openLineConfig).toBeUndefined();
  });

  it('says a failed delete in a warning toast', async () => {
    saveBatch.mockResolvedValueOnce([{ key: 'HWBMTL21EC0101', field: null, code: 'IN_USE', message: 'used by requisitions' }]);
    const { result } = renderHook(() => useEquipment());
    act(() => result.current.selection.toggle('E1'));
    await act(() => result.current.removeSelected());
    expect(saveBatch).toHaveBeenCalledWith('em-nos', [], ['HWBMTL21EC0101']);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Not deleted:'), { tone: 'warning' });
    expect(result.current.selection.selected.size).toBe(0);
  });

  it('returns the server error of a line save', async () => {
    saveBatch.mockResolvedValueOnce([{ key: '#201', field: 'processes', code: 'STALE', message: 'changed meanwhile' }]);
    const { result } = renderHook(() => useEquipment());
    expect(await result.current.saveLine({ ...line, processes: ['PA', 'PB'] })).toBe('changed meanwhile');
  });
});
