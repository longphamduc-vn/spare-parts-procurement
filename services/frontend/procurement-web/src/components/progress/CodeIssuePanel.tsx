import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, KeyRound, Loader2, Mail, Receipt, Send, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import { lookupQCode } from '../../data/nexacroItems';
import { setupPath } from '../../routes/config';
import type { RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';
import { codeGroups, type CodeGroup, type CodeIssue } from '../../utils/lecCheck';
import {
  DEFAULT_TEMPLATES,
  TEMPLATES_KEY,
  contactNamed,
  listMail,
  planMails,
  purchaseTeam,
  type MailGroup,
  type MailKind,
  type MailTemplate,
  type SourcingContact,
  type SourcingContacts,
} from '../../utils/sourcing';
import { useSourcingContacts } from '../setup/contacts/useSourcingContacts';
import { useListMail } from '../setup/contacts/useListMail';
import { useMailSignature } from '../setup/contacts/useMailSignature';
import { MailPreview } from '../setup/contacts/MailPreview';
import { isUnusedStopReason } from '../../utils/qcodeVerdict';

export type ApplyToGroup = (reqs: readonly RequisitionItem[], action: ReviewAction, payload: ReviewPayload, done: (n: number) => string) => void;

/** Header row of a Q-code with several requisitions sharing the problem; they follow it in the list. */
export const CodeGroupHeader: React.FC<{ g: CodeGroup; issue: CodeIssue; stopReason?: string; colSpan: number }> = ({ g, issue, stopReason, colSpan }) => (
  <tr data-code-group={g.itemCode} className="bg-indigo-50/70 dark:bg-indigo-950/30 border-t-2 border-indigo-200 dark:border-indigo-900">
    <td colSpan={colSpan} className="py-1.5 px-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {issue === 'ACTIVE_CODE' ? <KeyRound className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> : <Receipt className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{g.itemCode}</span>
        {issue === 'ACTIVE_CODE' && stopReason && (
          <span
            className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
              isUnusedStopReason(stopReason)
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
            }`}
          >
            {stopReason}
          </span>
        )}
        <span className="font-semibold whitespace-nowrap">
          {g.reqs.length} req. · {g.quantity} {g.unit}
        </span>
        <span className="text-[11px] whitespace-nowrap inline-flex items-center gap-1.5">
          {g.toRequest > 0 && <span className="text-rose-600 font-semibold">{g.toRequest} not sent</span>}
          {g.toRequest > 0 && g.waiting > 0 && <span className="text-slate-500">·</span>}
          {g.waiting > 0 && <span className="text-amber-700 dark:text-amber-300">{g.waiting} sent ({g.askedFrom.join(', ')})</span>}
        </span>
      </div>
    </td>
  </tr>
);

export type RequestMode = 'ACTIVE_CODE' | 'ASSIGN' | 'QUOTE' | 'ACTIVE_PRICE';
type Mail = { to: SourcingContact; groups: MailGroup[] };

const MODES: Record<RequestMode, { title: string; who: string }> = {
  ACTIVE_CODE: { title: 'Active Code (Stop PO)', who: 'Master Code' },
  ASSIGN: { title: 'Assign a purchaser', who: 'Purchase team' },
  QUOTE: { title: 'Price request', who: 'Purchaser' },
  ACTIVE_PRICE: { title: 'Active price', who: 'Purchaser' },
};

const toGroups = (reqs: readonly RequisitionItem[], issue: CodeIssue, stopReasonOf?: (code?: string) => string): MailGroup[] =>
  codeGroups(reqs, issue).map((g) => {
    const item = lookupQCode(g.itemCode);
    const stopReason =
      issue === 'ACTIVE_CODE'
        ? stopReasonOf?.(g.itemCode) || item?.stop_po_detail_reason || item?.stop_po_reason_category || 'Stop PO'
        : undefined;
    return { itemCode: g.itemCode, title: g.title, unit: g.unit, reqs: g.reqs, item, stopReason };
  });

/** Approved requisitions by code, for the active price mail (the LEC check groups only rows still in review). */
const approvedGroups = (reqs: readonly RequisitionItem[]): MailGroup[] =>
  [...new Set(reqs.map((r) => r.itemCode ?? r.code))].map((itemCode) => {
    const list = reqs.filter((r) => (r.itemCode ?? r.code) === itemCode);
    return { itemCode, title: list[0].customName || list[0].title, unit: list[0].unit, reqs: list, item: lookupQCode(itemCode) };
  });

/** Who gets which codes: Master Code by catalog group, the purchase team for assignments, the assigned purchaser for prices. */
function plan(
  mode: RequestMode,
  reqs: readonly RequisitionItem[],
  contacts: SourcingContacts,
  stopReasonOf?: (code?: string) => string,
): { mails: Mail[]; missing: MailGroup[] } {
  if (mode === 'ACTIVE_CODE') return planMails(toGroups(reqs, 'ACTIVE_CODE', stopReasonOf), contacts, 'MASTER_CODE');
  if (mode === 'ASSIGN') {
    const groups = toGroups(reqs, 'QUOTE');
    const to = purchaseTeam(contacts)[0];
    return to ? { mails: groups.length ? [{ to, groups }] : [], missing: [] } : { mails: [], missing: groups };
  }
  const mails: Mail[] = [];
  const missing: MailGroup[] = [];
  for (const name of [...new Set(reqs.map((r) => r.quote?.purchaser ?? ''))]) {
    const own = reqs.filter((r) => (r.quote?.purchaser ?? '') === name);
    const groups = mode === 'ACTIVE_PRICE' ? approvedGroups(own) : toGroups(own, 'QUOTE');
    const to = contactNamed(contacts, 'PURCHASER', name);
    if (to) mails.push({ to, groups });
    else missing.push(...groups);
  }
  return { mails, missing };
}

/**
 * Mail by list: one mail per person listing all their codes. Opening a mail records it on the
 * requisitions. The answers come from EMS (Check EMS), not from LEC.
 */
export const RequestListDialog: React.FC<{
  mode: RequestMode;
  reqs: readonly RequisitionItem[];
  lecName: string;
  stopReasonOf?: (code?: string) => string;
  apply: ApplyToGroup;
  onClose: () => void;
}> = ({
  mode,
  reqs,
  lecName,
  stopReasonOf,
  apply,
  onClose,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { contacts } = useSourcingContacts();
  const [templates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const [sent, setSent] = useState<Set<string>>(new Set());
  // Real data: send through the company webmail; per recipient, sending / the error it answered.
  const { canSend, send } = useListMail();
  const signature = useMailSignature();
  const [sending, setSending] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [sendError, setSendError] = useState<Record<string, string>>({});
  const { title, who } = MODES[mode];
  const { mails, missing } = plan(mode, reqs, contacts, stopReasonOf);

  const recordAsked = (m: Mail) => {
    const list = m.groups.flatMap((g) => g.reqs as RequisitionItem[]);
    const codes = `${m.groups.length} code(s)`;
    if (mode === 'ACTIVE_CODE') apply(list, 'ACTIVE_CODE', { activeStatus: 'REQUESTED', contact: m.to.name }, (k) => `Active Code asked from ${m.to.name}: ${codes}, ${k} requisition(s)`);
    else if (mode === 'ASSIGN') apply(list, 'QUOTE', { quoteStep: 'ASK_ASSIGN', contact: m.to.name }, (k) => `Asked ${m.to.name} to assign a purchaser: ${codes}, ${k} requisition(s)`);
    // Approved requisitions take no more review actions: the active price mail is only sent.
    else if (mode === 'QUOTE') apply(list, 'QUOTE', { quoteStatus: 'REQUESTED', contact: m.to.name }, (k) => `Price asked from ${m.to.name}: ${codes}, ${k} requisition(s)`);
    setSent((prev) => new Set(prev).add(m.to.employeeId));
  };

  const sendMail = async (m: Mail) => {
    if (sending) return;
    setSending(m.to.employeeId);
    setSendError(({ [m.to.employeeId]: _, ...rest }) => rest);
    const error = await send(templates[mode] ?? DEFAULT_TEMPLATES[mode], m.groups, m.to, lecName);
    setSending(null);
    if (error) setSendError((prev) => ({ ...prev, [m.to.employeeId]: error }));
    else recordAsked(m);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-3 text-xs max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Mail className="w-4 h-4 text-indigo-600" /> {title} → {who}: one mail per person
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-700 dark:text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        {mails.length + missing.length === 0 && <p className="text-slate-500 dark:text-slate-400">Nothing to send for the selected requisitions.</p>}
        {mails.map((m) => (
          <div key={m.to.employeeId} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{m.to.name}</span>
              <span className="text-slate-500 dark:text-slate-400">
                {m.groups.length} code(s) · {m.groups.reduce((n, g) => n + g.reqs.length, 0)} req.
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewId((cur) => (cur === m.to.employeeId ? null : m.to.employeeId))}
                  aria-expanded={previewId === m.to.employeeId}
                  className="h-7 px-2.5 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <Eye className="w-3 h-3" /> {t('reviewList.previewMail')}
                </button>
                {/* Signed out (sample data) no mail is sent: the button only records the request. */}
                <button
                  type="button"
                  onClick={() => (canSend ? sendMail(m) : recordAsked(m))}
                  disabled={sending !== null || sent.has(m.to.employeeId)}
                  aria-label={`${canSend ? 'Send' : 'Record'} mail ${who} ${m.to.name}`}
                  title={canSend ? 'Send now through the company webmail' : 'Sample data: recorded as asked, no mail is sent'}
                  className="h-7 px-3 rounded-md text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                >
                  {sending === m.to.employeeId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                  {sent.has(m.to.employeeId) ? (canSend ? 'Sent' : 'Recorded') : canSend ? 'Send' : 'Record'}
                </button>
              </div>
            </div>
            {sendError[m.to.employeeId] && <div className="text-[11px] text-rose-600" role="alert">Not sent: {sendError[m.to.employeeId]}</div>}
            <ul className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {m.groups.map((g) => (
                <li key={g.itemCode}>
                  {g.itemCode}
                  {mode === 'ACTIVE_CODE' && g.stopReason ? ` [${g.stopReason}]` : ''} · {g.title} · {g.reqs.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0)} {g.unit} · {g.reqs.map((r) => r.code).join(', ')}
                </li>
              ))}
            </ul>
            {previewId === m.to.employeeId && (
              <div className="pt-2">
                <MailPreview mail={listMail(templates[mode] ?? DEFAULT_TEMPLATES[mode], m.groups, m.to, lecName, signature.html)} />
              </div>
            )}
          </div>
        ))}
        {missing.length > 0 && (
          <div className="text-rose-600">
            {MODES[mode].who === 'Purchaser' ? 'Purchaser without a mail address in Settings' : `No ${who} in Settings`}: {missing.map((g) => g.itemCode).join(', ')}{' '}
            <button type="button" onClick={() => navigate(setupPath('contacts'))} className="text-indigo-600 hover:underline">
              Open Settings
            </button>
          </div>
        )}
        {!canSend && <p className="text-[11px] text-amber-700 dark:text-amber-300">Mail goes only through the company webmail, to people inside the company: sign in with SSO to send. Here the request is only recorded.</p>}
        {mode === 'ASSIGN' && <p className="text-[11px] text-slate-500 dark:text-slate-400">The purchase team = purchasers for every catalog group in Settings.</p>}
      </div>
    </div>
  );
};
