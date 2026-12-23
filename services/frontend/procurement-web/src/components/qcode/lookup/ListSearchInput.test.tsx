import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});

import { ListSearchInput } from './ListSearchInput';

const parse = (raw: string) => raw.split(/[\s,]+/).filter(Boolean);
const onSearch = vi.fn();
const onClear = vi.fn();

const Harness: React.FC<{ start: string }> = ({ start }) => {
  const [value, setValue] = useState(start);
  return (
    <ListSearchInput
      value={value}
      onChange={setValue}
      onClear={onClear}
      entries={parse(value)}
      formatLines={(raw) => parse(raw).join('\n')}
      inlineSeparator=" "
      onSearch={onSearch}
      placeholder="One per line"
      label="Code list"
      countText={`Valid: ${parse(value).length}`}
    />
  );
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ListSearchInput', () => {
  it('shows the stored lines on one line and searches on Enter', () => {
    render(<Harness start={'QA\nQB'} />);
    const box = screen.getByRole('textbox', { name: 'Code list' });
    expect((box as HTMLInputElement).value).toBe('QA QB');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('edits one entry per line in the popover, with the count and Search', () => {
    render(<Harness start="QA, QB QC" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit list' }));
    const editor = screen.getAllByRole('textbox', { name: 'Code list' })[1] as HTMLTextAreaElement;
    expect(editor.value).toBe('QA\nQB\nQC');
    expect(screen.getByText('Valid: 3')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Search (3)' })[1]);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('uses the given clear action', () => {
    render(<Harness start="QA" />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear list' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
