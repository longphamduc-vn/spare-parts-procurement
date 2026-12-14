import React, { useSyncExternalStore } from 'react';
import { Server } from 'lucide-react';
import { SERVER_CONFIG_KEYS, configStore } from '../../../services/configStore';
import { useLanguage } from '../../../context/LanguageContext';

/**
 * Where a shared setting lives and who changed it last: on the server (with name and time) when
 * signed in, else this browser only. `storageKey`: the screen's usePersistentState key.
 */
export const SavedBy: React.FC<{ storageKey: string }> = ({ storageKey }) => {
  const { t } = useLanguage();
  const key = SERVER_CONFIG_KEYS[storageKey];
  const entry = useSyncExternalStore(configStore.subscribe, () => (key ? configStore.entry(key) : undefined));
  const onServer = Boolean(key) && configStore.isActive;
  const cls = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold';
  if (!onServer)
    return <span className={`${cls} bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300`}>{t('people.sourceLocal', 'This browser only')}</span>;
  const when = entry?.updatedAt ? new Date(entry.updatedAt).toLocaleString() : '';
  return (
    <span className={`${cls} bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300`}>
      <Server className="w-3 h-3" />
      {entry?.updatedBy
        ? t('settings.savedBy', 'Saved on the server · {{who}}, {{when}}', { who: entry.updatedBy, when })
        : t('settings.notSavedYet', 'On the server · default, not changed yet')}
    </span>
  );
};
