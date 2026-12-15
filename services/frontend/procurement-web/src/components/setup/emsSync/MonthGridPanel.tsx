import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { Tabs } from '../../common/Tabs';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { formatSyncTime } from '../../../utils/itemSync';
import { EMS_SOURCES, type EmsSource } from '../../../services/emsPoApi';
import { CARD, Message, TH } from '../../views/settings/items/ui';
import { buildYears, countStates, monthKey, type CellState, type MonthCell, type YearRow } from './monthGrid';
import { syncErrorText } from './syncText';
import type { EmsSync } from './useEmsSync';

const SOURCE_LABEL: Record<EmsSource, string> = { po: 'Normal PO', emergency: 'Emergency PO', issue: 'Issue history' };
const STATE_LABEL: Record<CellState, string> = { missing: 'Not loaded', open: 'Open lines', done: 'All closed', failed: 'Failed' };
const STATE_CLASS: Record<CellState, string> = {
  missing: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
  open: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  done: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  failed: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
};
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const STATES: CellState[] = ['done', 'open', 'failed', 'missing'];

/** One grid per source: a row per year, a cell per month; picked cells are loaded again. */
export const MonthGridPanel: React.FC<{ sync: EmsSync; today?: Date }> = ({ sync, today = new Date() }) => {
  const { t } = useLanguage();
  const [source, setSource] = useState<EmsSource>('po');
  const pick = usePickedMonths(sync);
  const overview = sync.overview;
  const firstMonth = overview?.config.settings.first_month ?? '';
  const current = monthKey(today);
  const rows = useMemo(
    () => (overview ? buildYears(overview.blocks, source, firstMonth, current) : []),
    [overview, source, firstMonth, current],
  );
  if (!overview) return null;
  const running = overview.status.running;

  return (
    <section className={`${CARD} space-y-3 p-5`}>
      <Tabs<EmsSource>
        variant="segmented"
        ariaLabel={t('emsSync.grid.sources', 'Sources')}
        active={source}
        onChange={setSource}
        tabs={EMS_SOURCES.map((id) => ({ id, label: t(`emsSync.source.${id}`, SOURCE_LABEL[id]) }))}
      />
      <Legend counts={countStates(rows)} />
      {pick.error && <Message tone="error" onClose={pick.clearError} closeLabel={t('common.close', 'Close')}>{pick.error}</Message>}
      <YearTable rows={rows} isPicked={(month) => pick.has(source, month)} disabled={running} onToggle={(month) => pick.toggle(source, month)} />
      {pick.count > 0 && (
        <SelectionBar count={pick.count} onClear={pick.clear}>
          <button type="button" disabled={running} onClick={() => void pick.reload()} className={selectionButton.primary}
            title={running ? t('emsSync.grid.waitRun', 'Wait for the running sync to end.') : undefined}>
            <RefreshCw className="h-3.5 w-3.5" /> {t('emsSync.grid.reload', 'Load again')}
          </button>
        </SelectionBar>
      )}
    </section>
  );
};

/** Month blocks picked across the sources ("source|YYYY-MM"), and loading them again. */
function usePickedMonths(sync: EmsSync) {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const key = (source: EmsSource, month: string) => `${source}|${month}`;
  const toggle = (source: EmsSource, month: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(key(source, month))) next.add(key(source, month));
      return next;
    });
  const reload = async () => {
    setError(null);
    const blocks = [...picked].map((k) => {
      const [source, month] = k.split('|');
      return { source: source as EmsSource, month };
    });
    try {
      await sync.start('months', blocks);
      setPicked(new Set());
    } catch (err) {
      setError(syncErrorText(t, err));
    }
  };
  return {
    count: picked.size,
    has: (source: EmsSource, month: string) => picked.has(key(source, month)),
    toggle,
    clear: () => setPicked(new Set()),
    reload,
    error,
    clearError: () => setError(null),
  };
}

const Legend: React.FC<{ counts: Record<CellState, number> }> = ({ counts }) => {
  const { t } = useLanguage();
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
      {STATES.map((state) => (
        <span key={state} className="inline-flex items-center gap-1.5">
          <span className={`inline-block h-3 w-3 rounded-full ${STATE_CLASS[state]}`} />
          {t(`emsSync.state.${state}`, STATE_LABEL[state])}: <span className="font-mono tabular-nums">{counts[state]}</span>
        </span>
      ))}
      <span className="text-slate-500 dark:text-slate-400">{t('emsSync.grid.pickHint', 'Pick months to load them again.')}</span>
    </p>
  );
};

const YearTable: React.FC<{ rows: YearRow[]; isPicked: (month: string) => boolean; disabled: boolean; onToggle: (month: string) => void }> = ({
  rows, isPicked, disabled, onToggle,
}) => {
  const { t } = useLanguage();
  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
        {t('emsSync.grid.noMonths', 'The first month of the settings is after the current month.')}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-separate border-spacing-1">
        <thead>
          <tr>
            <th className={`${TH} w-16 rounded-lg`}>{t('emsSync.grid.year', 'Year')}</th>
            {MONTHS.map((m) => <th key={m} className={`${TH} rounded-lg text-center`}>{m}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <td className="px-2 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">{row.year}</td>
              {row.cells.map((cell, i) => (
                <td key={MONTHS[i]}>
                  {cell && <GridCell cell={cell} picked={isPicked(cell.month)} disabled={disabled} onToggle={onToggle} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const GridCell: React.FC<{ cell: MonthCell; picked: boolean; disabled: boolean; onToggle: (month: string) => void }> = ({
  cell, picked, disabled, onToggle,
}) => {
  const { t } = useLanguage();
  const b = cell.block;
  const title = b
    ? t('emsSync.grid.cellTitle', '{{month}}: {{rows}} row(s), {{open}} open, loaded {{at}} in {{s}} s{{error}}', {
        month: cell.month,
        rows: b.rows,
        open: b.open_lines,
        at: formatSyncTime(b.loaded_at),
        s: Math.round(b.seconds),
        error: b.error ? ` · ${b.error}` : '',
      })
    : t('emsSync.grid.cellMissing', '{{month}}: not loaded yet', { month: cell.month });
  return (
    <button
      type="button"
      title={title}
      aria-pressed={picked}
      disabled={disabled}
      onClick={() => onToggle(cell.month)}
      className={`h-8 w-full rounded-lg font-mono text-[11px] tabular-nums disabled:cursor-not-allowed ${STATE_CLASS[cell.state]} ${
        picked ? 'ring-2 ring-blue-600' : 'hover:ring-1 hover:ring-slate-300 dark:hover:ring-slate-600'
      }`}
    >
      {cell.state === 'open' ? b?.open_lines : cell.state === 'missing' ? '·' : b?.rows}
    </button>
  );
};
