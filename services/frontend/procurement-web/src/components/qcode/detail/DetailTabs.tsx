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
import type { Anchor } from './useDetailFocus';

type RuleTarget = { codes?: string[]; ruleIds?: string[] };
const thead = 'text-[10px] uppercase text-slate-500 text-left dark:text-slate-400';

/** `key` matches activeInterlocks(), so a clicked interlock label finds its row. */
function interlockRows(item: NexacroItemInfo, language: Parameters<typeof upStatusLabel>[1]) {
  const ems = item.from_ems_api;
  return [
    { key: 'disuse', label: '1. Disuse / EOL', on: item.interlock_disuse, detail: [item.disuse_reason_category, item.disuse_detail_reason].filter(Boolean).join(' – ') },
    { key: 'aging', label: '2. Aging stock', on: item.interlock_aging, detail: ems ? (item.interlock_aging ? 'Flagged' : '') : `${item.aging_days} days · ${item.aging_detail_reason}` },
    {
      key: 'price',
      label: '3. Unit price',
      on: !hasPrice(item.unit_price_status_code),
      detail: [upStatusLabel(item.unit_price_status_code, language), item.unit_price_status_detail].filter(Boolean).join(' · '),
    },
    { key: 'stop', label: '4. Stop PO', on: item.interlock_stop_po, detail: [item.stop_po_reason_category, item.stop_po_detail_reason].filter(Boolean).join(' – ') },
    {
      key: 'wh2',
      label: ems ? '5. Transferable stock' : '5. WH2 transfer',
      on: item.interlock_transfer,
      detail: item.interlock_transfer ? (ems ? `${item.transfer_qty} ${item.uom}`.trim() : `${item.transfer_qty} ${item.uom} from ${item.transfer_source_dept || 'WH2'}`) : '',
    },
    { key: 'repair', label: '7. Wait repair', on: item.interlock_wait_repair, detail: item.interlock_wait_repair ? `${item.wait_repair_qty} ${item.uom} at workshop` : '' },
    { key: 'poopt', label: '8. PO optimisation target', on: item.interlock_po_opt_target, detail: '' },
    { key: 'qlty', label: '9. Quality management target', on: item.interlock_qlty_mgt_target, detail: '' },
    { key: 'ci', label: '10. CI flag', on: item.interlock_ci_flag, detail: item.ci_code ? `CI code ${item.ci_code}` : '' },
  ];
}

