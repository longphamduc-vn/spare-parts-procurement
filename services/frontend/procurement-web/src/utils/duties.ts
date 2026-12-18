/**
 * Purchase-side functions of People and the tasks each holds (procurement-api
 * `models/personnel.py` DUTIES). A person's duties are "FUNCTION.TASK" codes.
 */
export const DUTIES = {
  PURCHASER: ['ASSIGN', 'QUOTE', 'ACTIVE_PRICE'],
  MASTER_CODE: ['ACTIVE_CODE'],
  APPRAISAL: ['REVIEW'],
} as const;

export type DutyFunction = keyof typeof DUTIES;
export const DUTY_FUNCTIONS = Object.keys(DUTIES) as DutyFunction[];

export const dutyCode = (fn: DutyFunction, task: string): string => `${fn}.${task}`;

/** The functions a person's duties fall under, in catalogue order. */
export const functionsOf = (duties: readonly string[]): DutyFunction[] => DUTY_FUNCTIONS.filter((fn) => duties.some((d) => d.startsWith(`${fn}.`)));
