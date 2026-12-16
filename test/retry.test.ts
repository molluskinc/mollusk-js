import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  GoneError,
  InternalServerError,
  MethodNotAllowedError,
  MolluskGeocoder,
  NotFoundError,
  NotImplementedError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
  RequestTooLargeError,
  ServiceUnavailableError,
  parseRetryAfter,
} from '../src/index.js';
import { backoff } from '../src/core.js';
import * as fx from './fixtures/index.js';
import { apiError, hangingFetch, json, mockFetch } from './helpers/mock-fetch.js';

const KEY = 'mgk_test_unit';

describe('typed errors', () => {
  const cases: Array<[number, string, new (...a: never[]) => APIError]> = [
    [400, 'bad_request', BadRequestError],
    [400, 'test_key_not_allowed', BadRequestError],
    [401, 'invalid_key', AuthenticationError],
    [402, 'quota_exceeded', PaymentRequiredError],
    [403, 'key_revoked', PermissionDeniedError],
    [404, 'not_found', NotFoundError],
    [405, 'method_not_allowed', MethodNotAllowedError],
    [409, 'conflict', ConflictError],
    [410, 'gone', GoneError],
    [413, 'request_too_large', RequestTooLargeError],
    [429, 'rate_limited', RateLimitError],
    [500, 'internal', InternalServerError],
    [501, 'not_implemented', NotImplementedError],
    [502, 'bad_gateway', InternalServerError],
    [503, 'not_ready', ServiceUnavailableError],
    [418, 'teapot', APIError],
  ];
  for (const [status, code, Cls] of cases) {
    it(`${status} ${code} -> ${Cls.name}`, async () => {
      const f = mockFetch(apiError(status, code));
      const c = new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 0 });
      const err = await c.geocode('x').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Cls);
      expect(err).toBeInstanceOf(APIError);
      expect(err).toMatchObject({ status, code, requestId: 'req_err_1', message: `${status} ${code}: test ${code}` });
      expect((err as APIError).headers.get('x-request-id')).toBe('0123456789abcdef01234568');
    });
  }

  it('handles an error body that is not JSON', async () => {
    const f = mockFetch(new Response('upstream sad', { status: 502, headers: { 'X-Request-Id': 'r9' } }));
    const err = (await new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 0 })
      .version()
      .catch((e: unknown) => e)) as APIError;
    expect(err).toBeInstanceOf(InternalServerError);
    expect(err.code).toBe('unknown');
    expect(err.requestId).toBe('r9');
    expect(err.body).toBe('upstream sad');
  });

  it('RateLimitError carries retryAfter in seconds', async () => {
    const f = mockFetch(apiError(429, 'rate_limited', { 'Retry-After': '7' }));
    const err = (await new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 0 })
      .geocode('x')
      .catch((e: unknown) => e)) as RateLimitError;
    expect(err.retryAfter).toBe(7);
  });

  it('error names are the class names', () => {
    expect(new APIConnectionError().name).toBe('APIConnectionError');
    expect(new APITimeoutError().name).toBe('APITimeoutError');
  });
});

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('0.5')).toBe(500);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(parseRetryAfter('Wed, 16 Dec 2026 10:00:04 GMT', now)).toBe(4000);
    expect(parseRetryAfter('Wed, 16 Dec 2026 09:00:00 GMT', now)).toBe(0);
  });
});

describe('backoff', () => {
  it('grows and is capped', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect([0, 1, 2, 3, 4, 5, 10].map(backoff)).toEqual([500, 1000, 2000, 4000, 8000, 8000, 8000]);
    vi.spyOn(Math, 'random').mockReturnValue(1);
    expect(backoff(0)).toBe(375);
    vi.restoreAllMocks();
  });
});

