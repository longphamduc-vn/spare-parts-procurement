import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';

export type MasterTab = 'ORG' | 'EQUIPMENT' | 'PERSONNEL';

/** The chain of master tables with counts, plus any broken links between them. */
export const MasterDataLinks: React.FC<{ active: string; onOpen: (tab: MasterTab) => void }> = ({ active, onOpen }) => {
  const { processes, parts, units, lines, master, integrity } = useMasterData();
  const { t } = useLanguage();
  const [showIssues, setShowIssues] = useState(false);
  const steps: { tab: MasterTab; label: string; count: number; hint: string }[] = [
    {
      tab: 'ORG',
      label: t('settings.tabOrg', 'Organisation & Processes'),
      count: processes.length + master.teams.length + parts.length + units.length,
      hint: `${processes.length} proc · ${master.teams.length} team · ${parts.length} part · ${units.length} unit`,
    },
    {
      tab: 'EQUIPMENT',
      label: t('settings.tabEquipment', 'Lines & Equipment'),
      count: lines.length + master.emNos.length,
      hint: `${lines.length} lines · ${master.emNos.length} EM No`,
    },
  ];
  const tabOf = (area: string): MasterTab =>
    area === 'PERSON' ? 'PERSONNEL' : area === 'TEAM' || area === 'PART' || area === 'UNIT' ? 'ORG' : 'EQUIPMENT';

  return (
    <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {steps.map((s, i) => (
          <React.Fragment key={s.tab}>
            {i > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-300" />}
            <button
              type="button"
              onClick={() => onOpen(s.tab)}
              className={`px-3 py-1.5 rounded-xl border text-left ${
                active === s.tab
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300'
              }`}
            >
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                {s.label} <span className="font-mono text-slate-500 dark:text-slate-400">{s.count}</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{s.hint}</div>
            </button>
          </React.Fragment>
        ))}
        <div className="ml-auto text-xs">
          {integrity.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> {t('settings.linksOk', 'All links OK')}
            </span>
          ) : (
            <button type="button" onClick={() => setShowIssues((v) => !v)} className="inline-flex items-center gap-1 text-rose-600 font-semibold hover:underline">
              <AlertTriangle className="w-4 h-4" /> {t('settings.linksBroken', '{{count}} broken link(s)', { count: integrity.length })}
            </button>
          )}
        </div>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {t('settings.linksHint', "Purchase registration and rules pick from these lists: a team's processes, then its lines that run the process, then the EM Nos on them.")}
      </p>
      {showIssues && integrity.length > 0 && (
        <ul className="max-h-48 overflow-y-auto text-[11px] divide-y divide-slate-100 dark:divide-slate-800">
          {integrity.slice(0, 100).map((i, k) => (
            <li key={k} className="py-1 flex items-center gap-2">
              <span className="flex-1 text-rose-700 dark:text-rose-300">{i.message}</span>
              <button type="button" onClick={() => onOpen(tabOf(i.area))} className="text-indigo-600 hover:underline">
                {t('settings.open', 'Open')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
