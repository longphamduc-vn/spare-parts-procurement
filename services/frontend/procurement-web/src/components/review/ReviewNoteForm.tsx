import React from 'react';
import { MapPin, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CATEGORIES, STATUSES, categoryLabel, statusLabel, type NoteDraft, type SetNoteDraft } from './noteDraft';
import type { ReviewCategory, ReviewStatus } from './types';

const inputCls =
  'w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500';

/** Add / edit form of a review note or guide step. */
export const ReviewNoteForm: React.FC<{ draft: NoteDraft; set: SetNoteDraft; onSubmit: (e: React.FormEvent) => void; onClose: () => void }> = ({
  draft,
  set,
  onSubmit,
  onClose,
}) => {
  const { t } = useLanguage();
  return (
    <form onSubmit={onSubmit} className="mx-4 mb-3 p-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-bold text-blue-700 dark:text-blue-300">
          {draft.editingId ? t('reviewWidget.editItem', 'Edit item') : t('reviewWidget.newItem', 'New item')}
        </span>
        <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-600 dark:text-slate-400">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {draft.elementLabel && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
          <span className="inline-flex items-center gap-1 truncate text-blue-600">
            <MapPin className="w-3 h-3 shrink-0" /> {draft.elementLabel}
          </span>
          <button type="button" onClick={() => set({ selector: undefined, elementLabel: undefined })} className="text-slate-500 hover:text-rose-500 dark:text-slate-400">
            {t('reviewWidget.unpin', 'Unpin')}
          </button>
        </div>
      )}
      <input
        className={inputCls}
        placeholder={t('reviewWidget.titlePlaceholder', 'Feature / issue title *')}
        value={draft.title}
        onChange={(e) => set({ title: e.target.value })}
        required
        autoFocus
      />
      <textarea
        className={`${inputCls} min-h-[64px]`}
        placeholder={t('reviewWidget.commentPlaceholder', 'Details, progress update, or guide description...')}
        value={draft.comment}
        onChange={(e) => set({ comment: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-2">
        <select className={inputCls} value={draft.category} onChange={(e) => set({ category: e.target.value as ReviewCategory })}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {categoryLabel(t, c)}
            </option>
          ))}
        </select>
        <select className={inputCls} value={draft.status} onChange={(e) => set({ status: e.target.value as ReviewStatus })}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(t, s)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold">
          {t('reviewWidget.cancel', 'Cancel')}
        </button>
        <button type="submit" className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold">
          {t('reviewWidget.save', 'Save')}
        </button>
      </div>
    </form>
  );
};
