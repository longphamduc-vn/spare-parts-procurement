import type { ItemStatus } from '../../services/itemsApi';
import type { RequisitionItem } from '../../types/requisition';
import { hasPrice } from '../../utils/qcodeVerdict';

export type PoCheckFilter =
  | 'ALL'
  | 'STOP_PO'
  | 'PRICE_ACTIVE'
  | 'DISUSE'
  | 'TRANSFER'
  | 'PO_OPT'
  | 'PRICE_INACTIVE'
  | 'UNCHECKED'
  | 'OK';

/** Request PO: whether a requisition's EMS check (stop PO, EC, transfer, internal PO, price) matches a chip. */
export function matchesPoCheck(req: RequisitionItem, st: ItemStatus | undefined, filter: PoCheckFilter): boolean {
  if (filter === 'ALL') return true;
  if (!st || !st.checked_at) return filter === 'UNCHECKED';
  const isStop = Boolean(st.stop_po);
  const isDisuse = Boolean(st.disuse);
  const isTransfer = Boolean(st.transfer) || (st.transfer_qty ?? 0) > 0;
  const isPoOpt = Boolean(st.po_opt_target);
  const priceActive = hasPrice(st.unit_price_status_code);
  if (filter === 'STOP_PO') return isStop;
  if (filter === 'PRICE_ACTIVE') return priceActive;
  if (filter === 'DISUSE') return isDisuse;
  if (filter === 'TRANSFER') return isTransfer;
  if (filter === 'PO_OPT') return isPoOpt;
  if (filter === 'PRICE_INACTIVE') return !priceActive;
  if (filter === 'UNCHECKED') return false;
  return !isStop && !isDisuse && !isTransfer && !isPoOpt && priceActive;
}
