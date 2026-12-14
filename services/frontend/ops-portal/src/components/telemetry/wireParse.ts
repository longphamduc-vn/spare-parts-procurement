import type { StepRunRecord } from '../../types';
import { formatXml, synthesizeRequestXml, synthesizeResponseXml } from './wireXml';

export interface ParsedWireData {
  hasWireCall: boolean;
  stepType: string;
  connector?: string;
  method?: string;
  url?: string;
  reqHeaders?: string;
  reqCookies?: string;
  reqBody?: string;
  isReqSynthesized?: boolean;
  status?: string;
  latency?: string;
  respHeaders?: string;
  respBody?: string;
  isRespSynthesized?: boolean;
  errorDetail?: string;
  internalInfo?: {
    engine?: string;
    expression?: string;
    table?: string;
    channel?: string;
    summary?: string;
    rawLines?: string[];
  };
}

export interface WireInput {
  stepId: string;
  step?: StepRunRecord;
  logs: string;
  isFailed: boolean;
}

const KNOWN_OPS: Record<string, string> = {
  fetch_item_master: '/ems/purchasing/item/popup_retrieve.do',
  fetch_target_stock: '/ems/stock_management/target_stock/search.do',
  fetch_item_details: '/ems/spare_parts/item_detail/retrieve.do',
  fetch_po_interlocks: '/ems/purchasing/item_po_status/list.do',
  get_wip_entity: '/emsquality/qc100/qc110Nav/retrieveWipEntity.do',
  get_wo_master: '/emsquality/qc100/qc110Nav/WoMasterRetInit.do',
  get_status_history: '/emsquality/qc100/qc110Nav/statusHistory.do',
};

/** A log line that starts a new entry; anything else continues the previous one's body. */
const ENTRY_START = /^\[\d{4}-\d{2}-\d{2}/;

interface StepStart {
  targetOp: string;
  stepType: string;
  stepParams: { params?: unknown; in_datasets?: unknown } | null;
}

/** Operation, type and params of the step, from its START line, else guessed from its id. */
function stepStartOf(logLines: string[], stepId: string): StepStart {
  let targetOp = '';
  let stepType = 'call';
  let stepParams: StepStart['stepParams'] = null;
  const startLine = logLines.find(
    (l) => (l.includes(`id=${stepId} `) || l.includes(`id=${stepId}]`)) &&
      (l.includes('[STEP: START]') || l.includes('[STEP:START]'))
  );
  if (startLine) {
    const opMatch = startLine.match(/"operation":\s*"([^"]+)"/);
    if (opMatch) targetOp = opMatch[1];
    const typeMatch = startLine.match(/type=(\w+)/);
    if (typeMatch) stepType = typeMatch[1];
    const paramMatch = startLine.match(/with_params=(.*)$/);
    if (paramMatch) {
      try {
        stepParams = JSON.parse(paramMatch[1]);
      } catch {
        // params logged in a non-JSON form: the step is shown without them
      }
    }
  }
  if (!targetOp) targetOp = KNOWN_OPS[stepId] || '';
  if (stepType === 'call') stepType = typeFromId(stepId);
  return { targetOp, stepType, stepParams };
}

export function typeFromId(stepId: string): string {
  if (stepId.includes('transform') || stepId.includes('normalize') || stepId.includes('evaluate')) return 'transform';
  if (stepId.includes('join')) return 'join';
  if (stepId.includes('db') || stepId.includes('upsert') || stepId.includes('save')) return 'db_upsert';
  if (stepId.includes('notify') || stepId.includes('alert') || stepId.includes('slack')) return 'notify';
  return 'call';
}

/** First index in [from, to) whose line holds `tag`. */
function scanForward(logLines: string[], from: number, to: number, tag: string): number {
  for (let i = from; i < to; i++) if (logLines[i].includes(tag)) return i;
  return -1;
}

/** Last index in [to, from] whose line holds `tag`, searching back from `from`. */
function scanBack(logLines: string[], from: number, to: number, tag: string): number {
  for (let i = from; i >= to; i--) if (logLines[i].includes(tag)) return i;
  return -1;
}

