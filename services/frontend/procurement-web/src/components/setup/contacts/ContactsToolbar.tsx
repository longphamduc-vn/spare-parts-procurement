import React from 'react';
import { CloudDownload, Contact, Download, FileDown, FileUp, Mail, Plus, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { buttonClass } from '../../common/Drawer';
import { PageToolbar } from '../../common/PageToolbar';
import type { SectionTabs } from '../sectionTabs';
import type { useContacts } from './useContacts';
import type { useContactsEmsRefresh } from './useContactsEmsRefresh';

const SECONDARY = `${buttonClass.secondary} whitespace-nowrap`;

/** The toolbar actions; an editing action is undefined for who may not edit. */
export interface ContactsActions {
  onExport: () => void;
  onTemplate?: () => void;
  onImport?: () => void;
  refresh: ReturnType<typeof useContactsEmsRefresh>;
  onMail: () => void;
  onNew?: () => void;
  onEms?: () => void;
}

/** The same toolbar as Settings › People: Export, Template, Import, Refresh from EMS, then Add from EMS. */
export const ContactsToolbar: React.FC<{ c: ReturnType<typeof useContacts>; sections?: SectionTabs; actions: ContactsActions }> = ({ c, sections, actions }) => {
  const { t } = useLanguage();
  const { onExport, onTemplate, onImport, refresh, onMail, onNew, onEms } = actions;
  return (
    <PageToolbar
      tabs={sections?.tabs ?? [{ id: 'contacts', label: t('sourcing.setup.tab'), icon: <Contact className="w-4 h-4" /> }]}
      active={sections?.active ?? 'contacts'}
      onChange={sections?.onChange}
      ariaLabel={sections?.ariaLabel}
      count={t('sourcing.setup.count', { shown: c.rows.length, total: c.all.length })}
      onReset={c.reset}
      actions={
        <>
          <button type="button" onClick={onExport} disabled={!c.rows.length} title={c.rows.length ? undefined : t('setup.exportEmpty')} className={SECONDARY}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          {onTemplate && (
            <button type="button" onClick={onTemplate} className={SECONDARY}>
              <FileDown className="w-3.5 h-3.5" /> {t('common.template')}
            </button>
          )}
          {onImport && (
            <button type="button" onClick={onImport} className={SECONDARY}>
              <FileUp className="w-3.5 h-3.5" /> {t('common.import')}
            </button>
          )}
          {refresh.refresh && (
            <button type="button" onClick={() => void refresh.refresh?.()} disabled={refresh.busy} className={SECONDARY}>
              <RefreshCw className={`w-3.5 h-3.5 ${refresh.busy ? 'animate-spin' : ''}`} /> {t('common.refreshFromEms')}
            </button>
          )}
          <button type="button" onClick={onMail} className={SECONDARY}>
            <Mail className="w-3.5 h-3.5" /> {t('sourcing.setup.mail')}
          </button>
          {onNew && (
            <button type="button" onClick={onNew} className={SECONDARY}>
              <Plus className="w-3.5 h-3.5" /> {t('sourcing.setup.new')}
            </button>
          )}
          {onEms && (
            <button type="button" onClick={onEms} className={`${buttonClass.primary} whitespace-nowrap`}>
              <CloudDownload className="w-3.5 h-3.5" /> {t('common.addFromEms')}
            </button>
          )}
        </>
      }
    />
  );
};