describe('retries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('retries 429 after Retry-After seconds, then succeeds', async () => {
    const f = mockFetch(apiError(429, 'rate_limited', { 'Retry-After': '2' }), json(fx.geocodeOk));
    const c = new MolluskGeocoder({ apiKey: KEY, fetch: f });
    const p = c.geocode('x').withMeta();
    await vi.advanceTimersByTimeAsync(1999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const { data, meta } = await p;
    expect(data).toEqual(fx.geocodeOk);
    expect(meta.attempts).toBe(2);
    expect(f.calls).toHaveLength(2);
  });

  it('retries 500, 502, 503, 504 with backoff', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (const status of [500, 502, 503, 504]) {
      const f = mockFetch(apiError(status, 'x'), json(fx.version));
      const p = new MolluskGeocoder({ apiKey: KEY, fetch: f }).version();
      await vi.advanceTimersByTimeAsync(499);
      expect(f.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(p).resolves.toEqual(fx.version);
    }
  });

  it('waits the 60 s Retry-After of 503 not_ready', async () => {
    const f = mockFetch(apiError(503, 'not_ready', { 'Retry-After': '60' }), json(fx.version));
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f }).version();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual(fx.version);
  });

  it('retries a 502 from the load balancer whose body is not JSON', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = mockFetch(new Response('<html>Bad Gateway</html>', { status: 502 }), json(fx.version));
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f }).version();
    await vi.advanceTimersByTimeAsync(500);
    await expect(p).resolves.toEqual(fx.version);
  });

  it('gives up after maxRetries and throws the last error', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = mockFetch(apiError(503, 'not_ready'), apiError(503, 'not_ready'), apiError(503, 'not_ready'));
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 2 }).geocode('x');
    const assertion = expect(p).rejects.toBeInstanceOf(ServiceUnavailableError);
    await vi.advanceTimersByTimeAsync(500 + 1000);
    await assertion;
    expect(f.calls).toHaveLength(3);
  });

  it('per-call maxRetries overrides the client', async () => {
    const f = mockFetch(apiError(500, 'internal'));
    await expect(
      new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 5 }).geocode('x', { maxRetries: 0 }),
    ).rejects.toBeInstanceOf(InternalServerError);
    expect(f.calls).toHaveLength(1);
  });

  it('does not retry 4xx other than 429, nor 501', async () => {
    for (const [status, code] of [
      [400, 'bad_request'],
      [401, 'invalid_key'],
      [402, 'quota_exceeded'],
      [404, 'not_found'],
      [501, 'not_implemented'],
    ] as const) {
      const f = mockFetch(apiError(status, code));
      await expect(new MolluskGeocoder({ apiKey: KEY, fetch: f }).geocode('x')).rejects.toBeInstanceOf(APIError);
      expect(f.calls).toHaveLength(1);
    }
  });

  it('throws at once when Retry-After is longer than maxRetryDelay', async () => {
    const f = mockFetch(apiError(429, 'rate_limited', { 'Retry-After': '120' }));
    await expect(new MolluskGeocoder({ apiKey: KEY, fetch: f }).geocode('x')).rejects.toBeInstanceOf(RateLimitError);
    expect(f.calls).toHaveLength(1);
  });

  it('retries network errors for idempotent calls', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f = mockFetch(new TypeError('fetch failed'), json(fx.geocodeOk));
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f }).geocode('x');
    await vi.advanceTimersByTimeAsync(500);
    await expect(p).resolves.toEqual(fx.geocodeOk);
  });

  it('throws APIConnectionError when the network keeps failing', async () => {
    const f = mockFetch(new TypeError('fetch failed'));
    const err = await new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 0 })
      .geocode('x')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(APIConnectionError);
    expect((err as Error).cause).toBeInstanceOf(TypeError);
  });

  it('createBatch is retried on 429/503 but not on 500 or a network error', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const f1 = mockFetch(apiError(503, 'not_ready'), json(fx.batchCreated, 201));
    const p1 = new MolluskGeocoder({ apiKey: KEY, fetch: f1 }).batches.create({ operation: 'geocode' });
    await vi.advanceTimersByTimeAsync(500);
    await expect(p1).resolves.toEqual(fx.batchCreated);

    const f2 = mockFetch(apiError(500, 'internal'));
    await expect(
      new MolluskGeocoder({ apiKey: KEY, fetch: f2 }).batches.create({ operation: 'geocode' }),
    ).rejects.toBeInstanceOf(InternalServerError);
    expect(f2.calls).toHaveLength(1);

    const f3 = mockFetch(new TypeError('reset'));
    await expect(
      new MolluskGeocoder({ apiKey: KEY, fetch: f3 }).batches.create({ operation: 'geocode' }),
    ).rejects.toBeInstanceOf(APIConnectionError);
    expect(f3.calls).toHaveLength(1);
  });
});

describe('timeouts and abort', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('abandons an attempt after the timeout and throws APITimeoutError', async () => {
    vi.useFakeTimers();
    const c = new MolluskGeocoder({ apiKey: KEY, fetch: hangingFetch(), timeout: 1000, maxRetries: 0 });
    const p = c.geocode('x');
    const assertion = expect(p).rejects.toBeInstanceOf(APITimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it('retries after a timeout, each attempt with its own timer', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    let n = 0;
    const hang = hangingFetch();
    const f = (input: string, init?: RequestInit): Promise<Response> =>
      ++n === 1 ? hang(input, init) : Promise.resolve(json(fx.version));
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f, timeout: 1000 }).version();
    await vi.advanceTimersByTimeAsync(1000 + 500);
    await expect(p).resolves.toEqual(fx.version);
    expect(n).toBe(2);
    vi.restoreAllMocks();
  });

  it('per-call timeout overrides the client', async () => {
    vi.useFakeTimers();
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: hangingFetch(), timeout: 60_000, maxRetries: 0 }).geocode('x', {
      timeout: 10,
    });
    const assertion = expect(p).rejects.toThrow(/timed out after 10 ms/);
    await vi.advanceTimersByTimeAsync(10);
    await assertion;
  });

  it('an AbortSignal stops a request in flight with APIUserAbortError', async () => {
    const ac = new AbortController();
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: hangingFetch() }).geocode('x', { signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(APIUserAbortError);
  });

  it('an already aborted signal makes no request', async () => {
    const f = mockFetch();
    const ac = new AbortController();
    ac.abort();
    await expect(
      new MolluskGeocoder({ apiKey: KEY, fetch: f }).geocode('x', { signal: ac.signal }),
    ).rejects.toBeInstanceOf(APIUserAbortError);
    expect(f.calls).toHaveLength(0);
  });

  it('an AbortSignal stops the wait between retries', async () => {
    vi.useFakeTimers();
    const f = mockFetch(apiError(429, 'rate_limited', { 'Retry-After': '30' }));
    const ac = new AbortController();
    const p = new MolluskGeocoder({ apiKey: KEY, fetch: f }).geocode('x', { signal: ac.signal });
    const assertion = expect(p).rejects.toBeInstanceOf(APIUserAbortError);
    await vi.advanceTimersByTimeAsync(100);
    ac.abort();
    await assertion;
    expect(f.calls).toHaveLength(1);
  });
});
