// Processes, teams and lines are master data configured in Settings, so they are plain codes.
// Defaults: processes PA | PB | PC | PD | PE | PF, lines #201 ~ #210, #601, #604.
export type ProcessType = string;
export type TeamType = string;
export type FactoryLineType = string;

/**
 * Equipment number (EM No) master record (docs/procurement-api-design.md, EM Nos).
 * factory, zone, groupLine, floor and line are read from the code by the server (utils/emNoRule.ts):
 * read only in the web.
 */
export interface EmNoRecord {
  id: string;
  emNo: string;            // 14 chars, e.g. HWBMTL21EC0101
  factory: string;         // characters 1-2, e.g. HW
  zone: string;            // character 3, e.g. B
  groupLine: string;       // characters 4-6, e.g. MTL
  floor: string;           // character 7, e.g. 2
  line: string;            // "#" + floor + character 8 (hex) as two digits, e.g. #201
  shop?: string;
  modelProduct: string;    // e.g. Model A1
  process: ProcessType;    // PA, PB, ...
  machine: string;         // e.g. CLEAN, TSA BONDER
  unit: string;            // e.g. LOADING, BONDING
  assembly: string;        // e.g. BUFFER STAGE 1-1
  element: string;         // e.g. Porous Ceramic Vacuum Chuck & Air Float Stage
  maker?: string;          // e.g. MAKER-01
  /** Team id: required. */
  team: string;
  /** Budget Team; left empty it is the team's Budget Team. Only ADMIN changes it. */
  budgetCode?: string;
  budgetName?: string;
}
