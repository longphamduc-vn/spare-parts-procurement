import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2, Mail, Loader2, RefreshCw, Clock } from 'lucide-react';
import { itemsApi, type ItemStatus } from '../../services/itemsApi';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { qcodeStatusLabels, type UiLang } from '../../utils/qcodeStatusLabels';
import { isUnusedStopReason } from '../../utils/qcodeVerdict';
import { translator } from '../../i18n/translate';
import { usePersistentState } from '../../hooks/usePersistentState';
import { useAuth } from '../../context/AuthContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useSourcingContacts } from '../setup/contacts/useSourcingContacts';
import { useListMail } from '../setup/contacts/useListMail';
import {
  DEFAULT_TEMPLATES,
  TEMPLATES_KEY,
  contactsFor,
  type MailGroup,
  type MailKind,
  type MailTemplate,
} from '../../utils/sourcing';

interface Props {
  status?: ItemStatus | null;
  item?: Pick<NexacroItemInfo, 'item_code' | 'description' | 'uom' | 'maker' | 'model' | 'catalog_group'>;
  lang: UiLang;
  onStatusUpdated?: (status: ItemStatus) => void;
}

const ACTIVE_CODE_REQUESTS_KEY = 'ops_procurement_active_code_requests';
type ActiveCodeRequestRecord = { contact: string; at: string };
/** An Active Code request waits this long for the Master Code contact before it may be sent again. */
export const ACTIVE_CODE_RESEND_DAYS = 3;
const DAY_MS = 86_400_000;

/** The day a request sent at `at` may be sent again; undefined when that day has come (or `at` is unknown). */
export function resendFrom(at: string, now = Date.now()): string | undefined {
  const sent = Date.parse(at);
  if (Number.isNaN(sent) || now - sent >= ACTIVE_CODE_RESEND_DAYS * DAY_MS) return undefined;
  return new Date(sent + ACTIVE_CODE_RESEND_DAYS * DAY_MS).toISOString().slice(0, 10);
}

