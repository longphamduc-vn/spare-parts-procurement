import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../context/LanguageContext';
import { FindInput } from '../common/FindInput';
import { usePermissions } from '../../hooks/usePermissions';
import { AlertTriangle, ArrowLeftRight, ArrowRight, Download, Edit3, FileDown, FileSpreadsheet, FileUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { SubstituteImportModal } from './SubstituteImportModal';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useToast } from '../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../common/Drawer';
import { InterlockBadges } from '../qcode/ItemBadges';
import { NEXACRO_ITEMS_DB, lookupQCode } from '../../data/nexacroItems';
import type { SubstituteDirection, SubstituteGroup } from '../../types/replenishment';
import { parseCodeList } from '../../utils/qcodeFilters';
import { SUBSTITUTE_TEMPLATE, exportGroupsTable, findGroupConflicts, proposeGroupsFromEms } from '../../utils/substitutes';
import { stampedFileName } from '../../utils/csv';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { ReadOnlyNotice } from '../common/Tabs';


interface Draft {
  id?: string;
  name: string;
  direction: SubstituteDirection;
  codesText: string;
  primaryCode: string;
  note: string;
}

const GroupDrawer: React.FC<{ draft: Draft; onClose: () => void }> = ({ draft: initial, onClose }) => {
  const { currentUser } = useProcurement();
  const { groups, saveGroup, customNames } = useReplenishment();
  const notify = useToast();
  const [draft, setDraft] = useState(initial);

  const codes = parseCodeList(draft.codesText);
  const unknown = codes.filter((c) => !lookupQCode(c));
  const conflicts = findGroupConflicts(codes, groups, draft.id);
  const primary = codes.includes(draft.primaryCode) ? draft.primaryCode : codes[0] ?? '';
  const nameTaken = groups.some((g) => g.id !== draft.id && g.name.toLowerCase() === draft.name.trim().toLowerCase());

  const errors = [
    !draft.name.trim() && 'Name is required.',
    nameTaken && 'Another group already uses this name.',
    codes.length < 2 && 'A group needs at least two codes.',
    unknown.length > 0 && `Not in catalog: ${unknown.join(', ')}`,
    ...conflicts.map((c) => `${c.code} is already in group "${c.otherGroupName}".`),
  ].filter(Boolean) as string[];

  const save = () => {
    const group: SubstituteGroup = {
      id: draft.id ?? newId('grp'),
      name: draft.name.trim(),
      direction: draft.direction,
      primaryCode: primary,
      codes,
      note: draft.note.trim() || undefined,
      createdBy: currentUser.employeeId,
      updatedAt: new Date().toISOString(),
    };
    saveGroup(group);
    notify(`Group ${group.name} saved`);
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={draft.id ? 'Edit substitute group' : 'New substitute group'}
      subtitle="Codes in a group can be used in place of each other"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={errors.length > 0} className={buttonClass.primary}>
            Save group
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div>
          <label className={labelClass}>Group name</label>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} placeholder="e.g. AIR-HOSE-6MM" />
        </div>
        <div>
          <label className={labelClass}>Direction</label>
          <div className="space-y-1.5">
            <label className="flex items-start gap-2">
              <input type="radio" checked={draft.direction === 'TWO_WAY'} onChange={() => setDraft({ ...draft, direction: 'TWO_WAY' })} className="mt-0.5" />
              <span>
                <b>Two-way</b> – every code can replace every other code.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" checked={draft.direction === 'ONE_WAY'} onChange={() => setDraft({ ...draft, direction: 'ONE_WAY' })} className="mt-0.5" />
              <span>
                <b>One-way</b> – the primary code replaces the others, not the reverse (e.g. EOL code → new model).
              </span>
            </label>
          </div>
        </div>
        <div>
          <label className={labelClass}>Codes (one per line, or paste from Excel)</label>
          <textarea
            rows={5}
            value={draft.codesText}
            onChange={(e) => setDraft({ ...draft, codesText: e.target.value })}
            className={`${inputClass} font-mono`}
          />
        </div>
        {codes.length > 0 && (
          <div>
            <label className={labelClass}>Primary code (preferred to buy)</label>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {codes.map((c) => {
                const item = lookupQCode(c);
                return (
                  <label key={c} className="flex items-center gap-2 px-2.5 py-1.5">
                    <input type="radio" name="primary" checked={primary === c} onChange={() => setDraft({ ...draft, primaryCode: c })} />
                    <span className="font-mono font-bold w-24">{c}</span>
                    <span className="flex-1 truncate text-slate-500 dark:text-slate-400">{item ? customNames[c] || item.description : 'Not in catalog'}</span>
                    {item && (
                      <>
                        <span className="font-mono w-16 text-right">${item.unit_price_sp.toFixed(2)}</span>
                        <span className="font-mono w-14 text-right">{item.available_qty} av</span>
                        <InterlockBadges item={item} max={1} />
                      </>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        )}
        <div>
          <label className={labelClass}>Note</label>
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={inputClass} placeholder="Optional, e.g. approved by QA" />
        </div>
        {errors.length > 0 && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 space-y-0.5">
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
  const [importing, setImporting] = useState(false);

  const proposals = useMemo(() => proposeGroupsFromEms(Object.values(NEXACRO_ITEMS_DB), groups), [groups]);

  const visible = groups.filter((g) => {
    const q = query.trim().toLowerCase();
    return !q || g.name.toLowerCase().includes(q) || g.codes.some((c) => c.toLowerCase().includes(q));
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
          onClick={() => setDraft({ name: '', direction: 'TWO_WAY', codesText: '', primaryCode: '', note: '' })}
          className={`${buttonClass.primary} whitespace-nowrap`}
        >
            <Plus className="w-3.5 h-3.5" /> {t('groups.newGroup')}
          </button>
      )}
    </>
  );

  return (
    <div className="space-y-4 text-xs">
      {actionsSlot ? createPortal(actions, actionsSlot) : <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      <section className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
        <FindInput
          value={query}
          onChange={setQuery}
          placeholder={t('groups.findPlaceholder')}
          aria-label={t('groups.find')}
          clearLabel={t('qcode.clearSearch')}
          className="w-full sm:w-72"
        />
      </section>

      {!canEdit && <ReadOnlyNotice>{t('groups.readOnly')}</ReadOnlyNotice>}

      {canEdit && proposals.length > 0 && (
        <section className="p-3 rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/30 space-y-2">
          <div className="flex items-center justify-between">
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
            <div key={p.codes.join()} className="flex items-center justify-between gap-2 bg-surface/70 dark:bg-slate-900/60 rounded-lg px-2.5 py-1.5">
              <span className="font-mono">
                {p.direction === 'ONE_WAY'
                  ? p.codes.filter((c) => c !== p.primaryCode).join(', ') + ' → ' + p.primaryCode
                  : p.codes.join(' ⇄ ')}
              </span>
              <span className="text-slate-500 flex-1 truncate dark:text-slate-400">{p.reason}</span>
              <button
                type="button"
                onClick={() => {
                  const g = fromProposal(p, i);
                  setDraft({ name: g.name, direction: g.direction, codesText: g.codes.join('\n'), primaryCode: g.primaryCode, note: g.note ?? '' });
                }}
                className="font-semibold text-violet-700 dark:text-violet-300 hover:underline"
              >
                {t('groups.emsReview')}
              </button>
            </div>
          ))}
        </section>
      )}

      {visible.length === 0 ? (
        <div className="py-12 text-center text-slate-500 dark:text-slate-400">
          <ArrowLeftRight className="w-7 h-7 mx-auto text-slate-300 mb-2" />
          {groups.length === 0
            ? 'No substitute groups yet. Create one, accept an EMS suggestion, or import a list of interchangeable codes.'
            : 'No groups match the search.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {visible.map((g) => {
            const members = g.codes.map((c) => ({ code: c, item: lookupQCode(c) }));
            const totalAvail = members.reduce((s, m) => s + (m.item?.available_qty ?? 0), 0);
            return (
              <article key={g.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 space-y-2">
                <header className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" /> {g.name}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {g.direction === 'TWO_WAY' ? 'Two-way' : (
                        <span className="inline-flex items-center gap-1">
                          One-way <ArrowRight className="w-3 h-3" /> {g.primaryCode}
                        </span>
                      )}{' '}
                      · {g.codes.length} codes · {totalAvail} available in total
                    </div>
                  </div>
                  {canEdit && <div className="flex gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({ id: g.id, name: g.name, direction: g.direction, codesText: g.codes.join('\n'), primaryCode: g.primaryCode, note: g.note ?? '' })
                      }
                      className={buttonClass.ghost}
                      title="Edit"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeGroup(g.id);
                        notify(`Deleted group ${g.name}`, { undo: () => saveGroup(g) });
                      }}
                      className={buttonClass.ghost}
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>}
                </header>
                <table className="w-full">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {members.map(({ code, item }) => (
                      <tr key={code}>
                        <td className="py-1 font-mono font-bold w-28">
                          {code} {code === g.primaryCode && <span className="text-amber-700 dark:text-amber-400" title="Primary">★</span>}
                        </td>
                        <td className="py-1 truncate max-w-[160px] text-slate-600 dark:text-slate-400">{item ? customNames[code] || item.description : 'Not in catalog'}</td>
                        <td className="py-1 font-mono text-right w-16">{item ? `$${item.unit_price_sp.toFixed(2)}` : ''}</td>
                        <td className="py-1 font-mono text-right w-12">{item?.available_qty ?? ''}</td>
                        <td className="py-1 pl-2 w-28">{item && <InterlockBadges item={item} max={1} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {g.note && <p className="text-slate-500 dark:text-slate-400">{g.note}</p>}
              </article>
            );
          })}
        </div>
      )}

      {draft && <GroupDrawer key={draft.id ?? 'new'} draft={draft} onClose={() => setDraft(null)} />}
      {importing && <SubstituteImportModal onClose={() => setImporting(false)} />}
    </div>
  );
};
