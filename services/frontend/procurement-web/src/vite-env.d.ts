/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base path of the EMS simulator; defaults to /ems (proxied by Vite / nginx). */
  readonly VITE_EMS_SIM_URL?: string;
  /** Base path of procurement-api; defaults to /papi (proxied by Vite / nginx). */
  readonly VITE_PROCUREMENT_API_URL?: string;
  /** "true" skips the login screen. Tests only. */
  readonly VITE_AUTH_DISABLED?: string;
}
