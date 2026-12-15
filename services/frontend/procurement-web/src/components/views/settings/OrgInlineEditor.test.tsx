import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InlineEditorRow, newPartDraft, partDraft } from './OrgInlineEditor';
import type { PartConfig } from '../../../types/masterData';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
const saveBatch = vi.fn();
const notify = vi.fn();
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ parts: [], units: [], processes: [{ code: 'PE' }, { code: 'WB' }], saveBatch }),
}));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));

const renderRow = (draft = newPartDraft('T1'), onClose = vi.fn()) => {
  const onChange = vi.fn();
  render(<table><tbody><InlineEditorRow draft={draft} onChange={onChange} onClose={onClose} indentClass="" badge="PART" badgeClass="" /></tbody></table>);
  return { onChange, onClose };
};

describe('OrgInlineEditor', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('builds the draft of an existing part from it', () => {
    const part = { code: 'P1', name: 'Bond', team: 'T1', processes: ['PE'], active: true } as PartConfig;
    expect(partDraft(part)).toMatchObject({ kind: 'part', isNew: false, originalCode: 'P1', teamId: 'T1', department: '', note: '' });
  });

  it('asks for the code before saving', () => {
    renderRow();
    fireEvent.click(screen.getByText('Save'));
    expect(screen.getByText('Code is required')).toBeTruthy();
    expect(saveBatch).not.toHaveBeenCalled();
  });

  it('saves a new part under its team and closes', async () => {
    saveBatch.mockResolvedValue([]);
    const { onClose } = renderRow({ ...newPartDraft('T1'), code: 'p9', name: 'Mold' });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveBatch).toHaveBeenCalledWith('parts', [expect.objectContaining({ code: 'P9' })], []);
    expect(notify).toHaveBeenCalledWith('Added part Mold');
  });

  it('toggles a process of the part', () => {
    const { onChange } = renderRow();
    fireEvent.click(screen.getByText('WB'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ processes: ['WB'] }));
  });
});
