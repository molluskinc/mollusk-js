import type { FetchLike } from '../../src/index.js';

export interface RecordedCall {
  url: URL;
  method: string;
  headers: Headers;
  body: unknown;
  rawBody: unknown;
  signal: AbortSignal | undefined;
}

export type Reply =
  | Response
  | Error
  | ((call: RecordedCall) => Response | Promise<Response>);

/** A fetch that answers from a queue and records every call. No network. */
export function mockFetch(...replies: Reply[]): FetchLike & { calls: RecordedCall[] } {
  const queue = [...replies];
  const calls: RecordedCall[] = [];
  const fn = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const rawBody = init.body;
    let body: unknown = rawBody;
    if (typeof rawBody === 'string') {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const call: RecordedCall = {
      url: new URL(input),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body,
      rawBody,
      signal: init.signal ?? undefined,
    };
    calls.push(call);
    const next = queue.shift();
    if (next === undefined) throw new Error(`mockFetch: no reply queued for ${call.method} ${input}`);
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next(call);
    return next;
  };
  return Object.assign(fn, { calls });
}

export const LIMIT_HEADERS = {
  'X-Request-Id': '0123456789abcdef01234568',
  'X-RateLimit-Limit': '10',
  'X-Quota-Limit': '2500',
  'X-Quota-Remaining': '2499',
  'X-Quota-Reset': '2027-01-01T00:00:00Z',
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...LIMIT_HEADERS, ...headers },
  });
}

export function apiError(status: number, code: string, headers: Record<string, string> = {}): Response {
  return json({ error: { code, message: `test ${code}`, request_id: 'req_err_1' } }, status, headers);
}

/** A fetch that never answers until its signal aborts. */
export function hangingFetch(): FetchLike {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal;
      const fail = (): void => reject(new DOMException('The operation was aborted.', 'AbortError'));
      if (signal?.aborted) fail();
      signal?.addEventListener('abort', fail, { once: true });
    });
}
