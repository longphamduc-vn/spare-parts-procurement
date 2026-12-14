/**
 * Linked sample data for demos and tests. Everything here agrees with the
 * master data in Settings:
 *   lines run processes -> teams handle processes + lines -> EM Nos sit on a line + process
 *   personnel belong to teams -> rules / requisitions use a team's process, lines and EM Nos.
 * Values are deterministic (no Math.random) so screens look the same on every load.
 */
import type { EmNoRecord, EquipmentCriticality, EquipmentStatus } from '../../types/equipment';
import type { LineConfig, PartConfig, UnitConfig } from '../../types/masterData';
import type { PersonnelMember, TeamConfig } from '../../types/personnel';
import type { RequisitionItem } from '../../types/requisition';
import type { PurchasePrepItem } from '../../types/replenishment';
import { INITIAL_EM_NO_RECORDS } from './emNoMasterData';
import { BASE_PERSONNEL } from './personnelData';
import type { SgStore } from '../../utils/sgTarget';
import type { StockIssue } from '../../utils/dashboard';

// ---------------------------------------------------------------- helpers

/** Small deterministic hash -> [0, 1). */
function rand(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 27444728);
  }
  return ((h >>> 0) % 10000) / 10000;
}
const pick = <T,>(list: readonly T[], seed: string): T => list[Math.floor(rand(seed) * list.length)];
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- lines and teams

/** Which processes run on which line (Line #201 matches the imported EM No sheet). */
const LINE_PROCESSES: Record<string, string[]> = {
  'Line #201': ['PA', 'PB', 'PC'],
  'Line #202': ['PA', 'PB', 'PC'],
  'Line #203': ['PA', 'PB', 'PC'],
  'Line #204': ['PB', 'PE', 'PF'],
  'Line #205': ['PB', 'PE', 'PF'],
  'Line #206': ['PB', 'PE', 'PF'],
  'Line #207': ['PB', 'PE', 'PF'],
  'Line #208': ['PA', 'PE', 'PF'],
  'Line #209': ['PA', 'PE', 'PF'],
  'Line #210': ['PA', 'PE', 'PF'],
  'Line #601': ['PA', 'PD'],
  'Line #604': ['PA', 'PD'],
};

export const SAMPLE_LINES: LineConfig[] = Object.entries(LINE_PROCESSES).map(([id, processes]) => ({
  id,
  factoryId: 'FA',
  floor: id >= 'Line #600' ? 'Floor 3' : id >= 'Line #206' ? 'Floor 3' : 'Floor 2',
  processes,
  active: true,
}));

export const SAMPLE_TEAMS: TeamConfig[] = [
  {
    id: 'TEAM_2',
    name: 'Assembly Technology Team 2',
    code: '62074',
    leadName: 'Trinh Thi Nga',
    leadEmployeeId: 'VH900011',
    assignedProcesses: ['PA', 'PB', 'PC', 'PD', 'PE', 'PF'],
    assignedLines: Object.keys(LINE_PROCESSES),
    location: 'Building B, Level 2 & 3',
    active: true,
    department: 'Assembly Technology Team 2',
    departmentCode: '62074',
  },
  {
    id: 'TEAM_1',
    name: 'Assembly Technology Team 1',
    code: 'TEAM-TECH-01',
    leadName: 'Dinh Thi Quynh',
    leadEmployeeId: 'VH900013',
    assignedProcesses: ['PA', 'PB'],
    assignedLines: ['Line #201', 'Line #202', 'Line #203'],
    location: 'Building B, Level 2',
    active: true,
  },
  {
    id: 'TEAM_BC',
    name: 'Process B & C Team',
    code: 'TEAM-BC-01',
    leadName: 'Employee 016',
    leadEmployeeId: 'VH900012',
    assignedProcesses: ['PB', 'PC'],
    assignedLines: ['Line #201', 'Line #202', 'Line #203'],
    location: 'Building A, Level 2',
    active: true,
  },
  {
    id: 'TEAM_D',
    name: 'Process D Cell',
    code: 'TEAM-D-01',
    leadName: 'Tran Thi Binh',
    leadEmployeeId: 'VH900001',
    assignedProcesses: ['PD', 'PA'],
    assignedLines: ['Line #601', 'Line #604'],
    location: 'Building C, Level 1',
    active: true,
  },
  {
    id: 'TEAM_EF',
    name: 'Process E & F Team',
    code: 'PE-PF-BOND-01',
    leadName: 'Pham Thi Dung',
    leadEmployeeId: 'VH900003',
    assignedProcesses: ['PE', 'PF'],
    assignedLines: ['Line #204', 'Line #205', 'Line #206', 'Line #207', 'Line #208', 'Line #209', 'Line #210'],
    location: 'Building B, Level 3',
    active: true,
  },
];

