import React from 'react';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass } from './Drawer';

/** Delete on the left (off with a reason when blocked), cancel and save on the right. */
export const DrawerFooter: React.FC<{
  onDelete?: () => void;
  /** Why delete is off, if it is. */
  deleteBlocked?: string;
  onSave?: () => void;
  canSave: boolean;
  busy: boolean;
  onClose: () => void;
}> = ({ onDelete, deleteBlocked, onSave, canSave, busy, onClose }) => {
  const { t } = useLanguage();
  return (
    <div className="flex justify-between gap-2">
      <span>
        {onDelete && (
          <button type="button" onClick={onDelete} disabled={busy || !!deleteBlocked} title={deleteBlocked} className={buttonClass.secondary}>
            <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
          </button>
        )}
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={onClose} className={buttonClass.secondary}>
          {onSave ? t('common.cancel') : t('common.close')}
        </button>
        {onSave && (
          <button type="button" onClick={onSave} disabled={!canSave} className={buttonClass.primary}>
            {t('common.save')}
          </button>
        )}
      </span>
    </div>
  );
};
