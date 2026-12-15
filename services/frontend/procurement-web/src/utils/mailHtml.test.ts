import { describe, expect, it } from 'vitest';
import { fillHtml, htmlToText, itemsTable, mailDocument, signatureHtml, textToHtml } from './mailHtml';

const person = { name: 'Pat Lee', team: 'Team 2', phone: '0123', email: 'pat@example.corp' };
const company = { company: 'Example Co', address: 'Lot 1, Park', notice: 'Private.\n\nOnly for you.' };

describe('mailHtml', () => {
  it('turns an old plain body into paragraphs and keeps an HTML body', () => {
    expect(textToHtml('Hi <x>\n\nBye')).toBe('<p>Hi &lt;x&gt;</p><p><br></p><p>Bye</p>');
    expect(textToHtml('<p>Hi</p>')).toBe('<p>Hi</p>');
  });

  it('fills placeholders escaped, puts the table outside a paragraph and keeps unknown names', () => {
    const table = itemsTable([['1', 'Q<1>']], ['No', 'Code']);
    const html = fillHtml('<p>Dear {contact}, {other}</p><p>{items}</p><p>{qty}</p>', { contact: 'A & B', qty: undefined }, table);
    expect(html).toBe(`<p>Dear A &amp; B, {other}</p>${table}<p>—</p>`);
    expect(table).toContain('Q&lt;1&gt;');
  });

  it('builds the signature: bold name, team | company, phone, mail, address and the notice paragraphs', () => {
    const sig = signatureHtml(person, company);
    expect(sig).toContain('<b>Pat Lee</b>');
    expect(sig).toContain('Team 2 | Example Co');
    expect(sig).toContain('📱 0123<br>✉ pat@example.corp<br>Lot 1, Park');
    expect(sig.match(/<i>/g)).toHaveLength(2);
    expect(signatureHtml({ ...person, phone: '' }, { company: '', address: '', notice: '' })).not.toContain('📱');
  });

  it('drops scripts and handlers from the whole mail and reads its text', () => {
    const html = mailDocument('<p onclick="x()">Hi<script>alert(1)</script></p>', '<p><b>Pat</b></p>');
    expect(html).not.toMatch(/script|onclick/);
    expect(htmlToText(html)).toBe('Hi\n\nPat');
  });
});
