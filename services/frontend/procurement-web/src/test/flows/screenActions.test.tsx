/**
 * The main actions of each screen, for a role that may use them: a rewrite of a screen once dropped
 * a button or a menu item unnoticed. An action removed on purpose is removed from this table too.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../App';
import { clearViewState } from '../../hooks/useViewState';
import type { UserRole } from '../../types/navigation';
import { signIn } from './signedIn';

interface Screen {
  path: string;
  role: UserRole;
  buttons: string[];
  /** Items of a menu button, by the button's name. */
  menus?: Record<string, string[]>;
}

const IMPORT_EXPORT = { Spreadsheet: ['Export', 'Template', 'Import'] };

const SCREENS: Screen[] = [
  { path: '/qcode-lookup', role: 'REQUESTOR', buttons: ['Refresh from EMS', 'Table', 'Tree', 'Hierarchy'], menus: { Spreadsheet: ['Export (.xlsx)', 'Export with images (.xlsx)'] } },
  { path: '/suggestions/to-buy', role: 'REQUESTOR', buttons: ['Register from Search', 'Import rules'] },
  { path: '/suggestions/rules', role: 'REQUESTOR', buttons: ['New rule', 'Table', 'Tree', 'Hierarchy'], menus: IMPORT_EXPORT },
  { path: '/suggestions/substitute-groups', role: 'REQUESTOR', buttons: [], menus: IMPORT_EXPORT },
  { path: '/progress/requisition', role: 'LEC', buttons: ['By requisition', 'By batch', 'EMS PO lines', 'Refresh from EMS (0)', 'Table', 'Tree', 'Hierarchy'] },
  { path: '/setup/organisation', role: 'LEC', buttons: ['+ EMS', 'Discard', 'Save (0)', 'Table', 'Tree', 'Hierarchy'], menus: { Spreadsheet: ['Export', 'Import'] } },
  { path: '/setup/people', role: 'LEC', buttons: ['Discard', 'Save (0)', 'Table', 'Tree', 'Hierarchy'], menus: { ...IMPORT_EXPORT, EMS: ['Add', 'Refresh'] } },
  { path: '/setup/processes', role: 'ADMIN', buttons: ['New process', 'Discard', 'Save (0)'], menus: { Spreadsheet: ['Export', 'Import'] } },
  { path: '/setup/equipment', role: 'LEC', buttons: ['New EM No', 'Table', 'Tree'], menus: IMPORT_EXPORT },
  { path: '/setup/models', role: 'ADMIN', buttons: ['New model', 'Discard', 'Save (0)'], menus: { Spreadsheet: ['Export', 'Import'] } },
  { path: '/setup/sg-targets', role: 'ADMIN', buttons: ['Paste BP table (Excel)', 'Add row', 'Undo', 'Redo', 'Export', 'Discard', 'Save (0)'] },
  { path: '/setup/policy', role: 'ADMIN', buttons: ['Purchase Reasons', 'Overdue alerts', 'Add reason'] },
  { path: '/setup/users', role: 'ADMIN', buttons: ['Reload', 'Grant role'] },
  { path: '/ebom/parts', role: 'REQUESTOR', buttons: ['Discard', 'Save (0)', 'Table', 'Tree', 'Hierarchy'], menus: IMPORT_EXPORT },
];

const labels = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || '');

/** The wanted labels that are not on the page: names what is missing in the failure. */
const missing = (wanted: string[], selector: string, root: ParentNode = document) => {
  const shown = labels(root, selector);
  return wanted.filter((w) => !shown.includes(w));
};

describe('main actions of each screen', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(SCREENS)('$path has its actions for $role', async ({ path, role, buttons, menus = {} }) => {
    clearViewState();
    signIn(role);
    window.history.replaceState({}, '', path);
    render(<App />);
    // Screens load lazily: slow when the whole suite runs in parallel.
    await waitFor(() => expect(missing([...buttons, ...Object.keys(menus)], 'main button')).toEqual([]), { timeout: 8000 });
    expect(window.location.pathname).toBe(path);
    for (const [menu, items] of Object.entries(menus)) {
      fireEvent.click(screen.getByRole('button', { name: menu }));
      expect({ menu, missing: missing(items, '[role=menuitem]') }).toEqual({ menu, missing: [] });
      fireEvent.keyDown(document, { key: 'Escape' });
    }
  }, 20000);
});
