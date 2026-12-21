import React, { useState } from 'react';
import { Download, History, Save, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { ebomApi } from '../../../services/ebomApi';
import { stampedFileName } from '../../../utils/csv';
import { ebomSheets } from '../../../utils/ebomExport';
import { downloadWorkbook } from '../../../utils/xlsx';
import { buttonClass, inputClass } from '../../common/Drawer';
import { FilterBar } from '../../common/FilterBar';
import { FindInput } from '../../common/FindInput';
import { PageToolbar } from '../../common/PageToolbar';
import { ReadOnlyNotice, Tabs } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import type { SectionTabs } from '../../setup/sectionTabs';
import { useReportUnsaved } from '../../setup/unsavedChanges';
import { HistoryDrawer } from '../HistoryDrawer';
import { errorText } from '../ProblemList';
import { SaveDialog } from '../SaveDialog';
import { ProcessSelect } from '../ebomUi';
import { useEbomQuery, useEbomRights, useEbomToken } from '../useEbom';
import { ByCodePanel } from './ByCodePanel';
import { ProcessCodesPanel } from './ProcessCodesPanel';
import type { ProcessSaveRequest, ReqLists } from './ReqTypes';
import { EMPTY_DRAFT, draftChanges, draftCount } from './registerDraft';
import { matchesSearch, shownMachines } from './registerModel';
import { TargetPanel } from './TargetPanel';
import { TargetTree } from './TargetTree';
import { useRegister, type RegisterState } from './useRegister';

type Mode = 'target' | 'code';

/** Categories and part groups, for the required types and the export. */
function useReqLists(): ReqLists {
  const categories = useEbomQuery((token) => ebomApi.categories(token), 'categories');
  const groups = useEbomQuery((token) => ebomApi.partGroups(token), 'part-groups');
  return { categories: categories.data?.items ?? [], partGroups: groups.data?.items ?? [] };
}

interface Filters {
  line: string;
  mode: Mode;
  search: string;
}

const RegisterFilters: React.FC<{ state: RegisterState; process: string; onProcess: (code: string) => void; filters: Filters; onFilters: (f: Filters) => void }> = ({ state, process, onProcess, filters, onFilters }) => {
  const { t } = useLanguage();
  const lines = [...new Set((state.data?.targets ?? []).map((x) => x.line_id).filter(Boolean))].sort();
  return (
    <FilterBar>
      <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
        <FindInput value={filters.search} onChange={(search) => onFilters({ ...filters, search })} placeholder={t('ebom.filter.search')} aria-label={t('ebom.filter.search')} clearLabel={t('setup.clearFind')} className="w-full" />
      </div>
      <ProcessSelect value={process} onChange={onProcess} />
      <select value={filters.line} onChange={(e) => onFilters({ ...filters, line: e.target.value })} aria-label={t('ebom.filter.line')} className={`${inputClass} !w-40`}>
        <option value="">{t('ebom.filter.allLines')}</option>
        {lines.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
    </FilterBar>
  );
};

interface ActionsProps {
  state: RegisterState;
  filters: Filters;
  lists: ReqLists;
  canEdit: boolean;
  onSave: (r: ProcessSaveRequest) => void;
  onHistory: () => void;
}

/** History, Excel, Discard and Save (n) of the draft. */
const Actions: React.FC<ActionsProps> = ({ state, filters, lists, canEdit, onSave, onHistory }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const n = draftCount(state.draft);
  const data = state.data;
  const exportXlsx = () => {
    if (!data) return;
    const targets = data.targets.filter((x) => (!filters.line || x.line_id === filters.line) && matchesSearch(x, filters.search, state.rows));
    const sheets = ebomSheets(data, targets, {
      categoryName: (id) => lists.categories.find((c) => c.catalog_group_id === id)?.name ?? id,
      partGroupName: (id) => lists.partGroups.find((g) => g.id === id)?.name ?? '',
    }, t);
    downloadWorkbook(stampedFileName(`equipment_parts_${data.process}`, 'xlsx'), sheets).catch((e: unknown) => notify(errorText(t, e), { tone: 'warning' }));
  };
  const save = () => data && onSave({ title: t('ebom.save.title', { n }), changes: draftChanges(state.draft, data), fromDraft: true });
  return (
    <>
      <button type="button" onClick={onHistory} className={buttonClass.secondary}><History className="w-3.5 h-3.5" /> {t('ebom.history.open')}</button>
      <button type="button" onClick={exportXlsx} disabled={!data} title={t('ebom.export.tip')} className={buttonClass.secondary}><Download className="w-3.5 h-3.5" /> {t('common.export')}</button>
      {canEdit && <button type="button" onClick={() => state.setDraft(EMPTY_DRAFT)} disabled={!n} className={buttonClass.secondary}><Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}</button>}
      {canEdit && <button type="button" onClick={save} disabled={!n} title={n ? undefined : t('setup.org.nothingToSave')} className={buttonClass.primary}><Save className="w-3.5 h-3.5" /> {t('setup.org.save', { count: n })}</button>}
    </>
  );
};

/** The save dialog of the draft or of a required type; after it the process is read again. */
const RegisterSave: React.FC<{ process: string; pending: ProcessSaveRequest; state: RegisterState; onClose: () => void }> = ({ process, pending, state, onClose }) => {
  const { t } = useLanguage();
  const token = useEbomToken();
  const notify = useToast();
  return (
    <SaveDialog
      title={pending.title}
      summary={pending.summary}
      run={(meta) => ebomApi.saveProcess(token() ?? '', process, pending.changes, meta)}
      onDone={(r) => {
        if (pending.fromDraft) state.setDraft(EMPTY_DRAFT);
        onClose();
        notify(t('ebom.saved', { n: r.changes }));
        state.reload();
      }}
      onClose={onClose}
    />
  );
};

interface BodyProps {
  state: RegisterState;
  filters: Filters;
  canEdit: boolean;
  lists: ReqLists;
  onSave: (r: ProcessSaveRequest) => void;
  onHistory: (target: string) => void;
}

/** By target: the tree left, the target (or the codes of the process) right. By code: one panel. */
const Body: React.FC<BodyProps> = ({ state, filters, canEdit, lists, onSave, onHistory }) => {
  if (filters.mode === 'code') return <ByCodePanel state={state} canEdit={canEdit} line={filters.line} search={filters.search} />;
  return (
    <div className="grid grid-cols-[minmax(16rem,22rem)_1fr] gap-4 items-start">
      <TargetTree state={state} line={filters.line} search={filters.search} />
      {state.target
        ? <TargetPanel target={state.target} state={state} canEdit={canEdit} lists={lists} onSave={onSave} onHistory={onHistory} />
        : <ProcessCodesPanel state={state} canEdit={canEdit} />}
    </div>
  );
};

/** EBOM › Register: the codes each target of the process uses, kept as a draft until one save. */
export const RegisterTab: React.FC<{ sections: SectionTabs; process: string; target: string; onProcess: (code: string) => void }> = ({ sections, process, target, onProcess }) => {
  const { t } = useLanguage();
  const state = useRegister(process, target);
  const rights = useEbomRights(process);
  const lists = useReqLists();
  const [filters, setFilters] = useState<Filters>({ line: '', mode: 'target', search: '' });
  const [pending, setPending] = useState<ProcessSaveRequest | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  useReportUnsaved('ebom-register', draftCount(state.draft));
  const all = (state.data?.targets ?? []).filter((x) => x.level === 'MACHINE');
  const count = state.data ? t('ebom.filter.shown', { shown: shownMachines(state.data.targets, filters.line, filters.search, state.rows).length, total: all.length }) : undefined;
  const actions = <Actions state={state} filters={filters} lists={lists} canEdit={rights.rows} onSave={setPending} onHistory={() => setHistory('')} />;
  return (
    <div className="space-y-4 text-xs">
      <PageToolbar {...sections} loading={state.loading} count={count} actions={actions} />
      {!rights.rows && <ReadOnlyNotice>{rights.rowsWhy}</ReadOnlyNotice>}
      {state.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{t('ebom.loadFailed', { error: state.error })}</p>}
      {!process && <p className="text-slate-600 dark:text-slate-300">{t('ebom.pickProcess')}</p>}
      <RegisterFilters state={state} process={process} onProcess={onProcess} filters={filters} onFilters={setFilters} />
      {state.data && (
        <div className="space-y-3">
          <div className="flex items-center justify-end">
            <Tabs<Mode> variant="segmented" active={filters.mode} onChange={(mode) => setFilters({ ...filters, mode })} ariaLabel={t('ebom.mode.label')} tabs={[
              { id: 'target', label: t('ebom.mode.target') },
              { id: 'code', label: t('ebom.mode.code') },
            ]} />
          </div>
          <Body state={state} filters={filters} canEdit={rights.rows} lists={lists} onSave={setPending} onHistory={setHistory} />
        </div>
      )}
      {pending && <RegisterSave process={process} pending={pending} state={state} onClose={() => setPending(null)} />}
      {history !== null && (
        <HistoryDrawer title={t('ebom.history.title')} filter={history ? { process, target: history } : { process }} canUndo={rights.rows} onClose={() => setHistory(null)} onUndone={state.reload} />
      )}
    </div>
  );
};
