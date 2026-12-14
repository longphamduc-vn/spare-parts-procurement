import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { Sparkles, X } from 'lucide-react';

export const CustomNameModal: React.FC<{
  item: NexacroItemInfo | null;
  currentCustomName?: string;
  onSave: (code: string, newName: string) => void;
  onClose: () => void;
}> = ({ item, currentCustomName, onSave, onClose }) => {
  const { t } = useLanguage();
  const [val, setVal] = useState(currentCustomName || '');

  useEffect(() => {
    setVal(currentCustomName || '');
  }, [currentCustomName, item]);

  if (!item) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fadeIn" onClick={onClose}>
      <div 
        className="w-full max-w-lg bg-surface dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet-100 dark:bg-violet-950/70 text-violet-600 dark:text-violet-400 flex items-center justify-center font-bold">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Custom Name Specification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {item.item_code} • {item.model}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-500 hover:text-slate-600 dark:text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400">
              Original System Description (EMS/Nexacro)
            </label>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300">
              {item.description}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1 dark:text-slate-400">
              {t('qcode.customNameOptional', 'Custom Name / Shopfloor Naming (Optional)')}
            </label>
            <input
              type="text"
              value={val}
              onChange={(e) => setVal(e.target.value)}
              placeholder={t('qcode.customWorkshopPlaceholder', 'Enter custom workshop specification name...')}
              className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-violet-500"
              autoFocus
            />
            <p className="text-[11px] text-slate-500 mt-1 dark:text-slate-400">
              Used across requisition tracking, dashboard, and workshop procurement manifests.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
          {currentCustomName ? (
            <button
              type="button"
              onClick={() => onSave(item.item_code, '')}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            >
              Reset to Original
            </button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave(item.item_code, val.trim())}
              className="px-4 py-1.5 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white"
            >
              Save Custom Name
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
