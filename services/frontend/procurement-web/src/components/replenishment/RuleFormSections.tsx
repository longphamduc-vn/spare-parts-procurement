import React from 'react';
import { Info } from 'lucide-react';
import { inputClass, labelClass } from '../common/Drawer';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { lookupQCode } from '../../data/nexacroItems';
import { mergeCustomName, type evaluateRule } from '../../utils/replenishment';
import { equipmentOptions } from '../../utils/masterData';
import type { MinStockMode, ReplenishmentRule } from '../../types/replenishment';
import type { RuleForm, SetRuleForm } from './ruleForm';

// Labels: rules.form.cycle<days>
const CYCLE_PRESETS = [14, 30, 90];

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
  const { t } = useLanguage();
  const current = useReplenishment().customNames[code];
  return (
    <div>
      <label className={labelClass} htmlFor={id}>
        {t(current ? 'rules.form.teamName' : 'rules.form.customName')}
      </label>
      {current && <div className="mb-1 text-slate-600 dark:text-slate-300">{t('rules.form.sharedName')} <b>{current}</b></div>}
      <input
        id={id}
        value={typed}
        onChange={(e) => onType(e.target.value)}
        placeholder={current ? t('rules.form.addedAs') : lookupQCode(code)?.description}
        disabled={disabled}
        className={inputClass}
      />
      {typed.trim() && current && <p className="text-[10px] text-slate-500 mt-0.5 dark:text-slate-400">{t('rules.form.becomes', { name: mergeCustomName(current, typed) })}</p>}
    </div>
  );
};

