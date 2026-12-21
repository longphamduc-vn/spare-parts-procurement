import React from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClipboardList, Gauge, Inbox, ListTree, PackageSearch, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { ebomPath, ebomTabFromSlug, type EbomTab } from '../../routes/config';
import { EmptyState } from '../common/EmptyState';
import type { TabDef } from '../common/Tabs';
import { PartsTab } from '../ebom/parts/PartsTab';
import { ProgressTab } from '../ebom/progress/ProgressTab';
import { RegisterTab } from '../ebom/register/RegisterTab';
import { useEbomProcess } from '../ebom/useEbom';
import type { SectionTabs } from '../setup/sectionTabs';

const COMING: readonly EbomTab[] = ['queue', 'wrong-use'];

function useEbomTabs(): TabDef<EbomTab>[] {
  const { t } = useLanguage();
  return [
    { id: 'register', label: t('ebom.tab.register'), icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'parts', label: t('ebom.tab.parts'), icon: <PackageSearch className="w-4 h-4" /> },
    { id: 'progress', label: t('ebom.tab.progress'), icon: <Gauge className="w-4 h-4" /> },
    { id: 'queue', label: t('ebom.tab.queue'), icon: <Inbox className="w-4 h-4" />, disabled: true, title: t('ebom.tab.coming') },
    { id: 'wrong-use', label: t('ebom.tab.wrongUse'), icon: <ShieldAlert className="w-4 h-4" />, disabled: true, title: t('ebom.tab.coming') },
  ];
}

/**
 * EBOM: the codes each machine, unit and assembly of a process uses (docs/plans/ebom-plan.md).
 * The tab is in the path, the process (and the target Register opens on) in the query.
 */
export const EbomView: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { tab: slug } = useParams<{ tab?: string }>();
  const [params] = useSearchParams();
  const process = useEbomProcess(params.get('process'));
  const tabs = useEbomTabs();
  const tab = ebomTabFromSlug(slug);
  if (!tab || COMING.includes(tab)) return <Navigate to={ebomPath('register', { process })} replace />;
  if (!session) return <EmptyState icon={ListTree}>{t('ebom.signIn')}</EmptyState>;
  const sections: SectionTabs = { tabs, active: tab, ariaLabel: t('ebom.tabsLabel'), onChange: (id) => navigate(ebomPath(id as EbomTab, { process })) };
  const onProcess = (code: string) => navigate(ebomPath(tab, { process: code }));
  const target = params.get('target') ?? '';
  if (tab === 'parts') return <PartsTab sections={sections} process={process} onProcess={onProcess} />;
  if (tab === 'progress') return <ProgressTab sections={sections} process={process} onProcess={onProcess} />;
  return <RegisterTab key={`${process}|${target}`} sections={sections} process={process} target={target} onProcess={onProcess} />;
};
