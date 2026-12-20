import React, { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftRight, Lightbulb, Repeat } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { suggestionsPath, suggestionsTabFromSlug, type SuggestionsTab } from '../../routes/config';
import { Tabs } from '../common/Tabs';
import { SuggestionsTab as DueSuggestionsTab } from '../replenishment/SuggestionsTab';
import { RulesTab } from '../replenishment/RulesTab';
import { SubstituteGroupsTab } from '../replenishment/SubstituteGroupsTab';

/** (2) Purchase suggestions: what to buy and why, plus the rules and substitute groups behind it. */
export const SuggestionsView: React.FC = () => {
  const { setActiveView } = useProcurement();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { tab: tabSlug } = useParams<{ tab?: string }>();
  const { actionableCount, rules, groups } = useReplenishment();
  // Each tab puts its own actions on the tab line, as Part lookup does.
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

  const parsed = suggestionsTabFromSlug(tabSlug);
  if (tabSlug && !parsed) return <Navigate to={suggestionsPath('to-buy')} replace />;
  const tab: SuggestionsTab = parsed ?? 'to-buy';

  const onChangeTab = (next: SuggestionsTab) => {
    if (next !== tab) navigate(suggestionsPath(next));
  };

  return (
    <div className="space-y-4">
      <Tabs<SuggestionsTab>
        active={tab}
        onChange={onChangeTab}
        tabs={[
          { id: 'to-buy', label: t('suggestions.tabDue'), count: actionableCount, icon: <Lightbulb className="w-3.5 h-3.5" /> },
          { id: 'rules', label: t('suggestions.tabRules'), count: rules.length, icon: <Repeat className="w-3.5 h-3.5" /> },
          { id: 'substitute-groups', label: t('suggestions.tabGroups'), count: groups.length, icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
        ]}
        actions={<div ref={setActionsSlot} className="contents" />}
      />
      {tab === 'to-buy' && (
        <DueSuggestionsTab
          onOpenCart={() => setActiveView('purchase-prep')}
          onOpenRules={() => onChangeTab('rules')}
          actionsSlot={actionsSlot}
        />
      )}
      {tab === 'rules' && <RulesTab actionsSlot={actionsSlot} />}
      {tab === 'substitute-groups' && <SubstituteGroupsTab actionsSlot={actionsSlot} />}
    </div>
  );
};
