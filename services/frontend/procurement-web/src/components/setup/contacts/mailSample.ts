import type { MailGroup, MailKind, SourcingContact } from '../../../utils/sourcing';

/** Placeholders shown first: they make sense in every list mail. */
export const MAIN_VARS = ['contact', 'items', 'count', 'team'] as const;
/**
 * Placeholders with a value only when the mail lists one code; with several they read "—".
 * {lec} is left out on purpose: the signature already carries the sender's name.
 */
export const ONE_CODE_VARS = ['code', 'description', 'maker', 'model', 'qty', 'unit', 'requestor', 'process', 'reason', 'needed_by', 'usage_start', 'req'] as const;

export const MAIL_KINDS: { kind: MailKind; title: string }[] = [
  { kind: 'ACTIVE_CODE', title: 'sourcing.mailActiveCode' },
  { kind: 'ASSIGN', title: 'sourcing.mailAssign' },
  { kind: 'QUOTE', title: 'sourcing.mailQuote' },
  { kind: 'ACTIVE_PRICE', title: 'sourcing.mailActivePrice' },
];

/** Made-up recipient and codes, only to show (and test-send) how a template reads. */
export const SAMPLE_CONTACT: SourcingContact = { employeeId: 'EMP-S001', name: 'Nguyen Van A', email: '', scope: [], active: true };

const req = (code: string, quantity: number, requestorName: string) => ({
  code,
  quantity,
  requestorName,
  title: 'Sample',
  unit: 'EA',
  department: 'Sample team',
  targetDeliveryDate: '2026-12-31',
});

export const SAMPLE_GROUPS: MailGroup[] = [
  { itemCode: 'QC-S0001', title: 'Sample nozzle', unit: 'EA', reqs: [req('REQ-S001', 2, 'Tran B'), req('REQ-S002', 1, 'Le C')], item: { maker: 'MAKER-S', model: 'M-1' } },
  { itemCode: 'QC-S0002', title: 'Sample sensor', unit: 'EA', reqs: [req('REQ-S003', 4, 'Tran B')], item: { maker: 'MAKER-S', model: 'M-2' } },
];

export const sampleGroupsFor = (kind: MailKind): MailGroup[] =>
  kind === 'ACTIVE_CODE'
    ? SAMPLE_GROUPS.map((g, i) => ({ ...g, stopReason: i === 0 ? 'Unused code for 2 years' : 'Stop Production' }))
    : SAMPLE_GROUPS;
