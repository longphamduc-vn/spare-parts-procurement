import React, { useState } from 'react';
import { ChevronDown, ChevronRight, History, Undo2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { ebomApi } from '../../services/ebomApi';
import type { EbomChange, EbomSave, HistoryFilter } from '../../types/ebom';
import { Drawer, buttonClass } from '../common/Drawer';
import { EmptyState } from '../common/EmptyState';
import { useToast } from '../common/Toast';
import { CHIP, MUTED, shortTime } from './ebomUi';
import { SaveDialog } from './SaveDialog';
import { useEbomQuery, useEbomToken } from './useEbom';

const PAGE = 20;
/** The most saves the API answers at once. */
const MAX = 200;
/** Keys of a stored value that only identify it (shown in the change's own columns). */
const HIDDEN = new Set(['id', 'req_type_id', 'process_code', 'target_code', 'item']);

function valueText(value: Record<string, unknown> | null): string {
  if (!value) return '—';
  const shown = Object.entries(value).filter(([k, v]) => !HIDDEN.has(k) && v !== '' && v !== null);
  return shown.map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ') || '✓';
}

const ChangeLine: React.FC<{ change: EbomChange }> = ({ change: c }) => {
  const { t } = useLanguage();
  const where = [c.process_code, c.target_code, c.item].filter(Boolean).join(' · ');
  return (
    <li className="grid grid-cols-[9rem_1fr] gap-2 py-1">
      <span className={MUTED}>{t(`ebom.history.entity.${c.entity}`, c.entity)}</span>
      <span className="min-w-0">
        <span className="font-mono">{where || c.entity_key}</span>
        <span className={`block truncate ${MUTED}`} title={`${valueText(c.old_value)} → ${valueText(c.new_value)}`}>
          {valueText(c.old_value)} → {valueText(c.new_value)}
        </span>
      </span>
    </li>
  );
};

/** One save: who, when, why; its changes on demand; Undo while it was not undone. */
const SaveCard: React.FC<{ save: EbomSave; canUndo: boolean; onUndo: (s: EbomSave) => void }> = ({ save: s, canUndo, onUndo }) => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <li className="py-2.5 space-y-1">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5 flex-1 min-w-0 text-left">
          {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
          <span className="font-mono tabular-nums">{shortTime(s.changed_at)}</span>
          <span className="truncate font-semibold">{s.changed_by_name || s.changed_by}</span>
          <span className={CHIP}>{t(`ebom.reason.${s.reason}`)}</span>
        </button>
        {s.undone_by ? <span className={CHIP}>{t('ebom.history.undone')}</span> : canUndo && (
          <button type="button" onClick={() => onUndo(s)} className={buttonClass.secondary}>
            <Undo2 className="w-3.5 h-3.5" /> {t('ebom.history.undo')}
          </button>
        )}
      </div>
      <div className={`pl-5 ${MUTED}`}>
        {t('ebom.history.changeCount', { n: s.change_count })}
        {s.undo_of && ` · ${t('ebom.history.undoOf')}`}
        {s.note && ` · ${s.note}`}
      </div>
      {open && <ul className="pl-5 divide-y divide-slate-100 dark:divide-slate-800">{s.changes.map((c) => <ChangeLine key={`${c.entity}|${c.entity_key}`} change={c} />)}</ul>}
    </li>
  );
};

/** Undo a save as a whole: a new CORRECTION save, after its dry run. */
const UndoDialog: React.FC<{ save: EbomSave; onDone: () => void; onClose: () => void }> = ({ save, onDone, onClose }) => {
  const { t } = useLanguage();
  const token = useEbomToken();
  const notify = useToast();
  return (
    <SaveDialog
      title={t('ebom.history.undoTitle', { when: shortTime(save.changed_at) })}
      fixedReason="CORRECTION"
      run={(meta) => ebomApi.undo(token() ?? '', save.id, meta.note, meta.dry_run)}
      onDone={() => {
        notify(t('ebom.history.undoneToast'));
        onDone();
      }}
      onClose={onClose}
    />
  );
};

/** The saves of a process, a target, a code or one save, newest first. */
export const HistoryDrawer: React.FC<{ filter: HistoryFilter; title: string; canUndo: boolean; onClose: () => void; onUndone: () => void }> = ({ filter, title, canUndo, onClose, onUndone }) => {
  const { t } = useLanguage();
  const [limit, setLimit] = useState(PAGE);
  const [undoing, setUndoing] = useState<EbomSave | null>(null);
  const { data, loading, error, reload } = useEbomQuery((token) => ebomApi.history(token, { ...filter, limit }), JSON.stringify({ ...filter, limit }));
  const items = data?.items ?? [];
  return (
    <Drawer open onClose={onClose} title={title} subtitle={data ? t('ebom.history.count', { n: data.total }) : undefined} width="max-w-2xl">
      {error && <p role="alert" className="text-rose-600 dark:text-rose-400 text-xs">{t('ebom.loadFailed', { error })}</p>}
      {!error && !loading && items.length === 0 && <EmptyState icon={History}>{t('ebom.history.empty')}</EmptyState>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
        {items.map((s) => <SaveCard key={s.id} save={s} canUndo={canUndo} onUndo={setUndoing} />)}
      </ul>
      {loading && <p className={`text-xs ${MUTED}`}>{t('common.loading')}</p>}
      {data && items.length < data.total && limit < MAX && (
        <button type="button" onClick={() => setLimit(Math.min(limit + PAGE, MAX))} className={`${buttonClass.secondary} mt-2`}>{t('ebom.history.more')}</button>
      )}
      {undoing && (
        <UndoDialog save={undoing} onClose={() => setUndoing(null)} onDone={() => { setUndoing(null); reload(); onUndone(); }} />
      )}
    </Drawer>
  );
};
