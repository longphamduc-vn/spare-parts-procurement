import React, { useMemo } from 'react';
import { CloudDownload } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { PageToolbar } from '../../common/PageToolbar';
import type { SectionTabs } from '../sectionTabs';
import { EMS_SOURCES } from '../../../services/emsPoApi';
import { Message } from '../../views/settings/items/ui';
import { buildYears, countStates, monthKey } from './monthGrid';
import { MonthGridPanel } from './MonthGridPanel';
import { RunsTable } from './RunsTable';
import { SyncRunCard } from './SyncRunCard';
import { SyncSettingsPanel } from './SyncSettingsPanel';
import { syncErrorText } from './syncText';
import { useEmsSync } from './useEmsSync';

/** Settings › EMS sync (ADMIN): the month blocks loaded from EMS, the runs, the schedule. */
export const EmsSyncPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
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

  return (
    <div className="space-y-4">
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'ems-sync', label: t('emsSync.tab'), icon: <CloudDownload className="w-4 h-4" /> }]}
        active={sections?.active ?? 'ems-sync'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        loading={!overview && !loadError}
      />
      {loadError != null && <Message tone={overview ? 'warning' : 'error'}>{syncErrorText(t, loadError)}</Message>}
      {overview ? (
        <>
          <SyncRunCard sync={sync} missing={missing} />
          <MonthGridPanel sync={sync} />
          <RunsTable runs={overview.runs} />
          <SyncSettingsPanel sync={sync} />
        </>
      ) : (
        !loadError && <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t('emsSync.loading', 'Reading the EMS sync…')}</p>
      )}
    </div>
  );
};