export const SAMPLE_PARTS: PartConfig[] = [
  {
    code: '62763',
    name: 'PD/PA',
    department: 'SITE-A Assy Technology PD/PA Part',
    departmentId: '3714942',
    team: 'TEAM_2',
    processes: ['PD', 'PA'],
    leadEmployeeId: 'VH900023',
    active: true,
  },
  {
    code: '62729',
    name: 'PE/PF',
    department: 'SITE-A Assy Technology PE/PF Part',
    departmentId: '3741692',
    team: 'TEAM_2',
    processes: ['PE', 'PF'],
    leadEmployeeId: 'VH900004',
    active: true,
  },
  {
    code: '62320',
    name: 'PB/PC',
    department: 'SITE-A Assy Technology PB/PC Part',
    departmentId: '3125978',
    team: 'TEAM_2',
    processes: ['PB', 'PC'],
    leadEmployeeId: 'VH900031',
    active: true,
  },
];

export const SAMPLE_UNITS: UnitConfig[] = [
  {
    code: '62016',
    name: 'L2 A1',
    department: 'SITE-A Assy Technology L2 Unit A1',
    departmentId: '3788655',
    part: '62763',
    active: true,
  },
  {
    code: '62325',
    name: 'L2 A2',
    department: 'SITE-A Assy Technology L2 Unit A2',
    departmentId: '3181900',
    part: '62763',
    active: true,
  },
  {
    code: '62013',
    name: 'L2 B1',
    department: 'SITE-A Assy Technology L2 Unit B1',
    departmentId: '2988014',
    part: '62763',
    active: true,
  },
  {
    code: '62786',
    name: 'L2 C1',
    department: 'SITE-A Assy Technology L2 Unit C1',
    departmentId: '3772696',
    part: '62763',
    active: true,
  },
  {
    code: '62762',
    name: 'PE/PF A1',
    department: 'SITE-A Assy Technology PE/PF Unit A1',
    departmentId: '2952795',
    part: '62729',
    active: true,
  },
  {
    code: '62014',
    name: 'PE/PF B1',
    department: 'SITE-A Assy Technology PE/PF Unit B1',
    departmentId: '3788653',
    part: '62729',
    active: true,
  },
  {
    code: '62328',
    name: 'PE/PF B2',
    department: 'SITE-A Assy Technology PE/PF Unit B2',
    departmentId: '9585763',
    part: '62729',
    active: true,
  },
  {
    code: '62789',
    name: 'PE/PF C1',
    department: 'SITE-A Assy Technology PE/PF Unit C1',
    departmentId: '2994077',
    part: '62729',
    active: true,
  },
];

const teamById = new Map(SAMPLE_TEAMS.map((t) => [t.id, t]));

/**
 * Personnel spread over the teams by process: team leads go to their team,
 * then engineers of a process are shared between the main team and the
 * specialist team for that process.
 */
export const SAMPLE_PERSONNEL: PersonnelMember[] = BASE_PERSONNEL.map((p, i) => {
  const lead = SAMPLE_TEAMS.find((t) => t.leadEmployeeId === p.employeeId);
  if (lead) return { ...p, team: lead.name, process: lead.assignedProcesses.includes(p.process) ? p.process : lead.assignedProcesses[0] };
  // LEC, leaders and the default engineer in the header (VH900000) stay in Team 2.
  if (p.role === 'LEC' || p.role === 'LEADER' || p.employeeId === 'VH900000') return p;
  const specialist =
    p.process === 'PB' || p.process === 'PC'
      ? teamById.get('TEAM_BC')!
      : p.process === 'PD'
        ? teamById.get('TEAM_D')!
        : p.process === 'PE' || p.process === 'PF'
          ? teamById.get('TEAM_EF')!
          : teamById.get('TEAM_1')!;
  return i % 2 === 0 ? { ...p, team: specialist.name } : p;
});

