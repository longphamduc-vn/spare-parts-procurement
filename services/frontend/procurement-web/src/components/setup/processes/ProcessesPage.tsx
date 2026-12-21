import React, { useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, FileUp, Plus, Save, Undo2, Workflow } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { translator } from '../../../i18n/translate';
import { useProcurement } from '../../../context/ProcurementContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { stampedFileName } from '../../../utils/csv';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { ChipStrip } from '../../common/FilterBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import { buttonClass } from '../../common/Drawer';
import { ScopeFilter, useScopeFilter } from '../ScopeFilter';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { EXPORT_COLUMNS, exportRows } from './processDraft';
import { ProcessImportModal } from './ProcessImportModal';
import { ProcessTable } from './ProcessTable';
import { useProcessEditor, type ProcessEditor } from './useProcessEditor';

/** Excel: the catalog as a file (unsaved changes as shown) and, for editors, the import. */
const ExcelMenu: React.FC<{ editor: ProcessEditor; onImport?: () => void }> = ({ editor, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const rows = exportRows(editor.lines, editor.usedBy);
  const en = translator('en');
  const save = () =>
    download(
      stampedFileName('processes', 'xlsx'),
      [EXPORT_COLUMNS.map((c) => en(`setup.processes.col.${c}`)), ...rows.map((r) => EXPORT_COLUMNS.map((c) => r[c]))],
      en('setup.processes.tab'),
      {
        columnHints: true,
        required: [1],
        lists: { 2: ['Y', 'N'] },
        textCols: [0],
        hints: {
          0: en('setup.processes.import.col.code'),
          1: en('setup.processes.import.col.name'),
          2: en('setup.processes.import.col.active'),
          3: en('setup.processes.import.col.note'),
          4: 'Read-only (usage count).',
          5: 'Read-only (last editor).',
          6: 'Read-only (last saved time).',
        },
      },
    );
  const items: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: <Download className="w-3.5 h-3.5" />, onSelect: save, disabled: !rows.length, title: rows.length ? undefined : t('setup.exportEmpty') },
    ...(onImport ? [{ id: 'import', label: t('setup.menu.import'), icon: <FileUp className="w-3.5 h-3.5" />, onSelect: onImport }] : []),
  ];
  return <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={items} />;
};

/** Add a row, take the changes back, save them: the save is the one primary action. */
const EditActions: React.FC<{ editor: ProcessEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const blocked = editor.problems.size > 0;
  const save = async () => {
    if (await editor.save()) notify(t('setup.processes.saved'));
  };
  return (
    <>
      <button type="button" onClick={editor.add} className={`${buttonClass.secondary} whitespace-nowrap`}>
        <Plus className="w-3.5 h-3.5" /> {t('setup.processes.new')}
      </button>
      <button type="button" onClick={editor.discard} disabled={!editor.changes} className={`${buttonClass.secondary} whitespace-nowrap`}>
        <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}
      </button>
      <button
        type="button"
        onClick={() => void save()}
        disabled={!editor.changes || editor.saving || blocked}
        title={blocked ? t('setup.org.fixFirst') : !editor.changes ? t('setup.org.nothingToSave') : undefined}
        className={`${buttonClass.primary} whitespace-nowrap`}
      >
        <Save className="w-3.5 h-3.5" /> {editor.saving ? t('setup.org.saving') : t('setup.org.save', { count: editor.changes })}
      </button>
    </>
  );
};

/**
 * Settings › Processes: the catalog of processes (code, name, active, note), edited in place and
 * saved in one batch. The order of the processes is a team's, set in Organisation.
 */
export const ProcessesPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const all = useProcessEditor();
  useReportUnsaved(sections?.active, all.changes);
  const filter = useScopeFilter();
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<'ALL' | 'ACTIVE' | 'INACTIVE' | 'UNUSED'>('ALL');
  const { teamsList } = useProcurement();
  // A team shows the processes it runs; rows being added stay in view.
  const teamProcesses = filter.scope.team ? teamsList.find((tm) => tm.id === filter.scope.team)?.assignedProcesses ?? [] : null;
  const query = find.trim().toLowerCase();
  const baseLines = all.lines.filter((l) => {
    if (l.isNew) return true;
    if (teamProcesses && !teamProcesses.includes(l.code)) return false;
    if (query) {
      return (
        l.code.toLowerCase().includes(query) ||
        l.values.name.toLowerCase().includes(query) ||
        l.values.note.toLowerCase().includes(query)
      );
    }
    return true;
  });
  const counts = {
    ALL: baseLines.length,
    ACTIVE: baseLines.filter((l) => l.values.active && !l.deleted).length,
    INACTIVE: baseLines.filter((l) => !l.values.active && !l.deleted).length,
    UNUSED: baseLines.filter((l) => !l.deleted && !(l.code ? all.usedBy(l.code) : '')).length,
  };
  const filteredLines = baseLines.filter((l) => {
    if (chip === 'ACTIVE') return l.values.active && !l.deleted;
    if (chip === 'INACTIVE') return !l.values.active && !l.deleted;
    if (chip === 'UNUSED') return !l.deleted && !(l.code ? all.usedBy(l.code) : '');
    return true;
  });
  const editor: ProcessEditor = teamProcesses || query || chip !== 'ALL' ? { ...all, lines: filteredLines } : all;
  const [importing, setImporting] = useState(false);
  const canEdit = can.editLines;
  const emptyText = editor.loading ? t('common.loading') : editor.loadError ?? t('setup.processes.empty');
  const hasFilter = filter.changed || Boolean(query) || chip !== 'ALL';
  const isFiltered = Boolean(teamProcesses || query || chip !== 'ALL');
  const reset = () => {
    filter.reset();
    setFind('');
    setChip('ALL');
  };

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('setup.processes.readOnly')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'processes', label: t('setup.processes.tab'), icon: <Workflow className="w-4 h-4" /> }]}
        active={sections?.active ?? 'processes'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={isFiltered ? t('setup.processes.countShown', { shown: filteredLines.length, total: editor.total }) : t('setup.processes.count', { count: editor.total })}
        loading={editor.loading}
        onReset={hasFilter ? reset : undefined}
        actions={
          <>
            <ExcelMenu editor={editor} onImport={canEdit ? () => setImporting(true) : undefined} />
            {canEdit && <EditActions editor={editor} />}
          </>
        }
      />
      <Panel className="p-3 flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput value={find} onChange={setFind} placeholder={t('setup.processes.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <ScopeFilter filter={filter} process={false} />
      </Panel>
      <Panel className="overflow-hidden">
        <ChipStrip>
          <FilterChips
            chips={[
              { id: 'ALL' as const, label: t('common.all', 'All'), count: counts.ALL },
              { id: 'ACTIVE' as const, label: t('setup.processes.chip.active', 'Active'), count: counts.ACTIVE },
              { id: 'INACTIVE' as const, label: t('setup.processes.chip.inactive', 'Inactive'), count: counts.INACTIVE },
              { id: 'UNUSED' as const, label: t('setup.processes.chip.unused', 'Unused'), count: counts.UNUSED },
            ]}
            active={chip}
            onChange={setChip}
            ariaLabel={t('setup.filters')}
          />
        </ChipStrip>
        {editor.saveError && (
          <p role="alert" className="flex items-center gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {t('setup.processes.saveFailed', { error: editor.saveError })}
          </p>
        )}
        <ProcessTable editor={editor} canEdit={canEdit} emptyText={emptyText} />
      </Panel>
      {importing && <ProcessImportModal onApply={editor.importRows} onClose={() => setImporting(false)} />}
    </div>
  );
};