function mentionsOp(line: string, targetOp: string, opKeyword: string): boolean {
  return line.includes(targetOp) || (opKeyword !== '' && line.includes(opKeyword));
}

function findRequest(logLines: string[], targetOp: string, opKeyword: string, stepId: string): number {
  let index = -1;
  if (targetOp) {
    index = logLines.findIndex((l) => l.includes('[WIRE: REQ]') && mentionsOp(l, targetOp, opKeyword));
    if (index === -1) {
      // A [CALL] line naming the operation, then the [WIRE: REQ] just after it.
      const callIdx = logLines.findIndex((l) => l.includes('[CALL]') && mentionsOp(l, targetOp, opKeyword));
      if (callIdx !== -1) index = scanForward(logLines, callIdx + 1, Math.min(callIdx + 10, logLines.length), '[WIRE: REQ]');
    }
  }
  if (index === -1) {
    index = logLines.findIndex((l) => (l.includes('[WIRE: REQ]') || l.includes('[WIRE:REQ]')) && l.includes(stepId));
  }
  return index;
}

function findResponse(logLines: string[], targetOp: string, opKeyword: string, reqIndex: number): number {
  let index = -1;
  if (targetOp) {
    index = logLines.findIndex((l) => l.includes('[WIRE: RESP]') && mentionsOp(l, targetOp, opKeyword));
    if (index === -1) {
      // A [RESP] line naming the operation, then the [WIRE: RESP] just before it.
      const respOpIdx = logLines.findIndex((l) => l.includes('[RESP]') && mentionsOp(l, targetOp, opKeyword));
      if (respOpIdx !== -1) index = scanBack(logLines, respOpIdx - 1, Math.max(0, respOpIdx - 15), '[WIRE: RESP]');
    }
  }
  if (index === -1 && reqIndex !== -1) {
    index = scanForward(logLines, reqIndex + 1, Math.min(reqIndex + 15, logLines.length), '[WIRE: RESP]');
  }
  return index;
}

/** The body= of a wire line plus the lines that continue it. */
function bodyAt(logLines: string[], index: number): string {
  const parts: string[] = [];
  const bodyMatch = logLines[index].match(/body=(.*)/);
  if (bodyMatch && bodyMatch[1]) parts.push(bodyMatch[1]);
  for (let j = index + 1; j < logLines.length; j++) {
    if (ENTRY_START.test(logLines[j])) break;
    parts.push(logLines[j]);
  }
  return parts.join('\n').trim();
}

function requestOf(logLines: string[], reqIndex: number, url: string, start: StepStart) {
  const req = { connector: 'ems', method: 'POST', url, headers: '{"Content-Type": "text/xml; charset=UTF-8"}', cookies: '{}', body: '', synthesized: false };
  if (reqIndex !== -1) {
    const line = logLines[reqIndex];
    req.connector = line.match(/connector=(\w+)/)?.[1] ?? req.connector;
    const methodMatch = line.match(/\s+(POST|GET|PUT|DELETE)\s+(https?:\/\/\S+)/);
    if (methodMatch) {
      req.method = methodMatch[1];
      req.url = methodMatch[2];
    }
    req.headers = line.match(/headers=(\{.*?\})/)?.[1] ?? req.headers;
    req.cookies = line.match(/cookies=(\{.*?\})/)?.[1] ?? req.cookies;
    req.body = bodyAt(logLines, reqIndex);
  }
  if (!req.body && start.stepParams) {
    req.body = synthesizeRequestXml(start.stepParams.params, start.stepParams.in_datasets);
    if (req.body) req.synthesized = true;
  }
  if (req.body) req.body = formatXml(req.body);
  return req;
}