// ---------------------------------------------------------------- EM Nos

/** Machines per process: machine -> units -> assemblies. */
const MACHINES: Record<string, { machine: string; maker: string; units: string[] }[]> = {
  PA: [
    { machine: 'ATTACHER', maker: 'MAKER-01', units: ['LOADING', 'ATTACH HEAD', 'UNLOADING'] },
    { machine: 'CLEAN', maker: 'MAKER-01', units: ['LOADING', 'PLASMA'] },
  ],
  PB: [
    { machine: 'BONDER A', maker: 'ACME PRI', units: ['PRE BONDING', 'MAIN BONDING'] },
    { machine: 'BONDER B', maker: 'ACME PRI', units: ['ACF ATTACH', 'MAIN BONDING'] },
  ],
  PC: [
    { machine: 'COATER', maker: 'MAKER-12', units: ['DISPENSE', 'CURING'] },
    { machine: 'AUTO CLAVE', maker: 'MAKER-12', units: ['CHAMBER'] },
  ],
  PD: [
    { machine: 'LAMINATOR', maker: 'MAKER-01', units: ['LAMINATION', 'PEELING'] },
    { machine: 'LASER CUTTER', maker: 'MAKER-26', units: ['OPTICS', 'STAGE'] },
  ],
  PE: [
    { machine: 'BONDER C', maker: 'MAKER-07', units: ['MAIN BONDING', 'VISION'] },
    { machine: 'LOADER', maker: 'MAKER-01', units: ['LOADING'] },
  ],
  PF: [
    { machine: 'BONDER D', maker: 'ACME PRI', units: ['PRE BONDING', 'MAIN BONDING'] },
    { machine: 'UNLOADER', maker: 'MAKER-01', units: ['UNLOADING'] },
  ],
};
const ELEMENTS = [
  '5MP Telecentric CCD Camera Sensor',
  'Porous Ceramic Vacuum Chuck & Air Float Stage',
  'Linear Motion Guide & Timing Belt Carriage',
  'Electro-Pneumatic Air Knife & Pressure Regulator',
  'Compact Guided Pneumatic Cylinder',
  'Servo Amplifier Drive',
  'Titanium Ultrasonic Thermocompression Bonding Tool',
  'Fiber-Optic Photoelectric Precision Sensor',
];
/** Equipment group (characters 4-6) and machine code letter per process, as in the real EM Nos. */
const GROUP: Record<string, string> = { PA: 'MTL', PB: 'MTL', PC: 'MTL', PD: 'LTL', PE: 'DBN', PF: 'BND' };
const MACHINE_LETTER: Record<string, string> = { PA: 'P', PB: 'T', PC: 'D', PD: 'L', PE: 'B', PF: 'N' };
/** "Line #210" -> "2A": line group + line number in hex (see utils/emNoRule.ts). */
const lineCode = (lineNo: string) => `${lineNo[0]}${Number(lineNo.slice(1)).toString(16).toUpperCase()}`;

/**
 * EM No for one assembly, in the layout of utils/emNoRule.ts:
 * FA + shop B + group (3) + line (2) + machine (2) + unit (2) + assembly (2) = 14 chars.
 * Line #201 PA / PB / PC come from INITIAL_EM_NO_RECORDS and are not generated.
 */
