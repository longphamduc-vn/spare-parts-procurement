import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ContactsPage } from './ContactsPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ editSourcing: true }) }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../common/Confirm', () => ({ useConfirm: () => async () => true }));
// Kept in memory: the test browser has no storage.
vi.mock('../../../hooks/usePersistentState', async () => {
  const { useState } = await import('react');
  return { usePersistentState: <T,>(_key: string, value: T) => [...useState(value), () => undefined] };
});
const procurement = { personnelList: [] };
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../SavedBy', () => ({ SavedBy: () => null }));
vi.mock('./MailSettingsDrawer', () => ({ MailSettingsDrawer: () => <p>mail settings</p> }));
vi.mock('./usePersonLookup', () => ({
  usePersonLookup: () => async (no: string) =>
    no === 'E7' ? { person: { name: 'Tran Buyer', email: 'buyer@example.com' }, ems: { ems_person_id: '777' } } : {},
}));

describe('ContactsPage', () => {
  afterEach(() => {
    cleanup();
    notify.mockClear();
  });

  it('adds a purchaser filled from People and EMS, then removes it', async () => {
    render(<ContactsPage />);
    expect(screen.getByText(/No contact yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /New contact/ }));
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'e7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Saved E7'));
    const table = screen.getByRole('table', { name: 'Contacts' });
    expect(within(table).getByText('Tran Buyer')).toBeTruthy();
    expect(within(table).getByText('✓ 777')).toBeTruthy();

    fireEvent.click(within(table).getByText('Tran Buyer'));
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));
    await waitFor(() => expect(screen.getByText(/No contact yet/)).toBeTruthy());
  });

  it('says why a contact cannot be saved, and opens the mail templates', async () => {
    render(<ContactsPage />);
    fireEvent.click(screen.getByRole('button', { name: /New contact/ }));
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'X1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('X1 is not in People: type the name');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /Mail templates/ }));
    expect(screen.getByText('mail settings')).toBeTruthy();
  });

  it('has the People toolbar: export, template, import, then the mail and new contact', () => {
    render(<ContactsPage />);
    const names = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(names).toEqual(expect.arrayContaining(['Export', 'Template', 'Import', 'Mail templates', 'New contact']));
    expect((screen.getByRole('button', { name: /Export/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Import/ }));
    expect(screen.getByText('Import contacts')).toBeTruthy();
  });
});
