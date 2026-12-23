import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../context/LanguageContext';
import { FindInput } from '../common/FindInput';
import { FilterBar } from '../common/FilterBar';
import { FilterChips } from '../common/FilterChips';
import { usePermissions } from '../../hooks/usePermissions';
import { AlertTriangle, ArrowLeftRight, ArrowRight, Download, Edit3, FileDown, FileSpreadsheet, FileUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { SubstituteImportModal } from './SubstituteImportModal';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useToast } from '../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../common/Drawer';
import { NEXACRO_ITEMS_DB, lookupQCode } from '../../data/nexacroItems';
import type { SubstituteDirection, SubstituteGroup } from '../../types/replenishment';
import { parseCodeList } from '../../utils/qcodeFilters';
import { SUBSTITUTE_TEMPLATE, exportGroupsTable, findGroupConflicts, proposeGroupsFromEms } from '../../utils/substitutes';
import { stampedFileName } from '../../utils/csv';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { ReadOnlyNotice } from '../common/Tabs';

type DirectionFilter = 'ALL' | SubstituteDirection;

interface Draft {
  id?: string;
  name?: string;
  primaryCode: string;
  substitutesText: string;
  direction: SubstituteDirection;
  note: string;
}

/** Splits pasted/typed codes (comma, semicolon, tab, space, newline) onto separate lines immediately. */
function formatMultilineCodes(raw: string): string {
  const endsWithSep = /[\s,;]+$/.test(raw);
  const codes = parseCodeList(raw);
  if (codes.length === 0) return '';
  return endsWithSep ? `${codes.join('\n')}\n` : codes.join('\n');
}

