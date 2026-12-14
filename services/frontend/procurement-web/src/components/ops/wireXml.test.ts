import { describe, expect, it } from 'vitest';
import { formatXml, synthesizeRequestXml, synthesizeResponseXml } from './wireXml';

describe('wireXml', () => {
  it('rebuilds a request with one row per item of a list column', () => {
    const xml = synthesizeRequestXml({ org: '20001' }, { ds_in: [{ code: ['A', 'B'], site: 'S1' }] });
    expect(xml).toContain('<Parameter id="org" type="string">20001</Parameter>');
    expect(xml.match(/<Row>/g)).toHaveLength(2);
    expect(xml).toContain('<Col id="code">B</Col>');
  });

  it('reads a quoted list text as a list', () => {
    const xml = synthesizeRequestXml(undefined, { ds_in: { code: "['A', 'B', 'C']" } });
    expect(xml.match(/<Row>/g)).toHaveLength(3);
  });

  it('rebuilds a response from the outputs, with an empty dataset when there is no list', () => {
    expect(synthesizeResponseXml({ data: { ds_out: [{ a: 1 }] } })).toContain('<Col id="a">1</Col>');
    expect(synthesizeResponseXml({ data: { n: 1 } })).toContain('<Dataset id="ds_List">');
    expect(synthesizeResponseXml(null)).toBe('');
  });

  it('indents flat XML', () => {
    expect(formatXml('<Root><X>1</X></Root>')).toBe('<Root>\n  <X>1</X>\n</Root>');
  });
});
