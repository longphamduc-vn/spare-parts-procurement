import React from 'react';
import { Info } from 'lucide-react';
import { inputClass, labelClass } from '../common/Drawer';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { lookupQCode } from '../../data/nexacroItems';
import { mergeCustomName, type evaluateRule } from '../../utils/replenishment';
import { equipmentOptions, normalizeEmNo } from '../../utils/masterData';
import type { MinStockMode, ReplenishmentRule } from '../../types/replenishment';
import type { RuleForm, SetRuleForm } from './ruleForm';

const CYCLE_PRESETS = [
  { days: 14, label: '2 weeks' },
  { days: 30, label: 'Monthly' },
  { days: 90, label: 'Quarterly' },
];

const URGENCY_LABEL = {
  OVERDUE: 'Overdue',
  OUT_OF_STOCK: 'Out of stock',
  BELOW_MIN: 'Below minimum',
  UPCOMING: 'Upcoming',
} as const;

const MIN_MODES: readonly MinStockMode[] = ['OWN', 'SHARED', 'POOLED'];

const chipClass = (on: boolean) =>
  `px-2 py-1 rounded-md border text-[11px] font-semibold ${on ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700'}`;

/** A labelled form field with an optional hint under it. */
export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div>
    <label className={labelClass}>{label}</label>
    {children}
    {hint && <p className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400">{hint}</p>}
  </div>
);

