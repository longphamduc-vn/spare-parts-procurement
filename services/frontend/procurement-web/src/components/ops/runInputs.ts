import type { JsonObject, JsonValue, WorkflowSummary } from '../../types/ops';

/** The form of a workflow's inputs: one text per input, its default filled in. */
export function formValuesOf(workflow: WorkflowSummary | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, schema] of Object.entries(workflow?.inputs ?? {})) {
    const d = schema.default;
    out[name] = d === null || d === undefined ? '' : Array.isArray(d) ? d.join('\n') : typeof d === 'object' ? JSON.stringify(d) : String(d);
  }
  return out;
}

const NUMBER_TYPES = new Set(['int', 'integer', 'number', 'float']);
const BOOL_TYPES = new Set(['bool', 'boolean']);
const JSON_TYPES = new Set(['object', 'dict', 'json', 'map']);

function listOf(text: string): JsonValue {
  if (text.startsWith('[')) return JSON.parse(text) as JsonValue;
  // A pasted column (Excel) or a comma list.
  return text.split(/[,\r\n]+/).map((x) => x.trim()).filter(Boolean);
}

function valueOf(type: string, text: string): JsonValue {
  const kind = type.toLowerCase();
  if (kind === 'list' || kind === 'array') return listOf(text);
  if (NUMBER_TYPES.has(kind)) {
    const n = Number(text);
    if (Number.isNaN(n)) throw new SyntaxError('not a number');
    return n;
  }
  if (BOOL_TYPES.has(kind)) return /^(true|1|yes)$/i.test(text);
  if (JSON_TYPES.has(kind)) return JSON.parse(text) as JsonValue;
  return text;
}

export type InputsResult = { inputs: JsonObject } | { missing: string } | { invalid: string };

/** The run's inputs from the form texts: typed by the schema, empty optional ones left out. */
export function inputsFromForm(workflow: WorkflowSummary, values: Record<string, string>): InputsResult {
  const inputs: JsonObject = {};
  for (const [name, schema] of Object.entries(workflow.inputs ?? {})) {
    const text = (values[name] ?? '').trim();
    if (!text) {
      if (schema.required) return { missing: name };
      continue;
    }
    try {
      inputs[name] = valueOf(schema.type, text);
    } catch {
      return { invalid: name };
    }
  }
  return { inputs };
}
