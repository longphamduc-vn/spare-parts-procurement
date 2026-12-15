import React, { Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { Tabs } from '../../common/Tabs';
import { SectionPage } from '../SectionPage';
import type { SectionTabs } from '../sectionTabs';

const ReasonsSection = React.lazy(() => import('../../views/settings/ReasonsSection').then((m) => ({ default: m.ReasonsSection })));
const OverdueAlertsTab = React.lazy(() => import('../../views/settings/OverdueAlertsTab').then((m) => ({ default: m.OverdueAlertsTab })));

const POLICY_PARTS = ['reasons', 'alerts'] as const;
type PolicyPart = (typeof POLICY_PARTS)[number];

/** The part named in ?part=, so a link can open the overdue alerts directly. */
const partOf = (value: string | null): PolicyPart => POLICY_PARTS.find((p) => p === value) ?? 'reasons';

/**
 * Settings › Policy: purchase reasons and overdue alerts, rules ADMIN sets once and seldom
 * changes. A switch in the page picks the part, so the screen keeps one tab line.
 */
export const PolicyPage: React.FC<{ sections: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const canEditAlerts = usePermissions().editAlerts;
  const [params, setParams] = useSearchParams();
  const part = partOf(params.get('part'));

  return (
    <SectionPage sections={sections}>
      <Tabs<PolicyPart>
        variant="segmented"
        ariaLabel={t('setup.policy.parts')}
        active={part}
        onChange={(next) => setParams(next === 'reasons' ? {} : { part: next }, { replace: true })}
        tabs={[
          { id: 'reasons', label: t('settings.tabReasons') },
          { id: 'alerts', label: t('settings.tabAlerts') },
        ]}
      />
      <Suspense fallback={<p className="py-12 text-center text-slate-500 dark:text-slate-400">{t('common.loading')}</p>}>
        {part === 'reasons' ? <ReasonsSection /> : <OverdueAlertsTab canEdit={canEditAlerts} />}
      </Suspense>
    </SectionPage>
  );
};
