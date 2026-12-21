import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { History, Save, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { suggestionsPath } from '../../../routes/config';
import { ebomApi } from '../../../services/ebomApi';
import { buttonClass } from '../../common/Drawer';
import { PageToolbar } from '../../common/PageToolbar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import type { SectionTabs } from '../../setup/sectionTabs';
import { useReportUnsaved } from '../../setup/unsavedChanges';
import { HistoryDrawer } from '../HistoryDrawer';
import { ProblemList } from '../ProblemList';
import { SaveDialog } from '../SaveDialog';
import { useEbomRights, useEbomToken } from '../useEbom';
import { CodeImport } from './CodeImport';
import { CodesPanel } from './CodesPanel';
import { CodesSpreadsheetMenu } from './CodesSpreadsheetMenu';
import { EMPTY_CODES_DRAFT, codesChanges, draftCount, modelsOnNoLine, type CodesDraft } from './codesDraft';
import type { SaveRequest } from './partsSave';
import { usePartsData, type PartsState } from './usePartsData';

/** The codes draft is saved through the same dialog; it is cleared only after its own save. */
type Pending = SaveRequest & { fromDraft?: boolean };

/** The edits of the Parts tab: the codes draft, the import and the save in progress. */
function usePartsEdits() {
  const [draft, setDraft] = useState<CodesDraft>(EMPTY_CODES_DRAFT);
  const [pending, setPending] = useState<Pending | null>(null);
  const [history, setHistory] = useState(false);
  const [importing, setImporting] = useState(false);
  return { draft, setDraft, pending, setPending, history, setHistory, importing, setImporting };
}
type PartsEdits = ReturnType<typeof usePartsEdits>;

/** History, the spreadsheet menu, then Discard and Save (n) of the codes draft. */
const Actions: React.FC<{ process: string; state: PartsState; edits: PartsEdits; canEdit: boolean }> = ({ process, state, edits, canEdit }) => {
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
      <CodesSpreadsheetMenu process={process} codes={state.parts?.codes ?? []} groups={state.groups ?? []} onImport={() => edits.setImporting(true)} />
      {canEdit && (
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
      run={(meta, choices) => (p.run ? p.run(token() ?? '', meta) : ebomApi.saveParts(token() ?? '', { ...p.changes, row_choices: choices }, meta))}
      onDone={(r) => {
        if (p.fromDraft) edits.setDraft(EMPTY_CODES_DRAFT);
        if (p.run) edits.setImporting(false);
        edits.setPending(null);
        notify(t('ebom.saved', { n: r.changes }));
        reload();
      }}
      onClose={() => edits.setPending(null)}
    />
  );
};

/**
 * Equipment parts › Parts: the codes in use of the process, their part group and models edited in
 * place or imported from a list. Every save goes through the dialog. Substitute groups are kept on
 * Suggestions only: a group name here leads there.
 */
export const PartsTab: React.FC<{ sections: SectionTabs; process: string; onProcess: (code: string) => void }> = ({ sections, process, onProcess }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const state = usePartsData(process);
  const rights = useEbomRights(process);
  const edits = usePartsEdits();
  useReportUnsaved('ebom-parts', draftCount(edits.draft));
  return (
    <div className="space-y-4 text-xs">
      <PageToolbar {...sections} loading={state.loading} actions={<Actions process={process} state={state} edits={edits} canEdit={rights.parts} />} />
      {!rights.parts && <ReadOnlyNotice>{t('ebomParts.readOnly')}</ReadOnlyNotice>}
      {state.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{t('ebom.loadFailed', { error: state.error })}</p>}
      <CodesPanel process={process} onProcess={onProcess} state={state} draft={edits.draft} onDraft={edits.setDraft} canEdit={rights.parts}
        canEditSubstitutes={false} onSubstitute={() => navigate(suggestionsPath('substitute-groups'))} />
      {edits.importing && <CodeImport process={process} parts={state.parts} onSave={edits.setPending} onClose={() => edits.setImporting(false)} />}
      <PartsSave edits={edits} reload={state.reload} />
      {edits.history && <HistoryDrawer title={t('ebomParts.historyTitle')} filter={{}} canUndo={rights.parts} onClose={() => edits.setHistory(false)} onUndone={state.reload} />}
    </div>
  );
};
