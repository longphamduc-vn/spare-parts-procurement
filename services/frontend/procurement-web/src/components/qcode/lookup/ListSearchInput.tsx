import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, List, Loader2, Search, Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { SEARCH_BTN_CLASS } from './searchStyles';

/** Small text button inside the list popover. */
const GHOST_BTN = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40';

export interface ListSearchInputProps {
  /** The text as typed or pasted (may hold line breaks). */
  value: string;
  onChange: (raw: string) => void;
  /** Clear also resets what was searched (Q-Codes); default: empty the box. */
  onClear?: () => void;
  /** The entries `value` holds, as they will be searched. */
  entries: string[];
  /** Rewrites the multi-line editor's text while typing (one entry per line). */
  formatLines: (raw: string) => string;
  /** Joins lines in the one-line box: a space for codes, a comma for entries that hold spaces. */
  inlineSeparator: string;
  onSearch: () => void;
  /** Entries present but not searchable (too short, too many): the reason, shown on the buttons. */
  blockedReason?: string | null;
  loading?: boolean;
  placeholder: string;
  label: string;
  /** "Valid codes: 3" under the multi-line editor. */
  countText: string;
  /** Controls between the box and the Search button (the in-stock checkbox). */
  children?: React.ReactNode;
  tour?: string;
}

/**
 * A list typed or pasted into a one-line box, with a popover editor of one entry per line, the
 * entry count on the Search button and a clear button. Shared by the Q-Code and the model search.
 */
export const ListSearchInput: React.FC<ListSearchInputProps> = (props) => {
  const { value, onChange, entries, blockedReason, loading = false, onSearch, children, tour } = props;
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useListPopover(popoverOpen, setPopoverOpen, popoverRef, textareaRef);

  const canSearch = entries.length > 0 && !blockedReason && !loading;
  const triggerSearch = () => {
    setPopoverOpen(false);
    onSearch();
  };
  const searchButton = (
    <ListSearchButton count={entries.length} disabled={!canSearch} loading={loading} reason={blockedReason} onClick={triggerSearch} />
  );
  const togglePopover = () => {
    if (!popoverOpen && value) onChange(props.formatLines(value));
    setPopoverOpen(!popoverOpen);
  };

  return (
    <div className="relative flex items-center gap-2" ref={popoverRef} data-tour={tour}>
      <OneLineBox {...props} canSearch={canSearch} onSearch={triggerSearch} popoverOpen={popoverOpen} onTogglePopover={togglePopover} />
      {children}
      {searchButton}
      {popoverOpen && (
        <ListPopover {...props} textareaRef={textareaRef} onClose={() => setPopoverOpen(false)} searchButton={searchButton} />
      )}
    </div>
  );
};

const ListSearchButton: React.FC<{
  count: number;
  disabled: boolean;
  loading: boolean;
  reason?: string | null;
  onClick: () => void;
}> = ({ count, disabled, loading, reason, onClick }) => {
  const { t } = useLanguage();
  return (
    <button type="button" disabled={disabled} onClick={onClick} title={reason ?? undefined} className={`${SEARCH_BTN_CLASS} shrink-0`}>
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
      {t('common.search')} ({count})
    </button>
  );
};

type OneLineBoxProps = ListSearchInputProps & {
  canSearch: boolean;
  popoverOpen: boolean;
  onTogglePopover: () => void;
};

