import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomItemInfo, EbomTarget } from '../../../types/ebom';
import { buttonClass, inputClass } from '../../common/Drawer';
import { Panel } from '../../common/Panel';
import { useToast } from '../../common/Toast';
import { CHIP, CodeCell, MUTED } from '../ebomUi';
import { AddCodes } from './AddCodes';
import { addRows, familyRow } from './registerDraft';
import { matchesSearch, pathOf } from './registerModel';
import type { RegisterState } from './useRegister';

interface SimilarGroup {
  key: string;
  path: string;
  targets: EbomTarget[];
}

/** Targets grouped by similar key (same names on every line); groups holding the code first. */
function similarGroups(targets: readonly EbomTarget[], has: (code: string) => boolean): SimilarGroup[] {
  const map = new Map<string, SimilarGroup>();
  for (const t of targets) {
    const g = map.get(t.similar_key) ?? { key: t.similar_key, path: pathOf(t), targets: [] };
    g.targets.push(t);
    map.set(t.similar_key, g);
  }
  const holds = (g: SimilarGroup) => (g.targets.some((t) => has(t.code)) ? 0 : 1);
  return [...map.values()].sort((a, b) => holds(a) - holds(b) || a.path.localeCompare(b.path));
}

const GroupBlock: React.FC<{ group: SimilarGroup; picked: ReadonlySet<string>; onPick: (codes: string[], on: boolean) => void; qtyOn: (code: string) => number | undefined }> = ({ group, picked, onPick, qtyOn }) => {
  const { t } = useLanguage();
  const all = group.targets.every((x) => picked.has(x.code));
  return (
    <div className="py-2 space-y-1">
      <label className="flex items-center gap-2 font-semibold">
        <input type="checkbox" checked={all} onChange={() => onPick(group.targets.map((x) => x.code), !all)} />
        <span className="truncate" title={group.path}>{group.path}</span>
        <span className={CHIP}>{t('ebom.byCode.targets', { n: group.targets.length })}</span>
      </label>
      <div className="pl-6 grid grid-cols-2 xl:grid-cols-3 gap-1">
        {group.targets.map((x) => (
          <label key={x.code} className="flex items-center gap-1.5" title={x.code}>
            <input type="checkbox" checked={picked.has(x.code)} onChange={() => onPick([x.code], !picked.has(x.code))} />
            <span className="truncate">{x.machine}</span>
            <span className={`font-mono ${MUTED}`}>{x.line_id}</span>
            {qtyOn(x.code) !== undefined && <span className={CHIP}>{t('ebom.byCode.has', { qty: qtyOn(x.code) ?? 0 })}</span>}
          </label>
        ))}
      </div>
    </div>
  );
};

/** By code: one code and one quantity, put on many targets at once (ticking a machine or unit registers there). */
export const ByCodePanel: React.FC<{ state: RegisterState; canEdit: boolean; line: string; search: string }> = ({ state, canEdit, line, search }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const [code, setCode] = useState<EbomItemInfo | null>(null);
  const [qty, setQty] = useState(1);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const data = state.data;
  const qtyOn = (target: string) => (code ? familyRow(state.rows, state.infos, target, code.item)?.qty : undefined);
  const targets = useMemo(() => (data?.targets ?? []).filter((x) => (!line || x.line_id === line) && matchesSearch(x, search, state.rows)), [data, line, search, state.rows]);
  const groups = similarGroups(targets, (c) => qtyOn(c) !== undefined);
  if (!data) return null;
  const onPick = (codes: string[], on: boolean) => setPicked((p) => new Set(on ? [...p, ...codes] : [...p].filter((c) => !codes.includes(c))));
  const apply = () => {
    if (!code) return;
    const { draft, merged } = addRows(state.draft, data, { targets: [...picked], items: [code.item], qty, infos: state.infos });
    state.setDraft(draft);
    setPicked(new Set());
    notify(merged.length ? t('ebom.byCode.skipped', { n: merged.length }) : t('ebom.byCode.added', { n: picked.size }), merged.length ? { tone: 'warning' } : undefined);
  };
  return (
    <Panel className="p-4 space-y-3">
      <h3 className="font-bold text-sm">{t('ebom.byCode.title')}</h3>
      {canEdit && <AddCodes label={t('ebom.byCode.pick')} onAdd={(items) => (state.learn(items), setCode(items[0] ?? null))} />}
      {code && <CodeCell code={code.item} info={code} />}
      {code && canEdit && (
        <div className="flex items-center gap-2">
          <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} aria-label={t('ebom.col.qty')} className={`${inputClass} !w-24 text-right`} />
          <button type="button" onClick={apply} disabled={!picked.size} className={buttonClass.secondary}><Plus className="w-3.5 h-3.5" /> {t('ebom.byCode.apply', { n: picked.size })}</button>
        </div>
      )}
      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[60vh] overflow-y-auto">
        {groups.map((g) => <GroupBlock key={g.key} group={g} picked={picked} onPick={onPick} qtyOn={qtyOn} />)}
      </div>
    </Panel>
  );
};
