/** A small made-up process for the Register tests: one machine, a unit and two assemblies on each of two lines. */
import type { EbomItemInfo, EbomProcess, EbomTarget } from '../../../types/ebom';

const target = (code: string, level: EbomTarget['level'], line: string, names: [string, string, string]): EbomTarget => ({
  code, level, line_id: line, machine: names[0], unit: names[1], assembly: names[2], name: names[2] || names[1] || names[0],
  similar_key: `${names[0].replace(/\d+$/, '')}|${names[1]}|${names[2]}`,
});

export const info = (item: string, extra: Partial<EbomItemInfo> = {}): EbomItemInfo => ({
  item, known: true, desc: `Part ${item}`, catalog_group: 'CAT1', maker: '', model: '', stop_po: false, disuse: false,
  onhand: 0, available: 0, part_group_id: null, models: [], substitute_group_id: null, ...extra,
});

export function sampleProcess(): EbomProcess {
  const targets = ['L1', 'L2'].flatMap((line, i) => {
    const m = `MCH000000${i + 1}`;
    return [
      target(m, 'MACHINE', line, [`Press ${i + 1}`, '', '']),
      target(`${m}U1`, 'UNIT', line, [`Press ${i + 1}`, 'Feeder', '']),
      target(`${m}U1A1`, 'ASSEMBLY', line, [`Press ${i + 1}`, 'Feeder', 'Roller']),
      target(`${m}U1A2`, 'ASSEMBLY', line, [`Press ${i + 1}`, 'Feeder', 'Belt']),
    ];
  });
  return {
    process: 'P1',
    targets,
    planned: { L1: ['M1'], L2: [] },
    codes: [{ item: 'C9', note: '', placed: 0, updated_at: '', updated_by: '' }],
    rows: [
      { target_code: 'MCH0000001U1A1', item: 'C1', qty: 2, note: '', effective: true, updated_at: 't1', updated_by: '' },
      { target_code: 'MCH0000002U1A1', item: 'C1', qty: 2, note: '', effective: true, updated_at: 't2', updated_by: '' },
    ],
    req_types: [{ id: 1, name: 'Bearing', note: '', categories: ['CAT1'], part_groups: [], targets: [{ target_code: 'MCH0000001', met: false }], updated_at: '', updated_by: '' }],
    items: [info('C1', { substitute_group_id: 'G1', models: ['M1'] }), info('C2', { substitute_group_id: 'G1' }), info('C9')],
    substitute_groups: [{ id: 'G1', name: 'Rollers', direction: 'TWO_WAY', note: '', codes: ['C1', 'C2'], primary: 'C1' }],
  };
}
