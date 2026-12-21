import React, { useMemo, useState } from 'react';
import { PackageSearch, Plus } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { PartCode } from '../../../types/ebom';
import { EmptyState } from '../../common/EmptyState';
import { ChipStrip, FilterBar } from '../../common/FilterBar';
import { FilterChips } from '../../common/FilterChips';
import { FindInput } from '../../common/FindInput';
import { inputClass } from '../../common/Drawer';
import { Panel } from '../../common/Panel';
import { ProcessPicker } from '../../setup/ProcessPicker';
import { CodeCell, MUTED, NUM, ProcessSelect, TABLE, TBODY, TD, TH, THEAD } from '../ebomUi';
import { CODE_CHIPS, groupNames, matchesChip, matchesFind, setGroup, setModels, type CodeChip, type CodesDraft } from './codesDraft';
import type { PartsState } from './usePartsData';

const LIST_ID = 'ebom-part-group-names';
const COLUMNS = [['code', 'w-64'], ['category', 'w-40'], ['group', 'w-48'], ['models', 'w-48'], ['substitute', 'w-44'], ['stock', 'w-20 text-right'], ['targets', 'w-20 text-right']] as const;

interface RowCtx {
  canEdit: boolean;
  canEditSubstitutes: boolean;
  modelChoices: readonly string[];
  substituteName: (id: string) => string;
  onGroup: (code: PartCode, name: string) => void;
  onModels: (code: PartCode, next: string[]) => void;
  onSubstitute: (code: PartCode) => void;
}

const SubstituteCell: React.FC<{ code: PartCode; ctx: RowCtx }> = ({ code, ctx }) => {
  const { t } = useLanguage();
  const id = code.substitute_group_id;
  if (id) {
    return (
      <button type="button" onClick={() => ctx.onSubstitute(code)} className="max-w-full truncate font-semibold text-blue-600 hover:underline" title={ctx.substituteName(id)}>
        {ctx.substituteName(id)}
      </button>
    );
  }
  if (!ctx.canEditSubstitutes) return <span className={MUTED}>—</span>;
  return (
    <button type="button" onClick={() => ctx.onSubstitute(code)} className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline">
      <Plus className="w-3 h-3" /> {t('ebomParts.codes.newSubstitute')}
    </button>
  );
};

const CodeRow: React.FC<{ code: PartCode; group: string; models: readonly string[]; changed: boolean; ctx: RowCtx }> = ({ code, group, models, changed, ctx }) => {
  const { t } = useLanguage();
  return (
    <tr className={changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}>
      <td className={TD}><CodeCell code={code.item} info={code} /></td>
      <td className={`${TD} truncate ${MUTED}`} title={code.catalog_group}>{code.catalog_group || '—'}</td>
      <td className={TD}>
        <input value={group} list={LIST_ID} disabled={!ctx.canEdit} onChange={(e) => ctx.onGroup(code, e.target.value)}
          aria-label={t('ebomParts.codes.groupOf', { code: code.item })} placeholder={t('ebomParts.codes.noGroup')} className={`${inputClass} !py-1`} />
      </td>
      <td className={TD}>
        <ProcessPicker value={models} choices={ctx.modelChoices} onChange={(next) => ctx.onModels(code, next)} disabled={!ctx.canEdit}
          label={t('ebomParts.codes.modelsOf', { code: code.item })} nameOf={(m) => m} noneText={t('ebomParts.codes.allModels')} />
      </td>
      <td className={TD}><SubstituteCell code={code} ctx={ctx} /></td>
      <td className={`${TD} ${NUM}`} title={t('ebomParts.codes.onhand', { n: code.onhand ?? '—' })}>{code.available ?? '—'}</td>
      <td className={`${TD} ${NUM}`} title={code.processes.join(', ')}>{code.targets}</td>
    </tr>
  );
};

/** The other codes of the part group just chosen, with their models: they may need the same models. */
const SameGroupHint: React.FC<{ name: string; codes: readonly PartCode[]; names: ReadonlyMap<string, string> }> = ({ name, codes, names }) => {
  const { t } = useLanguage();
  const members = codes.filter((c) => (names.get(c.item) ?? '').toLowerCase() === name.toLowerCase());
  if (members.length < 2) return null;
  const list = members.map((c) => `${c.item} (${c.models.join(', ') || t('ebomParts.codes.allModels')})`).join(' · ');
  return <p className={`px-3 py-2 border-t border-slate-100 dark:border-slate-800 ${MUTED}`}>{t('ebomParts.codes.sameGroup', { name, list })}</p>;
};

