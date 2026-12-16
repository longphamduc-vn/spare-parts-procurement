import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  DollarSign,
  Flag,
  Inbox,
  Package,
  PackageCheck,
  PieChart,
  Target,
  Truck,
} from 'lucide-react';
import type { RequisitionItem } from '../../types';
import { ROUTES } from '../../routes/config';
import { sgOverview, type SgStore } from '../../utils/sgTarget';
import {
  purchaseVsIssueBy,
  purchaseVsIssueByMonth,
  splitTargetSegments,
  type GroupSpendRow,
  type MonthRow,
  type RequisitionsLink,
  type StockIssue,
  type StockRow,
  type WorkItem,
  type WorkflowStep,
} from '../../utils/dashboard';
import { groupName, usd } from '../progress/ReasonMatrix';
import { useLanguage } from '../../context/LanguageContext';

export const card =
  'bg-surface dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const title = 'text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-100';
const subtitle = 'text-[11px] text-slate-500 dark:text-slate-400 mt-0.5';
const muted = 'text-[11px] text-slate-500 dark:text-slate-400';

const CardHeader: React.FC<{
  icon: React.ReactNode;
  heading: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
}> = ({ icon, heading, sub, right }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="flex items-start gap-2.5 min-w-0">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
        {icon}
      </div>
      <div className="min-w-0">
        <h2 className={title}>{heading}</h2>
        {sub && <p className={subtitle}>{sub}</p>}
      </div>
    </div>
    {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
  </div>
);

export function useOpenRequisitions() {
  const navigate = useNavigate();
  return (link: RequisitionsLink) => navigate(ROUTES.REQUISITIONS, { state: link });
}

const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
const short = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `$${Math.round(n)}`);

const STEP_ACCENT: Record<string, string> = {
  LEC: 'bg-blue-500',
  LEADER: 'bg-indigo-500',
  REQUESTOR_CONFIRM: 'bg-amber-500',
  COST: 'bg-violet-500',
  APPROVED: 'bg-sky-500',
  ORDERED: 'bg-cyan-600',
  FULFILLED: 'bg-emerald-500',
};

// ---------- 0. Executive 4-pillar KPI Strip ----------

export interface ExecutivePillarStats {
  periodLabel: string;
  approvedSpend: number;
  registeredSpend: number;
  sgTarget: number | null;
  purchasedQty: number;
  issuedQty: number;
  hasIssueData: boolean;
  isSampleIssue: boolean;
  inReviewCount: number;
  orderedCount: number;
  receivedCount: number;
  openPoTotal: number;
  stockTotalCodes: number;
  stockCoverableCodes: number;
  stockOnOrderQty: number;
}

const scrollTo = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

export const ExecutiveKpiStrip: React.FC<{ stats: ExecutivePillarStats }> = ({ stats }) => {
  const { t } = useLanguage();
  const spendPct = stats.sgTarget && stats.sgTarget > 0 ? Math.round((stats.approvedSpend / stats.sgTarget) * 100) : null;
  const spendOver = spendPct !== null && spendPct > 100;
  const poDoneTotal = stats.orderedCount + stats.receivedCount;
  const poTotal = stats.inReviewCount + stats.openPoTotal + poDoneTotal;
  const poProgressPct = poTotal > 0 ? Math.round((poDoneTotal / poTotal) * 100) : 0;
  const stockPct = stats.stockTotalCodes > 0 ? Math.round((stats.stockCoverableCodes / stats.stockTotalCodes) * 100) : 0;
  const issueRatio =
    stats.hasIssueData && stats.purchasedQty > 0
      ? Math.min(100, Math.round((stats.issuedQty / stats.purchasedQty) * 100))
      : stats.hasIssueData && stats.issuedQty > 0
        ? 100
        : 0;

  const cards = [
    {
      id: 'section-spend',
      label: t('dashboard.pillarSpend', 'Purchasing spend'),
      icon: <DollarSign className="w-4 h-4" />,
      iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
      value: usd(stats.approvedSpend),
      badge: spendPct !== null ? `${spendPct}%` : undefined,
      badgeTone: spendOver
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
        : spendPct !== null && spendPct >= 80
          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
          : 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
      sub:
        stats.sgTarget !== null && spendPct !== null
          ? t('dashboard.pillarSpendSub', '{{period}} · {{pct}}% of SG {{target}}', {
              period: stats.periodLabel,
              pct: spendPct,
              target: usd(stats.sgTarget),
            })
          : t('dashboard.pillarSpendNoTarget', '{{period}} · Registered {{registered}}', {
              period: stats.periodLabel,
              registered: usd(stats.registeredSpend),
            }),
      barPct: spendPct !== null ? Math.min(100, spendPct) : 0,
      barColor: spendOver ? 'bg-rose-500' : 'bg-blue-600 dark:bg-blue-500',
    },
    {
      id: 'section-issue',
      label: t('dashboard.pillarIssue', 'Stock issue'),
      icon: <ArrowLeftRight className="w-4 h-4" />,
      iconBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400',
      value: stats.hasIssueData ? stats.issuedQty.toLocaleString() : '—',
      badge: stats.isSampleIssue ? t('dashboard.sampleIssueData', 'Sample issue data') : undefined,
      badgeTone: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
      sub: stats.hasIssueData
        ? t('dashboard.pillarIssueSub', 'Issued {{issued}} vs Purchased {{purchased}}', {
            issued: stats.issuedQty.toLocaleString(),
            purchased: stats.purchasedQty.toLocaleString(),
          })
        : t('dashboard.pillarIssueEmpty', 'No stock issue data yet'),
      barPct: issueRatio,
      barColor: 'bg-amber-500 dark:bg-amber-400',
    },
    {
      id: 'section-po',
      label: t('dashboard.pillarPo', 'PO progress'),
      icon: <Truck className="w-4 h-4" />,
      iconBg: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
      value: `${poProgressPct}%`,
      badge: t('dashboard.pillarPoInReview', '{{count}} in review', { count: stats.inReviewCount }),
      badgeTone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      sub: t('dashboard.pillarPoSub', '{{ordered}} ordered · {{received}} received', {
        ordered: stats.orderedCount,
        received: stats.receivedCount,
      }),
      barPct: poProgressPct,
      barColor: 'bg-indigo-600 dark:bg-indigo-500',
    },
    {
      id: 'section-stock',
      label: t('dashboard.pillarStock', 'Inventory coverage'),
      icon: <Package className="w-4 h-4" />,
      iconBg: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400',
      value: `${stats.stockCoverableCodes} / ${stats.stockTotalCodes}`,
      badge: t('dashboard.pillarStockOnOrder', '{{qty}} qty on order', { qty: stats.stockOnOrderQty.toLocaleString() }),
      badgeTone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
      sub: t('dashboard.pillarStockSub', '{{coverable}} of {{total}} codes coverable', {
        coverable: stats.stockCoverableCodes,
        total: stats.stockTotalCodes,
      }),
      barPct: stockPct,
      barColor: 'bg-emerald-500 dark:bg-emerald-400',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" role="region" aria-label="Executive KPI summary">
      {cards.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => scrollTo(c.id)}
          aria-label={t('dashboard.jumpToSection', 'Jump to {{section}}', { section: c.label })}
          className="group text-left bg-surface dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-md transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${c.iconBg}`}>
                {c.icon}
              </span>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">{c.label}</span>
            </div>
            {c.badge && (
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${c.badgeTone}`}>
                {c.badge}
              </span>
            )}
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums leading-none">
            {c.value}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">{c.sub}</div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-300 ${c.barColor}`} style={{ width: `${c.barPct}%` }} />
          </div>
        </button>
      ))}
    </div>
  );
};

