/**
 * The SSO agent on the user's own machine (WebSocket). The browser asks it for a token and
 * procurement-api exchanges that token: asked by the server, the agent there would log every
 * user in as whoever is logged in to SSO on the server's machine.
 */
import { ApiError } from './procurementApi';

export const AGENT_TIMEOUT_MS = 10_000;

const unavailable = (agentUrl: string, why: string) =>
  new ApiError(
    503,
    'SSO_AGENT_UNAVAILABLE',
    `The SSO agent on this computer does not answer (${agentUrl}): ${why}. Start the SSO program and log in, then retry.`,
  );

const notLoggedIn = () =>
  new ApiError(401, 'SSO_NOT_LOGGED_IN', 'The SSO agent returned no token: log in to SSO on this computer, then retry.');

/**
 * Token of the user's SSO session. Fails with SSO_AGENT_UNAVAILABLE (agent not running) or
 * SSO_NOT_LOGGED_IN (the agent answers LOGOUT): the codes after which the login page retries.
 */
export const tokenFromAgent = (
  agentUrl: string,
  request: string,
  timeoutMs = AGENT_TIMEOUT_MS,
): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(agentUrl);
    } catch (err) {
      reject(unavailable(agentUrl, err instanceof Error ? err.message : String(err)));
      return;
    }
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      ws.close();
      settle();
    };
    const timer = window.setTimeout(() => finish(() => reject(unavailable(agentUrl, 'no answer'))), timeoutMs);
    ws.onopen = () => ws.send(request);
    ws.onmessage = (event: MessageEvent) => {
      const token = String(event.data ?? '').trim();
      const refused = !token || token.toUpperCase() === 'LOGOUT';
      finish(() => (refused ? reject(notLoggedIn()) : resolve(token)));
    };
    ws.onerror = () => finish(() => reject(unavailable(agentUrl, 'connection refused')));
    ws.onclose = () => finish(() => reject(unavailable(agentUrl, 'connection closed')));
  });
