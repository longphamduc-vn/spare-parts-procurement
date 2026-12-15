import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, Download, FileDown, FileUp, RefreshCw, Trash2, Users } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { usePermissions } from '../../../hooks/usePermissions';
import type { PartConfig } from '../../../types/masterData';
import type { PersonnelMember } from '../../../types/personnel';
import type { Translate } from '../../../i18n/translate';
import { downloadCsv, stampedFileName } from '../../../utils/csv';
import { personnelRoleLabel } from '../../../utils/permissions';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { EmsEmployeeSearchModal } from '../../views/settings/EmsEmployeeSearchModal';
import { PEOPLE_CHIPS, partName, peopleCsvRows, sourceLabel, type PeopleCsvLabels } from './peopleModel';
import { PEOPLE_TEMPLATE, peopleTemplateFile } from './peopleImportFormat';
import { PeopleImportModal } from './PeopleImportModal';
import { PeopleTable } from './PeopleTable';
import { PersonDrawer } from './PersonDrawer';
import { usePeople } from './usePeople';
import { usePeopleEmsRefresh } from './usePeopleEmsRefresh';
import type { SectionTabs } from '../sectionTabs';

type People = ReturnType<typeof usePeople>;
const csvLabels = (t: Translate, parts: readonly PartConfig[]): PeopleCsvLabels => ({
  title: (c) => t(`setup.people.csv.${c}`),
  role: (r) => t(`setup.people.role.${r}`, personnelRoleLabel(r)),
  source: (s) => sourceLabel(s, t),
  part: (p) => partName(p, parts),
});

interface ToolbarActions {
  onEms?: () => void;
  refresh: ReturnType<typeof usePeopleEmsRefresh>;
  onImport?: () => void;
  onTemplate?: () => void;
  onExport: () => void;
}

const PeopleToolbar: React.FC<{ people: People; sections?: SectionTabs; actions: ToolbarActions }> = ({ people, sections, actions }) => {
  const { t } = useLanguage();
  const { onEms, refresh, onImport, onTemplate, onExport } = actions;
  return (
    <PageToolbar
      tabs={sections?.tabs ?? [{ id: 'people', label: t('setup.people.tab'), icon: <Users className="w-4 h-4" /> }]}
      active={sections?.active ?? 'people'}
      onChange={sections?.onChange}
      ariaLabel={sections?.ariaLabel}
      count={t('setup.people.count', { shown: people.rows.length, total: people.total })}
      onReset={people.reset}
      actions={
        <>
          <button type="button" onClick={onExport} disabled={!people.rows.length} title={people.rows.length ? undefined : t('setup.exportEmpty')} className={`${buttonClass.secondary} whitespace-nowrap`}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          {onTemplate && (
            <button type="button" onClick={onTemplate} className={`${buttonClass.secondary} whitespace-nowrap`}>
              <FileDown className="w-3.5 h-3.5" /> {t('common.template')}
            </button>
          )}
          {onImport && (
            <button type="button" onClick={onImport} className={`${buttonClass.secondary} whitespace-nowrap`}>
              <FileUp className="w-3.5 h-3.5" /> {t('common.import')}
            </button>
          )}
          {refresh.refresh && (
            <button type="button" onClick={() => void refresh.refresh?.()} disabled={refresh.busy} className={`${buttonClass.secondary} whitespace-nowrap`}>
              <RefreshCw className={`w-3.5 h-3.5 ${refresh.busy ? 'animate-spin' : ''}`} /> {t('common.refreshFromEms')}
            </button>
          )}
          {onEms && (
            <button type="button" onClick={onEms} className={`${buttonClass.primary} whitespace-nowrap`}>
              <CloudDownload className="w-3.5 h-3.5" /> {t('common.addFromEms')}
            </button>
          )}
        </>
      }
    />
  );
};

/** Chips by role, a failed load said aloud, then the people. */
const PeopleResults: React.FC<{ people: People; canEdit: boolean }> = ({ people, canEdit }) => {
  const { t } = useLanguage();
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
        <FilterChips
          chips={PEOPLE_CHIPS.map((id) => ({ id, label: t(`setup.people.chip.${id}`, id === 'all' || id === 'noProcess' ? id : personnelRoleLabel(id)), count: people.counts[id] }))}
          active={people.chip}
          onChange={people.setChip}
          ariaLabel={t('setup.filters')}
        />
      </div>
      {people.loadError && (
        <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{t('setup.loadFailed', { error: people.loadError })}</span>
          <button type="button" onClick={() => void people.reload()} className="font-semibold hover:underline">
            {t('setup.retry')}
          </button>
        </div>
      )}
      <PeopleTable rows={people.rows} onOpen={people.open} selection={canEdit ? people.selection : undefined} emptyText={people.total ? t('setup.people.noMatch') : t('setup.people.empty')} />
    </Panel>
  );
};

/** Add from EMS (the dialog of the old People screen, as it is) and the file / paste import. */
const PeopleImports: React.FC<{ people: People; open: 'ems' | 'import' | null; onClose: () => void }> = ({ people, open, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const { activeProcessCodes } = useMasterData();
  return (
    <>
      {open === 'ems' && (
        <EmsEmployeeSearchModal
          open
          teamsList={people.teams}
          allProcesses={activeProcessCodes}
          onClose={onClose}
          onImported={async (created, updated) => {
            await people.reload();
            notify(t('people.imported', { created, updated }));
          }}
        />
      )}
      {open === 'import' && <PeopleImportModal onClose={onClose} />}
    </>
  );
};

/**
 * Settings › People in the Part lookup layout: toolbar, find, chips by role and "No process", a
 * drawer per person. Data and permissions come from the contexts; `sections` puts the screen's
 * section tabs on the toolbar.
 */
export const PeoplePage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const can = usePermissions();
  const people = usePeople();
  const { parts } = useMasterData();
  const [dialog, setDialog] = useState<'ems' | 'import' | null>(null);
  const canEdit = can.editPersonnel;
  const refresh = usePeopleEmsRefresh(canEdit);
  const download = useDownloadTable();
  const { selected } = people.selection;
  const exportRows = (rows: readonly PersonnelMember[]) => downloadCsv(stampedFileName('people_export', 'csv'), peopleCsvRows(rows, csvLabels(t, parts)));

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('setup.people.readOnly')}</ReadOnlyNotice>}
      <PeopleToolbar
        people={people}
        sections={sections}
        actions={{
          onEms: canEdit && session ? () => setDialog('ems') : undefined,
          refresh,
          onImport: canEdit ? () => setDialog('import') : undefined,
          onTemplate: canEdit ? () => download(peopleTemplateFile().fileName, PEOPLE_TEMPLATE, t('setup.people.import.title')) : undefined,
          onExport: () => exportRows(people.rows),
        }}
      />
      <Panel className="p-3">
        <FindInput value={people.find} onChange={people.setFind} placeholder={t('setup.people.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <PeopleResults people={people} canEdit={canEdit} />
      {canEdit && selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={people.selection.clear}>
          <button type="button" onClick={() => exportRows(people.rows.filter((p) => selected.has(p.id)))} className={selectionButton.secondary}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          <button type="button" onClick={() => void people.removeSelected()} className={selectionButton.danger}>
            <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
          </button>
        </SelectionBar>
      )}
      {people.openPerson && (
        <PersonDrawer key={people.openPerson.id} person={people.openPerson} teams={people.teams} canEdit={canEdit} onSave={people.save} onClose={people.close} />
      )}
      <PeopleImports people={people} open={dialog} onClose={() => setDialog(null)} />
    </div>
  );
};
