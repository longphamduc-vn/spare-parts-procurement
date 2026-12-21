import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, ExternalLink, Factory, FileText, Package, Replace, Wrench } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass, labelClass } from '../common/Drawer';
import { SubstitutePicker } from '../qcode/SubstitutePicker';
import { InterlockBadges, describeRule } from '../qcode/ItemBadges';
import { upStatusLabel } from '../../utils/qcodeStatusLabels';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { EquipmentChoice, equipmentOptions, isAnyProcess, matchingEquipment, normalizeEmNo } from '../../utils/masterData';
import type { Priority } from '../../types/requisition';
import type { LineRunningStatus, PurchasePrepItem } from '../../types/replenishment';
import { evaluateMathExpression } from '../../utils/mathEvaluator';
import { LineIssue, PrepField, linesOf } from '../../utils/purchasePrep';
import { PurchaseReasonPicker, WhyNewAndReference } from './PurchaseReasonFields';

type T = ReturnType<typeof useLanguage>['t'];

/** The text of a line check in the user's language (the English message when it has no key). */
export const useIssueText = () => {
  const { t } = useLanguage();
  return (i: { message: string; key?: string; vars?: Record<string, string | number> }) => (i.key ? t(i.key, i.message, i.vars) : i.message);
};

export const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const RUNNING: readonly LineRunningStatus[] = ['NORMAL', 'DEGRADED', 'STALLED'];

export const chip = (on: boolean) =>
  `px-2 py-1 rounded-md text-[11px] font-semibold border ${
    on
      ? 'bg-blue-600 text-white border-blue-600'
      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
  }`;

const Section: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  title,
  icon,
  children,
  className = '',
}) => (
  <section className={`p-3 rounded-xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 ${className}`}>
    <h5 className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
      {icon}
      {title}
    </h5>
    {children}
  </section>
);

export const processChipLabel = (p: string, t: T) => (isAnyProcess(p) ? t('purchasePrep.anyProcess') : p);

/**
 * Process chips from Settings: the processes the team handles. With `allowed`
 * (a requestor) only those are offered: the requestor's own process and "Any process".
 * A value outside the offered list (older line, other team) stays visible and is flagged.
 */
export const ProcessPicker: React.FC<{
  team?: string;
  value?: string;
  onChange: (process: string | undefined) => void;
  /** Allow clearing the selection by clicking the active chip. */
  toggle?: boolean;
  /** Processes the user may choose (see requestableProcesses); undefined = the team's processes. */
  allowed?: readonly string[];
}> = ({ team, value, onChange, toggle, allowed }) => {
  const { teamProcesses } = useMasterData();
  const { t } = useLanguage();
  const ofTeam = teamProcesses(team).map((p) => p.code);
  const options = allowed ? [...allowed] : ofTeam;
  const all = value && !options.includes(value) ? [...options, value] : options;
  const problem = (p: string) => {
    if (allowed && !allowed.includes(p)) return t('purchasePrep.onlyOwnProcess');
    if (!isAnyProcess(p) && !ofTeam.includes(p)) return t('purchasePrep.notTeamProcess');
    return undefined;
  };
  return (
    <div className="flex flex-wrap gap-1">
      {all.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={value === p}
          title={problem(p) ?? (isAnyProcess(p) ? t('purchasePrep.anyProcessTip') : undefined)}
          onClick={() => onChange(toggle && value === p ? undefined : p)}
          className={`${chip(value === p)} ${problem(p) ? 'line-through' : ''}`}
        >
          {processChipLabel(p, t)}
        </button>
      ))}
    </div>
  );
};

type EquipmentPatch = { emNo?: string; machineName?: string; ebomUnit?: string; ebomAssembly?: string };

/**
 * Machine › Unit › Assembly from the EM No master, narrowed to the process and lines.
 * A part is often used on many machines and the requisition cannot list them all, so
 * the line records the first matching machine (first selected line first) and its EM No.
 */
