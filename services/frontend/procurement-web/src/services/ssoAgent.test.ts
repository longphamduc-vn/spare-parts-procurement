import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './procurementApi';
import { tokenFromAgent } from './ssoAgent';

type Behaviour = { answer: string } | 'refuse' | 'silent';

let behaviour: Behaviour;
let sent: string[];

/** Stand-in for the agent's WebSocket: answers, refuses the handshake, or stays silent. */
class FakeAgentSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    queueMicrotask(() => {
      if (behaviour === 'refuse') {
        this.onerror?.();
        this.onclose?.();
      } else this.onopen?.();
    });
  }

  send(message: string) {
    sent.push(message);
    if (typeof behaviour === 'object') {
      const data = behaviour.answer;
      queueMicrotask(() => this.onmessage?.({ data }));
    }
  }

  close() {}
}

const AGENT = 'ws://127.0.0.1:28083/';
const REQUEST = 'API?args=tsso://sso.test/GETTOKEN?apiroot=/x';

const codeOf = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return (err as ApiError).code;
};

describe('tokenFromAgent', () => {
  beforeEach(() => {
    sent = [];
    vi.stubGlobal('WebSocket', FakeAgentSocket);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the request and returns the token', async () => {
    behaviour = { answer: ' tok-123 \n' };
    expect(await tokenFromAgent(AGENT, REQUEST)).toBe('tok-123');
    expect(sent).toEqual([REQUEST]);
  });

  it('reports LOGOUT or an empty answer as not logged in to SSO', async () => {
    behaviour = { answer: 'LOGOUT' };
    expect(await codeOf(tokenFromAgent(AGENT, REQUEST))).toBe('SSO_NOT_LOGGED_IN');
    behaviour = { answer: '' };
    expect(await codeOf(tokenFromAgent(AGENT, REQUEST))).toBe('SSO_NOT_LOGGED_IN');
  });

  it('reports a refused connection or silence as the agent unavailable', async () => {
    behaviour = 'refuse';
    expect(await codeOf(tokenFromAgent(AGENT, REQUEST))).toBe('SSO_AGENT_UNAVAILABLE');
    behaviour = 'silent';
    expect(await codeOf(tokenFromAgent(AGENT, REQUEST, 20))).toBe('SSO_AGENT_UNAVAILABLE');
  });
});
