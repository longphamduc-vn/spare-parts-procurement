import type { BadgeVariant } from '../components/common/Badge';
import type { RequisitionStatus } from '../types/requisition';

/**
 * The one colour per requisition status, used by every screen (frontend-ui.md):
 * new = blue, in review = purple, waiting for someone = amber, approved / received = green,
 * PO ordered = cyan, rejected = rose, draft / withdrawn = grey; quoted (end of a quote-only
 * requisition) = green, like received.
 * Labels are `status.<STATUS>` in translations.ts.
 */
export const STATUS_BADGE_VARIANT: Record<RequisitionStatus, BadgeVariant> = {
  DRAFT: 'neutral',
  SUBMITTED: 'blue',
  PENDING: 'blue',
  UNDER_REVIEW: 'purple',
  FEEDBACK_PENDING: 'warning',
  APPROVED: 'success',
  ORDERED: 'info',
  FULFILLED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
  QUOTED: 'success',
};

export const statusKey = (status: RequisitionStatus) => `status.${status}`;
