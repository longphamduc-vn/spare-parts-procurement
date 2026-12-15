import { useCallback, useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useConfirm } from '../../common/Confirm';
import { useToast } from '../../common/Toast';
import { ApiError } from '../../../services/procurementApi';
import type { PersonnelMember } from '../../../types/personnel';
import { parsePersonnelRows } from '../../../utils/personnelImport';
import { useRowSelection } from '../organisation/useRowSelection';
import { chipCounts, matchesChip, matchesFind, type PeopleChip } from './peopleModel';

const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

/** The Excel paste of the old People screen (PersonnelExcelImportModal), saved through the personnel store. */
function usePeopleExcel() {
  const { t } = useLanguage();
  const notify = useToast();
  const { teamsList, personnelList, importPersonnelFromExcel } = useProcurement();
  const { activeProcessCodes } = useMasterData();
  const [open, setOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  const submit = async () => {
    if (!rawText.trim()) return;
    const { members, errors } = parsePersonnelRows(rawText, {
      teams: teamsList,
      processes: activeProcessCodes,
      existing: new Set(personnelList.map((p) => p.employeeId.toUpperCase())),
    });
    if (!members.length) return setParseError(errors.length ? errors.slice(0, 8).join(' · ') : t('setup.people.excelEmpty'));
    try {
      await importPersonnelFromExcel(members);
    } catch (err) {
      return setParseError(describe(err));
    }
    setOpen(false);
    setRawText('');
    setParseError(null);
    notify(t('setup.people.excelDone', { n: members.length, skipped: errors.length }), errors.length ? { tone: 'warning' } : undefined);
  };

  return { open, show: () => setOpen(true), close: () => setOpen(false), rawText, setRawText, parseError, submit };
}

/** Settings › People: chips by role, find, selection, the open person, saving and removing. */
export function usePeople() {
  const { t } = useLanguage();
  const notify = useToast();
  const confirm = useConfirm();
  const { personnelList, personnelError, reloadPersonnel, teamsList, updatePersonnel, deletePersonnel } = useProcurement();
  const { parts } = useMasterData();
  const [chip, setChip] = useState<PeopleChip>('all');
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const found = useMemo(() => personnelList.filter((p) => matchesFind(p, find, parts)), [personnelList, find, parts]);
  const counts = useMemo(() => chipCounts(found), [found]);
  const rows = useMemo(() => found.filter((p) => matchesChip(p, chip)), [found, chip]);
  const ids = useMemo(() => rows.map((p) => p.id), [rows]);
  const selection = useRowSelection(ids);

  const save = useCallback(async (id: string, patch: Partial<PersonnelMember>): Promise<string | null> => {
    try {
      await updatePersonnel(id, patch);
      return null;
    } catch (err) {
      return describe(err);
    }
  }, [updatePersonnel]);

  const removeSelected = async () => {
    const people = rows.filter((p) => selection.selected.has(p.id));
    const ok = await confirm({
      title: t('setup.people.removeTitle', { n: people.length }),
      message: t('setup.people.removeMessage'),
      details: people.slice(0, 8).map((p) => `${p.name} (${p.employeeId})`),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    const failed: string[] = [];
    for (const p of people) await deletePersonnel(p.id).catch((err: unknown) => failed.push(`${p.employeeId}: ${describe(err)}`));
    selection.clear();
    if (failed.length) notify(t('setup.people.removeFailed', { n: failed.length, error: failed[0] }), { tone: 'warning' });
    else notify(t('setup.people.removed', { n: people.length }));
  };

  const filtered = chip !== 'all' || find.trim() !== '';
  return {
    chip, setChip, find, setFind, counts, rows, selection, total: personnelList.length, teams: teamsList,
    reset: filtered ? () => { setChip('all'); setFind(''); } : undefined,
    openPerson: personnelList.find((p) => p.id === openId), open: (p: PersonnelMember) => setOpenId(p.id), close: () => setOpenId(null),
    save, removeSelected, loadError: personnelError, reload: reloadPersonnel, excel: usePeopleExcel(),
  };
}
