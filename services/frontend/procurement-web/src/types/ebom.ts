/**
 * EBOM registration on procurement-api (/api/v1/ebom; docs/plans/ebom-plan.md, sections 4–8).
 * Names follow the API bodies (procurement-api api/routes/ebom_models.py).
 */
import type { SubstituteDirection } from './replenishment';

export type EbomLevel = 'MACHINE' | 'UNIT' | 'ASSEMBLY';

/** Why a save was made; every save has one. CORRECTION is also the reason of an undo. */
export const EBOM_REASONS = ['INITIAL', 'IMPROVEMENT', 'MODEL_CHANGE', 'REPLACEMENT', 'CORRECTION', 'REMOVED'] as const;
export type EbomReason = (typeof EBOM_REASONS)[number];

/** A machine (10 characters of an EM No), unit (12) or assembly (the 14-character EM No) of a process. */
export interface EbomTarget {
  code: string;
  level: EbomLevel;
  line_id: string;
  machine: string;
  unit: string;
  assembly: string;
  /** The name of its own level. */
  name: string;
  /** Equal for similar targets: machine name without its line number, unit, assembly. */
  similar_key: string;
}

export interface EbomItemInfo {
  item: string;
  /** In the item catalogue. */
  known: boolean;
  desc: string;
  catalog_group: string;
  maker: string;
  model: string;
  stop_po: boolean;
  disuse: boolean;
  onhand: number | null;
  available: number | null;
  part_group_id: number | null;
  models: string[];
  substitute_group_id: string | null;
}

/** A code known to be used in the process, not placed on a target yet; `placed` counts its rows. */
export interface EbomProcessCode {
  item: string;
  note: string;
  placed: number;
  updated_at: string;
  updated_by: string;
}

export interface EbomRow {
  target_code: string;
  item: string;
  qty: number;
  note: string;
  /** False: the code's models are not planned on the target's line (shown dimmed, not counted). */
  effective: boolean;
  updated_at: string;
  updated_by: string;
}

export interface EbomReqType {
  id: number;
  name: string;
  note: string;
  /** `catalog_group_id` of its categories. */
  categories: string[];
  part_groups: number[];
  targets: { target_code: string; met: boolean }[];
  updated_at: string;
  updated_by: string;
}

export type { SubstituteDirection };

export interface EbomSubstituteGroup {
  id: string;
  name: string;
  direction: SubstituteDirection;
  note: string;
  codes: string[];
  primary: string;
}

export interface EbomProcess {
  process: string;
  targets: EbomTarget[];
  /** Line -> models planned on it for the process. */
  planned: Record<string, string[]>;
  codes: EbomProcessCode[];
  rows: EbomRow[];
  req_types: EbomReqType[];
  /** Every code shown, and the codes of their substitute groups. */
  items: EbomItemInfo[];
  substitute_groups: EbomSubstituteGroup[];
}

export interface PartCode extends EbomItemInfo {
  targets: number;
  processes: string[];
  process_code: boolean;
  part_updated_at: string | null;
}

export interface SubstituteGroupFull extends EbomSubstituteGroup {
  version: number;
  created_by: string;
  updated_at: string | null;
  updated_by: string;
}

export interface PartModel {
  model_code: string;
  /** Lines planning it, and lines keeping it without a plan; neither: on no line. */
  lines: string[];
  idle_lines: string[];
}

export interface PartsData {
  codes: PartCode[];
  substitute_groups: SubstituteGroupFull[];
  models: PartModel[];
}

export interface PartGroup {
  id: number;
  name: string;
  /** What the group is a kind of; empty: the EMS catalog group of its codes. */
  category: string;
  note: string;
  codes: { item: string; updated_at: string }[];
  targets: number;
  required_types: number;
  updated_at: string;
  updated_by: string;
}

export interface EbomCategory {
  catalog_group_id: string;
  name: string;
}

