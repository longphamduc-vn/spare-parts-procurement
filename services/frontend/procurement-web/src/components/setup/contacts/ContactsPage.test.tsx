import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ApiContact } from '../../../services/contactsApi';
import { ApiError } from '../../../services/procurementApi';
import { ContactsPage } from './ContactsPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
let canEdit = true;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ editSourcing: canEdit }) }));
const getToken = () => 'tok';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken, session: { user: {} } }) }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => vi.fn() }));
vi.mock('./MailSettingsDrawer', () => ({ MailSettingsDrawer: () => <p>mail settings</p> }));
vi.mock('./ContactEmsModal', () => ({ ContactEmsModal: () => <p>ems search</p> }));

const contact = (employee_no: string, name: string, over: Partial<ApiContact> = {}): ApiContact => ({
  employee_no, name, email: `${employee_no.toLowerCase()}@example.com`, job_title: '', ems_person_id: '', duties: ['QUOTE'],
  contact_email: '', contact_cc: '', is_active: true, updated_at: '', ...over,
});
const list = vi.fn();
const put = vi.fn();
const del = vi.fn();
vi.mock('../../../services/contactsApi', async (orig) => {
  const real = await orig<typeof import('../../../services/contactsApi')>();
  return {
    ...real,
    contactsApi: { ...real.contactsApi, list: (...a: unknown[]) => list(...a), put: (...a: unknown[]) => put(...a), delete: (...a: unknown[]) => del(...a) },
  };
});

const grid = () => screen.getByRole('table', { name: 'Contacts' });

beforeEach(() => {
  canEdit = true;
  list.mockResolvedValue({ items: [contact('EMP-S001', 'Tran Buyer', { ems_person_id: '777', duties: ['ASSIGN', 'QUOTE'] }), contact('EMP-S002', 'Le Cost', { duties: ['APPRAISE'] })] });
  put.mockResolvedValue({});
  del.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ContactsPage editing', () => {
  it('lists one row per person and filters by function and EMS link', async () => {
    render(<ContactsPage />);
    expect(await within(grid()).findByText('Tran Buyer')).toBeTruthy();
    expect(within(grid()).getAllByRole('row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /^Cost/ }));
    expect(within(grid()).queryByText('Tran Buyer')).toBeNull();
    expect(within(grid()).getByText('Le Cost')).toBeTruthy();
  });

  it('keeps edits and deletions until Save, then sends each changed person', async () => {
    render(<ContactsPage />);
    fireEvent.click(await within(grid()).findByText('Tran Buyer'));
    fireEvent.change(screen.getByLabelText('CC for Tran Buyer'), { target: { value: 'boss@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(grid()).getByText('Le Cost'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(2\)/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Contacts saved'));
    expect(put).toHaveBeenCalledWith('tok', 'EMP-S001', expect.objectContaining({ duties: ['ASSIGN', 'QUOTE'], contact_cc: 'boss@example.com' }));
    expect(del).toHaveBeenCalledWith('tok', 'EMP-S002');
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('keeps a refused line with its error, the other lines saved', async () => {
    put.mockRejectedValueOnce(new ApiError(422, 'CONTACT_INVALID', 'Bad address', false));
    render(<ContactsPage />);
    fireEvent.click(await within(grid()).findByText('Tran Buyer'));
    fireEvent.change(screen.getByLabelText('CC for Tran Buyer'), { target: { value: 'boss@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(grid()).getByText('Le Cost'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(2\)/ }));
    expect(await screen.findByText(/Bad address/)).toBeTruthy();
    expect(del).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Save \(1\)/ })).toBeTruthy();
  });

  it('blocks the save of a person left without a task', async () => {
    render(<ContactsPage />);
    fireEvent.click(await within(grid()).findByText('Le Cost'));
    fireEvent.click(screen.getByRole('button', { name: /Remove .*Appraise/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(1\)/ }));
    expect(await screen.findByText(/at least one task/i)).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
  });
});

describe('ContactsPage menus and rights', () => {
  it('has an Excel menu with Export only, an EMS menu and the mail templates', async () => {
    render(<ContactsPage />);
    await within(grid()).findByText('Tran Buyer');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual(['Export']);
    expect(screen.getByRole('button', { name: /^\s*EMS\s*$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Mail/ }));
    expect(screen.getByText('mail settings')).toBeTruthy();
  });

  it('is read only without the right: no save, no EMS, inputs disabled', async () => {
    canEdit = false;
    render(<ContactsPage />);
    fireEvent.click(await within(grid()).findByText('Tran Buyer'));
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^\s*EMS\s*$/ })).toBeNull();
    expect((screen.getByLabelText('CC for Tran Buyer') as HTMLInputElement).disabled).toBe(true);
  });
});
