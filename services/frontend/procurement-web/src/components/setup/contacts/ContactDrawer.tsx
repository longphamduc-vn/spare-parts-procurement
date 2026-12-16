import React, { useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { Drawer, inputClass, labelClass } from '../../common/Drawer';
import { DrawerFooter } from '../processes/ProcessDrawer';
import type { ContactRow } from './contactModel';
import { CONTACT_ROLES } from './contactModel';
import { ROLE_LABEL, draftOf, type ContactDraft } from './useContacts';

export interface ContactDrawerProps {
  /** The stored contact; undefined for a new one. */
  row?: ContactRow;
  canEdit: boolean;
  /** An error text, or null when saved. */
  onSave: (draft: ContactDraft) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onClose: () => void;
}

const Text: React.FC<{ label: string; value: string; onChange: (v: string) => void; disabled: boolean; placeholder?: string }> = ({ label, value, onChange, disabled, placeholder }) => (
  <label className="block">
    <span className={labelClass}>{label}</span>
    <input value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} placeholder={placeholder} className={inputClass} />
  </label>
);

const ContactFields: React.FC<{ draft: ContactDraft; onChange: (d: ContactDraft) => void; disabled: boolean }> = ({ draft, onChange, disabled }) => {
  const { t } = useLanguage();
  const set = (patch: Partial<ContactDraft>) => onChange({ ...draft, ...patch });
  return (
    <>
      <fieldset>
        <legend className={labelClass}>{t('sourcing.setup.col.role')}</legend>
        <div className="flex gap-4">
          {CONTACT_ROLES.map((role) => (
            <label key={role} className="flex items-center gap-1.5">
              <input type="radio" name="contact-role" checked={draft.role === role} onChange={() => set({ role })} disabled={disabled} />
              {ROLE_LABEL[role]}
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t(draft.role === 'MASTER_CODE' ? 'sourcing.activeCodeHint' : 'sourcing.quoteHint')}</p>
      </fieldset>
      <Text label={t('sourcing.employeeId')} value={draft.employeeId} onChange={(employeeId) => set({ employeeId })} disabled={disabled} />
      <Text label={t('sourcing.name')} value={draft.name} onChange={(name) => set({ name })} disabled={disabled} />
      <Text label={t('sourcing.email')} value={draft.email} onChange={(email) => set({ email })} disabled={disabled} />
      <Text label={t('sourcing.setup.cc')} value={draft.cc} onChange={(cc) => set({ cc })} disabled={disabled} placeholder="a@example.com; b@example.com" />
      <Text label={t('sourcing.scope')} value={draft.scope} onChange={(scope) => set({ scope })} disabled={disabled} />
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={draft.active} onChange={(e) => set({ active: e.target.checked })} disabled={disabled} />
        {t('sourcing.active')}
      </label>
      {draft.role === 'PURCHASER' && (
        <div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.handlesQuote}
              onChange={(e) => set({ handlesQuote: e.target.checked })}
              disabled={disabled}
            />
            {t('sourcing.handlesQuote')}
          </label>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t('sourcing.handlesQuoteHint')}</p>
        </div>
      )}
    </>
  );
};

/** One Master Code or Purchaser contact: who LEC mails, from People or the EMS directory. */
export const ContactDrawer: React.FC<ContactDrawerProps> = ({ row, canEdit, onSave, onDelete, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<ContactDraft>(() => draftOf(row));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const failed = await onSave(draft);
    setBusy(false);
    if (failed) return setError(failed);
    notify(t('sourcing.setup.saved', { no: draft.employeeId.trim().toUpperCase() }));
    onClose();
  };
  const remove = async () => {
    if (!row || !(await confirm({ title: t('sourcing.setup.deleteTitle'), message: t('sourcing.setup.deleteMessage', { name: row.contact.name, role: ROLE_LABEL[row.role] }), danger: true }))) return;
    const failed = await onDelete();
    if (failed) return setError(failed);
    notify(t('sourcing.setup.deleted', { name: row.contact.name }));
    onClose();
  };
  const ems = row ? (row.contact.emsPersonId ? t('sourcing.setup.emsLinked', { id: row.contact.emsPersonId }) : t('sourcing.setup.emsMissing')) : undefined;

  return (
    <Drawer
      open
      onClose={onClose}
      title={row ? `${row.contact.name} · ${ROLE_LABEL[row.role]}` : t('sourcing.setup.new')}
      subtitle={ems}
      footer={
        <DrawerFooter
          onDelete={canEdit && row ? () => void remove() : undefined}
          onSave={canEdit ? () => void save() : undefined}
          canSave={!busy && !!draft.employeeId.trim()}
          busy={busy}
          onClose={onClose}
        />
      }
    >
      <div className="space-y-4 text-xs">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        <ContactFields draft={draft} onChange={setDraft} disabled={!canEdit} />
      </div>
    </Drawer>
  );
};
