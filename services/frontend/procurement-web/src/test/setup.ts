/**
 * Every test starts with the same items, requisitions, replenishment data, master data, people and
 * the rest of src/test/sample (what the app used to ship as samples). Items are registered once,
 * before the test files load.
 */
import { beforeEach } from 'vitest';
import { setOfflineRequisitions } from '../data/offlineRequisitions';
import { setOfflineReplenishment, type OfflineReplenishment } from '../data/offlineReplenishment';
import type { RequisitionItem } from '../types';
import fixture from './fixtures/requisitions.json';
import replenishment from './fixtures/replenishment.json';
import items from './fixtures/items.json';
import { registerItems, type NexacroItemInfo } from '../data/nexacroItems';
import { setOfflineData } from '../data/offlineData';
import { SAMPLE_LEC_REVIEWERS } from './sample/personnelData';
import {
  SAMPLE_EM_NOS, SAMPLE_LINES, SAMPLE_PARTS, SAMPLE_PERSONNEL, SAMPLE_PROCESSES, SAMPLE_PURCHASE_PREP, SAMPLE_TEAMS, SAMPLE_UNITS,
  SAMPLE_PERSONAS, sampleSgTargets, sampleStockIssues,
} from './sample/sampleData';

registerItems(items as NexacroItemInfo[]);

beforeEach(() => {
  setOfflineRequisitions(structuredClone(fixture) as RequisitionItem[]);
  setOfflineReplenishment(structuredClone(replenishment) as OfflineReplenishment);
  setOfflineData({
    processes: SAMPLE_PROCESSES, lines: SAMPLE_LINES, parts: SAMPLE_PARTS, units: SAMPLE_UNITS, teams: SAMPLE_TEAMS,
    personnel: SAMPLE_PERSONNEL, lecReviewers: SAMPLE_LEC_REVIEWERS, emNos: SAMPLE_EM_NOS,
    sg: () => sampleSgTargets(), stockIssues: (reqs) => sampleStockIssues(reqs), purchasePrep: SAMPLE_PURCHASE_PREP, personas: SAMPLE_PERSONAS,
  });
});