/** A problem of a refused save (422 EBOM_INVALID), or a warning of a save. */
export interface EbomProblem {
  key: string;
  field: string | null;
  code: string;
  message: string;
}

export interface SaveResult {
  /** Null for a dry run or when nothing changed. */
  save_id: string | null;
  changes: number;
  warnings: EbomProblem[];
  effects: { targets: number; lines: string[]; processes: string[] };
}

export interface EbomChange {
  entity: string;
  entity_key: string;
  process_code: string;
  target_code: string;
  item: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
}

export interface EbomSave {
  id: string;
  changed_by: string;
  changed_by_name: string;
  changed_at: string;
  reason: EbomReason;
  note: string;
  undo_of: string | null;
  undone_by: string | null;
  changes: EbomChange[];
  change_count: number;
}

export interface HistoryPage {
  items: EbomSave[];
  total: number;
}

export interface HistoryFilter {
  process?: string;
  target?: string;
  item?: string;
  save?: string;
  limit?: number;
  offset?: number;
}

export type ProgressLevel = 'MACHINE' | 'UNIT';

export interface ProgressLine {
  code: string;
  level: ProgressLevel;
  line_id: string;
  machine: string;
  unit: string;
  assemblies: number;
  assemblies_with_codes: number;
  required_attached: number;
  required_met: number;
  missing_types: string[];
  /** Rows at machine or unit level: real registrations, shown so they can be reviewed. */
  coarse_rows: number;
  /** Assemblies that differ from their similar targets. */
  differs: string[];
  updated_at: string | null;
}

export interface ProgressData {
  process: string;
  level: ProgressLevel;
  lines: ProgressLine[];
  codes: number;
  codes_not_placed: number;
}

// ---------------------------------------------------------------- requests

export interface SaveMeta {
  reason: EbomReason;
  note: string;
  /** Check and answer the effects and warnings without saving. */
  dry_run: boolean;
}

export interface RowIn {
  target_code: string;
  item: string;
  qty: number;
  note: string;
  /** As read; null: a new row. */
  updated_at: string | null;
}

export interface RowKey {
  target_code: string;
  item: string;
}

export interface CodeIn {
  item: string;
  note: string;
  updated_at: string | null;
}

export interface ReqTypeIn {
  /** Null: a new type. */
  id: number | null;
  name: string;
  note: string;
  categories: string[];
  part_groups: number[];
  targets: string[];
  updated_at: string | null;
}

export interface ProcessChanges {
  rows: RowIn[];
  row_deletes: RowKey[];
  codes: CodeIn[];
  code_deletes: string[];
  req_types: ReqTypeIn[];
  req_type_deletes: number[];
}

export interface PartGroupIn {
  id: number | null;
  name: string;
  category?: string;
  note: string;
  updated_at: string | null;
}

export interface SubstituteGroupIn {
  /** Null: a new group, its id given by the server. */
  id: string | null;
  name: string;
  primary: string;
  codes: string[];
  direction: SubstituteDirection;
  note: string;
  /** The version read; null: a new group. */
  version: number | null;
}

/** For a row holding a code that leaves its substitute group. */
export interface RowChoice {
  process_code: string;
  target_code: string;
  item: string;
  action: 'MOVE_TO_PRIMARY' | 'KEEP';
}

/** A line of a code list of a process: its part group (with that group's category) and models. */
export interface CodeImportLine {
  item: string;
  group: string;
  category: string;
  models: string[];
}

export interface PartsChanges {
  part_groups: PartGroupIn[];
  part_group_deletes: number[];
  /** `group`: the part group's name after the save (a group created in the save too). */
  item_parts: { item: string; group: string; updated_at: string | null }[];
  item_part_deletes: string[];
  model_adds: { item: string; model_code: string }[];
  model_removes: { item: string; model_code: string }[];
  substitute_groups: SubstituteGroupIn[];
  substitute_group_deletes: { id: string; version: number }[];
  row_choices: RowChoice[];
}
