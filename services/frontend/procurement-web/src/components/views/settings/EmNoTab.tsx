import React, { useMemo, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { DataTable, Column } from '../../common/DataTable';
import { buttonClass } from '../../common/Drawer';
import type { EmNoRecord } from '../../../types/equipment';
import { EM_NO_COLUMNS, emNoCsvRow, normalizeEmNo } from '../../../utils/masterData';
import { downloadCsv } from '../../../utils/csv';
import { ViewSwitch, useMasterView } from './masterUi';
import { EmNosGrid } from './EmNosGrid';
import { EmNoRulePanel } from './EmNoRulePanel';
import { EmNoDrawer, newEmNoDraft, type EmNoDraft } from './EmNoDrawer';
import { EmNoImportDrawer } from './EmNoImportDrawer';
import { EmNoBudgetText, emNoBudget } from './EmNoUi';

/**
 * EM No master: equipment numbers only (no EBOM). The line comes from the code; each EM No runs
 * one process of that line and belongs to a team, so purchase lines can be checked against it.
 */
export const EmNoTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const { master, integrity, removeEmNos } = useMasterData();
  const canEditBudget = usePermissions().editBudget;
  const [view, setView] = useMasterView();
  const notify = useToast();
  const confirm = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<EmNoDraft | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const issuesByEm = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of integrity) if (i.area === 'EM_NO') m.set(i.ref, [...(m.get(i.ref) ?? []), i.message]);
    return m;
  }, [integrity]);
  const teamName = useMemo(() => new Map(master.teams.map((x) => [x.id, x.name])), [master.teams]);

  const columns: Column<EmNoRecord>[] = [
    { key: 'emNo', header: 'EM No', value: (r) => r.emNo, className: 'font-mono font-bold whitespace-nowrap' },
    { key: 'line', header: t('emNo.col.line'), value: (r) => r.line, filterable: true, className: 'font-mono whitespace-nowrap' },
    { key: 'process', header: t('emNo.col.process'), value: (r) => r.process, filterable: true, className: 'font-mono' },
    { key: 'machine', header: t('emNo.col.machine'), value: (r) => r.machine, filterable: true },
    { key: 'unit', header: t('emNo.col.unit'), value: (r) => r.unit },
    { key: 'assembly', header: t('emNo.col.assembly'), value: (r) => r.assembly },
    { key: 'element', header: t('emNo.col.element'), value: (r) => r.element, className: 'max-w-[220px] truncate' },
    { key: 'team', header: t('emNo.col.team'), value: (r) => teamName.get(r.team) ?? r.team, filterable: true, className: 'whitespace-nowrap' },
    {
      key: 'budget',
      header: t('emNo.col.budget'),
      value: (r) => emNoBudget(r, master.teams).code,
      render: (r) => <EmNoBudgetText budget={emNoBudget(r, master.teams)} />,
      className: 'max-w-[160px]',
    },
    {
      key: 'links',
      header: t('emNo.col.links'),
      value: (r) => (issuesByEm.has(normalizeEmNo(r.emNo)) ? t('emNo.linksBroken') : t('emNo.linksOk')),
      filterable: true,
      render: (r) => {
        const issues = issuesByEm.get(normalizeEmNo(r.emNo));
        return issues ? (
          <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400" title={issues.join(' | ')}>
            {t('emNo.linksBroken')}
          </span>
        ) : (
          <span className="text-[10px] text-emerald-700 dark:text-emerald-400">{t('emNo.linksOk')}</span>
        );
      },
    },
  ];

  const exportCsv = () => {
    const rows = master.emNos.filter((r) => !selected.size || selected.has(r.id));
    downloadCsv(`em-no-${new Date().toISOString().slice(0, 10)}.csv`, [[...EM_NO_COLUMNS], ...rows.map(emNoCsvRow)]);
  };

  const deleteSelected = async () => {
    if (!(await confirm({ title: t('emNo.deleteConfirm', { count: selected.size }), danger: true, confirmLabel: t('common.delete') }))) return;
    removeEmNos([...selected]);
    notify(t('emNo.deleted', { count: selected.size }));
    setSelected(new Set());
  };

  return (
    <div className="space-y-3">
      <EmNoRulePanel />
      <ViewSwitch view={view} onChange={setView} />
      {view === 'grid' ? (
        <EmNosGrid canEdit={canEdit} canEditBudget={canEditBudget} />
      ) : (
      <DataTable
        rows={master.emNos}
        columns={columns}
        rowKey={(r) => r.id}
        ariaLabel="EM Nos"
        searchPlaceholder={t('emNo.searchPlaceholder')}
        onRowClick={(r) => setDraft({ ...r })}
        selection={canEdit ? { selected, onChange: setSelected } : undefined}
        toolbar={
          <>
            <button type="button" className={buttonClass.secondary} onClick={exportCsv}>
              <Download className="w-3.5 h-3.5" /> {t('common.exportCsv')}{selected.size ? ` ${selected.size}` : ''}
            </button>
            {canEdit && (
              <>
                <button type="button" className={buttonClass.danger} disabled={!selected.size} title={selected.size ? undefined : t('emNo.selectToDelete')} onClick={() => void deleteSelected()}>
                  <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
                </button>
                <button type="button" className={buttonClass.secondary} onClick={() => setImportOpen(true)}>
                  <Upload className="w-3.5 h-3.5" /> {t('common.importExcel')}
                </button>
                <button type="button" className={buttonClass.primary} onClick={() => setDraft(newEmNoDraft(master.teams.find((x) => x.active)?.id))}>
                  <Plus className="w-3.5 h-3.5" /> {t('emNo.new')}
                </button>
              </>
            )}
          </>
        }
      />
      )}

      {draft && <EmNoDrawer initial={draft} canEdit={canEdit} canEditBudget={canEditBudget} onClose={() => setDraft(null)} />}
      {importOpen && <EmNoImportDrawer canEditBudget={canEditBudget} onClose={() => setImportOpen(false)} />}
    </div>
  );
};
