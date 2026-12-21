import React, { useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { lookupCodes } from '../../../services/ebomApi';
import type { EbomItemInfo } from '../../../types/ebom';
import { parseCodeList } from '../../../utils/qcodeFilters';
import { buttonClass, inputClass } from '../../common/Drawer';
import { errorText } from '../ProblemList';
import { MUTED } from '../ebomUi';
import { useEbomToken } from '../useEbom';

/**
 * Type or paste codes (one per line, or from Excel): they are read from the catalogue, else EMS.
 * Unknown codes are refused; Stop PO and disuse codes are added and shown with their flag.
 */
export const AddCodes: React.FC<{ withQty?: boolean; label: string; onAdd: (items: EbomItemInfo[], qty: number) => void }> = ({ withQty, label, onAdd }) => {
  const { t } = useLanguage();
  const token = useEbomToken();
  const [text, setText] = useState('');
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const add = async () => {
    const codes = parseCodeList(text);
    if (!codes.length || !token()) return;
    setBusy(true);
    try {
      const { items, unknown } = await lookupCodes(token() ?? '', codes);
      const known = items.filter((i) => i.known && codes.includes(i.item));
      if (known.length) onAdd(known, qty);
      setText(unknown.join('\n'));
      setMessage(unknown.length ? t('ebom.codes.unknown', { list: unknown.join(', ') }) : t('ebom.codes.added', { n: known.length }));
    } catch (err) {
      setMessage(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2">
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('ebom.codes.placeholder')} aria-label={label} className={`${inputClass} font-mono flex-1`} />
        {withQty && <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} aria-label={t('ebom.col.qty')} className={`${inputClass} !w-20 text-right`} />}
        <button type="button" onClick={() => void add()} disabled={busy || !text.trim()} className={buttonClass.secondary}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} {label}
        </button>
      </div>
      {message && <p className={MUTED}>{message}</p>}
    </div>
  );
};
