/** The most models one EMS stock search takes (procurement-api `MAX_STOCK_SEARCH_MODELS`). */
export const MAX_SEARCH_MODELS = 30;

/** The shortest model EMS is asked for: shorter ones match too many items. */
export const MIN_MODEL_LENGTH = 2;

/**
 * Maker models typed or pasted in one box: split on commas, semicolons, tabs and line breaks
 * (a model may contain spaces), blanks and repeats dropped (case ignored), order kept.
 */
export function parseModelList(text: string): string[] {
  const seen = new Map<string, string>();
  for (const part of text.split(/[,;\t\r\n]+/)) {
    const model = part.trim();
    if (model && !seen.has(model.toUpperCase())) seen.set(model.toUpperCase(), model);
  }
  return [...seen.values()];
}

/**
 * The model editor's text while typing: commas, semicolons and tabs become line breaks, spaces
 * inside a model stay (repeats go when the editor loses focus).
 */
export function modelLines(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/[ ]*[,;\t][ ]*/g, '\n').replace(/\n{2,}/g, '\n');
}
