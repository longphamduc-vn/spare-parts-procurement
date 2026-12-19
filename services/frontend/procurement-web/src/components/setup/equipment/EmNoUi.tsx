import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import type { Translate } from '../../../i18n/translate';
import type { MasterError } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import type { TeamConfig } from '../../../types/personnel';
import type { EmNoCheck } from '../../../utils/masterData';
import { decodeEmNo } from '../../../utils/emNoRule';
import { inputClass, labelClass } from '../../common/Drawer';

/** A web check of an EM No record as text. */
export const emNoCheckText = (t: Translate, c: EmNoCheck): string => t(`emNo.check.${c.code}`, c.params);

/** A server problem of an EM No save: its code translated, the server's text when the code is new. */
export const emNoErrorText = (t: Translate, e: Pick<MasterError, 'code' | 'message'>): string => t(`emNo.error.${e.code}`, e.message);

/** The budget of a machine: its team's (design v7). */
export interface EmNoBudget {
  code: string;
  name: string;
}

export function emNoBudget(r: Pick<EmNoRecord, 'team'>, teams: readonly TeamConfig[]): EmNoBudget {
  const team = teams.find((x) => x.id === r.team);
  return { code: team?.budgetCode ?? '', name: team?.budgetName ?? '' };
}

/** The budget of a machine, by name when there is one. */
export const EmNoBudgetText: React.FC<{ budget: EmNoBudget }> = ({ budget }) => {
  const shown = budget.name || budget.code;
  return <span className="truncate" title={budget.code}>{shown || '—'}</span>;
};

/** The EM No input, with the parts the server will read from it. */
export const EmNoCodeField: React.FC<{ draft: Pick<EmNoRecord, 'emNo'>; disabled: boolean; onChange: (emNo: string) => void }> = ({
  draft,
  disabled,
  onChange,
}) => {
  const { t } = useLanguage();
  const parts = decodeEmNo(draft.emNo);
  return (
    <div>
      <label className={labelClass} htmlFor="em-code">{t('emNo.field.code')}</label>
      <input
        id="em-code"
        value={draft.emNo}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        maxLength={14}
        className={`${inputClass} font-mono`}
      />
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400" aria-label={t('emNo.decodedLabel')}>
        {parts
          ? t('emNo.decoded', { factory: parts.factory, shop: parts.shop, group: parts.groupLine, floor: parts.floor, line: parts.line })
          : t('emNo.decodedNone')}
      </p>
    </div>
  );
};
