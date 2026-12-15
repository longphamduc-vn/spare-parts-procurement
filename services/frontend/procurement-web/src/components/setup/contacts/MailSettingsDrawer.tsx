import React, { useState } from 'react';
import { FileText, PenLine, Send } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { Drawer } from '../../common/Drawer';
import { Tabs } from '../../common/Tabs';
import { MailTemplates } from './MailTemplates';
import { SignatureBlock } from './SignatureBlock';
import { MailTestTab } from './MailTestTab';

type MailTab = 'TEMPLATES' | 'SIGNATURE' | 'TEST';

/** Everything about the mails LEC sends: the templates, the signature under them and a test send. */
export const MailSettingsDrawer: React.FC<{ canEdit: boolean; onClose: () => void }> = ({ canEdit, onClose }) => {
  const { t } = useLanguage();
  const [tab, setTab] = useState<MailTab>('TEMPLATES');
  return (
    <Drawer open onClose={onClose} title={t('sourcing.setup.mailTitle')} subtitle={t('sourcing.setup.mailSubtitle')} width="max-w-6xl">
      <div className="space-y-4 text-xs">
        <Tabs
          ariaLabel={t('sourcing.setup.mailTitle')}
          tabs={[
            { id: 'TEMPLATES', label: t('sourcing.setup.templatesTab'), icon: <FileText className="w-3.5 h-3.5" /> },
            { id: 'SIGNATURE', label: t('sourcing.setup.signature'), icon: <PenLine className="w-3.5 h-3.5" /> },
            { id: 'TEST', label: t('sourcing.setup.testTab'), icon: <Send className="w-3.5 h-3.5" /> },
          ]}
          active={tab}
          onChange={setTab}
        />
        {tab === 'TEMPLATES' && <MailTemplates canEdit={canEdit} />}
        {tab === 'SIGNATURE' && <SignatureBlock canEdit={canEdit} />}
        {tab === 'TEST' && <MailTestTab />}
      </div>
    </Drawer>
  );
};
