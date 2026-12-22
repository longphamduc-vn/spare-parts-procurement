import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const state = { requisitionsError: null as string | null, replenishmentError: null as string | null };
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => ({ requisitionsError: state.requisitionsError }) }));
vi.mock('../../context/ReplenishmentContext', () => ({ useReplenishment: () => ({ replenishmentError: state.replenishmentError }) }));
// The default text when given, else the key (the close button has only the key common.close).
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t: (k: string, d?: string) => d ?? k }) }));

import { SaveErrorBanner } from './SaveErrorBanner';
import { configStore } from '../../services/configStore';

describe('SaveErrorBanner', () => {
  it('shows nothing without errors', () => {
    const { container } = render(<SaveErrorBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('shows each refused save and closes it', () => {
    state.requisitionsError = 'REQ-1: someone else saved it first';
    configStore.error = "Setting 'sla-policy' not saved: forbidden";
    render(<SaveErrorBanner />);
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(screen.getByText(/someone else saved it first/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'common.close' })[0]);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText(/sla-policy/)).toBeTruthy();
    configStore.error = null;
    state.requisitionsError = null;
  });
});
