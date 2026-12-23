import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../context/LanguageContext';
import { FindInput } from '../common/FindInput';
import { FilterBar } from '../common/FilterBar';
import { FilterChips } from '../common/FilterChips';
import { usePermissions } from '../../hooks/usePermissions';
import { AlertTriangle, ArrowLeftRight, ArrowRight, Download, FileDown, FileSpreadsheet, FileUp, Plus, Sparkles } from 'lucide-react';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { SubstituteImportModal } from './SubstituteImportModal';
import { SubstituteGroupsTable } from './SubstituteGroupsTable';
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
  const { t } = useLanguage();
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
    !primary && t('groups.error.primaryRequired'),
    substitutes.length < 1 && t('groups.error.substituteRequired'),
    unknown.length > 0 && t('groups.error.notInCatalog', { codes: unknown.join(', ') }),
    ...conflicts.map((c) => t('groups.error.conflict', { code: c.code, group: c.otherGroupName })),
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
    notify(t('groups.saved', { code: group.primaryCode }));
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={draft.id ? t('groups.drawer.editTitle', { code: primary }) : t('groups.drawer.newTitle')}
      subtitle={t('groups.drawer.subtitle')}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={save} disabled={errors.length > 0} className={buttonClass.primary}>
            {t('common.save')}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div>
          <label className={labelClass}>{t('groups.col.primary')}</label>
          <input
            value={draft.primaryCode}
            onChange={(e) => setDraft({ ...draft, primaryCode: e.target.value.toUpperCase() })}
            className={`${inputClass} font-mono`}
            placeholder={t('groups.drawer.primaryPlaceholder')}
          />
          {primary && (
            <p className={`mt-1 text-[11px] truncate ${primaryItem ? 'text-slate-500 dark:text-slate-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {primaryItem ? customNames[primary] || primaryItem.description : t('groups.notInCatalog')}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className={`${labelClass} !mb-0`}>{t('groups.col.substitutes')}</label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{t('groups.drawer.codes', { n: substitutes.length })}</span>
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
            placeholder={t('groups.drawer.substitutesPlaceholder')}
            className={`${inputClass} font-mono resize-none overflow-y-auto`}
          />
        </div>

        <div>
          <label className={labelClass}>{t('groups.col.direction')}</label>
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
                {t('groups.drawer.twoWayHint')}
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
                <ArrowRight className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                ONE_WAY
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('groups.drawer.oneWayHint')}
              </p>
            </button>
          </div>
        </div>

        <div>
          <label className={labelClass}>{t('groups.col.note')}</label>
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={inputClass} placeholder={t('groups.drawer.notePlaceholder')} />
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
          ariaLabel={t('groups.col.direction')}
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
          {groups.length === 0 ? t('groups.empty') : t('groups.noMatch')}
        </div>
      ) : (
        <SubstituteGroupsTable
          groups={visible}
          customNames={customNames}
          canEdit={canEdit}
          onEdit={(g) =>
            setDraft({
              id: g.id,
              name: g.name,
              primaryCode: g.primaryCode,
              substitutesText: g.codes.filter((c) => c !== g.primaryCode).join('\n'),
              direction: g.direction,
              note: g.note ?? '',
            })
          }
          onDelete={(g) => {
            removeGroup(g.id);
            notify(t('groups.deleted', { code: g.primaryCode }), { undo: () => saveGroup(g) });
          }}
        />
      )}

      {draft && <GroupDrawer key={draft.id ?? 'new'} draft={draft} onClose={() => setDraft(null)} />}
      {importing && <SubstituteImportModal onClose={() => setImporting(false)} />}
    </div>
  );
};
