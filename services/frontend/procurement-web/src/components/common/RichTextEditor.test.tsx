import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RichTextEditor } from './RichTextEditor';

afterEach(cleanup);

describe('RichTextEditor', () => {
  it('shows the HTML it is given and puts an insert at the cursor', async () => {
    const onChange = vi.fn();
    render(<RichTextEditor id="ed" label="Body" value="<p>Dear <b>Pat</b></p>" onChange={onChange} inserts={['{items}']} insertsLabel="Insert" />);
    const box = await screen.findByRole('textbox', { name: 'Body' });
    expect(box.innerHTML).toContain('<strong>Pat</strong>');
    fireEvent.click(screen.getByRole('button', { name: '{items}' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[onChange.mock.calls.length - 1][0]).toContain('{items}');
  });

  it('has no toolbar and cannot be typed in when disabled', async () => {
    render(<RichTextEditor id="ed" label="Body" value="<p>Hi</p>" onChange={() => undefined} disabled inserts={['{items}']} />);
    const box = await screen.findByRole('textbox', { name: 'Body' });
    expect(box.getAttribute('contenteditable')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();
    expect(screen.queryByRole('button', { name: '{items}' })).toBeNull();
  });
});
