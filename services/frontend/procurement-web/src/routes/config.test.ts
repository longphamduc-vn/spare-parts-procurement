import { describe, expect, it } from 'vitest';
import { ebomPath, ebomTabFromSlug, pathForView, setupPath, setupPathForOldSettings, setupSectionFromSlug, viewFromPath } from './config';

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

describe('the EBOM routes', () => {
  it('lives at /ebom with one tab per path', () => {
    expect(pathForView('ebom')).toBe('/ebom/register');
    expect(viewFromPath('/ebom/parts')).toBe('ebom');
    expect(ebomTabFromSlug('Wrong-use')).toBe('wrong-use');
    expect(ebomTabFromSlug('elements')).toBeUndefined();
  });

  it('keeps the process and the target in the query', () => {
    expect(ebomPath('register', { process: 'PA', target: 'FABMTL2110' })).toBe('/ebom/register?process=PA&target=FABMTL2110');
    expect(ebomPath('progress', { process: '', target: undefined })).toBe('/ebom/progress');
  });
});
