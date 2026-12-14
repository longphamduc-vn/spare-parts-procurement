import React from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { Loader2, RefreshCw, Repeat, ShoppingCart } from 'lucide-react';
import { Drawer, buttonClass } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { DetailTab, DetailTarget } from './ItemBadges';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { isSsoDataMode } from '../../data/dataMode';
import { NexacroItemInfo } from '../../data/nexacroItems';
import { itemsApi, type ItemStatus } from '../../services/itemsApi';
import { qcodeStatusLabels } from '../../utils/qcodeStatusLabels';
import { substitutesFor } from '../../utils/substitutes';
import { useCommonItems } from '../../hooks/useCommonItems';
import { ApiError } from '../../services/procurementApi';
import { StatusHistoryTab } from './StatusHistoryTab';
import { useDetailFocus } from './detail/useDetailFocus';
import { OverviewTab } from './detail/OverviewTab';
import { HistoryTab, InterlocksTab, RuleTab, SubstitutesTab } from './detail/DetailTabs';

const TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'interlocks', label: 'Interlocks' },
  { id: 'substitutes', label: 'Substitutes' },
  { id: 'rule', label: 'Rule' },
  { id: 'history', label: 'Purchase history' },
];

interface Props {
  item: NexacroItemInfo;
  onClose: () => void;
  /** Open the rule drawer: a new rule for a code, or existing rules by id. */
  onEditRule: (target: { codes?: string[]; ruleIds?: string[] }) => void;
  onEditName: (item: NexacroItemInfo) => void;
  onPreviewImage: (item: NexacroItemInfo) => void;
  /** Open on this tab and scroll to / highlight this row (a label clicked in the table). */
  focus?: DetailTarget;
  /** Changes on every click, so clicking the same label again highlights it again. */
  focusKey?: number;
  /** SSO mode: trigger a single-item EMS status/price refresh. */
  onRefreshItem?: (code: string) => void;
  refreshing?: boolean;
  /** SSO mode: full ItemStatus record for §3 Gói E sections 1-6. */
  status?: ItemStatus | null;
  onStatusUpdated?: (status: ItemStatus) => void;
}

/** "Common to every process of the department": a toggle for those who may mark it, else a badge. */
const CommonMark: React.FC<{ code: string }> = ({ code }) => {
  const common = useCommonItems();
  const notify = useToast();
  const isCommon = common.isCommon(code);
  const toggle = async () => {
    try {
      await common.setCommon(code, !isCommon);
      notify(!isCommon ? 'Marked common to every process of the department' : 'No longer common');
    } catch (err) {
      notify(err instanceof ApiError ? err.detail : String(err), { tone: 'warning' });
    }
  };
  if (!common.canMark) {
    return isCommon ? (
      <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">Common</span>
    ) : null;
  }
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      aria-pressed={isCommon}
      title="Common item: engineers of every process of the department may register and plan it"
      className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
        isCommon
          ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
          : 'border-dashed border-slate-300 text-slate-500 hover:text-emerald-600 dark:border-slate-600'
      }`}
    >
      {isCommon ? 'Common' : '+ Common'}
    </button>
  );
};

/** Single-item EMS refresh on the left; rule and purchase prep on the right. */
const DetailFooter: React.FC<Pick<Props, 'onRefreshItem' | 'refreshing' | 'onEditRule'> & { code: string }> = ({ code, onRefreshItem, refreshing = false, onEditRule }) => {
  const { getToken } = useAuth();
  const { language } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const { setActiveView } = useProcurement();
  const { rulesByCode, cartCountByCode, addToCart } = useReplenishment();
  const can = usePermissions();
  const notify = useToast();
  const ssoMode = isSsoDataMode();
  const cartCount = cartCountByCode.get(code) ?? 0;

  const addCart = () => {
    const { added } = addToCart([{ itemCode: code }]);
    if (!added.length) return;
    const token = ssoMode ? getToken() : null;
    // Watching the code is a background nicety: the line is already in prep, so a failure is not shown.
    if (token) void itemsApi.watch(token, [code], 'cart').catch(() => undefined);
    notify(`${code} added to purchase prep`, { action: { label: 'Open', onClick: () => setActiveView('purchase-prep') } });
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <div>
        {ssoMode && onRefreshItem && (
          <button type="button" disabled={refreshing} onClick={() => onRefreshItem(code)} className={buttonClass.secondary}>
            {refreshing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {refreshing ? labels.refreshing : labels.refreshSingle}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {can.editRules && (
          <button type="button" onClick={() => onEditRule({ codes: [code] })} className={buttonClass.secondary}>
            <Repeat className="w-3.5 h-3.5" /> {rulesByCode.get(code)?.length ? 'Add a rule' : 'Register rule'}
          </button>
        )}
        {can.registerPurchases && (
          <button type="button" onClick={addCart} className={buttonClass.primary}>
            <ShoppingCart className="w-3.5 h-3.5" /> {cartCount ? `Add another line (${cartCount} in prep)` : 'Add to purchase prep'}
          </button>
        )}
      </div>
    </div>
  );
};

export const QCodeDetailDrawer: React.FC<Props> = (props) => {
  const { item, onClose, onEditRule, focus, focusKey, status } = props;
  const { language } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const { customNames, groupByCode } = useReplenishment();
  const code = item.item_code;
  const { tab, setTab, anchor } = useDetailFocus(focus, focusKey, code);
  const subs = substitutesFor(code, groupByCode.get(code));

  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-2xl"
      title={
        <span className="inline-flex items-center gap-2">
          <span className="font-mono text-blue-600 dark:text-blue-400">{code}</span>
          <span className="text-slate-500 font-normal dark:text-slate-400">·</span>
          <span className="truncate">{customNames[code] || item.description}</span>
          <CommonMark code={code} />
        </span>
      }
      subtitle={`${item.model} · ${item.maker} · ${item.catalog_group}`}
      footer={<DetailFooter code={code} onRefreshItem={props.onRefreshItem} refreshing={props.refreshing} onEditRule={onEditRule} />}
    >
      <nav className="flex gap-1 border-b border-slate-100 dark:border-slate-800 -mt-1 mb-4 overflow-x-auto">
        {[...TABS, { id: 'statusHistory' as DetailTab, label: labels.statusHistoryTab }].map((tabDef) => (
          <button
            key={tabDef.id}
            type="button"
            role="tab"
            aria-selected={tab === tabDef.id}
            onClick={() => setTab(tabDef.id)}
            className={`px-3 py-2 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap ${
              tab === tabDef.id ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {tabDef.label}
            {tabDef.id === 'substitutes' && subs.length > 0 && ` (${subs.length})`}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <OverviewTab
          item={item}
          status={status}
          anchor={anchor}
          onEditName={props.onEditName}
          onPreviewImage={props.onPreviewImage}
          onStatusUpdated={props.onStatusUpdated}
        />
      )}
      {tab === 'interlocks' && <InterlocksTab item={item} anchor={anchor} />}
      {tab === 'substitutes' && <SubstitutesTab item={item} anchor={anchor} />}
      {tab === 'rule' && <RuleTab code={code} anchor={anchor} onEditRule={onEditRule} />}
      {tab === 'history' && <HistoryTab code={code} anchor={anchor} />}
      {tab === 'statusHistory' && <StatusHistoryTab code={code} checkedAt={`${item.status_checked_at ?? ''}|${item.detail_checked_at ?? ''}`} labels={labels} />}
    </Drawer>
  );
};
