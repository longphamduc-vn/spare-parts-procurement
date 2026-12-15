import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { Panel } from '../../common/Panel';
import { ProcessesGrid } from '../../views/settings/ProcessesGrid';

/** The process list (add, rename, order, deactivate), folded under the EM Nos until opened. */
export const ProcessesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const { processes } = useMasterData();
  const [open, setOpen] = useState(false);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <Panel className="p-3 space-y-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
        <Icon className="w-4 h-4" /> {t('setup.equipment.processes', { count: processes.length })}
      </button>
      {open && <ProcessesGrid canEdit={canEdit} />}
    </Panel>
  );
};
