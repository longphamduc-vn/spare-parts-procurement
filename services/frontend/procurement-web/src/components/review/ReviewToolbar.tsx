import React, { useRef } from 'react';
import { Crosshair, Download, Eye, EyeOff, MessageSquarePlus, Play, Plus, RotateCcw, Upload, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { STATUSES, statusLabel } from './noteDraft';
import { routeLabel, type ReviewStatus } from './types';
import type { ReviewScope } from './useReviewList';

const iconButton = 'p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400';

/** Title, current page, and the restore / pins / close buttons of the widget drawer. */
export const ReviewHeader: React.FC<{ pathname: string; showPins: boolean; onRestore: () => void; onTogglePins: () => void; onClose: () => void }> = ({
  pathname,
  showPins,
  onRestore,
  onTogglePins,
  onClose,
}) => {
  const { t } = useLanguage();
  return (
    <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <MessageSquarePlus className="w-4 h-4 text-blue-600" /> {t('reviewWidget.title', 'Review & Walkthrough')}
        </h3>
        <p className="text-[11px] text-slate-500 truncate max-w-[290px] dark:text-slate-400" title={pathname}>
          {routeLabel(pathname)} ({pathname})
        </p>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" onClick={onRestore} title="Restore default Guide & Review" className={iconButton}>
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onTogglePins}
          title={showPins ? t('reviewWidget.hidePins', 'Hide pins on screen') : t('reviewWidget.showPins', 'Show pins on screen')}
          className={iconButton}
        >
          {showPins ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button type="button" onClick={onClose} className={iconButton} aria-label={t('reviewWidget.close', 'Close')}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

const TourLauncher: React.FC<{ steps: number; onStart: () => void }> = ({ steps, onStart }) => {
  const { t } = useLanguage();
  return (
    <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-bold text-emerald-800 dark:text-emerald-200">{t('reviewWidget.tourTitle', 'Interactive Walkthrough')}</span>
        <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">{t('reviewWidget.tourSteps', '{{count}} steps', { count: steps })}</span>
      </div>
      <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
        {t('reviewWidget.tourDesc', 'Automatically navigates pages and spotlights pinned elements to showcase features on release.')}
      </p>
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={steps === 0}
          onClick={onStart}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold"
        >
          <Play className="w-3.5 h-3.5" /> {t('reviewWidget.startTour', 'Start walkthrough')}
        </button>
      </div>
    </div>
  );
};

const NoteActions: React.FC<{ canExport: boolean; onPick: () => void; onAdd: () => void; onExport: () => void; onImport: (file: File) => void }> = ({
  canExport,
  onPick,
  onAdd,
  onExport,
  onImport,
}) => {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const border = 'border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={onPick} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold">
        <Crosshair className="w-3.5 h-3.5" /> {t('reviewWidget.pinOnUi', 'Pin on UI')}
      </button>
      <button type="button" onClick={onAdd} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${border} font-semibold`}>
        <Plus className="w-3.5 h-3.5" /> {t('reviewWidget.addNote', 'Add note')}
      </button>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onExport}
        disabled={!canExport}
        title={t('reviewWidget.exportJsonTitle', 'Export JSON file')}
        className={`p-1.5 rounded-lg ${border} disabled:opacity-40`}
      >
        <Download className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={() => fileInputRef.current?.click()} title={t('reviewWidget.importJsonTitle', 'Import JSON file')} className={`p-1.5 rounded-lg ${border}`}>
        <Upload className="w-3.5 h-3.5" />
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImport(file);
          e.target.value = '';
        }}
        className="hidden"
      />
    </div>
  );
};

const ListFilters: React.FC<{
  scope: ReviewScope;
  onScope: (s: ReviewScope) => void;
  status: ReviewStatus | 'ALL';
  onStatus: (s: ReviewStatus | 'ALL') => void;
  pageCount: number;
  allCount: number;
}> = ({ scope, onScope, status, onStatus, pageCount, allCount }) => {
  const { t } = useLanguage();
  const tab = (on: boolean) => `px-2.5 py-1 font-semibold ${on ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500'}`;
  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
        <button type="button" onClick={() => onScope('page')} className={tab(scope === 'page')}>
          {t('reviewWidget.thisPage', 'This page ({{count}})', { count: pageCount })}
        </button>
        <button type="button" onClick={() => onScope('all')} className={tab(scope === 'all')}>
          {t('reviewWidget.allPages', 'All pages ({{count}})', { count: allCount })}
        </button>
      </div>
      <select
        value={status}
        onChange={(e) => onStatus(e.target.value as ReviewStatus | 'ALL')}
        className="ml-auto px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
      >
        <option value="ALL">{t('reviewWidget.allStatuses', 'All statuses')}</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel(t, s)}
          </option>
        ))}
      </select>
    </div>
  );
};

/** Walkthrough launcher, note actions and list filters, above the list of notes. */
export const ReviewToolbar: React.FC<{
  tourSteps: number;
  onStartTour: () => void;
  actions: React.ComponentProps<typeof NoteActions>;
  filters: React.ComponentProps<typeof ListFilters>;
}> = ({ tourSteps, onStartTour, actions, filters }) => (
  <div className="p-4 pb-2 space-y-2.5">
    <TourLauncher steps={tourSteps} onStart={onStartTour} />
    <NoteActions {...actions} />
    <ListFilters {...filters} />
  </div>
);
