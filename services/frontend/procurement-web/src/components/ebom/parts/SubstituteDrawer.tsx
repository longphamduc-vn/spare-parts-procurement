import React, { useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { lookupCodes } from '../../../services/ebomApi';
import type { EbomItemInfo, SubstituteDirection, SubstituteGroupFull, SubstituteGroupIn } from '../../../types/ebom';
import { parseCodeList } from '../../../utils/qcodeFilters';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { FieldError } from '../../setup/masterUi';
import { ItemFlags, MUTED } from '../ebomUi';
import { useEbomQuery } from '../useEbom';
import type { SaveRequest } from './PartGroupsPanel';

export interface SubstituteDraft {
  id: string | null;
  version: number | null;
  name: string;
  direction: SubstituteDirection;
  codesText: string;
  primary: string;
  note: string;
}

/** A group to edit, or a new one (starting with `code` when made from a row of the codes table). */
export function substituteDraft(group?: SubstituteGroupFull, code = ''): SubstituteDraft {
  if (!group) return { id: null, version: null, name: '', direction: 'TWO_WAY', codesText: code, primary: code, note: '' };
  return { id: group.id, version: group.version, name: group.name, direction: group.direction, codesText: group.codes.join('\n'), primary: group.primary, note: group.note };
}

/** What is wrong with the draft before it can be saved. */
export function substituteErrors(d: SubstituteDraft, codes: readonly string[], groups: readonly SubstituteGroupFull[], unknown: readonly string[]): string[][] {
  const others = groups.filter((g) => g.id !== d.id);
  const taken = codes.flatMap((c) => others.filter((g) => g.codes.includes(c)).map((g) => [c, g.name]));
  return [
    ...(!d.name.trim() ? [['nameRequired']] : []),
    ...(others.some((g) => g.name.toLowerCase() === d.name.trim().toLowerCase()) ? [['nameTaken']] : []),
    ...(codes.length < 2 ? [['twoCodes']] : []),
    ...(unknown.length ? [['unknown', unknown.join(', ')]] : []),
    ...taken.map(([code, name]) => ['taken', code, name]),
  ];
}

export const toGroupIn = (d: SubstituteDraft, codes: string[]): SubstituteGroupIn => ({
  id: d.id, version: d.version, name: d.name.trim(), direction: d.direction, codes, note: d.note.trim(),
  primary: codes.includes(d.primary) ? d.primary : codes[0] ?? '',
});

/** The primary code (the one to buy) among the group's codes, with their names and stock. */
const PrimaryPicker: React.FC<{ codes: readonly string[]; infos: ReadonlyMap<string, EbomItemInfo>; value: string; onChange: (c: string) => void }> = ({ codes, infos, value, onChange }) => {
  const { t } = useLanguage();
  return (
    <div>
      <span className={labelClass}>{t('ebomParts.subs.primary')}</span>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {codes.map((c) => (
          <label key={c} className="flex items-center gap-2 py-1.5">
            <input type="radio" name="primary" checked={value === c} onChange={() => onChange(c)} />
            <span className="font-mono font-bold w-24">{c}</span>
            <span className={`flex-1 truncate ${MUTED}`}>{infos.get(c)?.desc || '—'}</span>
            <span className="font-mono tabular-nums w-14 text-right">{infos.get(c)?.available ?? '—'}</span>
            <ItemFlags info={infos.get(c)} />
          </label>
        ))}
      </div>
    </div>
  );
};

const DirectionField: React.FC<{ value: SubstituteDirection; onChange: (d: SubstituteDirection) => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5">
      <span className={labelClass}>{t('ebomParts.subs.direction')}</span>
      {(['TWO_WAY', 'ONE_WAY'] as const).map((d) => (
        <label key={d} className="flex items-start gap-2">
          <input type="radio" checked={value === d} onChange={() => onChange(d)} className="mt-0.5" />
          <span>{t(`ebomParts.subs.dir.${d}`)}</span>
        </label>
      ))}
    </div>
  );
};

/**
 * Edit a substitute group: its codes share one row and one quantity on every target. Codes are read
 * when the list is left (the catalogue, else EMS), so a code nobody knows is refused before saving.
 */
export const SubstituteDrawer: React.FC<{ initial: SubstituteDraft; groups: readonly SubstituteGroupFull[]; onSave: (r: SaveRequest) => void; onClose: () => void }> = ({ initial, groups, onSave, onClose }) => {
  const { t } = useLanguage();
  const [d, setD] = useState(initial);
  const [codes, setCodes] = useState(() => parseCodeList(initial.codesText));
  const check = useEbomQuery(codes.length ? (token) => lookupCodes(token, codes) : null, codes.join(','));
  const infos = new Map((check.data?.items ?? []).map((i) => [i.item, i]));
  const errors = substituteErrors(d, codes, groups, check.data?.unknown ?? []).map(([code, ...p]) => t(`ebomParts.subs.error.${code}`, { a: p[0] ?? '', b: p[1] ?? '' }));
  const title = d.id ? t('ebomParts.subs.editTitle', { name: initial.name }) : t('ebomParts.subs.newTitle');
  const save = () => onSave({ title, changes: { substitute_groups: [toGroupIn(d, codes)] } });
  const footer = (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
      <button type="button" onClick={save} disabled={errors.length > 0 || check.loading} className={buttonClass.primary}>{t('ebomParts.groups.next')}</button>
    </div>
  );
  return (
    <Drawer open onClose={onClose} title={title} subtitle={t('ebomParts.subs.subtitle')} footer={footer}>
      <div className="space-y-4 text-xs">
        <label className="block"><span className={labelClass}>{t('ebomParts.subs.name')}</span><input value={d.name} maxLength={200} onChange={(e) => setD({ ...d, name: e.target.value })} className={inputClass} /></label>
        <DirectionField value={d.direction} onChange={(direction) => setD({ ...d, direction })} />
        <label className="block">
          <span className={labelClass}>{t('ebomParts.subs.codes')}</span>
          <textarea rows={5} value={d.codesText} onChange={(e) => setD({ ...d, codesText: e.target.value })} onBlur={() => setCodes(parseCodeList(d.codesText))} className={`${inputClass} font-mono`} />
        </label>
        {codes.length > 0 && <PrimaryPicker codes={codes} infos={infos} value={codes.includes(d.primary) ? d.primary : codes[0]} onChange={(primary) => setD({ ...d, primary })} />}
        <label className="block"><span className={labelClass}>{t('ebomParts.subs.note')}</span><input value={d.note} maxLength={1000} onChange={(e) => setD({ ...d, note: e.target.value })} className={inputClass} /></label>
        {check.loading && <p className={MUTED}>{t('ebom.codes.checking')}</p>}
        {check.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{t('ebom.loadFailed', { error: check.error })}</p>}
        <FieldError errors={errors} />
      </div>
    </Drawer>
  );
};
