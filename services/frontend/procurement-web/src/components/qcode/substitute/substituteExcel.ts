import type { Translate } from '../../../i18n/translate';
import type { SubstituteAnswer, SubstituteCandidate } from '../../../services/assistantApi';
import { stampedFileName } from '../../../utils/csv';
import { downloadXlsx, type XlsxCell } from '../../../utils/xlsx';

/** The code a substitute search started from. */
export interface SubstitutePart {
  item_code: string;
  description: string;
  maker: string;
  model: string;
}

/** A suggested model to export, with the part and the answer it came from. */
export interface SubstituteExportRow {
  part: SubstitutePart;
  answer: SubstituteAnswer;
  candidate: SubstituteCandidate;
}

/** One key per suggested model of a part. */
export const candidateKey = (itemCode: string, model: string) => `${itemCode}|${model.toUpperCase()}`;

/** A model EMS answered for and has no code of: the ones to register. */
export const needsRegistering = (c: SubstituteCandidate) => c.codes.length === 0 && !c.search_error;

/** The AI's own level for the model; a code without a model is always low. */
function confidence(t: Translate, answer: SubstituteAnswer, c: SubstituteCandidate): string {
  if (answer.description_only) return t('substituteAi.lowConfidence');
  return t(`substituteAi.confidenceLevel.${c.confidence}`);
}

/** Header and rows of the Excel of models to register as new codes. */
export function substituteExcelRows(t: Translate, rows: readonly SubstituteExportRow[]): XlsxCell[][] {
  const header = ['code', 'description', 'maker', 'model', 'newMaker', 'newModel', 'kind', 'reason', 'sources', 'confidence'].map((k) =>
    t(`substituteAi.excel.${k}`),
  );
  return [
    header,
    ...rows.map(({ part, answer, candidate: c }) => [
      part.item_code,
      part.description,
      part.maker,
      part.model,
      c.maker,
      c.model,
      t(`substituteAi.kind.${c.kind}`),
      c.reason,
      answer.links.join('\n'),
      confidence(t, answer, c),
    ]),
  ];
}

export function downloadSubstituteExcel(t: Translate, rows: readonly SubstituteExportRow[]): Promise<void> {
  return downloadXlsx(stampedFileName('substitute_models', 'xlsx'), substituteExcelRows(t, rows), t('substituteAi.excel.sheet'));
}
