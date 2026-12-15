import { useCallback, useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useViewState } from '../../../hooks/useViewState';
import { lineToApi } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import type { LineConfig } from '../../../types/masterData';
import { normalizeEmNo } from '../../../utils/masterData';
import { useConfirm } from '../../common/Confirm';
import { useToast } from '../../common/Toast';
import { newEmNoDraft, type EmNoDraft } from '../../views/settings/EmNoDrawer';
import { emNoErrorText } from '../../views/settings/EmNoUi';
import type { OrgView } from '../organisation/orgUi';
import { useRowSelection } from '../organisation/useRowSelection';
import { chipCounts, equipmentRows, equipmentTree, matchesChip, matchesFind, type EquipmentChip } from './equipmentModel';

/** What the drawer shows: an EM No (new or stored) or a line. */
type Target = { kind: 'emNo'; draft: EmNoDraft } | { kind: 'line'; id: string };

/** Deleting the checked EM Nos, after a confirm; the result is said in a toast. */
function useDeleteEmNos() {
  const { t } = useLanguage();
  const { saveBatch } = useMasterData();
  const confirm = useConfirm();
  const notify = useToast();
  return useCallback(
    async (records: readonly EmNoRecord[]): Promise<boolean> => {
      const ok = await confirm({
        title: t('emNo.deleteConfirm', { count: records.length }),
        details: records.slice(0, 8).map((r) => r.emNo),
        confirmLabel: t('common.delete'),
        danger: true,
      });
      if (!ok) return false;
      const errors = await saveBatch('em-nos', [], records.map((r) => normalizeEmNo(r.emNo)));
      if (errors.length) notify(t('setup.equipment.deleteFailed', { error: errors.map((e) => emNoErrorText(t, e)).join(' · ') }), { tone: 'warning' });
      else notify(t('emNo.deleted', { count: records.length }));
      return true;
    },
    [t, saveBatch, confirm, notify],
  );
}

/** Settings › Lines & EM No: the rows, chips, find, view, tree, selection, the open entry and saving. */
export function useEquipment() {
  const { master, lines, processes, integrity, sync, reload, saveBatch } = useMasterData();
  const [chip, setChip] = useState<EquipmentChip>('all');
  const [find, setFind] = useState('');
  const [view, setView] = useViewState<OrgView>('setup:equipment:view', 'table');
  const [target, setTarget] = useState<Target | null>(null);

  const allRows = useMemo(() => equipmentRows(master.emNos, master.teams, integrity, master.lines), [master.emNos, master.teams, integrity, master.lines]);
  const found = useMemo(() => allRows.filter((r) => matchesFind(r, find)), [allRows, find]);
  const counts = useMemo(() => chipCounts(found), [found]);
  const rows = useMemo(() => found.filter((r) => matchesChip(r, chip)), [found, chip]);
  const filtered = chip !== 'all' || find.trim() !== '';
  const tree = useMemo(() => equipmentTree({ lines, processes, rows, showEmpty: !filtered }), [lines, processes, rows, filtered]);
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const selection = useRowSelection(rowIds);
  const deleteEmNos = useDeleteEmNos();

  const removeSelected = async () => {
    if (await deleteEmNos(rows.filter((r) => selection.selected.has(r.id)).map((r) => r.record))) selection.clear();
  };

  /** A line's processes and active flag; an error text, or null when saved. */
  const saveLine = useCallback(
    async (line: LineConfig): Promise<string | null> => {
      const errors = await saveBatch('lines', [lineToApi(line)], []);
      return errors.length ? errors.map((e) => e.message).join(' · ') : null;
    },
    [saveBatch],
  );

  return {
    chip, setChip, find, setFind, view, setView, counts, rows, tree, selection,
    total: allRows.length,
    reset: filtered ? () => { setChip('all'); setFind(''); } : undefined,
    openEmNo: (r: EmNoRecord) => setTarget({ kind: 'emNo', draft: { ...r } }),
    newEmNo: () => setTarget({ kind: 'emNo', draft: newEmNoDraft(master.teams.find((x) => x.active)?.id) }),
    openLine: (id: string) => setTarget({ kind: 'line', id }),
    close: () => setTarget(null),
    emNoDraft: target?.kind === 'emNo' ? target.draft : undefined,
    openLineConfig: target?.kind === 'line' ? lines.find((l) => l.id === target.id) : undefined,
    removeSelected, saveLine,
    loading: sync.mode === 'loading',
    loadError: sync.mode === 'error' ? sync.error : null,
    reload,
  };
}
