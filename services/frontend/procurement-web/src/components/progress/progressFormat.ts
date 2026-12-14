import type { RequisitionItem } from '../../types/requisition';

export const dash = (v?: string | number | null) => (v === undefined || v === null || v === '' ? '—' : String(v));
export const money = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const linesOf = (req: RequisitionItem) => (req.machineLines?.length ? req.machineLines : req.machineLine ? [req.machineLine] : []);
