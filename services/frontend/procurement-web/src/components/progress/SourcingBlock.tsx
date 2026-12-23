import React, { useState } from 'react';
import { KeyRound, Mail, Receipt, RefreshCw } from 'lucide-react';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode } from '../../data/nexacroItems';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { priceLines } from './LecCheckView';
import type { RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';
import {
  DEFAULT_TEMPLATES,
  TEMPLATES_KEY,
  templateFor,
  contactsFor,
  emsFindings,
  type MailKind,
  type MailTemplate,
  type SourcingContact,
} from '../../utils/sourcing';
import { useSourcingContacts } from '../setup/contacts/useSourcingContacts';
import { useListMail } from '../setup/contacts/useListMail';

const STATUS_TONE: Record<string, string> = {
  NEEDED: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  REQUESTED: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  ACTIVE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  RECEIVED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  REJECTED: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};
// Labels: progress.sourcing.status.<status>
const STATUSES = ['NEEDED', 'REQUESTED', 'ACTIVE', 'RECEIVED', 'REJECTED'];

export const SourcingStatus: React.FC<{ status: string; label: string }> = ({ status, label }) => {
  const { t } = useLanguage();
  return (
    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${STATUS_TONE[status] ?? ''}`}>
      {label}: {STATUSES.includes(status) ? t(`progressDetail.sourcing.status.${status}`) : status}
    </span>
  );
};

interface Props {
  req: RequisitionItem;
  actions: ReviewAction[];
  lecName: string;
  run: (action: ReviewAction, payload: ReviewPayload, done: string) => void;
  /** Inside the readiness checklist: no frame or title of its own. */
  bare?: boolean;
}

/**
 * LEC prepares the requisition for the monthly appraisal: asks Master Code to activate a Stop PO
 * code again and a purchaser to quote a code without a price (mails from the Settings templates,
 * sent through the company webmail). Their answers are in EMS: "Use EMS answer" applies them; LEC enters no price.
 */
export const SourcingBlock: React.FC<Props> = ({ req, actions, lecName, run, bare = false }) => {
  const { t } = useLanguage();
  const { contacts } = useSourcingContacts();
  const [templates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const item = lookupQCode(req.itemCode ?? req.code);
  const masters = contactsFor(contacts, 'MASTER_CODE');
  const [master, setMaster] = useState(masters[0]?.employeeId ?? '');
  const [refusal, setRefusal] = useState('');
  const mailer = useListMail();
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  if (!req.activeCode && !req.quote) return null;
  const canActive = actions.includes('ACTIVE_CODE');
  const canQuote = actions.includes('QUOTE');

  // Signed in the mail goes through the company webmail; the request is recorded once it went.
  const send = async (kind: MailKind, to: SourcingContact, record: () => void) => {
    const tpl = templateFor(templates, kind);
    const group = { itemCode: req.itemCode ?? req.code, title: req.customName || req.title, unit: req.unit, reqs: [req], item };
    setSendError('');
    if (!mailer.canSend) return record();
    setSending(true);
    const error = await mailer.send(tpl, [group], to, lecName);
    setSending(false);
    if (error) setSendError(error);
    else record();
  };
  // Master Code and the purchaser answer in EMS: LEC reads it back instead of typing it in.
  const ems = emsFindings(req, item);
  const checkEms = () => {
    if (ems.active) run('ACTIVE_CODE', { activeStatus: 'ACTIVE', note: 'EMS: Stop PO lifted' }, t('progressDetail.sourcing.done.active', { code: req.code }));
    if (ems.emsStatus && ems.price === undefined) run('QUOTE', { quoteStep: 'EMS_STATUS', emsStatus: ems.emsStatus }, t('progressDetail.sourcing.done.emsStatus', { code: req.code, status: ems.emsStatus }));
    if (ems.price !== undefined) run('QUOTE', { quoteStatus: 'RECEIVED', unitPrice: ems.price, note: 'Price registered in EMS' }, t('progressDetail.sourcing.done.price', { code: req.code, price: ems.price }));
  };
  const emsReady = ems.active || ems.price !== undefined || Boolean(ems.emsStatus);
  const emsButton = (
    <button type="button" onClick={checkEms} disabled={!emsReady} title={t(emsReady ? 'sourcing.applyEmsReady' : 'sourcing.applyEmsNothing')} className={buttonClass.secondary}>
      <RefreshCw className="w-3.5 h-3.5" />
      {t('sourcing.applyEms')}
    </button>
  );
  const pick = (list: SourcingContact[], id: string) => list.find((c) => c.employeeId === id);
  const contactSelect = (label: string, list: SourcingContact[], value: string, set: (v: string) => void) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} className={`${inputClass} w-48`}>
      {!list.length && <option value="">{t('progressDetail.sourcing.noContact')}</option>}
      {list.map((c) => (
        <option key={c.employeeId} value={c.employeeId}>
          {c.name}
        </option>
      ))}
    </select>
  );

  return (
    <div
      className={bare ? 'space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs' : 'space-y-2 p-2 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 text-xs'}
      aria-label={t('progressDetail.sourcing.title')}
    >
      {!bare && <div className={labelClass}>{t('progressDetail.sourcing.title')}</div>}

      {req.activeCode && (
        <div className="flex flex-wrap items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
          <SourcingStatus status={req.activeCode.status} label={t('reviewList.activeCode')} />
          {req.activeCode.contact && <span className="text-slate-500 dark:text-slate-400">{req.activeCode.contact}</span>}
          {req.activeCode.note && <span className="text-slate-500 dark:text-slate-400">· {req.activeCode.note}</span>}
          {canActive && req.activeCode.status !== 'ACTIVE' && (
            <>
              {contactSelect(t('progressDetail.sourcing.masterContact'), masters, master, setMaster)}
              <button
                type="button"
                disabled={!pick(masters, master) || sending}
                title={mailer.canSend ? undefined : t('progressDetail.codeIssue.recordTip')}
                onClick={() => {
                  const to = pick(masters, master)!;
                  send('ACTIVE_CODE', to, () => run('ACTIVE_CODE', { activeStatus: 'REQUESTED', contact: to.name }, t('progressDetail.sourcing.done.requested', { name: to.name })));
                }}
                className={buttonClass.secondary}
              >
                <Mail className="w-3.5 h-3.5 inline mr-1" />
                {t(req.activeCode.status === 'REQUESTED' ? 'progressDetail.sourcing.sendAgain' : 'progressDetail.sourcing.sendActive')}
              </button>
              {sendError && (
                <span className="text-rose-600" role="alert">
                  {t('progressDetail.codeIssue.sendFailed', { error: sendError })}
                </span>
              )}
              {req.activeCode.status === 'REQUESTED' && (
                <>
                  {emsButton}
                  <input aria-label={t('progressDetail.sourcing.refusal')} value={refusal} onChange={(e) => setRefusal(e.target.value)} placeholder={t('progressDetail.sourcing.whyRefused')} className={`${inputClass} w-36`} />
                  <button type="button" disabled={!refusal.trim()} onClick={() => run('ACTIVE_CODE', { activeStatus: 'REJECTED', note: refusal }, t('progressDetail.sourcing.done.refused', { code: req.code }))} className={buttonClass.danger}>
                    {t('progressDetail.sourcing.refused')}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {req.quote && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Receipt className="w-3.5 h-3.5 text-indigo-600" />
          <SourcingStatus status={req.quote.status} label={t('reviewList.price')} />
          {req.quote.purchaser && <span className="text-slate-500 dark:text-slate-400">{req.quote.purchaser}</span>}
          {req.quote.unitPrice !== undefined && (
            <span className="font-mono font-bold">
              {req.quote.unitPrice} {req.currency}/{req.unit}
            </span>
          )}
          {req.urgent && req.quote.status !== 'RECEIVED' && <span className="text-rose-600 font-semibold">{t('progressDetail.sourcing.urgentNoPrice')}</span>}
          {/* One "Use EMS answer" button: the Active Code row has it while that request is open. */}
          {canQuote && req.quote.status !== 'RECEIVED' && req.activeCode?.status !== 'REQUESTED' && emsButton}
          {req.quote.status !== 'RECEIVED' && (
            <ul className="w-full pl-5 space-y-0.5">
              {priceLines(req, t).map((l) => (
                <li key={l.key} className={l.state === 'NEEDED' ? 'text-rose-600 font-semibold' : l.state === 'WAITING' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}>
                  {l.label}: {l.text}
                </li>
              ))}
              <li className="text-[11px] text-slate-500 dark:text-slate-400">{t('progressDetail.sourcing.bulkHint')}</li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
