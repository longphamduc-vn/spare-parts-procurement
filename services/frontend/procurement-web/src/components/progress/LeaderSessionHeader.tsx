import React from 'react';
import { HelpCircle, Users } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass } from '../common/Drawer';

/** Who held the review, when, and under which session code. */
export interface Meeting {
  leader: string;
  date: string;
  /** Typed code; empty = the default code of the date. */
  code: string;
}

/** Compact one-row meeting metadata bar (Leader, Date, Session code) with an inline help tooltip. */
export const LeaderSessionHeader: React.FC<{
  meeting: Meeting;
  sessionCode: string;
  onMeeting: (patch: Partial<Meeting>) => void;
  canRecord: boolean;
  leaderOptions?: { value: string; label: string }[];
  right?: React.ReactNode;
}> = ({ meeting, sessionCode, onMeeting, canRecord, leaderOptions = [], right }) => {
  const { t } = useLanguage();
  const hasOptions = leaderOptions.length > 0;
  const values = new Set(leaderOptions.map((o) => o.value));
  const options = meeting.leader && !values.has(meeting.leader) ? [{ value: meeting.leader, label: meeting.leader }, ...leaderOptions] : leaderOptions;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-xs">
      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
        <Users className="w-4 h-4 text-indigo-600" />
        <span>{t('lecOverview.meeting.title')}</span>
        <span title={t('lecOverview.meeting.hint')} className="text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 cursor-help">
          <HelpCircle className="w-3.5 h-3.5" />
        </span>
      </div>

      <span className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 flex-1 min-w-0">
        <label className="flex items-center gap-1.5 min-w-0" htmlFor="ls-leader">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">{t('lecOverview.meeting.leader')}</span>
          {hasOptions ? (
            <select
              id="ls-leader"
              value={meeting.leader}
              onChange={(e) => onMeeting({ leader: e.target.value })}
              className={`${inputClass} w-44 sm:w-52 py-1 text-xs`}
              disabled={!canRecord}
            >
              <option value="">{t('lecOverview.meeting.leaderPlaceholder')}</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="ls-leader"
              value={meeting.leader}
              onChange={(e) => onMeeting({ leader: e.target.value })}
              className={`${inputClass} w-36 sm:w-40 py-1 text-xs`}
              placeholder={t('lecOverview.meeting.leaderPlaceholder')}
              disabled={!canRecord}
            />
          )}
        </label>
        <label className="flex items-center gap-1.5" htmlFor="ls-date">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">{t('lecOverview.meeting.date')}</span>
          <input
            id="ls-date"
            type="date"
            value={meeting.date}
            onChange={(e) => onMeeting({ date: e.target.value })}
            className={`${inputClass} w-36 py-1 text-xs`}
            disabled={!canRecord}
          />
        </label>
        <label className="flex items-center gap-1.5" htmlFor="ls-code">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">{t('lecOverview.meeting.code')}</span>
          <input
            id="ls-code"
            value={sessionCode}
            onChange={(e) => onMeeting({ code: e.target.value })}
            className={`${inputClass} w-32 py-1 text-xs font-mono`}
            disabled={!canRecord}
          />
        </label>
      </div>

      {right && <div className="ml-auto flex items-center gap-2 shrink-0">{right}</div>}
    </div>
  );
};
