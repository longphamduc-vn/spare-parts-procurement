import { describe, expect, it } from 'vitest';
import { DEFAULT_TEMPLATES, assignedPurchaser, contactsFor, emsFindings, fillTemplate, listMail, planMails, templateFor, type MailGroup, type SourcingContacts } from './sourcing';

describe('sourcing mails', () => {
  it('fills known placeholders, marks empty ones and keeps unknown ones', () => {
    expect(fillTemplate('{code} x{qty} {maker} {other}', { code: 'Q1', qty: 4 })).toBe('Q1 x4 — {other}');
    expect(fillTemplate('{code} - {description} {maker}', { code: 'Q1', description: 'Nozzle' })).toBe('Q1 - Nozzle —');
  });

  it('picks the active contacts of a role', () => {
    const c: SourcingContacts = {
      MASTER_CODE: [],
      PURCHASER: [
        { employeeId: '1', name: 'On', email: 'a@x', active: true },
        { employeeId: '3', name: 'Off', email: 'c@x', active: false },
      ],
    };
    expect(contactsFor(c, 'PURCHASER').map((x) => x.name)).toEqual(['On']);
    expect(contactsFor(c, 'MASTER_CODE')).toEqual([]);
  });
});

const mai = { employeeId: 'M', name: 'Mai', email: 'm@x', active: true };
const r = (code: string, quantity: number, requestorName: string) => ({ code, quantity, requestorName, title: 'x', unit: 'EA', department: 'T1' });
const grp = (itemCode: string, reqs: ReturnType<typeof r>[], catalog_group?: string): MailGroup => ({ itemCode, title: `Item ${itemCode}`, unit: 'EA', reqs, item: { maker: 'MAKER-03', catalog_group } });

describe('listMail', () => {
  it('lists every code in one table, with its total quantity and requisitions, then the signature', () => {
    const mail = listMail(DEFAULT_TEMPLATES.QUOTE, [grp('Q1', [r('REQ-1', 2, 'An'), r('REQ-2', 3, 'Binh')]), grp('Q2', [r('REQ-3', 1, 'An')])], { ...mai, cc: 'c@x; d@x' }, 'Lec', '<p><b>Lec</b></p>');
    expect(mail.to).toEqual(['m@x']);
    expect(mail.cc).toEqual(['c@x', 'd@x']);
    expect(mail.subject).toBe('[Request price] 2 code(s) - T1');
    expect(mail.html).toContain('Dear <b>Mai,</b>');
    expect(mail.html).toContain('<td style="border: 1px solid rgb(200, 200, 200); padding: 2px 6px; font-family: \'Segoe UI\', sans-serif; font-size: 10pt;">5 EA</td>');
    expect(mail.html).not.toContain('<p><table');
    expect(mail.text).toContain('REQ-1, REQ-2 (An, Binh)');
    expect(mail.text).toContain('REQ-3 (An)');
    expect(mail.html.indexOf('Thanks and best regards')).toBeLessThan(mail.html.indexOf('<b>Lec</b>'));
  });

  it('adds the list to a saved template without {items} and reads an old plain-text body', () => {
    const mail = listMail({ subject: '{code}', body: 'Hi {contact} <x>' }, [grp('Q1', [r('REQ-1', 2, 'An')])], mai, 'Lec');
    expect(mail.subject).toBe('Q1');
    expect(mail.html).toContain('Hi Mai &lt;x&gt;</span></p><table');
  });
});

describe('planMails', () => {
  it('sends every code to the first active contact and reports codes when there is none', () => {
    const c: SourcingContacts = { MASTER_CODE: [], PURCHASER: [{ ...mai, active: false }, { employeeId: 'B', name: 'Bao', email: 'b@x', active: true }, mai] };
    const { mails, missing } = planMails([grp('Q1', [], 'Q4.Hose'), grp('Q2', [], 'Q5.Valve')], c, 'PURCHASER');
    expect(mails.map((m) => [m.to.name, m.groups.map((g) => g.itemCode)])).toEqual([['Bao', ['Q1', 'Q2']]]);
    expect(missing).toEqual([]);
    expect(planMails([grp('Q1', [])], c, 'MASTER_CODE').missing.map((g) => g.itemCode)).toEqual(['Q1']);
  });
});

