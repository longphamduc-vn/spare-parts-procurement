import type { Translate } from '../../i18n/translate';
import { CATEGORY_META, STATUS_META, type ReviewCategory, type ReviewItem, type ReviewStatus, type WidgetMode } from './types';

/** The widget runs as the release guide; review mode only changes the new note's defaults. */
const MODE: WidgetMode = 'guide';

/** The add / edit form of a review note. Lives above the drawer: picking an element closes it. */
export interface NoteDraft {
  editingId: string | null;
  title: string;
  comment: string;
  category: ReviewCategory;
  status: ReviewStatus;
  selector: string | undefined;
  elementLabel: string | undefined;
}

export type SetNoteDraft = (patch: Partial<NoteDraft>) => void;

export const noteDraftReducer = (state: NoteDraft, patch: Partial<NoteDraft>): NoteDraft => ({ ...state, ...patch });

export const emptyNoteDraft = (): NoteDraft => ({
  editingId: null,
  title: '',
  comment: '',
  category: MODE === 'guide' ? 'GUIDE' : 'FEATURE',
  status: MODE === 'guide' ? 'APPROVED' : 'READY',
  selector: undefined,
  elementLabel: undefined,
});

export const draftOf = (item: ReviewItem): NoteDraft => ({
  editingId: item.id,
  title: item.title,
  comment: item.comment,
  category: item.category,
  status: item.status,
  selector: item.selector,
  elementLabel: item.elementLabel,
});

export const categoryLabel = (t: Translate, c: ReviewCategory) =>
  t(
    c === 'FEATURE' ? 'reviewWidget.catFeature' : c === 'BUG' ? 'reviewWidget.catBug' : c === 'UX' ? 'reviewWidget.catUx' : 'reviewWidget.catGuide',
    CATEGORY_META[c].label,
  );

export const statusLabel = (t: Translate, s: ReviewStatus) =>
  t(
    s === 'TODO' ? 'reviewWidget.statusTodo' : s === 'IN_PROGRESS' ? 'reviewWidget.statusWip' : s === 'READY' ? 'reviewWidget.statusReady' : 'reviewWidget.statusApproved',
    STATUS_META[s].label,
  );

export const statusShort = (t: Translate, s: ReviewStatus) =>
  t(
    s === 'TODO' ? 'reviewWidget.shortTodo' : s === 'IN_PROGRESS' ? 'reviewWidget.shortWip' : s === 'READY' ? 'reviewWidget.shortReady' : 'reviewWidget.shortApproved',
    STATUS_META[s].short,
  );

export const STATUSES = Object.keys(STATUS_META) as ReviewStatus[];
export const CATEGORIES = Object.keys(CATEGORY_META) as ReviewCategory[];
