/** Build a reasonably stable CSS selector for a clicked DOM element. */
export function getElementSelector(el: Element): string {
  if (el.id) return `#${CSS.escape(el.id)}`;

  const aria = el.getAttribute('aria-label');
  if (aria) {
    const candidate = `${el.tagName.toLowerCase()}[aria-label="${CSS.escape(aria)}"]`;
    if (document.querySelectorAll(candidate).length === 1) return candidate;
  }

  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== document.body && parts.length < 5) {
    if (cur.id) {
      parts.unshift(`#${CSS.escape(cur.id)}`);
      break;
    }
    const tag = cur.tagName.toLowerCase();
    const parent: Element | null = cur.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }
    const siblings = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
    if (siblings.length > 1) {
      const idx = siblings.indexOf(cur) + 1;
      parts.unshift(`${tag}:nth-of-type(${idx})`);
    } else {
      parts.unshift(tag);
    }
    cur = parent;
  }
  return parts.join(' > ');
}

/** Short human-readable label for a DOM element. */
export function getElementLabel(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.slice(0, 48);
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (text) return text.slice(0, 48);
  return el.tagName.toLowerCase();
}

export function findElement(selector?: string): HTMLElement | null {
  if (!selector) return null;
  try {
    return document.querySelector<HTMLElement>(selector);
  } catch {
    return null;
  }
}
