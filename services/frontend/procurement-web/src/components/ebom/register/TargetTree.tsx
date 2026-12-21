import React, { useMemo } from 'react';
import { ChevronDown, ChevronRight, ListChecks } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomTarget } from '../../../types/ebom';
import { Panel } from '../../common/Panel';
import { CHIP, MUTED } from '../ebomUi';
import type { ShownRow } from './registerDraft';
import { childrenOf, matchesSearch, missingOf } from './registerModel';
import type { RegisterState } from './useRegister';

const ITEM = 'w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-left';
/** Indent of a machine, unit and assembly. */
const INDENT = ['!pl-2', '!pl-6', '!pl-10'];
const itemClass = (on: boolean) => `${ITEM} ${on ? 'bg-blue-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`;

const countOwn = (rows: readonly ShownRow[], code: string) => rows.filter((r) => r.state !== 'deleted' && r.target_code === code).length;

const Node: React.FC<{ target: EbomTarget; depth: number; rows: readonly ShownRow[]; selected: string; open?: boolean; missing?: string[]; onSelect: (c: string) => void }> = ({ target: t, depth, rows, selected, open, missing, onSelect }) => {
  const { t: tr } = useLanguage();
  const on = selected === t.code;
  const n = countOwn(rows, t.code);
  return (
    <button type="button" onClick={() => onSelect(t.code)} aria-current={on || undefined} className={`${itemClass(on)} ${INDENT[depth]}`}>
      {open === undefined ? <span className="w-3.5" /> : open ? <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
      <span className="font-mono font-semibold shrink-0">{t.code}</span>
      <span className={`truncate flex-1 ${on ? '' : MUTED}`} title={t.name}>{t.name}</span>
      {depth === 0 && <span className={`font-mono shrink-0 ${on ? '' : MUTED}`}>{t.line_id}</span>}
      {!!missing?.length && <span className={CHIP} title={missing.join(', ')}>{tr('ebom.tree.missing', { n: missing.length })}</span>}
      <span className={`tabular-nums shrink-0 ${on ? '' : MUTED}`}>{n ? n : tr('ebom.tree.none')}</span>
    </button>
  );
};

/** A machine, and when it holds the selection, its units and assemblies. */
const MachineNodes: React.FC<{ machine: EbomTarget; state: RegisterState; onSelect: (c: string) => void }> = ({ machine, state, onSelect }) => {
  const targets = state.data?.targets ?? [];
  const open = state.selected.startsWith(machine.code);
  const units = open ? childrenOf(targets, machine.code) : [];
  return (
    <>
      <Node target={machine} depth={0} rows={state.rows} selected={state.selected} open={open} missing={state.data ? missingOf(state.data, machine.code) : []} onSelect={onSelect} />
      {units.map((u) => (
        <React.Fragment key={u.code}>
          <Node target={u} depth={1} rows={state.rows} selected={state.selected} onSelect={onSelect} />
          {u.level === 'UNIT' && childrenOf(targets, u.code).map((a) => <Node key={a.code} target={a} depth={2} rows={state.rows} selected={state.selected} onSelect={onSelect} />)}
        </React.Fragment>
      ))}
    </>
  );
};

/** Left of Register: the codes of the process, then the machines of the line filter that match the search. */
export const TargetTree: React.FC<{ state: RegisterState; line: string; search: string }> = ({ state, line, search }) => {
  const { t } = useLanguage();
  const targets = useMemo(() => state.data?.targets ?? [], [state.data]);
  const machines = targets.filter((m) => m.level === 'MACHINE' && (!line || m.line_id === line)
    && targets.some((x) => x.code.startsWith(m.code) && matchesSearch(x, search, state.rows)));
  const codes = state.data?.codes ?? [];
  const open = codes.filter((c) => !c.placed).length;
  return (
    <Panel className="p-2 space-y-0.5 max-h-[75vh] overflow-y-auto" aria-label={t('ebom.tree.label')}>
      <button type="button" onClick={() => state.setSelected('')} className={itemClass(state.selected === '')}>
        <ListChecks className="w-3.5 h-3.5 shrink-0" />
        <span className="font-semibold flex-1">{t('ebom.processCodes.title')}</span>
        <span className="tabular-nums">{t('ebom.tree.codes', { n: codes.length, open })}</span>
      </button>
      {machines.map((m) => <MachineNodes key={m.code} machine={m} state={state} onSelect={state.setSelected} />)}
      {state.data && machines.length === 0 && <p className={`px-2 py-3 ${MUTED}`}>{targets.length ? t('ebom.tree.noMatch') : t('ebom.tree.empty')}</p>}
    </Panel>
  );
};
