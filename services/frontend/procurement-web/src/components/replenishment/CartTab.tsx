import React, { useMemo, useState } from 'react';
import { ListChecks, Search, ShoppingCart } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass } from '../common/Drawer';
import { PageToolbar } from '../common/PageToolbar';
import { Panel } from '../common/Panel';
import { FilterChips } from '../common/FilterChips';
import { SortHeader, nextSort, type SortState } from '../common/SortHeader';
import { useViewState } from '../../hooks/useViewState';
import { CART_CHIPS, matchesCartChip, sortCart, type CartChip, type CartSortField } from '../../utils/cartList';
import { lookupQCode } from '../../data/nexacroItems';
import { offlineData } from '../../data/offlineData';
import type { PrepLineFields, PurchasePrepItem } from '../../types/replenishment';
import { type LineCheck, applyBulkFields, checkLine, estimateTotal, requestableProcesses } from '../../utils/purchasePrep';
import { processChipLabel } from './CartLineDetail';
import { BulkApplyPanel } from './cart/BulkApplyPanel';
import { CART_COLUMNS, CartLineRow } from './cart/CartLineRow';
import { ItemDetailHost, type ItemOpen } from '../qcode/ItemDetailHost';
import { useStoredItemStatus } from '../../hooks/useStoredItemStatus';
import { isSsoDataMode } from '../../data/dataMode';
import { verdictOf } from '../../utils/qcodeVerdict';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { ConfirmSubmitDialog, SubmitBar } from './cart/SubmitBar';
import { useEbomRegistered } from './useEbomRegistered';
import type { RequisitionPurpose } from '../../types/requisition';

