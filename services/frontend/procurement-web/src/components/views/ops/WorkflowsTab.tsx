import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Play, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { opsRunPath } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import { buttonClass } from '../../common/Drawer';
import type { WorkflowSummary } from '../../../types/ops';
import { chip, emptyBox, muted, panel } from '../../ops/styles';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { TriggerRunDrawer } from './TriggerRunDrawer';
import { useOpsAction } from './useOpsAction';
import { useOpsLoad } from './useOpsLoad';

const SHOWN_INPUTS = 4;

const WorkflowCard: React.FC<{ workflow: WorkflowSummary; actions?: React.ReactNode }> = ({ workflow, actions }) => {
  const { t } = useLanguage();
  const inputs = Object.entries(workflow.inputs ?? {});
  return (
    <div className={`${panel} p-4 flex flex-col justify-between gap-3`}>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate" title={workflow.name}>{workflow.name}</h3>
          <span className={`${muted} font-mono`}>v{workflow.version}</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{workflow.description || t('ops.wf.noDescription', 'No description.')}</p>
        {inputs.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {inputs.slice(0, SHOWN_INPUTS).map(([name, schema]) => (
              <span key={name} className={chip} title={schema.description ?? undefined}>{name}: {schema.type}</span>
            ))}
            {inputs.length > SHOWN_INPUTS && <span className={muted}>{t('ops.wf.more', { count: inputs.length - SHOWN_INPUTS })}</span>}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
        <span className={`${muted} inline-flex items-center gap-1`}>
          <Clock className="w-3.5 h-3.5" />{workflow.trigger_type} · {t('ops.wf.inputs', { count: inputs.length })}
        </span>
        {actions}
      </div>
    </div>
  );
};

/** The workflows ops-workflow has loaded (its workflows/ folder): start one, reload them from disk. */
export const WorkflowsTab: React.FC = () => {
  const { t } = useLanguage();
  const can = usePermissions();
  const navigate = useNavigate();
  const { busy, act } = useOpsAction();
  const [reloads, setReloads] = useState(0);
  const [starting, setStarting] = useState<WorkflowSummary | null>(null);
  const workflows = useOpsLoad((token) => opsApi.workflows(token), [reloads]);
  const list = workflows.data ?? [];
  const locked = can.runOps ? undefined : t('ops.action.superAdminOnly', 'Only super admins may do this.');

  const reload = async () => {
    const r = await act('reload', (token) => opsApi.reload(token), {
      done: (res) => (res.errors.length ? t('ops.wf.reloadedWithErrors', { count: res.count, errors: res.errors.length }) : t('ops.wf.reloaded', { count: res.count })),
    });
    if (r) setReloads((n) => n + 1);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <button type="button" onClick={reload} disabled={busy !== null || Boolean(locked)} title={locked ?? t('ops.wf.reloadHint', 'Read the workflow files again, without restarting ops-workflow')}
          className={buttonClass.secondary}>
          <RefreshCw className={`w-3.5 h-3.5 ${busy === 'reload' ? 'animate-spin' : ''}`} />{t('ops.wf.reload', 'Reload workflows')}
        </button>
      </div>
      <OpsLoadError error={workflows.error} />
      {workflows.loading && !workflows.data ? <OpsLoading /> : workflows.data && list.length === 0 ? (
        <div className={emptyBox}>{t('ops.wf.empty', 'ops-workflow has no workflow loaded.')}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {list.map((w) => (
            <WorkflowCard key={w.name} workflow={w} actions={
              <button type="button" onClick={() => setStarting(w)} disabled={Boolean(locked)} title={locked} className={buttonClass.primary}>
                <Play className="w-3.5 h-3.5" />{t('ops.wf.start', 'Start')}
              </button>
            } />
          ))}
        </div>
      )}
      <TriggerRunDrawer workflow={starting} onClose={() => setStarting(null)} onStarted={(run) => navigate(opsRunPath(run.run_id))} />
    </div>
  );
};
