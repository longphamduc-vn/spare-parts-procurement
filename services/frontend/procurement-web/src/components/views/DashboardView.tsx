import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProcurement } from '../../context/ProcurementContext';
import { NewRequisitionModal } from '../modals/NewRequisitionModal';
import { useLanguage } from '../../context/LanguageContext';
import { Plus, Search, List, RotateCcw } from 'lucide-react';
import { useSgStore } from '../../hooks/useSgStore';
import { lookupQCode } from '../../data/nexacroItems';
import { offlineData } from '../../data/offlineData';
import { isSsoDataMode } from '../../data/dataMode';
import { processKey } from '../../utils/sgTarget';
import {
  applyFilter,
  lastMonths,
  latestMonthWithData,
  monthlyOverview,
  myWork,
  sgTeamsInPeriod,
  spendByGroup,
  stockOfOpenCodes,
  totalOfMonths,
  workflowSteps,
} from '../../utils/dashboard';
import { computeQuoteStats } from '../../utils/quoteStats';
import { QuoteStatsBlock } from '../dashboard/QuoteStatsBlock';
import {
  ExecutiveKpiStrip,
  GroupSpendBlock,
  MonthsBlock,
  MyWorkBlock,
  PurchaseIssueBlock,
  SgBlock,
  StockBlock,
  WorkflowBlock,
  useOpenRequisitions,
  type ExecutivePillarStats,
} from '../dashboard/DashboardBlocks';

const selectClass =
  'text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors';

