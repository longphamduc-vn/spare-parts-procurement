import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { ProcessConfig } from '../../../types/masterData';

export interface ProcessDraft {
  name: string;
  sortOrder: number;
  active: boolean;
  note: string;
}

export interface ProcessDrawerProps {
  /** The stored process; undefined for a new one. */
  process?: ProcessConfig;
  /** Where it is used ("2 lines · 1 team"), '' when nowhere: a process in use is not deleted. */
  usedBy: string;
  nextOrder: number;
  canEdit: boolean;
  /** Each returns an error text, or null when saved. */
  onSave: (draft: ProcessDraft) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onClose: () => void;
}

const ProcessFields: React.FC<{ draft: ProcessDraft; onChange: (d: ProcessDraft) => void; disabled: boolean }> = ({ draft, onChange, disabled }) => {
  const { t } = useLanguage();
  return (
    <>
    <label className="block">
      <span className={labelClass}>{t('setup.processes.col.name')}</span>
      <input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} disabled={disabled} className={inputClass} />
    </label>
    <label className="block w-32">
      <span className={labelClass}>{t('setup.processes.col.order')}</span>
      <input type="number" value={draft.sortOrder} onChange={(e) => onChange({ ...draft, sortOrder: Number(e.target.value) })} disabled={disabled} className={`${inputClass} tabular-nums`} />
    </label>
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={draft.active} onChange={(e) => onChange({ ...draft, active: e.target.checked })} disabled={disabled} />
      {t('setup.processes.col.active')}
    </label>
    <label className="block">
      <span className={labelClass}>{t('setup.processes.col.note')}</span>
      <input value={draft.note} onChange={(e) => onChange({ ...draft, note: e.target.value })} disabled={disabled} className={inputClass} />
    </label>
    </>
  );
};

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

/** One process: its name, order, whether it is active and a note. Its code is made and kept out of sight. */
export const ProcessDrawer: React.FC<ProcessDrawerProps> = ({ process, usedBy, nextOrder, canEdit, onSave, onDelete, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<ProcessDraft>({
    name: process?.name ?? '', sortOrder: process?.sortOrder ?? nextOrder, active: process?.active ?? true, note: process?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<string | null>, done: string) => {
    setBusy(true);
    setError(null);
    const failed = await action();
    setBusy(false);
    if (failed) return setError(failed);
    notify(done);
    onClose();
  };
  const remove = async () => {
    if (await confirm({ title: t('setup.processes.deleteTitle'), message: t('setup.processes.deleteMessage', { name: process?.name ?? '' }), danger: true })) {
      await run(onDelete, t('setup.processes.deleted', { name: process?.name ?? '' }));
    }
  };

  const footer = (
    <DrawerFooter
      onDelete={canEdit && process ? () => void remove() : undefined}
      deleteBlocked={usedBy ? t('setup.processes.inUse') : undefined}
      onSave={canEdit ? () => void run(() => onSave(draft), t('setup.processes.saved', { name: draft.name.trim() })) : undefined}
      canSave={!busy && !!draft.name.trim()}
      busy={busy}
      onClose={onClose}
    />
  );

  return (
    <Drawer open onClose={onClose} title={process?.name || t('setup.processes.new')} subtitle={usedBy || t('setup.processes.notUsed')} footer={footer}>
      <div className="space-y-4 text-xs">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        <ProcessFields draft={draft} onChange={setDraft} disabled={!canEdit} />
      </div>
    </Drawer>
  );
};