/** Team and process of a single rule. */
export const RuleScopeSection: React.FC<{ form: RuleForm; set: SetRuleForm }> = ({ form, set }) => {
  const { t } = useLanguage();
  const { teamsList } = useProcurement();
  const { teamProcesses } = useMasterData();
  const own = teamProcesses(form.team).map((x) => x.code);
  return (
    <section className="grid grid-cols-2 gap-3">
      <Field label={t('rules.form.teamRequired')}>
        <select value={form.team} onChange={(e) => set({ team: e.target.value })} className={inputClass} aria-label={t('rules.form.team')}>
          {teamsList.map((tm) => (
            <option key={tm.id} value={tm.id}>
              {tm.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('rules.form.processRequired')} hint={t('rules.form.processHint')}>
        <div className="flex flex-wrap gap-1">
          {[...new Set([...own, ...(form.processStep ? [form.processStep] : [])])].map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={form.processStep === p}
              title={own.includes(p) ? undefined : t('rules.form.notTeamProcess')}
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
export const PeriodicSection: React.FC<{ form: RuleForm; set: SetRuleForm; leadTime: number | undefined }> = ({ form, set, leadTime }) => {
  const { t } = useLanguage();
  return (
    <section className="space-y-3">
      <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
        <input type="checkbox" checked={form.periodicOn} onChange={(e) => set({ periodicOn: e.target.checked })} />
        {t('rules.form.periodic')}
      </label>
      {form.periodicOn && (
        <div className="pl-6 space-y-3">
          <Field label={t('rules.form.cycle')}>
            <div className="flex flex-wrap items-center gap-1.5">
              {CYCLE_PRESETS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => set({ intervalDays: days })}
                  className={`px-2.5 py-1 rounded-lg font-semibold border ${
                    form.intervalDays === days ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t(`rules.form.cycle${days}`)}
                </button>
              ))}
              <input
                type="number"
                min={1}
                value={form.intervalDays}
                onChange={(e) => set({ intervalDays: Number(e.target.value) })}
                className={`${inputClass} w-20`}
                aria-label={t('rules.form.cycleDays')}
              />
              <span className="text-slate-500 dark:text-slate-400">{t('rules.form.days')}</span>
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('rules.form.lastOrdered')}>
              <input type="date" value={form.lastOrdered} onChange={(e) => set({ lastOrdered: e.target.value })} className={inputClass} />
            </Field>
            <Field label={t('rules.form.remindBefore')} hint={leadTime ? t('rules.form.leadTimeOf', { n: leadTime }) : t('rules.form.usuallyLeadTime')}>
              <input type="number" min={0} value={form.remindDays} onChange={(e) => set({ remindDays: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>
        </div>
      )}
    </section>
  );
};

/** How a minimum relates to other teams; SHARED is taken when another team already owns it. */
const MinModeChoice: React.FC<{ form: RuleForm; set: SetRuleForm; sharedOwner: ReplenishmentRule | undefined }> = ({ form, set, sharedOwner }) => {
  const { t } = useLanguage();
  const { teamName } = useReplenishment();
  return (
    <fieldset className="space-y-1.5">
      <legend className={labelClass}>{t('rules.form.minRelates')}</legend>
      {MIN_MODES.map((m) => {
        const disabled = m === 'SHARED' && Boolean(sharedOwner);
        return (
          <label key={m} className={`flex items-start gap-2 ${disabled ? 'opacity-50' : ''}`}>
            <input type="radio" name="min-mode" checked={form.minMode === m} disabled={disabled} onChange={() => set({ minMode: m })} className="mt-0.5" />
            <span>
              <b>{t(`rules.minMode.${m}`)}</b> – <span className="text-slate-500 dark:text-slate-400">{t(`rules.minModeHint.${m}`)}</span>
              {disabled && sharedOwner && <span className="text-amber-700"> {t('rules.form.ownedBy', { team: teamName(sharedOwner.team) })}</span>}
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
  const { t } = useLanguage();
  return (
    <section className="space-y-3">
      <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
        <input type="checkbox" checked={form.minOn} onChange={(e) => set({ minOn: e.target.checked })} />
        {t('rules.form.minStock')}
      </label>
      {form.minOn && (
        <div className="pl-6 space-y-3">
          <MinModeChoice form={form} set={set} sharedOwner={sharedOwner} />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={t(form.minMode === 'POOLED' ? 'rules.form.teamShare' : 'rules.form.minimum')}
              hint={t(inGroup ? 'rules.form.vsGroup' : 'rules.form.vsAll')}
            >
              <input type="number" min={0} value={form.minStock} onChange={(e) => set({ minStock: Number(e.target.value) })} className={inputClass} aria-label={t('rules.form.minimum')} />
            </Field>
            <Field label={t('rules.form.refill')} hint={t('rules.form.refillHint')}>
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
  const { demandReasons } = useProcurement();
  const { emNoOptions, lines } = useMasterData();
  const { t } = useLanguage();

  const records = emNoOptions({ process: form.processStep });
  const eqOpts = equipmentOptions(records, { machine: form.machineName || undefined, unit: form.ebomUnit || undefined });
  const modelOptions = [...new Set(lines.flatMap((l) => l.models ?? []))].sort((a, b) => a.localeCompare(b));

  return (
    <section className="grid grid-cols-2 gap-3">
      <Field label={t('rules.form.orderQty')} hint={moq && form.orderQty % moq !== 0 ? t('rules.form.notMoq', { moq }) : undefined}>
        <input type="number" min={1} value={form.orderQty} onChange={(e) => set({ orderQty: Number(e.target.value) })} className={inputClass} />
      </Field>
      <Field label={t('rules.form.defaultReason')}>
        <select value={form.demandType} onChange={(e) => set({ demandType: e.target.value })} className={inputClass}>
          <option value="">{t('rules.form.chooseLater')}</option>
          {demandReasons.map((r) => (
            <option key={r.code} value={r.code}>
              {r.code} – {r.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('suggestions.hierarchy.modelProduction')}>
        <input
          list="rule-model-list"
          value={form.modelProduction}
          onChange={(e) => set({ modelProduction: e.target.value })}
          placeholder={t('rules.form.optional')}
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
          placeholder={t('rules.form.optional')}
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
          placeholder={t('rules.form.optional')}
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
          placeholder={t('rules.form.optional')}
          className={inputClass}
        />
        <datalist id="rule-assembly-list">
          {eqOpts.assemblies.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </Field>
      <Field label={t('rules.form.owner')}>
        <select value={form.ownerId} onChange={(e) => set({ ownerId: e.target.value })} className={inputClass}>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.id} – {o.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="col-span-2">
        <Field label={t('rules.form.note')}>
          <input value={form.note} onChange={(e) => set({ note: e.target.value })} className={inputClass} placeholder={t('rules.form.optional')} />
        </Field>
      </div>
    </section>
  );
};

/** What the rule would suggest now, with the current stock. */
export const RulePreview: React.FC<{ preview: ReturnType<typeof evaluateRule>; code: string }> = ({ preview, code }) => {
  const { t } = useLanguage();
  return (
    <section className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 space-y-1.5">
      <div className="font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
        <Info className="w-3.5 h-3.5" /> {t('rules.form.preview')}
      </div>
      {preview ? (
        <>
          <div>
            <strong>{t(`suggestions.urgency${preview.urgency}`)}</strong>
            {preview.daysUntilDue !== undefined &&
              ` · ${t(preview.daysUntilDue <= 0 ? 'rules.form.nextOverdue' : 'rules.form.nextIn', {
                date: preview.nextDueAt?.slice(0, 10) ?? '',
                n: Math.abs(preview.daysUntilDue),
              })}`}
          </div>
          <div>
            {t('rules.form.suggest', { qty: preview.suggestedQty, code: preview.purchaseCode, cost: preview.estimatedCost.toFixed(2) })}
            {preview.openQty > 0 && ` · ${t('rules.form.openQty', { n: preview.openQty })}`}
          </div>
          {preview.purchaseCode !== code && (
            <div className="text-amber-700 dark:text-amber-300">
              {t('rules.form.blockedSub', { code, sub: preview.purchaseCode })}
            </div>
          )}
          {preview.blocked && <div className="text-rose-600">{t('rules.form.blocked')}</div>}
          {preview.transferQty > 0 && <div className="text-blue-600">{t('rules.form.wh2', { n: preview.transferQty })}</div>}
        </>
      ) : (
        <div className="text-slate-500 dark:text-slate-400">{t('rules.form.noSuggestion')}</div>
      )}
    </section>
  );
};
