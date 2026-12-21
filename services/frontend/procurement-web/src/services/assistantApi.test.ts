import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './procurementApi';
import { ASSISTANT_ERROR_CODES, assistantApi, assistantErrorKey } from './assistantApi';
import { translations } from '../i18n/translations';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('assistantApi', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends only the message, with the session token: the server names the user', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ answer: 'Hello', model: 'm', input_tokens: 1, input_total_tokens: 2, output_tokens: 3, response_seconds: 0.1, links: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await assistantApi.chat('tok', 'hi');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/assistant\/chat$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ message: 'hi' });
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(out.answer).toBe('Hello');
  });

  it('turns a failure into its translated text key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ code: 'LLM_TIMEOUT', detail: 'slow' }, 504)));
    const err = await assistantApi.chat('tok', 'hi').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(assistantErrorKey(err)).toBe('assistant.error.LLM_TIMEOUT');
    expect(assistantErrorKey(new Error('x'))).toBe('assistant.error.other');
  });

  it('has a text for every error code in both languages', () => {
    for (const lang of ['en', 'vi'] as const) {
      const texts = translations[lang].assistant.error as Record<string, string>;
      for (const code of [...ASSISTANT_ERROR_CODES, 'other']) expect(texts[code], `${lang} ${code}`).toBeTruthy();
    }
  });
});
