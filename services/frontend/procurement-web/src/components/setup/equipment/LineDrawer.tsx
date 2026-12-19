import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Boxes } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { setupPath } from '../../../routes/config';
import { Drawer, buttonClass, labelClass } from '../../common/Drawer';
import { CodeTags } from '../masterUi';
import type { LineConfig } from '../../../types/masterData';
import { EquipmentKindBadge } from './equipmentUi';

export interface LineDrawerProps {
  line: LineConfig;
  /** How many EM Nos are on the line. */
  emNos: number;
  /** Codes of the teams that work on the line. */
  teams: readonly string[];
  /** Process names by code. */
  processNames: ReadonlyMap<string, string>;
  onClose: () => void;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className={labelClass}>{label}</span>
    <div className="text-xs text-slate-700 dark:text-slate-200">{children}</div>
  </div>
);

/**
 * One line (design v7: read from its EM Nos), read only: factory, floor, processes and teams follow
 * from its machines; its models are edited in Settings › Models, one link away.
 */
export const LineDrawer: React.FC<LineDrawerProps> = ({ line, emNos, teams, processNames, onClose }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const processes = line.processes.map((p) => processNames.get(p) ?? p);
  const footer = (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={() => navigate(setupPath('models'))} className={buttonClass.secondary}>
        <Boxes className="w-3.5 h-3.5" /> {t('setup.equipment.line.editModels')}
      </button>
      <button type="button" onClick={onClose} className={buttonClass.secondary}>
        {t('common.close')}
      </button>
    </div>
  );

  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="inline-flex items-center gap-2"><EquipmentKindBadge kind="line" /> <span className="font-mono">{line.id}</span></span>}
      subtitle={t('setup.equipment.line.subtitle')}
      footer={footer}
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-3 gap-3">
          <Field label={t('emNo.col.factory')}>{line.factoryId || '—'}</Field>
          <Field label={t('emNo.col.floor')}>{line.floor || '—'}</Field>
          <Field label={t('setup.equipment.line.emNos')}>{emNos}</Field>
        </div>
        <Field label={t('setup.equipment.line.teams')}>
          <CodeTags codes={teams} max={20} empty={t('setup.equipment.noTeam')} />
        </Field>
        <Field label={t('setup.equipment.line.processes')}>{processes.join(', ') || '—'}</Field>
        <Field label={t('setup.equipment.line.models')}>
          <CodeTags codes={line.models ?? []} max={40} empty="—" />
        </Field>
      </div>
    </Drawer>
  );
};
