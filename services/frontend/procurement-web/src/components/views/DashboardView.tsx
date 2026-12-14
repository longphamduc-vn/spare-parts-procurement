import React, { useMemo, useState } from 'react';
import { useProcurement } from '../../context/ProcurementContext';
import { NewRequisitionModal } from '../modals/NewRequisitionModal';
import { useLanguage } from '../../context/LanguageContext';
import { Plus, Search, List } from 'lucide-react';
import { useSgStore } from '../../hooks/useSgStore';
import { lookupQCode } from '../../data/nexacroItems';
import { offlineData } from '../../data/offlineData';
import { isSsoDataMode } from '../../data/dataMode';
import { monthOf, processKey } from '../../utils/sgTarget';
import {
  applyFilter,
  lastMonths,
  monthlyOverview,
  myWork,
  spendByGroup,
  stockOfOpenCodes,
  totalOfMonths,
  workflowSteps,
} from '../../utils/dashboard';
import {
  GroupSpendBlock,
  MonthsBlock,
  MyWorkBlock,
  PurchaseIssueBlock,
  SgBlock,
  StockBlock,
  WorkflowBlock,
  useOpenRequisitions,
} from '../dashboard/DashboardBlocks';

const selectClass =
  'text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2 py-1';

export const DashboardView: React.FC = () => {
  const { requisitions, setActiveView, currentRole, currentUser } = useProcurement();
  const { t } = useLanguage();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [sg] = useSgStore();
  const openRequisitions = useOpenRequisitions();

  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = useMemo(() => lastMonths(thisMonth, 12), [thisMonth]);
  // Default month: this one, or the latest one with requisitions when this one has none yet.
  const [month, setMonth] = useState(() => {
    if (requisitions.some((r) => monthOf(r.createdAt) === thisMonth)) return thisMonth;
    const latest = requisitions.map((r) => monthOf(r.createdAt)).filter((m) => months.includes(m)).sort().pop();
    return latest ?? thisMonth;
  });
  const [team, setTeam] = useState('ALL');
  const [process, setProcess] = useState('ALL');
  // SG and spend by reason group: the chosen month or the 12 months ending with it.
  const [period, setPeriod] = useState<'MONTH' | 'YEAR'>('MONTH');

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
  const periodMonths = period === 'YEAR' ? yearMonths : [month];
  const periodLabel = period === 'YEAR' ? `${yearMonths[0]} – ${month}` : month;
  const groups = useMemo(() => spendByGroup(reqs, period === 'YEAR' ? yearMonths : month), [reqs, period, yearMonths, month]);
  const monthRows = useMemo(() => monthlyOverview(reqs, yearMonths, sg, team), [reqs, yearMonths, sg, team]);
  const yearTotal = useMemo(() => totalOfMonths(monthRows), [monthRows]);
  const stock = useMemo(() => stockOfOpenCodes(reqs, lookupQCode), [reqs]);
  const sgTeams = useMemo(
    () => (team === 'ALL' ? [...new Set([...teams, ...Object.keys(sg[month] ?? {})])].sort() : [team]),
    [team, teams, sg, month],
  );

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Shortcuts (the page title is in the header) */}
      <div className="flex justify-end">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setActiveView('qcode-lookup')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-200 transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{t('dashboard.lookup')}</span>
          </button>

          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-all hover:shadow-lg"
          >
            <Plus className="w-4 h-4" />
            <span>{t('dashboard.newRequisition')}</span>
          </button>
        </div>
      </div>

      {/* Common filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300" role="group" aria-label="Dashboard filters">
        <label className="flex items-center gap-1">
          Month
          <select aria-label="Month" className={selectClass} value={month} onChange={(e) => setMonth(e.target.value)}>
            {[...months].reverse().map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Period">
          {(
            [
              ['MONTH', 'Month'],
              ['YEAR', '12 months'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setPeriod(k)} aria-pressed={period === k} className={`px-2 py-1 ${period === k ? 'bg-blue-600 text-white' : ''}`}>
              {l}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1">
          Team
          <select aria-label="Team" className={selectClass} value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="ALL">All teams</option>
            {teams.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Process
          <select aria-label="Process" className={selectClass} value={process} onChange={(e) => setProcess(e.target.value)}>
            <option value="ALL">All processes</option>
            {processes.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => openRequisitions({ perspective: 'ALL' })} className="ml-auto inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline">
          <List className="w-3.5 h-3.5" /> All requisitions ({requisitions.length})
        </button>
      </div>

      <WorkflowBlock steps={steps} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <MyWorkBlock items={work} role={currentRole} />
        <SgBlock months={periodMonths} label={periodLabel} teams={sgTeams} requisitions={requisitions.filter((r) => process === 'ALL' || processKey(r) === process)} store={sg} />
        <GroupSpendBlock rows={groups} label={periodLabel} />
      </div>

      <MonthsBlock rows={monthRows} total={yearTotal} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <StockBlock rows={stock} />
        <PurchaseIssueBlock requisitions={reqs} issues={issues} months={yearMonths} sample={!isSsoDataMode() && issues.length > 0} />
      </div>

      {/* New Requisition Modal */}
      <NewRequisitionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  );
};
