import React from 'react';
import { AlertTriangle, CheckCircle2, Download, RotateCcw, Sparkles } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { SubstituteAnswer, SubstituteCandidate } from '../../../services/assistantApi';
import { Drawer, buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { candidateKey, downloadSubstituteExcel, needsRegistering, type SubstitutePart } from './substituteExcel';
import { DoneSummary, ProgressSummary, StatusChip } from './SubstituteProgress';
import { useSubstituteSearch, type SubstituteCard } from './useSubstituteSearch';

const muted = 'text-[11px] text-slate-500 dark:text-slate-400';
const pill = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold';

interface Props {
  parts: readonly SubstitutePart[];
  onClose: () => void;
  /** Puts EMS codes of a suggested model into the search results. */
  onShowCodes: (codes: string[]) => void;
}

interface CandidateProps {
  itemCode: string;
  candidate: SubstituteCandidate;
  picked: boolean;
  onToggle: (key: string) => void;
  onShowCodes: (codes: string[]) => void;
}

/** One suggested model: its EMS codes, or a box to export it for registering. */
const CandidateRow: React.FC<CandidateProps> = ({ itemCode, candidate: c, picked, onToggle, onShowCodes }) => {
  const { t } = useLanguage();
  const key = candidateKey(itemCode, c.model);
  return (
    <li className="py-2 border-t border-slate-100 dark:border-slate-800 first:border-t-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{c.model}</span>
        {c.maker && <span className={muted}>· {c.maker}</span>}
        <span className={`${pill} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300`}>{t(`substituteAi.kind.${c.kind}`)}</span>
        <span className={`${pill} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300`}>{t(`substituteAi.confidenceLevel.${c.confidence}`)}</span>
        {c.codes.length > 0 && <span className={`${pill} bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`}>{t('substituteAi.inEms')}</span>}
        {needsRegistering(c) && <span className={`${pill} bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300`}>{t('substituteAi.notInEms')}</span>}
      </div>
      {c.reason && <p className={`${muted} mt-0.5`}>{c.reason}</p>}
      {c.search_error && <p className="text-[11px] text-rose-600 dark:text-rose-300 mt-0.5">{t('substituteAi.searchFailed')}</p>}
      {c.codes.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {c.codes.map((code) => (
            <span key={code.item} className="font-mono text-[11px] text-slate-700 dark:text-slate-300" title={code.description}>
              {code.item}
            </span>
          ))}
          <button type="button" onClick={() => onShowCodes(c.codes.map((code) => code.item))} className="text-[11px] font-semibold text-blue-600 hover:underline">
            {t('substituteAi.show')}
          </button>
        </div>
      )}
      {needsRegistering(c) && (
        <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
          <input type="checkbox" checked={picked} onChange={() => onToggle(key)} className="rounded border-slate-300 dark:border-slate-600" />
          {t('substituteAi.pickForExport')}
        </label>
      )}
    </li>
  );
};

/** Whether the answer rests on sources, with the links. */
const Trust: React.FC<{ answer: SubstituteAnswer }> = ({ answer }) => {
  const { t } = useLanguage();
  if (answer.description_only) return <p className="text-[11px] text-amber-700 dark:text-amber-300">{t('substituteAi.lowConfidence')}</p>;
  if (!answer.sourced) return <p className="text-[11px] text-amber-700 dark:text-amber-300">{t('substituteAi.unchecked')}</p>;
  return (
    <p className={`${muted} inline-flex items-center gap-1`}>
      <CheckCircle2 className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />
      {t('substituteAi.sourced')}
      {answer.links.map((href, i) => (
        <a key={href} href={href} target="_blank" rel="noreferrer" className="font-semibold text-blue-600 hover:underline" title={href}>
          [{i + 1}]
        </a>
      ))}
    </p>
  );
};

/** Why a code got no answer, with a way to ask again. */
const CardError: React.FC<{ errorKey?: string; onRetry: () => void }> = ({ errorKey, onRetry }) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-[11px] text-rose-600 dark:text-rose-300 inline-flex items-center gap-1">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {t(errorKey ?? 'assistant.error.other')}
      </p>
      <button type="button" onClick={onRetry} className={buttonClass.secondary}>
        <RotateCcw className="w-3.5 h-3.5" /> {t('substituteAi.retry')}
      </button>
    </div>
  );
};

/** One selected code: the AI's models as they come, or why there are none. */
const Card: React.FC<{
  card: SubstituteCard;
  place: number;
  picked: Set<string>;
  onToggle: (key: string) => void;
  onRetry: () => void;
  onShowCodes: (codes: string[]) => void;
}> = ({
  card,
  place,
  picked,
  onToggle,
  onRetry,
  onShowCodes,
}) => {
  const { t } = useLanguage();
  const { part, status, answer, errorKey } = card;
  return (
    <section className="rounded-xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
      <header>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{part.item_code}</span>
          <StatusChip card={card} place={place} />
        </div>
        <div className={`${muted} truncate`} title={part.description}>{part.description}</div>
        <div className={muted}>{part.model ? t('substituteAi.original', { model: part.model, maker: part.maker || '—' }) : t('substituteAi.noModel')}</div>
      </header>
      {status === 'error' && <CardError errorKey={errorKey} onRetry={onRetry} />}
      {answer && (
        <>
          {answer.candidates.length > 0 && <DoneSummary answer={answer} />}
          <Trust answer={answer} />
          {answer.candidates.length === 0 ? (
            <p className={muted}>{t('substituteAi.none')}</p>
          ) : (
            <ul>
              {answer.candidates.map((c) => (
                <CandidateRow
                  key={c.model}
                  itemCode={part.item_code}
                  candidate={c}
                  picked={picked.has(candidateKey(part.item_code, c.model))}
                  onToggle={onToggle}
                  onShowCodes={onShowCodes}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
};

/** A waiting card's place in line (1 = next). */
const waitingPlace = (cards: readonly SubstituteCard[], card: SubstituteCard) =>
  cards.filter((c) => c.status === 'waiting').indexOf(card) + 1;

/** Substitute models by AI for the selected codes, each searched in EMS; the rest go to Excel. */
export const SubstituteAiDrawer: React.FC<Props> = ({ parts, onClose, onShowCodes }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const { cards, picked, toggle, retry, exportRows } = useSubstituteSearch(parts);

  const exportExcel = () => {
    downloadSubstituteExcel(t, exportRows)
      .then(() => notify(t('substituteAi.exported', { n: exportRows.length })))
      .catch(() => notify(t('substituteAi.exportFailed'), { tone: 'warning' }));
  };

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <span className={muted}>{t('substituteAi.picked', { n: exportRows.length })}</span>
      <button type="button" onClick={exportExcel} disabled={exportRows.length === 0} className={buttonClass.primary}>
        <Download className="w-3.5 h-3.5" /> {t('substituteAi.export')}
      </button>
    </div>
  );

  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-xl"
      title={
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-blue-600" /> {t('substituteAi.title')}
        </span>
      }
      subtitle={t('substituteAi.subtitle')}
      footer={footer}
    >
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 mb-3 px-5 pt-4 pb-2 bg-surface dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
        <ProgressSummary cards={cards} />
      </div>
      <div className="space-y-3">
        {cards.map((card) => (
          <Card
            key={card.part.item_code}
            card={card}
            place={waitingPlace(cards, card)}
            picked={picked}
            onToggle={toggle}
            onRetry={() => retry(card.part)}
            onShowCodes={onShowCodes}
          />
        ))}
      </div>
    </Drawer>
  );
};
