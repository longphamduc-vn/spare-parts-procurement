/**
 * Signed in, the server is the only source of every list: rows kept in the browser from an earlier
 * visit must not come back when the database was emptied, nor when the server cannot be read.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { LoginGate } from '../../components/auth/LoginGate';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../context/LanguageContext';
import { MasterDataProvider, useMasterData } from '../../context/MasterDataContext';
import { ProcurementProvider, useProcurement } from '../../context/ProcurementContext';
import { ReplenishmentProvider, useReplenishment } from '../../context/ReplenishmentContext';
import replenishment from '../fixtures/replenishment.json';
import {
  SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_PARTS, SAMPLE_PERSONNEL, SAMPLE_PROCESSES, SAMPLE_PURCHASE_PREP, SAMPLE_TEAMS, SAMPLE_UNITS,
} from '../sample/sampleData';
import { json, signIn, type Answer } from './signedIn';

/** What an earlier visit left in the browser, by storage key. */
const OLD_COPIES: Record<string, unknown> = {
  ops_procurement_processes_v1: SAMPLE_PROCESSES,
  ops_procurement_lines_v1: SAMPLE_LINES,
  ops_procurement_parts_v1: SAMPLE_PARTS,
  ops_procurement_units_v1: SAMPLE_UNITS,
  ops_procurement_departments_v1: [{ code: 'OLDDEPT', name: 'Old department' }],
  ops_procurement_teams_list: SAMPLE_TEAMS,
  ops_procurement_em_no_list_v2: SAMPLE_EM_NOS,
  ops_procurement_personnel_list_v3: SAMPLE_PERSONNEL,
  ops_procurement_replenishment_rules_v2: replenishment.rules,
  ops_procurement_substitute_groups_v1: replenishment.groups,
  ops_procurement_purchase_prep_v2: SAMPLE_PURCHASE_PREP,
  ops_procurement_item_custom_names: { QDAA76348: 'Old name' },
  ops_procurement_lead_times_v1: { QDAA76348: 30 },
};

let shown: Record<string, number>;
let settled: boolean;
let errors: (string | null)[];
const writes: string[] = [];

const Probe = () => {
  const p = useProcurement();
  const m = useMasterData();
  const r = useReplenishment();
  shown = {
    requisitions: p.requisitions.length, people: p.personnelList.length, teams: p.teamsList.length, equipment: p.emNoList.length,
    processes: m.processes.length, lines: m.lines.length, parts: m.parts.length, units: m.units.length, departments: m.departments.length,
    rules: r.rules.length, groups: r.groups.length, cart: r.cart.length,
    names: Object.keys(r.customNames).length, leadTimes: Object.keys(r.leadTimes).length,
  };
  settled = m.sync.mode === 'server' || m.sync.mode === 'error';
  errors = [p.requisitionsError, p.personnelError, m.sync.error, r.replenishmentError];
  return null;
};

async function openWithOldCopies(answer: Answer) {
  writes.length = 0;
  signIn('ADMIN', (path, method, body) => {
    if (method !== 'GET') writes.push(`${method} ${path}`);
    return answer(path, method, body);
  });
  for (const [key, value] of Object.entries(OLD_COPIES)) localStorage.setItem(`sso:${key}`, JSON.stringify(value)); // the keys of a signed-in user (data/dataMode.ts)
  render(
    <BrowserRouter><LanguageProvider><AuthProvider><LoginGate>
      <ProcurementProvider><MasterDataProvider><ReplenishmentProvider><Probe /></ReplenishmentProvider></MasterDataProvider></ProcurementProvider>
    </LoginGate></AuthProvider></LanguageProvider></BrowserRouter>,
  );
  await waitFor(() => expect(settled).toBe(true));
}

const nothing = () => Object.fromEntries(Object.keys(shown).map((k) => [k, 0]));

describe('lists of a signed-in user', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    settled = false;
  });

  it('are empty when the database is empty, whatever the browser still holds', async () => {
    await openWithOldCopies(() => undefined);
    await waitFor(() => expect(shown).toEqual(nothing()));
    expect(errors).toEqual([null, null, null, null]);
  });

  it('are empty, with the error, when the server cannot be read; nothing is written back', async () => {
    await openWithOldCopies(() => json({ detail: 'database is locked', code: 'DB' }, 503));
    await waitFor(() => expect(errors.every(Boolean)).toBe(true));
    await waitFor(() => expect(shown).toEqual(nothing()));
    expect(writes).toEqual([]);
  });
});
