import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import type { DemandReasonConfig } from '../types/requisition';
import type { PurchasePrepItem } from '../types/replenishment';
import { parseDelimited } from './csv';
import { ANY_PROCESS } from './masterData';
import { applyBulkFields, checkLine, moqPool, requestableProcesses } from './purchasePrep';
import { translations } from '../i18n/translations';

const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const item = (o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({
  ...BASE,
  item_code: 'A',
  min_order_qty: 5,
  interlock_stop_po: false,
  interlock_disuse: false,
  unit_price_status_code: 'UP001',
  transfer_qty: 0,
  ...o,
});
const reasons = [
  { code: 'BM', label: 'Breakdown', priority: 'URGENT', impactDescription: '' },
  { code: 'MP', label: 'Periodic', priority: 'MEDIUM', impactDescription: '' },
] as DemandReasonConfig[];
const line = (o: Partial<PurchasePrepItem> = {}): PurchasePrepItem => ({
  id: 'l1', itemCode: 'A', team: 'TEAM_2', quantity: 5, source: 'MANUAL', addedBy: 'EMP-1', addedAt: '', demandType: 'MP',
  usageStart: '2027-01-10', usageEnd: '2027-01-20',
  processStep: 'PE', machineLines: ['Line #204'],
  problemDescription: 'Vacuum leak on head 1', currentSituation: 'Line running, 2 EA buffer',
  purchaseReason: 'DEGRADED', whyNew: ['NO_STOCK'],
  quoteSpec: { chemical: 'N', specOrder: 'STANDARD', viDescription: 'Tên hàng tiếng Việt: Con lăn' }, ...o,
});
const ctx = { openRequisitions: [], demandReasons: reasons, today: new Date('2026-11-23T00:00:00Z') };

describe('checkLine', () => {
  it('gives every message a key that both languages translate, with the same values', () => {
    const lookupIn = (lang: 'en' | 'vi', key: string) =>
      key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], translations[lang]);
    const bad = line({
      quantity: 3.5, urgent: true, demandType: 'XX', purchaseReason: 'XX', processStep: undefined, machineLines: [],
      problemDescription: 'x', currentSituation: '', bufferQuantityOnLine: -1, usageStart: '2026-11-01', usageEnd: '2026-10-01',
      neededBy: '2026-11-01', spq: -1, substituteType: 'CUSTOM',
    });
    const issues = [
      ...checkLine(line(), item(), { ...ctx, ebomRegistered: () => false }).issues,
      ...checkLine(bad, item({ interlock_stop_po: true, unit_price_status_code: 'UP004', transfer_qty: 2, min_order_qty: 4 }), ctx).issues,
      ...checkLine(line({ quantity: 6, spq: 4 }), item({ min_order_qty: 4 }), ctx).issues,
      ...checkLine(line(), null, ctx).issues,
      ...checkLine(line({ purchaseReason: undefined }), item(), ctx).issues,
      ...checkLine(line({ purchaseReason: 'BREAKDOWN', whyNew: undefined }), item(), ctx).issues,
      ...checkLine(line({ purchaseReason: 'PM_USAGE' }), item(), ctx).issues,
      ...checkLine(line({ purpose: 'QUOTE_ONLY', quoteDueDate: '2026-11-01', quantity: 3 }), item({ interlock_disuse: true }), ctx).issues,
      ...checkLine(line({ purpose: 'QUOTE_ONLY' }), item(), ctx).issues,
    ];
    expect(issues.length).toBeGreaterThan(15);
    for (const i of issues) {
      expect(i.key, i.message).toBeTruthy();
      const en = lookupIn('en', i.key!);
      const vi = lookupIn('vi', i.key!);
      expect(typeof en, i.key).toBe('string');
      expect(typeof vi, i.key).toBe('string');
      // The English text is the key's English template filled with the issue's values (the MOQ pool
      // message spells its plural as "request(s)" in the template).
      const filled = (en as string).replace(/\{\{(\w+)\}\}/g, (_, v) => String(i.vars?.[v] ?? ''));
      if (i.key !== 'purchasePrep.issue.moqPool') expect(filled).toBe(i.message);
    }
  });

  it('passes a clean line', () => {
    expect(checkLine(line(), item(), ctx)).toEqual({ level: 'OK', issues: [] });
  });

  it('blocks disuse, missing reason, zero quantity and unknown codes; Stop PO and no price only warn', () => {
    expect(checkLine(line(), item({ interlock_disuse: true }), ctx).level).toBe('BLOCK');
    expect(checkLine(line(), item({ interlock_stop_po: true }), ctx).issues[0]).toMatchObject({ level: 'WARN', message: expect.stringMatching(/Active Code/) });
    expect(checkLine(line(), item({ unit_price_status_code: 'UP005' }), ctx).issues[0]).toMatchObject({ level: 'WARN', message: expect.stringMatching(/quotation/) });
    // No EMS price status: the message names none instead of showing empty brackets.
    const noStatus = checkLine(line(), item({ unit_price_status_code: '', unit_price_flag: 'Y' }), ctx).issues.find((i) => /quotation/.test(i.message));
    expect(noStatus?.message).toMatch(/^No price: /);
    expect(checkLine(line({ demandType: undefined }), item(), ctx).issues[0].message).toMatch(/required/);
    expect(checkLine(line({ quantity: 0 }), item(), ctx).level).toBe('BLOCK');
    expect(checkLine(line(), null, ctx).level).toBe('BLOCK');
  });

  it('requires a usage plan and warns when it starts inside the lead time', () => {
    expect(checkLine(line({ usageStart: undefined }), item(), ctx).issues[0].message).toMatch(/Usage plan start and end/);
    const tight = checkLine(line({ usageStart: '2026-11-25', usageEnd: '2026-11-30' }), item(), { ...ctx, leadTimeFor: () => 14 });
    expect(tight).toMatchObject({ level: 'WARN', issues: [{ level: 'WARN', field: 'usage', message: 'Lead time 14d: earliest arrival 2026-12-07' }] });
  });

  it('ties each issue to its field and checks formats, dates and packaging', () => {
    const r = checkLine(
      line({ quantity: 7.5, problemDescription: 'leak', usageStart: '2026-11-01', neededBy: '2026-11-20', spq: -1 }),
      item({ min_order_qty: 1 }),
      ctx,
    );
    const blocks = r.issues.filter((i) => i.level === 'BLOCK').map((i) => [i.field, i.message]);
    expect(blocks).toEqual([
      ['quantity', 'Quantity must be a whole number'],
      ['problemDescription', 'Describe the problem in at least 10 characters'],
      ['usage', 'Usage start is in the past'],
      ['neededBy', 'Needed-by date is in the past'],
      ['spq', 'SPQ cannot be negative'],
    ]);
    // MPQ is not checked at registration (older carts may still carry it).
    const pack = checkLine({ ...line({ quantity: 6, spq: 4, neededBy: '2027-02-01' }), mpq: 10 } as PurchasePrepItem, item({ min_order_qty: 1 }), ctx);
    expect(pack.level).toBe('WARN');
    expect(pack.issues.map((i) => [i.field, i.fixQty])).toEqual([
      ['neededBy', undefined],
      ['spq', 8],
    ]);
  });

  it('blocks lines that break the Settings links and bad substitutes', () => {
    const linkProblems = () => [{ field: 'processStep' as const, message: 'Process B & C Team does not handle PE' }];
    const r = checkLine(line(), item(), { ...ctx, linkProblems });
    expect(r).toEqual({ level: 'BLOCK', issues: [{ level: 'BLOCK', field: 'processStep', message: 'Process B & C Team does not handle PE' }] });
    const lookup = (c: string) => (c === 'QCAC06726' ? BASE : null);
    // substituteCode is the code first chosen; buying another code needs it, and a reason for a custom code.
    const custom = checkLine(line({ substituteType: 'CUSTOM' }), item(), { ...ctx, lookup });
    expect(custom.issues.map((i) => i.message)).toEqual(['Missing the code this line replaces', 'Give the reason for buying another code']);
    expect(checkLine(line({ substituteType: 'CUSTOM', substituteCode: 'QCAC06726', substituteReason: 'Same spec' }), item(), { ...ctx, lookup }).level).toBe('OK');
  });

  it('requires the full registration fields: process, lines, problem and line status', () => {
    const empty = line({ processStep: undefined, machineLines: [], problemDescription: ' ', currentSituation: undefined });
    expect(checkLine(empty, item(), ctx).issues.map((i) => i.message)).toEqual([
      'Process is required',
      'Select at least one line',
      'Problem description is required',
      'Line status / buffer stock is required',
    ]);
  });

  it('warns about open requisitions and twin lines only for the same team and process', () => {
    const otherTeam = { ...ctx, openRequisitions: [{ itemCode: 'A', team: 'TEAM_BC', code: 'REQ-2026-009' }] };
    expect(checkLine(line(), item(), otherTeam).level).toBe('OK');
    const twin = line({ id: 'l2' });
    expect(checkLine(line(), item(), { ...ctx, cartLines: [line(), twin] }).issues[0].message).toMatch(/Another line in prep/);
    const otherProcess = line({ id: 'l3', processStep: 'PA' });
    expect(checkLine(line(), item(), { ...ctx, cartLines: [line(), otherProcess] }).level).toBe('OK');
  });

  it('only warns when the code is not registered in the equipment parts of the process', () => {
    const notIn = checkLine(line(), item(), { ...ctx, ebomRegistered: () => false });
    expect(notIn).toMatchObject({ level: 'WARN', issues: [{ field: 'item', key: 'purchasePrep.issue.notInEbom', vars: { process: 'PE' } }] });
    expect(checkLine(line(), item(), { ...ctx, ebomRegistered: () => true }).level).toBe('OK');
    // Unknown (not loaded yet) and "any process" are not checked.
    expect(checkLine(line(), item(), { ...ctx, ebomRegistered: () => undefined }).level).toBe('OK');
    expect(checkLine(line({ processStep: ANY_PROCESS }), item(), { ...ctx, ebomRegistered: () => false }).issues.map((i) => i.key)).not.toContain('purchasePrep.issue.notInEbom');
  });

  it('asks a purchase of a code without a price for what the purchaser quotes from', () => {
    const blocks = (l: PurchasePrepItem, i: NexacroItemInfo) => checkLine(l, i, ctx).issues.filter((x) => x.level === 'BLOCK').map((x) => x.field);
    expect(blocks(line({ quoteSpec: undefined }), item({ unit_price_status_code: 'UP004' }))).toEqual(['chemical', 'specOrder', 'viDescription']);
    expect(blocks(line({ quoteSpec: undefined }), item())).toEqual([]);
  });

  it('reads the single line stored by older carts', () => {
    expect(checkLine(line({ machineLines: undefined, machineLine: 'Line #201' }), item(), ctx).level).toBe('OK');
  });

  it('warns with a fix for MOQ, and for open requisitions, missing price and WH2 stock', () => {
    const c = { ...ctx, openRequisitions: [{ itemCode: 'A', team: 'TEAM_2', code: 'REQ-2026-001' }] };
    const r = checkLine(line({ quantity: 7 }), item({ unit_price_status_code: 'UP004', transfer_qty: 3 }), c);
    expect(r.level).toBe('WARN');
    expect(r.issues[0]).toMatchObject({ fixQty: 10 });
    expect(r.issues.map((i) => i.message).join('|')).toMatch(/REQ-2026-001.*Complete RFQ.*WH2 has 3/);
  });
});

