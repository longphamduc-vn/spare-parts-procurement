import React, { useState } from 'react';
import { ArrowLeftRight, History, PackageSearch, Plus, Save, Tags, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { ebomApi } from '../../../services/ebomApi';
import type { PartCode } from '../../../types/ebom';
import { buttonClass } from '../../common/Drawer';
import { PageToolbar } from '../../common/PageToolbar';
import { ReadOnlyNotice, Tabs } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import type { SectionTabs } from '../../setup/sectionTabs';
import { useReportUnsaved } from '../../setup/unsavedChanges';
import { HistoryDrawer } from '../HistoryDrawer';
import { ProblemList } from '../ProblemList';
import { SaveDialog } from '../SaveDialog';
import { useEbomRights, useEbomToken } from '../useEbom';
import { CodesPanel } from './CodesPanel';
import { EMPTY_CODES_DRAFT, codesChanges, draftCount, modelsOnNoLine, type CodesDraft } from './codesDraft';
import { PartGroupsPanel, type GroupEdit, type SaveRequest } from './PartGroupsPanel';
import { SpreadsheetMenu, SubstitutePanel } from './SubstitutePanel';
import { substituteDraft, type SubstituteDraft } from './SubstituteDrawer';
import { usePartsData, type PartsState } from './usePartsData';

type Sub = 'codes' | 'groups' | 'substitutes';
/** The codes draft is saved through the same dialog; it is cleared only after its own save. */
type Pending = SaveRequest & { fromDraft?: boolean };

/** The edits of the Parts tab: the codes draft and the drawer or save in progress. */
function usePartsEdits() {
  const [draft, setDraft] = useState<CodesDraft>(EMPTY_CODES_DRAFT);
  const [groupEdit, setGroupEdit] = useState<GroupEdit | null>(null);
  const [subEdit, setSubEdit] = useState<SubstituteDraft | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [history, setHistory] = useState(false);
  const [importing, setImporting] = useState(false);
  return { draft, setDraft, groupEdit, setGroupEdit, subEdit, setSubEdit, pending, setPending, history, setHistory, importing, setImporting };
}
type PartsEdits = ReturnType<typeof usePartsEdits>;

/** Discard, Save (n) of the codes draft, History, and New part group on that sub-tab. */
const Actions: React.FC<{ sub: Sub; state: PartsState; edits: PartsEdits; canEdit: boolean }> = ({ sub, state, edits, canEdit }) => {
  const { t } = useLanguage();
  const n = draftCount(edits.draft);
  const saveDraft = () => {
    const idle = modelsOnNoLine(edits.draft, state.parts?.models ?? []);
    edits.setPending({
      title: t('ebomParts.saveTitle', { n }), fromDraft: true,
      changes: codesChanges(edits.draft, state.parts?.codes ?? [], state.groups ?? []),
      summary: idle.length ? <ProblemList tone="warning" items={[{ key: idle.join(', '), field: null, code: 'MODEL_ON_NO_LINE', message: '' }]} /> : undefined,
    });
  };
  return (
    <>
      <button type="button" onClick={() => edits.setHistory(true)} className={buttonClass.secondary}><History className="w-3.5 h-3.5" /> {t('ebom.history.open')}</button>
      {sub === 'substitutes' && <SpreadsheetMenu groups={state.parts?.substitute_groups ?? []} canEdit={canEdit} onImport={() => edits.setImporting(true)} />}
      {canEdit && sub === 'substitutes' && <button type="button" onClick={() => edits.setSubEdit(substituteDraft())} className={buttonClass.primary}><Plus className="w-3.5 h-3.5" /> {t('groups.newGroup')}</button>}
      {canEdit && sub === 'groups' && <button type="button" onClick={() => edits.setGroupEdit({ kind: 'new' })} className={buttonClass.primary}><Plus className="w-3.5 h-3.5" /> {t('ebomParts.groups.new')}</button>}
      {canEdit && sub === 'codes' && (
        <>
          <button type="button" onClick={() => edits.setDraft(EMPTY_CODES_DRAFT)} disabled={!n} className={buttonClass.secondary}><Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}</button>
          <button type="button" onClick={saveDraft} disabled={!n} title={n ? undefined : t('setup.org.nothingToSave')} className={buttonClass.primary}><Save className="w-3.5 h-3.5" /> {t('setup.org.save', { count: n })}</button>
        </>
      )}
    </>
  );
};