/** The one-line box: line breaks shown as `inlineSeparator` so the bar never grows; the stored text keeps them. */
const OneLineBox: React.FC<OneLineBoxProps> = ({
  value, onChange, onClear, inlineSeparator, canSearch, onSearch, placeholder, label, blockedReason, popoverOpen, onTogglePopover,
}) => {
  const { t } = useLanguage();
  const shown = value.replace(/[ \t]*[\r\n\t]+[ \t]*/g, inlineSeparator);
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text || !/[\r\n\t]/.test(text)) return;
    e.preventDefault();
    const input = e.currentTarget;
    const start = input.selectionStart ?? shown.length;
    const end = input.selectionEnd ?? shown.length;
    onChange(`${shown.slice(0, start)}${text}${shown.slice(end)}`);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && canSearch) {
      e.preventDefault();
      onSearch();
    }
  };
  return (
    <div className="relative flex-1 min-w-0">
      <input
        type="text"
        value={shown}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder={placeholder}
        aria-label={label}
        title={blockedReason ?? undefined}
        className="w-full h-8 pl-2.5 pr-16 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 outline-none focus:ring-2 focus:ring-blue-500/30"
      />
      <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        {value && (
          <button type="button" onClick={onClear ?? (() => onChange(''))} title={t('qcode.clearList')} aria-label={t('qcode.clearList')} className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-rose-600">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        <PopoverToggle open={popoverOpen} onClick={onTogglePopover} />
      </div>
    </div>
  );
};

const PopoverToggle: React.FC<{ open: boolean; onClick: () => void }> = ({ open, onClick }) => {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      title={t('qcode.editList')}
      aria-label={t('qcode.editList')}
      className={`inline-flex items-center gap-0.5 px-1.5 h-6 rounded text-[11px] font-semibold transition-colors ${
        open
          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300'
          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
      }`}
    >
      <List className="w-3.5 h-3.5" />
      <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
};

type ListPopoverProps = ListSearchInputProps & {
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  onClose: () => void;
  searchButton: React.ReactNode;
};

/** The multi-line editor: one entry per line, the count, Clear, Done and Search. */
const ListPopover: React.FC<ListPopoverProps> = ({
  value, onChange, onClear, entries, formatLines, placeholder, label, countText, textareaRef, onClose, searchButton,
}) => {
  const setAndMoveCaret = (next: string) => {
    onChange(next);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(next.length, next.length);
      target.scrollTop = target.scrollHeight;
    });
  };
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    setAndMoveCaret(formatLines(`${value.slice(0, start)}\n${text}\n${value.slice(end)}`));
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    setAndMoveCaret(formatLines(`${value}\n`));
  };
  return (
    <div className="absolute z-30 left-0 right-0 sm:right-auto sm:w-[440px] top-full mt-1.5 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl space-y-2">
      <textarea
        ref={textareaRef}
        autoFocus
        rows={7}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(formatLines(e.target.value))}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onBlur={() => entries.length > 0 && onChange(entries.join('\n'))}
        aria-label={label}
        className="w-full p-2 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-950 outline-none resize-none overflow-y-auto focus:ring-2 focus:ring-blue-500/30"
      />
      <PopoverFooter countText={countText} onClear={value ? onClear ?? (() => onChange('')) : undefined} onClose={onClose} searchButton={searchButton} />
    </div>
  );
};

/** The count, then Clear (when there is text), Done and Search. */
const PopoverFooter: React.FC<{
  countText: string;
  onClear?: () => void;
  onClose: () => void;
  searchButton: React.ReactNode;
}> = ({ countText, onClear, onClose, searchButton }) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{countText}</span>
      <div className="flex items-center gap-1.5">
        {onClear && (
          <button type="button" onClick={onClear} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30">
            <Trash2 className="w-3 h-3" />
            {t('qcode.clearList')}
          </button>
        )}
        <button type="button" onClick={onClose} className={GHOST_BTN}>
          {t('qcode.done')}
        </button>
        {searchButton}
      </div>
    </div>
  );
};

/** Focus the editor at its end when the popover opens; close it on Escape or a click outside. */
function useListPopover(
  open: boolean,
  setOpen: (open: boolean) => void,
  popoverRef: React.RefObject<HTMLDivElement>,
  textareaRef: React.RefObject<HTMLTextAreaElement>,
) {
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      const len = target.value.length;
      target.setSelectionRange(len, len);
      target.scrollTop = target.scrollHeight;
    });
    const onOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen, popoverRef, textareaRef]);
}