// ---------- 1. Workflow ----------

export const WorkflowBlock: React.FC<{ steps: WorkflowStep[] }> = ({ steps }) => {
  const { t } = useLanguage();
  const open = useOpenRequisitions();
  const totalCount = steps.reduce((sum, s) => sum + s.count, 0);
  const totalAmount = steps.reduce((sum, s) => sum + s.amount, 0);
  const maxCount = Math.max(0, ...steps.map((s) => s.count));

  return (
    <section className={card} aria-label={t('dashboard.workflowTitle', 'Workflow')}>
      <CardHeader
        icon={<Activity className="w-3.5 h-3.5" />}
        heading={t('dashboard.workflowTitle', 'Workflow')}
        right={
          <div className="inline-flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-1 text-xs tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              {t('dashboard.totalPipeline', 'Total pipeline: {{count}} · {{amount}}', {
                count: totalCount,
                amount: usd(totalAmount),
              })}
            </span>
          </div>
        }
      />
      <ol className="mt-4 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5 xl:gap-3">
        {steps.map((s, i) => {
          const isZero = s.count === 0;
          const isPeak = maxCount > 0 && s.count === maxCount;
          const stepLabel = t(`dashboard.steps.${s.id}`, s.label);
          const accent = STEP_ACCENT[s.id] ?? 'bg-blue-500';
          return (
            <li key={s.id} className="relative">
              <button
                type="button"
                onClick={() => open(s.link)}
                aria-label={t('dashboard.openStep', 'Open {{step}}', { step: stepLabel })}
                className={`group relative overflow-hidden w-full h-full text-left rounded-xl border px-3 py-3 transition-all ${
                  isPeak
                    ? 'border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/25 shadow-sm hover:border-blue-400'
                    : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/60'
                } ${isZero ? 'opacity-55 hover:opacity-90' : ''}`}
              >
                <span className={`absolute inset-x-0 top-0 h-0.5 ${isZero ? 'bg-transparent' : accent}`} />
                <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    <span className="tabular-nums text-slate-500 dark:text-slate-400 mr-1">{i + 1}.</span>
                    {stepLabel}
                  </span>
                </div>
                <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                  {s.count}
                </div>
                <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {usd(s.amount)}
                </div>
              </button>
              {i < steps.length - 1 && (
                <ChevronRight
                  aria-hidden="true"
                  className="hidden xl:block w-3.5 h-3.5 text-slate-300 dark:text-slate-600 absolute -right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

// ---------- 2. My work ----------

const WORK_LABEL_KEYS: Record<string, string> = {
  'Waiting for LEC check': 'waitingLec',
  'Price waiting': 'priceWaiting',
  'Reason group missing': 'reasonGroupMissing',
  'Ready for leader review': 'readyForLeader',
  'Feedback needed from me': 'feedbackNeeded',
  'To confirm': 'toConfirm',
  'My open requisitions': 'myOpen',
  'Over purchases': 'overPurchases',
  Rejected: 'rejected',
};

const WORK_BADGE_TONE: Record<string, string> = {
  'Waiting for LEC check': 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/20 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-500/30',
  'Price waiting': 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-500/30',
  'Reason group missing': 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-500/30',
  'Ready for leader review': 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-500/30',
  'Feedback needed from me': 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-500/30',
  'Over purchases': 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-500/30',
  Rejected: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-500/30',
};

export const MyWorkBlock: React.FC<{ items: WorkItem[]; role: string }> = ({ items, role }) => {
  const { t } = useLanguage();
  const open = useOpenRequisitions();
  const allCaughtUp = items.every((w) => w.count === 0);

  return (
    <section className={`${card} flex flex-col`} aria-label={t('dashboard.myWorkTitle', 'My work')}>
      <CardHeader
        icon={<Inbox className="w-3.5 h-3.5" />}
        heading={t('dashboard.myWorkTitle', 'My work')}
        right={
          <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {role}
          </span>
        }
      />
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80 flex-1">
        {items.map((w) => {
          const activeBadge =
            WORK_BADGE_TONE[w.label] ??
            'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/20 dark:bg-blue-950/60 dark:text-blue-300';
          return (
            <li key={w.label}>
              <button
                type="button"
                onClick={() => open(w.link)}
                className="group w-full flex items-center justify-between py-2.5 px-2 -mx-2 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                <span className="font-medium group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {WORK_LABEL_KEYS[w.label] ? t(`dashboard.work.${WORK_LABEL_KEYS[w.label]}`, w.label) : w.label}
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={`min-w-[24px] text-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                      w.count > 0
                        ? activeBadge
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-500'
                    }`}
                  >
                    {w.count}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {allCaughtUp && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{t('dashboard.allCaughtUp', "You're all caught up — nothing needs your action right now.")}</span>
        </div>
      )}
    </section>
  );
};

// ---------- 4. SG of the month ----------

/** SG of one month or summed over several (the year): approved by the leader vs the sum of the targets set. */
export const SgBlock: React.FC<{
  months: string[];
  label: string;
  teams: string[];
  requisitions: readonly RequisitionItem[];
  store: SgStore;
  onSelectTeam?: (team: string) => void;
  activeTeam?: string;
}> = ({ months, label, teams, requisitions, store, onSelectTeam, activeTeam }) => {
  const { t } = useLanguage();
  const rows = teams.map((team) => {
    const totals = months.map((m) => sgOverview(m, team, requisitions, [], {}, store[m]?.[team]).total);
    const set = totals.filter((x) => x.target !== null);
    return {
      team,
      approved: totals.reduce((n, x) => n + x.approved, 0),
      target: set.length ? set.reduce((n, x) => n + (x.target as number), 0) : null,
    };
  });

  const totalApproved = rows.reduce((n, r) => n + r.approved, 0);
  const totalTargets = rows.filter((r) => r.target !== null);
  const totalTarget = totalTargets.length ? totalTargets.reduce((n, r) => n + (r.target as number), 0) : null;

  return (
    <section className={`${card} flex flex-col`} aria-label={t('dashboard.sgTitle', 'SG {{label}}', { label })}>
      <CardHeader
        icon={<Target className="w-3.5 h-3.5" />}
        heading={t('dashboard.sgTitle', 'SG {{label}}', { label })}
        sub={t('dashboard.sgSubtitle', 'approved by the leader vs target')}
        right={
          totalTarget !== null ? (
            <span className="text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
              {usd(totalApproved)} / {usd(totalTarget)}
            </span>
          ) : undefined
        }
      />
      <ul className="mt-4 space-y-3 flex-1">
        {rows.map((r) => {
          const rawPct = r.target && r.target > 0 ? (r.approved / r.target) * 100 : null;
          const pct = rawPct !== null ? Math.min(100, rawPct) : 0;
          const over = r.target !== null && r.approved > r.target;
          const warn = rawPct !== null && rawPct >= 80 && rawPct <= 100;
          const barColor = over ? 'bg-rose-500' : warn ? 'bg-amber-500' : 'bg-blue-600 dark:bg-blue-500';
          const isActive = Boolean(activeTeam && activeTeam !== 'ALL' && activeTeam === r.team);
          const content = (
            <>
              <div className="flex justify-between items-center gap-2 text-slate-700 dark:text-slate-200">
                <span className="font-semibold text-xs truncate">{r.team || '—'}</span>
                <span className="tabular-nums shrink-0 text-right flex items-center gap-1.5">
                  <span className="font-medium text-slate-800 dark:text-slate-100">{usd(r.approved)}</span>
                  {r.target === null ? (
                    <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {t('dashboard.noTarget', 'no target')}
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-500 dark:text-slate-400">/ {usd(r.target)}</span>
                      {rawPct !== null && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            over
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : warn
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {Math.round(rawPct)}%
                        </span>
                      )}
                    </>
                  )}
                  {over && (
                    <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold text-[10px]">
                      <AlertTriangle className="w-3 h-3" /> {t('dashboard.overAmount', 'over {{amount}}', { amount: usd(r.approved - (r.target ?? 0)) })}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${pct}%` }} />
              </div>
            </>
          );

          return (
            <li
              key={r.team}
              className="text-xs"
              title={
                onSelectTeam
                  ? t('dashboard.clickToFilterTeam', 'Click to filter by team {{team}}', { team: r.team || '—' })
                  : `${r.team}: ${usd(r.approved)} / ${r.target === null ? t('dashboard.noTarget', 'no target') : usd(r.target)}`
              }
            >
              {onSelectTeam ? (
                <button
                  type="button"
                  onClick={() => onSelectTeam(r.team)}
                  aria-pressed={isActive}
                  className={`w-full text-left rounded-xl px-2.5 py-2 -mx-2.5 transition-colors border ${
                    isActive
                      ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {content}
                </button>
              ) : (
                <div className="py-1">{content}</div>
              )}
            </li>
          );
        })}
        {!rows.length && <li className={muted}>{t('dashboard.noTeam', 'No team.')}</li>}
      </ul>
    </section>
  );
};

// ---------- 5. Spend by LEC reason group ----------

export const GroupSpendBlock: React.FC<{ rows: GroupSpendRow[]; label: string }> = ({ rows, label }) => {
  const { t } = useLanguage();
  const total = rows.reduce((n, r) => n + r.amount, 0);
  const max = Math.max(1, ...rows.map((r) => r.amount));

  return (
    <section className={`${card} flex flex-col`} aria-label={t('dashboard.groupSpendTitle', 'Spend by reason group (LEC)')}>
      <CardHeader
        icon={<PieChart className="w-3.5 h-3.5" />}
        heading={t('dashboard.groupSpendTitle', 'Spend by reason group (LEC)')}
        sub={t('dashboard.groupSpendSubtitle', '{{label}}, past the LEC check', { label })}
        right={
          total > 0 ? (
            <span className="text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
              {usd(total)}
            </span>
          ) : undefined
        }
      />
      <ul className="mt-4 space-y-3 flex-1">
        {rows.map((r) => {
          const sharePct = total > 0 ? Math.round((r.amount / total) * 100) : 0;
          return (
            <li
              key={r.group}
              className="text-xs"
              title={`${groupName(r.group, t)}: ${usd(r.amount)} · ${r.count} ${t('dashboard.reqUnit', 'req')} · ${t('dashboard.overAmount', 'over {{amount}}', { amount: usd(r.overAmount) })}`}
            >
              <div className="flex items-baseline justify-between gap-2 text-slate-700 dark:text-slate-200">
                <span className="font-medium truncate">{groupName(r.group, t)}</span>
                <span className="tabular-nums shrink-0 flex items-center gap-1.5">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{usd(r.amount)}</span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    {sharePct}% · {r.count}
                  </span>
                  {r.overAmount > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                      <Flag className="w-2.5 h-2.5" /> {t('dashboard.overPct', '{{pct}}% over', { pct: Math.round((r.overAmount / r.amount) * 100) })}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="flex h-full gap-[1px]" style={{ width: `${(r.amount / max) * 100}%` }}>
                  {r.amount > r.overAmount && (
                    <div className="h-full bg-blue-600 dark:bg-blue-500 rounded-l-full last:rounded-r-full" style={{ flex: r.amount - r.overAmount }} />
                  )}
                  {r.overAmount > 0 && (
                    <div className="h-full bg-rose-500 rounded-r-full first:rounded-l-full" style={{ flex: r.overAmount }} />
                  )}
                </div>
              </div>
            </li>
          );
        })}
        {!rows.length && <li className={muted}>{t('dashboard.noSpend', 'No spend in {{label}}.', { label })}</li>}
      </ul>
    </section>
  );
};

// ---------- Responsive Bar chart (crisp pixel-sized typography) ----------

interface Series {
  key: string;
  label: string;
  /** Tailwind fill classes (light and dark steps). */
  fill: string;
  swatch: string;
}

const CHART_H = 220;
const PAD = { l: 48, r: 12, t: 12, b: 26 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const scaled = v / p;
  if (scaled <= 1) return p;
  if (scaled <= 2) return 2 * p;
  if (scaled <= 2.5) return 2.5 * p;
  if (scaled <= 5) return 5 * p;
  return 10 * p;
}

function useContainerWidth(defaultWidth = 640) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(defaultWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { ref, width };
}

/** Grouped bars per category on one axis, rendered at exact container pixels so text never distorts or balloons. */
function GroupedBars<T extends { [k: string]: unknown }>({
  data,
  cat,
  series,
  target,
  targetLabel,
  format,
  label,
  activeCategory,
}: {
  data: T[];
  cat: (d: T) => string;
  series: Series[];
  target?: (d: T) => number | null;
  targetLabel?: string;
  format: (n: number) => string;
  label: string;
  activeCategory?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const { ref, width } = useContainerWidth(720);

  const TARGET_KEY = '__target__';
  const showTarget = Boolean(target && !hiddenKeys.has(TARGET_KEY));
  const visibleSeries = useMemo(() => series.filter((s) => !hiddenKeys.has(s.key)), [series, hiddenKeys]);

  const toggleSeries = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        // Keep at least one bar series or the target line visible.
        const remainingBars = series.filter((s) => s.key !== key && !next.has(s.key)).length;
        const remainingTarget = target && key !== TARGET_KEY && !next.has(TARGET_KEY);
        if (remainingBars > 0 || remainingTarget) {
          next.add(key);
        }
      }
      return next;
    });
  };

  const W = Math.max(300, width);
  const values = data.flatMap((d) => [
    ...visibleSeries.map((s) => Number(d[s.key]) || 0),
    showTarget && target ? target(d) ?? 0 : 0,
  ]);
  const max = niceMax(Math.max(...values, 0));
  const y = (v: number) => PAD.t + (CHART_H - PAD.t - PAD.b) * (1 - v / max);
  const band = (W - PAD.l - PAD.r) / Math.max(1, data.length);
  const activeCount = Math.max(1, visibleSeries.length);
  const gap = 3;
  const barW = Math.max(4, Math.min(18, (band * 0.68 - (activeCount - 1) * gap) / activeCount));
  const groupW = activeCount * barW + (activeCount - 1) * gap;
  const ticks = [0, max * 0.25, max * 0.5, max * 0.75, max];
  const targetPts = showTarget && target ? data.map((d, i) => ({ x: PAD.l + band * i + band / 2, v: target(d) })) : [];
  const targetSegments = splitTargetSegments(targetPts);

  const isRightHalf = hover !== null && hover >= data.length / 2;
  const tooltipStyle: React.CSSProperties =
    hover === null
      ? {}
      : isRightHalf
        ? { right: `${Math.max(8, W - (PAD.l + band * hover) + 8)}px` }
        : { left: `${Math.max(8, PAD.l + band * hover + band + 8)}px` };

  return (
    <div ref={ref} className="relative">
      <div className="flex flex-wrap items-center gap-1.5 mb-2 text-[11px] text-slate-600 dark:text-slate-300">
        {series.map((s) => {
          const isHidden = hiddenKeys.has(s.key);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              aria-pressed={!isHidden}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-all ${
                isHidden
                  ? 'border-transparent bg-slate-50 dark:bg-slate-800/40 opacity-45 line-through'
                  : 'border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${s.swatch}`} /> {s.label}
            </button>
          );
        })}
        {target && (
          <button
            type="button"
            onClick={() => toggleSeries(TARGET_KEY)}
            aria-pressed={showTarget}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-all ${
              !showTarget
                ? 'border-transparent bg-slate-50 dark:bg-slate-800/40 opacity-45 line-through'
                : 'border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span className="w-3 border-t-2 border-dashed border-slate-500" /> {targetLabel ?? 'SG target'}
          </button>
        )}
      </div>

      <svg
        width={W}
        height={CHART_H}
        viewBox={`0 0 ${W} ${CHART_H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((tick, idx) => (
          <g key={tick}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(tick)}
              y2={y(tick)}
              className={idx === 0 ? 'stroke-slate-300 dark:stroke-slate-600' : 'stroke-slate-100 dark:stroke-slate-800'}
              strokeWidth={1}
              strokeDasharray={idx === 0 ? undefined : '3 3'}
            />
            <text
              x={PAD.l - 8}
              y={y(tick) + 3.5}
              textAnchor="end"
              className="fill-slate-400 dark:fill-slate-500 tabular-nums"
              fontSize={10}
            >
              {format(tick)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const category = cat(d);
          const isSelected = activeCategory === category;
          const x0 = PAD.l + band * i + (band - groupW) / 2;
          return (
            <g key={category}>
              {(hover === i || isSelected) && (
                <rect
                  x={PAD.l + band * i + 2}
                  y={PAD.t}
                  width={Math.max(0, band - 4)}
                  height={CHART_H - PAD.t - PAD.b}
                  rx={6}
                  className={
                    hover === i
                      ? 'fill-slate-100/90 dark:fill-slate-800/80'
                      : 'fill-blue-50/70 dark:fill-blue-950/30'
                  }
                />
              )}
              {visibleSeries.map((s, k) => {
                const v = Number(d[s.key]) || 0;
                if (v <= 0) return null;
                const top = y(v);
                const h = CHART_H - PAD.b - top;
                const r = Math.min(3, barW / 2, h);
                const x = x0 + k * (barW + gap);
                return (
                  <path
                    key={s.key}
                    className={s.fill}
                    d={`M${x},${CHART_H - PAD.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${CHART_H - PAD.b} Z`}
                  />
                );
              })}
              <text
                x={PAD.l + band * i + band / 2}
                y={CHART_H - 8}
                textAnchor="middle"
                fontSize={10}
                className={
                  isSelected
                    ? 'fill-blue-600 dark:fill-blue-400 font-semibold'
                    : 'fill-slate-500 dark:fill-slate-400'
                }
              >
                {category}
              </text>
              <rect
                x={PAD.l + band * i}
                y={0}
                width={band}
                height={CHART_H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                data-testid="chart-hit"
              />
            </g>
          );
        })}

        {targetSegments.map((seg, idx) =>
          seg.length > 1 ? (
            <polyline
              key={idx}
              points={seg.map((p) => `${p.x},${y(p.v)}`).join(' ')}
              fill="none"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="stroke-slate-400 dark:stroke-slate-500 pointer-events-none"
            />
          ) : null,
        )}
        {targetPts.map((p, idx) =>
          p.v !== null ? (
            <circle
              key={`pt-${idx}`}
              cx={p.x}
              cy={y(p.v)}
              r={3}
              className="fill-surface dark:fill-slate-900 stroke-slate-500 dark:stroke-slate-400 pointer-events-none"
              strokeWidth={1.75}
            />
          ) : null,
        )}
      </svg>

      {hover !== null && data[hover] && (
        <div
          role="tooltip"
          className="absolute top-10 z-20 pointer-events-none min-w-[148px] rounded-xl border border-slate-200 dark:border-slate-700 bg-surface/95 dark:bg-slate-900/95 backdrop-blur shadow-xl px-3 py-2 text-[11px] text-slate-700 dark:text-slate-200"
          style={tooltipStyle}
        >
          <div className="font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1 mb-1">
            {cat(data[hover])}
          </div>
          <div className="space-y-0.5">
            {visibleSeries.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className={`w-2 h-2 rounded-full ${s.swatch}`} /> {s.label}
                </span>
                <span className="font-semibold tabular-nums">{format(Number(data[hover][s.key]) || 0)}</span>
              </div>
            ))}
            {showTarget && target && (
              <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">{targetLabel ?? 'SG target'}</span>
                <span className="font-semibold tabular-nums">
                  {target(data[hover]) === null ? '—' : format(target(data[hover]) as number)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- 9. Months ----------

const Tile: React.FC<{ label: string; value: string; sub?: string; tone?: 'default' | 'blue' | 'emerald' | 'rose' }> = ({
  label,
  value,
  sub,
  tone = 'default',
}) => {
  const accent =
    tone === 'blue'
      ? 'border-l-2 border-l-blue-500'
      : tone === 'emerald'
        ? 'border-l-2 border-l-emerald-500'
        : tone === 'rose'
          ? 'border-l-2 border-l-rose-500'
          : '';
  return (
    <div className={`rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 px-3.5 py-2.5 ${accent}`}>
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">{label}</div>
      <div className="mt-1 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">{sub}</div>}
    </div>
  );
};

export const MonthsBlock: React.FC<{ rows: MonthRow[]; total: MonthRow; activeMonth?: string }> = ({ rows, total, activeMonth }) => {
  const { t } = useLanguage();
  const [showTable, setShowTable] = useState(true);

  const funnelSeries = useMemo<Series[]>(
    () => [
      { key: 'registered', label: t('dashboard.registered', 'Registered'), fill: 'fill-blue-300 dark:fill-blue-800', swatch: 'bg-blue-300 dark:bg-blue-800' },
      { key: 'approved', label: t('dashboard.approved', 'Approved'), fill: 'fill-blue-500 dark:fill-blue-600', swatch: 'bg-blue-500 dark:bg-blue-600' },
      { key: 'ordered', label: t('dashboard.ordered', 'Ordered'), fill: 'fill-blue-700 dark:fill-blue-400', swatch: 'bg-blue-700 dark:bg-blue-400' },
      { key: 'received', label: t('dashboard.received', 'Received'), fill: 'fill-blue-900 dark:fill-blue-200', swatch: 'bg-blue-900 dark:bg-blue-200' },
    ],
    [t],
  );

  return (
    <section className={card} aria-label={t('dashboard.monthlyTitle', 'Monthly overview')}>
      <CardHeader
        icon={<BarChart3 className="w-3.5 h-3.5" />}
        heading={t('dashboard.monthlyTitle', 'Monthly overview')}
        sub={t('dashboard.monthlySubtitle', '12 months, by registration month')}
        right={
          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            aria-expanded={showTable}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {showTable ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {showTable ? t('dashboard.hideTable', 'Hide table') : t('dashboard.showTable', 'Show table')}
          </button>
        }
      />

      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5" role="group" aria-label={t('dashboard.totalsAria', '12-month totals')}>
        <Tile
          label={t('dashboard.totalRequisitions', 'Requisitions (12 months)')}
          value={String(total.count)}
          sub={t('dashboard.rejectedSummary', '{{count}} rejected ({{pct}}%)', { count: total.rejectCount, pct: total.rejectPct })}
        />
        <Tile label={t('dashboard.registered', 'Registered')} value={usd(total.registered)} tone="blue" />
        <Tile
          label={t('dashboard.approved', 'Approved')}
          value={usd(total.approved)}
          tone="blue"
          sub={
            total.target === null
              ? t('dashboard.noTarget', 'no target')
              : t('dashboard.ofSgTarget', '{{pct}}% of SG {{target}}', {
                  pct: Math.round((total.approved / Math.max(1, total.target)) * 100),
                  target: usd(total.target),
                })
          }
        />
        <Tile label={t('dashboard.ordered', 'Ordered')} value={usd(total.ordered)} />
        <Tile label={t('dashboard.received', 'Received')} value={usd(total.received)} tone="emerald" />
        <Tile
          label={t('dashboard.overPurchases', 'Over purchases')}
          value={String(total.overCount)}
          tone={total.overCount > 0 ? 'rose' : 'default'}
          sub={t('dashboard.overPctOfReq', '{{pct}}% of requisitions', { pct: total.overPct })}
        />
      </div>

      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80">
        <GroupedBars
          data={rows.map((r) => ({ ...r, cat: monthLabel(r.month) }))}
          cat={(d) => d.cat}
          series={funnelSeries}
          target={(d) => d.target}
          targetLabel={t('dashboard.sgTarget', 'SG target')}
          format={short}
          label={t('dashboard.monthlyTitle', 'Monthly overview')}
          activeCategory={activeMonth ? monthLabel(activeMonth) : undefined}
        />
      </div>

      {showTable && (
        <div className="overflow-x-auto mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <table className="w-full text-xs tabular-nums text-slate-700 dark:text-slate-200" aria-label={t('dashboard.tableAria', 'Monthly overview table')}>
            <thead>
              <tr className="text-slate-500 dark:text-slate-400">
                <th className="text-left font-medium py-1.5 pr-3 whitespace-nowrap">{t('dashboard.tableMonth', 'Month')}</th>
                {rows.map((r) => {
                  const isActive = activeMonth === r.month;
                  return (
                    <th
                      key={r.month}
                      className={`text-right px-2 py-1.5 whitespace-nowrap ${
                        isActive ? 'font-semibold text-blue-700 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40 rounded-t-md' : 'font-medium'
                      }`}
                    >
                      {monthLabel(r.month)}
                    </th>
                  );
                })}
                <th className="text-right font-semibold pl-3 py-1.5 whitespace-nowrap border-l border-slate-200 dark:border-slate-700">
                  {t('dashboard.months12', '12 months')}
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [t('dashboard.tableRequisitions', 'Requisitions'), (r: MonthRow) => String(r.count)],
                  [t('dashboard.registered', 'Registered'), (r: MonthRow) => short(r.registered)],
                  [t('dashboard.approved', 'Approved'), (r: MonthRow) => short(r.approved)],
                  [t('dashboard.sgTarget', 'SG target'), (r: MonthRow) => (r.target === null ? '—' : short(r.target))],
                  [t('dashboard.tableOverPct', 'Over %'), (r: MonthRow) => `${r.overPct}%`],
                  [t('dashboard.tableRejectPct', 'Reject %'), (r: MonthRow) => `${r.rejectPct}%`],
                ] as const
              ).map(([name, f]) => (
                <tr key={name} className="border-t border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-1.5 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{name}</td>
                  {rows.map((r) => {
                    const isActive = activeMonth === r.month;
                    return (
                      <td
                        key={r.month}
                        className={`text-right px-2 py-1.5 whitespace-nowrap ${
                          isActive ? 'font-semibold text-blue-900 dark:text-blue-100 bg-blue-50/70 dark:bg-blue-950/40' : ''
                        }`}
                      >
                        {f(r)}
                      </td>
                    );
                  })}
                  <td className="text-right pl-3 py-1.5 font-semibold whitespace-nowrap border-l border-slate-200 dark:border-slate-700">
                    {f(total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

// ---------- 10. Stock ----------

export const StockBlock: React.FC<{ rows: StockRow[]; onLookupCode?: (code: string) => void }> = ({ rows, onLookupCode }) => {
  const { t } = useLanguage();
  const [coverableOnly, setCoverableOnly] = useState(false);
  const coverable = rows.filter((r) => r.coverable).length;
  const visibleRows = useMemo(() => (coverableOnly ? rows.filter((r) => r.coverable) : rows), [rows, coverableOnly]);

  return (
    <section className={card} aria-label={t('dashboard.stockTitle', 'Stock of requested codes')}>
      <CardHeader
        icon={<Package className="w-3.5 h-3.5" />}
        heading={t('dashboard.stockTitle', 'Stock of requested codes')}
        sub={t('dashboard.stockSubtitle', '{{count}} codes with open requisitions · {{coverable}} stock could cover', {
          count: rows.length,
          coverable,
        })}
        right={
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={coverableOnly}
              onChange={(e) => setCoverableOnly(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
            />
            {t('dashboard.onlyCoverable', 'Stock covers only')}
          </label>
        }
      />
      <div className="overflow-auto max-h-80 mt-3">
        <table className="w-full text-xs tabular-nums text-slate-700 dark:text-slate-200">
          <thead className="sticky top-0 bg-surface dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
            <tr>
              <th className="text-left font-medium py-2 pr-2">{t('dashboard.colCode', 'Code')}</th>
              <th className="text-right font-medium px-1.5">{t('dashboard.colDemand', 'Demand')}</th>
              <th className="text-right font-medium px-1.5">{t('dashboard.colOnhand', 'Onhand')}</th>
              <th className="text-right font-medium px-1.5">{t('dashboard.colAvailable', 'Available')}</th>
              <th className="text-right font-medium px-1.5">{t('dashboard.colWh2', 'WH2')}</th>
              <th className="text-right font-medium px-1.5">{t('dashboard.colOnOrder', 'On order')}</th>
              <th className="text-left font-medium pl-2">{t('dashboard.colFlag', 'Flag')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((r) => (
              <tr key={r.code} className="border-t border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                <td className="py-2 pr-2">
                  {onLookupCode ? (
                    <button
                      type="button"
                      onClick={() => onLookupCode(r.code)}
                      title={t('dashboard.openLookup', 'Look up {{code}}', { code: r.code })}
                      className="font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline text-left"
                    >
                      {r.code}
                    </button>
                  ) : (
                    <div className="font-mono font-medium">{r.code}</div>
                  )}
                  <div className="text-[11px] text-slate-500 truncate max-w-[14rem] dark:text-slate-400">{r.name}</div>
                </td>
                <td className="text-right px-1.5">
                  {r.demand} <span className="text-slate-500 dark:text-slate-400">({r.requisitions})</span>
                </td>
                <td className="text-right px-1.5">{r.onhand}</td>
                <td className="text-right px-1.5">{r.available}</td>
                <td className="text-right px-1.5">{r.wh2}</td>
                <td className="text-right px-1.5">{r.onOrder}</td>
                <td className="pl-2">
                  {r.coverable ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <PackageCheck className="w-3 h-3" /> {t('dashboard.stockCovers', 'Stock covers')}
                    </span>
                  ) : r.onOrder > 0 ? (
                    <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-400">
                      {t('dashboard.onOrderFlag', 'On order')}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
            {!visibleRows.length && (
              <tr>
                <td colSpan={7} className={`${muted} py-4 text-center`}>
                  {rows.length > 0 && coverableOnly
                    ? t('dashboard.noCoverableStock', 'No open codes can be covered by current stock.')
                    : t('dashboard.noOpenReq', 'No open requisition.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

// ---------- 11. Purchase vs stock issue ----------

export const PurchaseIssueBlock: React.FC<{ requisitions: readonly RequisitionItem[]; issues: readonly StockIssue[]; months: string[]; sample: boolean }> = ({
  requisitions,
  issues,
  months,
  sample,
}) => {
  const { t } = useLanguage();
  const [by, setBy] = useState<'code' | 'process'>('code');
  const [showAll, setShowAll] = useState(false);
  const monthly = useMemo(() => purchaseVsIssueByMonth(requisitions, issues, months), [requisitions, issues, months]);
  const allRows = useMemo(() => purchaseVsIssueBy(requisitions, issues, months, by), [requisitions, issues, months, by]);
  const rows = showAll ? allRows : allRows.slice(0, 10);
  const hasMore = allRows.length > 10;

  const purchaseIssueSeries = useMemo<Series[]>(
    () => [
      { key: 'purchased', label: t('dashboard.purchased', 'Purchased'), fill: 'fill-blue-600 dark:fill-blue-500', swatch: 'bg-blue-600 dark:bg-blue-500' },
      { key: 'issued', label: t('dashboard.issued', 'Issued'), fill: 'fill-amber-500 dark:fill-amber-400', swatch: 'bg-amber-500 dark:bg-amber-400' },
    ],
    [t],
  );

  return (
    <section className={card} aria-label={t('dashboard.purchaseIssueTitle', 'Purchase vs stock issue')}>
      <CardHeader
        icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
        heading={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{t('dashboard.purchaseIssueTitle', 'Purchase vs stock issue')}</span>
            {sample && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300">
                {t('dashboard.sampleIssueData', 'Sample issue data')}
              </span>
            )}
          </span>
        }
        sub={t('dashboard.purchaseIssueSubtitle', 'quantity, 12 months')}
        right={
          <div
            className="flex text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-0.5"
            role="group"
            aria-label={t('dashboard.byGroupAria', 'Purchase vs issue by')}
          >
            {(['code', 'process'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setBy(k)}
                aria-pressed={by === k}
                className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                  by === k ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                }`}
              >
                {k === 'code' ? t('dashboard.byCode', 'By code') : t('dashboard.byProcess', 'By process')}
              </button>
            ))}
          </div>
        }
      />

      {issues.length === 0 ? (
        <p className={`${muted} mt-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 px-3 py-4 text-center`}>
          {t('dashboard.noIssueData', 'No stock issue data yet (to be read from EMS).')}
        </p>
      ) : (
        <>
          <div className="mt-4">
            <GroupedBars
              data={monthly.map((r) => ({ ...r, cat: monthLabel(r.key) }))}
              cat={(d) => d.cat}
              series={purchaseIssueSeries}
              format={(n) => String(Math.round(n))}
              label={t('dashboard.purchaseIssueTitle', 'Purchase vs stock issue')}
            />
          </div>
          {hasMore && (
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px]">
              <span className={muted}>
                {showAll
                  ? t('dashboard.showingAllRows', 'Showing all {{total}}', { total: allRows.length })
                  : t('dashboard.showingTop', 'Showing top {{shown}} of {{total}}', { shown: rows.length, total: allRows.length })}
              </span>
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                {showAll ? t('dashboard.showTop10', 'Show top 10') : t('dashboard.showAll', 'Show all ({{total}})', { total: allRows.length })}
              </button>
            </div>
          )}
          <div className="overflow-auto max-h-72 mt-1">
            <table
              className="w-full text-xs tabular-nums text-slate-700 dark:text-slate-200"
              aria-label={t('dashboard.purchaseIssueTitle', 'Purchase vs stock issue')}
            >
              <thead className="sticky top-0 bg-surface dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <tr>
                  <th className="text-left font-medium py-2 pr-2">{by === 'code' ? t('dashboard.colCode', 'Code') : t('dashboard.process', 'Process')}</th>
                  <th className="text-right font-medium px-1.5">{t('dashboard.purchased', 'Purchased')}</th>
                  <th className="text-right font-medium px-1.5">{t('dashboard.issued', 'Issued')}</th>
                  <th className="text-right font-medium pl-1.5">{t('dashboard.diff', 'Purchased − issued')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-slate-100 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-1.5 pr-2 font-mono">{r.key}</td>
                    <td className="text-right px-1.5">{r.purchased}</td>
                    <td className="text-right px-1.5">{r.issued}</td>
                    <td className={`text-right pl-1.5 ${r.purchased - r.issued > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : ''}`}>
                      {r.purchased - r.issued}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
