// XML of a wire call: pretty-printed, or rebuilt from the step params / outputs when the log lacks it.

type Row = Record<string, unknown>;

const cell = (v: unknown) => (v !== null && v !== undefined ? String(v) : '');

/**
 * Format raw unindented XML into clean, properly indented multi-line XML.
 */
export function formatXml(xml: string): string {
  if (!xml || !xml.includes('<')) return xml;
  // If already cleanly formatted with indentation, preserve it
  if (xml.includes('\n  <')) return xml.trim();

  let formatted = '';
  let indent = 0;
  const pad = (n: number) => '  '.repeat(n);
  const cleanXml = xml.replace(/>\s*</g, '><').trim();
  const tokens = cleanXml.split(/(<[^>]+>)/g).filter(Boolean);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.startsWith('</')) {
      indent = Math.max(0, indent - 1);
      if (!formatted.endsWith('\n') && !formatted.endsWith('>')) {
        formatted += token + '\n';
      } else {
        formatted += (formatted.endsWith('\n') ? '' : '\n') + pad(indent) + token + '\n';
      }
    } else if (token.startsWith('<') && token.endsWith('/>')) {
      formatted += (formatted.endsWith('\n') ? '' : '\n') + pad(indent) + token + '\n';
    } else if (token.startsWith('<?') || token.startsWith('<!')) {
      formatted += token + '\n';
    } else if (token.startsWith('<')) {
      // Check if next token is text and the one after is matching closing tag: <Col id="x">value</Col>
      const tagNameMatch = token.match(/^<([a-zA-Z0-9_:]+)/);
      const tagName = tagNameMatch ? tagNameMatch[1] : '';
      if (
        i + 2 < tokens.length &&
        !tokens[i + 1].startsWith('<') &&
        tokens[i + 2] === `</${tagName}>`
      ) {
        formatted += (formatted.endsWith('\n') ? '' : '\n') + pad(indent) + token + tokens[i + 1] + tokens[i + 2] + '\n';
        i += 2;
      } else {
        formatted += (formatted.endsWith('\n') ? '' : '\n') + pad(indent) + token + '\n';
        indent++;
      }
    } else {
      formatted += token;
    }
  }
  return formatted.trim();
}

/** The column holding a list (an array, or a quoted "[...]" text) and its items, if a row has one. */
function listColumnOf(row: Row): { column: string; items: unknown[] } | null {
  for (const [k, v] of Object.entries(row)) {
    if (Array.isArray(v)) return { column: k, items: (v as unknown[]).flat(Infinity) };
    if (typeof v === 'string' && v.trim().startsWith('[') && v.trim().endsWith(']')) {
      try {
        const parsed: unknown = JSON.parse(v.replace(/'/g, '"'));
        if (Array.isArray(parsed)) return { column: k, items: parsed.flat(Infinity) };
      } catch {
        // not a quoted list: look at the next column
      }
    }
  }
  return null;
}

/** One row per item of a list column (as the connector sends it), other rows as they are. */
function expandRows(rawRows: unknown): Row[] {
  const out: Row[] = [];
  for (const r of Array.isArray(rawRows) ? rawRows : [rawRows]) {
    if (!r || typeof r !== 'object') continue;
    const row = r as Row;
    const list = listColumnOf(row);
    if (list && list.items.length > 0) list.items.forEach((item) => out.push({ ...row, [list.column]: item }));
    else out.push(row);
  }
  return out;
}

/** A <Dataset> with the columns of its first row (empty column info and rows without rows). */
function datasetXml(id: string, rows: unknown[]): string {
  const first = rows[0];
  const cols = first !== null && typeof first === 'object' ? Object.keys(first) : [];
  if (cols.length === 0) return `  <Dataset id="${id}">\n    <ColumnInfo />\n    <Rows />\n  </Dataset>\n`;
  let xml = `  <Dataset id="${id}">\n    <ColumnInfo>\n`;
  for (const col of cols) xml += `      <Column id="${col}" type="STRING" size="256" />\n`;
  xml += '    </ColumnInfo>\n    <Rows>\n';
  for (const row of rows) {
    xml += '      <Row>\n';
    for (const col of cols) xml += `        <Col id="${col}">${cell((row as Row)[col])}</Col>\n`;
    xml += '      </Row>\n';
  }
  return `${xml}    </Rows>\n  </Dataset>\n`;
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<Root xmlns="http://www.nexacroplatform.com/platform/dataset">\n';

/** Nexacro XML request rebuilt from the step params and in_datasets, when the log lacks the wire call. */
export function synthesizeRequestXml(params?: unknown, inDatasets?: unknown): string {
  if (!params && !inDatasets) return '';
  let xml = XML_HEAD;
  if (params && typeof params === 'object') {
    xml += '  <Parameters>\n';
    for (const [key, val] of Object.entries(params)) xml += `    <Parameter id="${key}" type="string">${cell(val)}</Parameter>\n`;
    xml += '  </Parameters>\n';
  }
  if (inDatasets && typeof inDatasets === 'object') {
    for (const [dsId, rawRows] of Object.entries(inDatasets)) xml += datasetXml(dsId, expandRows(rawRows));
  }
  return `${xml}</Root>`;
}

/** Nexacro XML response rebuilt from the step outputs, when the log lacks the wire call. */
export function synthesizeResponseXml(outputs?: unknown, defaultDatasetId = 'ds_List'): string {
  if (!outputs || typeof outputs !== 'object') return '';
  const wrapped = outputs as Row;
  const data = wrapped.data !== undefined ? wrapped.data : outputs;
  if (!data || typeof data !== 'object') return '';
  let xml = XML_HEAD;
  xml += '  <Parameters>\n    <Parameter id="errorCode" type="string">1</Parameter>\n    <Parameter id="errorMsg" type="string" />\n  </Parameters>\n';
  const lists = Object.entries(data).filter(([, val]) => Array.isArray(val)) as [string, unknown[]][];
  for (const [key, rows] of lists) xml += datasetXml(key, rows);
  if (lists.length === 0) xml += datasetXml(defaultDatasetId, []);
  return `${xml}</Root>`;
}
