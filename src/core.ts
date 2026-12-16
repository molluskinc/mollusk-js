import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  APIUserAbortError,
  MolluskError,
  makeAPIError,
  parseRetryAfter,
} from './errors.js';
import { VERSION } from './version.js';

/** The fetch function the client calls. Any WHATWG-compatible fetch works. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Options of a client. */
export interface ClientOptions {
  /**
   * The API key (`mgk_live_...` or `mgk_test_...`). Defaults to the
   * `MOLLUSK_API_KEY` environment variable. Keys are secret: do not ship them
   * to browsers.
   */
  apiKey?: string | undefined;
  /** Defaults to `MOLLUSK_BASE_URL` or `https://geocoder.mollusk.io`. */
  baseURL?: string | undefined;
  /** Milliseconds to wait for each attempt before it is abandoned. Default 30,000. */
  timeout?: number | undefined;
  /** How many times a failed request is tried again (429, 5xx, network errors). Default 2. */
  maxRetries?: number | undefined;
  /**
   * The longest single wait between attempts, in milliseconds. A Retry-After
   * longer than this is not waited for: the RateLimitError is thrown at once.
   * Default 60,000.
   */
  maxRetryDelay?: number | undefined;
  /** A custom fetch, such as one with a proxy. Defaults to the global fetch. */
  fetch?: FetchLike | undefined;
  /** Headers sent with every request. */
  defaultHeaders?: Record<string, string> | undefined;
  /**
   * Allow constructing a client with a key in a browser. Mollusk keys are
   * secret; anyone who can open the page can read the key. Only for local
   * testing with a test key.
   */
  dangerouslyAllowBrowser?: boolean | undefined;
}

/** Options of one call. */
export interface RequestOptions {
  /** Stops the call (and any wait between attempts). */
  signal?: AbortSignal | undefined;
  /** Overrides the client's timeout for this call, in milliseconds. */
  timeout?: number | undefined;
  /** Overrides the client's maxRetries for this call. */
  maxRetries?: number | undefined;
  /** Extra headers for this call. */
  headers?: Record<string, string> | undefined;
}

/** What the API said about the call besides the body. */
export interface ResponseMeta {
  status: number;
  headers: Headers;
  /** X-Request-Id; quote it to support. */
  requestId: string | undefined;
  /** X-RateLimit-Limit: calls a second for this key. */
  rateLimit: number | undefined;
  /** X-Quota-Limit: records a month for this account. */
  quotaLimit: number | undefined;
  /** X-Quota-Remaining: records left this month. */
  quotaRemaining: number | undefined;
  /** X-Quota-Reset: the first second of the next month, UTC (ISO 8601). */
  quotaReset: string | undefined;
  /** How many attempts the call took (1 when the first one answered). */
  attempts: number;
}

/** A body and the metadata of the answer that carried it. */
export interface WithMeta<T> {
  data: T;
  meta: ResponseMeta;
}

/**
 * The promise every API method returns. Await it for the body, or call
 * `.withMeta()` for the body and the rate-limit and quota headers.
 */
export class APIPromise<T> implements PromiseLike<T> {
  readonly #inner: Promise<WithMeta<T>>;

  constructor(inner: Promise<WithMeta<T>>) {
    this.#inner = inner;
  }

  /** The body together with the request id, rate-limit and quota headers. */
  withMeta(): Promise<WithMeta<T>> {
    return this.#inner;
  }

  then<R1 = T, R2 = never>(
    onfulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.#inner.then((r) => r.data).then(onfulfilled, onrejected);
  }

  catch<R = never>(onrejected?: ((reason: unknown) => R | PromiseLike<R>) | null): Promise<T | R> {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<T> {
    return this.then().finally(onfinally);
  }

  get [Symbol.toStringTag](): string {
    return 'APIPromise';
  }
}

export interface InternalRequest {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  query?: Record<string, string | number | boolean | undefined> | undefined;
  body?: unknown;
  /** Send the API key. Default true. */
  auth?: boolean;
  /**
   * Whether a repeat is harmless after an unclear failure. When false, only
   * 429 and 503 (the API refused before doing anything) are retried.
   */
  idempotent?: boolean;
}

const DEFAULT_BASE_URL = 'https://geocoder.mollusk.io';
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const SAFE_RETRY_STATUS = new Set([429, 503]);
const INITIAL_RETRY_DELAY = 500;
const MAX_BACKOFF = 8_000;

/** Reads an environment variable in Node, Bun, Deno (with --allow-env) and edge runtimes that expose process.env. */
export function readEnv(name: string): string | undefined {
  const g = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    Deno?: { env?: { get?: (key: string) => string | undefined } };
  };
  try {
    const v = g.process?.env?.[name];
    if (v !== undefined) return v.trim() || undefined;
  } catch {
    /* no access */
  }
  try {
    const v = g.Deno?.env?.get?.(name);
    if (v !== undefined) return v.trim() || undefined;
  } catch {
    /* no --allow-env */
  }
  return undefined;
}

/** True in a web page (not in Node, Bun, Deno or a worker runtime). */
export function isBrowser(): boolean {
  const g = globalThis as { window?: unknown; document?: unknown; Deno?: unknown };
  return typeof g.window !== 'undefined' && typeof g.document !== 'undefined' && typeof g.Deno === 'undefined';
}

export class HTTPClient {
  readonly apiKey: string | undefined;
  readonly baseURL: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly maxRetryDelay: number;
  readonly fetch: FetchLike;
  readonly #defaultHeaders: Record<string, string>;

