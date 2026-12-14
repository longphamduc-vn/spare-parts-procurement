import React, { useState } from 'react';
import { ArrowLeftRight, Undo2 } from 'lucide-react';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { effectiveStatus, lookupQCode } from '../../data/nexacroItems';
import type { SubstituteType } from '../../types/replenishment';
import { RELATION_LABEL, substituteOptions } from '../../utils/substitutes';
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
  const { groupByCode } = useReplenishment();
  const original = replacedCode || code;
  const originalItem = lookupQCode(original);
  const options = originalItem ? substituteOptions(originalItem, groupByCode.get(original), lookupQCode) : [];
  const [note, setNote] = useState(reason ?? '');
  const [other, setOther] = useState('');
  const otherItem = other.trim() ? lookupQCode(other) : null;
  const otherError = !other.trim()
    ? null
    : !otherItem
      ? 'Not in the catalog'
      : otherItem.item_code === code
        ? 'That is the code bought now'
        : otherItem.interlock_stop_po || otherItem.interlock_disuse
          ? `${effectiveStatus(otherItem)}: cannot be ordered`
          : null;

  return (
    <div className="space-y-2 text-xs">
      {replacedCode && replacedCode !== code ? (
        <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-900">
          <ArrowLeftRight className="w-3.5 h-3.5 text-violet-600" />
          <span>
            Buying <b className="font-mono">{code}</b> instead of <b className="font-mono">{replacedCode}</b>
            {relation && <> ({RELATION_LABEL[relation]})</>}
            {reason && <> · {reason}</>}
          </span>
          {onRevert && !disabled && (
            <button type="button" onClick={onRevert} className={`${buttonClass.secondary} ml-auto`}>
              <Undo2 className="w-3.5 h-3.5" /> Back to {replacedCode}
            </button>
          )}
        </div>
      ) : null}

      {options.length > 0 ? (
        <table className="w-full" aria-label={`Substitutes of ${original}`}>
          <thead className="text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
            <tr>
              <th className="py-1">Code</th>
              <th>Relation</th>
              <th className="text-right">Avail.</th>
              <th className="text-right">Price</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {options.map((o) => (
              <tr key={o.code} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1 font-mono font-bold" title={o.item?.description}>{o.code}</td>
                <td className="text-slate-500 dark:text-slate-400">{RELATION_LABEL[o.relation]}</td>
                <td className="text-right font-mono">{o.item ? o.item.available_qty : '—'}</td>
                <td className="text-right font-mono">{o.item ? `$${o.item.unit_price_sp.toFixed(2)}` : '—'}</td>
                <td className={o.blocked ? 'text-rose-600 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>{o.item ? effectiveStatus(o.item) : 'Not in catalog'}</td>
                <td className="text-right">
                  {o.code === code ? (
                    <span className="text-[10px] font-bold text-violet-600">Bought now</span>
                  ) : (
                    <button
                      type="button"
                      disabled={disabled || o.blocked}
                      onClick={() => onSwitch(o.code, o.relation, note.trim())}
                      className={buttonClass.secondary}
                      aria-label={`Use ${o.code}`}
                    >
                      Use
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-slate-500 dark:text-slate-400">No substitute codes for {original} in EMS or in a substitute group.</p>
      )}

      {!disabled && !suggestionsOnly && (
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <label className={labelClass} htmlFor={`${idPrefix}-subreason`}>Reason for the change</label>
            <input id={`${idPrefix}-subreason`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Stop PO on the old code, same fit" className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor={`${idPrefix}-other`}>Other code</label>
            <input id={`${idPrefix}-other`} value={other} onChange={(e) => setOther(e.target.value.toUpperCase())} placeholder="Q-Code" className={`${inputClass} font-mono`} />
            {otherError && <p className="mt-0.5 text-rose-600">{otherError}</p>}
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={!otherItem || Boolean(otherError) || !note.trim()}
              title={!note.trim() ? 'A reason is needed for another code' : undefined}
              onClick={() => {
                onSwitch(otherItem!.item_code, 'CUSTOM', note.trim());
                setOther('');
              }}
              className={buttonClass.secondary}
            >
              Use other code
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
