import React from 'react';
import { assignVerdict, type ItemBuyer, type SourcingContacts } from '../../utils/sourcing';

/**
 * Under a code with no price (EMS UP005) in Requisitions: is it assigned to one of our purchasers in EMS?
 * `buyer` undefined = not answered yet; null = EMS has no buyer for the code.
 */
export const EmsAssignBadge: React.FC<{ buyer: ItemBuyer | null | undefined; contacts: SourcingContacts; loading?: boolean }> = ({
  buyer,
  contacts,
  loading,
}) => {
  if (buyer === undefined)
    return <div className="text-[10px] text-slate-500 dark:text-slate-400">{loading ? 'Checking assignment in EMS…' : 'Assignment not checked'}</div>;
  const v = assignVerdict(buyer ?? undefined, contacts);
  const [tone, text] =
    v.state === 'ASSIGNED'
      ? ['text-emerald-700 bg-emerald-50', `Assigned: ${v.to.name}`]
      : v.state === 'OUTSIDE'
        ? ['text-amber-700 bg-amber-50', `Not assigned: bought through ${v.owner}`]
        : v.state === 'OTHER_BUYER'
          ? ['text-amber-700 bg-amber-50', `Not assigned: buyer ${v.buyer} is not a Settings purchaser`]
          : ['text-rose-700 bg-rose-50', 'Not assigned: no buyer in EMS'];
  return (
    <div className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${tone}`} title={buyer ? `EMS buyer ${buyer.buyer_name} (${buyer.buyer_id}), PO ownership ${buyer.po_ownership || 'own'}` : undefined}>
      {text}
    </div>
  );
};