describe('emsFindings', () => {
  it('reads Stop PO lifted and a registered price from EMS', () => {
    const req = { activeCode: { status: 'REQUESTED' }, quote: { status: 'REQUESTED' } };
    expect(emsFindings(req, { interlock_stop_po: false, unit_price_sp: 12, unit_price_status_code: 'UP001' })).toEqual({ active: true, price: 12, emsStatus: 'UP001' });
    expect(emsFindings(req, { interlock_stop_po: true, unit_price_sp: 12, unit_price_status_code: 'UP004' })).toEqual({ active: false, price: undefined, emsStatus: 'UP004' });
    // The RFQ status already recorded is not news.
    expect(emsFindings({ quote: { status: 'REQUESTED', emsStatus: 'UP003' } }, { unit_price_sp: 0, unit_price_status_code: 'UP003' }).emsStatus).toBeUndefined();
    expect(emsFindings({ quote: { status: 'RECEIVED' } }, { unit_price_sp: 12 })).toEqual({ active: false, price: undefined, emsStatus: undefined });
    expect(emsFindings(req, null)).toEqual({ active: false });
  });
});

describe('unknownMailVars', () => {
  it('lists placeholders that are not mail variables', async () => {
    const { unknownMailVars } = await import('./sourcing');
    expect(unknownMailVars('Code {code} for {requestr} ({qty} {unit}) {requestr} {}')).toEqual(['requestr']);
    expect(unknownMailVars('no vars')).toEqual([]);
  });
});

describe('assignedPurchaser', () => {
  const contacts = {
    MASTER_CODE: [],
    PURCHASER: [
      { employeeId: 'EMP001', name: 'Purchaser One', email: 'purchaser1@example.corp', scope: [], active: true, emsPersonId: '7000002', handlesQuote: true },
      { employeeId: 'EMP002', name: 'Purchaser Two', email: 'purchaser2@example.corp', scope: [], active: false, emsPersonId: '7000001', handlesQuote: true },
      { employeeId: 'EMP003', name: 'Purchaser Three', email: 'purchaser3@example.corp', scope: [], active: true, emsPersonId: '7000003', handlesQuote: false },
    ],
  };
  const buyer = (buyer_id: string, po_ownership = '') => ({ item: 'QCAC91119', buyer_id, buyer_name: '', po_ownership });

  it('matches an company-owned code to the purchaser by EMS personId', () => {
    expect(assignedPurchaser(buyer('7000002'), contacts)?.name).toBe('Purchaser One');
  });
  it('is not assigned when an outside company owns the PO, the buyer is unknown or inactive', () => {
    expect(assignedPurchaser(buyer('7000002', 'SUPPLYONE'), contacts)).toBeUndefined();
    expect(assignedPurchaser(buyer('2390615'), contacts)).toBeUndefined();
    expect(assignedPurchaser(buyer('7000001'), contacts)).toBeUndefined();
    expect(assignedPurchaser(buyer('7000003'), contacts)).toBeUndefined();
    expect(assignedPurchaser(buyer(''), contacts)).toBeUndefined();
    expect(assignedPurchaser(undefined, contacts)).toBeUndefined();
  });
});

describe('quote mail table', () => {
  const spec = { chemical: 'N' as const, specOrder: 'SPECIAL' as const, viDescription: 'Tên hàng tiếng Việt: Con lăn\nCông dụng: Bóc film', equipmentMaker: 'MAKER-01', location: 'HW, 2F, #201' };
  const quoteReq = { ...r('REQ-Q', 1, 'Employee 001'), createdAt: '2026-12-01T03:00:00Z', machineName: 'CLEAN', processStep: 'PA', quoteSpec: spec };

  it('sends the purchasers\' columns, in their order, when the template saved none', () => {
    const tpl = templateFor({ QUOTE: { subject: 's', body: '<p>{items}</p>' } }, 'QUOTE');
    const mail = listMail(tpl, [{ ...grp('QC-S0001', [quoteReq]), title: 'Conveyor Roller ** NV-01' }], mai, 'Lec');
    const heads = [...mail.html.matchAll(/<th(?:\s[^>]*)?>(.*?)<\/th>/g)].map((m) => m[1]);
    expect(heads[0]).toBe('Request date');
    expect(heads[heads.length - 1]).toBe('The person who submitted the drawings');
    expect(heads).toHaveLength(13);
    const cells = [...mail.html.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);
    expect(cells.slice(0, 11)).toEqual([
      '2026-12-01', 'QC-S0001', 'Conveyor Roller ** NV-01', 'MAKER-03', 'Employee 001', 'N',
      'Special spec order from Equipment maker', 'CLEAN', 'PA', 'MAKER-01', 'Tên hàng tiếng Việt: Con lăn<br>Công dụng: Bóc film',
    ]);
    expect(cells[11]).toBe('HW, 2F, #201');
  });

  it('keeps the columns a template saved', () => {
    const saved = { subject: 's', body: 'b', columns: ['code' as const] };
    expect(templateFor({ QUOTE: saved }, 'QUOTE')).toBe(saved);
  });
});
