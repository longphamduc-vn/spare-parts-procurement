import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Boxes } from 'lucide-react';
import { EmptyState } from './EmptyState';

afterEach(cleanup);

describe('EmptyState', () => {
  it('renders an icon and one line in a box', () => {
    const { container } = render(<EmptyState icon={Boxes}>Nothing here.</EmptyState>);
    expect(screen.getByText('Nothing here.').tagName).toBe('DIV');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('spans the whole table when given the column count', () => {
    render(
      <table>
        <tbody>
          <EmptyState icon={Boxes} colSpan={9}>
            No rows match.
          </EmptyState>
        </tbody>
      </table>,
    );
    const cell = screen.getByRole('cell', { name: 'No rows match.' });
    expect(cell.getAttribute('colspan')).toBe('9');
  });
});
