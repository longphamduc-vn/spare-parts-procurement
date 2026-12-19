import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useProcurement } from '../context/ProcurementContext';
import { lookupQCode } from '../data/nexacroItems';
import { itemsApi, type ItemStatus } from '../services/itemsApi';
import type { RequisitionItem } from '../types/requisition';
import type { CodeIssue } from '../utils/lecCheck';
import { assignedPurchaser, emsFindings, type ItemBuyer, type SourcingContacts } from '../utils/sourcing';

/** Codes per EMS purchaser request, and requests run at once. */
const BUYER_CHUNK = 50;
const CONCURRENCY = 4;

/**
 * LEC check, "Check EMS": reads what EMS knows for the requisitions of a step (purchaser assignment,
 * RFQ approval / price status, Active Code) and moves them on. A code counts as assigned only when
 * EMS shows it bought by the company (PO ownership empty) with one of the Settings purchasers as
 * buyer; without a session (demo) the catalog-group purchaser is used. `report` gets the summary.
 */
export function useEmsCheck(contacts: SourcingContacts, report: (doneMsg: string, errors: string[]) => void) {
  const { session, getToken } = useAuth();
  const { t } = useLanguage();
  const { reviewRequisition } = useProcurement();
  const [checkingEms, setCheckingEms] = useState(false);

  // Purchaser assignment as EMS has it (item-popup), for the codes of requisitions without a purchaser.
  const emsBuyers = async (codes: string[], errors: string[]): Promise<Map<string, ItemBuyer>> => {
    const out = new Map<string, ItemBuyer>();
    const token = session ? getToken() : null;
    if (!token || !codes.length) return out;
    const chunks: string[][] = [];
    for (let i = 0; i < codes.length; i += BUYER_CHUNK) chunks.push(codes.slice(i, i + BUYER_CHUNK));
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      try {
        const results = await Promise.all(chunks.slice(i, i + CONCURRENCY).map((c) => itemsApi.buyers(token, c)));
        for (const list of results) for (const b of list) out.set(b.item, b);
      } catch (err) {
        errors.push(`EMS purchaser check: ${err instanceof Error ? err.message : String(err)}`);
        break;
      }
    }
    return out;
  };

  // Check EMS (Refresh EMS): updates purchaser assignment, RFQ approval/price status, and Active Code.
  // A code counts as assigned only when EMS shows it bought by the company (PO ownership empty) with one of
  // the Settings purchasers as buyer; without a session (demo) the catalog-group purchaser is used.

  // Live item status from procurement-api (Stop PO lifted, price status).
  const emsStatuses = async (codes: string[], errors: string[]): Promise<Map<string, ItemStatus>> => {
    const out = new Map<string, ItemStatus>();
    const token = session ? getToken() : null;
    if (!token || !codes.length) return out;
    try {
      const res = await itemsApi.check(token, codes);
      for (const row of res.items) if (row.status) out.set(row.item.trim().toUpperCase(), row.status);
    } catch (err) {
      errors.push(t('reviewList.emsStatusCheckError', { error: err instanceof Error ? err.message : String(err) }));
    }
    return out;
  };

  const checkEms = async (list: RequisitionItem[], groupIssue: CodeIssue | null) => {
    if (checkingEms) return;
    const errors: string[] = [];
    let active = 0;
    let assigned = 0;
    let priced = 0;
    let moved = 0;
    const codeOf = (r: RequisitionItem) => (r.itemCode ?? r.code).trim().toUpperCase();
    const allCodes = [...new Set(list.map(codeOf))];
    const unassigned = groupIssue === 'ACTIVE_CODE' ? [] : list.filter((r) => r.quote && !r.quote.purchaser);
    setCheckingEms(true);
    const [buyers, statuses] = session
      ? await Promise.all([emsBuyers([...new Set(unassigned.map(codeOf))], errors), emsStatuses(allCodes, errors)])
      : [null, null];
    setCheckingEms(false);
    const elsewhere = new Set<string>();
    for (const r of list) {
      const item = lookupQCode(r.itemCode ?? r.code);
      const st = statuses?.get(codeOf(r));
      const liveItem = st
        ? {
            interlock_stop_po: st.stop_po,
            unit_price_sp: st.unit_price_po ?? st.ref_price ?? item?.unit_price_sp ?? 0,
            unit_price_status_code: st.unit_price_status_code || item?.unit_price_status_code,
          }
        : item;
      if (groupIssue !== 'ACTIVE_CODE' && r.quote && !r.quote.purchaser) {
        const b = buyers?.get(codeOf(r));
        // Without EMS's buyers nobody is known to be assigned: contacts are not tied to catalog groups.
        const to = buyers ? assignedPurchaser(b, contacts) : undefined;
        if (to && !reviewRequisition(r.id, 'QUOTE', { quoteStep: 'ASSIGN', contact: to.name })) assigned++;
        else if (!to && b?.buyer_id) elsewhere.add(`${codeOf(r)} → ${b.buyer_name || b.buyer_id}${b.po_ownership ? ` (${b.po_ownership})` : ''}`);
      }
      const f = emsFindings(r, liveItem);
      if (groupIssue === 'QUOTE') f.active = false;
      if (groupIssue === 'ACTIVE_CODE') {
        f.price = undefined;
        f.emsStatus = undefined;
      }
      if (f.emsStatus && f.price === undefined) {
        if (!reviewRequisition(r.id, 'QUOTE', { quoteStep: 'EMS_STATUS', emsStatus: f.emsStatus })) moved++;
      }
      if (f.active) {
        const err = reviewRequisition(r.id, 'ACTIVE_CODE', { activeStatus: 'ACTIVE', note: 'EMS: Stop PO lifted' });
        if (err) errors.push(`${r.code}: ${err}`);
        else active++;
      }
      if (f.price !== undefined) {
        const err = reviewRequisition(r.id, 'QUOTE', { quoteStatus: 'RECEIVED', unitPrice: f.price, note: 'Price registered in EMS' });
        if (err) errors.push(`${r.code}: ${err}`);
        else priced++;
      }
    }
    const parts = [
      groupIssue !== 'QUOTE' && active > 0 && `${active} code(s) active again`,
      groupIssue !== 'ACTIVE_CODE' && assigned > 0 && `${assigned} purchaser(s) assigned`,
      groupIssue !== 'ACTIVE_CODE' && priced > 0 && `${priced} price(s) registered`,
      moved > 0 && `${moved} RFQ status update(s)`,
    ].filter(Boolean);
    const other = elsewhere.size ? ` · not a Settings purchaser in EMS: ${[...elsewhere].join('; ')}` : '';
    report((active + assigned + priced + moved ? `EMS: ${parts.join(', ')}` : `EMS: nothing new for ${list.length} requisition(s)`) + other, errors);
  };

  return { checkingEms, checkEms };
}
