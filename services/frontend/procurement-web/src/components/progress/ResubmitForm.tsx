import React, { useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { EmNoPicker, FieldIssues, LinePicker, ProcessPicker } from '../replenishment/CartLineDetail';
import { lookupQCode } from '../../data/nexacroItems';
import type { RequisitionItem, ReviewField } from '../../types/requisition';
import type { LineIssue } from '../../utils/purchasePrep';
import { fieldIssuesOf, type RunReview } from './reviewDecision';

type SetDraft = (patch: Partial<RequisitionItem>) => void;

/** Quantity, reason, process, lines and machine: the fields that pick from master data. */
const PickedFields: React.FC<{ req: RequisitionItem; merged: RequisitionItem; editable: readonly ReviewField[]; set: SetDraft; of: (f: ReviewField) => LineIssue[] }> = ({
  req,
  merged,
  editable,
  set,
  of,
}) => {
  const { demandReasons } = useProcurement();
  const { teamLines } = useMasterData();
  const { t } = useLanguage();
  const lines = merged.machineLines?.length ? merged.machineLines : merged.machineLine ? [merged.machineLine] : [];
  return (
    <>
      {editable.includes('quantity') && (
        <div>
          <label className={labelClass} htmlFor="rv-qty">
            {t('purchasePrep.col.qty')} ({req.unit})
          </label>
          <input id="rv-qty" type="number" min={1} value={merged.quantity} onChange={(e) => set({ quantity: Number(e.target.value) })} className={`${inputClass} w-28 font-mono`} />
          <FieldIssues issues={of('quantity')} />
        </div>
      )}
      {editable.includes('demandType') && (
        <div>
          <label className={labelClass} htmlFor="rv-reason">
            {t('purchasePrep.field.demandReason')}
          </label>
          <select id="rv-reason" value={merged.demandType ?? ''} onChange={(e) => set({ demandType: e.target.value || undefined })} className={inputClass}>
            <option value="">{t('purchasePrep.choose')}</option>
            {demandReasons.map((r) => (
              <option key={r.code} value={r.code} title={r.label}>
                {r.code}
              </option>
            ))}
          </select>
          <FieldIssues issues={of('demandType')} />
        </div>
      )}
      {editable.includes('processStep') && (
        <div>
          <span className={labelClass}>{t('purchasePrep.field.process')}</span>
          <ProcessPicker team={req.team} value={merged.processStep} onChange={(p) => set({ processStep: p })} />
          <FieldIssues issues={of('processStep')} />
        </div>
      )}
      {editable.includes('lines') && (
        <div>
          <span className={labelClass}>{t('purchasePrep.field.lines')}</span>
          <LinePicker options={teamLines(req.team, merged.processStep).map((l) => l.id)} value={lines} onChange={(v) => set({ machineLines: v, machineLine: v[0] })} />
          <FieldIssues issues={of('lines')} />
        </div>
      )}
      {editable.includes('emNo') && (
        <div>
          <EmNoPicker
            idPrefix="rv"
            emNo={merged.ebomEmNo}
            process={merged.processStep}
            lines={lines}
            invalid={of('emNo').some((i) => i.level === 'BLOCK')}
            onChange={(p) =>
              set({
                ebomEmNo: p.emNo,
                machineName: p.machineName,
                ebomUnitCode: p.ebomUnit,
                ebomAssemblyCode: p.ebomAssembly,
                ...(p.processStep && editable.includes('processStep') ? { processStep: p.processStep } : {}),
              })
            }
          />
          <FieldIssues issues={of('emNo')} />
        </div>
      )}
    </>
  );
};

/** Problem, situation and usage dates: the fields the requestor writes. */
const WrittenFields: React.FC<{ merged: RequisitionItem; editable: readonly ReviewField[]; set: SetDraft; of: (f: ReviewField) => LineIssue[] }> = ({ merged, editable, set, of }) => {
  const { t } = useLanguage();
  return (
    <>
      {editable.includes('problemDescription') && (
        <div>
          <label className={labelClass} htmlFor="rv-problem">
            {t('purchasePrep.field.problem')}
          </label>
          <textarea
            id="rv-problem"
            rows={3}
            placeholder={t('purchasePrep.problemPlaceholder')}
            value={merged.problemDescription ?? ''}
            onChange={(e) => set({ problemDescription: e.target.value })}
            className={inputClass}
          />
          <FieldIssues issues={of('problemDescription')} />
        </div>
      )}
      {editable.includes('currentSituation') && (
        <div>
          <label className={labelClass} htmlFor="rv-situation">
            {t('purchasePrep.field.situation')}
          </label>
          <textarea
            id="rv-situation"
            rows={3}
            placeholder={t('purchasePrep.situationPlaceholder')}
            value={merged.currentSituation ?? ''}
            onChange={(e) => set({ currentSituation: e.target.value })}
            className={inputClass}
          />
          <FieldIssues issues={of('currentSituation')} />
        </div>
      )}
      {editable.includes('usage') && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass} htmlFor="rv-ustart">
              {t('purchasePrep.field.usageStart')}
            </label>
            <input id="rv-ustart" type="date" value={merged.usageStart ?? ''} onChange={(e) => set({ usageStart: e.target.value || undefined })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="rv-uend">
              {t('purchasePrep.field.usageEnd')}
            </label>
            <input id="rv-uend" type="date" value={merged.usageEnd ?? ''} onChange={(e) => set({ usageEnd: e.target.value || undefined })} className={inputClass} />
          </div>
          <div className="col-span-2">
            <FieldIssues issues={of('usage')} />
          </div>
        </div>
      )}
    </>
  );
};