function generateEmNos(): EmNoRecord[] {
  const imported = new Set(INITIAL_EM_NO_RECORDS.map((r) => `${r.line}|${r.process}`));
  const out: EmNoRecord[] = [];
  for (const [line, processes] of Object.entries(LINE_PROCESSES)) {
    const lineNo = line.replace(/\D/g, '');
    for (const process of processes) {
      if (imported.has(`${line}|${process}`)) continue;
      MACHINES[process].forEach((m, mi) => {
        m.units.forEach((unit, ui) => {
          for (let a = 1; a <= 2; a++) {
            const emNo = `FAB${GROUP[process]}${lineCode(lineNo)}${MACHINE_LETTER[process]}${mi + 1}${pad(ui + 1)}${pad(a)}`;
            const seed = emNo;
            out.push({
              id: `em-s-${emNo}`,
              emNo,
              factory: 'FA - Plant One',
              factoryId: 'FA',
              line,
              lineHex: lineCode(lineNo).slice(-1),
              modelProduct: pick(['Model A1', 'Model A2', 'Model B1'], seed + 'm'),
              process,
              machine: m.machine,
              unit,
              assembly: `${unit === 'LOADING' || unit === 'UNLOADING' ? 'BUFFER STAGE' : 'HEAD'} ${a}`,
              element: pick(ELEMENTS, seed + 'e'),
              maker: m.maker,
              floor: line >= 'Line #206' ? 'Floor 3' : 'Floor 2',
              shop: line >= 'Line #600' ? 'Shop C' : 'Shop B',
              status: pick<EquipmentStatus>(['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE', 'MAINTENANCE_REQUIRED', 'STANDBY', 'DOWN_ALERT'], seed + 's'),
              criticality: pick<EquipmentCriticality>(['CRITICAL', 'HIGH', 'MEDIUM', 'STANDARD'], seed + 'c'),
              installedCount: 1 + Math.floor(rand(seed + 'n') * 4),
              lastMaintainedAt: addDays('2026-11-20', -Math.floor(rand(seed + 'd') * 60)),
            });
          }
        });
      });
    }
  }
  return out;
}

/** Imported Line #201 sheet plus generated EM Nos for every other line and process. */
export const SAMPLE_EM_NOS: EmNoRecord[] = [...INITIAL_EM_NO_RECORDS, ...generateEmNos()];

const emNosOn = (line: string, process: string) => SAMPLE_EM_NOS.filter((r) => r.line === line && r.process === process);

// ---------------------------------------------------------------- dates
// Rules, substitute groups, custom names and lead times: none here (procurement-api; sample
// profile: its seed; tests: src/test/fixtures/replenishment.json).

const NOW = '2026-11-23';
// ---------------------------------------------------------------- requisitions
// None here: the app keeps requisitions on procurement-api (sample profile: its seed,
// seed/sample/requisitions.json); tests use src/test/fixtures/requisitions.json.

/**
 * SG (monthly cost target) samples, from two months back to three ahead of today: the department
 * target and one per process for each team. Assembly 2 is set so that PA goes over this month.
 */
const SG_SPECS: Record<string, { dept: number; processes: Record<string, number> }> = {
  TEAM_2: { dept: 6000, processes: { PA: 2200, PB: 700, PC: 500, PD: 600, PE: 1100, PF: 800 } },
  TEAM_1: { dept: 3500, processes: { PA: 2000, PB: 1500 } },
  TEAM_BC: { dept: 2500, processes: { PB: 1500, PC: 1000 } },
  TEAM_D: { dept: 2000, processes: { PD: 1200, PA: 800 } },
  TEAM_EF: { dept: 4000, processes: { PE: 2500, PF: 1500 } },
};
/** Month factor: lower before a quiet month, higher in a month with model changes. */
const SG_FACTOR = [0.9, 1, 1, 1.2, 1, 0.8];

export function sampleSgTargets(today: Date = new Date()): SgStore {
  const store: SgStore = {};
  SG_FACTOR.forEach((f, i) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + i - 2, 1));
    const month = d.toISOString().slice(0, 7);
    store[month] = Object.fromEntries(
      Object.entries(SG_SPECS).map(([team, spec]) => [
        team,
        {
          teamTarget: Math.round(spec.dept * f),
          targets: Object.fromEntries(Object.entries(spec.processes).map(([p, v]) => [p, Math.round(v * f)])),
          // Last month PA of Assembly 2 went over: the reason written in that leader review.
          overReasons: (i === 1 && team === 'TEAM_2' ? { PA: 'Polishing pads changed early after the model change' } : {}) as Record<string, string>,
        },
      ]),
    );
  });
  return store;
}

