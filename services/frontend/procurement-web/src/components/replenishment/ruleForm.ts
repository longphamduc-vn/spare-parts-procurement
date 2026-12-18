import type { ProcessType } from '../../types/equipment';
import type { MinStockMode, ReplenishmentRule } from '../../types/replenishment';
import { DEFAULT_REMIND_DAYS } from '../../utils/replenishment';

/** The editable settings of a replenishment rule, as the drawer's form holds them. */
export interface RuleForm {
  /** Who the purchase is for. Editing several rules keeps each one's own team / process. */
  team: string;
  processStep: ProcessType | undefined;
  periodicOn: boolean;
  intervalDays: number;
  /** yyyy-MM-dd */
  lastOrdered: string;
  remindDays: number;
  minOn: boolean;
  minStock: number;
  minMode: MinStockMode;
  targetStock: number | '';
  orderQty: number;
  demandType: string;
  emNo: string;
  modelProduction: string;
  machineName: string;
  ebomUnit: string;
  ebomAssembly: string;
  ownerId: string;
  note: string;
}

export type SetRuleForm = (patch: Partial<RuleForm>) => void;

export const ruleFormReducer = (state: RuleForm, patch: Partial<RuleForm>): RuleForm => ({ ...state, ...patch });

const today = () => new Date().toISOString().slice(0, 10);

/** The form of ``base`` (the rule being edited), or of a new rule with these defaults. */
export function initialRuleForm(
  base: ReplenishmentRule | undefined,
  defaults: { team: string; processStep: ProcessType | undefined; ownerId: string; moq: number; leadTime: number | undefined },
): RuleForm {
  return {
    team: base?.team ?? defaults.team,
    processStep: base ? base.processStep : defaults.processStep,
    periodicOn: Boolean(base?.periodic),
    intervalDays: base?.periodic?.intervalDays ?? 30,
    lastOrdered: base?.periodic?.lastOrderedAt.slice(0, 10) ?? today(),
    // Default reminder = the code's lead time, so the order goes out early enough to arrive on time.
    remindDays: base?.periodic?.remindDays ?? defaults.leadTime ?? DEFAULT_REMIND_DAYS,
    minOn: base ? base.minStock !== undefined : true,
    minStock: base?.minStock ?? 0,
    minMode: base?.minStockMode ?? 'OWN',
    targetStock: base?.targetStock ?? '',
    orderQty: base?.orderQty ?? defaults.moq,
    demandType: base?.demandType ?? '',
    emNo: base?.emNo ?? '',
    modelProduction: base?.modelProduction ?? '',
    machineName: base?.machineName ?? '',
    ebomUnit: base?.ebomUnit ?? '',
    ebomAssembly: base?.ebomAssembly ?? '',
    ownerId: base?.ownerId ?? defaults.ownerId,
    note: base?.note ?? '',
  };
}

/** Problems of the form itself (rule conflicts come on top). */
export function ruleFormErrors(f: RuleForm, canEdit: boolean): string[] {
  const errors: string[] = [];
  if (!f.periodicOn && !f.minOn) errors.push('Enable periodic purchase, minimum stock, or both.');
  if (f.periodicOn && !(f.intervalDays > 0)) errors.push('Cycle must be at least 1 day.');
  if (f.minOn && f.targetStock !== '' && f.targetStock < f.minStock) errors.push('Target must be at least the minimum.');
  if (!(f.orderQty > 0)) errors.push('Order quantity must be greater than 0.');
  if (!canEdit) errors.push('Only engineers (REQUESTOR) can change replenishment rules.');
  return errors;
}
