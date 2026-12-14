/**
 * Writes the web's sample master data and People as procurement-api seed files
 * (services/backend/procurement-api/seed/sample/*.json), in the API's row format.
 *
 *   npx vite-node scripts/export-sample-seed.ts
 *
 * `procurement-api seed-sample` loads them into an empty sample database. The sample requisitions,
 * rules, substitute groups, custom names and lead times (seed/sample/requisitions.json, rules.json,
 * substitute-groups.json, item-notes.json) are kept there as data: the web no longer generates them.
 * config.json holds the sample shared settings (LEC reviewers, SG targets of Oct 2026 - Mar 2027),
 * loaded only for a key the server has not saved yet.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_PARTS, SAMPLE_PERSONNEL, SAMPLE_TEAMS, SAMPLE_UNITS,
  sampleSgTargets,
} from '../src/test/sample/sampleData';
import { SAMPLE_LEC_REVIEWERS } from '../src/test/sample/personnelData';
import { emNoToApi, lineToApi, partToApi, processToApi, teamToApi, unitToApi } from '../src/services/masterApi';
import { toApi as personToApi } from '../src/services/personnelSync';
import { DEFAULT_PROCESSES } from '../src/utils/masterData';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../../backend/procurement-api/seed/sample');
mkdirSync(out, { recursive: true });

// File name = master-data kind of the API; listed in load order (each refers to the ones before).
// One Tech department holds the sample teams (docs/plans/permissions-plan.md).
const SAMPLE_DEPARTMENT = 'TECH-1';
const files: Record<string, unknown[]> = {
  departments: [
    { code: SAMPLE_DEPARTMENT, name: 'Tech Team 1', kind: 'TECH', active: true, note: '' },
    { code: 'TECH-2', name: 'Tech Team 2', kind: 'TECH', active: true, note: '' },
    { code: 'PURCHASE', name: 'Purchase Team', kind: 'SUPPORT', active: true, note: '' },
    { code: 'COST', name: 'Cost Team', kind: 'SUPPORT', active: true, note: '' },
  ],
  processes: DEFAULT_PROCESSES.map(processToApi),
  lines: SAMPLE_LINES.map(lineToApi),
  teams: SAMPLE_TEAMS.map((t) => ({ ...teamToApi(t), dept_code: SAMPLE_DEPARTMENT })),
  parts: SAMPLE_PARTS.map(partToApi),
  units: SAMPLE_UNITS.map(unitToApi),
  'em-nos': SAMPLE_EM_NOS.map(emNoToApi),
  personnel: SAMPLE_PERSONNEL.map(personToApi),
};

for (const [name, rows] of Object.entries(files)) {
  writeFileSync(resolve(out, `${name}.json`), `${JSON.stringify(rows, null, 1)}\n`, 'utf8');
  console.log(`${name}.json: ${rows.length} rows`);
}

// Settings key of the API -> value as the web keeps it. SG targets of a fixed month, so the
// file is the same on every export.
const config = {
  'lec-reviewers': SAMPLE_LEC_REVIEWERS,
  'sg-targets': sampleSgTargets(new Date(Date.UTC(2026, 11, 1))),
};
writeFileSync(resolve(out, 'config.json'), `${JSON.stringify(config, null, 1)}
`, 'utf8');
console.log(`config.json: ${Object.keys(config).length} settings`);