/** The save dialog of whatever the tab asked to save; after it the data is read again. */
const PartsSave: React.FC<{ edits: PartsEdits; reload: () => void }> = ({ edits, reload }) => {
  const { t } = useLanguage();
  const token = useEbomToken();
  const notify = useToast();
  const p = edits.pending;
  if (!p) return null;
  return (
    <SaveDialog
      title={p.title}
      summary={p.summary}
      run={(meta, choices) => ebomApi.saveParts(token() ?? '', { ...p.changes, row_choices: choices }, meta)}
      onDone={(r) => {
        if (p.fromDraft) edits.setDraft(EMPTY_CODES_DRAFT);
        edits.setPending(null);
        notify(t('ebom.saved', { n: r.changes }));
        reload();
      }}
      onClose={() => edits.setPending(null)}
    />
  );
};

const SubTabs: React.FC<{ sub: Sub; onSub: (s: Sub) => void; state: PartsState }> = ({ sub, onSub, state }) => {
  const { t } = useLanguage();
  return (
    <Tabs<Sub> variant="segmented" active={sub} onChange={onSub} ariaLabel={t('ebomParts.subTabs')} showZeroCount tabs={[
      { id: 'codes', label: t('ebomParts.codes.title'), count: state.parts?.codes.length, icon: <PackageSearch className="w-3.5 h-3.5" /> },
      { id: 'groups', label: t('ebomParts.groups.title'), count: state.groups?.length, icon: <Tags className="w-3.5 h-3.5" /> },
      { id: 'substitutes', label: t('ebomParts.subs.title'), count: state.parts?.substitute_groups.length, icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
    ]} />
  );
};

/**
 * EBOM › Parts, shared by every process: the codes in use of the process (part group and models
 * edited in place), the part groups and the substitute groups. Every save goes through the dialog.
 */
export const PartsTab: React.FC<{ sections: SectionTabs; process: string; onProcess: (code: string) => void }> = ({ sections, process, onProcess }) => {
  const { t } = useLanguage();
  const [sub, setSub] = useState<Sub>('codes');
  const state = usePartsData(process);
  const rights = useEbomRights(process);
  const edits = usePartsEdits();
  useReportUnsaved('ebom-parts', draftCount(edits.draft));
  const openSubstitute = (code: PartCode) => {
    const group = state.parts?.substitute_groups.find((g) => g.id === code.substitute_group_id);
    edits.setSubEdit(substituteDraft(group, group ? '' : code.item));
    setSub('substitutes');
  };
  return (
    <div className="space-y-4 text-xs">
      <PageToolbar {...sections} loading={state.loading} actions={<Actions sub={sub} state={state} edits={edits} canEdit={sub === 'substitutes' ? rights.substitutes : rights.parts} />} />
      {!rights.parts && <ReadOnlyNotice>{t('ebomParts.readOnly')}</ReadOnlyNotice>}
      {state.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{t('ebom.loadFailed', { error: state.error })}</p>}
      <SubTabs sub={sub} onSub={setSub} state={state} />
      {sub === 'codes' && <CodesPanel process={process} onProcess={onProcess} state={state} draft={edits.draft} onDraft={edits.setDraft} canEdit={rights.parts} canEditSubstitutes={rights.substitutes} onSubstitute={openSubstitute} />}
      {sub === 'groups' && <PartGroupsPanel process={process} onProcess={onProcess} groups={state.groups} loading={state.loading} canEdit={rights.parts} edit={edits.groupEdit} onEdit={edits.setGroupEdit} onSave={edits.setPending} />}
      {sub === 'substitutes' && <SubstitutePanel process={process} onProcess={onProcess} groups={state.parts?.substitute_groups ?? null} loading={state.loading} canEdit={rights.substitutes} editing={edits.subEdit} onEditing={edits.setSubEdit} importing={edits.importing} onImporting={edits.setImporting} onSave={edits.setPending} />}
      <PartsSave edits={edits} reload={state.reload} />
      {edits.history && <HistoryDrawer title={t('ebomParts.historyTitle')} filter={{}} canUndo={rights.parts || rights.substitutes} onClose={() => edits.setHistory(false)} onUndone={state.reload} />}
    </div>
  );
};
