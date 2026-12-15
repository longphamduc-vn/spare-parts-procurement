import React from 'react';
import { AlertTriangle, ArrowRight, RefreshCw, Search } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { buttonClass, inputClass } from '../common/Drawer';
import { FilterChips, type FilterChip } from '../common/FilterChips';
import { RESET_FILTERS, type ProgressFilter, type ProgressFilters, type RiskFilter, type StateFilter } from './useProgressFilters';

type ChipId = 'OPEN' | 'ACTION' | 'ORDERED' | 'LATE' | 'OVERDUE' | 'NONE';

/** The chip the filters stand for; NONE when they were set by the selects. */
function activeChip(f: ProgressFilter): ChipId {
  if (f.overdueOnly) return 'OVERDUE';
  if (f.risk === 'LATE' || f.risk === 'TIGHT') return 'LATE';
  if (f.state === 'ACTION_NEEDED') return 'ACTION';
  if (f.state === 'ORDERED') return 'ORDERED';
  return f.state === 'OPEN' && f.risk === 'ALL' ? 'OPEN' : 'NONE';
}

const CHIP_FILTER: Record<Exclude<ChipId, 'NONE'>, Partial<ProgressFilter>> = {
  OPEN: { state: 'OPEN', risk: 'ALL', overdueOnly: false },
  ACTION: { state: 'ACTION_NEEDED', risk: 'ALL', overdueOnly: false },
  ORDERED: { state: 'ORDERED', risk: 'ALL', overdueOnly: false },
  LATE: { state: 'OPEN', risk: 'LATE', overdueOnly: false },
  OVERDUE: { state: 'OPEN', risk: 'ALL', overdueOnly: true },
};

/** Quick filters with their counts; the active one again goes back to Open. */
export const ProgressChips: React.FC<{ filters: ProgressFilters }> = ({ filters }) => {
  const { t } = useLanguage();
  const { filter, setFilter, summary } = filters;
  const active = activeChip(filter);
  const chips: FilterChip<ChipId>[] = [
    { id: 'OPEN', label: t('progress.kpiOpen', 'Open'), count: summary.open },
    { id: 'ACTION', label: t('progress.kpiActionNeeded', 'Needs my action'), count: summary.actionNeeded },
    { id: 'ORDERED', label: t('progress.kpiInTransit', 'PO / In transit'), count: summary.ordered },
    {
      id: 'LATE',
      label: t('progress.kpiDeliveryRisk', 'Late / Tight ETA'),
      count: summary.late,
      title: summary.tight > 0 ? t('progress.tightCount', '+{{n}} tight', { n: summary.tight }) : undefined,
    },
    { id: 'OVERDUE', label: t('progress.kpiOverdue', 'Overdue'), count: summary.breached },
  ];
  const pick = (id: ChipId) => {
    if (id === 'NONE') return;
    setFilter(id === active ? CHIP_FILTER.OPEN : CHIP_FILTER[id]);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <FilterChips<ChipId> chips={chips} active={active} onChange={pick} ariaLabel={t('progress.quickFilters', 'Quick filters')} />
    </div>
  );
};

/** Re-reads the EMS status of the visible rows (on the tab line). */
export const RefreshFromEmsButton: React.FC<{ fetchable: number; refreshing: boolean; onRefresh: () => void }> = ({ fetchable, refreshing, onRefresh }) => {
  const { t } = useLanguage();
  return (
    <button type="button" onClick={onRefresh} disabled={fetchable === 0 || refreshing} className={`${buttonClass.secondary} whitespace-nowrap`}>
      <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> {t('common.refreshFromEmsCount', { count: fetchable })}
    </button>
  );
};

/** Search, filters and scope (Reset and the EMS refresh are on the tab line). */
export const ProgressToolbar: React.FC<{ filters: ProgressFilters }> = ({ filters }) => {
  const { t } = useLanguage();
  const { demandReasons, teamsList } = useProcurement();
  const { filter, setFilter } = filters;
  return (
    <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={filter.query}
            onChange={(e) => setFilter({ query: e.target.value })}
            placeholder={t('progress.searchPlaceholder', 'REQ, Q-Code, batch, PRV, requester')}
            aria-label="Search requisitions"
            className={`${inputClass} pl-8 w-64`}
          />
        </div>
        <select value={filter.state} onChange={(e) => setFilter({ state: e.target.value as StateFilter })} className={`${inputClass} w-36`} aria-label="State">
          <option value="OPEN">{t('progress.stateOpen', 'Open')}</option>
          <option value="ACTION_NEEDED">{t('progress.stateActionNeeded', 'Needs action')}</option>
          <option value="ORDERED">{t('progress.stateOrdered', 'PO ordered')}</option>
          <option value="DONE">{t('progress.stateDone', 'Received')}</option>
          <option value="REJECTED">{t('progress.stateRejected', 'Rejected / Withdrawn')}</option>
          <option value="ALL">{t('progress.stateAll', 'All')}</option>
        </select>
        <select value={filter.reason} onChange={(e) => setFilter({ reason: e.target.value })} className={`${inputClass} w-28`} aria-label="Demand reason">
          <option value="ALL">{t('progress.allReasons', 'All reasons')}</option>
          {demandReasons.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code}
            </option>
          ))}
        </select>
        <select value={filter.team} onChange={(e) => setFilter({ team: e.target.value })} className={`${inputClass} w-44`} aria-label="Team">
          <option value="ALL">{t('progress.allTeams', 'All teams')}</option>
          {teamsList.map((tm) => (
            <option key={tm.id} value={tm.id}>
              {tm.name}
            </option>
          ))}
        </select>
        <select value={filter.risk} onChange={(e) => setFilter({ risk: e.target.value as RiskFilter })} className={`${inputClass} w-40`} aria-label="Delivery risk">
          <option value="ALL">{t('progress.riskAll', 'Any delivery')}</option>
          <option value="LATE">{t('progress.riskLate', 'ETA after usage start')}</option>
          <option value="TIGHT">{t('progress.riskTight', 'Tight (< 2d slack)')}</option>
          <option value="NO_ETA">{t('progress.riskNoEta', 'No ETA yet')}</option>
        </select>
        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={filter.onlyMine} onChange={(e) => setFilter({ onlyMine: e.target.checked })} />
          {t('progress.onlyMyRequests', 'Only my requests')}
        </label>
      </div>
    </div>
  );
};

/** Late deliveries and EMS read errors, above the table. */
export const ProgressBanners: React.FC<{ filters: ProgressFilters; emsErrors: number }> = ({ filters, emsErrors }) => {
  const { t } = useLanguage();
  const { filter, setFilter, summary } = filters;
  return (
    <>
      {summary.late > 0 && filter.risk !== 'LATE' && (
        <button
          type="button"
          onClick={() => setFilter({ ...RESET_FILTERS, query: filter.query, risk: 'LATE' })}
          className="w-full p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between hover:bg-rose-100/70 dark:hover:bg-rose-950/60 transition-colors"
        >
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {summary.late === 1 ? t('progress.lateBannerOne', '1 requisition will arrive after the planned usage start') : t('progress.lateBannerMany', { count: summary.late })}
          </span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
      {emsErrors > 0 && (
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t('progress.emsUnreachableBanner', { count: emsErrors })}</span>
        </div>
      )}
    </>
  );
};