/** The sample SG for every month and team the store does not have yet; what is stored is kept. */
export function withSampleSg(store: SgStore): SgStore {
  const out: SgStore = { ...store };
  for (const [month, teams] of Object.entries(sampleSgTargets()))
    for (const [team, m] of Object.entries(teams)) if (!out[month]?.[team]) out[month] = { ...out[month], [team]: m };
  return out;
}

/**
 * Sample stock issues (xuất kho) for the dashboard: no issue data is read from EMS yet.
 * One entry per code of the given requisitions and month, over the 12 months ending with today's.
 */
export function sampleStockIssues(requisitions: RequisitionItem[], today: Date = new Date()): StockIssue[] {
  const codes = new Map<string, { process: string; team: string; qty: number }>();
  for (const r of requisitions) {
    const code = r.itemCode || r.code;
    if (code && !codes.has(code)) codes.set(code, { process: r.processStep?.trim() || '—', team: r.team ?? '', qty: r.quantity });
  }
  const out: StockIssue[] = [];
  for (let i = 11; i >= 0; i--) {
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    for (const [code, c] of codes) {
      const qty = Math.round(c.qty * rand(`issue${code}${month}`) * 1.4);
      if (qty > 0) out.push({ month, code, process: c.process, team: c.team, qty });
    }
  }
  return out;
}

/** Sample purchase-prep cart lines (the "load sample cart" button of tests). */
export const SAMPLE_PURCHASE_PREP: PurchasePrepItem[] = (() => {
  const team = teamById.get('TEAM_2');
  const polLine = team?.assignedLines.find((l) => LINE_PROCESSES[l]?.includes('PA')) ?? 'Line #203';
  const dbLine = team?.assignedLines.find((l) => LINE_PROCESSES[l]?.includes('PE')) ?? 'Line #204';
  const emPol = pick(emNosOn(polLine, 'PA'), 'prep1');
  const emDb = pick(emNosOn(dbLine, 'PE'), 'prep2');
  return [
    {
      id: 'prep-s-001',
      itemCode: 'QCAC06726',
      team: 'TEAM_2',
      quantity: 2,
      source: 'MANUAL',
      addedBy: 'VH900001 (Nguyen Van An)',
      addedAt: `${addDays(NOW, -1)}T02:00:00Z`,
      processStep: 'PA',
      machineLines: [polLine],
      machineName: emPol.machine,
      ebomUnitCode: emPol.unit,
      ebomAssemblyCode: emPol.assembly,
      ebomEmNo: emPol.emNo,
      demandType: 'MP',
      priority: 'MEDIUM',
      usageStart: addDays(NOW, 14),
      usageEnd: addDays(NOW, 45),
      neededBy: addDays(NOW, 10),
      problemDescription: 'Planned spare replacement for PA unit.',
      currentSituation: `${emPol.machine} on ${polLine}: running normally, 1 EA buffer left.`,
    },
    {
      id: 'prep-s-002',
      itemCode: 'QCAC25569',
      team: 'TEAM_2',
      ruleId: 'rule-s-001',
      quantity: 6,
      source: 'MIN_STOCK',
      addedBy: 'VH900001 (Nguyen Van An)',
      addedAt: `${addDays(NOW, -1)}T03:00:00Z`,
      processStep: 'PE',
      machineLines: [dbLine],
      machineName: emDb.machine,
      ebomUnitCode: emDb.unit,
      ebomAssemblyCode: emDb.assembly,
      ebomEmNo: emDb.emNo,
      demandType: 'MC',
      priority: 'HIGH',
      usageStart: addDays(NOW, 7),
      usageEnd: addDays(NOW, 30),
      neededBy: addDays(NOW, 5),
      problemDescription: 'Scheduled maintenance wear-part replenishment.',
      currentSituation: `${emDb.machine} on ${dbLine}: stock below minimum threshold.`,
    },
    {
      id: 'prep-s-003',
      itemCode: 'QCAD08935',
      team: 'TEAM_2',
      quantity: 1,
      source: 'MANUAL',
      addedBy: 'VH900001 (Nguyen Van An)',
      addedAt: `${NOW}T01:00:00Z`,
      processStep: 'PA',
    },
  ];
})();
