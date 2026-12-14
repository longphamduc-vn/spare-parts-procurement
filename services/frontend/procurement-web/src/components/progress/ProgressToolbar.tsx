import React from 'react';
import { AlertTriangle, ArrowRight, RefreshCw, RotateCcw, Search, Truck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { buttonClass, inputClass } from '../common/Drawer';
import { KpiTile } from './KpiTile';
import { RESET_FILTERS, type ProgressFilters, type RiskFilter, type StateFilter } from './useProgressFilters';

/** Figures that filter the list. */
export const ProgressKpis: React.FC<{ filters: ProgressFilters }> = ({ filters }) => {
  const { t } = useLanguage();
  const { filter, setFilter, summary } = filters;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
      <KpiTile
        label={t('progress.kpiOpen', 'Open')}
        value={summary.open}
        tone="blue"
        active={filter.state === 'OPEN' && filter.risk === 'ALL' && !filter.overdueOnly}
        onClick={() => setFilter({ state: 'OPEN', risk: 'ALL', overdueOnly: false })}
      />
      <KpiTile
        label={t('progress.kpiActionNeeded', 'Needs my action')}
        value={summary.actionNeeded}
        tone="amber"
        labelClass="text-amber-700 dark:text-amber-400"
        valueClass="text-amber-700 dark:text-amber-400"
        active={filter.state === 'ACTION_NEEDED'}
        onClick={() => setFilter({ state: filter.state === 'ACTION_NEEDED' ? 'OPEN' : 'ACTION_NEEDED', risk: 'ALL', overdueOnly: false })}
      />
      <KpiTile
        label={
          <>
            <Truck className="w-3 h-3" /> {t('progress.kpiInTransit', 'PO / In transit')}
          </>
        }
        value={summary.ordered}
        tone="blue"
        labelClass="text-blue-600 dark:text-blue-400"
        valueClass="text-blue-600 dark:text-blue-400"
        active={filter.state === 'ORDERED'}
        onClick={() => setFilter({ state: filter.state === 'ORDERED' ? 'OPEN' : 'ORDERED', risk: 'ALL', overdueOnly: false })}
      />
      <KpiTile
        label={t('progress.kpiDeliveryRisk', 'Late / Tight ETA')}
        value={
          <>
            {summary.late}
            {summary.tight > 0 && <span className="text-xs font-semibold text-amber-700 ml-1.5 dark:text-amber-400">+{summary.tight} tight</span>}
          </>
        }
        tone="rose"
        labelClass="text-rose-600 dark:text-rose-400"
        valueClass="text-rose-600 dark:text-rose-400"
        active={filter.risk === 'LATE' || filter.risk === 'TIGHT'}
        onClick={() => setFilter(filter.risk === 'LATE' ? { risk: 'ALL' } : { state: 'OPEN', risk: 'LATE', overdueOnly: false })}
      />
      <KpiTile
        label={t('progress.kpiOverdue', 'Overdue')}
        value={summary.breached}
        tone="rose"
        valueClass={summary.breached > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'}
        active={filter.overdueOnly}
        onClick={() => setFilter({ overdueOnly: !filter.overdueOnly, state: 'OPEN', risk: 'ALL' })}
      />
    </div>
  );
};

/** Search, filters, scope and the EMS refresh of the visible rows. */
export const ProgressToolbar: React.FC<{ filters: ProgressFilters; fetchable: number; refreshing: boolean; onRefresh: () => void }> = ({
  filters,
  fetchable,
  refreshing,
  onRefresh,
}) => {
  const { t } = useLanguage();
  const { demandReasons, teamsList } = useProcurement();
  const { filter, setFilter, hasCustomFilters } = filters;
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
        {hasCustomFilters && (
          <button type="button" onClick={() => setFilter(RESET_FILTERS)} className={buttonClass.ghost} title={t('progress.resetFilters', 'Reset filters')}>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400">
              <RotateCcw className="w-3 h-3" /> {t('progress.resetFilters', 'Reset filters')}
            </span>
          </button>
        )}
      </div>
      <button type="button" onClick={onRefresh} disabled={fetchable === 0 || refreshing} className={buttonClass.secondary}>
        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> {t('progress.readEmsStatus', 'Read EMS status')} ({fetchable})
      </button>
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
