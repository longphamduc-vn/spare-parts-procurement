import { describe, expect, it } from 'vitest';
import { pathForView, setupPath, setupSectionFromSlug, viewFromPath } from './config';

describe('the new Settings routes', () => {
  it('lives at /setup, apart from the old Settings', () => {
    expect(pathForView('setup')).toBe('/setup/organisation');
    expect(viewFromPath('/setup/people')).toBe('setup');
    expect(viewFromPath('/settings/organisation')).toBe('settings');
    expect(setupPath('people')).toBe('/setup/people');
  });

  it('knows only the sections moved so far', () => {
    expect(setupSectionFromSlug('People')).toBe('people');
    expect(setupSectionFromSlug('items')).toBeUndefined();
    expect(setupSectionFromSlug(undefined)).toBeUndefined();
  });
});
