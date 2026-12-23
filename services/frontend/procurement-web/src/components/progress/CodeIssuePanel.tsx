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
  templateFor,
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
export const CodeGroupHeader: React.FC<{ g: CodeGroup; issue: CodeIssue; stopReason?: string; colSpan: number }> = ({ g, issue, stopReason, colSpan }) => {
  const { t } = useLanguage();
  return (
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
            {t('progressDetail.codeIssue.groupSize', { n: g.reqs.length, qty: g.quantity, unit: g.unit })}
          </span>
          <span className="text-[11px] whitespace-nowrap inline-flex items-center gap-1.5">
            {g.toRequest > 0 && <span className="text-rose-600 font-semibold">{t('progressDetail.codeIssue.notSent', { n: g.toRequest })}</span>}
            {g.toRequest > 0 && g.waiting > 0 && <span className="text-slate-500">·</span>}
            {g.waiting > 0 && <span className="text-amber-700 dark:text-amber-300">{t('progressDetail.codeIssue.sentTo', { n: g.waiting, who: g.askedFrom.join(', ') })}</span>}
          </span>
        </div>
      </td>
    </tr>
  );
};

export type RequestMode = 'ACTIVE_CODE' | 'ASSIGN' | 'QUOTE' | 'ACTIVE_PRICE';
type Mail = { to: SourcingContact; groups: MailGroup[] };

// Text keys of each mode: progress.codeIssue.mode.<MODE>.title / .who
const MODES: Record<RequestMode, { purchaser: boolean }> = {
  ACTIVE_CODE: { purchaser: false },
  ASSIGN: { purchaser: false },
  QUOTE: { purchaser: true },
  ACTIVE_PRICE: { purchaser: true },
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
  const title = t(`progressDetail.codeIssue.mode.${mode}.title`);
  const who = t(`progressDetail.codeIssue.mode.${mode}.who`);
  const { mails, missing } = plan(mode, reqs, contacts, stopReasonOf);

  const recordAsked = (m: Mail) => {
    const list = m.groups.flatMap((g) => g.reqs as RequisitionItem[]);
    const codes = m.groups.length;
    if (mode === 'ACTIVE_CODE') apply(list, 'ACTIVE_CODE', { activeStatus: 'REQUESTED', contact: m.to.name }, (k) => t('progressDetail.codeIssue.done.ACTIVE_CODE', { name: m.to.name, codes, n: k }));
    else if (mode === 'ASSIGN') apply(list, 'QUOTE', { quoteStep: 'ASK_ASSIGN', contact: m.to.name }, (k) => t('progressDetail.codeIssue.done.ASSIGN', { name: m.to.name, codes, n: k }));
    // Approved requisitions take no more review actions: the active price mail is only sent.
    else if (mode === 'QUOTE') apply(list, 'QUOTE', { quoteStatus: 'REQUESTED', contact: m.to.name }, (k) => t('progressDetail.codeIssue.done.QUOTE', { name: m.to.name, codes, n: k }));
    setSent((prev) => new Set(prev).add(m.to.employeeId));
  };

  const sendMail = async (m: Mail) => {
    if (sending) return;
    setSending(m.to.employeeId);
    setSendError(({ [m.to.employeeId]: _, ...rest }) => rest);
    const error = await send(templateFor(templates, mode), m.groups, m.to, lecName);
    setSending(null);
    if (error) setSendError((prev) => ({ ...prev, [m.to.employeeId]: error }));
    else recordAsked(m);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-3 text-xs max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Mail className="w-4 h-4 text-indigo-600" /> {t('progressDetail.codeIssue.heading', { title, who })}
          </h3>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="text-slate-500 hover:text-slate-700 dark:text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        {mails.length + missing.length === 0 && <p className="text-slate-500 dark:text-slate-400">{t('progressDetail.codeIssue.nothing')}</p>}
        {mails.map((m) => (
          <div key={m.to.employeeId} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-semibold">{m.to.name}</span>
              <span className="text-slate-500 dark:text-slate-400">
                {t('progressDetail.codeIssue.mailSize', { codes: m.groups.length, n: m.groups.reduce((n, g) => n + g.reqs.length, 0) })}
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
                  aria-label={t(canSend ? 'progressDetail.codeIssue.sendTo' : 'progressDetail.codeIssue.recordTo', { who, name: m.to.name })}
                  title={t(canSend ? 'progressDetail.codeIssue.sendTip' : 'progressDetail.codeIssue.recordTip')}
                  className="h-7 px-3 rounded-md text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                >
                  {sending === m.to.employeeId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                  {t(sent.has(m.to.employeeId) ? (canSend ? 'progressDetail.codeIssue.sent' : 'progressDetail.codeIssue.recorded') : canSend ? 'progressDetail.codeIssue.send' : 'progressDetail.codeIssue.record')}
                </button>
              </div>
            </div>
            {sendError[m.to.employeeId] && <div className="text-[11px] text-rose-600" role="alert">{t('progressDetail.codeIssue.sendFailed', { error: sendError[m.to.employeeId] })}</div>}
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
                <MailPreview mail={listMail(templateFor(templates, mode), m.groups, m.to, lecName, signature.html)} />
              </div>
            )}
          </div>
        ))}
        {missing.length > 0 && (
          <div className="text-rose-600">
            {t(MODES[mode].purchaser ? 'progressDetail.codeIssue.missingPurchaser' : 'progressDetail.codeIssue.missingWho', { who, codes: missing.map((g) => g.itemCode).join(', ') })}{' '}
            <button type="button" onClick={() => navigate(setupPath('contacts'))} className="text-indigo-600 hover:underline">
              {t('progressDetail.codeIssue.openSettings')}
            </button>
          </div>
        )}
        {!canSend && <p className="text-[11px] text-amber-700 dark:text-amber-300">{t('progressDetail.codeIssue.ssoOnly')}</p>}
        {mode === 'ASSIGN' && <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('progressDetail.codeIssue.purchaseTeam')}</p>}
      </div>
    </div>
  );
};
