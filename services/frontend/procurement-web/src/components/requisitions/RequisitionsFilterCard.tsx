import React from 'react';
import { CornerDownRight } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { FindInput } from '../common/FindInput';
import { FilterChips } from '../common/FilterChips';
import { Figure } from './RequisitionBadges';
import {
  ACTIVE_CODE_STATE_FILTERS,
  ACTIVE_CODE_SUB_FILTERS,
  DONE_STATUSES,
  PRICE_STAGES,
  matchesActiveCodeState,
  matchesActiveCodeSub,
  matchesPriceStage,
  matchesPriceSub,
  matchesStatusFilter,
  statusFiltersFor,
  type ActiveCodeStateFilter,
  type ActiveCodeSubFilter,
  type PriceStage,
  type PriceSubFilter,
} from './requisitionList';
import { ANY_PROCESS, isAnyProcess } from '../../utils/masterData';
import { codeGroups, lecCheck, matchesReadiness, type ReadinessFilter } from '../../utils/lecCheck';
import { stageOf } from '../../utils/review';
import type { GroupBy, RequisitionFilters } from '../../hooks/useRequisitionFilters';
import type { useOverdueByRequisition } from '../../hooks/useOverdue';
import type { ProcessType } from '../../types';
import { PURPOSE_FILTERS, type PurposeFilter } from '../../utils/requisitionPurpose';

const selectClass = 'py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold outline-none';

