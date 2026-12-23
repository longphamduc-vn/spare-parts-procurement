import React from 'react';
import { ChevronDown, ChevronRight, MapPin, Pencil, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { DEFAULT_REVIEW_ITEMS } from './defaults';
import { STATUSES, categoryLabel, statusShort } from './noteDraft';
import { CATEGORY_META, STATUS_META, type ReviewItem, type ReviewStatus } from './types';

/** What a note card can do; the widget owns the items. */
export interface ReviewItemActions {
  onFocus: (item: ReviewItem) => void;
  onEdit: (item: ReviewItem) => void;
  onRemove: (id: string) => void;
  onStatus: (id: string, status: ReviewStatus) => void;
  onRoute: (route: string) => void;
  onTour: (stepIndex: number) => void;
  onLoadDefaults: () => void;
}

const ReviewItemCard: React.FC<{ item: ReviewItem; selected: boolean; showRoute: boolean; actions: ReviewItemActions }> = ({
  item,
  selected,
  showRoute,
  actions,
}) => {
  const { t } = useLanguage();
  return (
    <div
      className={`p-3 rounded-xl border transition-colors space-y-1.5 ${
        selected ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={() => actions.onFocus(item)} className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 flex-1">
          {item.title}
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => actions.onEdit(item)}
            className="p-1 rounded text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 dark:text-slate-400"
            title={t('reviewWidget.edit', 'Edit')}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => actions.onRemove(item.id)}
            className="p-1 rounded text-slate-500 hover:text-rose-600 dark:text-slate-400"
            title={t('common.delete')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {item.comment && <p className="text-slate-600 dark:text-slate-300 whitespace-pre-line">{item.comment}</p>}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${CATEGORY_META[item.category].color}`}>{categoryLabel(t, item.category)}</span>
        <select
          value={item.status}
          onChange={(e) => actions.onStatus(item.id, e.target.value as ReviewStatus)}
          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border-0 outline-none cursor-pointer ${STATUS_META[item.status].color}`}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusShort(t, s)}
            </option>
          ))}
        </select>
        {item.elementLabel && (
          <button
            type="button"
            onClick={() => actions.onFocus(item)}
            className="inline-flex items-center gap-0.5 text-[10px] text-blue-600 hover:underline truncate max-w-[140px]"
            title={t('reviewWidget.goToPin', 'Go to: {{label}}', { label: item.elementLabel })}
          >
            <MapPin className="w-3 h-3 shrink-0" /> {item.elementLabel}
          </button>
        )}
        {showRoute && (
          <button
            type="button"
            onClick={() => actions.onRoute(item.route)}
            className="text-[10px] font-mono text-slate-500 hover:text-blue-600 hover:underline ml-auto dark:text-slate-400"
          >
            {item.route}
          </button>
        )}
      </div>
    </div>
  );
};

const GroupHeader: React.FC<{ name: string; count: number; collapsed: boolean; onToggle: () => void; onTour?: () => void }> = ({
  name,
  count,
  collapsed,
  onToggle,
  onTour,
}) => {
  const { t } = useLanguage();
  return (
    <div className="sticky top-0 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100/95 dark:bg-slate-800/95 backdrop-blur border border-slate-200/80 dark:border-slate-700/80">
      <button type="button" onClick={onToggle} className="flex items-center gap-1.5 flex-1 text-left font-bold text-slate-800 dark:text-slate-100">
        {collapsed ? <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
        <span className="truncate">{name}</span>
        <span className="px-1.5 py-0.5 rounded-full bg-surface dark:bg-slate-900 text-[10px] font-mono text-slate-500 dark:text-slate-400">{count}</span>
      </button>
      {onTour && (
        <button
          type="button"
          onClick={onTour}
          title={t('reviewWidget.tourFromGroup')}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold shrink-0"
        >
          <Play className="w-2.5 h-2.5" /> {t('reviewWidget.tour')}
        </button>
      )}
    </div>
  );
};

const EmptyList: React.FC<{ noItems: boolean; onLoadDefaults: () => void }> = ({ noItems, onLoadDefaults }) => {
  const { t } = useLanguage();
  return (
    <div className="py-10 text-center text-slate-500 space-y-2 dark:text-slate-400">
      <p>{t('reviewWidget.emptyTitle', 'No review notes or guide steps yet.')}</p>
      <p className="text-[11px]">{t('reviewWidget.emptyHint', 'Click "Pin on UI" or "Add note" to get started.')}</p>
      {noItems && (
        <button
          type="button"
          onClick={onLoadDefaults}
          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Load default Guide & Review ({DEFAULT_REVIEW_ITEMS.length})
        </button>
      )}
    </div>
  );
};

/** The notes, grouped by page or by their group name; each group can be collapsed or toured. */
export const ReviewItemList: React.FC<{
  groups: [string, ReviewItem[]][];
  noItems: boolean;
  tourSteps: ReviewItem[];
  collapsedGroups: Set<string>;
  onToggleGroup: (name: string) => void;
  selectedId: string | null;
  showRoute: boolean;
  actions: ReviewItemActions;
}> = ({ groups, noItems, tourSteps, collapsedGroups, onToggleGroup, selectedId, showRoute, actions }) => {

  if (groups.length === 0) return <EmptyList noItems={noItems} onLoadDefaults={actions.onLoadDefaults} />;
  return (
    <>
      {groups.map(([groupName, groupList]) => {
        const collapsed = collapsedGroups.has(groupName);
        const firstTourIdx = tourSteps.findIndex((s) => s.id === groupList[0]?.id);
        return (
          <div key={groupName} className="space-y-1.5">
            <GroupHeader
              name={groupName}
              count={groupList.length}
              collapsed={collapsed}
              onToggle={() => onToggleGroup(groupName)}
              onTour={firstTourIdx >= 0 ? () => actions.onTour(firstTourIdx) : undefined}
            />
            {!collapsed &&
              groupList.map((item) => <ReviewItemCard key={item.id} item={item} selected={selectedId === item.id} showRoute={showRoute} actions={actions} />)}
          </div>
        );
      })}
    </>
  );
};
