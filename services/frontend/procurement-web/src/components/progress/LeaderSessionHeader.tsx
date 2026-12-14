import React from 'react';
import { Users } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass, labelClass } from '../common/Drawer';
import type { summarize } from '../../utils/leaderReview';
import type { AgendaFilters } from './useAgendaFilters';
import { processLabel, toggled, usd } from './leaderSessionFormat';

/** Who held the review, when, and under which session code. */
export interface Meeting {
  leader: string;
  date: string;
  /** Typed code; empty = the default code of the date. */
  code: string;
}

/** Meeting fields and the figures of the session. */
export const LeaderSessionHeader: React.FC<{
  meeting: Meeting;
  sessionCode: string;
  onMeeting: (patch: Partial<Meeting>) => void;
  canRecord: boolean;
  summary: ReturnType<typeof summarize>;
  coverable: number;
  exceptions: number;
  groupLabel: (g: string) => string;
}> = ({ meeting, sessionCode, onMeeting, canRecord, summary, coverable, exceptions, groupLabel }) => (
  <div className="p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
    <div className="flex items-start gap-2">
      <Users className="w-4 h-4 text-indigo-600 mt-0.5" />
      <div className="text-xs text-slate-600 dark:text-slate-400">
        <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">Leader review session</div>
        Review the items with the leader offline, then record the meeting. Every item is approved unless you enter an exception;
        approved items go to the requestor to confirm. Over purchases are marked in the LEC review. Open an item to see its
        picture, part data and stock.
      </div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div>
        <label className={labelClass} htmlFor="ls-leader">Leader</label>
        <input id="ls-leader" value={meeting.leader} onChange={(e) => onMeeting({ leader: e.target.value })} className={inputClass} placeholder="Who held the review" disabled={!canRecord} />
      </div>
      <div>
        <label className={labelClass} htmlFor="ls-date">Meeting date</label>
        <input id="ls-date" type="date" value={meeting.date} onChange={(e) => onMeeting({ date: e.target.value })} className={inputClass} disabled={!canRecord} />
      </div>
      <div>
        <label className={labelClass} htmlFor="ls-code">Session code</label>
        <input id="ls-code" value={sessionCode} onChange={(e) => onMeeting({ code: e.target.value })} className={`${inputClass} font-mono`} disabled={!canRecord} />
      </div>
    </div>
    <dl className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
      {[
        ['Items', `${summary.items} (${summary.requisitions} requests)`],
        ['Amount', usd(summary.amount)],
        ['Over purchase', String(summary.overPurchase)],
        ['Stock could cover', String(coverable)],
        ['To discuss', String(summary.flagged)],
        ['Exceptions', String(exceptions)],
      ].map(([k, v]) => (
        <div key={k} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60">
          <dt className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">{k}</dt>
          <dd className="font-mono font-bold text-slate-900 dark:text-slate-100">{v}</dd>
        </div>
      ))}
    </dl>
    {summary.byGroup.length > 0 && (
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        By reason group: {summary.byGroup.map((d) => `${groupLabel(d.group)} ${d.count} (${usd(d.amount)})`).join(' · ')}
      </p>
    )}
  </div>
);

/** Process and reason-group chips with their counts, and how the agenda is grouped. */
export const AgendaFilterCard: React.FC<{ filters: AgendaFilters; groupLabel: (g: string) => string }> = ({ filters, groupLabel }) => {
  const { t } = useLanguage();
  const { grouping, setGrouping } = filters;
  const rows = [
    [t('lecOverview.processes'), filters.processCounts, filters.processFilter, filters.setProcessFilter, processLabel],
    [t('lecOverview.reasonGroups'), filters.reasonCounts, filters.reasonFilter, filters.setReasonFilter, groupLabel],
  ] as const;
  return (
    <div className="p-3 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs" aria-label="Leader review filters">
      {rows.map(([title, counts, selected, setSelected, label]) => (
        <div key={title} className="flex flex-wrap items-center gap-1.5">
          <span className="w-20 font-bold text-slate-500 dark:text-slate-400">{title}</span>
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            aria-pressed={selected.size === 0}
            className={`px-2 py-0.5 rounded-full border font-semibold ${selected.size === 0 ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700'}`}
          >
            {t('lecOverview.all')}
          </button>
          {counts.map(([k, v]) => (
            <button
              key={k}
              type="button"
              aria-pressed={selected.has(k)}
              onClick={() => setSelected((s) => toggled(s, k))}
              className={`px-2 py-0.5 rounded-full border font-semibold ${selected.has(k) ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
            >
              {label(k)} <span className="opacity-75 font-mono">{v.count} · {usd(v.amount)}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-20 font-bold text-slate-500 dark:text-slate-400">{t('lecOverview.groupBy')}</span>
        {(
          [
            ['PROCESS', t('lecOverview.process')],
            ['REASON', t('lecOverview.reasonGroup')],
            ['ITEM', t('lecOverview.item')],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            aria-pressed={grouping === id}
            onClick={() => setGrouping(id)}
            className={`px-2 py-0.5 rounded-lg border font-semibold ${grouping === id ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
};
