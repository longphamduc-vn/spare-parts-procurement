import React from 'react';
import { ArrowLeftRight, Repeat, ShieldAlert } from 'lucide-react';
import { buttonClass } from '../../common/Drawer';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { type NexacroItemInfo, lookupQCode } from '../../../data/nexacroItems';
import { hasPrice } from '../../../utils/qcodeVerdict';
import { qcodeStatusLabels, upStatusLabel } from '../../../utils/qcodeStatusLabels';
import { substitutesFor } from '../../../utils/substitutes';
import { InterlockBadges, describeRule } from '../ItemBadges';
import { statusKey } from '../../../utils/requisitionStatus';
import type { Translate } from '../../../i18n/translate';
import type { Anchor } from './useDetailFocus';

type RuleTarget = { codes?: string[]; ruleIds?: string[] };
const thead = 'text-[10px] uppercase text-slate-500 text-left dark:text-slate-400';

/** `key` matches activeInterlocks(), so a clicked interlock label finds its row. */
function interlockRows(item: NexacroItemInfo, language: Parameters<typeof upStatusLabel>[1], t: Translate) {
  const ems = item.from_ems_api;
  return [
    { key: 'disuse', label: t('qcodeDetail.interlock.disuse'), on: item.interlock_disuse, detail: [item.disuse_reason_category, item.disuse_detail_reason].filter(Boolean).join(' – ') },
    {
      key: 'aging',
      label: t('qcodeDetail.interlock.aging'),
      on: item.interlock_aging,
      detail: ems ? (item.interlock_aging ? t('qcodeDetail.interlock.flagged') : '') : t('qcodeDetail.interlock.agingDetail', { days: item.aging_days, reason: item.aging_detail_reason }),
    },
    {
      key: 'price',
      label: t('qcodeDetail.interlock.price'),
      on: !hasPrice(item.unit_price_status_code),
      detail: [upStatusLabel(item.unit_price_status_code, language), item.unit_price_status_detail].filter(Boolean).join(' · '),
    },
    { key: 'stop', label: t('qcodeDetail.interlock.stop'), on: item.interlock_stop_po, detail: [item.stop_po_reason_category, item.stop_po_detail_reason].filter(Boolean).join(' – ') },
    {
      key: 'wh2',
      label: t(ems ? 'qcodeDetail.interlock.wh2Ems' : 'qcodeDetail.interlock.wh2'),
      on: item.interlock_transfer,
      detail: item.interlock_transfer
        ? ems
          ? `${item.transfer_qty} ${item.uom}`.trim()
          : t('qcodeDetail.interlock.transferFrom', { qty: item.transfer_qty, uom: item.uom, source: item.transfer_source_dept || 'WH2' })
        : '',
    },
    {
      key: 'repair',
      label: t('qcodeDetail.interlock.repair'),
      on: item.interlock_wait_repair,
      detail: item.interlock_wait_repair ? t('qcodeDetail.interlock.repairAt', { qty: item.wait_repair_qty, uom: item.uom }) : '',
    },
    { key: 'poopt', label: t('qcodeDetail.interlock.poopt'), on: item.interlock_po_opt_target, detail: '' },
    { key: 'qlty', label: t('qcodeDetail.interlock.qlty'), on: item.interlock_qlty_mgt_target, detail: '' },
    { key: 'ci', label: t('qcodeDetail.interlock.ci'), on: item.interlock_ci_flag, detail: item.ci_code ? t('qcodeDetail.interlock.ciCode', { code: item.ci_code }) : '' },
  ];
}

