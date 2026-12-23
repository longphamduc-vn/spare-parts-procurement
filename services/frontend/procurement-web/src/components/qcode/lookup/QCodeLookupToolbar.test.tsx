import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { translator } from '../../../i18n/translate';
import { QCodeLookupToolbar } from './QCodeLookupToolbar';

const t = translator('en');
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t, language: 'en' }) }));

const idle = { refreshJob: null, refreshStarting: false, detailRun: null };
const base = { shown: 3, total: 5, loading: false, selectedCount: 0, refreshDisabled: false, onRefresh: () => undefined, onExport: () => undefined };

describe('QCodeLookupToolbar', () => {
  afterEach(cleanup);

  it('offers the export in the Spreadsheet menu, disabled with a reason when nothing is shown', () => {
    const onExport = vi.fn();
    render(<QCodeLookupToolbar {...base} onExport={onExport} />);
    // The guide step points at this menu.
    expect(document.querySelector('[data-tour="qcode-export-csv"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Spreadsheet' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Export \(\.xlsx\)/ }));
    expect(onExport).toHaveBeenCalled();
    cleanup();
    render(<QCodeLookupToolbar {...base} shown={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spreadsheet' }));
    const item = screen.getByRole('menuitem', { name: /Export \(\.xlsx\)/ }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.title).toBe('No rows to export');
  });

  it('refreshes from EMS as a secondary button, with the selected count when rows are selected', () => {
    const onRefresh = vi.fn();
    render(<QCodeLookupToolbar {...base} ems={idle} onRefresh={onRefresh} />);
    const button = screen.getByRole('button', { name: 'Refresh from EMS' });
    expect(button.className).not.toContain('bg-blue-600');
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Spreadsheet', 'Refresh from EMS']);
    fireEvent.click(button);
    expect(onRefresh).toHaveBeenCalled();
    cleanup();
    render(<QCodeLookupToolbar {...base} ems={idle} selectedCount={4} />);
    expect(screen.getByRole('button', { name: 'Refresh from EMS (4)' })).toBeTruthy();
  });

  it('spins the refresh icon and shows the progress while a run is going', () => {
    render(<QCodeLookupToolbar {...base} ems={{ ...idle, detailRun: { done: 1, total: 3 } }} />);
    const button = screen.getByRole('button', { name: /detail \(1\/3\)/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.querySelector('svg')?.getAttribute('class')).toContain('animate-spin');
  });
});
