import React, { useState } from 'react';
import { AlertTriangle, Cpu, Download, FileDown, FileSpreadsheet, FileUp, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { stampedFileName } from '../../../utils/csv';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { EmNoDrawer } from './EmNoDrawer';
import { OrgViewSwitch } from '../organisation/orgUi';
import type { SectionTabs } from '../sectionTabs';
import { EQUIPMENT_CHIPS, equipmentCsvRows, type EquipmentRow } from './equipmentModel';
import { EquipmentTable } from './EquipmentTable';
import { EquipmentTree } from './EquipmentTree';
import { LineDrawer } from './LineDrawer';
import { EmNoImportModal } from './EmNoImportModal';
import { emNoColumnHelp, emNoTemplate, emNoTemplateFile } from './emNoImportFormat';
import { mergeSheetOptionsFromColumns } from '../../common/ImportDialog';
import { ScopeFilter } from '../ScopeFilter';
import { useEquipment } from './useEquipment';

type Equipment = ReturnType<typeof useEquipment>;

const EquipmentToolbar: React.FC<{ eq: Equipment; sections?: SectionTabs; onImport?: () => void; onExport: () => void }> = ({ eq, sections, onImport, onExport }) => {
  const { t } = useLanguage();
  const { master } = useMasterData();
  const download = useDownloadTable();
  const excelItems: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: <Download className="w-3.5 h-3.5" />, onSelect: onExport, disabled: !eq.rows.length, title: eq.rows.length ? undefined : t('setup.exportEmpty') },
    ...(onImport
      ? [
          {
            id: 'template',
            label: t('setup.menu.template'),
            icon: <FileDown className="w-3.5 h-3.5" />,
            onSelect: () =>
              download(
                emNoTemplateFile(),
                emNoTemplate(master),
                t('emNo.importTitle'),
                mergeSheetOptionsFromColumns(emNoColumnHelp(t), { textCols: [0] }),
              ),
          },
          { id: 'import', label: t('setup.menu.import'), icon: <FileUp className="w-3.5 h-3.5" />, onSelect: onImport },
        ]
      : []),
  ];
  return (
    <PageToolbar
      tabs={sections?.tabs ?? [{ id: 'equipment', label: t('setup.equipment.tab'), icon: <Cpu className="w-4 h-4" /> }]}
      active={sections?.active ?? 'equipment'}
      onChange={sections?.onChange}
      ariaLabel={sections?.ariaLabel}
      count={t('setup.equipment.count', { shown: eq.rows.length, total: eq.total })}
      loading={eq.loading}
      onReset={eq.reset}
      actions={
        <>
          <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={excelItems} />
          {onImport && (
            <button type="button" onClick={eq.newEmNo} className={`${buttonClass.primary} whitespace-nowrap`}>
              <Plus className="w-3.5 h-3.5" /> {t('emNo.new')}
            </button>
          )}
        </>
      }
    />
  );
};

/** Chips and view switch, then the table or the tree; a failed load is said, never an empty list. */
const EquipmentResults: React.FC<{ eq: Equipment; canEditEmNo: boolean }> = ({ eq, canEditEmNo }) => {
  const { t } = useLanguage();
  const emptyText = eq.loading ? t('common.loading') : eq.total === 0 ? t('setup.equipment.empty') : t('setup.equipment.noMatch');
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
        <FilterChips
          chips={EQUIPMENT_CHIPS.map((id) => ({ id, label: t(`setup.equipment.chip.${id}`), count: eq.counts[id] }))}
          active={eq.chip}
          onChange={eq.setChip}
          ariaLabel={t('setup.filters')}
        />
        <OrgViewSwitch value={eq.view} onChange={eq.setView} />
      </div>
      {eq.loadError && (
        <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{t('setup.loadFailed', { error: eq.loadError })}</span>
          <button type="button" onClick={() => void eq.reload()} className="font-semibold hover:underline">
            {t('setup.retry')}
          </button>
        </div>
      )}
      {eq.view === 'tree' ? (
        <EquipmentTree nodes={eq.tree} onOpenLine={eq.openLine} onOpenEmNo={eq.openEmNo} emptyText={emptyText} />
      ) : (
        <EquipmentTable rows={eq.rows} onOpen={eq.openEmNo} selection={canEditEmNo ? eq.selection : undefined} emptyText={emptyText} />
      )}
    </Panel>
  );
};

/** The line drawer, with the line's EM Nos and teams. */
const OpenLine: React.FC<{ eq: Equipment }> = ({ eq }) => {
  const { master, processes } = useMasterData();
  const line = eq.openLineConfig;
  if (!line) return null;
  return (
    <LineDrawer
      key={line.id}
      line={line}
      emNos={master.emNos.filter((r) => r.line === line.id).length}
      teams={master.teams.filter((x) => x.assignedLines.includes(line.id)).map((x) => x.code || x.id)}
      processNames={new Map(processes.map((p) => [p.code, p.name]))}
      onClose={eq.close}
    />
  );
};

/**
 * Settings › Lines & EM No in the Part lookup layout: toolbar, find, chips with a Table / Tree
 * switch, a drawer per EM No or line, and the EM No import. Data and permissions come from the
 * contexts; `sections` puts the screen's section tabs on the toolbar.
 */
export const EquipmentPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const eq = useEquipment();
  const download = useDownloadTable();
  const [importOpen, setImportOpen] = useState(false);
  const canEditEmNo = can.editEmNo;
  const { selected } = eq.selection;
  const exportRows = (rows: readonly EquipmentRow[]) => {
    const table = equipmentCsvRows(rows);
    const derived = new Set(['Factory', 'Shop', 'Group Line', 'Floor', 'Line']);
    const hints = Object.fromEntries(
      (table[0] ?? []).map((h, i) => [i, derived.has(h) ? 'Derived from EM No (read-only).' : h === 'EM No' ? 'Required. 14-char equipment code.' : `EM No field: ${h}.`]),
    );
    download(stampedFileName('em_no_export', 'xlsx'), table, t('setup.equipment.tab'), { columnHints: true, hints, required: [0], textCols: [0] });
  };

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEditEmNo && !can.editLines && <ReadOnlyNotice>{t('settings.readOnlyEquipment')}</ReadOnlyNotice>}
      <EquipmentToolbar eq={eq} sections={sections} onImport={canEditEmNo ? () => setImportOpen(true) : undefined} onExport={() => exportRows(eq.rows)} />
      <Panel className="p-3 flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput value={eq.find} onChange={eq.setFind} placeholder={t('setup.equipment.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <ScopeFilter filter={eq.filter} />
      </Panel>
      <EquipmentResults eq={eq} canEditEmNo={canEditEmNo} />

      {canEditEmNo && selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={eq.selection.clear}>
          <button type="button" onClick={() => exportRows(eq.rows.filter((r) => selected.has(r.id)))} className={selectionButton.secondary}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          <button type="button" onClick={() => void eq.removeSelected()} className={selectionButton.danger}>
            <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
          </button>
        </SelectionBar>
      )}
      {eq.emNoDraft && <EmNoDrawer key={eq.emNoDraft.id ?? 'new'} initial={eq.emNoDraft} canEdit={canEditEmNo} onClose={eq.close} />}
      <OpenLine eq={eq} />
      {importOpen && <EmNoImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
};