/** (3) Purchase registration cart: compact rows that expand into the full registration form. */
export const CartTab: React.FC = () => {
  const { demandReasons, setActiveView, currentRole, currentProcess } = useProcurement();
  const { cart, setCart, removeFromCart, submitCart, openRequisitionScopes, leadTimeFor } = useReplenishment();
  const { linkProblems } = useMasterData();
  const ebomRegistered = useEbomRegistered();
  const notify = useToast();
  const { t } = useLanguage();
  const ssoMode = isSsoDataMode();
  // The drawing and rename boxes are Part lookup's own, with the same verdict.
  const { statusByCode } = useStoredItemStatus(useMemo(() => cart.map((l) => l.itemCode), [cart]));
  const verdictFor = (item: NexacroItemInfo) => verdictOf(item, statusByCode[item.item_code], ssoMode);
  const [opened, setOpened] = useState<ItemOpen | null>(null);
  /** A requestor registers only for their own process or for any process. */
  const allowedProcesses = useMemo(() => requestableProcesses(currentRole, currentProcess), [currentRole, currentProcess]);

  /** Lines start selected; unticking one excludes it from bulk edits and submission. */
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [undoSnapshot, setUndoSnapshot] = useState<PurchasePrepItem[] | null>(null);
  /** The purpose being confirmed, or null when no confirmation is open. */
  const [confirming, setConfirming] = useState<RequisitionPurpose | null>(null);
  const [sort, setSort] = useViewState<SortState<CartSortField>>('cart:sort', { field: null, direction: 'asc' });
  const [chip, setChip] = useState<CartChip>('ALL');

  // Everything below is keyed by line id: the same code may be on several lines.
  const checks = useMemo(() => {
    const map = new Map<string, LineCheck>();
    cart.forEach((l) =>
      map.set(
        l.id,
        checkLine(l, lookupQCode(l.itemCode), {
          openRequisitions: openRequisitionScopes,
          cartLines: cart,
          demandReasons,
          leadTimeFor,
          linkProblems,
          ebomRegistered,
          lookup: lookupQCode,
          allowedProcesses,
        }),
      ),
    );
    return map;
  }, [cart, openRequisitionScopes, demandReasons, leadTimeFor, linkProblems, ebomRegistered, allowedProcesses]);

  const selected = useMemo(() => new Set(cart.map((l) => l.id).filter((id) => !excluded.has(id))), [cart, excluded]);
  const selectedLines = cart.filter((l) => selected.has(l.id));
  const submittable = selectedLines.filter((l) => checks.get(l.id)?.level !== 'BLOCK');
  const blockedCount = selectedLines.length - submittable.length;
  const warnCount = submittable.filter((l) => checks.get(l.id)?.level === 'WARN').length;
  const total = estimateTotal(submittable, lookupQCode);

  const reasonSummary = useMemo(() => {
    const counts = new Map<string, number>();
    submittable.forEach((l) => counts.set(l.demandType || '—', (counts.get(l.demandType || '—') ?? 0) + 1));
    return [...counts].map(([k, n]) => `${k}×${n}`).join(' · ');
  }, [submittable]);

  const onSort = (field: CartSortField) => setSort((cur) => nextSort(cur, field, false));
  const levelOf = (id: string) => checks.get(id)?.level ?? 'OK';
  const orderedCart = sortCart(
    cart.filter((l) => matchesCartChip(levelOf(l.id), chip)),
    sort,
  );

  const allSelected = cart.length > 0 && excluded.size === 0;
  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, code: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });


  const applyBulk = (bulk: PrepLineFields) => {
    const snapshot = cart;
    setUndoSnapshot(snapshot);
    setCart(applyBulkFields(cart, selected, bulk, demandReasons));
    notify(selected.size === 1 ? t('purchasePrep.appliedOne') : t('purchasePrep.applied', { count: selected.size }), {
      undo: () => {
        setCart(snapshot);
        setUndoSnapshot(null);
      },
    });
  };

  const removeSelected = () => {
    const snapshot = cart;
    const codes = [...selected];
    removeFromCart(codes);
    notify(codes.length === 1 ? t('purchasePrep.removedOne') : t('purchasePrep.removed', { count: codes.length }), { undo: () => setCart(snapshot) });
  };

  const submit = () => {
    const { codes, batchId } = submitCart(submittable.map((l) => l.id), confirming ?? 'PURCHASE');
    setConfirming(null);
    setUndoSnapshot(null);
    notify(codes.length === 1 ? t('purchasePrep.createdOne', { batch: batchId }) : t('purchasePrep.created', { count: codes.length, batch: batchId }), {
      action: { label: t('purchasePrep.track'), onClick: () => setActiveView('progress') },
    });
  };

  if (cart.length === 0) {
    return (
      <div className="py-16 text-center text-xs text-slate-500 space-y-3 dark:text-slate-400">
        <ShoppingCart className="w-8 h-8 mx-auto text-slate-300" />
        <p>{t('purchasePrep.empty')}</p>
        <div className="flex justify-center gap-2">
          <button type="button" onClick={() => setActiveView('qcode-lookup')} className={buttonClass.primary}>
            <Search className="w-3.5 h-3.5" /> {t('purchasePrep.searchQCodes')}
          </button>
          <button type="button" onClick={() => setActiveView('suggestions')} className={buttonClass.secondary}>
            {t('purchasePrep.toSuggestions')}
          </button>
          {offlineData().purchasePrep.length > 0 && (
            <button type="button" onClick={() => setCart(offlineData().purchasePrep)} className={buttonClass.secondary}>
              {t('purchasePrep.loadSample')}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-20">
      <PageToolbar
        tabs={[{ id: 'lines', label: t('purchasePrep.tabLines'), count: cart.length, icon: <ListChecks className="w-4 h-4" /> }]}
        active="lines"
        count={t('purchasePrep.shown', { shown: orderedCart.length, total: cart.length })}
        actions={
          <>
            <button type="button" onClick={() => setExpanded(new Set(orderedCart.map((l) => l.id)))} className={buttonClass.secondary}>
              {t('common.expandAll')}
            </button>
            <button type="button" onClick={() => setExpanded(new Set())} className={buttonClass.secondary}>
              {t('common.collapseAll')}
            </button>
          </>
        }
      />
      <BulkApplyPanel
        selectedCount={selected.size}
        allowedProcesses={allowedProcesses}
        onApply={applyBulk}
        onUndo={
          undoSnapshot
            ? () => {
                setCart(undoSnapshot);
                setUndoSnapshot(null);
              }
            : undefined
        }
      />
      {allowedProcesses && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {t('purchasePrep.registerFor', { processes: allowedProcesses.map((p) => processChipLabel(p, t)).join(' / ') })}
        </p>
      )}

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
          <FilterChips
            ariaLabel={t('purchasePrep.chipsLabel')}
            chips={CART_CHIPS.map((id) => ({ id, label: t(`purchasePrep.chip.${id}`), count: cart.filter((l) => matchesCartChip(levelOf(l.id), id)).length }))}
            active={chip}
            onChange={setChip}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1360px] table-fixed text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wider whitespace-nowrap text-slate-500 text-left dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-2 w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => setExcluded(allSelected ? new Set(cart.map((l) => l.id)) : new Set())}
                    aria-label={t('purchasePrep.selectAll')}
                  />
                </th>
                <th className="py-2.5 px-1 w-7" />
                <SortHeader field="code" label="Q-Code" sort={sort} onSort={onSort} className="w-36" />
                <th className="py-2.5 px-2">{t('purchasePrep.col.description')}</th>
                <th className="py-2.5 px-2 w-32">{t('purchasePrep.col.qty')}</th>
                <SortHeader field="reason" label={t('purchasePrep.col.reason')} sort={sort} onSort={onSort} className="w-28" title={t('purchasePrep.sortReasonTip')} />
                <th className="py-2.5 px-2 w-72">{t('purchasePrep.col.usage')}</th>
                <th className="py-2.5 px-2 w-48">{t('purchasePrep.col.whereUsed')}</th>
                <th className="py-2.5 px-2 w-40">{t('purchasePrep.col.checks')}</th>
                <th className="py-2.5 px-2 w-16" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orderedCart.length === 0 && (
                <tr>
                  <td colSpan={CART_COLUMNS} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {t('purchasePrep.noMatch')}
                  </td>
                </tr>
              )}
              {orderedCart.map((line) => (
                <CartLineRow
                  key={line.id}
                  line={line}
                  item={lookupQCode(line.itemCode)}
                  check={checks.get(line.id)!}
                  isSel={selected.has(line.id)}
                  isOpen={expanded.has(line.id)}
                  onToggleSelect={() => toggleSet(setExcluded, line.id)}
                  onToggleOpen={() => toggleSet(setExpanded, line.id)}
                  onRemove={() => {
                    const snapshot = cart;
                    removeFromCart([line.id]);
                    notify(t('purchasePrep.removedCode', { code: line.itemCode }), { undo: () => setCart(snapshot) });
                  }}
                  onOpenItem={setOpened}
                  allowedProcesses={allowedProcesses}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <SubmitBar
        submittable={submittable}
        total={total}
        reasonSummary={reasonSummary}
        blockedCount={blockedCount}
        warnCount={warnCount}
        selectedCount={selected.size}
        onRemoveSelected={removeSelected}
        onClear={() => setExcluded(new Set(cart.map((l) => l.id)))}
        onCreate={setConfirming}
      />
      {opened && <ItemDetailHost open={opened} statusFor={(code) => statusByCode[code]} verdict={verdictFor} onOpen={setOpened} />}
      {confirming && (
        <ConfirmSubmitDialog
          submittable={submittable}
          blockedCount={blockedCount}
          purpose={confirming}
          onCancel={() => setConfirming(null)}
          onCreate={submit}
        />
      )}
    </div>
  );
};
