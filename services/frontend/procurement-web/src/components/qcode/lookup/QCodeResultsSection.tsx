import React from 'react';
import { Boxes } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useViewState } from '../../../hooks/useViewState';
import { FilterChips } from '../../common/FilterChips';
import { Pager, QCODE_COLUMNS, QCodeTableHead, ViewTypeToggle } from '../table/QCodeTable';
import { CodeCell, DescriptionCell, InAppCell, LeadTimeCell, MoqCell, PriceCell, SelectCell, StockCell, VerdictCell, reasonTarget } from '../table/QCodeCells';
import { QCodeImageGrid } from '../QCodeImageGrid';
import { verdictLabel } from '../VerdictBadge';
import type { DetailTarget } from '../ItemBadges';
import type { NexacroItemInfo } from '../../../data/nexacroItems';
import { apiUrl } from '../../../services/procurementApi';
import { VERDICT_ORDER } from '../../../utils/qcodeVerdict';
import type { useQCodeEmsData } from '../../../hooks/useQCodeEmsData';
import type { QCodeResults, QCodeSelection } from './useQCodeLookup';

/** What a result row can open or start; the view owns the drawers and modals. */
export interface QCodeRowActions {
  openDetail: (item: NexacroItemInfo, target?: DetailTarget) => void;
  preview: (item: NexacroItemInfo) => void;
  editName: (item: NexacroItemInfo) => void;
  addRule: (codes: string[]) => void;
  addToCart: (codes: string[]) => void;
  addGroupToSearch: (codes: string[]) => void;
}

/** Shared props of the rows. */
interface RowContext {
  statusByCode: ReturnType<typeof useQCodeEmsData>['statusByCode'];
  ssoMode: boolean;
  thumbs: Record<string, string>;
  selection: QCodeSelection;
  results: QCodeResults;
  actions: QCodeRowActions;
}

const QCodeRow: React.FC<{ item: NexacroItemInfo; ctx: RowContext }> = ({ item, ctx }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { customNames, rulesByCode, groupByCode, cartCountByCode, openReqsByCode, teamName, leadTimeFor } = useReplenishment();
  const { actions, thumbs, statusByCode, ssoMode } = ctx;
  const code = item.item_code;
  const selected = ctx.selection.selected.has(code);
  const cartCount = cartCountByCode.get(code) ?? 0;
  const rowStatus = statusByCode[code];
  const group = groupByCode.get(code);
  const rules = rulesByCode.get(code);
  return (
    <tr onClick={() => actions.openDetail(item)} className={`cursor-pointer ${selected ? 'bg-blue-50/50 dark:bg-blue-950/20' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}`}>
      <SelectCell code={code} selected={selected} onToggle={() => ctx.selection.toggle(code)} />
      <CodeCell
        item={item}
        hasDrawing={Boolean(thumbs[code] || item.image_url || item.fdm_url)}
        onPreview={() => actions.preview(thumbs[code] ? { ...item, image_url: apiUrl(thumbs[code]) } : item)}
      />
      <DescriptionCell item={item} customName={customNames[code]} onEditName={() => actions.editName(item)} />
      <VerdictCell verdict={ctx.results.verdictFor(item)} onReason={(reason) => actions.openDetail(item, reasonTarget(reason))} />
      <StockCell item={item} status={rowStatus} ssoMode={ssoMode} onOpen={() => actions.openDetail(item, { tab: 'overview', anchor: 'stock' })} />
      <MoqCell item={item} />
      <LeadTimeCell item={item} teamLeadTime={leadTimeFor(code)} />
      <PriceCell item={item} status={rowStatus} ssoMode={ssoMode} onHistory={() => actions.openDetail(item, { tab: 'statusHistory' })} />
      <InAppCell
        badges={{
          openReqs: openReqsByCode.get(code) ?? [],
          rules: rules ?? [],
          teamName,
          group,
          onSelect: (target) => actions.openDetail(item, target),
          onGroup: (g) => actions.addGroupToSearch(g.codes),
          groupLabel: group ? t('qcode.addGroupToSearch', { n: group.codes.length, codes: group.codes.join(', ') }) : undefined,
        }}
        onRule={can.editRules ? () => actions.addRule([code]) : undefined}
        ruleTitle={rules ? `Add a rule (${rules.length} already)` : 'Register rule'}
        onCart={can.registerPurchases ? () => actions.addToCart([code]) : undefined}
        cartTitle={cartCount ? `Add another purchase line (${cartCount} in prep)` : 'Add to purchase prep'}
        cartCount={cartCount}
      />
    </tr>
  );
};

