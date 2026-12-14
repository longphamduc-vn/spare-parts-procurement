import React, { useMemo, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { opsApi } from '../../../services/opsApi';
import type { ConnectorHealth } from '../../../types/ops';
import { Badge, type BadgeVariant } from '../../common/Badge';
import { DataTable, type Column } from '../../common/DataTable';
import { chip, muted, secondaryButton } from '../../ops/styles';
import { OpsLoadError, OpsLoading } from './OpsStates';
import { useOpsLoad } from './useOpsLoad';

const STATUS_VARIANT: Record<ConnectorHealth['status'], BadgeVariant> = {
  online: 'success',
  error: 'warning',
  offline: 'danger',
};

function useColumns(): Column<ConnectorHealth>[] {
  const { t } = useLanguage();
  return useMemo(() => [
    {
      key: 'name', header: t('ops.conn.system', 'System'), value: (c) => c.name,
      render: (c) => (
        <span className="flex items-center gap-1.5">
          <span className="font-semibold">{t(`ops.conn.name.${c.name}`, c.name)}</span>
          {c.simulated && <span className={chip}>{t('ops.conn.simulated', 'simulated')}</span>}
        </span>
      ),
    },
    {
      key: 'status', header: t('ops.conn.state', 'Status'), value: (c) => c.status,
      render: (c) => <Badge variant={STATUS_VARIANT[c.status]}>{t(`ops.conn.states.${c.status}`, c.status)}</Badge>,
    },
    {
      key: 'latency', header: t('ops.conn.latency', 'Answer time'), align: 'right', value: (c) => c.latency_ms ?? null,
      render: (c) => <span className="font-mono tabular-nums">{c.latency_ms == null ? '—' : `${c.latency_ms.toLocaleString()} ms`}</span>,
    },
    {
      key: 'http', header: 'HTTP', align: 'right', value: (c) => c.http_status ?? null,
      render: (c) => <span className="font-mono tabular-nums">{c.http_status ?? '—'}</span>,
    },
    { key: 'detail', header: t('ops.conn.detail', 'Note'), value: (c) => c.detail || '', render: (c) => <span className={muted}>{c.detail || ''}</span> },
  ], [t]);
}

/** Can procurement-api reach ops-workflow, EMS and SSO: checked by the server on open and on demand. */
export const ConnectorsTab: React.FC = () => {
  const { t } = useLanguage();
  const [checks, setChecks] = useState(0);
  const health = useOpsLoad((token) => opsApi.connectors(token), [checks]);
  const columns = useColumns();
  const toolbar = (
    <>
      <span className={muted}>{t('ops.conn.hint', 'Checked by procurement-api: a host that answers at all is reachable.')}</span>
      <button type="button" onClick={() => setChecks((n) => n + 1)} disabled={health.loading} className={secondaryButton}>
        <RotateCw className={`w-3.5 h-3.5 ${health.loading ? 'animate-spin' : ''}`} />{t('ops.conn.check', 'Check again')}
      </button>
    </>
  );
  return (
    <div className="space-y-3">
      <OpsLoadError error={health.error} />
      {!health.data && health.loading ? <OpsLoading /> : health.data && (
        <DataTable<ConnectorHealth>
          rows={health.data}
          columns={columns}
          rowKey={(c) => c.name}
          ariaLabel={t('ops.tab.connectors', 'Connectors')}
          toolbar={toolbar}
          emptyText={t('ops.conn.empty', 'No connector is set up.')}
        />
      )}
    </div>
  );
};
