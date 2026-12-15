import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { clearViewState } from './hooks/useViewState';
import { NEXACRO_ITEMS_DB } from './data/nexacroItems';
import replenishmentFixture from './test/fixtures/replenishment.json';

/** The sidebar entry with this label (the same words may appear elsewhere on the page). */
function nav(label: string): Promise<HTMLElement> {
  return waitFor(() => {
    const hit = screen.getAllByRole('navigation').flatMap((n) => within(n).queryAllByText(label, { exact: true }));
    if (hit.length === 0) throw new Error(`No sidebar entry '${label}'`);
    return hit[0];
  }, { timeout: 5000 });
}

// jsdom on this Node version exposes no usable localStorage; same mock as usePersistentState.test.ts.
const store: Record<string, string> = {};
const storageMock = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() {
    return Object.keys(store).length;
  },
};
Object.defineProperty(window, 'localStorage', { value: storageMock, writable: true });
Object.defineProperty(globalThis, 'localStorage', { value: storageMock, writable: true });

/** End-to-end smoke test of the purchase flow in jsdom: lookup -> cart -> rule -> bulk reason -> requisitions. */
// EMS simulator stand-in: one PRV in "Confirm PO Review" for any item.
let emsCalls = 0;
const emsResponse = {
  params: { ErrorCode: '0', errorCode: '1' },
  datasets: {
    ds_param: {
      cols: ['prvNo', 'prvStatus', 'prvStatusCode', 'item', 'requestQty', 'poNo', 'receivingQty'],
      rows: [['Q2405-2244838', 'Confirm PO Review', 'QP007', 'ANY', '3', '', '']],
    },
  },
};

/** Progress shows a requestor only their own requisitions at first: show everyone's (sample data). */
function showAllRequests(onlyMine: HTMLElement): void {
  if ((onlyMine as HTMLInputElement).checked) fireEvent.click(onlyMine);
}

/** Q-Code lookup starts empty: paste codes into the list and search. */
async function pasteCodes(codes: string[]): Promise<void> {
  const box = await screen.findByLabelText('Q-Code list', {}, { timeout: 5000 });
  expect((box as HTMLTextAreaElement).value).toBe(''); // no built-in sample codes
  fireEvent.change(box, { target: { value: codes.join('\n') } });
  fireEvent.click(screen.getByRole('button', { name: /^Search \(\d+\)$/ }));
}

