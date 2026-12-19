import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { ToastProvider } from './Toast';
import { ImportDialog } from './ImportDialog';
import { xlsxBytes } from '../../utils/xlsx';

const renderDialog = (onText: (text: string) => void) =>
  render(
    <LanguageProvider>
      <ToastProvider>
        <ImportDialog
          title="Import"
          template={{ fileName: 't.xlsx', rows: [['Q-Code']] }}
          columns={[]}
          placeholder=""
          text=""
          onText={onText}
          preview={null}
          errorRows={[]}
          errorFileName="e.xlsx"
          applyLabel="Import"
          canApply={false}
          onApply={() => undefined}
          onClose={() => undefined}
        />
      </ToastProvider>
    </LanguageProvider>,
  );

describe('ImportDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('reads a chosen Excel file into the box as a table pasted from Excel', async () => {
    const onText = vi.fn();
    const { container } = renderDialog(onText);
    const bytes = await xlsxBytes([['Q-Code', 'Note'], ['QCAC06726', 'with\ttab']]);
    const file = new File([bytes], 'rules.xlsx');
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await waitFor(() => expect(onText).toHaveBeenCalledWith('Q-Code\tNote\nQCAC06726\t"with\ttab"'));
    expect(await screen.findByText('Loaded rules.xlsx')).toBeTruthy();
  });

  it('says when a file is not a workbook', async () => {
    const onText = vi.fn();
    const { container } = renderDialog(onText);
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['qcode'], 'bad.xlsx')] } });
    expect(await screen.findByText(/File not read: Not an Excel/)).toBeTruthy();
    expect(onText).not.toHaveBeenCalled();
  });

  it('clears the file input after reading so the same file can be chosen again', async () => {
    const onText = vi.fn();
    const { container } = renderDialog(onText);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['Q-Code\nQCAC06726'], 'same.csv');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onText).toHaveBeenCalledTimes(1));
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onText).toHaveBeenCalledTimes(2));
  });

  it('strips an auto-generated HOW TO FILL IN row when loading a file', async () => {
    const onText = vi.fn();
    const { container } = renderDialog(onText);
    const csv = 'HOW TO FILL IN: Amber headers must not be empty.\nQ-Code\nQCAC06726';
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File([csv], 'tpl.csv')] } });
    await waitFor(() => expect(onText).toHaveBeenCalledWith('Q-Code\nQCAC06726'));
  });
});