export const InterlocksTab: React.FC<{ item: NexacroItemInfo; anchor: Anchor }> = ({ item, anchor }) => {
  const { language, t } = useLanguage();
  const labels = qcodeStatusLabels(language);
  return (
    <div {...anchor('tab-interlocks')} className={`space-y-2 text-xs ${anchor('tab-interlocks').className}`}>
      {item.hold_reason && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 flex gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" /> {item.hold_reason}
        </div>
      )}
      <table className="w-full">
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {interlockRows(item, language, t).map((r) => {
            const unsourced = item.from_ems_api && (r.key === 'qlty' || r.key === 'ci');
            return (
              <tr key={r.key} {...anchor(r.key)} aria-label={r.label}>
                <td className="py-2 pr-3 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">{r.label}</td>
                <td className="py-2 pr-3">
                  {unsourced ? (
                    <span className="text-slate-500 font-mono dark:text-slate-400">{labels.unsourcedValue}</span>
                  ) : (
                    <span className={`font-bold ${r.on ? 'text-rose-600' : 'text-emerald-700'} dark:text-emerald-400`}>{r.on ? t('qcodeDetail.interlock.active') : t('qcodeDetail.interlock.clear')}</span>
                  )}
                </td>
                <td className="py-2 text-slate-500 dark:text-slate-400">{unsourced ? labels.unsourcedValue : r.detail}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/** The codes of the substitute group, with price, stock and interlocks of each. */
const GroupTable: React.FC<{ code: string; anchor: Anchor }> = ({ code, anchor }) => {
  const { t } = useLanguage();
  const { setActiveView } = useProcurement();
  const { customNames, groupByCode } = useReplenishment();
  const group = groupByCode.get(code);
  if (!group) return null;
  const subs = substitutesFor(code, group);
  return (
    <div {...anchor('group')} className={`space-y-2 p-1 ${anchor('group').className}`}>
      <div className="flex items-center justify-between">
        <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
          <ArrowLeftRight className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" /> {group.name}
          <span className="font-normal text-slate-500 dark:text-slate-400">
            · {group.direction === 'TWO_WAY' ? t('qcodeDetail.group.twoWay') : t('qcodeDetail.group.oneWay', { code: group.primaryCode })}
          </span>
        </div>
        <button type="button" onClick={() => setActiveView('suggestions')} className="text-blue-600 hover:underline font-semibold">
          {t('qcodeDetail.group.manage')}
        </button>
      </div>
      <table className="w-full">
        <thead className={thead}>
          <tr>
            <th className="py-1">{t('qcodeDetail.col.code')}</th>
            <th className="py-1">{t('qcodeDetail.col.name')}</th>
            <th className="py-1 text-right">{t('qcodeDetail.col.price')}</th>
            <th className="py-1 text-right">{t('qcodeDetail.col.avail')}</th>
            <th className="py-1">{t('qcodeDetail.col.interlock')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {group.codes.map((c) => {
            const sub = lookupQCode(c);
            const usable = c === code || subs.includes(c);
            return (
              <tr key={c} className={usable ? '' : 'opacity-50'}>
                <td className="py-1.5 font-mono font-bold">
                  {c}{' '}
                  {c === group.primaryCode && (
                    <span className="text-amber-700 dark:text-amber-400" title={t('qcodeDetail.group.primary')}>
                      ★
                    </span>
                  )}
                </td>
                <td className="py-1.5 truncate max-w-[180px]">{sub ? customNames[c] || sub.description : t('qcodeDetail.group.notInCatalog')}</td>
                <td className="py-1.5 text-right font-mono">{sub ? `$${sub.unit_price_sp.toFixed(2)}` : ''}</td>
                <td className="py-1.5 text-right font-mono">{sub?.available_qty ?? ''}</td>
                <td className="py-1.5">{sub && <InterlockBadges item={sub} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {subs.length === 0 && <p className="text-slate-500 dark:text-slate-400">{t('qcodeDetail.group.nothingReplaces', { code })}</p>}
    </div>
  );
};

export const SubstitutesTab: React.FC<{ item: NexacroItemInfo; anchor: Anchor }> = ({ item, anchor }) => {
  const { t } = useLanguage();
  const { setActiveView } = useProcurement();
  const { groupByCode } = useReplenishment();
  const code = item.item_code;
  const emsLinks = [
    { label: t('qcodeDetail.subs.ci'), code: item.ci_code },
    { label: t('qcodeDetail.subs.eol'), code: item.eol_replacement_code },
    { label: t('qcodeDetail.subs.duplicate'), code: item.duplicate_code },
  ].filter((l) => l.code && l.code !== code);
  return (
    <div className="space-y-4 text-xs" id="qd-tab-substitutes">
      <p className="p-2 rounded-lg bg-violet-50 dark:bg-violet-950/30 text-slate-600 dark:text-slate-300">
        {t('qcodeDetail.subs.intro', { code })}
      </p>
      {groupByCode.has(code) ? (
        <GroupTable code={code} anchor={anchor} />
      ) : (
        <p className="text-slate-500 dark:text-slate-400">
          {t('qcodeDetail.subs.noGroup', { code })}{' '}
          <button type="button" onClick={() => setActiveView('suggestions')} className="text-blue-600 hover:underline font-semibold">
            {t('qcodeDetail.subs.createGroup')}
          </button>
        </p>
      )}
      {emsLinks.length > 0 && (
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500 mb-1 dark:text-slate-400">{t('qcodeDetail.subs.fromEms')}</div>
          {emsLinks.map((l) => (
            <div key={l.label}>
              {l.label}: <span className="font-mono font-bold">{l.code}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const RuleTab: React.FC<{ code: string; anchor: Anchor; onEditRule: (target: RuleTarget) => void }> = ({ code, anchor, onEditRule }) => {
  const { t } = useLanguage();
  const { rulesByCode, teamName } = useReplenishment();
  const codeRules = rulesByCode.get(code) ?? [];
  return (
    <div className="space-y-3 text-xs" id="qd-tab-rule">
      {codeRules.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">{t('qcodeDetail.rule.none')}</p>
      ) : (
        <table className="w-full">
          <thead className={thead}>
            <tr>
              <th className="py-1">{t('qcodeDetail.col.teamProcess')}</th>
              <th className="py-1">{t('qcodeDetail.col.rule')}</th>
              <th className="py-1 text-right">{t('qcodeDetail.col.qty')}</th>
              <th className="py-1">{t('qcodeDetail.col.reason')}</th>
              <th className="py-1">{t('qcodeDetail.col.owner')}</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {codeRules.map((r) => (
              <tr key={r.id} {...anchor(`rule-${r.id}`)} className={`${anchor(`rule-${r.id}`).className} ${r.paused ? 'opacity-50' : ''}`}>
                <td className="py-1.5">
                  <div className="font-semibold">{teamName(r.team)}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">{r.processStep ?? t('qcodeDetail.rule.anyProcess')}</div>
                </td>
                <td className="py-1.5">
                  {describeRule(r, t)}
                  {r.minStock !== undefined && r.minStockMode && r.minStockMode !== 'OWN' && (
                    <span className="text-slate-500 dark:text-slate-400"> ({t(r.minStockMode === 'SHARED' ? 'qcodeDetail.rule.shared' : 'qcodeDetail.rule.pooled')})</span>
                  )}
                  {r.paused && ` · ${t('qcodeDetail.rule.paused')}`}
                </td>
                <td className="py-1.5 text-right font-mono">{r.orderQty}</td>
                <td className="py-1.5">{r.demandType ?? '—'}</td>
                <td className="py-1.5 truncate max-w-[110px]">{r.ownerName}</td>
                <td className="py-1.5 text-right">
                  <button type="button" onClick={() => onEditRule({ ruleIds: [r.id] })} className="text-blue-600 font-semibold hover:underline">
                    {t('qcodeDetail.rule.edit')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => onEditRule({ codes: [code] })} className={buttonClass.secondary}>
        <Repeat className="w-3.5 h-3.5" /> {t(codeRules.length ? 'qcodeDetail.rule.addAnother' : 'qcodeDetail.rule.register')}
      </button>
    </div>
  );
};

export const HistoryTab: React.FC<{ code: string; anchor: Anchor }> = ({ code, anchor }) => {
  const { t } = useLanguage();
  const { setActiveView, requisitions } = useProcurement();
  const history = requisitions.filter((r) => r.itemCode === code).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="text-xs" id="qd-tab-history">
      {history.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">{t('qcodeDetail.history.none', { code })}</p>
      ) : (
        <table className="w-full">
          <thead className={thead}>
            <tr>
              <th className="py-1">{t('qcodeDetail.col.requisition')}</th>
              <th className="py-1">{t('qcodeDetail.col.date')}</th>
              <th className="py-1">{t('qcodeDetail.col.teamProcess')}</th>
              <th className="py-1 text-right">{t('qcodeDetail.col.qty')}</th>
              <th className="py-1">{t('qcodeDetail.col.reason')}</th>
              <th className="py-1">{t('qcodeDetail.col.status')}</th>
              <th className="py-1">{t('qcodeDetail.col.eta')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((r) => (
              <tr key={r.id} {...anchor(`req-${r.code}`)}>
                <td className="py-1.5 font-mono font-bold">{r.code}</td>
                <td className="py-1.5 font-mono">{r.createdAt.slice(0, 10)}</td>
                <td className="py-1.5">
                  {r.department} · {r.processStep ?? '—'}
                </td>
                <td className="py-1.5 text-right font-mono">
                  {r.approvedQuantity ?? r.quantity} {r.unit}
                </td>
                <td className="py-1.5">{r.demandType ?? '—'}</td>
                <td className="py-1.5">{t(statusKey(r.status))}</td>
                <td className="py-1.5 font-mono">{r.eta ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => setActiveView('progress')} className={`${buttonClass.secondary} mt-3`}>
        {t('qcodeDetail.history.openProgress')}
      </button>
    </div>
  );
};
