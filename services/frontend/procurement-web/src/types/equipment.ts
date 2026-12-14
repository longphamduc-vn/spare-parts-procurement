// Processes, teams and lines are master data configured in Settings, so they are plain codes.
// Defaults: processes PA | PB | PC | PD | PE | PF, lines #201 ~ #210, #601, #604.
export type ProcessType = string;
export type TeamType = string;
export type FactoryLineType = string;

// Equipment & EM No Master Types (Data.xlsb Sheet 1: Factory, Line, Em No, Model Product, Process, Machine, Unit, Assembly, Element)
export type EquipmentStatus = 'ACTIVE' | 'MAINTENANCE_REQUIRED' | 'DOWN_ALERT' | 'STANDBY';
export type EquipmentCriticality = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'STANDARD';

export interface EmNoRecord {
  id: string;
  emNo: string;            // 14 Chars (e.g. FABMTL21101101)
  factory: string;         // e.g. FA - Plant One
  factoryId: string;       // e.g. FA
  line: string;            // e.g. Line #201
  lineHex: string;         // e.g. 1
  modelProduct: string;    // e.g. Model A1
  process: ProcessType | string; // PA, PB, PC, PD, PE, PF, MTL, CP
  machine: string;         // e.g. CLEAN, TSA BONDER
  unit: string;            // e.g. LOADING, BONDING
  assembly: string;        // e.g. BUFFER STAGE 1-1
  element: string;         // e.g. Porous Ceramic Vacuum Chuck & Air Float Stage
  maker?: string;          // e.g. MAKER-01, ACME PRI, MAKER-12
  floor?: string;          // e.g. Floor 2
  shop?: string;           // e.g. Shop B
  status: EquipmentStatus;
  criticality: EquipmentCriticality;
  associatedQCodes?: string[];
  installedCount?: number;
  lastMaintainedAt?: string;
  notes?: string;
}
