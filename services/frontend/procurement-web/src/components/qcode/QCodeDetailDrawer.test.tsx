import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { QCodeDetailDrawer } from './QCodeDetailDrawer';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { ItemStatus } from '../../services/itemsApi';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ getToken: () => 'test-token' }),
}));

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});

vi.mock('../../context/ProcurementContext', () => ({
  useProcurement: () => ({
    setActiveView: vi.fn(),
    currentRole: 'PIC',
    requisitions: [],
  }),
}));

vi.mock('../../context/ReplenishmentContext', () => ({
  useReplenishment: () => ({
    customNames: {},
    rulesByCode: new Map(),
    groupByCode: new Map(),
    cartCountByCode: new Map(),
    addToCart: vi.fn(),
    openReqsByCode: new Map(),
    leadTimeFor: () => undefined,
    setLeadTimes: vi.fn(),
    teamName: 'S05',
  }),
}));

vi.mock('../common/Toast', () => ({
  useToast: () => vi.fn(),
}));

vi.mock('../../data/dataMode', () => ({
  isSsoDataMode: () => true,
}));

vi.mock('../../services/itemsApi', async () => {
  const actual = await vi.importActual<typeof import('../../services/itemsApi')>('../../services/itemsApi');
  return {
    ...actual,
    itemsApi: {
      ...actual.itemsApi,
      listStatusHistory: vi.fn().mockResolvedValue([]),
      refreshDetail: vi.fn(),
    },
  };
});

const baseItem: NexacroItemInfo = {
  item_code: 'QCAD20056',
  item_name: 'Pneumatic Cylinder',
  spec: 'CDQ2YA32-30DCM',
  maker: 'MAKER-03',
  uom: 'EA',
  unit_price_usd: 532.4,
  stock_qty: 0,
  can_purchase: true,
} as unknown as NexacroItemInfo;

const makeStatus = (overrides: Partial<ItemStatus> = {}): ItemStatus => ({
  catalog_group: 'Q4.Pneumatic Cylinder',
  maker: 'MAKER-03',
  model: 'CDQ2YA32-30DCM',
  uom: 'EA',
  fdm_url: '',
  buy_item_type: 'Local',
  inventory_item_id: '2863114',
  onhand_qty: 0,
  allocated_qty: 0,
  available_qty: 0,
  stock_transfer_qty: 0,
  stock_repair_request_qty: 0,
  stock_wait_repair_qty: 0,
  stock_checked_at: null,
  red_flag: false,
  ref_price: null,
  ref_price_repair: null,
  ref_price_reuse: null,
  unit_price_po: 532.4,
  unit_price_po_exact: 532.44,
  price_by_site: { S05: 532.4 },
  own_site: 'S05',
  lowest_unit_price: 532.4,
  lowest_unit_price_org: 'S05',
  unit_price_gap_pct: 0,
  price_checked_at: null,
  min_order_qty: 1,
  lead_time_days: 30,
  target_checked_at: null,
  stop_po: false,
  stop_po_reason: '',
  stop_po_desc: '',
  stop_po_requestor: '',
  stop_po_implemented_at: '',
  disuse_inventory: false,
  aging: false,
  unit_price_status_code: 'UP001',
  unit_price_flag: 'N',
  quality_mgt_target: false,
  item_status_code: 'Active',
  vendor_name: 'MAKER-03',
  hold_reason: '',
  request_qty: 0,
  po_standby_qty: 0,
  po_remained_qty: 0,
  detail_checked_at: null,
  checked_at: new Date().toISOString(),
  can_purchase: true,
  block_reasons: [],
  ...overrides,
} as unknown as ItemStatus);

describe('QCodeDetailDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Stop PO status and reason', () => {
    render(
      <QCodeDetailDrawer
        item={baseItem}
        onClose={vi.fn()}
        onEditRule={vi.fn()}
        onEditName={vi.fn()}
        onPreviewImage={vi.fn()}
        status={makeStatus({
          stop_po: true,
          stop_po_reason: 'Stop Production',
          stop_po_desc: 'AltModel:CDQ2YA32-30DCMZ',
          can_purchase: false,
          block_reasons: ['STOP_PO'],
        })}
      />
    );
    expect(screen.getByText('QCAD20056')).toBeTruthy();
    expect(screen.getByText(/Stop Production/)).toBeTruthy();
  });

  it('renders UP005 warning status', () => {
    render(
      <QCodeDetailDrawer
        item={{ ...baseItem, item_code: 'Q002', unit_price_status_code: 'UP005' }}
        onClose={vi.fn()}
        onEditRule={vi.fn()}
        onEditName={vi.fn()}
        onPreviewImage={vi.fn()}
        status={makeStatus({
          unit_price_status_code: 'UP005',
          unit_price_flag: 'Y',
          can_purchase: true,
          block_reasons: ['NO_PRICE'],
        })}
      />
    );
    expect(screen.getByText('Q002')).toBeTruthy();
    expect(screen.getAllByText(/None Price|No unit price|Chưa có giá/i).length).toBeGreaterThan(0);
  });

  it('renders re-activated Stop PO status', () => {
    render(
      <QCodeDetailDrawer
        item={{ ...baseItem, item_code: 'QCAK72273' }}
        onClose={vi.fn()}
        onEditRule={vi.fn()}
        onEditName={vi.fn()}
        onPreviewImage={vi.fn()}
        status={makeStatus({
          stop_po: false,
          stop_po_reason: '',
          stop_po_requestor: 'kim',
          can_purchase: true,
        })}
      />
    );
    expect(screen.getByText('QCAK72273')).toBeTruthy();
    expect(screen.getByText(/kim/)).toBeTruthy();
  });

  it('disables detail refresh button when detail_checked_at is within 5 minutes', () => {
    const recent = new Date(Date.now() - 60_000).toISOString();
    render(
      <QCodeDetailDrawer
        item={baseItem}
        onClose={vi.fn()}
        onEditRule={vi.fn()}
        onEditName={vi.fn()}
        onPreviewImage={vi.fn()}
        status={makeStatus({ detail_checked_at: recent })}
      />
    );
    const btn = screen.getByRole('button', { name: 'Refresh from EMS' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    // The EMS detail header holds an icon-only button: the footer keeps the only text one.
    expect(btn.title).toBe('Refresh from EMS');
    expect(btn.textContent).toBe('');
  });

  it('refreshes the item from EMS with the footer button', () => {
    const onRefreshItem = vi.fn();
    const { container } = render(
      <QCodeDetailDrawer
        item={baseItem}
        onClose={vi.fn()}
        onEditRule={vi.fn()}
        onEditName={vi.fn()}
        onPreviewImage={vi.fn()}
        onRefreshItem={onRefreshItem}
        status={makeStatus()}
      />
    );
    const footer = container.ownerDocument.querySelector('footer') as HTMLElement;
    within(footer).getByRole('button', { name: 'Refresh from EMS' }).click();
    expect(onRefreshItem).toHaveBeenCalledWith('QCAD20056');
  });
});
