import React from 'react';
import { ArrowLeftRight, ArrowRight, Edit3, Trash2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import { isSsoDataMode } from '../../data/dataMode';
import type { SubstituteGroup } from '../../types/replenishment';
import { displayPrice } from '../../utils/displayPrice';
import { activeInterlocks } from '../../utils/qcodeFilters';
import { buttonClass } from '../common/Drawer';
import { InterlockBadges } from '../qcode/ItemBadges';
import { PriceText } from '../qcode/PriceText';

/** Price, stock and the most severe interlock of one code; nothing for a code not in the catalog. */
const MemberFacts: React.FC<{ item: NexacroItemInfo | null }> = ({ item }) => {
  const { t } = useLanguage();
  if (!item) return <span className="text-rose-600 dark:text-rose-400">{t('groups.notInCatalog')}</span>;
  return (
    <>
      <PriceText price={displayPrice(item, null, isSsoDataMode())} className="font-mono tabular-nums" />
      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
        {t('groups.stock', { qty: item.available_qty, uom: item.uom })}
      </span>
      {activeInterlocks(item).length > 0 && <InterlockBadges item={item} max={1} />}
    </>
  );
};

/** A substitute code as a chip with its facts; its name on hover. */
const MemberChip: React.FC<{ code: string; name: string | undefined }> = ({ code, name }) => {
  const item = lookupQCode(code);
  return (
    <span
      title={name || item?.description}
      className="inline-flex items-center gap-1.5 text-[11px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
    >
      <span className="font-mono font-semibold">{code}</span>
      <MemberFacts item={item} />
    </span>
  );
};

const DirectionBadge: React.FC<{ direction: SubstituteGroup['direction'] }> = ({ direction }) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
      direction === 'TWO_WAY'
        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
    }`}
  >
    {direction === 'TWO_WAY' ? <ArrowLeftRight className="w-2.5 h-2.5" /> : <ArrowRight className="w-2.5 h-2.5" />} {direction}
  </span>
);

interface Props {
  groups: SubstituteGroup[];
  customNames: Record<string, string>;
  canEdit: boolean;
  onEdit: (group: SubstituteGroup) => void;
  onDelete: (group: SubstituteGroup) => void;
}

/** One group: primary code with its facts and name, the substitutes, direction, note, actions. */
const GroupRow: React.FC<Omit<Props, 'groups'> & { group: SubstituteGroup }> = ({ group: g, customNames, canEdit, onEdit, onDelete }) => {
  const { t } = useLanguage();
  const primaryItem = lookupQCode(g.primaryCode);
  // The group's own name (often the reason: "... (CI)") only when it is not just the primary code.
  const named = g.name && g.name !== g.primaryCode ? g.name : '';
  const second = [named, customNames[g.primaryCode] || primaryItem?.description].filter(Boolean).join(' · ');
  return (
    <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 align-top">
      <td className="py-2 px-3 whitespace-nowrap">
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">{g.primaryCode}</span>
          <MemberFacts item={primaryItem} />
        </div>
        {second && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]" title={second}>
            {second}
          </div>
        )}
      </td>
      <td className="py-2 px-3">
        <div className="flex flex-wrap gap-1">
          {g.codes.filter((c) => c !== g.primaryCode).map((code) => (
            <MemberChip key={code} code={code} name={customNames[code]} />
          ))}
        </div>
      </td>
      <td className="py-2 px-3 whitespace-nowrap">
        <DirectionBadge direction={g.direction} />
      </td>
      <td className="py-2 px-3 text-slate-600 dark:text-slate-400 max-w-[280px]">
        {g.note || <span className="text-slate-300 dark:text-slate-600">—</span>}
      </td>
      {canEdit && (
        <td className="py-2 px-3 text-right whitespace-nowrap">
          <div className="inline-flex gap-0.5">
            <button type="button" onClick={() => onEdit(g)} className={buttonClass.ghost} title={t('groups.edit', { code: g.primaryCode })} aria-label={t('groups.edit', { code: g.primaryCode })}>
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => onDelete(g)} className={buttonClass.ghost} title={t('groups.delete', { code: g.primaryCode })} aria-label={t('groups.delete', { code: g.primaryCode })}>
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      )}
    </tr>
  );
};

/** One row per group, as the Excel template: primary code, its substitutes, direction, note. */
export const SubstituteGroupsTable: React.FC<Props> = ({ groups, customNames, canEdit, onEdit, onDelete }) => {
  const { t } = useLanguage();
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <th className="py-2.5 px-3 whitespace-nowrap">{t('groups.col.primary')}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{t('groups.col.substitutes')}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{t('groups.col.direction')}</th>
            <th className="py-2.5 px-3 whitespace-nowrap">{t('groups.col.note')}</th>
            {canEdit && <th className="py-2.5 px-3 text-right whitespace-nowrap">{t('common.actions')}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {groups.map((g) => (
            <GroupRow key={g.id} group={g} customNames={customNames} canEdit={canEdit} onEdit={onEdit} onDelete={onDelete} />
          ))}
        </tbody>
      </table>
    </section>
  );
};