export interface CodesPanelProps {
  process: string;
  onProcess: (code: string) => void;
  state: PartsState;
  draft: CodesDraft;
  onDraft: (draft: CodesDraft) => void;
  canEdit: boolean;
  canEditSubstitutes: boolean;
  onSubstitute: (code: PartCode) => void;
}

/** Filters of the table: find and quick chips with counts. */
function useCodeFilters(codes: readonly PartCode[], names: ReadonlyMap<string, string>) {
  const [find, setFind] = useState('');
  const [chip, setChip] = useState<CodeChip>('all');
  const found = useMemo(() => codes.filter((c) => matchesFind(c, names.get(c.item) ?? '', find)), [codes, names, find]);
  const counts = useMemo(() => Object.fromEntries(CODE_CHIPS.map((k) => [k, found.filter((c) => matchesChip(c, names.get(c.item) ?? '', k)).length])), [found, names]);
  const rows = found.filter((c) => matchesChip(c, names.get(c.item) ?? '', chip));
  return { find, setFind, chip, setChip, counts, rows };
}

/** Every code of the process (process codes and rows), with its part group and models edited in place. */
export const CodesPanel: React.FC<CodesPanelProps> = ({ process, onProcess, state, draft, onDraft, canEdit, canEditSubstitutes, onSubstitute }) => {
  const { t } = useLanguage();
  const codes = useMemo(() => state.parts?.codes ?? [], [state.parts]);
  const stored = useMemo(() => groupNames(codes, state.groups ?? []), [codes, state.groups]);
  const names = useMemo(() => new Map([...stored, ...draft.groups]), [stored, draft.groups]);
  const filters = useCodeFilters(codes, names);
  const [hint, setHint] = useState('');
  const groupsById = new Map((state.parts?.substitute_groups ?? []).map((g) => [g.id, g.name]));
  const ctx: RowCtx = {
    canEdit, canEditSubstitutes, onSubstitute,
    modelChoices: (state.parts?.models ?? []).map((m) => m.model_code),
    substituteName: (id) => groupsById.get(id) ?? id,
    onGroup: (code, name) => (onDraft(setGroup(draft, stored.get(code.item) ?? '', code.item, name)), setHint(name.trim())),
    onModels: (code, next) => onDraft(setModels(draft, code.models, code.item, next)),
  };
  const empty = state.loading && !state.parts ? t('common.loading') : codes.length ? t('ebomParts.codes.noMatch') : t('ebomParts.codes.empty');
  return (
    <>
      <FilterBar>
        <FindInput value={filters.find} onChange={filters.setFind} placeholder={t('ebomParts.codes.find')} aria-label={t('ebomParts.codes.find')} clearLabel={t('setup.clearFind')} className="w-full sm:flex-1 sm:max-w-md min-w-[220px]" />
        <ProcessSelect value={process} onChange={onProcess} />
      </FilterBar>
      <Panel className="overflow-hidden">
        <ChipStrip>
          <FilterChips chips={CODE_CHIPS.map((id) => ({ id, label: t(`ebomParts.codes.chip.${id}`), count: filters.counts[id] }))} active={filters.chip} onChange={filters.setChip} ariaLabel={t('setup.filters')} />
        </ChipStrip>
        <datalist id={LIST_ID}>{(state.groups ?? []).map((g) => <option key={g.id} value={g.name} />)}</datalist>
        <div className="overflow-x-auto">
          <table className={`${TABLE} min-w-[1100px]`} aria-label={t('ebomParts.codes.title')}>
            <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebomParts.codes.col.${key}`)}</th>)}</tr></thead>
            <tbody className={TBODY}>
              {filters.rows.length === 0 && <EmptyState icon={PackageSearch} colSpan={COLUMNS.length}>{empty}</EmptyState>}
              {filters.rows.map((c) => (
                <CodeRow key={c.item} code={c} group={names.get(c.item) ?? ''} models={draft.models.get(c.item) ?? c.models}
                  changed={draft.groups.has(c.item) || draft.models.has(c.item)} ctx={ctx} />
              ))}
            </tbody>
          </table>
        </div>
        {hint && <SameGroupHint name={hint} codes={codes} names={names} />}
      </Panel>
    </>
  );
};
