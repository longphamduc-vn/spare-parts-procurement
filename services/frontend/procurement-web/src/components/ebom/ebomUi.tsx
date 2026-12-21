import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useMasterData } from '../../context/MasterDataContext';
import type { EbomItemInfo } from '../../types/ebom';
import { inputClass } from '../common/Drawer';

/** Table pieces of the EBOM screens (as Settings › Equipment). */
export const TABLE = 'w-full table-fixed text-left text-xs';
export const THEAD = 'bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400';
export const TH = 'py-2 px-3 font-bold';
export const TD = 'py-1.5 px-3 align-top';
export const TBODY = 'divide-y divide-slate-100 dark:divide-slate-800';
export const MUTED = 'text-slate-500 dark:text-slate-400';
export const NUM = 'font-mono tabular-nums text-right';
/** A grey chip for a flag in a row (only status badges have colour). */
export const CHIP = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap';

/** A modal over the screen (and over a drawer), with its actions at the bottom. */
export const ModalFrame: React.FC<{
  title: React.ReactNode;
  label: string;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}> = ({ title, label, onClose, footer, children, wide }) => (
  <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn" onClick={onClose}>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      className={`bg-surface dark:bg-slate-900 rounded-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} max-h-[90vh] flex flex-col shadow-2xl text-xs`}
    >
      <h3 className="px-5 pt-4 pb-3 font-bold text-sm text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800">{title}</h3>
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">{children}</div>
      <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">{footer}</div>
    </div>
  </div>
);

/** Flags of a code: not in the catalogue, Stop PO (use up the stock), disuse. */
export const ItemFlags: React.FC<{ info?: EbomItemInfo }> = ({ info }) => {
  const { t } = useLanguage();
  if (!info) return null;
  if (!info.known) return <span className={CHIP}>{t('ebom.item.unknown')}</span>;
  return (
    <>
      {info.stop_po && <span className={CHIP} title={t('ebom.item.stoppedTip')}>{t('ebom.item.stopped', { qty: info.available ?? 0 })}</span>}
      {info.disuse && <span className={CHIP}>{t('ebom.item.disuse')}</span>}
    </>
  );
};

/** A code and its name on two lines, with its flags. */
export const CodeCell: React.FC<{ code: string; info?: EbomItemInfo; extra?: React.ReactNode }> = ({ code, info, extra }) => (
  <div className="min-w-0">
    <div className="flex items-center gap-1.5">
      <span className="font-mono font-bold text-slate-800 dark:text-slate-100">{code}</span>
      <ItemFlags info={info} />
      {extra}
    </div>
    <div className={`truncate ${MUTED}`} title={info?.desc}>{info?.desc || '—'}</div>
  </div>
);

/** The process shown on an EBOM tab; every signed-in user reads every process. */
export const ProcessSelect: React.FC<{ value: string; onChange: (code: string) => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  const { processes } = useMasterData();
  const shown = processes.filter((p) => p.active || p.code === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('common.process')} className={`${inputClass} !w-48 !py-1`}>
      {!value && <option value="">{t('ebom.pickProcess')}</option>}
      {shown.map((p) => (
        <option key={p.code} value={p.code}>
          {p.name ? `${p.code} · ${p.name}` : p.code}
        </option>
      ))}
    </select>
  );
};

/** yyyy-MM-dd HH:mm of an API time, in the browser's zone. */
export function shortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
