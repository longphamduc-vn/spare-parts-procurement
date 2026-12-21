import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Undo2, Wand2 } from 'lucide-react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { Priority } from '../../../types/requisition';
import type { PrepLineFields } from '../../../types/replenishment';
import { purchaseReasonOf } from '../../../utils/purchaseReasons';
import { EmNoPicker, EquipmentPicker, LinePicker, PRIORITIES, ProcessPicker, chip } from '../CartLineDetail';
import { PurchaseReasonOptions } from '../PurchaseReasonFields';

export const EMPTY_BULK: PrepLineFields = {
  demandType: '',
  purchaseReason: '',
  priority: undefined,
  neededBy: '',
  usageStart: '',
  usageEnd: '',
  processStep: undefined,
  machineLines: [],
  machineName: undefined,
  ebomUnit: undefined,
  ebomAssembly: undefined,
  emNo: '',
  problemDescription: '',
  currentSituation: '',
  lineRunningStatus: undefined,
};

const isSet = (v: unknown) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);

/** Values applied to every selected line at once; empty fields leave the lines unchanged. */
export const BulkApplyPanel: React.FC<{
  selectedCount: number;
  allowedProcesses: string[] | undefined;
  onApply: (fields: PrepLineFields) => void;
  /** Shown while the last apply can be undone. */
  onUndo?: () => void;
}> = ({ selectedCount, allowedProcesses, onApply, onUndo }) => {
  const { demandReasons } = useProcurement();
  const { teamLines } = useMasterData();
  const { t } = useLanguage();
  const [bulk, setBulk] = useState<PrepLineFields>(EMPTY_BULK);
  const [bulkMore, setBulkMore] = useState(false);
  const bulkHasValue = Object.values(bulk).some(isSet);
  // The purchase reason gives the default priority, else the demand type.
  const bulkReason = purchaseReasonOf(bulk.purchaseReason) ?? demandReasons.find((r) => r.code === bulk.demandType);
  const applyBulk = () => {
    onApply(bulk);
    setBulk(EMPTY_BULK);
  };

  return (
    <section className="p-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/30 space-y-2 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
          <Wand2 className="w-3.5 h-3.5" /> {selectedCount === 1 ? t('purchasePrep.applyToOne') : t('purchasePrep.applyTo', { count: selectedCount })}
          <span className="font-normal text-blue-700/70 dark:text-blue-300/70">{t('purchasePrep.emptyKept')}</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setBulkMore((v) => !v)}
            className="font-semibold text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-1"
          >
            {bulkMore ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            {bulkMore ? t('purchasePrep.fewerFields') : t('purchasePrep.moreFields')}
          </button>
          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
            >
              <Undo2 className="w-3.5 h-3.5" /> {t('purchasePrep.undoApply')}
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <div>
          <label className={labelClass} htmlFor="bulk-reason">{t('purchasePrep.field.demandReason')}</label>
          <select
            id="bulk-reason"
            aria-label={t('purchasePrep.bulk.reason')}
            value={bulk.demandType}
            onChange={(e) => setBulk((b) => ({ ...b, demandType: e.target.value }))}
            className={inputClass}
          >
            <option value="">—</option>
            {demandReasons.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} – {r.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="bulk-preason">{t('purchaseReason.field.reason')}</label>
          <select
            id="bulk-preason"
            aria-label={t('purchaseReason.bulk')}
            value={bulk.purchaseReason}
            onChange={(e) => setBulk((b) => ({ ...b, purchaseReason: e.target.value }))}
            className={inputClass}
          >
            <option value="">—</option>
            <PurchaseReasonOptions />
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="bulk-priority">{t('purchasePrep.field.priority')}</label>
          <select
            id="bulk-priority"
            aria-label={t('purchasePrep.bulk.priority')}
            value={bulk.priority ?? ''}
            onChange={(e) => setBulk((b) => ({ ...b, priority: (e.target.value || undefined) as Priority | undefined }))}
            className={inputClass}
          >
            <option value="">{bulkReason ? t('purchasePrep.reasonDefault', { priority: bulkReason.priority }) : '—'}</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="bulk-ustart">{t('purchasePrep.field.usageStart')}</label>
          <input
            id="bulk-ustart"
            aria-label={t('purchasePrep.bulk.usageStart')}
            type="date"
            value={bulk.usageStart}
            onChange={(e) => setBulk((b) => ({ ...b, usageStart: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="bulk-uend">{t('purchasePrep.field.usageEnd')}</label>
          <input
            id="bulk-uend"
            aria-label={t('purchasePrep.bulk.usageEnd')}
            type="date"
            value={bulk.usageEnd}
            onChange={(e) => setBulk((b) => ({ ...b, usageEnd: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="bulk-needed">{t('purchasePrep.field.neededBy')}</label>
          <input
            id="bulk-needed"
            aria-label={t('purchasePrep.bulk.neededBy')}
            type="date"
            value={bulk.neededBy}
            onChange={(e) => setBulk((b) => ({ ...b, neededBy: e.target.value }))}
            className={inputClass}
          />
        </div>
        <div className="flex items-end">
          <button
            type="button"
            onClick={applyBulk}
            disabled={!bulkHasValue || selectedCount === 0}
            className={`${buttonClass.primary} w-full justify-center`}
          >
            {t('purchasePrep.apply')}
          </button>
        </div>
      </div>
      {bulkMore && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div className="space-y-2">
            <div>
              <span className={labelClass}>{t('purchasePrep.field.process')}</span>
              <ProcessPicker value={bulk.processStep} toggle allowed={allowedProcesses} onChange={(p) => setBulk((b) => ({ ...b, processStep: p }))} />
            </div>
            <div>
              <span className={labelClass}>{t('purchasePrep.field.lines')}</span>
              <LinePicker
                options={teamLines(undefined, bulk.processStep).map((l) => l.id)}
                value={bulk.machineLines ?? []}
                onChange={(v) => setBulk((b) => ({ ...b, machineLines: v }))}
              />
            </div>
            <EquipmentPicker
              idPrefix="bulk"
              process={bulk.processStep}
              lines={bulk.machineLines ?? []}
              machine={bulk.machineName}
              unit={bulk.ebomUnit}
              assembly={bulk.ebomAssembly}
              onChange={(patch) => setBulk((b) => ({ ...b, ...patch }))}
            />
            <EmNoPicker
              idPrefix="bulk"
              emNo={bulk.emNo}
              process={bulk.processStep}
              lines={bulk.machineLines ?? []}
              onChange={(patch) => setBulk((b) => ({ ...b, ...patch }))}
            />
          </div>
          <div className="space-y-2">
            <div>
              <label className={labelClass} htmlFor="bulk-problem">{t('purchasePrep.field.problem')}</label>
              <textarea
                id="bulk-problem"
                aria-label={t('purchasePrep.bulk.problem')}
                placeholder={t('purchasePrep.problemPlaceholder')}
                rows={2}
                value={bulk.problemDescription}
                onChange={(e) => setBulk((b) => ({ ...b, problemDescription: e.target.value }))}
                className={`${inputClass} resize-y`}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="bulk-situation">{t('purchasePrep.field.situation')}</label>
              <textarea
                id="bulk-situation"
                aria-label={t('purchasePrep.bulk.situation')}
                placeholder={t('purchasePrep.situationPlaceholder')}
                rows={2}
                value={bulk.currentSituation}
                onChange={(e) => setBulk((b) => ({ ...b, currentSituation: e.target.value }))}
                className={`${inputClass} resize-y`}
              />
            </div>
            <div>
              <span className={labelClass}>{t('purchasePrep.field.lineRunning')}</span>
              <div className="flex gap-1">
                {(['NORMAL', 'DEGRADED', 'STALLED'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={bulk.lineRunningStatus === r}
                    onClick={() => setBulk((b) => ({ ...b, lineRunningStatus: b.lineRunningStatus === r ? undefined : r }))}
                    className={chip(bulk.lineRunningStatus === r)}
                  >
                    {t(`purchasePrep.running.${r}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