/** Requestor: correct the fields LEC asked about, then resubmit. */
export const ResubmitForm: React.FC<{ req: RequisitionItem; editable: readonly ReviewField[]; run: RunReview }> = ({ req, editable, run }) => {
  const { demandReasons } = useProcurement();
  const { linkProblems } = useMasterData();
  const { t } = useLanguage();
  const [draft, setDraft] = useState<Partial<RequisitionItem>>({});
  const [reply, setReply] = useState('');
  const merged: RequisitionItem = { ...req, ...draft };
  const set: SetDraft = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const fieldIssues = useMemo(
    () => (editable.length ? fieldIssuesOf({ ...req, ...draft }, req.itemCode ? lookupQCode(req.itemCode) : null, editable, { demandReasons, linkProblems }) : []),
    // editable is rebuilt on every render of the panel; its contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, req, editable.join(','), demandReasons, linkProblems],
  );
  const blockers = fieldIssues.filter((i) => i.level === 'BLOCK');
  const of = (f: ReviewField) => fieldIssues.filter((i) => i.field === f);

  const resubmit = () => {
    if (!run('RESUBMIT', { note: reply, changes: draft }, t('reviewPanel.toast.resubmitted', { code: req.code }))) return;
    setDraft({});
    setReply('');
  };

  return (
    <div className="space-y-2 p-2.5 rounded-lg bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
      <div className="font-bold">{t('reviewPanel.fix.title')}</div>
      <PickedFields req={req} merged={merged} editable={editable} set={set} of={of} />
      <WrittenFields merged={merged} editable={editable} set={set} of={of} />
      {editable.includes('substitute') && <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('reviewPanel.fix.substitute')}</p>}
      <div>
        <label className={labelClass} htmlFor="rv-reply">
          {t('reviewPanel.fix.answer')}
        </label>
        <textarea id="rv-reply" rows={2} value={reply} onChange={(e) => setReply(e.target.value)} className={inputClass} placeholder={t('reviewPanel.fix.answerPlaceholder')} />
      </div>
      <button type="button" disabled={blockers.length > 0} onClick={resubmit} className={buttonClass.primary}>
        <Send className="w-3.5 h-3.5" /> {t('reviewPanel.fix.resubmit')}
      </button>
    </div>
  );
};