describe('purchase registration flow', () => {
  beforeEach(() => {
    clearViewState(); // every test starts like a fresh page
    // The purchase flow is tested without the login screen (covered by LoginGate.test.tsx).
    vi.stubEnv('VITE_AUTH_DISABLED', 'true');
    localStorage.clear();
    // Flows below start without the sample rules, groups and names (master data stays).
    localStorage.setItem('ops_procurement_replenishment_rules_v2', '[]');
    localStorage.setItem('ops_procurement_substitute_groups_v1', '[]');
    localStorage.setItem('ops_procurement_item_custom_names', '{}');
    localStorage.setItem('ops_procurement_lead_times_v1', '{}');
    // Every test starts on the home page (jsdom keeps the URL between tests).
    window.history.replaceState({}, '', '/');
    vi.stubGlobal('open', vi.fn()); // mail links (jsdom has no window.open)
    emsCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        emsCalls++;
        return new Response(JSON.stringify(emsResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('adds codes to the cart, applies a demand reason in bulk and creates requisitions', async () => {
    // A requestor registers only for their own process (here PA) or for any process.
    localStorage.setItem('ops_procurement_current_process', 'PA'); // the user's process (Header)
    render(<App />);

    await pasteCodes(['Q00001', 'Q00002', 'QCAC06726', 'QCAD08935', 'QCAC36897', 'QCAC25569', 'QCAD91015', 'QCAD50267']);
    const checkbox = await screen.findByLabelText('Select QCAD08935', {}, { timeout: 5000 });
    const lookupRow = checkbox.closest('tr')!;

    // Register a minimum-stock rule from the row action.
    fireEvent.click(within(lookupRow).getByTitle('Register rule'));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Register replenishment rule')).toBeTruthy();
    // A code without a custom name can be named while registering the rule.
    fireEvent.change(within(drawer).getByLabelText(/Custom name/), { target: { value: 'Vacuum pad 7mm (PE head)' } });
    fireEvent.click(within(drawer).getByText('Save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(JSON.parse(localStorage.getItem('ops_procurement_replenishment_rules_v2') ?? '[]')).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('ops_procurement_item_custom_names') ?? '{}')).toEqual({ QCAD08935: 'Vacuum pad 7mm (PE head)' });

    // Select two rows and add them to purchase prep with the bulk bar.
    fireEvent.click(screen.getByLabelText('Select QCAD08935'));
    fireEvent.click(screen.getByLabelText('Select QCAC36897'));
    fireEvent.click(screen.getByText('Add to purchase prep'));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('ops_procurement_purchase_prep_v2') ?? '[]')).toHaveLength(2),
    );

    // Purchase registration is its own screen now.
    fireEvent.click(await nav('Registration'));
    await screen.findByText(/Apply to 2 selected lines/, {}, { timeout: 5000 });

    // Bulk-apply reason and usage plan to both lines.
    fireEvent.change(screen.getByLabelText('Bulk demand reason'), { target: { value: 'MP' } });
    fireEvent.change(screen.getByLabelText('Bulk usage start'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Bulk usage end'), { target: { value: '2027-03-31' } });
    // The remaining registration fields, in bulk too.
    fireEvent.click(screen.getByText(/More fields/));
    // Process, line and EM No come from Settings; the EM No is on #201 / PA in the master.
    expect(screen.queryByRole('button', { name: 'PE', pressed: false })).toBeNull();
    expect(screen.getByRole('button', { name: 'Any process', pressed: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'PA', pressed: false }));
    fireEvent.click(screen.getByRole('button', { name: '#201', pressed: false }));
    fireEvent.change(screen.getByLabelText('EM No (14 chars) *'), { target: { value: 'fabmtl21101101' } });
    expect(screen.getByText((_, el) => el?.textContent === '#201 · PA · CLEAN › LOADING › BUFFER STAGE 1-1')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bulk problem description'), { target: { value: 'Vacuum leak on bonding head' } });
    fireEvent.change(screen.getByLabelText('Bulk line status'), { target: { value: 'Line running, 2 EA buffer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => {
      const cart = JSON.parse(localStorage.getItem('ops_procurement_purchase_prep_v2') ?? '[]');
      expect(
        cart.every(
          (l: { demandType?: string; usageStart?: string; emNo?: string; machineLines?: string[]; processStep?: string }) =>
            l.demandType === 'MP' && l.usageStart === '2027-03-01' && l.emNo === 'FABMTL21101101' &&
            l.processStep === 'PA' && l.machineLines?.includes('#201'),
        ),
      ).toBe(true);
    });

    // Expanding a line shows the full registration form for it.
    fireEvent.click(screen.getAllByText('QCAD08935')[0].closest('tr')!);
    expect(await screen.findByText('Part information')).toBeTruthy();
    expect(screen.getByText('Process, lines & equipment')).toBeTruthy();
    expect(screen.getByText('Quantity & packaging')).toBeTruthy();
    expect(screen.getByText('Substitutes (suggested code changes)')).toBeTruthy();
    expect(screen.queryByText('MPQ')).toBeNull();
    expect(screen.queryByLabelText('Other code')).toBeNull();
    expect(screen.getAllByLabelText('Machine').length).toBeGreaterThan(0);
    expect((screen.getByLabelText('Problem description / defect symptoms *') as HTMLTextAreaElement).value).toBe('Vacuum leak on bonding head');

    // The same code can be bought again by another team for another process.
    fireEvent.click(screen.getByLabelText('Duplicate QCAD08935'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('ops_procurement_purchase_prep_v2') ?? '[]')).toHaveLength(3));
    expect(screen.getAllByText('Another line in prep has the same team, process and EM No').length).toBeGreaterThan(0);
    // A line's team is the requestor's own team (no per-line team): the copy is removed again.
    fireEvent.click(screen.getAllByLabelText('Remove QCAD08935')[1]);
    await waitFor(() => expect(JSON.parse(localStorage.getItem('ops_procurement_purchase_prep_v2') ?? '[]')).toHaveLength(2));
    expect(screen.queryByText('Another line in prep has the same team, process and EM No')).toBeNull();

    // Submit both lines and confirm.
    const create = screen.getByRole('button', { name: /^Create \d+ requisition/ });
    const ready = Number(create.textContent?.match(/\d+/)?.[0]);
    expect(ready).toBe(2);
    fireEvent.click(create);
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));

    // Requisitions live in memory only; check the toast and that submitted lines left the cart.
    const toast = await screen.findByText((text) => text.startsWith(`Created ${ready} requisition`) && text.includes('BATCH-'));
    const batchId = toast.textContent!.slice(toast.textContent!.indexOf('BATCH-')).replace(')', '');
    expect(JSON.parse(localStorage.getItem('ops_procurement_purchase_prep_v2') ?? '[]')).toHaveLength(2 - ready);

    // Progress tracking: find the batch, open a requisition, EMS status is read.
    fireEvent.click(await nav('Progress'));
    fireEvent.change(await screen.findByLabelText('Search requisitions', {}, { timeout: 5000 }), { target: { value: batchId } });
    const rows = await screen.findAllByText(/^REQ-2026-/);
    expect(rows).toHaveLength(ready);
    fireEvent.click(rows[0]);
    await screen.findByText('Confirm PO Review (QP007)');
    expect(emsCalls).toBeGreaterThan(0);

    // The engineer's usage plan travelled with the requisition and is still editable.
    expect((screen.getByLabelText('Usage start') as HTMLInputElement).value).toBe('2027-03-01');
    expect((screen.getByLabelText('ETA') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);

    // LEC re-schedules and enters ETD / ETA later than the usage start.
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    fireEvent.click((await screen.findAllByText(/^REQ-2026-/))[0]);
    fireEvent.change(await screen.findByLabelText('Re-scheduled start'), { target: { value: '2027-03-05' } });
    fireEvent.change(screen.getByLabelText('ETD'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('ETA'), { target: { value: '2027-03-09' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and notify engineer' }));
    await screen.findByText(/ETA 2027-03-09 is after the planned usage start 2027-03-05/);
  }, 30000);

  it('acts on selected rules from the floating selection bar, offering only what applies', async () => {
    localStorage.setItem('ops_procurement_replenishment_rules_v2', JSON.stringify(replenishmentFixture.rules));
    render(<App />);
    fireEvent.click(await nav('Suggestions'));
    fireEvent.click(await screen.findByRole('tab', { name: /Rules/ }));
    fireEvent.click(await screen.findByLabelText(/^Select QDAC77617 /, {}, { timeout: 5000 }));
    let bar = screen.getByRole('toolbar', { name: '1 selected' });
    expect(within(bar).getByRole('button', { name: /Pause/ })).toBeTruthy();
    expect(within(bar).queryByRole('button', { name: /Resume/ })).toBeNull();

    fireEvent.click(screen.getByLabelText(/^Select QDAE31553 /)); // a paused rule
    bar = screen.getByRole('toolbar', { name: '2 selected' });
    fireEvent.click(within(bar).getByRole('button', { name: /Pause/ }));
    bar = screen.getByRole('toolbar', { name: '2 selected' });
    expect(within(bar).queryByRole('button', { name: /Pause/ })).toBeNull();
    expect(within(bar).getByRole('button', { name: /Resume/ })).toBeTruthy();

    fireEvent.click(within(bar).getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('toolbar', { name: /selected/ })).toBeNull();
  }, 20000);

  it('keeps rules read-only for LEC and imports rules from Excel for engineers', async () => {
    render(<App />);
    fireEvent.click(await nav('Suggestions'));
    fireEvent.click(await screen.findByRole('tab', { name: /Rules/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Import$/ }, { timeout: 5000 }));
    // Older files use the column keys; the template now has readable titles. Both import.
    const text = screen.getByLabelText('Pasted table');
    fireEvent.change(text, { target: { value: 'qcode\tMin stock\tlead_time_days\nQCAC06726\t10\t21\nNOPE\t5\t' } });
    fireEvent.click(screen.getByText('Check rows'));
    await screen.findByText('1 new');
    expect(screen.getByText('1 error')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download rows with errors (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import (1)' }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('ops_procurement_replenishment_rules_v2') ?? '[]')).toHaveLength(1),
    );
    expect(JSON.parse(localStorage.getItem('ops_procurement_lead_times_v1') ?? '{}')).toEqual({ QCAC06726: 21 });

    // The header cart is for engineers; LEC does not register purchases, so it is not shown.
    expect(screen.getByTitle('Purchase prep')).toBeTruthy();
    // LEC: rules are read-only, substitute groups are editable.
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    await screen.findByText(/Rules are maintained by engineers/);
    expect(screen.queryByRole('button', { name: /^Import$/ })).toBeNull();
    expect(screen.queryByTitle('Purchase prep')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Substitute groups/ }));
    expect(await screen.findByRole('button', { name: /New group/ })).toBeTruthy();

    // LEC imports a list of interchangeable codes: one row per group.
    const grouped = new Set(replenishmentFixture.groups.flatMap((g) => g.codes));
    const [a, b] = Object.keys(NEXACRO_ITEMS_DB).filter((c) => !grouped.has(c));
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: `${a}\t${b}\n${a}\tNOPE` } });
    fireEvent.click(screen.getByText('Check rows'));
    expect(screen.getByText('Groups that can be imported: 1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import (1)' }));
    await waitFor(() => {
      const groups = JSON.parse(localStorage.getItem('ops_procurement_substitute_groups_v1') ?? '[]') as { name: string; codes: string[] }[];
      expect(groups.find((g) => g.name === `LEC-${a}`)?.codes).toEqual([a, b]);
    });
  }, 20000);

  it('migrates v1 rules and cart lines (one per code, no id or team) to the current team', async () => {
    localStorage.removeItem('ops_procurement_replenishment_rules_v2');
    localStorage.setItem(
      'ops_procurement_replenishment_rules_v1',
      JSON.stringify([{ itemCode: 'QCAC06726', minStock: 5, orderQty: 5, ownerId: 'EMP-1', ownerName: 'x', createdAt: 'c', updatedAt: 'u' }]),
    );
    localStorage.setItem(
      'ops_procurement_purchase_prep_v1',
      JSON.stringify([{ itemCode: 'QCAD08935', quantity: 2, source: 'MANUAL', addedBy: 'EMP-1', addedAt: 'a', machineLine: '#201' }]),
    );
    render(<App />);
    fireEvent.click(await nav('Registration'));
    expect(await screen.findByLabelText('Quantity for QCAD08935', {}, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(await nav('Suggestions'));
    fireEvent.click(await screen.findByRole('tab', { name: /Rules/ }));
    expect(await screen.findByLabelText(/Select QCAC06726/)).toBeTruthy();
  }, 20000);

  it('links master data in Settings: LEC adds a process to a line, EM Nos must use known lines', async () => {
    localStorage.setItem('ops_settings_master_view', 'list');
    render(<App />);
    fireEvent.click(await nav('Settings'));
    // Engineers read the organisation; LEC maintains it, ADMIN processes and lines.
    expect(await screen.findByText(/by LEC/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add Team/ })).toBeNull();
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    expect(await screen.findByRole('button', { name: /Add Team/ })).toBeTruthy();

    // #201 now runs PE as well (ADMIN keeps the lines).
    fireEvent.change(screen.getByDisplayValue('LEC'), { target: { value: 'ADMIN' } });
    fireEvent.click(screen.getByRole('tab', { name: /Lines & Equipment/ }));
    fireEvent.click(await screen.findByText('#201'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Line processes' })).getByRole('button', { name: /^PE/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      const lines = JSON.parse(localStorage.getItem('ops_procurement_lines_v1') ?? '[]') as { id: string; processes: string[] }[];
      expect(lines.find((l) => l.id === '#201')?.processes).toContain('PE');
    });

    // LEC keeps EM Nos but not lines: a line that is not set up and an unknown process are errors.
    fireEvent.change(screen.getByDisplayValue('Admin'), { target: { value: 'APPROVER' } });
    fireEvent.click(screen.getByRole('button', { name: /^Equipment \/ EM No \(/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Import from Excel/ }));
    fireEvent.change(screen.getByLabelText('Pasted EM Nos'), {
      target: {
        value: ['em_no\tprocess\tmachine\tteam', 'FABMTL21DB0001\tPE\tPROBER\tTEAM_1', 'FABMTL99DB0001\tPE\tPROBER\tTEAM_1', 'FABMTL21DB0002\tNope\tPROBER\tTEAM_1'].join(String.fromCharCode(10)),
      },
    });
    expect(await screen.findByText('2 with errors')).toBeTruthy();
    expect(screen.getByText(/Process "Nope" is not in Setup › Processes/)).toBeTruthy();
    // The line comes from the code: 99 is #909.
    expect(screen.getByText(/Line "#909" is not set up/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    await screen.findByText(/EM Nos: 1 added, 0 updated, 2 rows skipped/);
    expect(screen.getByText('All links OK')).toBeTruthy();
  }, 20000);

  it('starts with the linked sample data on a fresh browser', async () => {
    localStorage.clear();
    render(<App />);
    // Sample rules produce suggestions; sample requisitions show up in progress tracking.
    fireEvent.click(await nav('Suggestions'));
    // Suggestions are a table as in Part lookup: one row per code, sortable columns.
    const details = await screen.findAllByLabelText(/^Details of Q/, {}, { timeout: 5000 });
    expect(details.length).toBeGreaterThan(0);
    for (const label of ['Q-Code', 'Description', 'Why', 'Verdict', 'Available', 'MOQ', 'Lead time', 'PO price', 'Qty', 'In app']) {
      expect(screen.getByRole('columnheader', { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toBeTruthy();
    }
    // The Q-Code opens the same item detail as Part lookup.
    const code = (details[0].getAttribute('aria-label') ?? '').replace('Details of ', '');
    fireEvent.click(details[0]);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getAllByText(code).length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('tab', { name: /Rules/ }));
    expect((await screen.findAllByLabelText(/^Select Q/)).length).toBeGreaterThan(10);
    // A rule's row opens the same item detail as Part lookup and Suggestions.
    const ruleRow = screen.getAllByLabelText(/^Details of Q/)[0];
    const ruleCode = (ruleRow.getAttribute('aria-label') ?? '').replace('Details of ', '');
    fireEvent.click(ruleRow);
    expect(within(await screen.findByRole('dialog')).getAllByText(ruleCode).length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('tab', { name: /Substitute groups/ }));
    expect((await screen.findAllByText(/\((CI|EOL)\)/)).length).toBeGreaterThan(0);
    fireEvent.click(await nav('Progress'));
    showAllRequests(await screen.findByLabelText('Only my requests', {}, { timeout: 5000 }));
    expect((await screen.findAllByText(/^REQ-2026-1\d\d$/, {}, { timeout: 5000 })).length).toBeGreaterThan(3);
    fireEvent.click(await nav('Settings'));
    expect(await screen.findByText('All links OK', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText(/· 5 teams ·/)).toBeTruthy();
  }, 20000);

  it('shows the command dashboard blocks and opens a workflow step in the requisitions page', async () => {
    localStorage.clear();
    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    for (const block of ['Workflow', 'My work', 'SG of the month', 'Spend by reason group', 'Monthly overview', 'Stock of requested codes', 'Purchase vs stock issue']) {
      expect(await screen.findByRole('region', { name: block }, { timeout: 5000 })).toBeTruthy();
    }
    expect(screen.getByText('Sample issue data')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: '12-month totals' })).getByText('Requisitions (12 months)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '12 months' }));
    expect(within(screen.getByRole('region', { name: 'SG of the month' })).getByText(/ – /)).toBeTruthy();
    expect(screen.queryByText('Active Requisitions')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'By process' }));
    expect(screen.getByRole('table', { name: 'Purchase vs issue by process' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Received' }));
    expect((await screen.findByRole('tab', { name: /^All/ }, { timeout: 5000 })).getAttribute('aria-selected')).toBe('true');
    window.history.pushState({}, '', '/');
  }, 20000);

  it('reviews between requestor and LEC: request info, validated correction, partial approval', async () => {
    localStorage.clear();
    render(<App />);
    const openReq = async (code: string) => {
      fireEvent.click(await nav('Progress'));
      showAllRequests(await screen.findByLabelText('Only my requests', {}, { timeout: 5000 }));
      fireEvent.change(await screen.findByLabelText('Search requisitions', {}, { timeout: 5000 }), { target: { value: code } });
      fireEvent.click(await screen.findByText(code));
      return screen.findByRole('region', { name: 'Review' });
    };
    const closeDrawer = () => fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);

    // The engineer cannot decide on their own requisition.
    let review = await openReq('REQ-2026-101');
    expect(within(review).queryByRole('button', { name: /Pass to leader review/ })).toBeNull();
    closeDrawer();

    // LEC asks about the quantity only; it waits for the requestor.
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    review = await openReq('REQ-2026-101');
    fireEvent.click(within(review).getByRole('button', { name: 'Request info' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Fields to correct' })).getByRole('button', { name: 'Quantity' }));
    fireEvent.change(within(review).getByLabelText('Question for the requestor'), { target: { value: 'Please confirm the quantity for 3 heads' } });
    fireEvent.click(within(review).getByRole('button', { name: 'Send to requestor' }));
    expect((await within(review).findAllByText(/Please confirm the quantity for 3 heads/)).length).toBeGreaterThan(0);
    closeDrawer();

    // The engineer may only change the quantity; validation blocks a wrong value.
    fireEvent.change(screen.getByDisplayValue('LEC'), { target: { value: 'REQUESTOR' } });
    review = await openReq('REQ-2026-101');
    expect(within(review).getByText('Please confirm the quantity for 3 heads')).toBeTruthy();
    expect(within(review).queryByLabelText('Demand reason')).toBeNull();
    const qty = within(review).getByLabelText(/^Qty \(/) as HTMLInputElement;
    const original = Number(qty.value);
    fireEvent.change(qty, { target: { value: '0' } });
    expect(within(review).getByText('Quantity must be greater than 0')).toBeTruthy();
    expect((within(review).getByRole('button', { name: /Resubmit to LEC/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(qty, { target: { value: String(original * 3) } });
    fireEvent.change(within(review).getByLabelText('Answer to LEC'), { target: { value: 'Three heads need one each' } });
    fireEvent.click(within(review).getByRole('button', { name: /Resubmit to LEC/ }));
    await screen.findByText('REQ-2026-101 resubmitted to LEC');
    closeDrawer();

    // Step 2 done: LEC passes the corrected requisition to the leader review.
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    review = await openReq('REQ-2026-101');
    const step = (name: RegExp) => within(within(review).getByRole('list', { name: 'Review steps' })).getByText(name).closest('li')!;
    expect(step(/LEC review/).getAttribute('aria-current')).toBe('step');
    fireEvent.click(within(review).getByRole('button', { name: /Pass to leader review/ }));
    fireEvent.click(within(review).getByRole('button', { name: 'Send to leader review' }));
    await screen.findByText('REQ-2026-101 sent to the leader review');

    // Step 3: reviewed with the leader offline; LEC enters the leader's decision (a lower quantity needs feedback).
    fireEvent.click(within(review).getByRole('button', { name: /Enter leader decision/ }));
    expect((within(review).getByLabelText('Leader') as HTMLInputElement).value).toBe('Trinh Thi Nga');
    fireEvent.change(within(review).getByLabelText(/^Quantity approved by the leader/), { target: { value: String(original) } });
    fireEvent.click(within(review).getByRole('button', { name: 'Save decision' }));
    expect(await within(review).findByText('Give a reason for approving a lower quantity')).toBeTruthy();
    fireEvent.change(within(review).getByLabelText('Decision feedback'), { target: { value: 'One spare is enough for now' } });
    fireEvent.click(within(review).getByRole('button', { name: 'Save decision' }));
    await screen.findByText('Leader decision saved for REQ-2026-101');
    expect(step(/Requestor confirms/).getAttribute('aria-current')).toBe('step');
    closeDrawer();

    // The requestor confirms the final content.
    fireEvent.change(screen.getByDisplayValue('LEC'), { target: { value: 'REQUESTOR' } });
    review = await openReq('REQ-2026-101');
    expect(within(review).getAllByText(/Trinh Thi Nga approved/).length).toBeGreaterThan(0);
    expect(within(review).queryByLabelText(/^Qty \(/)).toBeNull(); // nothing to edit, only confirm
    fireEvent.click(within(review).getByRole('button', { name: /Confirm$/ }));
    await screen.findByText('REQ-2026-101 confirmed: sent to the cost team review');
    closeDrawer();

    // Step 4: cost team through LEC, then LEC confirms.
    fireEvent.change(screen.getByDisplayValue('Engineer'), { target: { value: 'APPROVER' } });
    review = await openReq('REQ-2026-101');
    fireEvent.click(within(review).getByRole('button', { name: /Enter cost team decision/ }));
    fireEvent.change(within(review).getByLabelText('Cost team member'), { target: { value: 'Cost team (Lan)' } });
    fireEvent.click(within(review).getByRole('button', { name: 'Save decision' }));
    await screen.findByText('Cost team decision saved for REQ-2026-101');
    fireEvent.click(within(review).getByRole('button', { name: /Confirm & approve/ }));
    fireEvent.click(within(review).getByRole('button', { name: 'Confirm approval' }));
    await screen.findByText('REQ-2026-101 approved');
    for (const text of ['Resubmitted', 'Leader decision', 'Requestor confirmed', 'Cost team decision']) {
      expect(within(review).getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(within(review).queryByRole('button', { name: /Confirm & approve/ })).toBeNull();
    closeDrawer();

    // After approval the requestor can still move the usage dates, with a reason.
    fireEvent.change(screen.getByDisplayValue('LEC'), { target: { value: 'REQUESTOR' } });
    await openReq('REQ-2026-101');
    const start = (await screen.findByLabelText('Usage start')) as HTMLInputElement;
    fireEvent.change(start, { target: { value: '2027-06-01' } });
    fireEvent.change(screen.getByLabelText('Usage end'), { target: { value: '2027-06-30' } });
    const update = screen.getByRole('button', { name: 'Update usage plan' }) as HTMLButtonElement;
    expect(update.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason for the usage change'), { target: { value: 'Line build moved to June' } });
    fireEvent.click(update);
    await screen.findByText('Usage plan updated for REQ-2026-101; LEC is informed');
    expect(screen.getAllByText(/Reason: Line build moved to June/).length).toBeGreaterThan(0);
  }, 40000);

  it('records a leader review meeting for every item waiting for the leader', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Review'));
    fireEvent.click(await screen.findByRole('tab', { name: /Leader review/ }));
    const section = await screen.findByRole('region', { name: 'Leader review session' });
    const decisions = within(section).getAllByLabelText(/^Leader decision for /);
    expect(decisions).toHaveLength(9);

    // The over purchase marked in the LEC review shows with its common reason.
    expect(within(section).getByText('Over · Setup')).toBeTruthy();

    // Each part shows its stock next to the quantity asked; opening it shows picture, part data and stock detail.
    expect(within(section).getAllByLabelText('Stock').length).toBeGreaterThan(0);
    fireEvent.click(within(section).getByRole('button', { name: 'Open all items' }));
    expect(within(section).getAllByText('Stock and incoming').length).toBeGreaterThan(0);
    expect(within(section).getAllByText('Other open requests for this code').length).toBeGreaterThan(0);
    fireEvent.click(within(section).getAllByRole('button', { name: 'Larger picture' })[0]);
    // The preview has the X and the Close button of its footer.
    expect((await screen.findAllByRole('button', { name: 'Close' })).length).toBe(2);
    expect(screen.queryByText('Proceed with Requisition')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]);
    // Everything the requestor entered, per requisition.
    fireEvent.click(within(section).getAllByRole('button', { name: 'All details' })[0]);
    expect(within(section).getAllByLabelText(/^Details of REQ-/)).toHaveLength(1);
    expect(within(section).getByText('3. Problem')).toBeTruthy();

    // A rejection needs the leader's feedback; nothing is recorded until it is there.
    fireEvent.change(decisions[0], { target: { value: 'REJECT' } });
    fireEvent.click(within(section).getByRole('button', { name: /Record session \(9\)/ }));
    expect((await within(section).findByRole('alert')).textContent).toContain("Enter the leader's feedback");
    fireEvent.change(within(section).getAllByLabelText(/^Leader feedback for /)[0], { target: { value: 'Use the stock first' } });
    fireEvent.click(within(section).getByRole('button', { name: /Record session \(9\)/ }));
    expect(await screen.findByText(/recorded: 8 approved, 0 sent back for changes, 1 rejected/)).toBeTruthy();
    expect(await screen.findByText(/No requisitions are waiting for the leader review/)).toBeTruthy();
  }, 20000);

  it('lets the leader filter processes and reasons, group the items and keep the month within its SG target', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    // The team LEC enters a tiny department SG for every team in Settings > SG targets: the month is over.
    fireEvent.click(await nav('Settings'));
    fireEvent.click(await screen.findByRole('tab', { name: /Purchase policy/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /SG targets/ }));
    const targets = await screen.findByRole('region', { name: 'SG targets' });
    await waitFor(() => expect(targets.textContent).toContain('DEPT'));
    // A tiny department target for every team this month, as if saved from the grid.
    const month = new Date().toISOString().slice(0, 7);
    const teamIds = [...(within(targets).getByLabelText('SG team') as HTMLSelectElement).options].map((o) => o.value);
    localStorage.setItem(
      'ops_procurement_sg_targets_v2',
      JSON.stringify({ [month]: Object.fromEntries(teamIds.map((id) => [id, { teamTarget: 1, targets: {}, overReasons: {} }])) }),
    );
    fireEvent.click(await nav('Review'));
    fireEvent.click(await screen.findByRole('tab', { name: /Leader review/ }));
    const section = await screen.findByRole('region', { name: 'Leader review session' });
    const all = within(section).getAllByLabelText(/^Leader decision for /).length;

    // The same overview as the appraisal preparation: a cell filters, the blocks can be pinned.
    const matrix = within(section).getByLabelText('Leader review overview');
    fireEvent.click(within(matrix).getAllByRole('button', { name: /^Process / })[0]);
    expect(within(section).getAllByLabelText(/^Leader decision for /).length).toBeLessThanOrEqual(all);
    fireEvent.click(within(matrix).getByRole('button', { name: 'All processes and reasons' }));
    expect(within(section).getAllByLabelText(/^Leader decision for /)).toHaveLength(all);
    fireEvent.click(within(section).getByRole('button', { name: 'Pin overview', pressed: false }));
    fireEvent.click(within(section).getByRole('button', { name: 'Unpin overview', pressed: true }));
    // ⚑ in the overview opens the over purchases behind it, with their reason.
    fireEvent.click(within(matrix).getByRole('button', { name: 'Over purchases all processes all groups' }));
    const overDetail = within(section).getByRole('region', { name: 'Over purchase detail' });
    expect(overDetail.textContent).toContain('Setup');
    fireEvent.click(within(overDetail).getAllByRole('button', { name: /^REQ-/ })[0]);
    expect(within(section).getAllByLabelText(/^Details of REQ-/).length).toBeGreaterThan(0);
    // Grouped by LEC's reason group by default: one header per group, one not grouped yet.
    const headers = section.querySelectorAll('[data-section]');
    expect(headers.length).toBeGreaterThan(0);
    expect(within(section).getAllByText('Not grouped').length).toBeGreaterThan(0);

    // Picking one process keeps only its requisitions.
    const filters = within(section).getByLabelText('Leader review filters');
    const processChip = within(filters).getAllByRole('button', { pressed: false })[0];
    fireEvent.click(processChip);
    const onlyOne = within(section).getAllByLabelText(/^Leader decision for /).length;
    expect(onlyOne).toBeLessThanOrEqual(all);
    fireEvent.click(within(filters).getAllByRole('button', { name: /^All$/ })[0]);
    expect(within(section).getAllByLabelText(/^Leader decision for /)).toHaveLength(all);

    // Group by LEC's reason group (one not grouped yet), then by item.
    fireEvent.click(within(filters).getByRole('button', { name: 'Reason group' }));
    expect(section.querySelectorAll('[data-section]').length).toBeGreaterThan(0);
    expect(within(section).getAllByText('Not grouped').length).toBeGreaterThan(0);
    fireEvent.click(within(filters).getByRole('button', { name: 'Item' }));
    expect(section.querySelectorAll('[data-section]')).toHaveLength(0);

    // Targets are only shown here; the session needs the over reasons before it is recorded.
    const sg = within(section).getByLabelText('SG monthly cost target');
    expect(within(sg).queryByLabelText(/^SG target /)).toBeNull();
    const teamSelect = within(sg).getByLabelText('SG team') as HTMLSelectElement;
    const teams = [...teamSelect.options].map((o) => o.value);
    fireEvent.click(within(section).getByRole('button', { name: /Record session/ }));
    expect((await within(section).findByRole('alert')).textContent).toMatch(/over the .* SG target/);
    for (const team of teams) {
      fireEvent.change(teamSelect, { target: { value: team } });
      for (const reason of within(sg).queryAllByLabelText(/^SG over reason /)) fireEvent.change(reason, { target: { value: 'Line 204 setup' } });
    }
    fireEvent.click(within(section).getByRole('button', { name: /Record session/ }));
    expect(await screen.findByText(/recorded: \d+ approved/)).toBeTruthy();
  }, 20000);

  it('lets the LEC register Master Code and Purchaser contacts and the mail templates', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Settings'));
    fireEvent.click(await screen.findByRole('tab', { name: /Purchase policy/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /Master Code & Purchaser/ }));
    // They moved to Setup › Contacts; the mail templates open from its toolbar.
    fireEvent.click(await screen.findByRole('button', { name: /Open Setup › Contacts/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Mail templates/ }));
    const subject = screen.getAllByLabelText('Subject')[0] as HTMLInputElement;
    expect(subject.value).toContain('{count}');
    fireEvent.change(subject, { target: { value: '[Active] {code}' } });
    expect((screen.getAllByLabelText('Subject')[0] as HTMLInputElement).value).toBe('[Active] {code}');
  }, 20000);

  it('gives the LEC the whole picture: processes, reasons, SG, and reclassifies selected requisitions', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Review'));
    fireEvent.click(await screen.findByRole('tab', { name: /Appraisal prep/ }));
    const overview = await screen.findByRole('table', { name: 'LEC overview' });
    expect(screen.getByLabelText('SG monthly cost target')).toBeTruthy();
    // Both blocks fold to one line (and stay folded), and open again.
    fireEvent.click(screen.getByRole('button', { name: /^SG [0-9]{4}-[0-9]{2}/, expanded: true }));
    expect(screen.queryByLabelText('SG monthly cost target')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Process × reason/, expanded: true }));
    expect(screen.queryByLabelText('LEC overview')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^SG [0-9]{4}-[0-9]{2}/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: /^Process × reason/, expanded: false }));
    expect(screen.getByLabelText('SG monthly cost target')).toBeTruthy();
    // The spreadsheet opens first (reason group, over); the list is one click away.
    expect(screen.getByRole('button', { name: 'Spreadsheet', pressed: true })).toBeTruthy();
    expect(screen.getByLabelText('Appraisal preparation')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const all = screen.getAllByLabelText(/^Select REQ-/).length;
    // A process row keeps only that process; "All" shows everything again.
    fireEvent.click(within(overview).getAllByRole('button', { name: /^Process / })[0]);
    expect(screen.getAllByLabelText(/^Select REQ-/).length).toBeLessThanOrEqual(all);
    fireEvent.click(within(overview).getByRole('button', { name: 'All processes and reasons' }));
    expect(screen.getAllByLabelText(/^Select REQ-/)).toHaveLength(all);

    // No list beforehand: LEC names a main reason group for one selected requisition; the case of a name in use is kept.
    fireEvent.click(screen.getAllByLabelText(/^Select REQ-/)[0]);
    const bar = screen.getByRole('toolbar', { name: /selected$/ });
    fireEvent.change(within(bar).getByLabelText('Reason group for the selected items'), { target: { value: '  trial   run ' } });
    fireEvent.click(within(bar).getByRole('button', { name: /^Set group/ }));
    expect(await screen.findByText(/Reason group trial run set on 1/)).toBeTruthy();
  }, 20000);

  it('groups the LEC check by Q-code and walks the price steps: assign purchaser, EMS request, mail by list', async () => {
    localStorage.setItem(
      'ops_procurement_sourcing_contacts',
      JSON.stringify({ MASTER_CODE: [], PURCHASER: [{ employeeId: 'P1', name: 'Pat', email: 'pat@x', scope: [], active: true }] }),
    );
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Review'));
    fireEvent.click(await screen.findByRole('tab', { name: /Pre-check/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Price [1-9][0-9]*$/ }));
    // A header row only for a code with several requisitions, followed by them.
    const header = document.querySelector('[data-code-group]');
    if (header) expect((header.nextElementSibling as HTMLElement).textContent).toContain(header.getAttribute('data-code-group')!);
    expect(screen.queryByLabelText(/^Quoted unit price/)).toBeNull();

    fireEvent.click(screen.getByLabelText('Select all shown requisitions'));
    const bar = () => screen.getByRole('toolbar', { name: /selected$/ });
    // Price only: no reviewer, notify, over or reclassify buttons here.
    expect(within(bar()).queryByRole('button', { name: /^Assign reviewer/ })).toBeNull();
    expect(within(bar()).getByRole('button', { name: /^Check EMS \(/ })).toBeTruthy();
    // 1. Ask the purchase team to assign a purchaser: one mail.
    fireEvent.click(within(bar()).getByRole('button', { name: /^Ask to assign purchaser/ }));
    let dialog = screen.getByRole('dialog', { name: 'Assign a purchaser' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record mail Purchase team Pat' }));
    expect(await screen.findByText(/Asked Pat to assign a purchaser: [0-9]+ code\(s\)/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    // 2. The purchaser is assigned, 3. the RFQ requested in EMS, 4. the purchaser mailed by list.
    fireEvent.change(within(bar()).getByLabelText('Purchaser to assign'), { target: { value: 'P1' } });
    fireEvent.click(within(bar()).getByRole('button', { name: /^Assign \(/ }));
    expect(await screen.findByText(/Purchaser assigned on [1-9][0-9]* requisition/)).toBeTruthy();
    fireEvent.click(within(bar()).getByRole('button', { name: /^Request EMS \(/ }));
    expect(await screen.findByText(/RFQ requested in EMS for [1-9][0-9]* requisition/)).toBeTruthy();
    fireEvent.click(within(bar()).getByRole('button', { name: /^Mail purchaser \(/ }));
    dialog = screen.getByRole('dialog', { name: 'Price request' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record mail Purchaser Pat' }));
    expect(await screen.findByText(/Price asked from Pat: [0-9]+ code\(s\), [0-9]+ requisition\(s\)/)).toBeTruthy();
    expect(document.querySelector('[data-price-step="PRICE"]')).toBeTruthy();
  }, 20000);

  it('runs the LEC workbench through the review rules: drawer review, real fulfilment options, honest batch results', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Review'));
    expect(await screen.findByRole('tab', { name: /Pre-check/, selected: true })).toBeTruthy();
    // LEC check lists readiness for the monthly appraisal and filters on it.
    expect(screen.getByRole('columnheader', { name: 'Readiness' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Holder' })).toBeTruthy();
    const total = screen.getAllByLabelText(/^Select REQ-/).length;
    fireEvent.click(screen.getByRole('button', { name: /^Ready \d+$/ }));
    expect(screen.queryAllByLabelText(/^Select REQ-/).length).toBeLessThanOrEqual(total);
    fireEvent.click(screen.getByRole('button', { name: /^All \d+$/ }));
    expect(screen.getAllByLabelText(/^Select REQ-/)).toHaveLength(total);

    // A side drawer opens next to the list, with the same review panel as Progress tracking.
    const first = screen.getAllByLabelText(/^Select REQ-/)[0];
    fireEvent.click(first.closest('tr')!);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('region', { name: 'Review' })).toBeTruthy();
    // The review starts with the money: price, requested / approved amount, what is left to buy.
    const cost = within(drawer).getByRole('region', { name: 'Cost overview' });
    expect(within(cost).getByText('Requested')).toBeTruthy();
    expect(within(cost).getByText('To purchase')).toBeTruthy();
    expect(within(drawer).getByText(/^1 of \d+ shown$/)).toBeTruthy();
    fireEvent.click(within(drawer).getByRole('tab', { name: /Fulfilment options/ }));
    expect(within(drawer).getByText('Purchase new (PO)')).toBeTruthy();
    expect(within(drawer).getAllByText(/in EMS|to transfer|still to purchase|available|repair/).length).toBeGreaterThan(0);
    // Previous / next walk the shown list without closing the drawer.
    fireEvent.click(within(drawer).getByRole('button', { name: /Next/ }));
    expect(within(screen.getByRole('dialog')).getByText(/^2 of \d+ shown$/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Batch buttons follow the step: an open requisition offers no PO request, only review actions.
    fireEvent.click(first);
    const bar = screen.getByRole('toolbar', { name: /selected$/ });
    expect(within(bar).queryByRole('button', { name: /PO request to EMS/ })).toBeNull();
    expect(within(bar).getByRole('button', { name: /Assign reviewer \(1\)/ })).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Clear' }));

    // "Approve step" says what will happen before doing it (on a requisition ready for the appraisal).
    fireEvent.click(screen.getByRole('button', { name: /^Ready \d+$/ }));
    fireEvent.click(screen.getAllByLabelText(/^Select REQ-/)[0]);
    fireEvent.click(screen.getByRole('button', { name: /Approve step/ }));
    expect(screen.getByText(/to leader review · \d+ final approval/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/sent to the leader review, \d+ approved/)).toBeTruthy();

    // Auditors see the list read-only.
    fireEvent.change(screen.getByDisplayValue('LEC'), { target: { value: 'AUDITOR' } });
    await waitFor(() => expect(screen.queryAllByLabelText(/^Select REQ-/)).toHaveLength(0));
  }, 30000);

  const pasteAllSampleCodes = () => pasteCodes(Object.keys(NEXACRO_ITEMS_DB));

  it('pages the code list, selects a page or every match, and waits for Enter/Search before filtering', async () => {
    render(<App />);
    await pasteAllSampleCodes();
    const pager = () => screen.getByRole('navigation', { name: 'Pages' });
    const shown = () => within(pager()).getByText((_, el) => el?.tagName === 'SPAN' && /^Rows \d/.test(el.textContent ?? '')).textContent!;
    const total = Number(shown().match(/of ([\d,]+)/)![1].replace(/,/g, ''));
    fireEvent.change(within(pager()).getByLabelText('Rows per page'), { target: { value: '50' } });
    const rows = () => screen.getAllByLabelText(/^Select Q/).length;
    expect(rows()).toBe(Math.min(50, total));
    if (total > 50) {
      fireEvent.click(within(pager()).getByRole('button', { name: 'Next page' }));
      expect(shown()).toMatch(/^Rows 51–/);
      expect(rows()).toBe(Math.min(50, total - 50));
      // The header checkbox takes this page; the banner offers every match.
      fireEvent.click(screen.getByLabelText('Select all'));
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`Select all ${total.toLocaleString()} matching items`) }));
      expect(screen.getByText(/matching items are selected/)).toBeTruthy();
    }

    // The keyword is applied with Enter (or the Search button), not while typing.
    const search = screen.getByLabelText('Find in results');
    fireEvent.change(search, { target: { value: 'zzzz-no-such-part' } });
    expect(screen.queryByText('No components match the current search and filters.')).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(await screen.findByText('No components match the current search and filters.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(shown()).toMatch(/^Rows 1–/);
  }, 20000);

  it('opens the detail of a verdict on its tab; a substitute group adds its codes to the search', async () => {
    render(<App />);
    await pasteAllSampleCodes();
    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '500' } });

    // A Stop PO / Disuse reason under the verdict opens the Interlocks tab on that interlock.
    const reason = screen.getAllByRole('button', { name: /^(Stop PO|Disuse)/ })[0];
    const which = reason.textContent!.startsWith('Stop PO') ? 'Stop PO' : 'Disuse';
    fireEvent.click(reason);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('tab', { name: 'Interlocks', selected: true })).toBeTruthy();
    const rowName = { 'Stop PO': '4. Stop PO', Disuse: '1. Disuse / EOL' }[which];
    await waitFor(() => expect(document.activeElement).toBe(within(drawer).getByRole('row', { name: rowName })));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // A substitute group label adds the group's codes to the search, without opening the drawer.
    const group = screen.queryAllByRole('button', { name: /^Add the \d+ substitute codes to the search/ })[0];
    if (group) {
      fireEvent.click(group);
      expect(await screen.findByText(/substitute codes added to the search|already in the list/)).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  }, 20000);

  it('searches EMS by code only: one box finds within the results, no condition filters', async () => {
    localStorage.setItem('ops_procurement_replenishment_rules_v2', JSON.stringify(replenishmentFixture.rules));
    render(<App />);
    await pasteAllSampleCodes();
    expect(screen.queryByRole('button', { name: /More conditions/ })).toBeNull();
    for (const name of ['Q4 group', 'Maker', 'Interlock', 'Stock', 'Progress in app']) expect(screen.queryByLabelText(name)).toBeNull();
    // Suggestions live in their own menu (with its badge); the lookup carries no banner for them.
    expect(screen.queryByText(/need purchasing based on/)).toBeNull();

    const count = () => Number(screen.getByText(/^\d+ of \d+ items$/).textContent!.split(' ')[0]);
    const all = count();
    const find = screen.getByLabelText('Find in results');
    fireEvent.change(find, { target: { value: 'QCAC06726' } });
    fireEvent.keyDown(find, { key: 'Enter' });
    expect(count()).toBe(1);
    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(count()).toBe(all);
  }, 20000);

  it('shows EM No master data under Settings', async () => {
    render(<App />);
    fireEvent.click(await nav('Settings'));
    fireEvent.click(await screen.findByRole('tab', { name: /Lines & Equipment/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Equipment \/ EM No \(/ }));
    expect((await screen.findAllByText(/FA[A-Z0-9]{12}/, {}, { timeout: 8000 })).length).toBeGreaterThan(0);
  }, 20000);

  it('shows feedbacks, accurate PO-waiting status, Part & Details tab, and working late filter in Progress Tracking', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'APPROVER' } });
    fireEvent.click(await nav('Progress'));

    // Approved without PO must show "Waiting for PO", not "PO issued".
    expect((await screen.findAllByText('Waiting for PO')).length).toBeGreaterThan(0);

    // Clicking the late banner resets conflicting filters and shows late items.
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'DONE' } });
    const banner = await screen.findByText(/will arrive after the planned usage start/);
    fireEvent.click(banner.closest('button')!);
    expect((await screen.findAllByText(/^REQ-2026-/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Reset filters/ }));

    // A requisition seeded with `feedbacks` only (REQ-2026-002) shows its question banner and Part & Details tab.
    fireEvent.change(screen.getByLabelText('Search requisitions'), { target: { value: 'REQ-2026-002' } });
    fireEvent.click(await screen.findByText('REQ-2026-002'));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(/Sarah Jenkins asked on/)).toBeTruthy();
    expect(within(drawer).getAllByText(/registered CI substitute code QCAC36897/).length).toBeGreaterThan(0);

    fireEvent.click(within(drawer).getByRole('tab', { name: /Part & Details/ }));
    expect(await within(drawer).findByText(/Motor stator coil burnout/)).toBeTruthy();
    expect(within(drawer).getByText(/FA[A-Z0-9]{12}/)).toBeTruthy();
  }, 20000);

  it('lets ADMIN keep the departments and LEC put a team in one', async () => {
    render(<App />);
    fireEvent.change(await screen.findByDisplayValue('Engineer', {}, { timeout: 5000 }), { target: { value: 'ADMIN' } });
    fireEvent.click(await nav('Settings'));
    fireEvent.click(await screen.findByRole('tab', { name: /Departments/ }));
    fireEvent.change(await screen.findByLabelText('New department code'), { target: { value: 'tech-2' } });
    fireEvent.change(screen.getByLabelText('New department name'), { target: { value: 'Tech Team 2' } });
    fireEvent.click(screen.getByRole('button', { name: /Add department/ }));
    expect(await screen.findByLabelText('Name of TECH-2')).toBeTruthy();
    const stored = JSON.parse(localStorage.getItem('ops_procurement_departments_v1') ?? '[]') as { code: string; kind: string }[];
    expect(stored).toEqual([expect.objectContaining({ code: 'TECH-2', kind: 'TECH' })]);
    // Teams without a department are listed for the ADMIN to follow up.
    expect(screen.getByRole('status').textContent).toMatch(/Teams without a department/);
  });
});
