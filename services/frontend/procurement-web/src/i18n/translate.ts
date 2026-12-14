import { translations, type Language } from './translations';

export type TranslateParams = Record<string, string | number | boolean | null | undefined>;

/** `t()` of LanguageContext: the text at `path` in `language`, else in English, else the default text or the path. */
export type Translate = (path: string, defaultTextOrParams?: string | TranslateParams, params?: TranslateParams) => string;

const fill = (text: string, params?: TranslateParams) =>
  params ? Object.entries(params).reduce((str, [k, v]) => str.replace(new RegExp(`{{${k}}}`, 'g'), String(v)), text) : text;

function lookup(language: Language, keys: string[]): string | undefined {
  let node: unknown = translations[language];
  for (const key of keys) {
    if (!node || typeof node !== 'object' || !(key in node)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === 'string' ? node : undefined;
}

export function translate(
  language: Language,
  path: string,
  defaultTextOrParams?: string | TranslateParams,
  paramsArg?: TranslateParams,
): string {
  const defaultText = typeof defaultTextOrParams === 'string' ? defaultTextOrParams : undefined;
  const params = typeof defaultTextOrParams === 'object' ? defaultTextOrParams : paramsArg;
  const keys = path.split('.');
  return fill(lookup(language, keys) ?? lookup('en', keys) ?? defaultText ?? path, params);
}

/** A `t()` bound to one language, for components that get the language as a prop. */
export const translator = (language: Language): Translate =>
  (path, defaultTextOrParams, params) => translate(language, path, defaultTextOrParams, params);