const UnusedStopPoMailAction: React.FC<{
  status: ItemStatus;
  item: NonNullable<Props['item']>;
  lang: UiLang;
  onStatusUpdated?: (status: ItemStatus) => void;
}> = ({ status, item, lang, onStatusUpdated }) => {
  const t = translator(lang);
  const { getToken } = useAuth();
  const { currentUser, requisitions } = useProcurement();
  const { contacts } = useSourcingContacts();
  const [templates] = usePersistentState<Record<MailKind, MailTemplate>>(TEMPLATES_KEY, DEFAULT_TEMPLATES);
  const [requests, setRequests] = usePersistentState<Record<string, ActiveCodeRequestRecord>>(ACTIVE_CODE_REQUESTS_KEY, {});
  const { canSend, send } = useListMail();
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const to = contactsFor(contacts, 'MASTER_CODE', item.catalog_group)[0];
  const reqPending = requisitions.find(
    (r) => (r.itemCode ?? r.code).trim().toUpperCase() === item.item_code.trim().toUpperCase() && r.activeCode?.status === 'REQUESTED',
  );
  const pending =
    requests[item.item_code] ??
    (reqPending?.activeCode
      ? { contact: reqPending.activeCode.contact || to?.name || 'Master Code', at: reqPending.activeCode.requestedAt || '' }
      : undefined);
  // A request still within its waiting days blocks a new one; after that it may be sent again.
  const waitUntil = pending ? resendFrom(pending.at) : undefined;

  const handleRefreshEms = async () => {
    const token = getToken();
    if (!token || refreshing) return;
    setRefreshing(true);
    setError(null);
    setRefreshNote(null);
    try {
      const res = await itemsApi.refreshDetail(token, item.item_code, true);
      if (res.status) {
        onStatusUpdated?.(res.status);
        if (!res.status.stop_po && requests[item.item_code]) {
          setRequests((prev) => {
            const next = { ...prev };
            delete next[item.item_code];
            return next;
          });
        }
        setRefreshNote(t(res.status.stop_po ? 'qcodeBlocks.emsStillStopped' : 'qcodeBlocks.emsReactivated'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSend = async () => {
    if (!to || sending || waitUntil) return;
    setSending(true);
    setError(null);
    const group: MailGroup = {
      itemCode: item.item_code,
      title: item.description,
      unit: item.uom || 'EA',
      reqs: [],
      item,
      stopReason: status.stop_po_reason,
    };
    const err = await send(templates.ACTIVE_CODE ?? DEFAULT_TEMPLATES.ACTIVE_CODE, [group], to, currentUser.name);
    setSending(false);
    if (err) setError(err);
    else {
      setRequests((prev) => ({
        ...prev,
        [item.item_code]: { contact: to.name, at: new Date().toISOString() },
      }));
    }
  };

  return (
    <div className="mt-2.5 pt-2 border-t border-amber-200/80 dark:border-amber-800/60 space-y-1.5 text-[11px]">
      {!to ? (
        <p className="text-amber-800 dark:text-amber-300">{t('qcodeBlocks.requestActiveMailNoContact')}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={sending || !canSend || Boolean(waitUntil)}
            title={waitUntil ? t('qcodeBlocks.requestActiveMailWait', { date: waitUntil }) : undefined}
            onClick={() => void handleSend()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold"
          >
            {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : pending ? <Clock className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
            {sending ? t('qcodeBlocks.requestActiveMailSending') : pending && !waitUntil ? t('qcodeBlocks.requestActiveMailAgain') : t('qcodeBlocks.requestActiveMail')}
          </button>
          <button
            type="button"
            disabled={refreshing || !getToken()}
            onClick={() => void handleRefreshEms()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50 text-amber-800 dark:text-amber-300 font-semibold"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? t('qcodeBlocks.refreshingEmsStatus') : t('qcodeBlocks.refreshEmsStatus')}
          </button>
          <span className="text-slate-600 dark:text-slate-400">
            {t('qcodeBlocks.requestActiveMailTo', { name: to.name, email: to.email })}
          </span>
        </div>
      )}
      {to && !canSend && <p className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.requestActiveMailOffline')}</p>}
      {pending && (
        <p className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-medium">
          <Clock className="w-3 h-3 shrink-0" />
          {t('qcodeBlocks.requestActiveMailInProgress', {
            name: pending.contact,
            date: pending.at ? pending.at.slice(0, 10) : '—',
          })}
        </p>
      )}
      {refreshNote && <p className="text-slate-700 dark:text-slate-300 font-medium">{refreshNote}</p>}
      {error && (
        <p className="text-rose-600 dark:text-rose-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

export const StopPoBlock: React.FC<Props> = ({ status, item, lang, onStatusUpdated }) => {
  if (!status) return null;
  const labels = qcodeStatusLabels(lang);
  const t = translator(lang);
  const isReactivated = !status.stop_po && !status.stop_po_reason && !!status.stop_po_requestor;
  const isUnusedStop = status.stop_po && isUnusedStopReason(status.stop_po_reason);

  if (!status.stop_po && !isReactivated) return null;

  return (
    <div
      id="section-stop-po"
      className={`p-3 rounded-xl border ${
        isUnusedStop
          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
          : status.stop_po
            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'
            : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
        {status.stop_po ? (
          <>
            <ShieldAlert className={`w-3.5 h-3.5 ${isUnusedStop ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`} />
            <span className={isUnusedStop ? 'text-amber-800 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300'}>
              {isUnusedStop ? labels.reasonSTOP_PO_UNUSED : labels.STOP_PO}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span className="text-emerald-700 dark:text-emerald-300">
              {labels.stop_po_reactivated}
            </span>
          </>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {(status.stop_po_reason || status.stop_po) && (
          <div className="col-span-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.reason')}</dt>
            <dd className="text-slate-800 dark:text-slate-200 font-medium">
              {status.stop_po_reason ||
                t('qcodeBlocks.noReasonYet')}
            </dd>
          </div>
        )}
        {status.stop_po_desc && (
          <div className="col-span-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.details')}</dt>
            <dd className="text-slate-700 dark:text-slate-300">{status.stop_po_desc}</dd>
          </div>
        )}
        {status.stop_po_requestor && (
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.requestor')}</dt>
            <dd className="text-slate-800 dark:text-slate-200">{status.stop_po_requestor}</dd>
          </div>
        )}
        {status.stop_po_implemented_at && (
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.implementedAt')}</dt>
            <dd className="text-slate-800 dark:text-slate-200 tabular-nums">
              {status.stop_po_implemented_at}
            </dd>
          </div>
        )}
      </dl>

      {isUnusedStop && item && <UnusedStopPoMailAction status={status} item={item} lang={lang} onStatusUpdated={onStatusUpdated} />}
    </div>
  );
};