export const DashboardView: React.FC = () => {
  const { requisitions, setActiveView, currentRole, currentUser } = useProcurement();
  const { t } = useLanguage();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [sg] = useSgStore();
  const openRequisitions = useOpenRequisitions();

  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = useMemo(() => lastMonths(thisMonth, 12), [thisMonth]);
  // Default month: this one, or the latest one with requisitions when this one has none yet.
  const userPickedMonth = useRef(false);
  const defaultMonth = useMemo(() => latestMonthWithData(requisitions, months, thisMonth), [requisitions, months, thisMonth]);

  const [month, setMonth] = useState(defaultMonth);
  useEffect(() => {
    if (!userPickedMonth.current) {
      setMonth(defaultMonth);
    }
  }, [defaultMonth]);

  const [team, setTeam] = useState('ALL');
  const [process, setProcess] = useState('ALL');
  // SG and spend by reason group: the chosen month or the 12 months ending with it.
  const [period, setPeriod] = useState<'MONTH' | 'YEAR'>('MONTH');

  const isFiltered = month !== defaultMonth || period !== 'MONTH' || team !== 'ALL' || process !== 'ALL';
  const resetFilters = () => {
    userPickedMonth.current = false;
    setMonth(defaultMonth);
    setPeriod('MONTH');
    setTeam('ALL');
    setProcess('ALL');
  };

  const teams = useMemo(() => [...new Set(requisitions.map((r) => r.team ?? '').filter(Boolean))].sort(), [requisitions]);
  const processes = useMemo(() => [...new Set(requisitions.map(processKey))].sort(), [requisitions]);
  const reqs = useMemo(() => applyFilter(requisitions, { team, process }), [requisitions, team, process]);
  const issues = useMemo(
    () => offlineData().stockIssues(requisitions).filter((i) => (team === 'ALL' || i.team === team) && (process === 'ALL' || i.process === process)),
    [requisitions, team, process],
  );

  const steps = useMemo(() => workflowSteps(reqs), [reqs]);
  const work = useMemo(() => myWork(reqs, currentRole, currentUser.employeeId), [reqs, currentRole, currentUser.employeeId]);
  const yearMonths = useMemo(() => lastMonths(month, 12), [month]);
  const periodMonths = useMemo(() => (period === 'YEAR' ? yearMonths : [month]), [period, yearMonths, month]);
  const periodLabel = period === 'YEAR' ? `${yearMonths[0]} – ${month}` : month;
  const groups = useMemo(() => spendByGroup(reqs, period === 'YEAR' ? yearMonths : month), [reqs, period, yearMonths, month]);
  const monthRows = useMemo(() => monthlyOverview(reqs, yearMonths, sg, team), [reqs, yearMonths, sg, team]);
  const yearTotal = useMemo(() => totalOfMonths(monthRows), [monthRows]);
  const stock = useMemo(() => stockOfOpenCodes(reqs, lookupQCode), [reqs]);
  const quoteStats = useMemo(() => computeQuoteStats(reqs, month), [reqs, month]);
  const sgTeams = useMemo(
    () => sgTeamsInPeriod(teams, sg, periodMonths, team),
    [teams, sg, periodMonths, team],
  );

  const pillarStats = useMemo<ExecutivePillarStats>(() => {
    const activeRows = period === 'YEAR' ? monthRows : monthRows.filter((r) => r.month === month);
    const approvedSpend = activeRows.reduce((n, r) => n + r.approved, 0);
    const registeredSpend = activeRows.reduce((n, r) => n + r.registered, 0);
    const targetRows = activeRows.filter((r) => r.target !== null);
    const sgTarget = targetRows.length ? targetRows.reduce((n, r) => n + (r.target as number), 0) : null;

    const inPeriod = new Set(periodMonths);
    const purchasedQty = reqs
      .filter((r) => (r.status === 'ORDERED' || r.status === 'FULFILLED') && inPeriod.has(r.createdAt.slice(0, 7)))
      .reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0);
    const issuedQty = issues.filter((i) => inPeriod.has(i.month)).reduce((n, i) => n + i.qty, 0);

    const stepById = Object.fromEntries(steps.map((s) => [s.id, s.count]));
    const inReviewCount = (stepById.LEC ?? 0) + (stepById.LEADER ?? 0) + (stepById.REQUESTOR_CONFIRM ?? 0) + (stepById.COST ?? 0);
    const openPoTotal = stepById.APPROVED ?? 0;
    const orderedCount = stepById.ORDERED ?? 0;
    const receivedCount = stepById.FULFILLED ?? 0;

    return {
      periodLabel,
      approvedSpend,
      registeredSpend,
      sgTarget,
      purchasedQty,
      issuedQty,
      hasIssueData: issues.length > 0,
      isSampleIssue: !isSsoDataMode() && issues.length > 0,
      inReviewCount,
      orderedCount,
      receivedCount,
      openPoTotal,
      stockTotalCodes: stock.length,
      stockCoverableCodes: stock.filter((s) => s.coverable).length,
      stockOnOrderQty: stock.reduce((n, s) => n + s.onOrder, 0),
    };
  }, [period, monthRows, month, periodMonths, periodLabel, reqs, issues, steps, stock]);

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Combined filters & actions toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400" role="group" aria-label={t('dashboard.filtersAria', 'Dashboard filters')}>
          <label className="flex items-center gap-1.5 font-medium">
            {t('dashboard.month', 'Month')}
            <select
              aria-label={t('dashboard.month', 'Month')}
              className={selectClass}
              value={month}
              onChange={(e) => {
                userPickedMonth.current = true;
                setMonth(e.target.value);
              }}
            >
              {[...months].reverse().map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-0.5" role="group" aria-label={t('dashboard.period', 'Period')}>
            {(
              [
                ['MONTH', t('dashboard.periodMonth', 'Month')],
                ['YEAR', t('dashboard.periodYear', '12 months')],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPeriod(k)}
                aria-pressed={period === k}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  period === k
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 font-medium">
            {t('common.team')}
            <select aria-label={t('common.team')} className={selectClass} value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="ALL">{t('dashboard.allTeams', 'All teams')}</option>
              {teams.map((tm) => (
                <option key={tm} value={tm}>
                  {tm}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 font-medium">
            {t('common.process')}
            <select aria-label={t('common.process')} className={selectClass} value={process} onChange={(e) => setProcess(e.target.value)}>
              <option value="ALL">{t('dashboard.allProcesses', 'All processes')}</option>
              {processes.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              {t('dashboard.resetFilters', 'Reset filters')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto lg:pl-3 lg:border-l lg:border-slate-200/80 dark:lg:border-slate-800">
          <button
            type="button"
            onClick={() => openRequisitions({ perspective: 'ALL' })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
          >
            <List className="w-3.5 h-3.5" />
            <span>{t('dashboard.allRequisitions', 'All requisitions ({{count}})', { count: reqs.length })}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('qcode-lookup')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{t('dashboard.lookup', 'Part lookup')}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all hover:shadow-lg"
          >
            <Plus className="w-4 h-4" />
            <span>{t('dashboard.newRequisition', 'New requisition')}</span>
          </button>
        </div>
      </div>

      <ExecutiveKpiStrip stats={pillarStats} />

      <QuoteStatsBlock stats={quoteStats} month={month} onOpenList={() => openRequisitions({ perspective: 'ALL' })} />

      <div id="section-po" className="scroll-mt-4">
        <WorkflowBlock steps={steps} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <MyWorkBlock items={work} role={currentRole} />
        <SgBlock
          months={periodMonths}
          label={periodLabel}
          teams={sgTeams}
          requisitions={requisitions.filter((r) => process === 'ALL' || processKey(r) === process)}
          store={sg}
          activeTeam={team}
          onSelectTeam={(selected) => setTeam((prev) => (prev === selected ? 'ALL' : selected))}
        />
        <GroupSpendBlock rows={groups} label={periodLabel} />
      </div>

      <div id="section-spend" className="scroll-mt-4">
        <MonthsBlock rows={monthRows} total={yearTotal} activeMonth={month} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div id="section-stock" className="scroll-mt-4">
          <StockBlock rows={stock} onLookupCode={() => setActiveView('qcode-lookup')} />
        </div>
        <div id="section-issue" className="scroll-mt-4">
          <PurchaseIssueBlock requisitions={reqs} issues={issues} months={yearMonths} sample={!isSsoDataMode() && issues.length > 0} />
        </div>
      </div>

      {/* New Requisition Modal */}
      <NewRequisitionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  );
};