export const EquipmentPicker: React.FC<{
  idPrefix: string;
  process?: string;
  lines: readonly string[];
  machine?: string;
  unit?: string;
  assembly?: string;
  onChange: (patch: EquipmentPatch) => void;
}> = ({ idPrefix, process, lines, machine, unit, assembly, onChange }) => {
  const { emNoOptions } = useMasterData();
  const { t } = useLanguage();
  const records = useMemo(() => emNoOptions({ process, lines }), [emNoOptions, process, lines]);
  const opts = equipmentOptions(records, { machine, unit });
  const matches = matchingEquipment(records, { machine, unit, assembly }, lines);

  // The line always records one EM No and its own machine / unit / assembly: the first match.
  const pick = (next: EquipmentChoice) => {
    const first = matchingEquipment(records, next, lines)[0];
    onChange(
      first
        ? { emNo: first.emNo, machineName: first.machine, ebomUnit: first.unit || undefined, ebomAssembly: first.assembly || undefined }
        : { emNo: undefined, machineName: next.machine, ebomUnit: next.unit, ebomAssembly: next.assembly },
    );
  };
  const withValue = (list: string[], v?: string) => (v && !list.includes(v) ? [...list, v] : list);
  const usedLines = [...new Set(matches.map((m) => m.line))];

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-machine`}>{t('purchasePrep.field.machine')}</label>
          <select id={`${idPrefix}-machine`} value={machine ?? ''} onChange={(e) => pick({ machine: e.target.value || undefined })} className={inputClass}>
            <option value="">{opts.machines.length ? t('purchasePrep.choose') : t('purchasePrep.noneOnLines')}</option>
            {withValue(opts.machines, machine).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-unit`}>{t('purchasePrep.field.unit')}</label>
          <select id={`${idPrefix}-unit`} value={unit ?? ''} disabled={!machine} onChange={(e) => pick({ machine, unit: e.target.value || undefined })} className={inputClass}>
            <option value="">—</option>
            {withValue(opts.units, unit).map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-assembly`}>{t('purchasePrep.field.assembly')}</label>
          <select id={`${idPrefix}-assembly`} value={assembly ?? ''} disabled={!unit} onChange={(e) => pick({ machine, unit, assembly: e.target.value || undefined })} className={inputClass}>
            <option value="">—</option>
            {withValue(opts.assemblies, assembly).map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
      </div>
      {matches.length > 1 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {t('purchasePrep.onMachines', { count: matches.length, lines: usedLines.join(', '), emNo: matches[0].emNo, line: matches[0].line })}
        </p>
      )}
      {machine && matches.length === 0 && records.length > 0 && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">{t('purchasePrep.machineNotOnLines', { machine })}</p>
      )}
    </div>
  );
};

/**
 * EM No from the EM No master (Settings), narrowed to the chosen process and lines.
 * An EM No is only an equipment number; machine / unit / assembly are shown from the master.
 */
export const EmNoPicker: React.FC<{
  idPrefix: string;
  emNo?: string;
  process?: string;
  lines: readonly string[];
  onChange: (patch: { emNo?: string; machineName?: string; ebomUnit?: string; ebomAssembly?: string; processStep?: string; machineLines?: string[] }) => void;
  invalid?: boolean;
}> = ({ idPrefix, emNo, process, lines, onChange, invalid }) => {
  const { emNoOptions, emIndex } = useMasterData();
  const { t } = useLanguage();
  const options = useMemo(() => emNoOptions({ process, lines }), [emNoOptions, process, lines]);
  const rec = emNo ? emIndex.get(normalizeEmNo(emNo)) : undefined;

  const pick = (raw: string) => {
    const value = raw.toUpperCase().trim();
    const match = value ? emIndex.get(value) : undefined;
    if (!match) {
      onChange({ emNo: value || undefined, machineName: undefined, ebomUnit: undefined, ebomAssembly: undefined });
      return;
    }
    onChange({
      emNo: match.emNo,
      machineName: match.machine,
      ebomUnit: match.unit || undefined,
      ebomAssembly: match.assembly || undefined,
      // Fill process and line from the EM No when they are still empty.
      ...(process ? {} : { processStep: match.process }),
      ...(lines.length ? {} : { machineLines: [match.line] }),
    });
  };

  return (
    <div className="space-y-1">
      <label className={labelClass} htmlFor={`${idPrefix}-emno`}>{t('purchasePrep.field.emNo')}</label>
      <input
        id={`${idPrefix}-emno`}
        list={`${idPrefix}-emno-list`}
        value={emNo ?? ''}
        onChange={(e) => pick(e.target.value)}
        placeholder={options.length ? t('purchasePrep.emNoOptions', { count: options.length }) : t('purchasePrep.emNoNone')}
        aria-invalid={invalid || undefined}
        className={`${inputClass} font-mono${invalid ? ' border-rose-500 dark:border-rose-500 ring-1 ring-rose-400' : ''}`}
      />
      <datalist id={`${idPrefix}-emno-list`}>
        {options.slice(0, 500).map((r) => (
          <option key={r.id} value={r.emNo}>
            {r.line} · {r.process} · {r.machine} · {r.unit} · {r.assembly}
          </option>
        ))}
      </datalist>
      {rec ? (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {rec.line} · {rec.process} · <b className="text-slate-700 dark:text-slate-200">{rec.machine}</b>
          {rec.unit && ` › ${rec.unit}`}
          {rec.assembly && ` › ${rec.assembly}`}
        </div>
      ) : (
        emNo && !invalid && <div className="text-[11px] text-amber-700 dark:text-amber-400">{t('purchasePrep.emNoNotInMaster')}</div>
      )}
    </div>
  );
};

/** Line chips; `options` are the lines allowed by Settings for the team and process. */
export const LinePicker: React.FC<{ value: string[]; options: readonly string[]; onChange: (lines: string[]) => void }> = ({ value, options, onChange }) => {
  const { t } = useLanguage();
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1">
        {all.map((l) => {
          const on = value.includes(l);
          const allowed = options.includes(l);
          return (
            <button
              key={l}
              type="button"
              aria-pressed={on}
              title={allowed ? undefined : t('purchasePrep.lineNotAllowed')}
              onClick={() => onChange(on ? value.filter((x) => x !== l) : [...value, l])}
              className={`${chip(on)} ${allowed ? '' : 'line-through'}`}
            >
              {l.replace('Line ', '')}
            </button>
          );
        })}
        {all.length === 0 && <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('purchasePrep.noLineRuns')}</span>}
      </div>
      <div className="flex gap-3 text-[10px]">
        <button type="button" onClick={() => onChange([...options])} className="text-blue-600 hover:underline">
          {t('purchasePrep.allLines')}
        </button>
        <button type="button" onClick={() => onChange([])} className="text-slate-500 hover:underline dark:text-slate-400">
          {t('purchasePrep.clearLines')}
        </button>
        <span className="text-slate-500 dark:text-slate-400">{t('purchasePrep.linesSelected', { count: value.length })}</span>
      </div>
    </div>
  );
};

/** Element id suffix of each field, to focus it from an issue list. */
export const FIELD_ANCHOR: Record<PrepField, string> = {
  item: 'part',
  team: 'team',
  quantity: 'qty',
  demandType: 'reason',
  purchaseReason: 'preason',
  whyNew: 'whynew',
  reference: 'ref',
  urgent: 'urgent-reason',
  processStep: 'process',
  lines: 'lines',
  emNo: 'emno',
  problemDescription: 'problem',
  currentSituation: 'situation',
  usage: 'ustart',
  neededBy: 'needed',
  spq: 'spq',
  substitute: 'subtype',
};

/** Move focus to the field of an issue on an expanded cart line. */
export function focusField(lineId: string, field: PrepField | undefined): void {
  if (!field) return;
  const el = document.getElementById(`line-${lineId}-${FIELD_ANCHOR[field]}`);
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el?.focus();
}

/** Messages under a field: errors in red, warnings in amber. */
export const FieldIssues: React.FC<{ issues: readonly LineIssue[] }> = ({ issues }) => {
  const text = useIssueText();
  return issues.length ? (
    <ul className="mt-0.5 space-y-0.5 text-[11px]">
      {issues.map((i) => (
        <li key={i.message} className={`flex items-start gap-1 ${i.level === 'BLOCK' ? 'text-rose-600 font-semibold' : 'text-amber-700 dark:text-amber-300'}`}>
          <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> {text(i)}
        </li>
      ))}
    </ul>
  ) : null;
};

interface Props {
  line: PurchasePrepItem;
  item: NexacroItemInfo;
  onChange: (patch: Partial<PurchasePrepItem>) => void;
  /** Validation result of the line (checkLine), shown next to each field. */
  issues?: readonly LineIssue[];
  /** Processes the user may register for (requestor: own process + any); undefined = no limit. */
  allowedProcesses?: readonly string[];
}

/** Full registration details of one cart line (shown when the row is expanded). */
export const CartLineDetail: React.FC<Props> = ({ line, item, onChange, issues = [], allowedProcesses }) => {
  const { demandReasons } = useProcurement();
  const { teamLines } = useMasterData();
  const { ruleById, leadTimeFor, openReqsByCode, teamName } = useReplenishment();
  const { t } = useLanguage();
  // Element ids use the line id: the same code can be on several lines.

  const [formula, setFormula] = useState(line.quantityFormula ?? '');
  const formulaValue = formula.trim() ? evaluateMathExpression(formula) : null;

  const id = `line-${line.id}`;
  const rule = line.ruleId ? ruleById.get(line.ruleId) : undefined;
  const leadTime = leadTimeFor(line.itemCode);
  const openReqs = openReqsByCode.get(line.itemCode) ?? [];
  const lines = linesOf(line);
  const of = (f: PrepField) => issues.filter((i) => i.field === f);
  const invalid = (f: PrepField) => of(f).some((i) => i.level === 'BLOCK');
  const err = (f: PrepField) => (invalid(f) ? ' border-rose-500 dark:border-rose-500 ring-1 ring-rose-400' : '');
  // Placeholder from the chosen purchase reason, else the general one.
  const reasonHint = (key: 'need' | 'ifNot', fallback: string) =>
    line.purchaseReason ? t(`purchaseReason.reasons.${line.purchaseReason}.${key}`) : t(`purchaseReason.field.${fallback}`);

  return (
    <div className="p-3 grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs bg-slate-50/80 dark:bg-slate-950/60">
      {/* A. Part information */}
      <Section title={t('purchasePrep.section.part')} icon={<Package className="w-3.5 h-3.5 text-blue-500" />}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.makerGroup')}</dt>
          <dd className="truncate" title={`${item.maker} · ${item.catalog_group}`}>{item.maker} · {item.catalog_group}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.vendor')}</dt>
          <dd className="truncate" title={item.vendor_name}>{item.vendor_name}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.price')}</dt>
          <dd className="font-mono">${item.unit_price_sp.toFixed(2)} / ${item.unit_price_spr.toFixed(2)} · {upStatusLabel(item.unit_price_status_code)}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.stock')}</dt>
          <dd className="font-mono">{t('purchasePrep.info.stockValue', { avail: item.available_qty, onhand: item.onhand_qty, uom: item.uom, alloc: item.allocated_qty })}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.wh2')}</dt>
          <dd className="font-mono">{item.transfer_qty} / {item.wait_repair_qty}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.moqLeadTime')}</dt>
          <dd className="font-mono">{item.min_order_qty || 1} {item.uom} · {leadTime !== undefined ? `${leadTime}d` : t('purchasePrep.info.leadTimeNotSet')}</dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.source')}</dt>
          <dd className="truncate" title={rule ? describeRule(rule) : undefined}>
            {t(`purchasePrep.source.${line.source}`)}
            {line.ruleCode && ` · ${t('purchasePrep.info.insteadOf', { code: line.ruleCode })}`}
            {rule && ` · ${describeRule(rule)}`}
          </dd>
          <dt className="text-slate-500 dark:text-slate-400">{t('purchasePrep.info.openReqs')}</dt>
          <dd title={openReqs.map((r) => `${r.code} · ${r.department} · ${r.processStep ?? ''} · ${r.status}`).join(' | ')}>
            {openReqs.length
              ? t('purchasePrep.info.openReqsValue', {
                  count: openReqs.length,
                  team: openReqs.filter((r) => r.team === line.team || r.department === teamName(line.team)).length,
                })
              : '—'}
          </dd>
        </dl>
        <InterlockBadges item={item} max={6} />
        {item.hold_reason && <p className="text-amber-700 dark:text-amber-300">{item.hold_reason}</p>}
        {item.fdm_url && (
          <a href={item.fdm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline">
            <ExternalLink className="w-3 h-3" /> {t('purchasePrep.info.cadDrawing')}
          </a>
        )}
      </Section>

      {/* B. Where it is used */}
      <Section title={t('purchasePrep.section.where')} icon={<Factory className="w-3.5 h-3.5 text-indigo-500" />}>
        <FieldIssues issues={of('team')} />
        <div id={`${id}-process`} tabIndex={-1} aria-invalid={invalid('processStep')} className="outline-none">
          <span className={labelClass}>{t('purchasePrep.field.processOfTeam', { team: teamName(line.team) })}</span>
          <ProcessPicker team={line.team} value={line.processStep} allowed={allowedProcesses} onChange={(p) => onChange({ processStep: p })} />
          <FieldIssues issues={of('processStep')} />
        </div>
        <div id={`${id}-lines`} tabIndex={-1} aria-invalid={invalid('lines')} className="outline-none">
          <span className={labelClass}>{t('purchasePrep.field.lines')} *</span>
          <LinePicker
            options={teamLines(line.team, line.processStep).map((l) => l.id)}
            value={lines}
            onChange={(v) => onChange({ machineLines: v, machineLine: undefined })}
          />
          <FieldIssues issues={of('lines')} />
        </div>
        <EquipmentPicker
          idPrefix={id}
          process={line.processStep}
          lines={lines}
          machine={line.machineName}
          unit={line.ebomUnit}
          assembly={line.ebomAssembly}
          onChange={onChange}
        />
        <div>
          <EmNoPicker idPrefix={id} emNo={line.emNo} process={line.processStep} lines={lines} onChange={onChange} invalid={invalid('emNo')} />
          <FieldIssues issues={of('emNo')} />
        </div>
      </Section>

      {/* C. Reason and schedule */}
      <Section title={t('purchasePrep.section.schedule')} icon={<FileText className="w-3.5 h-3.5 text-rose-500" />}>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass} htmlFor={`${id}-reason`}>{t('purchasePrep.field.demandReason')} *</label>
            <select
              id={`${id}-reason`} aria-invalid={invalid('demandType') || undefined}
              value={line.demandType ?? ''}
              onChange={(e) => {
                const r = demandReasons.find((x) => x.code === e.target.value);
                // The purchase reason sets the priority; the demand type only when no reason is chosen.
                onChange({ demandType: e.target.value || undefined, priority: line.purchaseReason ? line.priority : r?.priority ?? line.priority });
              }}
              className={`${inputClass}${err('demandType')}`}
            >
              <option value="">{t('purchasePrep.choose')}</option>
              {demandReasons.map((r) => (
                <option key={r.code} value={r.code}>{r.code} – {r.label}</option>
              ))}
            </select>
            <FieldIssues issues={of('demandType')} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-priority`}>{t('purchasePrep.field.priority')}</label>
            <select id={`${id}-priority`} value={line.priority ?? ''} onChange={(e) => onChange({ priority: (e.target.value || undefined) as Priority | undefined })} className={inputClass}>
              <option value="">—</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <input type="checkbox" aria-label={t('purchasePrep.urgentAria')} checked={Boolean(line.urgent)} onChange={(e) => onChange({ urgent: e.target.checked || undefined })} />
              {t('purchasePrep.urgent')}
            </label>
            {line.urgent && (
              <input
                id={`${id}-urgent-reason`}
                aria-label={t('purchasePrep.urgentReasonAria')}
                aria-invalid={invalid('urgent') || undefined}
                value={line.urgentReason ?? ''}
                onChange={(e) => onChange({ urgentReason: e.target.value || undefined })}
                placeholder={t('purchasePrep.urgentPlaceholder')}
                className={`${inputClass} flex-1${err('urgent')}`}
              />
            )}
            <FieldIssues issues={of('urgent')} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-ustart`}>{t('purchasePrep.field.usageStart')} *</label>
            <input id={`${id}-ustart`} aria-invalid={invalid('usage') || undefined} type="date" value={line.usageStart ?? ''} onChange={(e) => onChange({ usageStart: e.target.value || undefined })} className={`${inputClass}${err('usage')}`} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-uend`}>{t('purchasePrep.field.usageEnd')} *</label>
            <input id={`${id}-uend`} aria-invalid={invalid('usage') || undefined} type="date" min={line.usageStart} value={line.usageEnd ?? ''} onChange={(e) => onChange({ usageEnd: e.target.value || undefined })} className={`${inputClass}${err('usage')}`} />
            <FieldIssues issues={of('usage')} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-needed`}>{t('purchasePrep.field.neededBy')}</label>
            <input id={`${id}-needed`} aria-invalid={invalid('neededBy') || undefined} type="date" value={line.neededBy ?? ''} onChange={(e) => onChange({ neededBy: e.target.value || undefined })} className={`${inputClass}${err('neededBy')}`} />
            <FieldIssues issues={of('neededBy')} />
          </div>
        </div>
      </Section>

      {/* D. Problem and line situation */}
      <Section title={t('purchaseReason.section')} icon={<Wrench className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />} className="lg:col-span-1">
        <PurchaseReasonPicker idPrefix={id} line={line} onChange={onChange} issuesOf={of} />
        <div>
          <label className={labelClass} htmlFor={`${id}-problem`}>{t('purchaseReason.field.need')} *</label>
          <textarea id={`${id}-problem`} placeholder={reasonHint('need', 'needPlaceholder')} aria-invalid={invalid('problemDescription') || undefined} rows={3} value={line.problemDescription ?? ''} onChange={(e) => onChange({ problemDescription: e.target.value || undefined })} className={`${inputClass}${err('problemDescription')} resize-y`} />
            <FieldIssues issues={of('problemDescription')} />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${id}-situation`}>{t('purchaseReason.field.ifNot')} *</label>
          <textarea id={`${id}-situation`} placeholder={reasonHint('ifNot', 'ifNotPlaceholder')} aria-invalid={invalid('currentSituation') || undefined} rows={3} value={line.currentSituation ?? ''} onChange={(e) => onChange({ currentSituation: e.target.value || undefined })} className={`${inputClass}${err('currentSituation')} resize-y`} />
            <FieldIssues issues={of('currentSituation')} />
        </div>
        <div className="flex items-end gap-3 flex-wrap">
          <div>
            <span className={labelClass}>{t('purchasePrep.field.lineRunning')}</span>
            <div className="flex gap-1">
              {RUNNING.map((r) => (
                <button key={r} type="button" aria-pressed={line.lineRunningStatus === r} onClick={() => onChange({ lineRunningStatus: r })} className={chip(line.lineRunningStatus === r)}>
                  {t(`purchasePrep.running.${r}`)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-buffer`}>{t('purchasePrep.field.buffer')}</label>
            <input
              id={`${id}-buffer`} aria-invalid={invalid('currentSituation') || undefined}
              type="number"
              min={0}
              value={line.bufferQuantityOnLine ?? ''}
              onChange={(e) => onChange({ bufferQuantityOnLine: e.target.value === '' ? undefined : Number(e.target.value) })}
              className={`${inputClass}${err('currentSituation')} w-20`}
            />
          </div>
        </div>
        <WhyNewAndReference idPrefix={id} line={line} onChange={onChange} issuesOf={of} />
      </Section>

      {/* E. Quantity */}
      <Section title={t('purchasePrep.section.quantity')} icon={<Calculator className="w-3.5 h-3.5 text-blue-500" />}>
        <div>
          <label className={labelClass} htmlFor={`${id}-formula`}>{t('purchasePrep.field.formula')}</label>
          <div className="flex items-center gap-1.5">
            <input
              id={`${id}-formula`}
              value={formula}
              onChange={(e) => setFormula(e.target.value)}
              onBlur={() => onChange({ quantityFormula: formula.trim() || undefined })}
              placeholder={t('purchasePrep.formulaPlaceholder')}
              className={`${inputClass} font-mono`}
            />
            <span className="font-mono whitespace-nowrap">= {formulaValue ?? '?'}</span>
            <button
              type="button"
              disabled={!formulaValue || formulaValue <= 0}
              onClick={() => onChange({ quantity: Math.ceil(formulaValue!), quantityFormula: formula.trim() })}
              className="px-2 py-1 rounded-md bg-blue-600 text-white font-bold disabled:opacity-40"
            >
              {t('purchasePrep.useFormula')}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className={labelClass} htmlFor={`${id}-qty`}>{t('purchasePrep.field.qty')}</label>
            <input id={`${id}-qty`} aria-invalid={invalid('quantity') || undefined} type="number" min={1} value={line.quantity} onChange={(e) => onChange({ quantity: Number(e.target.value) })} className={`${inputClass}${err('quantity')} font-mono`} />
            <FieldIssues issues={of('quantity')} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-moq`}>MOQ</label>
            <input id={`${id}-moq`} disabled value={item.min_order_qty || 1} title={t('purchasePrep.fromEms')} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${id}-spq`}>SPQ</label>
            <input id={`${id}-spq`} aria-invalid={invalid('spq') || undefined} type="number" min={0} value={line.spq ?? ''} onChange={(e) => onChange({ spq: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${inputClass}${err('spq')} font-mono`} />
            <FieldIssues issues={of('spq')} />
          </div>
        </div>
        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex justify-between font-mono">
          <span>
            {line.quantity} × ${item.unit_price_sp.toFixed(2)}
          </span>
          <b>${(line.quantity * item.unit_price_sp).toFixed(2)} USD</b>
        </div>
        {rule?.minStock !== undefined && (
          <p className="text-slate-500 dark:text-slate-400">
            {rule.periodic
              ? t('purchasePrep.safetyStockPeriodic', { qty: rule.minStock, uom: item.uom, days: rule.periodic.intervalDays })
              : t('purchasePrep.safetyStock', { qty: rule.minStock, uom: item.uom })}
          </p>
        )}
      </Section>

      {/* F. Substitutes: only the codes that can be bought instead (names are set in Q-Code lookup) */}
      <Section title={t('purchasePrep.section.substitutes')} icon={<Replace className="w-3.5 h-3.5 text-violet-500" />}>
        <SubstitutePicker
          idPrefix={id}
          suggestionsOnly
          code={line.itemCode}
          replacedCode={line.substituteCode}
          relation={line.substituteType}
          reason={line.substituteReason}
          onSwitch={(code, relation) =>
            onChange({
              itemCode: code,
              // Keep the code first chosen when switching again.
              substituteCode: line.substituteCode || line.itemCode,
              substituteType: relation,
              substituteReason: undefined,
            })
          }
          onRevert={() => onChange({ itemCode: line.substituteCode!, substituteCode: undefined, substituteType: undefined, substituteReason: undefined })}
        />
        <FieldIssues issues={of('substitute')} />
      </Section>
    </div>
  );
};
