import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translator } from '../../i18n/translate';
import { DEFAULT_TEMPLATES, EMPTY_CONTACTS } from '../../utils/sourcing';
import type { RequisitionItem } from '../../types';
import { RequestListDialog } from './CodeIssuePanel';

const t = translator('en');
const contacts = {
  ...EMPTY_CONTACTS,
  PURCHASER: [{ employeeId: 'EMP-S010', name: 'Buyer A', email: 'buyer.a@example.com', scope: [], active: true }],
};

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t }) }));
vi.mock('../../data/nexacroItems', () => ({ lookupQCode: () => undefined }));
vi.mock('../../hooks/usePersistentState', () => ({ usePersistentState: (_key: string, init: unknown) => [init, vi.fn()] }));
vi.mock('../setup/contacts/useSourcingContacts', () => ({ useSourcingContacts: () => ({ contacts }) }));
vi.mock('../setup/contacts/useListMail', () => ({ useListMail: () => ({ canSend: false, send: vi.fn() }) }));
vi.mock('../setup/contacts/useMailSignature', () => ({ useMailSignature: () => ({ html: '', person: { name: 'LEC' } }) }));

const approved = {
  id: 'r1',
  code: 'REQ-S001',
  itemCode: 'QC-S0001',
  title: 'Sample nozzle',
  quantity: 2,
  unit: 'EA',
  department: 'Sample team',
  status: 'APPROVED',
  quote: { status: 'RECEIVED', purchaser: 'Buyer A' },
} as RequisitionItem;

describe('RequestListDialog: active price', () => {
  it('mails the purchaser with the active price template and records no review action', () => {
    const apply = vi.fn();
    render(<RequestListDialog mode="ACTIVE_PRICE" reqs={[approved]} lecName="LEC" apply={apply} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /preview/i }));
    expect(screen.getByTestId('preview-subject').textContent).toContain('[Active price] 1 code(s)');
    expect(DEFAULT_TEMPLATES.ACTIVE_PRICE.body).toContain('activate their unit price');

    fireEvent.click(screen.getByRole('button', { name: 'Record mail Purchaser Buyer A' }));
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Record mail Purchaser Buyer A' }).hasAttribute('disabled')).toBe(true);
  });
});