function responseOf(logLines: string[], respIndex: number, input: WireInput) {
  const { step, isFailed } = input;
  const resp = {
    status: step?.status === 'success' ? '200' : isFailed ? '500' : '200',
    latency: step?.latency_ms !== undefined ? `${step.latency_ms}ms` : '',
    headers: '{"content-type": "application/xml; charset=utf-8"}',
    body: '',
    synthesized: false,
  };
  if (respIndex !== -1) {
    const line = logLines[respIndex];
    resp.status = line.match(/status=(\w+|\d+)/)?.[1] ?? resp.status;
    resp.latency = line.match(/latency=(\S+)/)?.[1] ?? resp.latency;
    resp.headers = line.match(/headers=(\{.*?\})/)?.[1] ?? resp.headers;
    resp.body = bodyAt(logLines, respIndex);
  }
  if (!resp.body && step?.outputs) {
    resp.body = synthesizeResponseXml(step.outputs);
    if (resp.body) resp.synthesized = true;
  }
  if (resp.body) resp.body = formatXml(resp.body);
  return resp;
}

function errorDetailOf(logLines: string[], stepId: string, targetOp: string, step?: StepRunRecord): string | undefined {
  if (step?.error?.message) return step.error.message;
  const errLine = logLines.find(
    (l) => (l.includes(`id=${stepId}`) || (targetOp && l.includes(targetOp))) &&
      (l.includes('[ERROR]') || l.includes('status=500') || l.includes('error='))
  );
  if (!errLine) return undefined;
  const errMatch = errLine.match(/error=(.*)/);
  return errMatch ? errMatch[1] : errLine;
}

const SUMMARY_TAG: Record<string, string> = { join: '[JOIN]', db_upsert: '[DB_UPSERT]', notify: '[NOTIFY]' };

/** What an engine step (transform, join, db upsert, notify) logged about itself. */
function internalInfoOf(logLines: string[], stepId: string, stepType: string): ParsedWireData['internalInfo'] {
  const lines = logLines.filter((l) => l.includes(stepId));
  if (stepType === 'transform') {
    const tfLine = lines.find((l) => l.includes('[TRANSFORM]'));
    if (!tfLine) return undefined;
    const exprMatch = tfLine.match(/expr="(.*?)"/);
    return {
      engine: 'jmespath',
      expression: exprMatch ? exprMatch[1] : 'JMESPath Transform Expression',
      summary: lines.find((l) => l.includes('[STEP: DONE]')) || 'Transform executed',
    };
  }
  const tag = SUMMARY_TAG[stepType];
  const line = tag ? lines.find((l) => l.includes(tag)) : undefined;
  return line ? { summary: line } : undefined;
}

/** The wire call (request, response, error) of one step, read from the run's log lines. */
export function parseWireData(input: WireInput): ParsedWireData {
  const { stepId, step, logs } = input;
  if (!stepId) return { hasWireCall: false, stepType: 'call', errorDetail: step?.error?.message };

  const logLines = (logs || '').split('\n');
  const start = stepStartOf(logLines, stepId);
  const { targetOp, stepType } = start;
  const opKeyword = targetOp.split('/').filter(Boolean).pop() || targetOp;
  const emsBaseUrl = import.meta.env.VITE_EMS_SIM_URL || '/ems';
  const opUrl = targetOp ? `${emsBaseUrl}${targetOp}` : '';

  const reqIndex = findRequest(logLines, targetOp, opKeyword, stepId);
  const req = requestOf(logLines, reqIndex, opUrl, start);
  const resp = responseOf(logLines, findResponse(logLines, targetOp, opKeyword, reqIndex), input);

  return {
    hasWireCall: Boolean(req.url || req.body || resp.body || targetOp),
    stepType,
    connector: req.connector,
    method: req.method,
    url: req.url || opUrl,
    reqHeaders: req.headers,
    reqCookies: req.cookies,
    reqBody: req.body,
    isReqSynthesized: req.synthesized,
    status: resp.status || (step?.status === 'success' ? '200' : input.isFailed ? '500' : '200'),
    latency: resp.latency || (step?.latency_ms !== undefined ? `${step.latency_ms}ms` : '--'),
    respHeaders: resp.headers,
    respBody: resp.body,
    isRespSynthesized: resp.synthesized,
    errorDetail: errorDetailOf(logLines, stepId, targetOp, step),
    internalInfo: internalInfoOf(logLines, stepId, stepType),
  };
}
