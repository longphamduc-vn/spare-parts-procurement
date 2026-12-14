import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Bell, Check, Code2, Copy, Cpu, Database, Info, Sparkles } from 'lucide-react';
import type { StepRunRecord } from '../../types';
import type { ParsedWireData } from './wireParse';

/** Copies a payload; shows a tick for two seconds. */
function CopyButton({ text, title }: { text: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button onClick={copy} className="text-slate-400 hover:text-slate-200 text-xs transition" title={title}>
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

/** An engine step (transform, join, db upsert, notify): no network call to show. */
export function InternalStepCard({ stepId, step, wireData }: { stepId: string; step?: StepRunRecord; wireData: ParsedWireData }) {
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          {wireData.stepType === 'transform' ? (
            <Code2 className="w-4 h-4 text-purple-400" />
          ) : wireData.stepType === 'db_upsert' ? (
            <Database className="w-4 h-4 text-emerald-400" />
          ) : wireData.stepType === 'notify' ? (
            <Bell className="w-4 h-4 text-amber-400" />
          ) : (
            <Cpu className="w-4 h-4 text-blue-400" />
          )}
          <span className="font-bold text-slate-100 text-sm">
            Internal Step Execution: <span className="font-mono text-blue-400">{stepId}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 uppercase">
            {wireData.stepType}
          </span>
          <span className="font-mono text-slate-400">
            {step?.latency_ms !== undefined ? `${step.latency_ms} ms` : '--'}
          </span>
        </div>
      </div>

      <div className="bg-slate-900/60 rounded-lg p-3.5 border border-slate-800 text-xs space-y-2">
        <div className="flex items-center gap-2 text-slate-400">
          <Info className="w-3.5 h-3.5 text-blue-400" />
          <span>This is an in-memory workflow execution step. No external HTTP/Wire network calls were dispatched.</span>
        </div>

        {wireData.internalInfo?.expression && (
          <div className="mt-2">
            <span className="text-[11px] text-slate-400 font-mono">Engine: {wireData.internalInfo.engine}</span>
            <pre className="p-2.5 bg-slate-950 rounded border border-slate-800 font-mono text-purple-300 text-[11px] overflow-x-auto mt-1 custom-scrollbar">
              {wireData.internalInfo.expression}
            </pre>
          </div>
        )}

        {wireData.internalInfo?.summary && (
          <div className="mt-2 text-slate-300 font-mono text-[11px] bg-slate-950 p-2 rounded border border-slate-800">
            {wireData.internalInfo.summary}
          </div>
        )}
      </div>

      {step?.error && (
        <div className="bg-red-950/40 border border-red-800/60 rounded-lg p-3 text-xs text-red-300 font-mono">
          Error: {typeof step.error === 'object' ? JSON.stringify(step.error, null, 2) : String(step.error)}
        </div>
      )}
    </div>
  );
}

export function RequestColumn({ stepId, wireData }: { stepId: string; wireData: ParsedWireData }) {
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 text-xs">
          <span className="font-bold text-blue-400 flex items-center gap-1.5 font-mono">
            <ArrowUpRight className="w-3.5 h-3.5" />
            [WIRE: REQ] Outbound Request ({stepId})
          </span>
          <div className="flex items-center gap-2">
            {wireData.isReqSynthesized && (
              <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded font-mono text-[10px] flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                Dataset Params
              </span>
            )}
            <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-300 rounded font-mono text-[10px] font-bold">
              {wireData.method || 'POST'}
            </span>
            {wireData.reqBody && <CopyButton text={wireData.reqBody} title="Copy request payload" />}
          </div>
        </div>

        <div className="mt-2 text-xs font-mono text-slate-300 break-all space-y-1">
          <div>
            <span className="text-slate-400">Endpoint:</span>{' '}
            <span className="text-cyan-300 font-semibold">{wireData.url || '(Internal connector call)'}</span>
          </div>
          {wireData.reqHeaders && (
            <div className="text-[11px] text-slate-400">
              Headers: <span className="text-slate-300">{wireData.reqHeaders}</span>
            </div>
          )}
          {wireData.reqCookies && wireData.reqCookies !== '{}' && (
            <div className="text-[11px] text-slate-400">
              Cookies: <span className="text-slate-300">{wireData.reqCookies}</span>
            </div>
          )}
        </div>

        <div className="mt-3">
          <div className="text-[11px] font-mono text-slate-400 mb-1 flex items-center justify-between">
            <span>Request Payload Body (Nexacro XML):</span>
            {wireData.reqBody && (
              <span className="text-[10px] text-slate-500 font-mono">
                {wireData.reqBody.length} characters
              </span>
            )}
          </div>
          <pre className="p-3 bg-slate-900 rounded-lg border border-slate-800 text-[11px] font-mono text-emerald-400 overflow-x-auto custom-scrollbar max-h-72 leading-relaxed">
            {wireData.reqBody || '(No outbound request body captured)'}
          </pre>
        </div>
      </div>
    </div>
  );
}

export function ResponseColumn({ wireData, isCallFailed }: { wireData: ParsedWireData; isCallFailed: boolean }) {
  return (
    <div
      className={`bg-slate-950 border rounded-xl p-4 flex flex-col justify-between ${
        isCallFailed ? 'border-red-900/60' : 'border-slate-800'
      }`}
    >
      <div>
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 text-xs">
          <span
            className={`font-bold flex items-center gap-1.5 font-mono ${
              isCallFailed ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            [WIRE: RESP] Server Response
          </span>
          <div className="flex items-center gap-2">
            {wireData.isRespSynthesized && (
              <span className="px-1.5 py-0.5 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded font-mono text-[10px] flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                Dataset Outputs
              </span>
            )}
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                isCallFailed ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              HTTP {wireData.status || (isCallFailed ? '500' : '200')}
            </span>
            {wireData.respBody && <CopyButton text={wireData.respBody} title="Copy response payload" />}
          </div>
        </div>

        <div className="mt-2 text-xs font-mono text-slate-300 space-y-1">
          <div>
            <span className="text-slate-400">Latency:</span>{' '}
            <span className="text-amber-400 font-bold">{wireData.latency}</span>
            {wireData.respBody && (
              <>
                <span className="text-slate-700 mx-2">•</span>
                <span className="text-slate-400">Length:</span> {wireData.respBody.length} characters
              </>
            )}
          </div>
          {wireData.respHeaders && (
            <div className="text-[11px] text-slate-400 break-all">
              Headers: <span className="text-slate-300">{wireData.respHeaders}</span>
            </div>
          )}
        </div>

        <div className="mt-3">
          <div className="text-[11px] font-mono text-slate-400 mb-1 flex items-center justify-between">
            <span>Response Payload (Nexacro XML Dataset):</span>
            {wireData.respBody && (
              <span className="text-[10px] text-slate-500 font-mono">
                {wireData.respBody.length} characters
              </span>
            )}
          </div>
          <pre
            className={`p-3 bg-slate-900 rounded-lg border border-slate-800 text-[11px] font-mono overflow-x-auto custom-scrollbar max-h-72 leading-relaxed ${
              isCallFailed ? 'text-red-300' : 'text-blue-300'
            }`}
          >
            {wireData.respBody || '(No response payload captured in log stream)'}
          </pre>
        </div>
      </div>
    </div>
  );
}
