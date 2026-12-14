import React, { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { configStore } from '../../services/configStore';

/**
 * The last save (or read) refused by procurement-api for requisitions, replenishment and shared
 * settings. The screens already show what the server keeps; this says why a change did not stay.
 * Each message can be closed; a new one shows again.
 */
export const SaveErrorBanner: React.FC = () => {
  const { requisitionsError } = useProcurement();
  const { replenishmentError } = useReplenishment();
  const configError = useSyncExternalStore(configStore.subscribe, () => configStore.error);
  const { t } = useLanguage();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

  const messages = [
    { key: 'req', label: t('saveError.requisitions', 'Requisitions'), text: requisitionsError },
    { key: 'rep', label: t('saveError.replenishment', 'Replenishment'), text: replenishmentError },
    { key: 'cfg', label: t('saveError.settings', 'Settings'), text: configError },
  ].filter((m): m is { key: string; label: string; text: string } => !!m.text && !closed.has(`${m.key}:${m.text}`));

  if (messages.length === 0) return null;
  return (
    <div className="mb-4 space-y-2 text-xs">
      {messages.map((m) => (
        <div key={m.key} role="alert" className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1"><strong>{m.label}:</strong> {m.text}</span>
          <button
            type="button"
            aria-label={t('saveError.close', 'Close')}
            onClick={() => setClosed((s) => new Set(s).add(`${m.key}:${m.text}`))}
            className="hover:opacity-70"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
