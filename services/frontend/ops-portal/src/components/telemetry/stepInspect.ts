import { typeFromId } from './wireParse';

export interface StepLogs {
  stepLogs: string[];
  stepParams: unknown;
  stepType: string;
}

const END_TAGS = ['[STEP: DONE]', '[STEP: FAILED]', '[STEP:DONE]', '[STEP:FAILED]', '[STEP: SKIPPED]', '[STEP:SKIPPED]'];

/** The log lines of one step (START to DONE/FAILED/SKIPPED), its params and its type. */
export function stepLogsOf(logs: string, stepId: string): StepLogs {
  if (!logs || !stepId) return { stepLogs: [], stepParams: null, stepType: 'call' };
  const logLines = logs.split('\n');
  const matchedLines: string[] = [];
  let inStep = false;
  let params: unknown = null;
  let type = 'call';
  for (const line of logLines) {
    if (line.includes(`id=${stepId}`) && (line.includes('[STEP: START]') || line.includes('[STEP:START]'))) {
      inStep = true;
      type = line.match(/type=(\w+)/)?.[1] ?? type;
      const paramMatch = line.match(/with_params=(.*)$/);
      if (paramMatch) params = parseParams(paramMatch[1]);
    }
    if (!inStep) continue;
    matchedLines.push(line);
    const isEnd = (line.includes(`id=${stepId}`) || line.includes(`step_id='${stepId}'`)) && END_TAGS.some((t) => line.includes(t));
    if (isEnd) inStep = false;
  }
  return {
    // No START line: every line that names the step.
    stepLogs: matchedLines.length > 0 ? matchedLines : logLines.filter((l) => l.includes(stepId)),
    stepParams: params,
    stepType: type === 'call' ? typeFromId(stepId) : type,
  };
}

/** Params logged as JSON are parsed; anything else is shown as the raw text. */
function parseParams(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

type Row = Record<string, unknown>;

export interface Tabular {
  columns: string[];
  rows: Row[];
  isSingleObj: boolean;
}

function isObject(v: unknown): v is Row {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function columnsOf(rows: unknown[]): string[] {
  const colSet = new Set<string>();
  rows.forEach((row) => {
    if (row && typeof row === 'object') Object.keys(row).forEach((k) => colSet.add(k));
  });
  return Array.from(colSet);
}

/** Unwrap single-key wrappers such as { data: { catalog_items: [...] } }. */
function unwrap(outputs: unknown): unknown {
  let data = outputs;
  while (isObject(data) && Object.keys(data).length === 1) {
    const val = data[Object.keys(data)[0]];
    if (typeof val === 'object' && val !== null) data = val;
    else break;
  }
  return data;
}

/** A step's outputs as a table (columns and rows) when they have that shape, else null. */
export function tabularOf(outputs: unknown): Tabular | null {
  if (!outputs) return null;
  const data = unwrap(outputs);
  if (Array.isArray(data) && data.length > 0) {
    if (typeof data[0] === 'object' && data[0] !== null) return { columns: columnsOf(data), rows: data as Row[], isSingleObj: false };
    return { columns: ['value'], rows: data.map((v) => ({ value: v })), isSingleObj: false };
  }
  if (!isObject(data) || Object.keys(data).length === 0) return null;
  // An object with a list in it ({ items: [...], total: 10 }): the list.
  const arrayKey = Object.keys(data).find((k) => Array.isArray(data[k]) && (data[k] as unknown[]).length > 0);
  const arr = arrayKey ? (data[arrayKey] as unknown[]) : null;
  if (arr && typeof arr[0] === 'object' && arr[0] !== null) return { columns: columnsOf(arr), rows: arr as Row[], isSingleObj: false };
  // Otherwise its keys and values as a two-column table.
  const rows = Object.entries(data).map(([k, v]) => ({
    parameter: k,
    value: typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''),
  }));
  return { columns: ['parameter', 'value'], rows, isSingleObj: true };
}

function tsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  if (str.includes('\t') || str.includes('\n') || str.includes('"')) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

/** Tab-separated values, to paste into Excel or Google Sheets. */
export function toTsv({ columns, rows }: Tabular): string {
  return [columns.join('\t'), ...rows.map((r) => columns.map((c) => tsvCell(r[c])).join('\t'))].join('\n');
}