/** Figures of the rows in scope: they sum up what the table shows. */
const ScopeFigures: React.FC<{ f: RequisitionFilters; overdue: ReturnType<typeof useOverdueByRequisition> }> = ({ f, overdue }) => {
  const { t } = useLanguage();
  const statusCount = (filter: string) => f.scopedItems.filter((r) => matchesStatusFilter(r.status, filter)).length;
  const breachedCount = f.scopedItems.filter((r) => overdue.get(r.id)?.kind === 'LEC_REVIEW').length;
  // Savings are only real once the requisition is approved with that option.
  const savingsAchieved = f.scopedItems.filter((r) => DONE_STATUSES.includes(r.status)).reduce((s, r) => s + (r.costSavingUSD || 0), 0);
  return (
    <dl className="ml-auto flex flex-wrap items-baseline gap-x-4 gap-y-1" aria-label={t('reviewList.figures')}>
      <Figure label={t('reviewList.fig.inReview')} value={statusCount('REVIEW_PENDING')} />
      <Figure label={t('reviewList.fig.feedback')} value={statusCount('FEEDBACK_PENDING')} hint={t('reviewList.fig.feedbackTip')} />
      <Figure label={t('reviewList.fig.overdue')} value={breachedCount} hint={t('reviewList.fig.overdueTip')} />
      <Figure
        label={t('reviewList.fig.savings')}
        value={`$${savingsAchieved.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
        hint={t('reviewList.fig.savingsTip')}
      />
    </dl>
  );
};

/** Quick filter chips: readiness (LEC check) or status, then the price steps of the price group. */
export const ScopeChips: React.FC<{
  f: RequisitionFilters;
  onClear: () => void;
  /** On Request PO: single-row EMS flags merged into the top level alongside Active Code / Price / Ready. */
  poExtra?: {
    active: 'NONE' | 'DISUSE' | 'TRANSFER' | 'PO_OPT' | 'UNCHECKED';
    counts: { DISUSE: number; TRANSFER: number; PO_OPT: number; UNCHECKED: number };
    onChange: (id: 'NONE' | 'DISUSE' | 'TRANSFER' | 'PO_OPT' | 'UNCHECKED') => void;
  };
}> = ({ f, onClear, poExtra }) => {
  const { t } = useLanguage();
  const isPoRequest = f.perspective === 'PO_REQUEST';
  const readinessCount = (r: ReadinessFilter) =>
    f.scopedItems.filter((x) => {
      const c = lecCheck(x);
      if (isPoRequest && r === 'READY') return !matchesReadiness(c, 'ACTIVE_CODE') && !matchesReadiness(c, 'QUOTE');
      return matchesReadiness(c, r) && (isPoRequest || r === 'REQUESTOR' || stageOf(x) === 'LEC');
    }).length;
  const reqsByCode = (issue: 'ACTIVE_CODE' | 'QUOTE') =>
    isPoRequest
      ? f.scopedItems.filter((x) => matchesReadiness(lecCheck(x), issue)).length
      : codeGroups(f.scopedItems, issue).reduce((k, g) => k + g.reqs.length, 0);
  const codesTitle = (issue: 'ACTIVE_CODE' | 'QUOTE') => {
    const n = isPoRequest
      ? new Set(f.scopedItems.filter((x) => matchesReadiness(lecCheck(x), issue)).map((x) => x.itemCode ?? x.code)).size
      : codeGroups(f.scopedItems, issue).length;
    return n === 1 ? t('reviewList.codesTitleOne') : t('reviewList.codesTitle', { count: n });
  };
  const statusCount = (filter: string) => f.scopedItems.filter((r) => matchesStatusFilter(r.status, filter)).length;
  return (
    <div className="space-y-1.5 w-full">
      <div className="flex flex-wrap items-center gap-1.5">
        {f.isCheck ? (
          <FilterChips<string>
            ariaLabel={t('reviewList.readiness')}
            active={poExtra && poExtra.active !== 'NONE' ? poExtra.active : f.readiness}
            onChange={(r) => {
              if (r === 'DISUSE' || r === 'TRANSFER' || r === 'PO_OPT' || r === 'UNCHECKED') {
                f.setReadiness('ALL');
                f.setPriceStage('ALL');
                f.setPriceSubFilter('ALL');
                f.setActiveCodeSubFilter('ALL');
                f.setActiveCodeStateFilter('ALL');
                poExtra?.onChange(r);
                onClear();
                return;
              }
              poExtra?.onChange('NONE');
              f.setReadiness(r as ReadinessFilter);
              if (r !== 'QUOTE') {
                f.setPriceStage('ALL');
                f.setPriceSubFilter('ALL');
              }
              if (r !== 'ACTIVE_CODE') {
                f.setActiveCodeSubFilter('ALL');
                f.setActiveCodeStateFilter('ALL');
              }
              onClear();
            }}
            chips={[
              { id: 'ALL', label: t('reviewList.chip.ALL'), count: f.scopedItems.length },
              { id: 'ACTIVE_CODE', label: t('reviewList.chip.ACTIVE_CODE'), count: reqsByCode('ACTIVE_CODE'), title: codesTitle('ACTIVE_CODE') },
              { id: 'QUOTE', label: t('reviewList.chip.QUOTE'), count: reqsByCode('QUOTE'), title: codesTitle('QUOTE') },
              ...(poExtra
                ? [
                    { id: 'DISUSE', label: t('reviewList.chip.DISUSE'), count: poExtra.counts.DISUSE },
                    { id: 'TRANSFER', label: t('reviewList.chip.TRANSFER'), count: poExtra.counts.TRANSFER },
                    { id: 'PO_OPT', label: t('reviewList.chip.PO_OPT'), count: poExtra.counts.PO_OPT },
                    { id: 'UNCHECKED', label: t('reviewList.chip.UNCHECKED'), count: poExtra.counts.UNCHECKED },
                  ]
                : []),
              ...(!isPoRequest ? [{ id: 'REQUESTOR', label: t('reviewList.chip.REQUESTOR'), count: readinessCount('REQUESTOR') }] : []),
              { id: 'READY', label: t('reviewList.chip.READY'), count: readinessCount('READY') },
            ]}
          />
        ) : (
          <FilterChips
            ariaLabel={t('reviewList.statusChips')}
            active={f.statusFilter}
            onChange={f.setStatusFilter}
            chips={statusFiltersFor(f.perspective).map((st) => ({ id: st.id, label: t(`reviewList.status.${st.id}`), count: statusCount(st.id) }))}
          />
        )}
      </div>
      {f.groupIssue === 'ACTIVE_CODE' && (
        <div className="space-y-1.5 pl-3 ml-1 border-l-2 border-blue-200 dark:border-blue-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">{t('reviewList.stopReasonSteps')}:</span>
            <FilterChips<ActiveCodeSubFilter>
              ariaLabel={t('reviewList.stopReasonSteps')}
              active={f.activeCodeSubFilter}
              onChange={(sub) => {
                f.setActiveCodeSubFilter(sub);
                onClear();
              }}
              chips={ACTIVE_CODE_SUB_FILTERS.map((s) => ({
                id: s.id,
                label: t(`reviewList.activeCodeStep.${s.id}`),
                count: f.activeCodeScoped.filter((r) => matchesActiveCodeSub(f.stopReasonOf?.(r.itemCode), s.id)).length,
              }))}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pl-3 ml-1.5 border-l-2 border-slate-200 dark:border-slate-700">
            <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">{t('reviewList.activeCodeStateSteps')}:</span>
            <FilterChips<ActiveCodeStateFilter>
              ariaLabel={t('reviewList.activeCodeStateSteps')}
              active={f.activeCodeStateFilter}
              onChange={(st) => {
                f.setActiveCodeStateFilter(st === f.activeCodeStateFilter ? 'ALL' : st);
                onClear();
              }}
              chips={ACTIVE_CODE_STATE_FILTERS.map((s) => ({
                id: s.id,
                label: t(`reviewList.activeCodeState.${s.id}`),
                count: f.activeCodeScoped.filter(
                  (r) => matchesActiveCodeSub(f.stopReasonOf?.(r.itemCode), f.activeCodeSubFilter) && matchesActiveCodeState(r, s.id),
                ).length,
              }))}
            />
          </div>
        </div>
      )}
      {f.groupIssue === 'QUOTE' && (
        <div className="space-y-1.5 pl-3 ml-1 border-l-2 border-blue-200 dark:border-blue-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">{t('reviewList.priceStageLabel')}:</span>
            <FilterChips<PriceStage>
              ariaLabel={t('reviewList.priceStageLabel')}
              active={f.priceStage}
              onChange={(stage) => {
                f.setPriceStage(stage);
                f.setPriceSubFilter('ALL');
                onClear();
              }}
              chips={PRICE_STAGES.map((st) => ({
                id: st.id,
                label: t(`reviewList.priceStage.${st.id}`),
                count: f.quoteScoped.filter((r) => matchesPriceStage(r, st.id)).length,
              }))}
            />
          </div>
          {f.priceStage !== 'ALL' && (
            <div className="flex flex-wrap items-center gap-1.5 pl-3 ml-1.5 border-l-2 border-slate-200 dark:border-slate-700">
              <CornerDownRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">{t('reviewList.priceStatusLabel')}:</span>
              <FilterChips<PriceSubFilter>
                ariaLabel={t('reviewList.priceSteps')}
                active={f.priceSubFilter}
                onChange={(p) => {
                  f.setPriceSubFilter(p === f.priceSubFilter ? 'ALL' : p);
                  onClear();
                }}
                chips={(PRICE_STAGES.find((st) => st.id === f.priceStage)?.subs ?? []).map((id) => ({
                  id,
                  label: t(`reviewList.priceStep.${id}`),
                  count: f.quoteScoped.filter((r) => matchesPriceSub(r, id)).length,
                }))}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Search, scope and quick filters of the requisitions list in one card. */
export const RequisitionsFilterCard: React.FC<{
  f: RequisitionFilters;
  canReview: boolean;
  overdue: ReturnType<typeof useOverdueByRequisition>;
  onClear: () => void;
}> = ({ f, canReview, overdue, onClear }) => {
  const { t } = useLanguage();
  const { demandReasons } = useProcurement();
  const allProcesses: ProcessType[] = useMasterData().activeProcessCodes;
  const prepGrid = f.perspective === 'APPRAISAL_PREP' && canReview;
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
        <FindInput
          aria-label={t('reviewList.search')}
          value={f.searchTerm}
          onChange={f.setSearchTerm}
          clearLabel={t('qcode.clearSearch')}
          placeholder={t('reviewList.searchPlaceholder')}
          className="w-full md:w-80"
        />
        {f.perspective === 'MY_PROCESS' && (
          <select
            aria-label={t('reviewList.process')}
            title={t('reviewList.processTip')}
            value={f.engineerProcess}
            onChange={(e) => {
              f.setEngineerProcess(e.target.value as ProcessType);
              onClear();
            }}
            className={selectClass}
          >
            {(canReview ? [ANY_PROCESS, ...allProcesses] : allProcesses).map((p) => (
              <option key={p} value={p}>
                {isAnyProcess(p) ? t('reviewList.allProcesses') : p}
              </option>
            ))}
          </select>
        )}
        <select aria-label={t('reviewList.demandFilter')} value={f.demandFilter} onChange={(e) => f.setDemandFilter(e.target.value)} className={selectClass}>
          <option value="ALL">{t('reviewList.allReasons')}</option>
          {demandReasons.map((r) => (
            <option key={r.code} value={r.code} title={r.label}>
              {r.code} · {r.label}
            </option>
          ))}
        </select>
        <select
          aria-label={t('reviewList.purposeFilter')}
          value={f.purposeFilter}
          onChange={(e) => {
            f.setPurposeFilter(e.target.value as PurposeFilter);
            onClear();
          }}
          className={selectClass}
        >
          {PURPOSE_FILTERS.map((p) => (
            <option key={p} value={p}>
              {t(`reviewList.purpose.${p}`)}
            </option>
          ))}
        </select>
        {!(prepGrid && f.prepView === 'GRID') && (
          <select
            aria-label={t('reviewList.groupBy')}
            value={f.groupBy}
            onChange={(e) => f.setGroupBy(e.target.value as GroupBy)}
            className={selectClass}
          >
            <option value="DEFAULT">{t('reviewList.groupBy')}: {t('reviewList.groupDefault')}</option>
            <option value="TEAM">{t('reviewList.groupBy')}: {t('reviewList.groupTeam')}</option>
            <option value="PROCESS">{t('reviewList.groupBy')}: {t('reviewList.groupProcess')}</option>
            <option value="TEAM_PROCESS">{t('reviewList.groupBy')}: {t('reviewList.groupTeamProcess')}</option>
          </select>
        )}
        {prepGrid && (
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden font-semibold" role="group" aria-label={t('reviewList.prepView')}>
            {(['GRID', 'LIST'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={f.prepView === v}
                onClick={() => f.setPrepView(v)}
                className={`px-3 py-1.5 ${f.prepView === v ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}
              >
                {v === 'GRID' ? t('reviewList.viewGrid') : t('reviewList.viewList')}
              </button>
            ))}
          </div>
        )}
        {/* Not in the appraisal preparation, where the overview above already sums it up. */}
        {f.perspective !== 'APPRAISAL_PREP' && <ScopeFigures f={f} overdue={overdue} />}
      </div>
    </section>
  );
};
