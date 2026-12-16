import { describe, expect, it } from 'vitest';
import { pathForView, setupPath, setupPathForOldSettings, setupSectionFromSlug, viewFromPath } from './config';

describe('the new Settings routes', () => {
  it('lives at /setup', () => {
    expect(pathForView('setup')).toBe('/setup/organisation');
    expect(viewFromPath('/setup/people')).toBe('setup');
    expect(setupPath('people')).toBe('/setup/people');
  });

  it('knows only the sections moved so far', () => {
    expect(setupSectionFromSlug('People')).toBe('people');
    expect(setupSectionFromSlug('sg-targets')).toBe('sg-targets');
    expect(setupSectionFromSlug('policy')).toBe('policy');
    expect(setupSectionFromSlug('users')).toBe('users');
    expect(setupSectionFromSlug('items')).toBeUndefined();
    expect(setupSectionFromSlug(undefined)).toBeUndefined();
  });

  it('sends each tab of the removed old Settings to its new section', () => {
    expect(setupPathForOldSettings('personnel')).toBe('/setup/people');
    expect(setupPathForOldSettings('Alerts')).toBe('/setup/policy?part=alerts');
    expect(setupPathForOldSettings('sg')).toBe('/setup/sg-targets');
    expect(setupPathForOldSettings('sourcing')).toBe('/setup/contacts');
    expect(setupPathForOldSettings('sso')).toBe('/setup/organisation');
    expect(setupPathForOldSettings('nothing')).toBe('/setup/organisation');
    expect(setupPathForOldSettings(undefined)).toBe('/setup/organisation');
    expect(setupPathForOldSettings('items')).toBe('/setup/organisation');
  });
});
