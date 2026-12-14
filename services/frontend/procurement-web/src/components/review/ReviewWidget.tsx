import React, { useMemo, useReducer, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MessageSquarePlus } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useToast } from '../common/Toast';
import { downloadTextFile } from './report';
import { DEFAULT_REVIEW_ITEMS } from './defaults';
import { ElementPicker } from './ElementPicker';
import { ReviewPins } from './ReviewPins';
import { ReviewTour } from './ReviewTour';
import { ReviewNoteForm } from './ReviewNoteForm';
import { ReviewItemList, type ReviewItemActions } from './ReviewItemList';
import { ReviewHeader, ReviewToolbar } from './ReviewToolbar';
import { draftOf, emptyNoteDraft, noteDraftReducer } from './noteDraft';
import { spotlightItem } from './spotlight';
import { useReviewList } from './useReviewList';
import type { ReviewItem, ReviewStatus } from './types';

const STORAGE_KEY = 'ops_procurement_walkthrough_v7';

/**
 * Floating Feature Review & Release Walkthrough Widget.
 * - Dev Review mode: pin feedback on any UI element, track completion status for leaders, export Markdown/JSON reports.
 * - Release Guide mode: turn pinned notes / guide steps into an interactive cross-route spotlight walkthrough.
 */
export const ReviewWidget: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, currentRole } = useProcurement();
  const { t } = useLanguage();
  const notify = useToast();

  const [items, setItems, resetItems] = usePersistentState<ReviewItem[]>(STORAGE_KEY, DEFAULT_REVIEW_ITEMS);
  const [open, setOpen] = useState(false);
  const [showPins, setShowPins] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useReducer(noteDraftReducer, undefined, emptyNoteDraft);
  // Spotlight walkthrough state
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const list = useReviewList(items, location.pathname);

  const tourSteps = useMemo(() => {
    const guide = items.filter((i) => i.category === 'GUIDE');
    return guide.length > 0 ? guide : items;
  }, [items]);

  const resetForm = () => setDraft(emptyNoteDraft());

  const startTour = (index: number) => {
    setOpen(false);
    setTourIndex(index);
  };

  const startPicking = () => {
    if (!formOpen) resetForm();
    setOpen(false);
    setPicking(true);
  };

  const saveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    const now = new Date().toISOString();
    const fields = {
      title: draft.title.trim(),
      comment: draft.comment.trim(),
      category: draft.category,
      status: draft.status,
      selector: draft.selector,
      elementLabel: draft.elementLabel,
    };
    if (draft.editingId) {
      setItems((prev) => prev.map((i) => (i.id === draft.editingId ? { ...i, ...fields, updatedAt: now } : i)));
      notify(t('reviewWidget.toastUpdated', 'Review note updated.'));
    } else {
      const next: ReviewItem = {
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        route: location.pathname,
        ...fields,
        author: currentUser.name || currentUser.employeeId,
        role: currentRole,
        createdAt: now,
        updatedAt: now,
      };
      setItems((prev) => [...prev, next]);
      notify(t('reviewWidget.toastAdded', 'Review note added.'));
    }
    setFormOpen(false);
    resetForm();
  };

  const importJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error('Invalid JSON format');
        setItems(parsed as ReviewItem[]);
        notify(t('reviewWidget.toastImportOk', 'Imported {{count}} review item(s).', { count: parsed.length }));
      } catch {
        notify(t('reviewWidget.toastImportErr', 'Invalid JSON file.'));
      }
    };
    reader.readAsText(file);
  };

  const exportJson = () => {
    downloadTextFile(`review-items-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(items, null, 2), 'application/json;charset=utf-8');
    notify(t('reviewWidget.toastExportJson', 'Exported JSON file.'));
  };

  const restoreDefaults = () => {
    if (items.length === 0 || window.confirm('Restore default Guide & Review checklist?')) {
      resetItems();
      setItems(DEFAULT_REVIEW_ITEMS);
    }
  };

  const pickElement = (sel: string, label: string) => {
    setDraft({ selector: sel, elementLabel: label, ...(draft.title ? {} : { title: label }) });
    setPicking(false);
    setOpen(true);
    setFormOpen(true);
  };

  const itemActions: ReviewItemActions = {
    onFocus: (item) => {
      setSelectedId(item.id);
      if (location.pathname !== item.route) navigate(item.route);
      spotlightItem(item);
    },
    onEdit: (item) => {
      setDraft(draftOf(item));
      setFormOpen(true);
    },
    onRemove: (id) => {
      if (!window.confirm(t('reviewWidget.confirmDelete', 'Delete this review note?'))) return;
      setItems((prev) => prev.filter((i) => i.id !== id));
      if (selectedId === id) setSelectedId(null);
    },
    onStatus: (id: string, nextStatus: ReviewStatus) => {
      const now = new Date().toISOString();
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status: nextStatus, updatedAt: now } : i)));
    },
    onRoute: (route) => navigate(route),
    onTour: startTour,
    onLoadDefaults: () => setItems(DEFAULT_REVIEW_ITEMS),
  };

  return (
    <>
      {picking && (
        <ElementPicker
          onPick={pickElement}
          onCancel={() => {
            setPicking(false);
            setOpen(true);
          }}
        />
      )}
      {showPins && tourIndex === null && (
        <ReviewPins
          items={list.pageItems}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setOpen(true);
          }}
        />
      )}
      {tourIndex !== null && <ReviewTour steps={tourSteps} index={tourIndex} onIndex={setTourIndex} />}

      {/* Floating Launcher Button */}
      {!open && !picking && tourIndex === null && (
        <button
          type="button"
          data-review-widget="true"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white shadow-xl text-xs font-bold transition-transform hover:scale-105"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>{t('reviewWidget.launcher', 'Review & Guide')}</span>
          {items.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-mono">
              {list.pageItems.length}/{items.length}
            </span>
          )}
        </button>
      )}

      {/* Slide-over Review & Walkthrough Drawer */}
      {open && (
        <aside
          data-review-widget="true"
          className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-md bg-surface dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col text-xs"
        >
          <ReviewHeader
            pathname={location.pathname}
            showPins={showPins}
            onRestore={restoreDefaults}
            onTogglePins={() => setShowPins((v) => !v)}
            onClose={() => setOpen(false)}
          />
          <ReviewToolbar
            tourSteps={tourSteps.length}
            onStartTour={() => startTour(0)}
            actions={{
              canExport: items.length > 0,
              onPick: startPicking,
              onAdd: () => {
                resetForm();
                setFormOpen(true);
              },
              onExport: exportJson,
              onImport: importJson,
            }}
            filters={{
              scope: list.scope,
              onScope: list.setScope,
              status: list.statusFilter,
              onStatus: list.setStatusFilter,
              pageCount: list.pageItems.length,
              allCount: items.length,
            }}
          />
          {formOpen && <ReviewNoteForm draft={draft} set={setDraft} onSubmit={saveForm} onClose={() => setFormOpen(false)} />}
          <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-2">
            <ReviewItemList
              groups={list.groupedItems}
              noItems={items.length === 0}
              tourSteps={tourSteps}
              collapsedGroups={list.collapsedGroups}
              onToggleGroup={list.toggleGroup}
              selectedId={selectedId}
              showRoute={list.scope === 'all'}
              actions={itemActions}
            />
          </div>
        </aside>
      )}
    </>
  );
};
