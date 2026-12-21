/**
 * EBOM Excel export (docs/plans/ebom-plan.md 8.6): three sheets for a process, or the targets of the
 * current filter: Registration, Required types, Parts. Export only; the import comes later.
 */
import type { EbomItemInfo, EbomProcess, EbomTarget } from '../types/ebom';
import { labelOfCode, pathOf } from '../components/ebom/register/registerModel';
import type { XlsxCell, XlsxSheet } from './xlsx';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface EbomExportLists {
  categoryName: (id: string) => string;
  partGroupName: (id: number | null) => string;
}

type Rows = XlsxCell[][];

const substitutesOf = (data: EbomProcess, info: EbomItemInfo | undefined) =>
  data.substitute_groups.find((g) => g.id === info?.substitute_group_id)?.codes.filter((c) => c !== info?.item) ?? [];

function registrationRows(data: EbomProcess, targets: readonly EbomTarget[], infos: ReadonlyMap<string, EbomItemInfo>, t: Translate): Rows {
  const byCode = new Map(targets.map((x) => [x.code, x]));
  const head = ['process', 'level', 'name', 'target', 'code', 'substitutes', 'qty', 'models'].map((k) => t(`ebom.export.reg.${k}`));
  const body = data.rows
    .filter((r) => byCode.has(r.target_code))
    .map((r) => {
      const target = byCode.get(r.target_code) as EbomTarget;
      const info = infos.get(r.item);
      return [data.process, t(`ebom.level.${target.level}`), pathOf(target), r.target_code, r.item, substitutesOf(data, info).join(', '), r.qty, info?.models.join(', ') ?? ''];
    });
  return [head, ...body];
}

function reqTypeRows(data: EbomProcess, targets: readonly EbomTarget[], lists: EbomExportLists, t: Translate): Rows {
  const shown = new Set(targets.map((x) => x.code));
  const head = ['type', 'categories', 'partGroups', 'name', 'target', 'status'].map((k) => t(`ebom.export.req.${k}`));
  const body = data.req_types.flatMap((type) =>
    type.targets
      .filter((x) => shown.has(x.target_code))
      .map((x) => [
        type.name,
        type.categories.map(lists.categoryName).join(', '),
        type.part_groups.map(lists.partGroupName).join(', '),
        labelOfCode(data.targets, x.target_code),
        x.target_code,
        t(x.met ? 'ebom.req.met' : 'ebom.req.missing'),
      ]),
  );
  return [head, ...body];
}

function partRows(data: EbomProcess, items: readonly string[], infos: ReadonlyMap<string, EbomItemInfo>, lists: EbomExportLists, t: Translate): Rows {
  const head = ['code', 'name', 'category', 'partGroup', 'models', 'substituteGroup'].map((k) => t(`ebom.export.parts.${k}`));
  const body = items.map((item) => {
    const info = infos.get(item);
    const group = data.substitute_groups.find((g) => g.id === info?.substitute_group_id);
    return [item, info?.desc ?? '', lists.categoryName(info?.catalog_group ?? ''), lists.partGroupName(info?.part_group_id ?? null), info?.models.join(', ') ?? '', group?.name ?? ''];
  });
  return [head, ...body];
}

/** The three sheets for `targets` (all of the process when no filter): codes are those of their rows, plus the process codes. */
export function ebomSheets(data: EbomProcess, targets: readonly EbomTarget[], lists: EbomExportLists, t: Translate): XlsxSheet[] {
  const infos = new Map(data.items.map((i) => [i.item, i] as const));
  const shown = new Set(targets.map((x) => x.code));
  const all = targets.length === data.targets.length;
  const items = [...new Set([...data.rows.filter((r) => shown.has(r.target_code)).map((r) => r.item), ...(all ? data.codes.map((c) => c.item) : [])])].sort();
  return [
    { name: t('ebom.export.sheet.registration'), rows: registrationRows(data, targets, infos, t) },
    { name: t('ebom.export.sheet.reqTypes'), rows: reqTypeRows(data, targets, lists, t) },
    { name: t('ebom.export.sheet.parts'), rows: partRows(data, items, infos, lists, t), options: { textCols: [0] } },
  ];
}
