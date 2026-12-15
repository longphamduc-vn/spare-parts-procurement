import React, { useMemo, useState } from 'react';
import { Plus, Workflow } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { processToApi } from '../../../services/masterApi';
import type { ProcessConfig } from '../../../types/masterData';
import { processCodeFor } from '../../../utils/processCode';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import type { SectionTabs } from '../sectionTabs';
import { ProcessDrawer, type ProcessDraft } from './ProcessDrawer';

const CELL = 'px-3 py-2 truncate';
const MUTED = `${CELL} text-slate-500 dark:text-slate-400`;
const errorText = (errors: { message: string }[]) => (errors.length ? errors.map((e) => e.message).join(' · ') : null);

const ProcessTable: React.FC<{ rows: ProcessConfig[]; usedBy: (code: string) => string; onOpen: (code: string) => void; emptyText: string }> = ({
  rows, usedBy, onOpen, emptyText,
}) => {
  const { t } = useLanguage();
  return (
    <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.processes.tab')}>
      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="px-3 py-2 w-16 text-right">{t('setup.processes.col.order')}</th>
          <th className="px-3 py-2">{t('setup.processes.col.name')}</th>
          <th className="px-3 py-2 w-64">{t('setup.processes.col.usedBy')}</th>
          <th className="px-3 py-2 w-24">{t('setup.processes.col.active')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
        {rows.map((p) => (
          <tr key={p.code} onClick={() => onOpen(p.code)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td className={`${MUTED} text-right tabular-nums`}>{p.sortOrder}</td>
            <td className={`${CELL} font-bold text-slate-800 dark:text-slate-100`} title={p.note || undefined}>{p.name}</td>
            <td className={MUTED}>{usedBy(p.code) || '—'}</td>
            <td className={MUTED}>{p.active ? t('setup.processes.active') : t('setup.processes.inactive')}</td>
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colSpan={4} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">{emptyText}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
};

/** The processes in order, the one open in the drawer, and saving (a new one gets a code made from its name). */
function useProcessList() {
  const { t } = useLanguage();
  const { processes, usage, saveBatch, sync } = useMasterData();
  // undefined: closed; null: a new process; else the code of the one open.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const sorted = useMemo(() => [...processes].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)), [processes]);
  const usedBy = (code: string) => {
    const u = usage.process.get(code);
    return u && u.lines + u.teams + u.emNos > 0 ? t('setup.processes.usedBy', { lines: u.lines, teams: u.teams, emNos: u.emNos }) : '';
  };
  const current = open ? processes.find((p) => p.code === open) : undefined;

  const save = async (draft: ProcessDraft) => {
    const code = current?.code ?? processCodeFor(draft.name, new Set(processes.map((p) => p.code)));
    const row: ProcessConfig = { code, name: draft.name.trim(), sortOrder: draft.sortOrder, active: draft.active, note: draft.note.trim() || undefined };
    return errorText(await saveBatch('processes', [processToApi(row)], []));
  };
  const remove = async () => (current ? errorText(await saveBatch('processes', [], [current.code])) : null);
  return { processes, sorted, open, setOpen, current, usedBy, save, remove, sync };
}

/** Settings › Processes: the process names in order; a drawer adds or edits one. Codes stay hidden. */
export const ProcessesPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { processes, sorted, open, setOpen, current, usedBy, save, remove, sync } = useProcessList();
  const emptyText = sync.mode === 'loading' ? t('common.loading') : sync.mode === 'error' ? sync.error ?? '' : t('setup.processes.empty');

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!can.editLines && <ReadOnlyNotice>{t('setup.processes.readOnly')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'processes', label: t('setup.processes.tab'), icon: <Workflow className="w-4 h-4" /> }]}
        active={sections?.active ?? 'processes'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('setup.processes.count', { count: processes.length })}
        loading={sync.mode === 'loading'}
        actions={
          can.editLines && (
            <button type="button" onClick={() => setOpen(null)} className={`${buttonClass.primary} whitespace-nowrap`}>
              <Plus className="w-3.5 h-3.5" /> {t('setup.processes.new')}
            </button>
          )
        }
      />
      <Panel className="overflow-hidden">
        <ProcessTable rows={sorted} usedBy={usedBy} onOpen={setOpen} emptyText={emptyText} />
      </Panel>
      {open !== undefined && (
        <ProcessDrawer
          key={open ?? 'new'}
          process={current}
          usedBy={current ? usedBy(current.code) : ''}
          nextOrder={Math.max(0, ...processes.map((p) => p.sortOrder)) + 1}
          canEdit={can.editLines}
          onSave={save}
          onDelete={remove}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
};
