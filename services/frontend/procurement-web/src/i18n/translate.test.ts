import { describe, expect, it } from 'vitest';
import { translate, translator } from './translate';

describe('translate', () => {
  it('reads the key in the language, with {{placeholders}} filled', () => {
    expect(translate('vi', 'alerts.adminOnly')).toBe('Chỉ admin được thay đổi.');
    expect(translate('en', 'alerts.intro', { max: 99 })).toContain('max 99.');
  });

  it('falls back to the default text, then to the path', () => {
    expect(translate('en', 'no.such.key', 'Fallback {{n}}', { n: 2 })).toBe('Fallback 2');
    expect(translate('vi', 'no.such.key')).toBe('no.such.key');
    expect(translate('en', 'alerts')).toBe('alerts');
  });

  it('translator binds the language', () => {
    expect(translator('vi')('alerts.adminOnly')).toBe('Chỉ admin được thay đổi.');
  });
});
