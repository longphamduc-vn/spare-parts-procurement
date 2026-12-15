import React, { useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../common/Toast';
import { Drawer } from '../common/Drawer';
import { Badge } from '../common/Badge';
import { DrawerFooter } from '../setup/processes/ProcessDrawer';
import { CORRECTABLE_FIELDS, emsPoApi, type CorrectableField, type EmsPoLine } from '../../services/emsPoApi';
import { STATUS_LABEL, STATUS_VARIANT } from './poLines';
import { CorrectionFields } from './CorrectionFields';
import { IgnoreSection } from './IgnoreSection';
import { LineFacts } from './LineFacts';
import { poErrorText } from './poErrors';

type Draft = Record<CorrectableField, string>;
const draftOf = (line: EmsPoLine): Draft =>
  Object.fromEntries(CORRECTABLE_FIELDS.map((f) => [f, line[f]])) as Draft;

/**
 * One WO line: what EMS says, the Admin's corrections (EMS keeps its values) and, for a rejected
 * PRV created by mistake, setting the line aside with a reason.
 */
export const PoLineDrawer: React.FC<{
  line: EmsPoLine;
  canCorrect: boolean;
  canIgnore: boolean;
  onChanged: (line: EmsPoLine) => void;
  onClose: () => void;
}> = ({ line, canCorrect, canIgnore, onChanged, onClose }) => {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const notify = useToast();
  const [draft, setDraft] = useState<Draft>(() => draftOf(line));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = CORRECTABLE_FIELDS.filter((f) => draft[f].trim() !== line[f]);

  const save = async () => {
    const token = getToken();
    if (!token) return setError(t('poTracking.errors.signedOut', 'Sign in to procurement-api first.'));
    setBusy(true);
    setError(null);
    try {
      const values = Object.fromEntries(changed.map((f) => [f, draft[f].trim()]));
      const saved = await emsPoApi.correct(token, line.wo_no, values);
      onChanged(saved);
      setDraft(draftOf(saved));
      notify(t('poTracking.savedCorrections', 'Corrections of {{wo}} saved.', { wo: line.wo_no }));
    } catch (err) {
      setError(poErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-xl"
      title={<span className="font-mono">{line.wo_no}</span>}
      subtitle={<Badge variant={STATUS_VARIANT[line.status]}>{t(`poTracking.status.${line.status}`, STATUS_LABEL[line.status])}</Badge>}
      footer={<DrawerFooter onSave={canCorrect ? () => void save() : undefined} canSave={!busy && changed.length > 0} busy={busy} onClose={onClose} />}
    >
      <div className="space-y-5 text-xs">
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
        <LineFacts line={line} />
        <CorrectionFields line={line} draft={draft} onChange={(f, v) => setDraft({ ...draft, [f]: v })} disabled={!canCorrect || busy} />
        <IgnoreSection line={line} canIgnore={canIgnore} onChanged={onChanged} />
      </div>
    </Drawer>
  );
};
