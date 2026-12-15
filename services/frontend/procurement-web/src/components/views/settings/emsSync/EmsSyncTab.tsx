import React, { useMemo } from 'react';
import { useLanguage } from '../../../../context/LanguageContext';
import { EMS_SOURCES } from '../../../../services/emsPoApi';
import { Message } from '../items/ui';
import { buildYears, countStates, monthKey } from './monthGrid';
import { MonthGridPanel } from './MonthGridPanel';
import { RunsTable } from './RunsTable';
import { SyncRunCard } from './SyncRunCard';
import { SyncSettingsPanel } from './SyncSettingsPanel';
import { syncErrorText } from './syncText';
import { useEmsSync } from './useEmsSync';

/** Settings > System > EMS sync (ADMIN): the month blocks loaded from EMS, the runs, the schedule. */
export const EmsSyncTab: React.FC = () => {
  const { t } = useLanguage();
  const sync = useEmsSync();
  const { overview, loadError } = sync;

  // Month blocks never loaded, over every source: what "Load missing months" would read.
  const missing = useMemo(() => {
    if (!overview) return 0;
    const current = monthKey(new Date());
    return EMS_SOURCES.reduce(
      (sum, source) => sum + countStates(buildYears(overview.blocks, source, overview.config.settings.first_month, current)).missing,
      0,
    );
  }, [overview]);

  if (loadError && !overview) {
    return <Message tone="error">{syncErrorText(t, loadError)}</Message>;
  }
  if (!overview) {
    return <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t('emsSync.loading', 'Reading the EMS sync…')}</p>;
  }
  return (
    <div className="space-y-4">
      {loadError != null && <Message tone="warning">{syncErrorText(t, loadError)}</Message>}
      <SyncRunCard sync={sync} missing={missing} />
      <MonthGridPanel sync={sync} />
      <RunsTable runs={overview.runs} />
      <SyncSettingsPanel sync={sync} />
    </div>
  );
};
