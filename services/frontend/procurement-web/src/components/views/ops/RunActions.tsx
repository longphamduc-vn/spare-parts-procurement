import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, FileX, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { opsPath, opsRunPath } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import type { RunRecord } from '../../../types/ops';
import { isRunActive } from '../../../utils/runStatus';
import { buttonClass } from '../../common/Drawer';
import { useOpsAction } from './useOpsAction';

/** The run's actions: each asks first, then reports in a toast. */
function useRunActions(run: RunRecord, onChanged: () => void) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { busy, act } = useOpsAction();
  const id = run.run_id;

  const resume = async () => {
    const r = await act('resume', (token) => opsApi.replay(token, id, false), {
      confirm: { title: t('ops.action.resumeTitle', 'Resume this run?'), message: t('ops.action.resumeMsg', 'Steps that succeeded are kept; the run goes on from the failed step.') },
      done: () => t('ops.action.resumed', { run: id }),
    });
    if (r) onChanged();
  };
  const again = async () => {
    const r = await act('again', (token) => opsApi.replay(token, id, true), {
      confirm: { title: t('ops.action.againTitle', 'Run again?'), message: t('ops.action.againMsg', { workflow: run.workflow_name }) },
      done: (s) => t('ops.trigger.started', { run: s.run_id }),
    });
    if (r) navigate(opsRunPath(r.run_id));
  };
  const cancel = async () => {
    const r = await act('cancel', (token) => opsApi.cancel(token, id), {
      confirm: { title: t('ops.action.cancelTitle', 'Cancel this run?'), message: t('ops.action.cancelMsg', 'The running step is stopped; the run ends as cancelled.'), danger: true, confirmLabel: t('ops.action.cancel', 'Cancel run') },
      done: () => t('ops.action.cancelled', { run: id }),
    });
    if (r) onChanged();
  };
  const deleteLog = async () => {
    const r = await act('log', (token) => opsApi.deleteLogs(token, id), {
      confirm: { title: t('ops.action.deleteLogTitle', 'Delete this run\'s log?'), message: t('ops.action.deleteLogMsg', 'The log file is removed; the run and its steps stay.'), danger: true, confirmLabel: t('ops.action.delete', 'Delete') },
      done: () => t('ops.action.logDeleted', 'Log deleted.'),
    });
    if (r) onChanged();
  };
  const deleteRun = async () => {
    const r = await act('run', (token) => opsApi.deleteRun(token, id), {
      confirm: { title: t('ops.action.deleteRunTitle', 'Delete this run?'), message: t('ops.action.deleteRunMsg', 'The run, its steps and its log are removed for good. An active run is cancelled first.'), danger: true, confirmLabel: t('ops.action.delete', 'Delete') },
      done: () => t('ops.action.runDeleted', { run: id }),
    });
    if (r) navigate(opsPath('runs'));
  };
  return { busy, resume, again, cancel, deleteLog, deleteRun };
}

/** Resume, run again, cancel, delete the log, delete the run. */
export const RunActions: React.FC<{ run: RunRecord; onChanged: () => void }> = ({ run, onChanged }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const { busy, resume, again, cancel, deleteLog, deleteRun } = useRunActions(run, onChanged);
  const active = isRunActive(run.status);
  const locked = !can.runOps ? t('ops.action.superAdminOnly', 'Only super admins may do this.') : '';
  const disabled = Boolean(locked) || busy !== null;

  return (
    <>
      {(run.status === 'failed' || run.status === 'cancelled') && (
        <button type="button" onClick={resume} disabled={disabled} title={locked || undefined} className={buttonClass.secondary}>
          <RotateCcw className="w-3.5 h-3.5" />{t('ops.action.resume', 'Resume')}
        </button>
      )}
      <button type="button" onClick={again} disabled={disabled || active} className={buttonClass.secondary}
        title={locked || (active ? t('ops.action.againActive', 'Wait for the run to end, or cancel it.') : undefined)}>
        <Play className="w-3.5 h-3.5" />{t('ops.action.again', 'Run again')}
      </button>
      {active && (
        <button type="button" onClick={cancel} disabled={disabled} title={locked || undefined} className={buttonClass.danger}>
          <Ban className="w-3.5 h-3.5" />{t('ops.action.cancel', 'Cancel run')}
        </button>
      )}
      <button type="button" onClick={deleteLog} disabled={disabled} title={locked || t('ops.action.deleteLog', 'Delete log')}
        aria-label={t('ops.action.deleteLog', 'Delete log')} className={buttonClass.danger}>
        <FileX className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={deleteRun} disabled={disabled} title={locked || t('ops.action.deleteRun', 'Delete run')}
        aria-label={t('ops.action.deleteRun', 'Delete run')} className={buttonClass.danger}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </>
  );
};
