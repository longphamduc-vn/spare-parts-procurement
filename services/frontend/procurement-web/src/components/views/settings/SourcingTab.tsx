import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Contact } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { setupPath } from '../../../routes/config';
import { buttonClass } from '../../common/Drawer';

/**
 * Settings > Purchase policy > Master Code & Purchaser: the contacts and their mails moved to
 * Setup › Contacts (one table on procurement-api, as People); this tab points there.
 */
export const SourcingTab: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  return (
    <section aria-label="Master Code and Purchaser" className="p-4 rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
      <p className="text-slate-600 dark:text-slate-300">{t('sourcing.movedToSetup')}</p>
      <button type="button" onClick={() => navigate(setupPath('contacts'))} className={buttonClass.primary}>
        <Contact className="w-3.5 h-3.5" /> {t('sourcing.openSetup')}
      </button>
    </section>
  );
};
