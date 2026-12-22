import { ApiError, request } from './procurementApi';

export interface AssistantStatus {
  /** False: the server has no LLM address or model; hide the assistant. */
  enabled: boolean;
  model: string;
}

export interface AssistantAnswer {
  answer: string;
  model: string;
  input_tokens: number;
  input_total_tokens: number;
  output_tokens: number;
  response_seconds: number;
  links: string[];
}

/** What the assistant is told about a part to quote. */
export interface QuoteDescriptionAsk {
  item_code: string;
  description: string;
  maker?: string;
  model?: string;
  machine?: string;
  process?: string;
}

/** Vietnamese name, use, material and specs; found only when the service gave sources. */
export interface QuoteDescriptionAnswer {
  text: string;
  found: boolean;
  links: string[];
}

/** Error codes of /assistant/chat that have their own text (`assistant.error.<code>`). */
export const ASSISTANT_ERROR_CODES = [
  'LLM_NOT_CONFIGURED',
  'LLM_UNAVAILABLE',
  'LLM_TIMEOUT',
  'LLM_FORBIDDEN',
  'LLM_ERROR',
  'LLM_BAD_ANSWER',
  'LLM_EMPTY_MESSAGE',
  'LLM_MESSAGE_TOO_LONG',
] as const;

/** The translation key of a failed question; unknown failures share one text. */
export function assistantErrorKey(err: unknown): string {
  const code = err instanceof ApiError ? err.code : '';
  return (ASSISTANT_ERROR_CODES as readonly string[]).includes(code) ? `assistant.error.${code}` : 'assistant.error.other';
}

export const assistantApi = {
  status: (token: string) => request<AssistantStatus>('/api/v1/assistant/status', { token }),
  /** One question to the company LLM, asked by procurement-api for the signed-in user. */
  chat: (token: string, message: string, signal?: AbortSignal) =>
    request<AssistantAnswer>('/api/v1/assistant/chat', { method: 'POST', token, body: { message }, signal }),
  /** The Vietnamese description of a part to quote: looked up by model, else drafted. */
  quoteDescription: (token: string, ask: QuoteDescriptionAsk, signal?: AbortSignal) =>
    request<QuoteDescriptionAnswer>('/api/v1/assistant/quote-description', { method: 'POST', token, body: ask, signal }),
};
