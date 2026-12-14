import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ElementPicker } from './ElementPicker';
import { ReviewPins } from './ReviewPins';
import type { ReviewItem } from './types';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});

describe('ElementPicker', () => {
  afterEach(cleanup);

  it('picks the clicked element and gives up on Escape', () => {
    // jsdom has no CSS.escape, which the selector builder uses.
    vi.stubGlobal('CSS', { escape: (s: string) => s });
    const onPick = vi.fn();
    const onCancel = vi.fn();
    render(
      <>
        <button type="button" id="target">Save draft</button>
        <ElementPicker onPick={onPick} onCancel={onCancel} />
      </>,
    );
    fireEvent.click(screen.getByText('Save draft'));
    expect(onPick).toHaveBeenCalledWith(expect.stringContaining('target'), expect.any(String));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('leaves clicks on the widget itself alone', () => {
    const onPick = vi.fn();
    render(<ElementPicker onPick={onPick} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('ReviewPins', () => {
  afterEach(cleanup);

  it('puts a numbered pin on each element it finds and reports the click', () => {
    document.body.innerHTML = '<div id="here">x</div>';
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 50, 20));
    const onSelect = vi.fn();
    const items = [
      { id: 'a', title: 'Here', status: 'READY', selector: '#here' },
      { id: 'b', title: 'Gone', status: 'TODO', selector: '#missing' },
    ] as ReviewItem[];
    render(<ReviewPins items={items} selectedId={null} onSelect={onSelect} />);
    const pin = screen.getByTitle('Here');
    expect(pin.textContent).toBe('1');
    expect(screen.queryByTitle('Gone')).toBeNull();
    fireEvent.click(pin);
    expect(onSelect).toHaveBeenCalledWith('a');
    vi.restoreAllMocks();
  });
});
