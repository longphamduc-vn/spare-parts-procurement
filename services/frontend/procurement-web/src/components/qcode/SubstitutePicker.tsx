import React, { useState } from 'react';
import { ArrowLeftRight, Undo2 } from 'lucide-react';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { effectiveStatus, lookupQCode } from '../../data/nexacroItems';
import type { SubstituteType } from '../../types/replenishment';
import { substituteOptions } from '../../utils/substitutes';
import { useLanguage } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';

interface Props {
  /** Code bought now. */
  code: string;
  /** Code first chosen, when the line already buys another code. */
  replacedCode?: string;
  relation?: SubstituteType;
  reason?: string;
  disabled?: boolean;
  /** Switch to `code`; `relation` says how it relates to the code first chosen. */
  onSwitch: (code: string, relation: SubstituteType, reason: string) => void;
  /** Go back to the code first chosen. */
  onRevert?: () => void;
  /** Ids must be unique when several pickers are on screen. */
  idPrefix: string;
  /**
   * Only the list of suggested codes (Purchase Registration): no free-typed code and
   * no reason, the relation (CI / EOL / duplicate / group) is the reason.
   */
  suggestionsOnly?: boolean;
}

/**
 * Substitutes are the codes that can be bought instead: EMS CI, EOL replacement and
 * duplicate codes, and the members of a substitute group. Until the PO request the
 * code can be changed to one of them, or to another code with a reason.
 */
export const SubstitutePicker: React.FC<Props> = ({ code, replacedCode, relation, reason, disabled, onSwitch, onRevert, idPrefix, suggestionsOnly }) => {
  const { t } = useLanguage();
  const { groupByCode } = useReplenishment();
  // EMS gives its own status words; the app's own ones (Disuse, Stop PO, Active) are translated.
  const statusText = (item: NexacroItemInfo) => {
    const s = effectiveStatus(item);
    return s === 'Disuse' ? t('qcode.interlockBadge.disuse') : s === 'Stop PO' ? t('qcode.interlockBadge.stop') : s === 'Active' ? t('qcodeDetail.picker.active') : s;
  };
  const original = replacedCode || code;
  const originalItem = lookupQCode(original);
  const options = originalItem ? substituteOptions(originalItem, groupByCode.get(original), lookupQCode) : [];
  const [note, setNote] = useState(reason ?? '');
  const [other, setOther] = useState('');
  const otherItem = other.trim() ? lookupQCode(other) : null;
  const otherError = !other.trim()
    ? null
    : !otherItem
      ? t('qcodeDetail.picker.notInCatalog')
      : otherItem.item_code === code
        ? t('qcodeDetail.picker.boughtNow')
        : otherItem.interlock_stop_po || otherItem.interlock_disuse
          ? t('qcodeDetail.picker.cannotOrder', { status: statusText(otherItem) })
          : null;

  return (
    <div className="space-y-2 text-xs">
      {replacedCode && replacedCode !== code ? (
        <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-900">
          <ArrowLeftRight className="w-3.5 h-3.5 text-violet-600" />
          <span>
            {t('qcodeDetail.picker.buying', { code, replaced: replacedCode })}
            {relation && <> ({t(`qcodeDetail.relation.${relation}`)})</>}
            {reason && <> · {reason}</>}
          </span>
          {onRevert && !disabled && (
            <button type="button" onClick={onRevert} className={`${buttonClass.secondary} ml-auto`}>
              <Undo2 className="w-3.5 h-3.5" /> {t('qcodeDetail.picker.backTo', { code: replacedCode })}
            </button>
          )}
        </div>
      ) : null}

      {options.length > 0 ? (
        <table className="w-full" aria-label={t('qcodeDetail.picker.table', { code: original })}>
          <thead className="text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
            <tr>
              <th className="py-1">{t('qcodeDetail.col.code')}</th>
              <th>{t('qcodeDetail.picker.relation')}</th>
              <th className="text-right">{t('qcodeDetail.picker.avail')}</th>
              <th className="text-right">{t('qcodeDetail.picker.price')}</th>
              <th>{t('qcodeDetail.picker.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {options.map((o) => (
              <tr key={o.code} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1 font-mono font-bold" title={o.item?.description}>{o.code}</td>
                <td className="text-slate-500 dark:text-slate-400">{t(`qcodeDetail.relation.${o.relation}`)}</td>
                <td className="text-right font-mono">{o.item ? o.item.available_qty : '—'}</td>
                <td className="text-right font-mono">{o.item ? `$${o.item.unit_price_sp.toFixed(2)}` : '—'}</td>
                <td className={o.blocked ? 'text-rose-600 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>{o.item ? statusText(o.item) : t('qcodeDetail.picker.inCatalogMissing')}</td>
                <td className="text-right">
                  {o.code === code ? (
                    <span className="text-[10px] font-bold text-violet-600">{t('qcodeDetail.picker.current')}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={disabled || o.blocked}
                      onClick={() => onSwitch(o.code, o.relation, note.trim())}
                      className={buttonClass.secondary}
                      aria-label={t('qcodeDetail.picker.useCode', { code: o.code })}
                    >
                      {t('qcodeDetail.picker.use')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-slate-500 dark:text-slate-400">{t('qcodeDetail.picker.none', { code: original })}</p>
      )}

      {!disabled && !suggestionsOnly && (
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <label className={labelClass} htmlFor={`${idPrefix}-subreason`}>{t('qcodeDetail.picker.reason')}</label>
            <input id={`${idPrefix}-subreason`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('qcodeDetail.picker.reasonPlaceholder')} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${idPrefix}-other`}>{t('qcodeDetail.picker.other')}</label>
            <input id={`${idPrefix}-other`} value={other} onChange={(e) => setOther(e.target.value.toUpperCase())} placeholder="Q-Code" className={`${inputClass} font-mono`} />
            {otherError && <p className="mt-0.5 text-rose-600">{otherError}</p>}
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={!otherItem || Boolean(otherError) || !note.trim()}
              title={!note.trim() ? t('qcodeDetail.picker.reasonNeeded') : undefined}
              onClick={() => {
                onSwitch(otherItem!.item_code, 'CUSTOM', note.trim());
                setOther('');
              }}
              className={buttonClass.secondary}
            >
              {t('qcodeDetail.picker.useOther')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
