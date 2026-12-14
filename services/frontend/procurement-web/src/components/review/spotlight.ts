import { findElement } from './selector';
import type { ReviewItem } from './types';

/**
 * Scroll to an item's element and pulse it. Waits for the route change to render, and clicks
 * ``clickSelector`` first (a tab or a row) when the element sits behind it.
 */
export function spotlightItem(item: ReviewItem) {
  window.setTimeout(() => {
    if (item.clickSelector) {
      findElement(item.clickSelector)?.click();
    }
    window.setTimeout(() => {
      const el = findElement(item.selector);
      if (!el) return;
      const tall = el.getBoundingClientRect().height > window.innerHeight * 0.65;
      el.scrollIntoView({ behavior: 'smooth', block: tall ? 'start' : 'center' });
      el.animate(
        [
          { boxShadow: '0 0 0 0 rgba(37,99,235,0.7)' },
          { boxShadow: '0 0 0 6px rgba(37,99,235,0.35)' },
          { boxShadow: '0 0 0 0 rgba(37,99,235,0)' },
        ],
        { duration: 900 },
      );
    }, item.clickSelector ? 120 : 0);
  }, 150);
}
