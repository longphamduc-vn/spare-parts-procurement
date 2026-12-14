import React, { useState } from 'react';
import { Database, Settings2, Workflow } from 'lucide-react';
import { Tabs, type TabDef } from '../../common/Tabs';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { itemErrorText } from '../../../utils/itemSync';
import { CatalogBrowser } from './items/CatalogBrowser';
import { CrawlPanel } from './items/CrawlPanel';
import { CrawlSettingsPanel } from './items/CrawlSettingsPanel';
import { Message } from './items/ui';
import { useItemCrawl } from './items/useItemCrawl';

type Part = 'catalogue' | 'crawl' | 'settings';

/**
 * Settings > Master data > Items: the item catalogue of procurement-api, the crawl that fills it
 * from EMS (load the category list, then crawl categories, all by hand) and the crawl settings.
 */
export const ItemCatalogTab: React.FC = () => {
  const { t } = useLanguage();
  const canCrawl = usePermissions().loadItems;
  const crawl = useItemCrawl(canCrawl);
  const [part, setPart] = useState<Part>('catalogue');

  const tabs: TabDef<Part>[] = [
    { id: 'catalogue', label: t('items.partCatalogue', 'Catalogue'), icon: <Database className="h-3.5 w-3.5" /> },
  ];
  if (canCrawl) {
    tabs.push(
      { id: 'crawl', label: t('items.partCrawl', 'Crawl from EMS'), icon: <Workflow className="h-3.5 w-3.5" /> },
      { id: 'settings', label: t('items.partSettings', 'Crawl settings'), icon: <Settings2 className="h-3.5 w-3.5" /> },
    );
  }

  return (
    <div className="space-y-3">
      {tabs.length > 1 && (
        <Tabs tabs={tabs} active={part} onChange={setPart} variant="segmented" ariaLabel={t('settings.tabItems', 'Items')} />
      )}
      {crawl.loadError !== null && (
        <Message tone="error">
          {t('items.loadFailed', 'Could not read the stored categories or crawl state: {{reason}}', {
            reason: itemErrorText(t, crawl.loadError),
          })}
        </Message>
      )}
      {part === 'catalogue' && <CatalogBrowser categories={crawl.categories} />}
      {part === 'crawl' && canCrawl && <CrawlPanel crawl={crawl} />}
      {part === 'settings' && canCrawl && <CrawlSettingsPanel crawl={crawl} />}
    </div>
  );
};
