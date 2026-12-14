import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, KeyRound, Loader2, Mail, Receipt, Send, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isSsoDataMode } from '../../data/dataMode';
import { mailApi, mailtoParts } from '../../services/mailApi';
import { usePersistentState } from '../../hooks/usePersistentState';
import { lookupQCode } from '../../data/nexacroItems';
import { settingsPathForTab } from '../../routes/config';
import type { RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';
import { codeGroups, type CodeGroup, type CodeIssue } from '../../utils/lecCheck';
import {
  CONTACTS_KEY,
  DEFAULT_TEMPLATES,
  DEFAULT_CONTACTS,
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

export type ApplyToGroup = (reqs: readonly RequisitionItem[], action: ReviewAction, payload: ReviewPayload, done: (n: number) => string) => void;

/** Header row of a Q-code with several requisitions sharing the problem; they follow it in the list. */
export const CodeGroupHeader: React.FC<{ g: CodeGroup; issue: CodeIssue; colSpan: number }> = ({ g, issue, colSpan }) => (
  <tr data-code-group={g.itemCode} className="bg-indigo-50/70 dark:bg-indigo-950/30 border-t-2 border-indigo-200 dark:border-indigo-900">
    <td colSpan={colSpan} className="py-1.5 px-3">
      <div className="flex items-center gap-3 text-xs">
        {issue === 'ACTIVE_CODE' ? <KeyRound className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> : <Receipt className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{g.itemCode}</span>
        <span className="font-semibold whitespace-nowrap">
          {g.reqs.length} req. · {g.quantity} {g.unit}
        </span>
        <span className="text-[11px] whitespace-nowrap">
          {g.toRequest > 0 && <span className="text-rose-600 font-semibold">{g.toRequest} to request </span>}
          {g.waiting > 0 && <span className="text-amber-700 dark:text-amber-300">{g.waiting} waiting ({g.askedFrom.join(', ')})</span>}
        </span>
      </div>
    </td>
  </tr>
);

export type RequestMode = 'ACTIVE_CODE' | 'ASSIGN' | 'QUOTE';
type Mail = { to: SourcingContact; groups: MailGroup[] };

const MODES: Record<RequestMode, { title: string; who: string }> = {
  ACTIVE_CODE: { title: 'Active Code (Stop PO)', who: 'Master Code' },
  ASSIGN: { title: 'Assign a purchaser', who: 'Purchase team' },
  QUOTE: { title: 'Price request', who: 'Purchaser' },
};

const toGroups = (reqs: readonly RequisitionItem[], issue: CodeIssue): MailGroup[] =>
  codeGroups(reqs, issue).map((g) => ({ itemCode: g.itemCode, title: g.title, unit: g.unit, reqs: g.reqs, item: lookupQCode(g.itemCode) }));

/** Who gets which codes: Master Code by catalog group, the purchase team for assignments, the assigned purchaser for prices. */
function plan(mode: RequestMode, reqs: readonly RequisitionItem[], contacts: SourcingContacts): { mails: Mail[]; missing: MailGroup[] } {
  if (mode === 'ACTIVE_CODE') return planMails(toGroups(reqs, 'ACTIVE_CODE'), contacts, 'MASTER_CODE');
  if (mode === 'ASSIGN') {
    const groups = toGroups(reqs, 'QUOTE');
    const to = purchaseTeam(contacts)[0];
    return to ? { mails: groups.length ? [{ to, groups }] : [], missing: [] } : { mails: [], missing: groups };
  }
  const mails: Mail[] = [];
  const missing: MailGroup[] = [];
  for (const name of [...new Set(reqs.map((r) => r.quote?.purchaser ?? ''))]) {
    const groups = toGroups(reqs.filter((r) => (r.quote?.purchaser ?? '') === name), 'QUOTE');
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
export const RequestListDialog: React.FC<{ mode: RequestMode; reqs: readonly RequisitionItem[]; lecName: string; apply: ApplyToGroup; onClose: () => void }> = ({
  mode,
  reqs,
  lecName,
  apply,
  onClose,
}) => {
  const navigate = useNavigate();
  const [contacts] = usePersistentState<SourcingContacts>(CONTACTS_KEY, DEFAULT_CONTACTS);
  const [templates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Real data: send through the company webmail; per recipient, sending / the error it answered.
  const { getToken } = useAuth();
  const canSend = isSsoDataMode();
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<Record<string, string>>({});
  const { title, who } = MODES[mode];
  const { mails, missing } = plan(mode, reqs, contacts);

  const recordAsked = (m: Mail) => {
    const list = m.groups.flatMap((g) => g.reqs as RequisitionItem[]);
    const codes = `${m.groups.length} code(s)`;
    if (mode === 'ACTIVE_CODE') apply(list, 'ACTIVE_CODE', { activeStatus: 'REQUESTED', contact: m.to.name }, (k) => `Active Code asked from ${m.to.name}: ${codes}, ${k} requisition(s)`);
    else if (mode === 'ASSIGN') apply(list, 'QUOTE', { quoteStep: 'ASK_ASSIGN', contact: m.to.name }, (k) => `Asked ${m.to.name} to assign a purchaser: ${codes}, ${k} requisition(s)`);
    else apply(list, 'QUOTE', { quoteStatus: 'REQUESTED', contact: m.to.name }, (k) => `Price asked from ${m.to.name}: ${codes}, ${k} requisition(s)`);
    setSent((prev) => new Set(prev).add(m.to.employeeId));
  };

  const open = (m: Mail) => {
    try {
      window.open(listMail(templates[mode] ?? DEFAULT_TEMPLATES[mode], m.groups, m.to, lecName), '_self');
    } catch {
      /* no mail program: the request is still recorded */
    }
    recordAsked(m);
  };

  const sendMail = async (m: Mail) => {
    const token = getToken();
    if (!token || sending) return;
    const parts = mailtoParts(listMail(templates[mode] ?? DEFAULT_TEMPLATES[mode], m.groups, m.to, lecName));
    setSending(m.to.employeeId);
    setSendError(({ [m.to.employeeId]: _, ...rest }) => rest);
    try {
      await mailApi.send(token, {
        to: parts.to.map((email) => ({ email, name: m.to.name })),
        cc: parts.cc.map((email) => ({ email })),
        subject: parts.subject,
        text: parts.body,
      });
      recordAsked(m);
    } catch (err) {
      setSendError((prev) => ({ ...prev, [m.to.employeeId]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSending(null);
    }
  };

  const copyMail = async (m: Mail) => {
    const href = listMail(templates[mode] ?? DEFAULT_TEMPLATES[mode], m.groups, m.to, lecName);
    const [addr, query = ''] = href.replace(/^mailto:/, '').split('?');
    const params = new URLSearchParams(query);
    const text = [
      `To: ${decodeURIComponent(addr)}`,
      params.get('cc') ? `Cc: ${params.get('cc')}` : '',
      `Subject: ${params.get('subject') ?? ''}`,
      '',
      params.get('body') ?? '',
    ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== '')).join('\n');
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      /* clipboard blocked in headless mode */
    }
    recordAsked(m);
    setCopiedId(m.to.employeeId);
    setTimeout(() => setCopiedId((prev) => (prev === m.to.employeeId ? null : prev)), 2000);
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
                  onClick={() => copyMail(m)}
                  aria-label={`Copy mail ${who} ${m.to.name}`}
                  className="h-7 px-2.5 rounded-md text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 inline-flex items-center gap-1"
                >
                  {copiedId === m.to.employeeId ? <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedId === m.to.employeeId ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => open(m)}
                  aria-label={`Mail ${who} ${m.to.name}`}
                  className="h-7 px-3 rounded-md text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 inline-flex items-center gap-1"
                >
                  <Mail className="w-3 h-3" /> {sent.has(m.to.employeeId) ? 'Sent · open again' : 'Open mail'}
                </button>
                {canSend && (
                  <button
                    type="button"
                    onClick={() => sendMail(m)}
                    disabled={sending !== null || sent.has(m.to.employeeId)}
                    aria-label={`Send mail ${who} ${m.to.name}`}
                    title="Send now through the company webmail"
                    className="h-7 px-3 rounded-md text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1"
                  >
                    {sending === m.to.employeeId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    {sent.has(m.to.employeeId) ? 'Sent' : 'Send'}
                  </button>
                )}
              </div>
            </div>
            {sendError[m.to.employeeId] && <div className="text-[11px] text-rose-600" role="alert">Not sent: {sendError[m.to.employeeId]}</div>}
            <ul className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {m.groups.map((g) => (
                <li key={g.itemCode}>
                  {g.itemCode} · {g.title} · {g.reqs.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0)} {g.unit} · {g.reqs.map((r) => r.code).join(', ')}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {missing.length > 0 && (
          <div className="text-rose-600">
            {mode === 'QUOTE' ? 'Purchaser without a mail address in Settings' : `No ${who} in Settings`}: {missing.map((g) => g.itemCode).join(', ')}{' '}
            <button type="button" onClick={() => navigate(settingsPathForTab('SOURCING'))} className="text-indigo-600 hover:underline">
              Open Settings
            </button>
          </div>
        )}
        {mode === 'ASSIGN' && <p className="text-[11px] text-slate-500 dark:text-slate-400">The purchase team = purchasers for every catalog group in Settings.</p>}
      </div>
    </div>
  );
};
