import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { emNoToApi } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import { emNoRecord } from '../../../utils/masterData';
import { emNoRuleError, lineFromEmNo } from '../../../utils/emNoRule';
import { emNoCheckText, emNoErrorText } from './EmNoUi';

const text = (v: unknown) => String(v ?? '').trim();

/**
 * EM Nos in the Excel-like grid: the code, the parts the server reads from it (read only), then
 * process, team, Machine > Unit > Assembly > Element and the Budget Team (ADMIN only).
 * Large lists (over 500 rows) are drawn as you scroll.
 */
export const EmNosGrid: React.FC<{ canEdit: boolean; canEditBudget: boolean }> = ({ canEdit, canEditBudget }) => {
  const { t } = useLanguage();
  const { master, lines, processes, emIndex, saveBatch } = useMasterData();
  const notify = useToast();

  const columns = useMemo<GridColumn<EmNoRecord>[]>(() => {
    const derived = (key: keyof EmNoRecord, title: string, width: number, apiField?: string): GridColumn<EmNoRecord> => ({
      key, title, type: 'text', width, readOnly: true, apiField, get: (r) => String(r[key] ?? ''),
    });
    return [
      {
        key: 'emNo',
        title: 'EM No',
        type: 'text',
        width: 140,
        required: true,
        upper: true,
        apiField: 'em_no',
        get: (r) => r.emNo,
        validate: (v) => {
          const code = emNoRuleError(text(v));
          return code ? emNoCheckText(t, { code }) : null;
        },
      },
      derived('factory', t('emNo.col.factory'), 70),
      derived('zone', t('emNo.col.zone'), 60),
      derived('groupLine', t('emNo.col.groupLine'), 80, 'group_line'),
      derived('floor', t('emNo.col.floor'), 60),
      derived('line', t('emNo.col.line'), 70),
      {
        key: 'process',
        title: t('emNo.col.process'),
        type: 'select',
        width: 80,
        required: true,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (r) => r.process,
        validate: (v, d) => {
          const l = lines.find((x) => x.id === lineFromEmNo(text(d.emNo)));
          return l && v && !l.processes.includes(text(v)) ? emNoCheckText(t, { code: 'PROCESS_NOT_ON_LINE', params: { line: l.id, process: text(v) } }) : null;
        },
      },
      {
        key: 'team',
        title: t('emNo.col.team'),
        type: 'select',
        width: 150,
        required: true,
        options: master.teams.map((x) => ({ value: x.id, label: x.name })),
        get: (r) => r.team,
      },
      { key: 'machine', title: t('emNo.col.machine'), type: 'text', width: 140, required: true, get: (r) => r.machine },
      { key: 'unit', title: t('emNo.col.unit'), type: 'text', width: 120, get: (r) => r.unit },
      { key: 'assembly', title: t('emNo.col.assembly'), type: 'text', width: 150, get: (r) => r.assembly },
      { key: 'element', title: t('emNo.col.element'), type: 'text', width: 180, get: (r) => r.element },
      { key: 'maker', title: t('emNo.col.maker'), type: 'text', width: 100, get: (r) => r.maker ?? '' },
      { key: 'modelProduct', title: t('emNo.col.model'), type: 'text', width: 140, apiField: 'model_product', get: (r) => r.modelProduct },
      { key: 'shop', title: t('emNo.col.shop'), type: 'text', width: 80, get: (r) => r.shop ?? '' },
      { key: 'budgetCode', title: t('emNo.col.budgetCode'), type: 'text', width: 110, readOnly: !canEditBudget, apiField: 'budget_code', get: (r) => r.budgetCode ?? '' },
      { key: 'budgetName', title: t('emNo.col.budgetName'), type: 'text', width: 160, readOnly: !canEditBudget, apiField: 'budget_name', get: (r) => r.budgetName ?? '' },
    ];
  }, [t, lines, processes, master.teams, canEditBudget]);

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const rows = upserts.map(({ draft }) => {
        const emNo = text(draft.emNo).toUpperCase();
        const old = emIndex.get(emNo);
        // Only a changed Budget Team is sent ("" = the team's); left out, the server keeps it.
        const code = text(draft.budgetCode);
        const name = text(draft.budgetName);
        const changed = canEditBudget && (code !== (old?.budgetCode ?? '') || name !== (old?.budgetName ?? ''));
        const budget = changed ? { budgetCode: code, budgetName: name } : {};
        return emNoToApi(
          emNoRecord({
            emNo,
            process: text(draft.process),
            team: text(draft.team),
            machine: text(draft.machine),
            unit: text(draft.unit),
            assembly: text(draft.assembly),
            element: text(draft.element),
            maker: text(draft.maker) || undefined,
            modelProduct: text(draft.modelProduct),
            shop: text(draft.shop) || undefined,
            ...budget,
          }),
        );
      });
      const problems = await saveBatch('em-nos', rows, deletes);
      if (problems.length === 0) notify(t('emNo.gridSaved', { changed: upserts.length, deleted: deletes.length }));
      return problems.map((p) => ({ key: p.key, field: p.field, message: emNoErrorText(t, p) }));
    },
    [t, emIndex, canEditBudget, saveBatch, notify],
  );

  return (
    <DataGrid
      label="em-nos"
      columns={columns}
      rows={master.emNos}
      rowKey={(r) => r.emNo}
      keyColumn="emNo"
      canEdit={canEdit}
      height={520}
      onSave={onSave}
      hint={t('emNo.gridHint')}
    />
  );
};
