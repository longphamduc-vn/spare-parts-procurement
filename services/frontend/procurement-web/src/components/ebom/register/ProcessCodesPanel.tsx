import React from 'react';
import { ListChecks, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomItemInfo } from '../../../types/ebom';
import { buttonClass } from '../../common/Drawer';
import { EmptyState } from '../../common/EmptyState';
import { Panel } from '../../common/Panel';
import { CodeCell, MUTED, NUM, TABLE, TBODY, TD, TH, THEAD } from '../ebomUi';
import { AddCodes } from './AddCodes';
import { addCodes, toggleCodeDelete } from './registerDraft';
import type { RegisterState } from './useRegister';

const COLUMNS = [['code', 'w-80'], ['placed', 'w-28 text-right'], ['note', 'w-48'], ['actions', 'w-12']] as const;

interface CodeLine {
  item: string;
  placed: number | null;
  note: string;
  state: 'stored' | 'new' | 'deleted';
}

/** Codes known to be used in the process, not all placed on a target yet: the to-do list of the registration. */
export const ProcessCodesPanel: React.FC<{ state: RegisterState; canEdit: boolean }> = ({ state, canEdit }) => {
  const { t } = useLanguage();
  const data = state.data;
  if (!data) return null;
  const lines: CodeLine[] = [
    ...[...state.draft.codes.keys()].map((item) => ({ item, placed: null, note: '', state: 'new' as const })),
    ...data.codes.map((c) => ({ item: c.item, placed: c.placed, note: c.note, state: state.draft.codeDeletes.has(c.item) ? 'deleted' as const : 'stored' as const })),
  ];
  const add = (items: EbomItemInfo[]) => (state.learn(items), state.setDraft(addCodes(state.draft, data, items.map((i) => i.item))));
  return (
    <Panel className="p-4 space-y-3">
      <div>
        <h3 className="font-bold text-sm">{t('ebom.processCodes.title')}</h3>
        <p className={MUTED}>{t('ebom.processCodes.intro')}</p>
      </div>
      {canEdit && <AddCodes label={t('ebom.processCodes.add')} onAdd={add} />}
      <table className={TABLE} aria-label={t('ebom.processCodes.title')}>
        <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebom.processCodes.col.${key}`)}</th>)}</tr></thead>
        <tbody className={TBODY}>
          {lines.length === 0 && <EmptyState icon={ListChecks} colSpan={COLUMNS.length}>{t('ebom.processCodes.empty')}</EmptyState>}
          {lines.map((l) => (
            <tr key={l.item} className={l.state === 'deleted' ? 'opacity-50 line-through' : l.state === 'new' ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''}>
              <td className={TD}><CodeCell code={l.item} info={state.infos.get(l.item)} /></td>
              <td className={`${TD} ${NUM}`}>{l.placed === null ? '—' : l.placed || t('ebom.processCodes.notPlaced')}</td>
              <td className={`${TD} truncate ${MUTED}`} title={l.note}>{l.note || '—'}</td>
              <td className={TD}>
                {canEdit && (
                  <button type="button" onClick={() => state.setDraft(toggleCodeDelete(state.draft, data, l.item))} className={buttonClass.ghost}
                    aria-label={t(l.state === 'deleted' ? 'ebom.rows.restore' : 'ebom.rows.delete', { code: l.item })}>
                    {l.state === 'deleted' ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
};
