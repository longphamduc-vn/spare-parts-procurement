import React, { useState } from 'react';
import { ArrowLeftRight, Lightbulb, Repeat } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { Tabs } from '../common/Tabs';
import { SuggestionsTab } from '../replenishment/SuggestionsTab';
import { RulesTab } from '../replenishment/RulesTab';
import { SubstituteGroupsTab } from '../replenishment/SubstituteGroupsTab';

type Tab = 'due' | 'rules' | 'groups';

/** (2) Purchase suggestions: what to buy and why, plus the rules and substitute groups behind it. */
export const SuggestionsView: React.FC = () => {
  const { setActiveView } = useProcurement();
  const { t } = useLanguage();
  const { actionableCount, rules, groups } = useReplenishment();
  const [tab, setTab] = useState<Tab>('due');
  // Each tab puts its own actions on the tab line, as Part lookup does.
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

  return (
    <div className="space-y-4">
      <Tabs<Tab>
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'due', label: t('suggestions.tabDue'), count: actionableCount, icon: <Lightbulb className="w-3.5 h-3.5" /> },
          { id: 'rules', label: t('suggestions.tabRules'), count: rules.length, icon: <Repeat className="w-3.5 h-3.5" /> },
          { id: 'groups', label: t('suggestions.tabGroups'), count: groups.length, icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
        ]}
        actions={<div ref={setActionsSlot} className="contents" />}
      />
      {tab === 'due' && <SuggestionsTab onOpenCart={() => setActiveView('purchase-prep')} onOpenRules={() => setTab('rules')} actionsSlot={actionsSlot} />}
      {tab === 'rules' && <RulesTab actionsSlot={actionsSlot} />}
      {tab === 'groups' && <SubstituteGroupsTab actionsSlot={actionsSlot} />}
    </div>
  );
};
