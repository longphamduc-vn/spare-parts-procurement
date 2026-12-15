import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EquipmentRow } from './equipmentModel';

export type EquipmentKind = 'line' | 'process' | 'emNo';

/** Category colours of the tree levels (tags, not states). */
const KIND_STYLE: Record<EquipmentKind, string> = {
  line: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  process: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300',
  emNo: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

export const EquipmentKindBadge: React.FC<{ kind: EquipmentKind }> = ({ kind }) => {
  const { t } = useLanguage();
  return <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${KIND_STYLE[kind]}`}>{t(`setup.equipment.kind.${kind}`)}</span>;
};

/** Broken links in rose (the reasons in the title), else OK. */
export const LinksCell: React.FC<{ row: EquipmentRow }> = ({ row }) => {
  const { t } = useLanguage();
  return row.issues.length ? (
    <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400" title={row.issues.join(' | ')}>
      {t('emNo.linksBroken')}
    </span>
  ) : (
    <span className="text-[11px] text-emerald-700 dark:text-emerald-400">{t('emNo.linksOk')}</span>
  );
};

/** The team's name; the stored id in grey when it is not a known team. */
export const TeamCell: React.FC<{ row: EquipmentRow }> = ({ row }) => {
  const { t } = useLanguage();
  if (row.teamName) return <span className="truncate" title={row.teamName}>{row.teamName}</span>;
  return <span className="text-slate-500 dark:text-slate-400 truncate" title={row.record.team}>{row.record.team || t('setup.equipment.noTeam')}</span>;
};
