// XML of a wire call: pretty-printed, or rebuilt from the step params / outputs when the log lacks it.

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

/**
 * Synthesize Nexacro XML request from step params and in_datasets when raw wire log is not captured.
 */
export function synthesizeRequestXml(params?: any, inDatasets?: any): string {
  if (!params && !inDatasets) return '';
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<Root xmlns="http://www.nexacroplatform.com/platform/dataset">\n';

  if (params && typeof params === 'object') {
    xml += '  <Parameters>\n';
    for (const [key, val] of Object.entries(params)) {
      const v = val !== null && val !== undefined ? String(val) : '';
      xml += `    <Parameter id="${key}" type="string">${v}</Parameter>\n`;
    }
    xml += '  </Parameters>\n';
  }

  if (inDatasets && typeof inDatasets === 'object') {
    for (const [dsId, rawRows] of Object.entries(inDatasets)) {
      const rowList = Array.isArray(rawRows) ? rawRows : [rawRows];
      const expandedRows: any[] = [];
      for (const r of rowList) {
        if (!r || typeof r !== 'object') continue;
        let listCol = '';
        let listItems: any[] = [];
        for (const [k, v] of Object.entries(r)) {
          if (Array.isArray(v)) {
            listCol = k;
            listItems = (v as any[]).flat(Infinity);
            break;
          } else if (typeof v === 'string' && v.trim().startsWith('[') && v.trim().endsWith(']')) {
            try {
              const parsed = JSON.parse(v.replace(/'/g, '"'));
              if (Array.isArray(parsed)) {
                listCol = k;
                listItems = parsed.flat(Infinity);
                break;
              }
            } catch {
              // not a quoted list: look at the next column
            }
          }
        }
        if (listCol && listItems.length > 0) {
          for (const item of listItems) {
            expandedRows.push({ ...r, [listCol]: item });
          }
        } else {
          expandedRows.push(r);
        }
      }

      const cols = expandedRows.length > 0 && typeof expandedRows[0] === 'object' ? Object.keys(expandedRows[0]) : [];
      xml += `  <Dataset id="${dsId}">\n`;
      if (cols.length > 0) {
        xml += '    <ColumnInfo>\n';
        for (const col of cols) {
          xml += `      <Column id="${col}" type="STRING" size="256" />\n`;
        }
        xml += '    </ColumnInfo>\n';
        xml += '    <Rows>\n';
        for (const row of expandedRows) {
          xml += '      <Row>\n';
          for (const col of cols) {
            const v = (row as any)[col] !== null && (row as any)[col] !== undefined ? String((row as any)[col]) : '';
            xml += `        <Col id="${col}">${v}</Col>\n`;
          }
          xml += '      </Row>\n';
        }
        xml += '    </Rows>\n';
      }
      xml += '  </Dataset>\n';
    }
  }

  xml += '</Root>';
  return xml;
}

/**
 * Synthesize Nexacro XML response from step outputs when raw wire log is not captured.
 */
export function synthesizeResponseXml(outputs?: any, defaultDatasetId = 'ds_List'): string {
  if (!outputs) return '';
  const data = outputs.data !== undefined ? outputs.data : outputs;
  if (!data || typeof data !== 'object') return '';

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<Root xmlns="http://www.nexacroplatform.com/platform/dataset">\n';
  xml += '  <Parameters>\n';
  xml += '    <Parameter id="errorCode" type="string">1</Parameter>\n';
  xml += '    <Parameter id="errorMsg" type="string" />\n';
  xml += '  </Parameters>\n';

  let hasDataset = false;
  for (const [key, val] of Object.entries(data)) {
    if (Array.isArray(val)) {
      hasDataset = true;
      const rowList = val;
      const cols = rowList.length > 0 && typeof rowList[0] === 'object' && rowList[0] !== null ? Object.keys(rowList[0]) : [];
      xml += `  <Dataset id="${key}">\n`;
      if (cols.length > 0) {
        xml += '    <ColumnInfo>\n';
        for (const col of cols) {
          xml += `      <Column id="${col}" type="STRING" size="256" />\n`;
        }
        xml += '    </ColumnInfo>\n';
        xml += '    <Rows>\n';
        for (const row of rowList) {
          xml += '      <Row>\n';
          for (const col of cols) {
            const v = (row as any)[col] !== null && (row as any)[col] !== undefined ? String((row as any)[col]) : '';
            xml += `        <Col id="${col}">${v}</Col>\n`;
          }
          xml += '      </Row>\n';
        }
        xml += '    </Rows>\n';
      } else {
        xml += '    <ColumnInfo />\n';
        xml += '    <Rows />\n';
      }
      xml += '  </Dataset>\n';
    }
  }

  if (!hasDataset) {
    xml += `  <Dataset id="${defaultDatasetId}">\n`;
    xml += '    <ColumnInfo />\n';
    xml += '    <Rows />\n';
    xml += '  </Dataset>\n';
  }

  xml += '</Root>';
  return xml;
}
