
/**
 * Purchase-side functions and the tasks each holds (procurement-api `models/person.py`
 * CONTACT_DUTIES, design v7). A person's duties are task codes; the function follows from the task.
 */
export const DUTIES = {
  PURCHASER: ['ASSIGN', 'QUOTE', 'ACTIVE_PRICE'],
  COST: ['APPRAISE'],
  MASTER_CODE: ['ACTIVE_CODE'],
} as const;

export type DutyFunction = keyof typeof DUTIES;
export const DUTY_FUNCTIONS = Object.keys(DUTIES) as DutyFunction[];

/** The function a task belongs to; undefined for a code not in the catalogue. */
export const functionOf = (task: string): DutyFunction | undefined =>
  DUTY_FUNCTIONS.find((fn) => (DUTIES[fn] as readonly string[]).includes(task));

/** The functions a person's duties fall under, in catalogue order. */
export const functionsOf = (duties: readonly string[]): DutyFunction[] => DUTY_FUNCTIONS.filter((fn) => duties.some((d) => functionOf(d) === fn));
