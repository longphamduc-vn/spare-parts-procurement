import React from 'react';
import { CheckCircle2, Repeat, ArrowLeftRight, FileText } from 'lucide-react';
import { Badge } from '../common/Badge';
import { useLanguage } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { RequisitionItem } from '../../types/requisition';
import type { ReplenishmentRule, SubstituteGroup } from '../../types/replenishment';
import { activeInterlocks } from '../../utils/qcodeFilters';
import { statusKey } from '../../utils/requisitionStatus';
import type { Translate } from '../../i18n/translate';

/** Tabs of the Q-Code detail drawer. */
export type DetailTab = 'overview' | 'interlocks' | 'substitutes' | 'rule' | 'history' | 'statusHistory';

/** Where the detail drawer opens: a tab and, optionally, the row to scroll to and highlight. */
export interface DetailTarget {
  tab: DetailTab;
  /** Interlock key (see activeInterlocks) or a section id of the drawer. */
  anchor?: string;
}

/** A label that opens its detail when clicked (a plain label when there is nothing to open). */
const Clickable: React.FC<{ onClick?: () => void; label: string; children: React.ReactNode; className?: string }> = ({ onClick, label, children, className = '' }) =>
  onClick ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className={`rounded-md hover:ring-2 hover:ring-blue-300 focus-visible:ring-2 focus-visible:ring-blue-500 outline-none ${className}`}
    >
      {children}
    </button>
  ) : (
    <>{children}</>
  );

/** The two most severe interlocks, with the rest folded into "+N" (hover lists all). Click one to see its detail. */
export const InterlockBadges: React.FC<{ item: NexacroItemInfo; max?: number; onSelect?: (target: DetailTarget) => void }> = ({ item, max = 2, onSelect }) => {
  const { t } = useLanguage();
  const list = activeInterlocks(item).map((b) => ({ ...b, label: t(`qcode.interlockBadge.${b.key}`, b.vars) }));
  const open = (anchor?: string) => (onSelect ? () => onSelect({ tab: 'interlocks', anchor }) : undefined);
  if (list.length === 0) {
    return (
      <Clickable onClick={open()} label={t('qcode.interlockBadge.allClear', { code: item.item_code })}>
        <span className="text-[10px] text-emerald-700 font-medium inline-flex items-center gap-1 dark:text-emerald-400">
          <CheckCircle2 className="w-3 h-3" /> {t('qcode.interlockBadge.cleared')}
        </span>
      </Clickable>
    );
  }
  const shown = list.slice(0, max);
  const hidden = list.length - shown.length;
  return (
    <div className="flex flex-wrap gap-1 items-center" title={onSelect ? undefined : list.map((b) => b.label).join(' • ')}>
      {shown.map((b) => (
        <Clickable key={b.key} onClick={open(b.key)} label={t('qcode.interlockBadge.show', { label: b.label })}>
          <Badge variant={b.tone} size="sm">
            {b.label}
          </Badge>
        </Clickable>
      ))}
      {hidden > 0 && (
        <Clickable onClick={open()} label={t('qcode.interlockBadge.showAll', { n: list.length, labels: list.map((b) => b.label).join(', ') })}>
          <span className="text-[10px] font-bold text-slate-500 px-0.5 dark:text-slate-400" title={list.map((b) => b.label).join(' • ')}>
            +{hidden}
          </span>
        </Clickable>
      )}
    </div>
  );
};

export function describeRule(rule: ReplenishmentRule, t: Translate): string {
  const parts: string[] = [];
  if (rule.minStock !== undefined) {
    parts.push(rule.targetStock
      ? t('qcode.ruleText.minTarget', { min: rule.minStock, target: rule.targetStock })
      : t('qcode.ruleText.min', { min: rule.minStock }));
  }
  if (rule.periodic) parts.push(t('qcode.ruleText.every', { days: rule.periodic.intervalDays }));
  return parts.join(' · ');
}

interface StatusBadgesProps {
  openReqs: RequisitionItem[];
  rules: ReplenishmentRule[];
  group?: SubstituteGroup;
  /** Open the detail of a label (drawer tab + row). Without it the labels are not clickable. */
  onSelect?: (target: DetailTarget) => void;
  /** Click on the substitute group: add its codes to the search (else it opens the Substitutes tab). */
  onGroup?: (group: SubstituteGroup) => void;
  /** Accessible name of the group label when onGroup is set. */
  groupLabel?: string;
  teamName?: (id: string) => string;
}

/** A grey flag chip of a table row (only the status badge of a row has colour). */
export const GREY_CHIP =
  'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';

/**
 * Where the code already is in the app, as grey icon + count chips on one line (open requisitions,
 * rules, substitute group); the full text is in the tooltip. Colour is left to the verdict.
 */
export const StatusBadges: React.FC<StatusBadgesProps> = ({ openReqs, rules, group, onSelect, onGroup, groupLabel, teamName = (t) => t }) => {
  const { t } = useLanguage();
  if (!openReqs.length && !rules.length && !group) return null;
  const chip = GREY_CHIP;
  const ruleText = (r: ReplenishmentRule) => {
    const text = `${teamName(r.team)} · ${r.processStep ?? t('purchasePrep.anyProcess')} · ${describeRule(r, t)}`;
    return r.paused ? t('qcode.statusBadge.paused', { rule: text }) : text;
  };
  const activeRules = rules.filter((r) => !r.paused);
  const open = (target: DetailTarget) => (onSelect ? () => onSelect(target) : undefined);
  return (
    <div className="flex items-center gap-1">
      {openReqs.length > 0 && (
        <Clickable
          onClick={open({ tab: 'history', anchor: openReqs.length === 1 ? `req-${openReqs[0].code}` : undefined })}
          label={t('qcode.statusBadge.openReqs', { list: openReqs.map((r) => `${r.code} (${t(statusKey(r.status))})`).join(', ') })}
        >
          <span className={chip}>
            <FileText className="w-3 h-3" />
            {openReqs.length}
          </span>
        </Clickable>
      )}
      {rules.length > 0 && (
        <Clickable
          onClick={open({ tab: 'rule', anchor: rules.length === 1 ? `rule-${rules[0].id}` : undefined })}
          label={t('qcode.statusBadge.rules', { list: rules.map(ruleText).join(' | ') })}
        >
          <span className={`${chip} ${activeRules.length ? '' : 'opacity-60'}`}>
            <Repeat className="w-3 h-3" />
            {rules.length}
          </span>
        </Clickable>
      )}
      {group && (
        <Clickable
          onClick={onGroup ? () => onGroup(group) : open({ tab: 'substitutes', anchor: 'group' })}
          label={onGroup && groupLabel ? groupLabel : t('qcode.statusBadge.group', { name: group.name, codes: group.codes.join(', ') })}
        >
          <span className={chip}>
            <ArrowLeftRight className="w-3 h-3" />
            {group.codes.length}
          </span>
        </Clickable>
      )}
    </div>
  );
};