describe('quote line', () => {
  const quote = (o: Partial<PurchasePrepItem> = {}) =>
    line({
      purpose: 'QUOTE_ONLY', quotePurpose: 'BUDGET', quoteDueDate: '2026-12-15',
      quoteSpec: { chemical: 'N', specOrder: 'STANDARD', viDescription: 'Tên hàng tiếng Việt: Con lăn' },
      demandType: undefined, purchaseReason: undefined, whyNew: undefined, usageStart: undefined, usageEnd: undefined,
      processStep: undefined, machineLines: [], problemDescription: undefined, currentSituation: undefined, ...o,
    });
  const fields = (l: PurchasePrepItem, i = item({ unit_price_status_code: 'UP004' })) => checkLine(l, i, ctx).issues.map((x) => `${x.level} ${x.field}`);

  it('needs no reason, usage plan or place of use: only why and by when', () => {
    expect(checkLine(quote(), item({ unit_price_status_code: 'UP004' }), ctx)).toEqual({ level: 'OK', issues: [] });
    expect(fields(quote({ quotePurpose: undefined, quoteDueDate: undefined }))).toEqual(['BLOCK quotePurpose', 'BLOCK quoteDueDate']);
    expect(fields(quote({ quoteDueDate: '2026-11-01' }))).toEqual(['BLOCK quoteDueDate']);
  });

  it('needs what the purchaser quotes from: chemical, standard or special, the Vietnamese description', () => {
    expect(fields(quote({ quoteSpec: { viDescription: '  ', drawingSubmitter: 'Employee 001' } }))).toEqual([
      'BLOCK chemical', 'BLOCK specOrder', 'BLOCK viDescription',
    ]);
  });

  it('only warns for MOQ, disuse and a code that already has a price', () => {
    expect(checkLine(quote({ quantity: 3 }), item({ interlock_disuse: true }), ctx).issues.map((x) => x.level)).toEqual(['WARN', 'WARN', 'WARN']);
  });

  it('still checks a process that is given against the requestor\'s right', () => {
    expect(fields(quote({ processStep: 'PE' }))).toEqual([]);
    expect(checkLine(quote({ processStep: 'PE' }), item({ unit_price_status_code: 'UP004' }), { ...ctx, allowedProcesses: [ANY_PROCESS] }).level).toBe('BLOCK');
  });
});

