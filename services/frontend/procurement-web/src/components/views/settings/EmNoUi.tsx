import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { Translate } from '../../../i18n/translate';
import type { MasterError } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import type { TeamConfig } from '../../../types/personnel';
import type { EmNoCheck } from '../../../utils/masterData';
import { decodeEmNo } from '../../../utils/emNoRule';
import { buttonClass, inputClass, labelClass } from '../../common/Drawer';

/** A web check of an EM No record as text. */
export const emNoCheckText = (t: Translate, c: EmNoCheck): string => t(`emNo.check.${c.code}`, c.params);

/** A server problem of an EM No save: its code translated, the server's text when the code is new. */
export const emNoErrorText = (t: Translate, e: Pick<MasterError, 'code' | 'message'>): string => t(`emNo.error.${e.code}`, e.message);

export interface EmNoBudget {
  /** The Budget Team that counts: the EM No's own, else its team's. */
  code: string;
  name: string;
  /** Budget Team of the team. */
  teamCode: string;
  /** The EM No has its own Budget Team, not the team's: shown as a warning. */
  differs: boolean;
}

export function emNoBudget(r: Pick<EmNoRecord, 'team' | 'budgetCode' | 'budgetName'>, teams: readonly TeamConfig[]): EmNoBudget {
  const team = teams.find((x) => x.id === r.team);
  const teamCode = team?.budgetCode ?? '';
  const own = r.budgetCode ?? '';
  return {
    code: own || teamCode,
    name: own ? r.budgetName ?? '' : team?.budgetName ?? '',
    teamCode,
    differs: !!own && own !== teamCode,
  };
}

/** Budget Team of an EM No, with an amber mark when it is not the team's. */
export const EmNoBudgetText: React.FC<{ budget: EmNoBudget }> = ({ budget }) => {
  const { t } = useLanguage();
  const shown = budget.name || budget.code;
  return (
    <span className="inline-flex items-center gap-1 min-w-0" title={budget.code}>
      <span className="truncate">{shown || '—'}</span>
      {budget.differs && (
        <span title={t('emNo.budgetDiffers', { team: budget.teamCode || '—' })} className="shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" aria-label={t('emNo.budgetDiffersShort')} />
        </span>
      )}
    </span>
  );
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
          ? t('emNo.decoded', { factory: parts.factory, zone: parts.zone, group: parts.groupLine, floor: parts.floor, line: parts.line })
          : t('emNo.decodedNone')}
      </p>
    </div>
  );
};

type BudgetPatch = Pick<EmNoRecord, 'budgetCode' | 'budgetName'>;

/** Budget Team of an EM No: editable by ADMIN only; anyone may go back to the team's. */
export const EmNoBudgetFields: React.FC<{
  draft: Pick<EmNoRecord, 'team' | 'budgetCode' | 'budgetName'>;
  teams: readonly TeamConfig[];
  locked: boolean;
  canReset: boolean;
  onChange: (patch: BudgetPatch) => void;
}> = ({ draft, teams, locked, canReset, onChange }) => {
  const { t } = useLanguage();
  const budget = emNoBudget(draft, teams);
  return (
    <div className="grid grid-cols-2 gap-2" title={locked ? t('emNo.budgetLocked') : undefined}>
      <div>
        <label className={labelClass} htmlFor="em-budget-code">{t('emNo.field.budgetCode')}</label>
        <input
          id="em-budget-code"
          value={draft.budgetCode ?? ''}
          placeholder={budget.teamCode}
          disabled={locked}
          onChange={(e) => onChange({ budgetCode: e.target.value.trim() })}
          className={`${inputClass} font-mono`}
        />
      </div>
      <div>
        <label className={labelClass} htmlFor="em-budget-name">{t('emNo.field.budgetName')}</label>
        <input
          id="em-budget-name"
          value={draft.budgetName ?? ''}
          placeholder={budget.differs ? '' : budget.name}
          disabled={locked}
          onChange={(e) => onChange({ budgetName: e.target.value })}
          className={inputClass}
        />
      </div>
      <p className="col-span-2 text-[11px] text-slate-500 dark:text-slate-400">{t('emNo.budgetHint')}</p>
      {budget.differs && (
        <div className="col-span-2 flex items-center gap-2">
          <p className="text-[11px] text-amber-700 dark:text-amber-400" role="status">
            {t('emNo.budgetDiffers', { team: budget.teamCode || '—' })}
          </p>
          {canReset && (
            <button type="button" className={`${buttonClass.secondary} ml-auto shrink-0`} onClick={() => onChange({ budgetCode: '', budgetName: '' })}>
              {t('emNo.useTeamBudget')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
