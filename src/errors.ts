/**
 * Errors thrown by the client.
 *
 * Every error is a {@link MolluskError}. An answer from the API with a 4xx or
 * 5xx status is an {@link APIError} (or one of its subclasses, chosen by the
 * status); a request that never got an answer is an
 * {@link APIConnectionError}, {@link APITimeoutError} or
 * {@link APIUserAbortError}.
 */

/** The API's stable error codes, by status: 400, 401, 402, 403, 404, 405, 409, 410, 413, 429, 500, 501, 503. */
export const KNOWN_ERROR_CODES = [
  'bad_request',
  'test_key_not_allowed',
  'missing_key',
  'invalid_key',
  'expired_key',
  'quota_exceeded',
  'free_network_exhausted',
  'payment_required',
  'key_revoked',
  'not_found',
  'method_not_allowed',
  'conflict',
  'gone',
  'request_too_large',
  'rate_limited',
  'internal',
  'not_implemented',
  'not_ready',
  'not_available',
] as const;

/** A stable error code of the API. A code you do not know should be treated by its status. */
export type KnownErrorCode = (typeof KNOWN_ERROR_CODES)[number];

/** An error code: a known one, or a newer one, or `unknown` when the body had none. */
export type ErrorCode = KnownErrorCode | (string & {});

/** The base of every error this client throws. */
export class MolluskError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = new.target.name;
    if (options && 'cause' in options) {
      Object.defineProperty(this, 'cause', { value: options.cause, configurable: true, writable: true });
    }
  }
}

/** The API answered with an error status. */
export class APIError extends MolluskError {
  /** The HTTP status. */
  readonly status: number;
  /** The stable error code, such as `rate_limited`. `unknown` when the body had none. */
  readonly code: ErrorCode;
  /** The request id; quote it to support. */
  readonly requestId: string | undefined;
  /** The response headers. */
  readonly headers: Headers;
  /** The parsed response body, or its text when it was not JSON. */
  readonly body: unknown;

  constructor(init: {
    status: number;
    code: ErrorCode;
    message: string;
    requestId: string | undefined;
    headers: Headers;
    body: unknown;
  }) {
    super(`${init.status} ${init.code}: ${init.message}`);
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    this.headers = init.headers;
    this.body = init.body;
  }
}

/** 400: bad_request (the request is wrong) or test_key_not_allowed (batch files need a live key). Not counted. */
export class BadRequestError extends APIError {}
/** 401: missing_key, invalid_key or expired_key. */
export class AuthenticationError extends APIError {}
/** 402: quota_exceeded, free_network_exhausted or payment_required. */
export class PaymentRequiredError extends APIError {}
/** 403: key_revoked. */
export class PermissionDeniedError extends APIError {}
/** 404: no such parcel, batch or endpoint. */
export class NotFoundError extends APIError {}
/** 405: the path does not take this method. */
export class MethodNotAllowedError extends APIError {}
/** 409: the batch's state does not allow it. */
export class ConflictError extends APIError {}
/** 410: the batch's files were deleted. */
export class GoneError extends APIError {}
/** 413: the query string or body is too large. */
export class RequestTooLargeError extends APIError {}

/** 429: over the key's calls a second. */
export class RateLimitError extends APIError {
  /** Seconds the API asked to wait (Retry-After), when given. */
  readonly retryAfter: number | undefined;
  constructor(init: ConstructorParameters<typeof APIError>[0] & { retryAfter: number | undefined }) {
    super(init);
    this.retryAfter = init.retryAfter;
  }
}

/**
 * 500 and other 5xx statuses without their own class. Not counted. A 502 or
 * 504 comes from the load balancer: its body may not be JSON (code `unknown`).
 */
export class InternalServerError extends APIError {}
/** 501: batch files are not set up on this server. */
export class NotImplementedError extends APIError {}
/** 503: not_ready (with Retry-After, 60 s) or not_available. Not counted. */
export class ServiceUnavailableError extends APIError {}

/** No answer: the network failed. */
export class APIConnectionError extends MolluskError {
  constructor(message = 'Connection error.', options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** No answer within the timeout. */
export class APITimeoutError extends APIConnectionError {
  constructor(message = 'Request timed out.', options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** The caller's AbortSignal stopped the request. */
export class APIUserAbortError extends MolluskError {
  constructor(message = 'Request was aborted.', options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** Parses a Retry-After value (seconds or an HTTP date) into milliseconds. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - now);
}

/** Builds the error for an API answer with an error status. */
export function makeAPIError(status: number, headers: Headers, body: unknown): APIError {
  let code: ErrorCode = 'unknown';
  let message = `HTTP ${status}`;
  let requestId = headers.get('x-request-id') ?? undefined;
  const err = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  if (err) {
    if (typeof err.code === 'string') code = err.code;
    if (typeof err.message === 'string') message = err.message;
    if (typeof err.request_id === 'string') requestId = err.request_id;
  } else if (typeof body === 'string' && body.length > 0) {
    message = body.length > 500 ? `${body.slice(0, 500)}...` : body;
  }
  const init = { status, code, message, requestId, headers, body };
  switch (status) {
    case 400:
      return new BadRequestError(init);
    case 401:
      return new AuthenticationError(init);
    case 402:
      return new PaymentRequiredError(init);
    case 403:
      return new PermissionDeniedError(init);
    case 404:
      return new NotFoundError(init);
    case 405:
      return new MethodNotAllowedError(init);
    case 409:
      return new ConflictError(init);
    case 410:
      return new GoneError(init);
    case 413:
      return new RequestTooLargeError(init);
    case 429: {
      const ms = parseRetryAfter(headers.get('retry-after'));
      return new RateLimitError({ ...init, retryAfter: ms === undefined ? undefined : ms / 1000 });
    }
    case 501:
      return new NotImplementedError(init);
    case 503:
      return new ServiceUnavailableError(init);
    default:
      if (status >= 500) return new InternalServerError(init);
      return new APIError(init);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
