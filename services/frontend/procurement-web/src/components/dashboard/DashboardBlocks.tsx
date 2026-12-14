import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Flag, PackageCheck } from 'lucide-react';
import type { RequisitionItem } from '../../types';
import { ROUTES } from '../../routes/config';
import { sgOverview, type SgStore } from '../../utils/sgTarget';
import {
  purchaseVsIssueBy,
  purchaseVsIssueByMonth,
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

export const card = 'bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4';
const title = 'text-sm font-bold text-slate-800 dark:text-slate-100';
const muted = 'text-[11px] text-slate-500 dark:text-slate-400';

export function useOpenRequisitions() {
  const navigate = useNavigate();
  return (link: RequisitionsLink) => navigate(ROUTES.REQUISITIONS, { state: link });
}

const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
const short = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `$${Math.round(n)}`);

// ---------- 1. Workflow ----------

export const WorkflowBlock: React.FC<{ steps: WorkflowStep[] }> = ({ steps }) => {
  const open = useOpenRequisitions();
  return (
    <section className={card} aria-label="Workflow">
      <h2 className={title}>Workflow</h2>
      <ol className="mt-3 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button
              onClick={() => open(s.link)}
              aria-label={`Open ${s.label}`}
              className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 hover:border-blue-400 hover:bg-blue-50/50 dark:hover:bg-slate-800 transition-colors"
            >
              <div className={muted}>
                {i + 1}. {s.label}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">{s.count}</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">{usd(s.amount)}</div>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
};

// ---------- 2. My work ----------

export const MyWorkBlock: React.FC<{ items: WorkItem[]; role: string }> = ({ items, role }) => {
  const open = useOpenRequisitions();
  return (
    <section className={card} aria-label="My work">
      <h2 className={title}>
        My work <span className={muted}>({role})</span>
      </h2>
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((w) => (
          <li key={w.label}>
            <button onClick={() => open(w.link)} className="w-full flex items-center justify-between py-2 text-xs text-slate-700 dark:text-slate-200 hover:text-blue-600">
              <span>{w.label}</span>
              <span className="flex items-center gap-1.5">
                <span className={`font-bold tabular-nums ${w.count ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}>{w.count}</span>
                <ArrowRight className="w-3 h-3" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

// ---------- 4. SG of the month ----------

/** SG of one month or summed over several (the year): approved by the leader vs the sum of the targets set. */
export const SgBlock: React.FC<{ months: string[]; label: string; teams: string[]; requisitions: readonly RequisitionItem[]; store: SgStore }> = ({
  months,
  label,
  teams,
  requisitions,
  store,
}) => {
  const rows = teams.map((team) => {
    const totals = months.map((m) => sgOverview(m, team, requisitions, [], {}, store[m]?.[team]).total);
    const set = totals.filter((t) => t.target !== null);
    return {
      team,
      approved: totals.reduce((n, t) => n + t.approved, 0),
      target: set.length ? set.reduce((n, t) => n + (t.target as number), 0) : null,
    };
  });
  return (
    <section className={card} aria-label="SG of the month">
      <h2 className={title}>
        SG {label} <span className={muted}>approved by the leader vs target</span>
      </h2>
      <ul className="mt-3 space-y-2.5">
        {rows.map((r) => {
          const pct = r.target ? Math.min(100, (r.approved / r.target) * 100) : 0;
          const over = r.target !== null && r.approved > r.target;
          return (
            <li key={r.team} className="text-xs" title={`${r.team}: ${usd(r.approved)} of ${r.target === null ? 'no target' : usd(r.target)}`}>
              <div className="flex justify-between text-slate-700 dark:text-slate-200">
                <span className="font-semibold">{r.team || '—'}</span>
                <span className="tabular-nums">
                  {usd(r.approved)} / {r.target === null ? 'no target' : usd(r.target)}
                  {over && (
                    <span className="ml-1.5 inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold">
                      <AlertTriangle className="w-3 h-3" /> over {usd(r.approved - (r.target ?? 0))}
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded bg-slate-100 dark:bg-slate-800">
                <div className={`h-1.5 rounded ${over ? 'bg-rose-600' : 'bg-blue-600 dark:bg-blue-500'}`} style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
        {!rows.length && <li className={muted}>No team.</li>}
      </ul>
    </section>
  );
};

// ---------- 5. Spend by LEC reason group ----------

export const GroupSpendBlock: React.FC<{ rows: GroupSpendRow[]; label: string }> = ({ rows, label }) => {
  const { t } = useLanguage();
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <section className={card} aria-label="Spend by reason group">
      <h2 className={title}>
        Spend by reason group (LEC) <span className={muted}>{label}, past the LEC check</span>
      </h2>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.group} className="text-xs" title={`${groupName(r.group, t)}: ${usd(r.amount)} · ${r.count} req · over ${usd(r.overAmount)}`}>
            <div className="flex justify-between text-slate-700 dark:text-slate-200">
              <span className="truncate">{groupName(r.group, t)}</span>
              <span className="tabular-nums shrink-0 ml-2">
                {usd(r.amount)} · {r.count}
                {r.overAmount > 0 && (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                    <Flag className="w-3 h-3" /> {Math.round((r.overAmount / r.amount) * 100)}% over
                  </span>
                )}
              </span>
            </div>
            <div className="mt-1 flex h-1.5 gap-[2px]" style={{ width: `${(r.amount / max) * 100}%` }}>
              {r.amount > r.overAmount && <div className="h-1.5 rounded bg-blue-600 dark:bg-blue-500" style={{ flex: r.amount - r.overAmount }} />}
              {r.overAmount > 0 && <div className="h-1.5 rounded bg-rose-600" style={{ flex: r.overAmount }} />}
            </div>
          </li>
        ))}
        {!rows.length && <li className={muted}>No spend in {label}.</li>}
      </ul>
    </section>
  );
};

// ---------- Bar chart (one axis) ----------

interface Series {
  key: string;
  label: string;
  /** Tailwind fill classes (light and dark steps). */
  fill: string;
  swatch: string;
}

const H = 160;
const PAD = { l: 44, r: 8, t: 8, b: 20 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

/** Grouped bars per category on one axis, with an optional target line and a per-category tooltip. */
function GroupedBars<T extends { [k: string]: unknown }>({
  data,
  cat,
  series,
  target,
  format,
  label,
}: {
  data: T[];
  cat: (d: T) => string;
  series: Series[];
  target?: (d: T) => number | null;
  format: (n: number) => string;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const values = data.flatMap((d) => [...series.map((s) => Number(d[s.key]) || 0), target?.(d) ?? 0]);
  const max = niceMax(Math.max(...values, 0));
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / max);
  const band = (W - PAD.l - PAD.r) / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(10, (band * 0.7 - (series.length - 1) * 2) / series.length));
  const groupW = series.length * barW + (series.length - 1) * 2;
  const ticks = [0, max / 2, max];
  const targetPts = target ? data.map((d, i) => ({ x: PAD.l + band * i + band / 2, v: target(d) })) : [];
  return (
    <div className="relative">
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1">
            <span className={`w-2.5 h-2.5 rounded-sm ${s.swatch}`} /> {s.label}
          </span>
        ))}
        {target && (
          <span className="inline-flex items-center gap-1">
            <span className="w-3 border-t-2 border-dashed border-slate-500" /> SG target
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto mt-1" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth={1} />
            <text x={PAD.l - 4} y={y(t) + 3} textAnchor="end" className="fill-slate-500 dark:fill-slate-400" fontSize={9}>
              {format(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = PAD.l + band * i + (band - groupW) / 2;
          return (
            <g key={cat(d)}>
              {hover === i && <rect x={PAD.l + band * i} y={PAD.t} width={band} height={H - PAD.t - PAD.b} className="fill-slate-100 dark:fill-slate-800" />}
              {series.map((s, k) => {
                const v = Number(d[s.key]) || 0;
                if (v <= 0) return null;
                const top = y(v);
                const h = H - PAD.b - top;
                const r = Math.min(4, barW / 2, h);
                const x = x0 + k * (barW + 2);
                // Rounded data end, square on the baseline.
                return (
                  <path
                    key={s.key}
                    className={s.fill}
                    d={`M${x},${H - PAD.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H - PAD.b} Z`}
                  />
                );
              })}
              <text x={PAD.l + band * i + band / 2} y={H - 6} textAnchor="middle" className="fill-slate-500 dark:fill-slate-400" fontSize={9}>
                {cat(d)}
              </text>
              <rect x={PAD.l + band * i} y={0} width={band} height={H} fill="transparent" onMouseEnter={() => setHover(i)} data-testid="chart-hit" />
            </g>
          );
        })}
        {targetPts.length > 0 && (
          <polyline
            points={targetPts.filter((p) => p.v !== null).map((p) => `${p.x},${y(p.v as number)}`).join(' ')}
            fill="none"
            strokeWidth={2}
            strokeDasharray="4 3"
            className="stroke-slate-500 dark:stroke-slate-400 pointer-events-none"
          />
        )}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} className="stroke-slate-300 dark:stroke-slate-600" strokeWidth={1} />
      </svg>
      {hover !== null && data[hover] && (
        <div
          role="tooltip"
          className="absolute top-6 z-10 pointer-events-none rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 shadow-lg px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200"
          style={{ left: `${Math.min(75, ((PAD.l + band * hover + band) / W) * 100)}%` }}
        >
          <div className="font-semibold">{cat(data[hover])}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-sm ${s.swatch}`} /> {s.label}: <span className="tabular-nums">{format(Number(data[hover][s.key]) || 0)}</span>
            </div>
          ))}
          {target && (
            <div>
              SG target: <span className="tabular-nums">{target(data[hover]) === null ? '—' : format(target(data[hover]) as number)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- 9. Months ----------

const FUNNEL: Series[] = [
  { key: 'registered', label: 'Registered', fill: 'fill-blue-300 dark:fill-blue-800', swatch: 'bg-blue-300 dark:bg-blue-800' },
  { key: 'approved', label: 'Approved', fill: 'fill-blue-500 dark:fill-blue-600', swatch: 'bg-blue-500 dark:bg-blue-600' },
  { key: 'ordered', label: 'Ordered', fill: 'fill-blue-700 dark:fill-blue-400', swatch: 'bg-blue-700 dark:bg-blue-400' },
  { key: 'received', label: 'Received', fill: 'fill-blue-900 dark:fill-blue-200', swatch: 'bg-blue-900 dark:bg-blue-200' },
];

const Tile: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2">
    <div className={muted}>{label}</div>
    <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">{value}</div>
    {sub && <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{sub}</div>}
  </div>
);

export const MonthsBlock: React.FC<{ rows: MonthRow[]; total: MonthRow }> = ({ rows, total }) => (
  <section className={card} aria-label="Monthly overview">
    <h2 className={title}>
      Monthly overview <span className={muted}>12 months, by registration month</span>
    </h2>
    <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2" role="group" aria-label="12-month totals">
      <Tile label="Requisitions (12 months)" value={String(total.count)} sub={`${total.rejectCount} rejected (${total.rejectPct}%)`} />
      <Tile label="Registered" value={usd(total.registered)} />
      <Tile
        label="Approved"
        value={usd(total.approved)}
        sub={total.target === null ? 'no SG target' : `${Math.round((total.approved / Math.max(1, total.target)) * 100)}% of SG ${usd(total.target)}`}
      />
      <Tile label="Ordered" value={usd(total.ordered)} />
      <Tile label="Received" value={usd(total.received)} />
      <Tile label="Over purchases" value={String(total.overCount)} sub={`${total.overPct}% of requisitions`} />
    </div>
    <div className="mt-3">
      <GroupedBars
        data={rows.map((r) => ({ ...r, cat: monthLabel(r.month) }))}
        cat={(d) => d.cat}
        series={FUNNEL}
        target={(d) => d.target}
        format={short}
        label="Registered, approved, ordered and received amounts by month with the SG target"
      />
    </div>
    <div className="overflow-x-auto mt-2">
      <table className="w-full text-[11px] tabular-nums text-slate-700 dark:text-slate-200" aria-label="Monthly overview table">
        <thead>
          <tr className="text-slate-500 dark:text-slate-400">
            <th className="text-left font-medium py-1">Month</th>
            {rows.map((r) => (
              <th key={r.month} className="text-right font-medium px-1">
                {monthLabel(r.month)}
              </th>
            ))}
            <th className="text-right font-semibold px-1 border-l border-slate-200 dark:border-slate-700">12 months</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['Requisitions', (r: MonthRow) => String(r.count)],
              ['Registered', (r: MonthRow) => short(r.registered)],
              ['Approved', (r: MonthRow) => short(r.approved)],
              ['SG target', (r: MonthRow) => (r.target === null ? '—' : short(r.target))],
              ['Over %', (r: MonthRow) => `${r.overPct}%`],
              ['Reject %', (r: MonthRow) => `${r.rejectPct}%`],
            ] as const
          ).map(([name, f]) => (
            <tr key={name} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1 text-slate-500 dark:text-slate-400">{name}</td>
              {rows.map((r) => (
                <td key={r.month} className="text-right px-1">
                  {f(r)}
                </td>
              ))}
              <td className="text-right px-1 font-semibold border-l border-slate-200 dark:border-slate-700">{f(total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

// ---------- 10. Stock ----------

export const StockBlock: React.FC<{ rows: StockRow[] }> = ({ rows }) => {
  const coverable = rows.filter((r) => r.coverable).length;
  return (
    <section className={card} aria-label="Stock of requested codes">
      <h2 className={title}>
        Stock of requested codes{' '}
        <span className={muted}>
          {rows.length} codes with open requisitions · {coverable} stock could cover
        </span>
      </h2>
      <div className="overflow-auto max-h-72 mt-2">
        <table className="w-full text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
          <thead className="sticky top-0 bg-surface dark:bg-slate-900 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="text-left font-medium py-1">Code</th>
              <th className="text-right font-medium">Demand</th>
              <th className="text-right font-medium">Onhand</th>
              <th className="text-right font-medium">Available</th>
              <th className="text-right font-medium">WH2</th>
              <th className="text-right font-medium">On order</th>
              <th className="text-left font-medium pl-2">Flag</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1">
                  <div className="font-mono">{r.code}</div>
                  <div className="text-slate-500 truncate max-w-[14rem] dark:text-slate-400">{r.name}</div>
                </td>
                <td className="text-right">
                  {r.demand} <span className="text-slate-500 dark:text-slate-400">({r.requisitions})</span>
                </td>
                <td className="text-right">{r.onhand}</td>
                <td className="text-right">{r.available}</td>
                <td className="text-right">{r.wh2}</td>
                <td className="text-right">{r.onOrder}</td>
                <td className="pl-2">
                  {r.coverable ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <PackageCheck className="w-3 h-3" /> Stock covers
                    </span>
                  ) : r.onOrder > 0 ? (
                    <span className="text-slate-500 dark:text-slate-400">On order</span>
                  ) : null}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className={`${muted} py-2`}>
                  No open requisition.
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

const PURCHASE_ISSUE: Series[] = [
  { key: 'purchased', label: 'Purchased', fill: 'fill-blue-600 dark:fill-blue-500', swatch: 'bg-blue-600 dark:bg-blue-500' },
  { key: 'issued', label: 'Issued from stock', fill: 'fill-amber-500 dark:fill-amber-400', swatch: 'bg-amber-500 dark:bg-amber-400' },
];

export const PurchaseIssueBlock: React.FC<{ requisitions: readonly RequisitionItem[]; issues: readonly StockIssue[]; months: string[]; sample: boolean }> = ({
  requisitions,
  issues,
  months,
  sample,
}) => {
  const [by, setBy] = useState<'code' | 'process'>('code');
  const monthly = useMemo(() => purchaseVsIssueByMonth(requisitions, issues, months), [requisitions, issues, months]);
  const rows = useMemo(() => purchaseVsIssueBy(requisitions, issues, months, by).slice(0, 10), [requisitions, issues, months, by]);
  return (
    <section className={card} aria-label="Purchase vs stock issue">
      <div className="flex items-center justify-between gap-2">
        <h2 className={title}>
          Purchase vs stock issue <span className={muted}>quantity, 12 months</span>
          {sample && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Sample issue data</span>}
        </h2>
        <div className="flex text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Purchase vs issue by">
          {(['code', 'process'] as const).map((k) => (
            <button key={k} onClick={() => setBy(k)} aria-pressed={by === k} className={`px-2 py-0.5 ${by === k ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
              By {k}
            </button>
          ))}
        </div>
      </div>
      {issues.length === 0 ? (
        <p className={`${muted} mt-2`}>No stock issue data yet (to be read from EMS).</p>
      ) : (
        <>
          <div className="mt-2">
            <GroupedBars
              data={monthly.map((r) => ({ ...r, cat: monthLabel(r.key) }))}
              cat={(d) => d.cat}
              series={PURCHASE_ISSUE}
              format={(n) => String(Math.round(n))}
              label="Purchased and issued quantities by month"
            />
          </div>
          <table className="w-full mt-2 text-[11px] tabular-nums text-slate-700 dark:text-slate-200" aria-label={`Purchase vs issue by ${by}`}>
            <thead className="text-slate-500 dark:text-slate-400">
              <tr>
                <th className="text-left font-medium py-1">{by === 'code' ? 'Code' : 'Process'}</th>
                <th className="text-right font-medium">Purchased</th>
                <th className="text-right font-medium">Issued</th>
                <th className="text-right font-medium">Purchased − issued</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1 font-mono">{r.key}</td>
                  <td className="text-right">{r.purchased}</td>
                  <td className="text-right">{r.issued}</td>
                  <td className={`text-right ${r.purchased - r.issued > 0 ? 'font-semibold' : ''}`}>{r.purchased - r.issued}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
};
