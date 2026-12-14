import { describe, expect, it } from 'vitest';
import { mailtoParts } from './mailApi';
import { mailtoLink } from '../utils/sourcing';

describe('mailtoParts', () => {
  it('reads back the addresses, subject and body of a list mail link', () => {
    const href = mailtoLink('a@example.corp;b@example.corp', 'lec@example.corp', '[Price] 2 code(s) - Team 2', 'Dear A,\n\nQ1 · 2 EA');
    expect(mailtoParts(href)).toEqual({
      to: ['a@example.corp', 'b@example.corp'],
      cc: ['lec@example.corp'],
      subject: '[Price] 2 code(s) - Team 2',
      body: 'Dear A,\n\nQ1 · 2 EA',
    });
  });
});
