import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, FileSpreadsheet, FileUp, Trash2, Users } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { usePermissions } from '../../../hooks/usePermissions';
import type { PartConfig } from '../../../types/masterData';
import type { PersonnelMember } from '../../../types/personnel';
import type { Translate } from '../../../i18n/translate';
import { downloadCsv } from '../../../utils/csv';
import { personnelRoleLabel } from '../../../utils/permissions';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import { EmsEmployeeSearchModal } from '../../views/settings/EmsEmployeeSearchModal';
import { PersonnelExcelImportModal } from '../../views/settings/PersonnelExcelImportModal';
import { pageButton } from '../organisation/pageButtons';
import { PEOPLE_CHIPS, partName, peopleCsvRows, type PeopleCsvLabels } from './peopleModel';
import { PeopleTable } from './PeopleTable';
import { PersonDrawer } from './PersonDrawer';
import { usePeople } from './usePeople';
import type { SectionTabs } from '../sectionTabs';

type People = ReturnType<typeof usePeople>;
const csvLabels = (t: Translate, parts: readonly PartConfig[]): PeopleCsvLabels => ({
  title: (c) => t(`setup.people.csv.${c}`),
  role: (r) => t(`setup.people.role.${r}`, personnelRoleLabel(r)),
  source: (s) => t(`setup.people.source.${s}`),
  part: (p) => partName(p, parts),
});

const PeopleToolbar: React.FC<{ people: People; sections?: SectionTabs; onEms?: () => void; onExcel?: () => void; onExport: () => void }> = ({ people, sections, onEms, onExcel, onExport }) => {
  const { t } = useLanguage();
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
          {onEms && (
            <button type="button" onClick={onEms} className={pageButton.primary}>
              <CloudDownload className="w-3.5 h-3.5" /> {t('common.addFromEms')}
            </button>
          )}
          {onExcel && (
            <button type="button" onClick={onExcel} className={pageButton.secondary}>
              <FileUp className="w-3.5 h-3.5" /> {t('common.importExcel')}
            </button>
          )}
          <button type="button" onClick={onExport} disabled={!people.rows.length} title={people.rows.length ? undefined : t('setup.exportEmpty')} className={pageButton.secondary}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> {t('common.exportCsv')}
          </button>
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

/** The two imports of the old People screen, reused as they are. */
const PeopleImports: React.FC<{ people: People; emsOpen: boolean; onEmsClose: () => void }> = ({ people, emsOpen, onEmsClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const { activeProcessCodes } = useMasterData();
  const { excel } = people;
  return (
    <>
      {emsOpen && (
        <EmsEmployeeSearchModal
          open
          teamsList={people.teams}
          allProcesses={activeProcessCodes}
          onClose={onEmsClose}
          onImported={async (created, updated) => {
            await people.reload();
            notify(t('people.imported', { created, updated }));
          }}
        />
      )}
      <PersonnelExcelImportModal isOpen={excel.open} rawText={excel.rawText} setRawText={excel.setRawText} parseError={excel.parseError} onClose={excel.close} onImport={() => void excel.submit()} />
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
  const [emsOpen, setEmsOpen] = useState(false);
  const canEdit = can.editPersonnel;
  const { selected } = people.selection;
  const exportRows = (rows: readonly PersonnelMember[]) => downloadCsv(`people_${new Date().toISOString().slice(0, 10)}.csv`, peopleCsvRows(rows, csvLabels(t, parts)));

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('setup.people.readOnly')}</ReadOnlyNotice>}
      <PeopleToolbar
        people={people}
        sections={sections}
        onEms={canEdit && session ? () => setEmsOpen(true) : undefined}
        onExcel={canEdit ? people.excel.show : undefined}
        onExport={() => exportRows(people.rows)}
      />
      <Panel className="p-3">
        <FindInput value={people.find} onChange={people.setFind} placeholder={t('setup.people.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <PeopleResults people={people} canEdit={canEdit} />
      {canEdit && selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={people.selection.clear}>
          <button type="button" onClick={() => exportRows(people.rows.filter((p) => selected.has(p.id)))} className={selectionButton.primary}>
            <FileSpreadsheet className="w-3.5 h-3.5" /> {t('common.exportCsv')}
          </button>
          <button type="button" onClick={() => void people.removeSelected()} className={selectionButton.danger}>
            <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
          </button>
        </SelectionBar>
      )}
      {people.openPerson && (
        <PersonDrawer key={people.openPerson.id} person={people.openPerson} teams={people.teams} canEdit={canEdit} onSave={people.save} onClose={people.close} />
      )}
      <PeopleImports people={people} emsOpen={emsOpen} onEmsClose={() => setEmsOpen(false)} />
    </div>
  );
};