/** The team's own name for a code; merged into the shared name with " / ". */
export const RuleNameInput: React.FC<{ code: string; id: string; typed: string; onType: (v: string) => void; disabled: boolean }> = ({ code, id, typed, onType, disabled }) => {
  const current = useReplenishment().customNames[code];
  return (
    <div>
      <label className={labelClass} htmlFor={id}>
        {current ? "Your team's name for this code (optional)" : 'Custom name (not set yet)'}
      </label>
      {current && <div className="mb-1 text-slate-600 dark:text-slate-300">Shared name: <b>{current}</b></div>}
      <input
        id={id}
        value={typed}
        onChange={(e) => onType(e.target.value)}
        placeholder={current ? 'Added as "… / your name" if different' : lookupQCode(code)?.description}
        disabled={disabled}
        className={inputClass}
      />
      {typed.trim() && current && <p className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400">Becomes: {mergeCustomName(current, typed)}</p>}
    </div>
  );
};

/** Team and process of a single rule. */
export const RuleScopeSection: React.FC<{ form: RuleForm; set: SetRuleForm }> = ({ form, set }) => {
  const { teamsList } = useProcurement();
  const { teamProcesses } = useMasterData();
  const own = teamProcesses(form.team).map((x) => x.code);
  return (
    <section className="grid grid-cols-2 gap-3">
      <Field label="Team *">
        <select value={form.team} onChange={(e) => set({ team: e.target.value })} className={inputClass} aria-label="Team">
          {teamsList.map((tm) => (
            <option key={tm.id} value={tm.id}>
              {tm.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Process *" hint="One rule per code, team and process">
        <div className="flex flex-wrap gap-1">
          {[...new Set([...own, ...(form.processStep ? [form.processStep] : [])])].map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={form.processStep === p}
              title={own.includes(p) ? undefined : 'Not a process of this team in Settings'}
              onClick={() => set({ processStep: p })}
              className={chipClass(form.processStep === p)}
            >
              {p}
            </button>
          ))}
        </div>
      </Field>
    </section>
  );
};

/** Periodic purchase: cycle, last order and reminder. */
export const PeriodicSection: React.FC<{ form: RuleForm; set: SetRuleForm; leadTime: number | undefined }> = ({ form, set, leadTime }) => (
  <section className="space-y-3">
    <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
      <input type="checkbox" checked={form.periodicOn} onChange={(e) => set({ periodicOn: e.target.checked })} />
      Periodic purchase
    </label>
    {form.periodicOn && (
      <div className="pl-6 space-y-3">
        <Field label="Cycle">
          <div className="flex flex-wrap items-center gap-1.5">
            {CYCLE_PRESETS.map((p) => (
              <button
                key={p.days}
                type="button"
                onClick={() => set({ intervalDays: p.days })}
                className={`px-2.5 py-1 rounded-lg font-semibold border ${
                  form.intervalDays === p.days ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
            <input
              type="number"
              min={1}
              value={form.intervalDays}
              onChange={(e) => set({ intervalDays: Number(e.target.value) })}
              className={`${inputClass} w-20`}
              aria-label="Cycle in days"
            />
            <span className="text-slate-500 dark:text-slate-400">days</span>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Last ordered">
            <input type="date" value={form.lastOrdered} onChange={(e) => set({ lastOrdered: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Remind before (days)" hint={leadTime ? `Lead time of this code: ${leadTime} days` : 'Usually the delivery lead time'}>
            <input type="number" min={0} value={form.remindDays} onChange={(e) => set({ remindDays: Number(e.target.value) })} className={inputClass} />
          </Field>
        </div>
      </div>
    )}
  </section>
);

/** How a minimum relates to other teams; SHARED is taken when another team already owns it. */
const MinModeChoice: React.FC<{ form: RuleForm; set: SetRuleForm; sharedOwner: ReplenishmentRule | undefined }> = ({ form, set, sharedOwner }) => {
  const { t } = useLanguage();
  const { teamName } = useReplenishment();
  return (
    <fieldset className="space-y-1.5">
      <legend className={labelClass}>How this minimum relates to other teams</legend>
      {MIN_MODES.map((m) => {
        const disabled = m === 'SHARED' && Boolean(sharedOwner);
        return (
          <label key={m} className={`flex items-start gap-2 ${disabled ? 'opacity-50' : ''}`}>
            <input type="radio" name="min-mode" checked={form.minMode === m} disabled={disabled} onChange={() => set({ minMode: m })} className="mt-0.5" />
            <span>
              <b>{t(`rules.minMode.${m}`)}</b> – <span className="text-slate-500 dark:text-slate-400">{t(`rules.minModeHint.${m}`)}</span>
              {disabled && sharedOwner && <span className="text-amber-700"> Already owned by {teamName(sharedOwner.team)}.</span>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
};

/** Minimum stock: how it relates to other teams, the minimum and the refill target. */
export const MinStockSection: React.FC<{ form: RuleForm; set: SetRuleForm; sharedOwner: ReplenishmentRule | undefined; inGroup: boolean }> = ({
  form,
  set,
  sharedOwner,
  inGroup,
}) => {
  return (
    <section className="space-y-3">
      <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
        <input type="checkbox" checked={form.minOn} onChange={(e) => set({ minOn: e.target.checked })} />
        Minimum stock
      </label>
      {form.minOn && (
        <div className="pl-6 space-y-3">
          <MinModeChoice form={form} set={set} sharedOwner={sharedOwner} />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={form.minMode === 'POOLED' ? "This team's minimum (share)" : 'Minimum'}
              hint={inGroup ? 'Compared with available stock of the whole group' : 'Compared with available stock (all teams)'}
            >
              <input type="number" min={0} value={form.minStock} onChange={(e) => set({ minStock: Number(e.target.value) })} className={inputClass} aria-label="Minimum" />
            </Field>
            <Field label="Refill up to (target)" hint="Empty = refill to the minimum">
              <input
                type="number"
                min={0}
                value={form.targetStock}
                placeholder={String(form.minStock)}
                onChange={(e) => set({ targetStock: e.target.value === '' ? '' : Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
          </div>
        </div>
      )}
    </section>
  );
};

/** Order quantity, default demand reason, equipment hierarchy, owner and note. */
export const RuleDetailsSection: React.FC<{
  form: RuleForm;
  set: SetRuleForm;
  owners: { id: string; name: string }[];
  /** Set for a single code: warns when the quantity is not a multiple of it. */
  moq: number | null;
}> = ({ form, set, owners, moq }) => {
  const { demandReasons, emNoList } = useProcurement();
  const { emIndex, emNoOptions, lines } = useMasterData();
  const { t } = useLanguage();

  const records = emNoOptions({ process: form.processStep });
  const eqOpts = equipmentOptions(records, { machine: form.machineName || undefined, unit: form.ebomUnit || undefined });
  const modelOptions = [...new Set(lines.flatMap((l) => l.models ?? []))].sort((a, b) => a.localeCompare(b));

  const onEmNoChange = (raw: string) => {
    const val = raw.toUpperCase();
    const rec = val.trim() ? emIndex.get(normalizeEmNo(val)) : undefined;
    if (rec) {
      const lineCfg = lines.find((l) => l.id === rec.line || l.id.endsWith(rec.line));
      set({
        emNo: val,
        machineName: rec.machine || form.machineName,
        ebomUnit: rec.unit || form.ebomUnit,
        ebomAssembly: rec.assembly || form.ebomAssembly,
        modelProduction: form.modelProduction || lineCfg?.models?.join(', ') || '',
      });
    } else {
      set({ emNo: val });
    }
  };

  return (
    <section className="grid grid-cols-2 gap-3">
      <Field label="Order qty per cycle" hint={moq && form.orderQty % moq !== 0 ? `Not a multiple of MOQ ${moq}; suggestions round up` : undefined}>
        <input type="number" min={1} value={form.orderQty} onChange={(e) => set({ orderQty: Number(e.target.value) })} className={inputClass} />
      </Field>
      <Field label="Default demand reason">
        <select value={form.demandType} onChange={(e) => set({ demandType: e.target.value })} className={inputClass}>
          <option value="">Choose when purchasing</option>
          {demandReasons.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code} – {r.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Machine / EM No">
        <input
          list="rule-em-no-list"
          value={form.emNo}
          onChange={(e) => onEmNoChange(e.target.value)}
          placeholder="Optional"
          className={`${inputClass} font-mono`}
        />
        <datalist id="rule-em-no-list">
          {emNoList.slice(0, 500).map((r) => (
            <option key={r.id} value={r.emNo}>
              {r.machine} · {r.line}
            </option>
          ))}
        </datalist>
      </Field>
      <Field label={t('suggestions.hierarchy.modelProduction')}>
        <input
          list="rule-model-list"
          value={form.modelProduction}
          onChange={(e) => set({ modelProduction: e.target.value })}
          placeholder="Optional"
          className={inputClass}
        />
        <datalist id="rule-model-list">
          {modelOptions.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
      <Field label={t('suggestions.hierarchy.machine')}>
        <input
          list="rule-machine-list"
          value={form.machineName}
          onChange={(e) => set({ machineName: e.target.value, ebomUnit: '', ebomAssembly: '' })}
          placeholder="Optional"
          className={inputClass}
        />
        <datalist id="rule-machine-list">
          {eqOpts.machines.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </Field>
      <Field label={t('suggestions.hierarchy.unit')}>
        <input
          list="rule-unit-list"
          value={form.ebomUnit}
          onChange={(e) => set({ ebomUnit: e.target.value, ebomAssembly: '' })}
          placeholder="Optional"
          className={inputClass}
        />
        <datalist id="rule-unit-list">
          {eqOpts.units.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </Field>
      <Field label={t('suggestions.hierarchy.assembly')}>
        <input
          list="rule-assembly-list"
          value={form.ebomAssembly}
          onChange={(e) => set({ ebomAssembly: e.target.value })}
          placeholder="Optional"
          className={inputClass}
        />
        <datalist id="rule-assembly-list">
          {eqOpts.assemblies.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </Field>
      <Field label="Owner">
        <select value={form.ownerId} onChange={(e) => set({ ownerId: e.target.value })} className={inputClass}>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.id} – {o.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="col-span-2">
        <Field label="Note">
          <input value={form.note} onChange={(e) => set({ note: e.target.value })} className={inputClass} placeholder="Optional" />
        </Field>
      </div>
    </section>
  );
};

/** What the rule would suggest now, with the current stock. */
export const RulePreview: React.FC<{ preview: ReturnType<typeof evaluateRule>; code: string }> = ({ preview, code }) => (
  <section className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 space-y-1.5">
    <div className="font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
      <Info className="w-3.5 h-3.5" /> Preview with current stock
    </div>
    {preview ? (
      <>
        <div>
          <strong>{URGENCY_LABEL[preview.urgency]}</strong>
          {preview.daysUntilDue !== undefined &&
            ` · next order ${preview.nextDueAt?.slice(0, 10)} (${preview.daysUntilDue <= 0 ? `${-preview.daysUntilDue} days overdue` : `in ${preview.daysUntilDue} days`})`}
        </div>
        <div>
          Suggest <strong>{preview.suggestedQty}</strong> of {preview.purchaseCode} (≈ ${preview.estimatedCost.toFixed(2)})
          {preview.openQty > 0 && ` · ${preview.openQty} already on open requisitions (all teams)`}
        </div>
        {preview.purchaseCode !== code && (
          <div className="text-amber-700 dark:text-amber-300">
            {code} is blocked; substitute {preview.purchaseCode} would be bought.
          </div>
        )}
        {preview.blocked && <div className="text-rose-600">Stop PO / Disuse: a new purchase will be blocked.</div>}
        {preview.transferQty > 0 && <div className="text-blue-600">WH2 has {preview.transferQty} to transfer; consider that first.</div>}
      </>
    ) : (
      <div className="text-slate-500 dark:text-slate-400">No suggestion right now: stock is above the minimum and no order is due.</div>
    )}
  </section>
);
