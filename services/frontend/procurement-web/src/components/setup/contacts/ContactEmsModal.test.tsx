import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EmsEmployee } from '../../../services/procurementApi';
import type { SourcingContacts } from '../../../utils/sourcing';
import { ContactEmsModal } from './ContactEmsModal';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
const getToken = () => 't';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session: {}, getToken }) }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
const FOUND = [
  { employee_no: 'EMP-S001', name: 'Nguyen Van An', email: 'an@example.com', department: 'Purchase', ems_person_id: '11' },
  { employee_no: 'EMP-S002', name: 'Tran Thi Binh', email: 'binh@example.com', department: 'Purchase', ems_person_id: '12' },
] as EmsEmployee[];
const emsSearch = vi.fn(async () => ({ employees: FOUND }));
vi.mock('../../../services/contactsApi', async (orig) => ({
  ...(await orig<typeof import('../../../services/contactsApi')>()),
  contactsApi: { emsSearch: (...a: unknown[]) => emsSearch(...(a as [])) },
}));

const EXISTING: SourcingContacts = {
  MASTER_CODE: [],
  PURCHASER: [{ employeeId: 'EMP-S002', name: 'Binh', email: 'binh@example.com', scope: ['Q4'], active: true }],
};

describe('ContactEmsModal', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('searches EMS, ticks the people not in the role yet and adds them under the role picked', async () => {
    const onAdd = vi.fn(async () => null);
    const onClose = vi.fn();
    render(<ContactEmsModal existing={EXISTING} onAdd={onAdd} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'nguyen' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search EMS' }));
    await waitFor(() => expect(screen.getByText('Nguyen Van An')).toBeTruthy());
    expect(emsSearch).toHaveBeenCalledWith('t', { employee_name: 'nguyen' });
    expect(screen.getByText('In list')).toBeTruthy();
    expect((screen.getByLabelText('EMP-S002') as HTMLInputElement).checked).toBe(false);

    fireEvent.click(screen.getByLabelText('Master Code'));
    fireEvent.click(screen.getByLabelText('EMP-S002'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 as Master Code' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledWith([
      expect.objectContaining({ role: 'MASTER_CODE', contact: expect.objectContaining({ employeeId: 'EMP-S001', emsPersonId: '11' }) }),
      expect.objectContaining({ role: 'MASTER_CODE', replacing: undefined }),
    ]);
    expect(notify).toHaveBeenCalledWith('Saved 2 Master Code contact(s) from EMS');
  });

  it('keeps the dialog open with the reason when saving fails', async () => {
    render(<ContactEmsModal existing={EXISTING} onAdd={async () => 'EMS has no e-mail for EMP-S001'} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search EMS' }));
    await waitFor(() => expect(screen.getByText('Nguyen Van An')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 as Purchaser' }));
    expect((await screen.findByRole('alert')).textContent).toBe('EMS has no e-mail for EMP-S001');
  });
});