export const InterlocksTab: React.FC<{ item: NexacroItemInfo; anchor: Anchor }> = ({ item, anchor }) => {
  const { language } = useLanguage();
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
          {interlockRows(item, language).map((r) => {
            const unsourced = item.from_ems_api && (r.key === 'qlty' || r.key === 'ci');
            return (
              <tr key={r.key} {...anchor(r.key)} aria-label={r.label}>
                <td className="py-2 pr-3 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">{r.label}</td>
                <td className="py-2 pr-3">
                  {unsourced ? (
                    <span className="text-slate-500 font-mono dark:text-slate-400">{labels.unsourcedValue}</span>
                  ) : (
                    <span className={`font-bold ${r.on ? 'text-rose-600' : 'text-emerald-700'} dark:text-emerald-400`}>{r.on ? 'Active' : 'Clear'}</span>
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
            · {group.direction === 'TWO_WAY' ? 'two-way' : `one-way, ${group.primaryCode} replaces the others`}
          </span>
        </div>
        <button type="button" onClick={() => setActiveView('suggestions')} className="text-blue-600 hover:underline font-semibold">
          Manage groups
        </button>
      </div>
      <table className="w-full">
        <thead className={thead}>
          <tr>
            <th className="py-1">Code</th>
            <th className="py-1">Name</th>
            <th className="py-1 text-right">Price</th>
            <th className="py-1 text-right">Avail</th>
            <th className="py-1">Interlock</th>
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
                    <span className="text-amber-700 dark:text-amber-400" title="Primary">
                      ★
                    </span>
                  )}
                </td>
                <td className="py-1.5 truncate max-w-[180px]">{sub ? customNames[c] || sub.description : 'Not in catalog'}</td>
                <td className="py-1.5 text-right font-mono">{sub ? `$${sub.unit_price_sp.toFixed(2)}` : ''}</td>
                <td className="py-1.5 text-right font-mono">{sub?.available_qty ?? ''}</td>
                <td className="py-1.5">{sub && <InterlockBadges item={sub} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {subs.length === 0 && <p className="text-slate-500 dark:text-slate-400">In this one-way group nothing can replace {code}.</p>}
    </div>
  );
};

export const SubstitutesTab: React.FC<{ item: NexacroItemInfo; anchor: Anchor }> = ({ item, anchor }) => {
  const { setActiveView } = useProcurement();
  const { groupByCode } = useReplenishment();
  const code = item.item_code;
  const emsLinks = [
    { label: 'CI substitute', code: item.ci_code },
    { label: 'EOL replacement', code: item.eol_replacement_code },
    { label: 'Duplicate code', code: item.duplicate_code },
  ].filter((l) => l.code && l.code !== code);
  return (
    <div className="space-y-4 text-xs" id="qd-tab-substitutes">
      <p className="p-2 rounded-lg bg-violet-50 dark:bg-violet-950/30 text-slate-600 dark:text-slate-300">
        Substitutes are codes that can be bought instead of <b className="font-mono">{code}</b>: the EMS CI, EOL replacement and duplicate codes, and the codes of its substitute
        group. Until the PO request, a purchase line (Purchase prep › Substitutes) or a requisition (Review › Change code) can switch to one of them.
      </p>
      {groupByCode.has(code) ? (
        <GroupTable code={code} anchor={anchor} />
      ) : (
        <p className="text-slate-500 dark:text-slate-400">
          {code} is not in a substitute group.{' '}
          <button type="button" onClick={() => setActiveView('suggestions')} className="text-blue-600 hover:underline font-semibold">
            Create one in Purchase Suggestions
          </button>
        </p>
      )}
      {emsLinks.length > 0 && (
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500 mb-1 dark:text-slate-400">Mappings from EMS</div>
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
        <p className="text-slate-500 dark:text-slate-400">No rule yet. Register one to get purchase suggestions for this code.</p>
      ) : (
        <table className="w-full">
          <thead className={thead}>
            <tr>
              <th className="py-1">Team / process</th>
              <th className="py-1">Rule</th>
              <th className="py-1 text-right">Qty</th>
              <th className="py-1">Reason</th>
              <th className="py-1">Owner</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {codeRules.map((r) => (
              <tr key={r.id} {...anchor(`rule-${r.id}`)} className={`${anchor(`rule-${r.id}`).className} ${r.paused ? 'opacity-50' : ''}`}>
                <td className="py-1.5">
                  <div className="font-semibold">{teamName(r.team)}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">{r.processStep ?? 'any process'}</div>
                </td>
                <td className="py-1.5">
                  {describeRule(r, t)}
                  {r.minStock !== undefined && r.minStockMode && r.minStockMode !== 'OWN' && (
                    <span className="text-slate-500 dark:text-slate-400"> ({r.minStockMode === 'SHARED' ? 'shared' : 'pooled'})</span>
                  )}
                  {r.paused && ' · paused'}
                </td>
                <td className="py-1.5 text-right font-mono">{r.orderQty}</td>
                <td className="py-1.5">{r.demandType ?? '—'}</td>
                <td className="py-1.5 truncate max-w-[110px]">{r.ownerName}</td>
                <td className="py-1.5 text-right">
                  <button type="button" onClick={() => onEditRule({ ruleIds: [r.id] })} className="text-blue-600 font-semibold hover:underline">
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => onEditRule({ codes: [code] })} className={buttonClass.secondary}>
        <Repeat className="w-3.5 h-3.5" /> {codeRules.length ? 'Add a rule for another team / process' : 'Register rule'}
      </button>
    </div>
  );
};

export const HistoryTab: React.FC<{ code: string; anchor: Anchor }> = ({ code, anchor }) => {
  const { setActiveView, requisitions } = useProcurement();
  const history = requisitions.filter((r) => r.itemCode === code).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="text-xs" id="qd-tab-history">
      {history.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">No requisitions for {code} yet.</p>
      ) : (
        <table className="w-full">
          <thead className={thead}>
            <tr>
              <th className="py-1">Requisition</th>
              <th className="py-1">Date</th>
              <th className="py-1">Team / process</th>
              <th className="py-1 text-right">Qty</th>
              <th className="py-1">Reason</th>
              <th className="py-1">Status</th>
              <th className="py-1">ETA</th>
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
                <td className="py-1.5">{r.status}</td>
                <td className="py-1.5 font-mono">{r.eta ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={() => setActiveView('progress')} className={`${buttonClass.secondary} mt-3`}>
        Open progress tracking
      </button>
    </div>
  );
};
