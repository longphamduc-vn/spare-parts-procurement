import React from 'react';
import { ArrowDownLeft, ArrowUpRight, Cpu } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { StepRunRecord } from '../../types/ops';
import type { ParsedWireData } from './wireParse';
import { CopyButton } from './CopyButton';
import { chip, codeBlock, errorBox, muted, sectionTitle } from './styles';

/** An engine step (transform, join, db upsert, notify): no network call to show. */
export const InternalStepCard: React.FC<{ stepId: string; step?: StepRunRecord; wire: ParsedWireData }> = ({ stepId, step, wire }) => {
  const { t } = useLanguage();
  const info = wire.internalInfo;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={sectionTitle}><Cpu className="w-3.5 h-3.5" />{t('ops.wire.internal', { step: stepId })}</span>
        <span className={chip}>{wire.stepType}</span>
        <span className={`${muted} font-mono`}>{step ? `${step.latency_ms} ms` : '—'}</span>
      </div>
      <p className={muted}>{t('ops.wire.internalNote', 'This step runs inside the engine: it made no network call.')}</p>
      {info?.expression && (
        <div>
          <div className={muted}>{t('ops.wire.engine', { engine: info.engine ?? '' })}</div>
          <pre className={codeBlock}>{info.expression}</pre>
        </div>
      )}
      {info?.summary && <pre className={codeBlock}>{info.summary}</pre>}
      {step?.error && <pre className={`${errorBox} font-mono text-[11px] whitespace-pre-wrap`}>{JSON.stringify(step.error, null, 2)}</pre>}
    </div>
  );
};

const Meta: React.FC<{ label: string; value?: string }> = ({ label, value }) =>
  value ? (
    <div className={`${muted} break-all`}>
      {label}: <span className="font-mono text-slate-700 dark:text-slate-300">{value}</span>
    </div>
  ) : null;

export const RequestColumn: React.FC<{ stepId: string; wire: ParsedWireData }> = ({ stepId, wire }) => {
  const { t } = useLanguage();
  return (
    <section className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={sectionTitle}><ArrowUpRight className="w-3.5 h-3.5" />{t('ops.wire.request', { step: stepId })}</span>
        <span className="flex items-center gap-1.5">
          {wire.isReqSynthesized && <span className={chip} title={t('ops.wire.rebuiltHint', 'Not in the log: rebuilt from the step data')}>{t('ops.wire.rebuilt', 'rebuilt')}</span>}
          <span className={chip}>{wire.method || 'POST'}</span>
          {wire.reqBody && <CopyButton text={wire.reqBody} title={t('ops.wire.copyRequest', 'Copy the request')} />}
        </span>
      </div>
      <Meta label={t('ops.wire.endpoint', 'Endpoint')} value={wire.url || t('ops.wire.connectorCall', '(connector call)')} />
      <Meta label={t('ops.wire.headers', 'Headers')} value={wire.reqHeaders} />
      {wire.reqCookies !== '{}' && <Meta label={t('ops.wire.cookies', 'Cookies')} value={wire.reqCookies} />}
      <pre className={codeBlock}>{wire.reqBody || t('ops.wire.noRequest', '(no request body in the log)')}</pre>
    </section>
  );
};

export const ResponseColumn: React.FC<{ wire: ParsedWireData; failed: boolean }> = ({ wire, failed }) => {
  const { t } = useLanguage();
  return (
    <section className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={sectionTitle}><ArrowDownLeft className="w-3.5 h-3.5" />{t('ops.wire.response', 'Response')}</span>
        <span className="flex items-center gap-1.5">
          {wire.isRespSynthesized && <span className={chip} title={t('ops.wire.rebuiltHint', 'Not in the log: rebuilt from the step data')}>{t('ops.wire.rebuilt', 'rebuilt')}</span>}
          <span className={`${chip} ${failed ? 'text-rose-700 dark:text-rose-300' : ''}`}>HTTP {wire.status || (failed ? '500' : '200')}</span>
          {wire.respBody && <CopyButton text={wire.respBody} title={t('ops.wire.copyResponse', 'Copy the response')} />}
        </span>
      </div>
      <Meta label={t('ops.wire.latency', 'Latency')} value={wire.latency} />
      <Meta label={t('ops.wire.headers', 'Headers')} value={wire.respHeaders} />
      <pre className={codeBlock}>{wire.respBody || t('ops.wire.noResponse', '(no response body in the log)')}</pre>
    </section>
  );
};