  constructor(options: ClientOptions = {}) {
    this.apiKey = options.apiKey ?? readEnv('MOLLUSK_API_KEY');
    if (this.apiKey !== undefined && isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new MolluskError(
        'Mollusk API keys are secret and must not be used in a browser: anyone who opens the page can read the key. ' +
          'Call the API from your server instead. To test locally with a test key, pass dangerouslyAllowBrowser: true.',
      );
    }
    this.baseURL = (options.baseURL ?? readEnv('MOLLUSK_BASE_URL') ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.maxRetryDelay = options.maxRetryDelay ?? 60_000;
    const f = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (typeof f !== 'function') {
      throw new MolluskError('No fetch function found. Use Node 18 or later, or pass the fetch option.');
    }
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#defaultHeaders = { ...options.defaultHeaders };
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0) {
      throw new MolluskError('maxRetries must be a whole number of 0 or more.');
    }
  }

  request<T>(req: InternalRequest, options: RequestOptions = {}): APIPromise<T> {
    return new APIPromise(this.#run<T>(req, options));
  }

  buildURL(path: string, query?: InternalRequest['query']): string {
    const url = new URL(this.baseURL + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined) url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  buildHeaders(req: Pick<InternalRequest, 'auth' | 'body'>, extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!isBrowser()) headers['User-Agent'] = `mollusk-inc-geocoder-js/${VERSION}`;
    if (req.body !== undefined) headers['Content-Type'] = 'application/json';
    if (req.auth !== false) {
      if (!this.apiKey) {
        throw new MolluskError(
          'No API key. Pass apiKey to the client or set MOLLUSK_API_KEY. Sign up free at https://accounts.mollusk.io for a key.',
        );
      }
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return { ...headers, ...this.#defaultHeaders, ...extra };
  }

  async #run<T>(req: InternalRequest, options: RequestOptions): Promise<WithMeta<T>> {
    const url = this.buildURL(req.path, req.query);
    const headers = this.buildHeaders(req, options.headers);
    const body = req.body === undefined ? undefined : JSON.stringify(req.body);
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const timeout = options.timeout ?? this.timeout;
    const signal = options.signal;
    const idempotent = req.idempotent !== false;

    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new APIUserAbortError(undefined, { cause: signal.reason });
      let result: { response: Response; text: string } | undefined;
      let failure: MolluskError | undefined;
      try {
        result = await this.#attempt(url, { method: req.method, headers, body }, timeout, signal);
      } catch (e) {
        if (e instanceof APIUserAbortError) throw e;
        failure = e as MolluskError;
      }

      if (result && result.response.ok) {
        return { data: parseBody<T>(result.response, result.text), meta: metaOf(result.response, attempt + 1) };
      }

      let error: MolluskError;
      let retryAfterMs: number | undefined;
      let retryable: boolean;
      if (result) {
        const { response, text } = result;
        error = makeAPIError(response.status, response.headers, parseErrorBody(text));
        retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        retryable = (idempotent ? RETRYABLE_STATUS : SAFE_RETRY_STATUS).has(response.status);
      } else {
        error = failure as MolluskError;
        // Without an answer we cannot tell whether the API acted, so only idempotent calls are repeated.
        retryable = idempotent;
      }

      if (!retryable || attempt >= maxRetries) throw error;
      const delay = retryAfterMs ?? backoff(attempt);
      if (delay > this.maxRetryDelay) throw error;
      await sleep(delay, signal);
    }
  }

  /** One HTTP exchange, body read included, under one timeout. */
  async #attempt(
    url: string,
    init: RequestInit,
    timeout: number,
    signal: AbortSignal | undefined,
  ): Promise<{ response: Response; text: string }> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    const onAbort = (): void => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const response = await this.fetch(url, { ...init, signal: controller.signal });
      const text = await response.text();
      return { response, text };
    } catch (e) {
      if (signal?.aborted) throw new APIUserAbortError(undefined, { cause: signal.reason });
      if (timedOut) throw new APITimeoutError(`Request timed out after ${timeout} ms.`, { cause: e });
      throw new APIConnectionError(`Connection error: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

/** Exponential backoff with jitter: about 0.5 s, 1 s, 2 s, ... up to 8 s. */
export function backoff(attempt: number): number {
  const base = Math.min(INITIAL_RETRY_DELAY * 2 ** attempt, MAX_BACKOFF);
  return Math.round(base * (1 - Math.random() * 0.25));
}

/** Waits, unless the signal stops it first. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new APIUserAbortError(undefined, { cause: signal.reason }));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new APIUserAbortError(undefined, { cause: signal?.reason }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseBody<T>(response: Response, text: string): T {
  if (text === '') return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new APIError({
      status: response.status,
      code: 'invalid_response',
      message: 'The answer was not JSON.',
      requestId: response.headers.get('x-request-id') ?? undefined,
      headers: response.headers,
      body: text,
    });
  }
}

function parseErrorBody(text: string): unknown {
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function intHeader(headers: Headers, name: string): number | undefined {
  const v = headers.get(name);
  if (v === null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function metaOf(response: Response, attempts: number): ResponseMeta {
  const h = response.headers;
  return {
    status: response.status,
    headers: h,
    requestId: h.get('x-request-id') ?? undefined,
    rateLimit: intHeader(h, 'x-ratelimit-limit'),
    quotaLimit: intHeader(h, 'x-quota-limit'),
    quotaRemaining: intHeader(h, 'x-quota-remaining'),
    quotaReset: h.get('x-quota-reset') ?? undefined,
    attempts,
  };
}
