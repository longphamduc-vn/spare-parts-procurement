import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FindInput } from './FindInput';

afterEach(cleanup);

describe('FindInput', () => {
  it('shows a clear button only with text, and empties the text by default', () => {
    const onChange = vi.fn();
    const { rerender } = render(<FindInput value="" onChange={onChange} clearLabel="Clear" placeholder="Find" />);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Find'), { target: { value: 'QC' } });
    expect(onChange).toHaveBeenCalledWith('QC');

    rerender(<FindInput value="QC" onChange={onChange} clearLabel="Clear" placeholder="Find" />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('calls onClear instead when the screen resets its own filter', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    render(<FindInput value="QC" onChange={onChange} onClear={onClear} clearLabel="Clear" />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClear).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });
});
