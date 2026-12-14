import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { normDept } from '../../../utils/orgMap';
import type { TeamConfig } from '../../../types/personnel';
import type { PartConfig, UnitConfig } from '../../../types/masterData';
import { ActiveBadge, CodeTags, ViewSwitch, useMasterView } from './masterUi';
import { DepartmentImportModal } from './DepartmentImportModal';
import { OrganisationGrid } from './OrganisationGrid';
import { TeamDrawer, emptyTeam, type TeamEditing } from './TeamDrawer';
import { InlineEditorRow, newPartDraft, newUnitDraft, partDraft, unitDraft, type InlineDraft } from './OrgInlineEditor';

/** Settings › Organisation: unified Team › Part › Unit hierarchy with inline editing & EMS import. */
export const OrganisationTab: React.FC<{ canEdit: boolean; canEditProcesses: boolean }> = ({ canEdit, canEditProcesses }) => {
  const { currentTeam, setCurrentTeam, personnelList } = useProcurement();
  const { t } = useLanguage();
  const { master, parts, units, processes, saveBatch } = useMasterData();
  const notify = useToast();
  const confirm = useConfirm();

  const [view, setView] = useMasterView();
  const [emsOpen, setEmsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [collapsedTeams, setCollapsedTeams] = useState<Record<string, boolean>>({});
  const [collapsedParts, setCollapsedParts] = useState<Record<string, boolean>>({});
  const [inline, setInline] = useState<InlineDraft | null>(null);

  const [editingTeam, setEditingTeam] = useState<TeamEditing | null>(null);

  const q = search.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!q) return null;
    const teamHit = (t: TeamConfig) =>
      [t.name, t.code, t.department, t.leadName].some((v) => v?.toLowerCase().includes(q));
    const partHit = (p: PartConfig) =>
      [p.name, p.code, p.department, p.note, ...p.processes].some((v) => v?.toLowerCase().includes(q));
    const unitHit = (u: UnitConfig) =>
      [u.name, u.code, u.department, u.note].some((v) => v?.toLowerCase().includes(q));
    return { teamHit, partHit, unitHit };
  }, [q]);

  const unassignedParts = useMemo(
    () => parts.filter((p) => !p.team || !master.teams.some((t) => t.id === p.team)),
    [parts, master.teams],
  );

  const toggleTeam = (id: string) => setCollapsedTeams((prev) => ({ ...prev, [id]: !prev[id] }));
  const togglePart = (code: string) => setCollapsedParts((prev) => ({ ...prev, [code]: !prev[code] }));

  const expandAll = () => {
    setCollapsedTeams({});
    setCollapsedParts({});
  };
  const collapseAll = () => {
    const tMap: Record<string, boolean> = {};
    for (const t of master.teams) tMap[t.id] = true;
    if (unassignedParts.length) tMap['__none__'] = true;
    const pMap: Record<string, boolean> = {};
    for (const p of parts) pMap[p.code] = true;
    setCollapsedTeams(tMap);
    setCollapsedParts(pMap);
  };

  // Adding or editing a part or unit happens in a row of the table.
  const startAddPart = (teamId: string) => {
    setCollapsedTeams((prev) => ({ ...prev, [teamId]: false }));
    setInline(newPartDraft(teamId));
  };
  const startEditPart = (p: PartConfig) => setInline(partDraft(p));
  const startAddUnit = (part: PartConfig) => {
    if (part.team) setCollapsedTeams((prev) => ({ ...prev, [part.team!]: false }));
    setCollapsedParts((prev) => ({ ...prev, [part.code]: false }));
    setInline(newUnitDraft(part));
  };
  const startEditUnit = (u: UnitConfig) => setInline(unitDraft(u));
  const renderInlineEditorRow = (indentClass: string, badge: string, badgeClass: string) =>
    inline && (
      <InlineEditorRow
        key={`${inline.kind}-${inline.originalCode ?? 'new'}-${inline.kind === 'part' ? inline.teamId : inline.partCode}`}
        draft={inline} onChange={setInline} onClose={() => setInline(null)} indentClass={indentClass} badge={badge} badgeClass={badgeClass} />
    );

  const deletePart = async (p: PartConfig) => {
    const childCount = units.filter((u) => u.part === p.code).length;
    if (childCount > 0) {
      notify(`Part ${p.name} has ${childCount} unit(s). Delete or move its units first.`);
      return;
    }
    const people = personnelList.filter((x) => x.isActive && normDept(x.department) === normDept(p.department) && !!p.department).length;
    if (!(await confirm({ title: `Delete part ${p.name} (${p.code})?`, danger: true, confirmLabel: 'Delete',
      details: people ? [`${people} active people are in its EMS department: they will have no team until it is linked again.`] : undefined }))) return;
    const errs = await saveBatch('parts', [], [p.code]);
    if (errs.length) notify(errs.map((e) => e.message).join(' · '));
    else notify(`Deleted part ${p.name}`);
  };

  const deleteUnit = async (u: UnitConfig) => {
    if (!(await confirm({ title: `Delete unit ${u.name} (${u.code})?`, danger: true, confirmLabel: 'Delete' }))) return;
    const errs = await saveBatch('units', [], [u.code]);
    if (errs.length) notify(errs.map((e) => e.message).join(' · '));
    else notify(`Deleted unit ${u.name}`);
  };

  const teamGroups: { team: TeamConfig | null; id: string; title: string; parts: PartConfig[] }[] = [
    ...master.teams.map((t) => ({
      team: t,
      id: t.id,
      title: t.name,
      parts: parts.filter((p) => p.team === t.id),
    })),
    ...(unassignedParts.length
      ? [{ team: null, id: '__none__', title: 'Unassigned (No Team)', parts: unassignedParts }]
      : []),
  ];

  const visibleGroups = teamGroups.filter((g) => {
    if (!matches) return true;
    if (g.team && matches.teamHit(g.team)) return true;
    return g.parts.some((p) => matches.partHit(p) || units.some((u) => u.part === p.code && matches.unitHit(u)));
  });

  return (
    <div className="space-y-3 text-xs">
      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 space-y-3">
        {/* Header & Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('settings.tabOrg', 'Organisation & Processes')}</h2>
            <p className="text-slate-500 dark:text-slate-400">
              {t('settings.orgSubtitle', 'Process · Team · Part · Unit ({{processes}} processes · {{teams}} teams · {{parts}} parts · {{units}} units). Edit directly in the spreadsheet, switch to hierarchy view, or load from EMS.', {
                processes: processes.length,
                teams: master.teams.length,
                parts: parts.length,
                units: units.length,
              })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ViewSwitch view={view} onChange={setView} />
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setEmsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <CloudDownload className="w-3.5 h-3.5" /> {t('settings.loadFromEms', 'Load from EMS')}
                </button>
                {view === 'list' && (
                  <button
                    type="button"
                    onClick={() => setEditingTeam({ draft: emptyTeam(), isNew: true, originalName: '' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('settings.addTeam', 'Add Team')}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {view === 'grid' ? (
          <OrganisationGrid canEditOrg={canEdit} canEditProcesses={canEditProcesses} />
        ) : (
          <>
        {/* Search & Expand/Collapse */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('settings.searchOrgPlaceholder', 'Search team, part, unit, code...')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <button type="button" onClick={expandAll} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300">
              {t('settings.expandAll', 'Expand all')}
            </button>
            <button type="button" onClick={collapseAll} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300">
              {t('settings.collapseAll', 'Collapse all')}
            </button>
          </div>
        </div>

        {/* Unified Hierarchy Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2.5 px-3 min-w-[260px]">Hierarchy (Team › Part › Unit)</th>
                <th className="py-2.5 px-3 w-32">Code</th>
                <th className="py-2.5 px-3 w-52">Processes / Lines</th>
                <th className="py-2.5 px-3 min-w-[180px]">EMS Department / Lead</th>
                <th className="py-2.5 px-3 w-20 text-center">Active</th>
                <th className="py-2.5 px-3 w-40">Note</th>
                {canEdit && <th className="py-2.5 px-3 w-40 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleGroups.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No matching team, part, or unit. Click "Add Team" or "Load from EMS".
                  </td>
                </tr>
              )}
              {visibleGroups.map((g) => {
                const isTeamOpen = matches ? true : !collapsedTeams[g.id];
                const teamParts = matches
                  ? g.parts.filter((p) => (g.team && matches.teamHit(g.team)) || matches.partHit(p) || units.some((u) => u.part === p.code && matches.unitHit(u)))
                  : g.parts;

                return (
                  <React.Fragment key={g.id}>
                    {/* LEVEL 0: TEAM ROW */}
                    <tr className="bg-slate-50/70 dark:bg-slate-800/30 hover:bg-slate-100/70 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleTeam(g.id)}
                            className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
                            aria-label={`Toggle ${g.title}`}
                          >
                            {isTeamOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                            TEAM
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">{g.title}</span>
                          {g.team?.id === currentTeam && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-label="current team" />
                          )}
                          <span className="text-[10px] text-slate-500 font-mono dark:text-slate-400">({teamParts.length}p)</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{g.team?.code ?? '—'}</td>
                      <td className="py-2.5 px-3">
                        {g.team ? (
                          <div className="space-y-0.5">
                            <CodeTags codes={g.team.assignedProcesses} max={5} empty="all" />
                            {g.team.assignedLines.length > 0 && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                Lines: {g.team.assignedLines.map((l) => l.replace('Line ', '')).join(', ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {g.team ? g.team.department || g.team.leadName || '—' : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {g.team ? <ActiveBadge active={g.team.active} /> : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                        {g.team && g.team.id !== currentTeam && (
                          <button
                            type="button"
                            onClick={() => setCurrentTeam(g.team!.id)}
                            className="text-[11px] font-semibold text-indigo-600 hover:underline"
                          >
                            Use as current
                          </button>
                        )}
                      </td>
                      {canEdit && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startAddPart(g.id)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 font-semibold text-[11px]"
                            >
                              <Plus className="w-3 h-3" /> Part
                            </button>
                            {g.team && (
                              <button
                                type="button"
                                onClick={() => setEditingTeam({ draft: { ...g.team! }, isNew: false, originalName: g.team!.name })}
                                className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 dark:text-slate-400"
                                title="Edit team"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>

                    {/* Inline New Part Row under this Team */}
                    {isTeamOpen && inline?.kind === 'part' && inline.isNew && inline.teamId === g.id &&
                      renderInlineEditorRow('pl-8', 'PART', 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300')}

                    {/* LEVEL 1: PART ROWS */}
                    {isTeamOpen &&
                      teamParts.map((p) => {
                        const isPartOpen = matches ? true : !collapsedParts[p.code];
                        const partUnits = units.filter((u) => u.part === p.code && (!matches || matches.partHit(p) || (g.team && matches.teamHit(g.team)) || matches.unitHit(u)));
                        const isEditingThisPart = inline?.kind === 'part' && !inline.isNew && inline.originalCode === p.code;

                        return (
                          <React.Fragment key={p.code}>
                            {isEditingThisPart ? (
                              renderInlineEditorRow('pl-8', 'PART', 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300')
                            ) : (
                              <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/20">
                                <td className="py-2 px-3 pl-8">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => togglePart(p.code)}
                                      className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
                                      aria-label={`Toggle ${p.name}`}
                                    >
                                      {isPartOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                    </button>
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                                      PART
                                    </span>
                                    <span className="font-semibold text-slate-800 dark:text-slate-100">{p.name}</span>
                                    <span className="text-[10px] text-slate-500 font-mono dark:text-slate-400">({partUnits.length}u)</span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{p.code}</td>
                                <td className="py-2 px-3">
                                  <CodeTags codes={p.processes} max={6} empty="none" />
                                </td>
                                <td className="py-2 px-3 text-slate-500 truncate max-w-[240px] dark:text-slate-400" title={p.department}>
                                  {p.department || '—'}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <ActiveBadge active={p.active} />
                                </td>
                                <td className="py-2 px-3 text-slate-500 truncate max-w-[160px] dark:text-slate-400" title={p.note}>
                                  {p.note || '—'}
                                </td>
                                {canEdit && (
                                  <td className="py-2 px-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => startAddUnit(p)}
                                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 font-semibold text-[11px]"
                                      >
                                        <Plus className="w-3 h-3" /> Unit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => startEditPart(p)}
                                        className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 dark:text-slate-400"
                                        title="Edit part"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void deletePart(p)}
                                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                        title="Delete part"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            )}

                            {/* Inline New Unit Row under this Part */}
                            {isPartOpen && inline?.kind === 'unit' && inline.isNew && inline.partCode === p.code &&
                              renderInlineEditorRow('pl-16', 'UNIT', 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300')}

                            {/* LEVEL 2: UNIT ROWS */}
                            {isPartOpen &&
                              partUnits.map((u) => {
                                const isEditingThisUnit = inline?.kind === 'unit' && !inline.isNew && inline.originalCode === u.code;
                                return isEditingThisUnit ? (
                                  <React.Fragment key={u.code}>
                                    {renderInlineEditorRow('pl-16', 'UNIT', 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300')}
                                  </React.Fragment>
                                ) : (
                                  <tr key={u.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/20">
                                    <td className="py-1.5 px-3 pl-16">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-slate-300 dark:text-slate-600 select-none">└</span>
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                          UNIT
                                        </span>
                                        <span className="text-slate-700 dark:text-slate-200">{u.name}</span>
                                      </div>
                                    </td>
                                    <td className="py-1.5 px-3 font-mono text-slate-500 dark:text-slate-400">{u.code}</td>
                                    <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400">—</td>
                                    <td className="py-1.5 px-3 text-slate-500 truncate max-w-[240px] dark:text-slate-400" title={u.department}>
                                      {u.department || '—'}
                                    </td>
                                    <td className="py-1.5 px-3 text-center">
                                      <ActiveBadge active={u.active} />
                                    </td>
                                    <td className="py-1.5 px-3 text-slate-500 truncate max-w-[160px] dark:text-slate-400" title={u.note}>
                                      {u.note || '—'}
                                    </td>
                                    {canEdit && (
                                      <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => startEditUnit(u)}
                                            className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 dark:text-slate-400"
                                            title="Edit unit"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => void deleteUnit(u)}
                                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                            title="Delete unit"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
          </>
        )}
      </div>

      {editingTeam && <TeamDrawer editing={editingTeam} onClose={() => setEditingTeam(null)} />}

      {emsOpen && (
        <DepartmentImportModal
          onClose={() => setEmsOpen(false)}
          onDone={(msg) => notify(msg)}
        />
      )}
    </div>
  );
};
