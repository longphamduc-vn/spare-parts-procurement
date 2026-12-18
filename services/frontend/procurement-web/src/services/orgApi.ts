/**
 * The organisation tree on procurement-api (`/api/v1/org`): one table of nodes, plant to unit.
 * Saving goes in batches (nodes to add or change, codes to delete; all or nothing).
 */
import { request } from './procurementApi';

export const ORG_LEVELS = ['PLANT', 'DEPARTMENT', 'TEAM', 'PART', 'UNIT'] as const;
export type OrgLevel = (typeof ORG_LEVELS)[number];

/** A node as the server sends it (snake_case, as the API). */
export interface OrgNodeOut {
  code: string;
  level: OrgLevel;
  parent_code: string | null;
  ems_code: string | null;
  /** The name EMS gives the node (a plant: from the login); "" when typed in. */
  ems_name: string;
  budget_code: string | null;
  is_active: boolean;
  note: string;
  /** A team's processes in order; a part's or unit's in the team's order; above team: its teams'. */
  processes: string[];
  /** The processes stored on the node itself. */
  own_processes: string[];
  team_code: string;
  dept_code: string;
  /** The budget the node spends: the first budget_code up the tree, else its team. */
  effective_budget_code: string;
  updated_by: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrgNodeIn {
  code: string;
  level: OrgLevel;
  parent_code: string | null;
  ems_code: string | null;
  ems_name: string;
  budget_code: string | null;
  is_active: boolean;
  note: string;
  /** Left out: the stored ones are kept. */
  processes?: string[];
  /** `updated_at` as read; another value on the server means someone changed the node since. */
  updated_at?: string | null;
}

/** One problem of a refused batch (422 ORG_INVALID): the node and the field to mark. */
export interface OrgError {
  key: string;
  field: string | null;
  code: string;
  message: string;
}

export const orgApi = {
  list: (token: string, signal?: AbortSignal) => request<{ items: OrgNodeOut[] }>('/api/v1/org', { token, signal }),
  save: (token: string, upserts: OrgNodeIn[], deletes: string[]) =>
    request<{ created: string[]; updated: string[]; deleted: string[] }>('/api/v1/org/bulk', {
      method: 'POST',
      token,
      body: { upserts, deletes },
    }),
};
