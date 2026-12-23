import React, { useMemo, useState } from 'react';
import { stampedFileName } from '../../utils/csv';
import { ERRORS_COLUMN } from '../../utils/importErrors';
import { ImportDialog } from '../common/ImportDialog';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { COST_TEMPLATE_HEADERS, parseCostFeedback } from '../../utils/costFeedback';
import type { RequisitionItem, ReviewAction } from '../../types/requisition';
import type { ReviewPayload } from '../../utils/review';

interface Props {
  requisitions: readonly RequisitionItem[];
  onReview: (id: string, action: ReviewAction, payload: ReviewPayload) => string | null;
  onClose: () => void;
}

/**
 * Import offline Cost team feedback (.xlsx or pasted from Excel) and apply COST_DECISION
 * through the review rules (CHANGES sends the requisition back to Requestor as FEEDBACK_PENDING).
 */
export const CostFeedbackImportDialog: React.FC<Props> = ({ requisitions, onReview, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const [text, setText] = useState('');

  const parsed = useMemo(() => parseCostFeedback(text, requisitions), [text, requisitions]);
  const valid = parsed.filter((r) => r.errors.length === 0);
  const invalid = parsed.filter((r) => r.errors.length > 0);

  const errorRows = useMemo(() => {
    if (!invalid.length) return [];
    return [
      [...COST_TEMPLATE_HEADERS, ERRORS_COLUMN],
      ...invalid.map((r) => [
        r.code,
        r.outcome ?? (r.raw[1] ?? ''),
        r.unitPrice !== undefined ? String(r.unitPrice) : (r.raw[2] ?? ''),
        r.reviewer,
        r.feedback,
        r.errors.join('; '),
      ]),
    ];
  }, [invalid]);

  const apply = () => {
    let ok = 0;
    let failed = 0;
    for (const r of valid) {
      if (!r.req || !r.outcome) continue;
      const err = onReview(r.req.id, 'COST_DECISION', {
        outcome: r.outcome,
        onBehalfOf: r.reviewer,
        note: r.feedback || undefined,
        unitPrice: r.outcome === 'APPROVE' ? r.unitPrice : undefined,
      });
      if (err) failed += 1;
      else ok += 1;
    }
    notify(
      failed > 0
        ? t('reviewList.costExchange.toastPartial', { ok, failed })
        : t('reviewList.costExchange.toastDone', { ok }),
      { tone: failed > 0 ? 'warning' : 'success' },
    );
    onClose();
  };

  return (
    <ImportDialog
      title={t('reviewList.costExchange.importTitle')}
      intro={t('reviewList.costExchange.importIntro')}
      template={{
        fileName: stampedFileName('cost_feedback_template', 'xlsx'),
        rows: [
          [...COST_TEMPLATE_HEADERS],
          ['REQ-2026-001', 'APPROVE', '95', 'Cost Team', 'Agreed unit price'],
          ['REQ-2026-002', 'CHANGES', '', 'Cost Team', 'Please clarify requested quantity'],
        ],
        sheet: { lists: { 1: ['APPROVE', 'CHANGES', 'REJECT'] }, textCols: [0] },
      }}
      columns={[
        { title: 'REQ', required: true, values: t('reviewList.costExchange.colReq') },
        { title: 'Cost Decision', required: true, values: 'APPROVE / CHANGES / REJECT' },
        { title: 'Agreed Unit Price', values: t('reviewList.costExchange.colPrice') },
        { title: 'Cost Reviewer', values: t('reviewList.costExchange.colReviewer') },
        { title: 'Cost Feedback', values: t('reviewList.costExchange.colFeedback') },
      ]}
      placeholder={t('reviewList.costExchange.placeholder')}
      text={text}
      onText={setText}
      errorRows={errorRows}
      errorFileName={stampedFileName('cost_feedback_errors', 'xlsx')}
      applyLabel={t('reviewList.costExchange.apply', { count: valid.length })}
      canApply={valid.length > 0}
      onApply={apply}
      onClose={onClose}
      status={
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {t('reviewList.costExchange.status', { valid: valid.length, invalid: invalid.length })}
        </span>
      }
      preview={
        parsed.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">{t('reviewList.costExchange.noRows')}</p>
        ) : (
          <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="p-2 text-left">REQ</th>
                  <th className="p-2 text-left">{t('reviewList.costExchange.thDecision')}</th>
                  <th className="p-2 text-right">{t('reviewList.costExchange.thPrice')}</th>
                  <th className="p-2 text-left">{t('reviewList.costExchange.thReviewer')}</th>
                  <th className="p-2 text-left">{t('reviewList.costExchange.thFeedback')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {parsed.map((r) => (
                  <tr key={r.rowNumber} className={r.errors.length ? 'bg-rose-50/70 dark:bg-rose-950/30' : ''}>
                    <td className="p-2 font-mono font-semibold whitespace-nowrap">{r.code || '—'}</td>
                    <td className="p-2 whitespace-nowrap font-semibold">
                      <span
                        className={
                          r.outcome === 'APPROVE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : r.outcome === 'CHANGES'
                              ? 'text-amber-700 dark:text-amber-400'
                              : r.outcome === 'REJECT'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-500'
                        }
                      >
                        {r.outcome ?? '—'}
                      </span>
                    </td>
                    <td className="p-2 text-right font-mono">{r.unitPrice !== undefined ? `$${r.unitPrice}` : '—'}</td>
                    <td className="p-2 whitespace-nowrap">{r.reviewer}</td>
                    <td className="p-2">
                      {r.errors.length > 0 ? (
                        <span className="text-rose-600 dark:text-rose-300 font-semibold">{r.errors.join(' · ')}</span>
                      ) : (
                        <span className="text-slate-600 dark:text-slate-300">{r.feedback || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    />
  );
};
