import React, { useState } from 'react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ViewSwitch, useMasterView } from './masterUi';
import { LinesEquipmentGrid } from './LinesEquipmentGrid';
import { EmNoRulePanel } from './EmNoRulePanel';
import { LinesTab } from './LinesTab';
import { EmNoTab } from './EmNoTab';

/** Settings › Lines & Equipment: unified Line and EM No management. */
export const LinesEquipmentTab: React.FC<{ canEditLines: boolean; canEditEmNo: boolean }> = ({
  canEditLines,
  canEditEmNo,
}) => {
  const { lines, master } = useMasterData();
  const { t } = useLanguage();
  const [view, setView] = useMasterView();
  const [listSection, setListSection] = useState<'LINES' | 'EM_NO'>('LINES');

  return (
    <div className="space-y-3 text-xs">
      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('settings.tabEquipment', 'Lines & Equipment')}</h2>
            <p className="text-slate-500 dark:text-slate-400">
              {t('settings.equipmentSubtitle', 'Unified production lines and equipment numbers ({{lines}} lines · {{emNos}} EM Nos). Edit directly in the spreadsheet or switch to list view.', {
                lines: lines.length,
                emNos: master.emNos.length,
              })}
            </p>
          </div>
          <ViewSwitch view={view} onChange={setView} />
        </div>

        {view === 'grid' ? (
          <>
            <EmNoRulePanel />
            <LinesEquipmentGrid canEditLines={canEditLines} canEditEmNo={canEditEmNo} />
          </>
        ) : (
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setListSection('LINES')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                  listSection === 'LINES'
                    ? 'bg-surface dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Lines ({lines.length})
              </button>
              <button
                type="button"
                onClick={() => setListSection('EM_NO')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                  listSection === 'EM_NO'
                    ? 'bg-surface dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Equipment / EM No ({master.emNos.length})
              </button>
            </div>
            {listSection === 'LINES' ? <LinesTab canEdit={canEditLines} /> : <EmNoTab canEdit={canEditEmNo} />}
          </div>
        )}
      </div>
    </div>
  );
};