/** The header checkbox selects the rows of this page; this banner then offers every matching row. */
const SelectAllBanner: React.FC<{ results: QCodeResults; selection: QCodeSelection }> = ({ results, selection }) => {
  const { result, pageItems, displayedItems } = results;
  if (!selection.isAllSelected || result.total <= pageItems.length) return null;
  return (
    <div className="px-3 py-2 text-xs bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-900 flex items-center justify-center gap-2" role="status">
      {selection.allMatchingSelected ? (
        <>
          All <b>{result.total.toLocaleString()}</b> matching items are selected.
          <button type="button" onClick={() => selection.setSelected(new Set())} className="font-semibold text-blue-600 hover:underline">
            Clear selection
          </button>
        </>
      ) : (
        <>
          The {pageItems.length} items on this page are selected.
          <button type="button" onClick={() => selection.setSelected(new Set(displayedItems.map((i) => i.item_code)))} className="font-semibold text-blue-600 hover:underline">
            Select all {result.total.toLocaleString()} matching items
          </button>
        </>
      )}
    </div>
  );
};

const ResultsTable: React.FC<{ ctx: RowContext }> = ({ ctx }) => {
  const { results, selection } = ctx;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <QCodeTableHead
          sort={results.sort}
          onSort={results.handleSort}
          keys={{ code: 'item_code', description: 'description', verdict: 'interlocks', stock: 'onhand_qty', moq: 'moq', leadTime: 'lead_time', price: 'unit_price_sp' }}
          allSelected={selection.isAllSelected}
          onToggleAll={selection.toggleAll}
        />
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {results.displayedItems.length === 0 ? (
            <tr>
              <td colSpan={QCODE_COLUMNS} className="py-14 text-center text-slate-500 dark:text-slate-400">
                <Boxes className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                No components match the current search and filters.
              </td>
            </tr>
          ) : (
            results.pageItems.map((item) => <QCodeRow key={item.item_code} item={item} ctx={ctx} />)
          )}
        </tbody>
      </table>
    </div>
  );
};

/** Verdict chips, view toggle, the rows (or pictures) of the page and the pager. */
export const QCodeResultsSection: React.FC<RowContext & { token: string | null; onThumb: (code: string, url: string) => void }> = (props) => {
  const { language } = useLanguage();
  const { customNames } = useReplenishment();
  const { results, selection, actions, ssoMode } = props;
  const { result } = results;
  /** How the results are shown: rows, or one large picture per Q-code. */
  const [viewType, setViewType] = useViewState<'table' | 'images'>('qcode:viewType', 'table');
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-hidden">
      <SelectAllBanner results={results} selection={selection} />
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
        <FilterChips
          chips={(['ALL', ...VERDICT_ORDER] as const)
            .filter((id) => id !== 'UNCHECKED' || ssoMode)
            .map((id) => ({ id, label: verdictLabel(id, language), count: id === 'ALL' ? result.matching.length : results.verdictCounts[id] }))}
          active={results.quickStatusFilter}
          onChange={results.setQuickStatusFilter}
        />
        <ViewTypeToggle value={viewType} onChange={setViewType} />
      </div>
      {viewType === 'images' ? (
        <QCodeImageGrid
          items={results.pageItems}
          thumbs={props.thumbs}
          customNames={customNames}
          selected={selection.selected}
          onToggleSelect={selection.toggle}
          verdictFor={results.verdictFor}
          onOpen={(item) => actions.openDetail(item)}
          onPreview={actions.preview}
          onThumb={props.onThumb}
          token={props.token}
        />
      ) : (
        <ResultsTable ctx={props} />
      )}
      {result.total > 0 && (
        <Pager page={result.page} pageCount={results.pageCount} pageSize={result.pageSize} total={results.total} onPage={results.setPage} onPageSize={results.setPageSize} />
      )}
    </section>
  );
};
