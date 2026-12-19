import React, { useState } from 'react';
import { Boxes, Download, FileSpreadsheet, FileUp, Plus, Save, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { translator } from '../../../i18n/translate';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { usePermissions } from '../../../hooks/usePermissions';
import { stampedFileName } from '../../../utils/csv';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { ChipStrip } from '../../common/FilterBar';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { ScopeFilter } from '../ScopeFilter';
import { ProblemBanner } from '../ProblemBanner';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { MODEL_CHIPS } from './modelsDraft';
import { EXPORT_COLUMNS, exportRows } from './modelsFile';
import { ModelsGrid } from './ModelsGrid';
import { ModelsImportModal } from './ModelsImportModal';
import { useModelsEditor, type ModelsEditor } from './useModelsEditor';

const SECONDARY = `${buttonClass.secondary} whitespace-nowrap`;

/** Excel: the rows shown as a file and, for editors, the import. */
const ExcelMenu: React.FC<{ editor: ModelsEditor; onImport?: () => void }> = ({ editor, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const rows = exportRows(editor.rows);
  const en = translator('en');
  const save = () =>
    download(
      stampedFileName('models', 'xlsx'),
      [EXPORT_COLUMNS.map((c) => en(`models.col.${c}`)), ...rows.map((r) => EXPORT_COLUMNS.map((c) => r[c]))],
      en('models.tab'),
      {
        columnHints: true,
        required: [0, 1, 2],
        lists: { 3: ['Y', 'N'] },
        hints: {
          0: en('models.import.col.line'),
          1: en('models.import.col.process'),
          2: en('models.import.col.model'),
          3: en('models.import.col.planned'),
          4: 'Read-only (last editor).',
          5: 'Read-only (last saved time).',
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
const EditActions: React.FC<{ editor: ModelsEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const blocked = editor.problems.size > 0;
  const save = async () => {
    if (await editor.save()) notify(t('models.saved'));
  };
  // A new row starts on the line and process picked in the filters, when they fit.
  const seed = () => {
    const process = editor.filter.scope.process;
    const line = process ? editor.lineList.find((l) => l.processes.includes(process))?.id ?? '' : '';
    editor.add(line ? { line, process } : {});
  };
  return (
    <>
      <button type="button" onClick={seed} className={SECONDARY}>
        <Plus className="w-3.5 h-3.5" /> {t('models.new')}
      </button>
      <button type="button" onClick={editor.discard} disabled={!editor.changes} className={SECONDARY}>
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

/** The ticked rows: mark them for deletion (until Save). */
const Selected: React.FC<{ editor: ModelsEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const { selected, clear } = editor.selection;
  const remove = () => {
    editor.remove([...selected]);
    clear();
  };
  return (
    <SelectionBar count={selected.size} onClear={clear}>
      <button type="button" onClick={remove} className={selectionButton.danger}>
        <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
      </button>
    </SelectionBar>
  );
};

/**
 * Settings › Models: the models each line makes, per process, and whether they have a production
 * plan. Edited in place like People; Save sends the changes in one batch.
 */
export const ModelsPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const canEdit = usePermissions().editLines;
  const editor = useModelsEditor();
  useReportUnsaved(sections?.active, editor.changes);
  const [importing, setImporting] = useState(false);
  const { selected } = editor.selection;
  const emptyText = editor.loading ? t('common.loading') : editor.total ? t('models.noMatch') : t('models.empty');

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('models.readOnly')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'models', label: t('models.tab'), icon: <Boxes className="w-4 h-4" /> }]}
        active={sections?.active ?? 'models'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('models.count', { shown: editor.rows.length, total: editor.total })}
        loading={editor.loading}
        onReset={editor.reset}
        actions={
          <>
            <ExcelMenu editor={editor} onImport={canEdit ? () => setImporting(true) : undefined} />
            {canEdit && <EditActions editor={editor} />}
          </>
        }
      />
      <Panel className="p-3 flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('models.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <ScopeFilter filter={editor.filter} />
      </Panel>
      <Panel className="overflow-hidden">
        <ChipStrip>
          <FilterChips chips={MODEL_CHIPS.map((id) => ({ id, label: t(`models.chip.${id}`), count: editor.counts[id] }))} active={editor.chip} onChange={editor.setChip} ariaLabel={t('setup.filters')} />
        </ChipStrip>
        {editor.loadError && <ProblemBanner text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.saveError && <ProblemBanner text={t('models.saveFailed', { error: editor.saveError })} />}
        <ModelsGrid editor={editor} canEdit={canEdit} emptyText={emptyText} />
      </Panel>
      {canEdit && selected.size > 0 && <Selected editor={editor} />}
      {importing && <ModelsImportModal onApply={editor.importRows} onClose={() => setImporting(false)} />}
    </div>
  );
};
