import React, { useMemo, useReducer, useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { AlertTriangle, Repeat, Trash2 } from 'lucide-react';
import { Drawer, buttonClass } from '../common/Drawer';
import { ComponentThumbnail } from '../qcode/ItemThumbnail';
import { describeRule } from '../qcode/ItemBadges';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode } from '../../data/nexacroItems';
import type { ReplenishmentRule } from '../../types/replenishment';
import { evaluateRule, mergeCustomName, ruleConflicts } from '../../utils/replenishment';
import { substitutesFor } from '../../utils/substitutes';
import { initialRuleForm, ruleFormErrors, ruleFormReducer } from './ruleForm';
import { MinStockSection, PeriodicSection, RuleDetailsSection, RuleNameInput, RulePreview, RuleScopeSection } from './RuleFormSections';

interface RuleDrawerProps {
  /** New rule(s) for these codes. */
  codes?: string[];
  /** Existing rule(s) to edit; several ids get the same settings (team / process are kept). */
  ruleIds?: string[];
  onClose: () => void;
}

export const RuleDrawer: React.FC<RuleDrawerProps> = ({ codes: newCodes = [], ruleIds = [], onClose }) => {
  const { currentUser, currentTeam, currentProcess, personnelList } = useProcurement();
  const { t } = useLanguage();
  const { rules, ruleById, rulesByCode, upsertRules, removeRules, suggestionContext, groupByCode, getDisplayName, leadTimeFor, customNames, setCustomName, teamName } =
    useReplenishment();
  const notify = useToast();
  const canEdit = usePermissions().editRules;

  const editing = ruleIds.map((id) => ruleById.get(id)).filter((r): r is ReplenishmentRule => Boolean(r));
  const isEdit = editing.length > 0;
  const codes = isEdit ? [...new Set(editing.map((r) => r.itemCode))] : newCodes;
  const base = editing[0];
  const singleCode = codes.length === 1 ? codes[0] : null;
  const singleRule = editing.length === 1 ? base : undefined;
  const item = singleCode ? lookupQCode(singleCode) : null;
  const moq = item?.min_order_qty || 1;
  const leadTime = singleCode ? leadTimeFor(singleCode) : undefined;

  const [form, set] = useReducer(ruleFormReducer, undefined, () =>
    initialRuleForm(base, { team: currentTeam, processStep: currentProcess, ownerId: currentUser.employeeId, moq, leadTime }),
  );
  // Team's own name for the code; merged into the shared name with " / ".
  const [names, setNames] = useState<Record<string, string>>({});

  const owners = useMemo(() => {
    const list = personnelList.filter((p) => p.isActive).map((p) => ({ id: p.employeeId, name: p.name }));
    if (!list.some((p) => p.id === currentUser.employeeId)) list.unshift({ id: currentUser.employeeId, name: currentUser.name });
    return list;
  }, [personnelList, currentUser]);

  const buildRule = (code: string, prev?: ReplenishmentRule): ReplenishmentRule => {
    const now = new Date().toISOString();
    const owner = owners.find((o) => o.id === form.ownerId);
    const keepScope = editing.length > 1 && prev;
    return {
      id: prev?.id ?? newId('rule'),
      itemCode: code,
      team: keepScope ? prev.team : form.team,
      processStep: keepScope ? prev.processStep : form.processStep,
      periodic: form.periodicOn
        ? { intervalDays: form.intervalDays, lastOrderedAt: new Date(`${form.lastOrdered}T00:00:00Z`).toISOString(), remindDays: form.remindDays }
        : undefined,
      minStock: form.minOn ? form.minStock : undefined,
      minStockMode: form.minOn ? form.minMode : undefined,
      targetStock: form.minOn && form.targetStock !== '' ? form.targetStock : undefined,
      orderQty: form.orderQty,
      demandType: form.demandType || undefined,
      modelProduction: form.modelProduction.trim() || undefined,
      machineName: form.machineName.trim() || undefined,
      ebomUnit: form.ebomUnit.trim() || undefined,
      ebomAssembly: form.ebomAssembly.trim() || undefined,
      ownerId: form.ownerId,
      ownerName: owner?.name ?? form.ownerId,
      note: form.note.trim() || undefined,
      paused: prev?.paused,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      createdBy: prev?.createdBy ?? currentUser.employeeId,
      createdByName: prev?.createdByName ?? currentUser.name,
      updatedBy: currentUser.employeeId,
      updatedByName: currentUser.name,
    };
  };

  const drafts = isEdit ? editing.map((r) => buildRule(r.itemCode, r)) : codes.map((c) => buildRule(c));

  const errors = ruleFormErrors(form, canEdit);
  if (drafts.some((d) => !d.processStep)) errors.push(t('rules.drawer.chooseProcess'));
  const others = rules.filter((r) => !ruleIds.includes(r.id));
  for (const d of drafts) {
    for (const problem of ruleConflicts(d, others)) errors.push(codes.length > 1 ? `${d.itemCode}: ${problem}` : problem);
  }

  const preview = useMemo(() => {
    if (!singleCode || drafts.length !== 1 || errors.length) return null;
    // Preview what the rule would do if active, even when it is currently paused or snoozed.
    const draft = { ...drafts[0], paused: false };
    return evaluateRule(draft, { ...suggestionContext, rules: [...others, draft], snoozedUntil: {} });
    // drafts is rebuilt from the form state on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleCode, suggestionContext, form, errors.length]);

  const group = singleCode ? groupByCode.get(singleCode) : undefined;
  const substitutes = singleCode ? substitutesFor(singleCode, group) : [];
  const siblingRules = singleCode ? (rulesByCode.get(singleCode) ?? []).filter((r) => !ruleIds.includes(r.id)) : [];
  const sharedOwner = singleCode
    ? others.find((r) => r.itemCode === singleCode && r.minStock !== undefined && r.minStockMode === 'SHARED')
    : undefined;

  const save = () => {
    upsertRules(drafts);
    for (const c of codes) {
      const typed = (names[c] ?? '').trim();
      if (typed) setCustomName(c, mergeCustomName(customNames[c], typed));
    }
    notify(drafts.length === 1 ? t('rules.drawer.saved', { code: drafts[0].itemCode, team: teamName(drafts[0].team) }) : t('rules.drawer.savedN', { n: drafts.length }));
    onClose();
  };

  const remove = () => {
    if (!singleRule) return;
    removeRules([singleRule.id]);
    notify(t('rules.drawer.removed', { code: singleRule.itemCode, team: teamName(singleRule.team) }), { undo: () => upsertRules([singleRule]) });
    onClose();
  };

  const nameInput = (c: string, id: string) => (
    <RuleNameInput code={c} id={id} typed={names[c] ?? ''} onType={(v) => setNames((n) => ({ ...n, [c]: v }))} disabled={!canEdit} />
  );

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <Repeat className="w-4 h-4 text-indigo-500" />
          {isEdit ? (editing.length > 1 ? t('rules.drawer.editN', { n: editing.length }) : t('rules.drawer.edit')) : t('rules.drawer.register')}
        </span>
      }
      subtitle={singleCode ? `${singleCode} · ${getDisplayName(singleCode, item?.description ?? '')}` : t('rules.drawer.codes', { n: codes.length })}
      footer={
        <div className="flex items-center justify-between gap-2">
          {singleRule && canEdit ? (
            <button type="button" onClick={remove} className={buttonClass.danger}>
              <Trash2 className="w-3.5 h-3.5" /> {t('rules.drawer.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={buttonClass.secondary}>
              {t('common.cancel')}
            </button>
            <button type="button" onClick={save} disabled={errors.length > 0} className={buttonClass.primary}>
              {t('common.save')}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
        {item && (
          <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <ComponentThumbnail item={item} />
            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
              <div>
                {t('rules.drawer.avail')} <strong>{item.available_qty}</strong> · {t('rules.drawer.onhand', { n: item.onhand_qty })} · MOQ {moq}
              </div>
              <div>
                ${item.unit_price_sp.toFixed(2)} / {item.uom}
                {substitutes.length > 0 && <> · {t('rules.drawer.group', { name: group?.name ?? '', n: substitutes.length })}</>}
              </div>
            </div>
          </div>
        )}

        {siblingRules.length > 0 && (
          <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 space-y-1">
            <div className="font-bold text-indigo-800 dark:text-indigo-200">{t('rules.drawer.others')}</div>
            {siblingRules.map((r) => (
              <div key={r.id} className="flex justify-between gap-2">
                <span>
                  {teamName(r.team)} · {r.processStep ?? t('purchasePrep.anyProcess')}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {describeRule(r, t)}
                  {r.minStock !== undefined && ` (${t(`rules.minMode.${r.minStockMode ?? 'OWN'}`).toLowerCase()})`}
                  {r.paused && ` · ${t('qcode.statusBadge.paused')}`}
                </span>
              </div>
            ))}
          </div>
        )}

        {singleCode && nameInput(singleCode, 'rule-custom-name')}

        {!singleCode && codes.length > 0 && (
          <details className="rounded-xl border border-slate-200 dark:border-slate-800 p-3" open={codes.length <= 5}>
            <summary className="cursor-pointer font-bold text-slate-700 dark:text-slate-300">
              {t('rules.drawer.customNames', { none: codes.filter((c) => !customNames[c]).length, n: codes.length })}
            </summary>
            <div className="mt-2 space-y-2">
              {codes.map((c) => (
                <div key={c} className="grid grid-cols-[90px_1fr] items-start gap-2">
                  <span className="font-mono font-bold pt-5">{c}</span>
                  {nameInput(c, `rule-name-${c}`)}
                </div>
              ))}
            </div>
          </details>
        )}

        {editing.length > 1 ? (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
            {t('rules.drawer.sameSettings', { n: editing.length })}
          </div>
        ) : (
          <RuleScopeSection form={form} set={set} />
        )}

        {codes.length > 1 && !isEdit && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-bold">
              {t('rules.drawer.newFor', { n: codes.length, team: teamName(form.team), process: form.processStep ?? t('purchasePrep.anyProcess') })}
            </div>
            <div className="font-mono text-[11px] break-words">{codes.join(', ')}</div>
          </div>
        )}

        <PeriodicSection form={form} set={set} leadTime={leadTime} />
        <MinStockSection form={form} set={set} sharedOwner={sharedOwner} inGroup={Boolean(group)} />
        <RuleDetailsSection form={form} set={set} owners={owners} moq={singleCode ? moq : null} />

        {errors.length > 0 && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 space-y-1">
            {errors.map((e) => (
              <div key={e} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {e}
              </div>
            ))}
          </div>
        )}

        {singleCode && drafts.length === 1 && errors.length === 0 && <RulePreview preview={preview} code={singleCode} />}
      </div>
    </Drawer>
  );
};
