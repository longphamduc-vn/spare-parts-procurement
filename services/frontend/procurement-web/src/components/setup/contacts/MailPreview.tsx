import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { labelClass } from '../../common/Drawer';
import type { ListMail } from '../../../utils/sourcing';

/** A mail as the recipient sees it: subject, then the body (already cleaned by listMail / mailDocument). */
export const MailPreview: React.FC<{ mail: ListMail }> = ({ mail }) => {
  const { t } = useLanguage();
  return (
    <div className="space-y-1" aria-label={t('sourcing.setup.previewTitle')}>
      <div className={labelClass}>{t('sourcing.setup.previewTitle')}</div>
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white text-black dark:bg-slate-100 dark:text-black overflow-auto max-h-[38rem]">
        <div className="px-3 py-1.5 border-b border-slate-200 text-xs">
          <span className="text-slate-500">{t('sourcing.subject')}: </span>
          <span className="font-semibold" data-testid="preview-subject">{mail.subject}</span>
        </div>
        <div className="p-3" data-testid="preview-body" dangerouslySetInnerHTML={{ __html: mail.html }} />
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sourcing.setup.previewNote')}</p>
    </div>
  );
};
