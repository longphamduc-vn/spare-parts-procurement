/**
 * Signed in (SSO or Windows) or not (docs/data-grid-plan.md, section 6).
 *
 * Signed in, the app works on procurement-api's data; the browser copy of what is still kept
 * locally is under its own keys ("sso:" prefix), so a copy filled from the old built-in samples
 * is never shown. Signed out (tests, auth disabled) the app uses data/offline*.ts, which only
 * tests fill.
 *
 * LoginGate sets the mode before the data providers mount; they read it once, at mount.
 */
let ssoMode = false;

export function setSsoDataMode(on: boolean): void {
  ssoMode = on;
}

export function isSsoDataMode(): boolean {
  return ssoMode;
}

/** localStorage key of the current mode. */
export function storageKey(key: string): string {
  return ssoMode ? `sso:${key}` : key;
}