const GroupDrawer: React.FC<{ draft: Draft; onClose: () => void }> = ({ draft: initial, onClose }) => {
  const { currentUser } = useProcurement();
  const { groups, saveGroup, customNames } = useReplenishment();
  const notify = useToast();
  const [draft, setDraft] = useState(initial);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const primary = draft.primaryCode.trim().toUpperCase();
  const substitutes = parseCodeList(draft.substitutesText).filter((c) => c !== primary);
  const codes = primary ? [primary, ...substitutes] : substitutes;
  const primaryItem = primary ? lookupQCode(primary) : undefined;
  const unknown = codes.filter((c) => !lookupQCode(c));
  const conflicts = findGroupConflicts(codes, groups, draft.id);

  const errors = [
    !primary && 'Primary Q-Code is required.',
    substitutes.length < 1 && 'Enter at least one substitute Q-Code.',
    unknown.length > 0 && `Not in catalog: ${unknown.join(', ')}`,
    ...conflicts.map((c) => `${c.code} is already mapped with "${c.otherGroupName}".`),
  ].filter(Boolean) as string[];

  const save = () => {
    const group: SubstituteGroup = {
      id: draft.id ?? newId('grp'),
      name: draft.name?.trim() || primary,
      direction: draft.direction,
      primaryCode: primary,
      codes,
      note: draft.note.trim() || undefined,
      createdBy: currentUser.employeeId,
      updatedAt: new Date().toISOString(),
    };
    saveGroup(group);
    notify(`Saved ${group.primaryCode}`);
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={draft.id ? `Edit ${primary || 'substitute'}` : 'New substitute'}
      subtitle="Matches the Excel template: Primary Q-Code, Substitute Q-Codes, Direction, Note"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={errors.length > 0} className={buttonClass.primary}>
            Save
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div>
          <label className={labelClass}>Primary Q-Code</label>
          <input
            value={draft.primaryCode}
            onChange={(e) => setDraft({ ...draft, primaryCode: e.target.value.toUpperCase() })}
            className={`${inputClass} font-mono`}
            placeholder="e.g. QCAB07457"
          />
          {primary && (
            <p className={`mt-1 text-[11px] truncate ${primaryItem ? 'text-slate-500 dark:text-slate-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {primaryItem ? customNames[primary] || primaryItem.description : 'Not in catalog'}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className={`${labelClass} !mb-0`}>Substitute Q-Codes</label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{substitutes.length} codes</span>
          </div>
          <textarea
            ref={textareaRef}
            rows={5}
            value={draft.substitutesText}
            onChange={(e) => setDraft({ ...draft, substitutesText: formatMultilineCodes(e.target.value) })}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (!text) return;
              e.preventDefault();
              const el = e.currentTarget;
              const start = el.selectionStart ?? draft.substitutesText.length;
              const end = el.selectionEnd ?? draft.substitutesText.length;
              const merged = `${draft.substitutesText.slice(0, start)}\n${text}\n${draft.substitutesText.slice(end)}`;
              const next = formatMultilineCodes(merged);
              setDraft({ ...draft, substitutesText: next });
              requestAnimationFrame(() => {
                const target = textareaRef.current;
                if (!target) return;
                target.focus();
                target.setSelectionRange(next.length, next.length);
                target.scrollTop = target.scrollHeight;
              });
            }}
            onBlur={() => substitutes.length > 0 && setDraft((d) => ({ ...d, substitutesText: parseCodeList(d.substitutesText).filter((c) => c !== primary).join('\n') }))}
            placeholder="One per line, or paste from Excel (e.g. QDAB76216, QDAB76217)"
            className={`${inputClass} font-mono resize-none overflow-y-auto`}
          />
        </div>

        <div>
          <label className={labelClass}>Direction</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, direction: 'TWO_WAY' })}
              aria-pressed={draft.direction === 'TWO_WAY'}
              className={`text-left p-2.5 rounded-xl border transition-colors ${
                draft.direction === 'TWO_WAY'
                  ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500/30'
                  : 'border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                TWO_WAY
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Every code can replace every other code.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDraft({ ...draft, direction: 'ONE_WAY' })}
              aria-pressed={draft.direction === 'ONE_WAY'}
              className={`text-left p-2.5 rounded-xl border transition-colors ${
                draft.direction === 'ONE_WAY'
                  ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-500/30'
                  : 'border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ArrowRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                ONE_WAY
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Primary code replaces the others (e.g. EOL → new model).
              </p>
            </button>
          </div>
        </div>

        <div>
          <label className={labelClass}>Note</label>
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={inputClass} placeholder="Optional, e.g. Same fit, approved by QA" />
        </div>

        {errors.length > 0 && (
          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 space-y-1">
            {errors.map((e) => (
              <div key={e} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {e}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
};

/** `actionsSlot`: where the screen's tab line takes this tab's actions (else they sit above the list). */
export const SubstituteGroupsTab: React.FC<{ actionsSlot?: HTMLElement | null }> = ({ actionsSlot }) => {
  const { t } = useLanguage();
  const { currentUser } = useProcurement();
  const canEdit = usePermissions().editSubstituteGroups;
  const { groups, saveGroups, removeGroup, saveGroup, customNames } = useReplenishment();
  const notify = useToast();
  const download = useDownloadTable();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('ALL');
  const [importing, setImporting] = useState(false);

  const proposals = useMemo(() => proposeGroupsFromEms(Object.values(NEXACRO_ITEMS_DB), groups), [groups]);

  const twoWayCount = useMemo(() => groups.filter((g) => g.direction === 'TWO_WAY').length, [groups]);
  const oneWayCount = groups.length - twoWayCount;

  const visible = groups.filter((g) => {
    if (directionFilter !== 'ALL' && g.direction !== directionFilter) return false;
    const q = query.trim().toLowerCase();
    return (
      !q ||
      g.primaryCode.toLowerCase().includes(q) ||
      g.name.toLowerCase().includes(q) ||
      g.codes.some((c) => c.toLowerCase().includes(q)) ||
      (g.note ?? '').toLowerCase().includes(q)
    );
  });

  const fromProposal = (p: (typeof proposals)[number], index: number): SubstituteGroup => ({
    id: newId('grp'),
    name: `EMS-${p.primaryCode}${proposals.length > 1 ? `-${index + 1}` : ''}`,
    direction: p.direction,
    primaryCode: p.primaryCode,
    codes: p.codes,
    note: p.reason,
    createdBy: currentUser.employeeId,
    updatedAt: new Date().toISOString(),
  });

  const spreadsheetItems: MenuItem[] = [
    {
      id: 'export',
      label: t('setup.menu.export'),
      icon: <Download className="w-3.5 h-3.5" />,
      onSelect: () => {
        const table = exportGroupsTable(groups);
        const hints = Object.fromEntries(SUBSTITUTE_TEMPLATE[0].map((_, i) => [i, t(`substituteImport.col${i}`)]));
        download(stampedFileName('substitute_groups', 'xlsx'), table, 'Substitute groups', {
          columnHints: true,
          required: [0, 1],
          hints,
        });
      },
      disabled: groups.length === 0,
    },
    ...(canEdit
      ? [
          {
            id: 'template',
            label: t('setup.menu.template'),
            icon: <FileDown className="w-3.5 h-3.5" />,
            onSelect: () => {
              const hints = Object.fromEntries(SUBSTITUTE_TEMPLATE[0].map((_, i) => [i, t(`substituteImport.col${i}`)]));
              download(stampedFileName('substitute_groups_template', 'xlsx'), SUBSTITUTE_TEMPLATE, 'Substitute groups', {
                columnHints: true,
                required: [0, 1],
                hints,
              });
            },
          },
          {
            id: 'import',
            label: t('setup.menu.import'),
            icon: <FileUp className="w-3.5 h-3.5" />,
            onSelect: () => setImporting(true),
          },
        ]
      : []),
  ];

  // The screen's actions sit on the tab line, as in Part lookup; the card below finds.
  const actions = (
    <>
      <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">{t('groups.shown', { shown: visible.length, total: groups.length })}</span>
      <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={spreadsheetItems} />
      {canEdit && (
        <button
          type="button"
          onClick={() => setDraft({ primaryCode: '', substitutesText: '', direction: 'TWO_WAY', note: '' })}
          className={`${buttonClass.primary} whitespace-nowrap`}
        >
          <Plus className="w-3.5 h-3.5" /> {t('groups.newGroup')}
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-3 text-xs">
      {actionsSlot ? createPortal(actions, actionsSlot) : <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      <FilterBar>
        <FindInput
          value={query}
          onChange={setQuery}
          placeholder={t('groups.findPlaceholder')}
          aria-label={t('groups.find')}
          clearLabel={t('qcode.clearSearch')}
          className="w-full sm:w-72"
        />
        <FilterChips<DirectionFilter>
          ariaLabel="Direction"
          active={directionFilter}
          onChange={setDirectionFilter}
          chips={[
            { id: 'ALL', label: t('common.all', 'All'), count: groups.length },
            { id: 'TWO_WAY', label: 'TWO_WAY', count: twoWayCount },
            { id: 'ONE_WAY', label: 'ONE_WAY', count: oneWayCount },
          ]}
        />
      </FilterBar>

      {!canEdit && <ReadOnlyNotice>{t('groups.readOnly')}</ReadOnlyNotice>}

      {canEdit && proposals.length > 0 && (
        <section className="p-3 rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="font-bold text-violet-900 dark:text-violet-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> {t('groups.emsSuggested', { n: proposals.length })}
            </div>
            <button
              type="button"
              onClick={() => {
                saveGroups(proposals.map(fromProposal));
                notify(t('groups.emsCreated', { n: proposals.length }));
              }}
              className={buttonClass.secondary}
            >
              {t('groups.emsCreateAll')}
            </button>
          </div>
          {proposals.map((p, i) => (
            <div key={p.codes.join()} className="flex items-center justify-between gap-2 bg-surface/80 dark:bg-slate-900/70 border border-violet-100 dark:border-violet-900/50 rounded-lg px-3 py-1.5">
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                {p.direction === 'ONE_WAY'
                  ? p.codes.filter((c) => c !== p.primaryCode).join(', ') + ' → ' + p.primaryCode
                  : p.codes.join(' ⇄ ')}
              </span>
              <span className="text-slate-500 flex-1 truncate dark:text-slate-400">{p.reason}</span>
              <button
                type="button"
                onClick={() => {
                  const g = fromProposal(p, i);
                  setDraft({
                    name: g.name,
                    primaryCode: g.primaryCode,
                    substitutesText: g.codes.filter((c) => c !== g.primaryCode).join('\n'),
                    direction: g.direction,
                    note: g.note ?? '',
                  });
                }}
                className="font-semibold text-violet-700 dark:text-violet-300 hover:underline shrink-0"
              >
                {t('groups.emsReview')}
              </button>
            </div>
          ))}
        </section>
      )}

      {visible.length === 0 ? (
        <div className="py-12 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 text-center text-slate-500 dark:text-slate-400">
          <ArrowLeftRight className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
          {groups.length === 0
            ? 'No substitute groups yet. Create one, accept an EMS suggestion, or import a list of interchangeable codes.'
            : 'No groups match the search.'}
        </div>
      ) : (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 whitespace-nowrap">Primary Q-Code</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Substitute Q-Codes</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Direction</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Note</th>
                {canEdit && <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map((g) => {
                const primaryItem = lookupQCode(g.primaryCode);
                const subs = g.codes.filter((c) => c !== g.primaryCode);
                return (
                  <tr key={g.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 align-top">
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{g.primaryCode}</div>
                      {primaryItem && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                          {customNames[g.primaryCode] || primaryItem.description}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap gap-1">
                        {subs.map((code) => (
                          <span
                            key={code}
                            title={customNames[code] || lookupQCode(code)?.description || 'Not in catalog'}
                            className="font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                          >
                            {code}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          g.direction === 'TWO_WAY'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {g.direction === 'TWO_WAY' ? (
                          <>
                            <ArrowLeftRight className="w-2.5 h-2.5" /> TWO_WAY
                          </>
                        ) : (
                          <>
                            <ArrowRight className="w-2.5 h-2.5" /> ONE_WAY
                          </>
                        )}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400 max-w-[280px]">
                      {g.note || <span className="text-slate-300 dark:text-slate-600">—</span>}
                    </td>
                    {canEdit && (
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                id: g.id,
                                name: g.name,
                                primaryCode: g.primaryCode,
                                substitutesText: subs.join('\n'),
                                direction: g.direction,
                                note: g.note ?? '',
                              })
                            }
                            className={buttonClass.ghost}
                            title="Edit"
                            aria-label={`Edit ${g.primaryCode}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              removeGroup(g.id);
                              notify(`Deleted ${g.primaryCode}`, { undo: () => saveGroup(g) });
                            }}
                            className={buttonClass.ghost}
                            title="Delete"
                            aria-label={`Delete ${g.primaryCode}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {draft && <GroupDrawer key={draft.id ?? 'new'} draft={draft} onClose={() => setDraft(null)} />}
      {importing && <SubstituteImportModal onClose={() => setImporting(false)} />}
    </div>
  );
};