describe('applyBulkFields', () => {
  const lines = [line({ id: 'a', itemCode: 'A', machineName: 'OLD' }), line({ id: 'b', itemCode: 'B', machineName: 'KEEP' })];

  it('writes only non-empty fields to selected lines, treating empty lists as unchanged', () => {
    const out = applyBulkFields(lines, new Set(['a']), { machineName: 'NEW', machineLines: [], problemDescription: '' }, reasons);
    expect(out[0]).toMatchObject({ machineName: 'NEW', machineLines: ['Line #204'], problemDescription: 'Vacuum leak on head 1' });
    expect(out[1].machineName).toBe('KEEP');
    expect(applyBulkFields(lines, new Set(['a']), { machineLines: ['Line #601'] }, reasons)[0].machineLines).toEqual(['Line #601']);
  });

  it('sets the reason default priority unless a priority is given', () => {
    expect(applyBulkFields(lines, new Set(['a']), { demandType: 'BM' }, reasons)[0].priority).toBe('URGENT');
    expect(applyBulkFields(lines, new Set(['a']), { demandType: 'BM', priority: 'LOW' }, reasons)[0].priority).toBe('LOW');
  });
});

describe('parseDelimited', () => {
  it('handles tabs from Excel, quoted commas, escaped quotes, CRLF and BOM', () => {
    expect(parseDelimited('\uFEFFa\tb\r\n1\t2\r\n\r\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseDelimited('a,b\n"x, y","say ""hi"""')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    expect(parseDelimited('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('requestor process', () => {
  it('lets a requestor register only for their own process or any process; admin for every process', () => {
    expect(requestableProcesses('REQUESTOR', 'PE')).toEqual(['PE', ANY_PROCESS]);
    expect(requestableProcesses('ADMIN', 'PE')).toBeUndefined();
    expect(requestableProcesses('LEC', ANY_PROCESS)).toBeUndefined();
    expect(requestableProcesses('LEC', 'PE')).toEqual(['PE', ANY_PROCESS]);
    const allowed = requestableProcesses('REQUESTOR', 'PE');
    expect(checkLine(line(), item(), { ...ctx, allowedProcesses: allowed }).level).toBe('OK');
    expect(checkLine(line({ processStep: ANY_PROCESS }), item(), { ...ctx, allowedProcesses: allowed }).level).toBe('OK');
    expect(checkLine(line({ processStep: 'PA' }), item(), { ...ctx, allowedProcesses: allowed }).issues).toMatchObject([
      { level: 'BLOCK', field: 'processStep', message: 'You can only request for PE or any process' },
    ]);
  });
});

describe('urgent flag', () => {
  it('needs the reason it is urgent', () => {
    expect(checkLine(line({ urgent: true }), item(), ctx).issues).toContainEqual(expect.objectContaining({ level: 'BLOCK', field: 'urgent', message: 'Say why it is urgent' }));
    expect(checkLine(line({ urgent: true, urgentReason: 'Line 204 stopped' }), item(), ctx).level).toBe('OK');
  });
});

describe('MOQ across requests', () => {
  it('finds requests that only reach MOQ together', () => {
    expect(moqPool(3, 10, [{ ref: 'REQ-1', quantity: 7 }])).toEqual({ moq: 10, quantity: 3, total: 10, roundedTotal: 10, peers: [{ ref: 'REQ-1', quantity: 7 }] });
    expect(moqPool(3, 10, [{ ref: 'REQ-1', quantity: 8 }])?.roundedTotal).toBe(20);
    expect(moqPool(3, 10, [{ ref: 'REQ-1', quantity: 2 }])).toBeNull(); // still below MOQ together
    expect(moqPool(10, 10, [{ ref: 'REQ-1', quantity: 3 }])).toBeNull(); // meets MOQ alone
    expect(moqPool(3, 1, [{ ref: 'REQ-1', quantity: 3 }])).toBeNull();
  });

  it('tells the requestor LEC reviews them together instead of rounding up, counting only requests not ordered yet', () => {
    const open = (status: 'SUBMITTED' | 'ORDERED') => ({ ...ctx, openRequisitions: [{ itemCode: 'A', team: 'TEAM_BC', code: 'REQ-9', quantity: 4, status }] });
    const pooled = checkLine(line({ quantity: 3 }), item({ min_order_qty: 5 }), open('SUBMITTED')).issues[0];
    expect(pooled).toMatchObject({ field: 'quantity', fixQty: undefined });
    expect(pooled.message).toMatch(/with 1 other request for this code the total is 7: LEC reviews them together/);
    expect(checkLine(line({ quantity: 3 }), item({ min_order_qty: 5 }), open('ORDERED')).issues[0]).toMatchObject({ fixQty: 5 });
    const cart = [line({ quantity: 3 }), line({ id: 'l2', quantity: 2, team: 'TEAM_BC' })];
    expect(checkLine(cart[0], item({ min_order_qty: 5 }), { ...ctx, cartLines: cart }).issues[0].message).toMatch(/total is 5/);
  });
});
