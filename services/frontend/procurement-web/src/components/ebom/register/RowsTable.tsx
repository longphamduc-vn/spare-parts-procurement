import React from 'react';
import { ClipboardList, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomTarget } from '../../../types/ebom';
import { buttonClass, inputClass } from '../../common/Drawer';
import { EmptyState } from '../../common/EmptyState';
import { CHIP, CodeCell, MUTED, NUM, TABLE, TBODY, TD, TH, THEAD } from '../ebomUi';
import { putRow, toggleDelete, type ShownRow } from './registerDraft';
import { holders, similarOf } from './registerModel';
import type { RegisterState } from './useRegister';

const COLUMNS = [['code', 'w-72'], ['group', 'w-36'], ['models', 'w-40'], ['qty', 'w-24 text-right'], ['similar', 'w-24 text-right'], ['actions', 'w-12']] as const;

const tint = (r: ShownRow) =>
  r.state === 'deleted' ? 'opacity-50 line-through' : r.state !== 'stored' ? 'bg-blue-50/60 dark:bg-blue-950/30' : !r.effective ? 'opacity-60' : '';

interface RowProps {
  row: ShownRow;
  state: RegisterState;
  similar: readonly EbomTarget[];
  canEdit: boolean;
  groupName: (id: number | null) => string;
}

const Row: React.FC<RowProps> = ({ row: r, state, similar, canEdit, groupName }) => {
  const { t } = useLanguage();
  const info = state.infos.get(r.item);
  const subs = state.data?.substitute_groups.find((g) => g.codes.includes(r.item));
  const others = subs ? subs.codes.filter((c) => c !== r.item) : [];
  const data = state.data;
  const setQty = (qty: number) => data && state.setDraft(putRow(state.draft, data, { ...r, qty: Math.max(1, Math.floor(qty) || 1) }));
  return (
    <tr className={tint(r)} title={r.effective ? undefined : t('ebom.rows.notEffective')}>
      <td className={TD}>
        <CodeCell code={r.item} info={info} extra={others.length ? <span className={CHIP} title={others.join(', ')}>{t('ebom.rows.substitutes', { list: others.join(', ') })}</span> : undefined} />
      </td>
      <td className={`${TD} truncate ${MUTED}`}>{groupName(info?.part_group_id ?? null) || '—'}</td>
      <td className={`${TD} truncate ${MUTED}`} title={info?.models.join(', ')}>{info?.models.join(', ') || t('ebomParts.codes.allModels')}</td>
      <td className={`${TD} text-right`}>
        <input type="number" min={1} value={r.qty} disabled={!canEdit || r.state === 'deleted'} onChange={(e) => setQty(Number(e.target.value))}
          aria-label={t('ebom.rows.qtyOf', { code: r.item })} className={`${inputClass} !w-20 !py-1 text-right font-mono`} />
      </td>
      <td className={`${TD} ${NUM}`} title={t('ebom.rows.similarTip')}>{similar.length ? `${holders(state.rows, state.infos, r.item, similar)}/${similar.length}` : '—'}</td>
      <td className={TD}>
        {canEdit && data && (
          <button type="button" onClick={() => state.setDraft(toggleDelete(state.draft, data, r.target_code, r.item))} className={buttonClass.ghost}
            aria-label={t(r.state === 'deleted' ? 'ebom.rows.restore' : 'ebom.rows.delete', { code: r.item })} title={t(r.state === 'deleted' ? 'ebom.rows.restore' : 'ebom.rows.delete', { code: r.item })}>
            {r.state === 'deleted' ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
          </button>
        )}
      </td>
    </tr>
  );
};

/** The codes registered on one target, quantity edited in place; rows that do not count are dimmed. */
export const RowsTable: React.FC<{ target: EbomTarget; state: RegisterState; canEdit: boolean; groupName: (id: number | null) => string }> = ({ target, state, canEdit, groupName }) => {
  const { t } = useLanguage();
  const rows = state.rows.filter((r) => r.target_code === target.code).sort((a, b) => a.item.localeCompare(b.item));
  const similar = similarOf(state.data?.targets ?? [], target);
  return (
    <table className={TABLE} aria-label={t('ebom.rows.title')}>
      <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebom.rows.col.${key}`)}</th>)}</tr></thead>
      <tbody className={TBODY}>
        {rows.length === 0 && <EmptyState icon={ClipboardList} colSpan={COLUMNS.length}>{t('ebom.rows.empty')}</EmptyState>}
        {rows.map((r) => <Row key={r.item} row={r} state={state} similar={similar} canEdit={canEdit} groupName={groupName} />)}
      </tbody>
    </table>
  );
};
