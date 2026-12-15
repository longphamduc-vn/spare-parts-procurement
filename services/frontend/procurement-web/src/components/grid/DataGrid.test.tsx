import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { DataGrid } from './DataGrid';
import type { GridColumn } from './types';

// jsdom on this Node version exposes no usable localStorage (same mock as App.smoke.test.tsx).
const store: Record<string, string> = {};
Object.defineProperty(globalThis, 'localStorage', {
  writable: true,
  value: {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => void (store[k] = String(v)),
    removeItem: (k: string) => void delete store[k],
    clear: () => Object.keys(store).forEach((k) => delete store[k]),
  },
});

interface P { code: string; name: string }
const COLS: GridColumn<P>[] = [
  { key: 'code', title: 'Code', type: 'text', required: true, upper: true, get: (p) => p.code },
  { key: 'name', title: 'Name', type: 'text', required: true, get: (p) => p.name },
];

describe('DataGrid on Jspreadsheet', () => {
  it('shows the rows, tracks a new row and saves it', async () => {
    const onSave = vi.fn().mockResolvedValue([]);
    const { container } = render(
      <LanguageProvider>
        <DataGrid label="procs" columns={COLS} rows={[{ code: 'PA', name: 'Process A' }]} rowKey={(p) => p.code} keyColumn="code" canEdit onSave={onSave} />
      </LanguageProvider>,
    );
    await waitFor(() => expect(container.textContent).toContain('Process A'));
    expect(screen.getByRole('status').textContent).toContain('No changes');
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Add row/ }));
    // Type into the new row through the library (as a paste or an edit would).
    const { default: jss } = await import('jspreadsheet-ce');
    const ws = jss.current ?? (container.querySelector('.jss_worksheet') as unknown as { jspreadsheet?: unknown })?.jspreadsheet;
    expect(ws).toBeTruthy();
    await act(async () => {
      (ws as { setValueFromCoords: (x: number, y: number, v: string) => void }).setValueFromCoords(1, 1, 'pb');
      (ws as { setValueFromCoords: (x: number, y: number, v: string) => void }).setValueFromCoords(2, 1, 'PB bonding');
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('1 new'));
    fireEvent.click(screen.getByRole('button', { name: /Save \(1\)/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toEqual({ upserts: [{ draft: { code: 'PB', name: 'PB bonding' }, key: 'PB', isNew: true }], deletes: [] });
  });
});
