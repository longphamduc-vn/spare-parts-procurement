/** Longest process code the API takes (`^[A-Z0-9_-]{1,10}$`), leaving room for a number suffix. */
const BASE_LENGTH = 8;

/**
 * The hidden code of a new process, made from its name: capital letters and digits without
 * accents ("Đóng gói" -> "DONGGOI"), then a number when the code is taken.
 */
export function processCodeFor(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'D')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, BASE_LENGTH) || 'P';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const code = `${base}${n}`;
    if (!taken.has(code)) return code;
  }
}
