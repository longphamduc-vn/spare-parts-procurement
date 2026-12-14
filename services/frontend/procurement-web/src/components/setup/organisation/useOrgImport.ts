import { useCallback, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useConfirm } from '../../common/Confirm';
import { useToast } from '../../common/Toast';
import { OrgImportError, masterApi } from '../../../services/masterApi';
import { ApiError } from '../../../services/procurementApi';
import type { OrgChangeKind, OrgImportResult, OrgImportRow, OrgInUse, OrgRowReport } from '../../../types/masterData';
import { parseOrgPaste } from './orgImportFormat';

/** The dry run of one paste (`key`: the rows it checked). */
export interface OrgCheck {
  key: string;
  running: boolean;
  result?: OrgImportResult;
  error?: string;
}

/** A replace the server refused: rows with errors (422) or entries still in use (409). */
export interface OrgRefusal {
  rows: OrgRowReport[];
  inUse: OrgInUse[];
}

const KINDS: readonly OrgChangeKind[] = ['departments', 'teams', 'parts', 'units', 'processes'];
const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** The danger confirm, listing per kind what is added, changed and removed. */
function useConfirmReplace() {
  const { t } = useLanguage();
  const confirm = useConfirm();
  return useCallback(
    (result: OrgImportResult) =>
      confirm({
        title: t('org.import.confirmTitle'),
        message: t('org.import.confirmMessage', result.counts),
        details: KINDS.flatMap((k) => {
          const c = result.changes[k];
          if (!c || c.added.length + c.changed.length + c.removed.length === 0) return [];
          return [t('org.import.confirmKind', { kind: t(`org.import.kind.${k}`, k), added: c.added.length, changed: c.changed.length, removed: c.removed.length })];
        }),
        confirmLabel: t('org.import.replace'),
        danger: true,
      }),
    [confirm, t],
  );
}

/** The preview of the rows; a new paste needs a new check, an answer for an old paste is dropped. */
function useOrgDryRun(rows: OrgImportRow[]) {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const [checked, setChecked] = useState<OrgCheck | null>(null);
  const key = useMemo(() => JSON.stringify(rows), [rows]);
  const latest = useRef(key);
  latest.current = key;

  const check = useCallback(async () => {
    if (checked?.key === key || !rows.length) return;
    const token = getToken();
    if (!token) return setChecked({ key, running: false, error: t('org.import.signIn') });
    setChecked({ key, running: true });
    try {
      const result = await masterApi.importOrg(token, rows, { dryRun: true });
      if (latest.current === key) setChecked({ key, running: false, result });
    } catch (err) {
      if (latest.current === key) setChecked({ key, running: false, error: describe(err) });
    }
  }, [checked?.key, key, rows, getToken, t]);

  return { current: checked?.key === key ? checked : null, check };
}

/**
 * Paste → dry run (preview) → confirm "replace everything" → replace, then the master data is read
 * again. The dry run starts when the preview step shows (`check`), once per distinct paste.
 */
export function useOrgImport(onDone: () => void) {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const { reload } = useMasterData();
  const notify = useToast();
  const askReplace = useConfirmReplace();
  const [text, setText] = useState('');
  const [refusal, setRefusal] = useState<OrgRefusal | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const paste = useMemo(() => parseOrgPaste(text), [text]);
  const { current, check } = useOrgDryRun(paste.rows);
  const result = current?.result;

  const apply = useCallback(async () => {
    const token = getToken();
    if (!token || !result || !(await askReplace(result))) return;
    setApplying(true);
    setApplyError(null);
    setRefusal(null);
    try {
      const done = await masterApi.importOrg(token, paste.rows, { dryRun: false });
      await reload();
      notify(t('org.import.done', done.counts));
      onDone();
    } catch (err) {
      if (err instanceof OrgImportError) setRefusal({ rows: err.rows, inUse: err.inUse });
      else setApplyError(describe(err));
    } finally {
      setApplying(false);
    }
  }, [getToken, result, askReplace, paste.rows, reload, notify, t, onDone]);

  const onText = (next: string) => {
    setText(next);
    setRefusal(null);
    setApplyError(null);
  };
  const reports = refusal?.rows.length ? refusal.rows : (result?.rows ?? []);
  const errorCount = reports.filter((r) => r.errors.length).length;
  const blocked = errorCount > 0 || !!refusal?.inUse.length || !!result?.in_use.length;
  return {
    text, setText: onText, paste, check, current, refusal, applyError, applying, apply, reports, errorCount,
    canApply: !!result && !blocked && !applying,
  };
}
