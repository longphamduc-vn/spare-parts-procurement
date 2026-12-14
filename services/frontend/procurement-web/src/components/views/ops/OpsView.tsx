import React from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useLanguage } from '../../../context/LanguageContext';
import type { LoadState } from '../../../hooks/useLoad';
import type { OpsHealth } from '../../../types/ops';
import { usePermissions } from '../../../hooks/usePermissions';
import { ROUTES, opsPath, opsTabFromSlug, type OpsTab } from '../../../routes/config';
import { opsApi } from '../../../services/opsApi';
import { IDLE_POLL_MS } from '../../../utils/runStatus';
import { Badge } from '../../common/Badge';
import { Tabs } from '../../common/Tabs';
import { usePolling } from '../../ops/usePolling';
import { ConnectorsTab } from './ConnectorsTab';
import { DashboardTab } from './DashboardTab';
import { DatabaseTab } from './DatabaseTab';
import { OpsLoadError } from './OpsStates';
import { RunInspectorTab } from './RunInspectorTab';
import { RunsTab } from './RunsTab';
import { WorkflowsTab } from './WorkflowsTab';
import { useOpsLoad } from './useOpsLoad';

/** Is ops-workflow up: a badge on the tab line. */
const EngineHealth: React.FC<{ health: LoadState<OpsHealth> }> = ({ health }) => {
  const { t } = useLanguage();
  if (health.error) return <Badge variant="danger">{t('ops.health.error', 'ops-workflow: no answer')}</Badge>;
  if (!health.data) return null;
  const up = health.data.status === 'ok';
  return (
    <span title={health.data.detail || undefined}>
      <Badge variant={up ? 'success' : 'danger'}>{up ? t('ops.health.up', 'ops-workflow: up') : t('ops.health.down', 'ops-workflow: unreachable')}</Badge>
    </span>
  );
};

const OpsArea: React.FC = () => {
  const { t } = useLanguage();
  const can = usePermissions();
  const navigate = useNavigate();
  const { tab: slug, runId } = useParams<{ tab?: string; runId?: string }>();
  const tab: OpsTab = runId ? 'run' : opsTabFromSlug(slug);
  const tick = usePolling(IDLE_POLL_MS);
  const health = useOpsLoad((token) => opsApi.health(token), [tick]);
  const healthError = health.error || (health.data?.status === 'unreachable' ? health.data.detail : '');
  const tabs: { id: OpsTab; label: string }[] = [
    { id: 'dashboard', label: t('ops.tab.dashboard', 'Dashboard') },
    { id: 'runs', label: t('ops.tab.runs', 'Runs') },
    { id: 'run', label: t('ops.tab.run', 'Run') },
    { id: 'workflows', label: t('ops.tab.workflows', 'Workflows') },
    { id: 'connectors', label: t('ops.tab.connectors', 'Connectors') },
    ...(can.readOpsDatabase ? [{ id: 'database' as const, label: t('ops.tab.database', 'Database') }] : []),
  ];
  return (
    <div className="space-y-4">
      <Tabs<OpsTab> tabs={tabs} active={tab} onChange={(id) => navigate(opsPath(id))} ariaLabel={t('nav.ops', 'Operations')}
        actions={<EngineHealth health={health} />} />
      <OpsLoadError error={healthError} />
      {tab === 'dashboard' && <DashboardTab />}
      {tab === 'runs' && <RunsTab />}
      {tab === 'run' && <RunInspectorTab runId={runId} />}
      {tab === 'workflows' && <WorkflowsTab />}
      {tab === 'connectors' && <ConnectorsTab />}
      {tab === 'database' && <DatabaseTab />}
    </div>
  );
};

/** Operations: ops-workflow's runs and workflows, connector health and (ops.database) its databases. Only for those with `ops.read` (super admins). */
export const OpsView: React.FC = () => {
  const can = usePermissions();
  if (!can.readOps) return <Navigate to={ROUTES.ROOT} replace />;
  return <OpsArea />;
};
