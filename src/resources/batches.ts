import { type APIPromise, type HTTPClient, type RequestOptions, sleep } from '../core.js';
import { APIConnectionError, APITimeoutError, APIUserAbortError, MolluskError, makeAPIError } from '../errors.js';
import {
  type Batch,
  type BatchCreateRequest,
  type BatchList,
  type BatchResults,
  FINAL_BATCH_STATES,
} from '../types.js';

/** What can be uploaded as a batch file. */
export type UploadBody = Blob | ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>;

export interface UploadOptions {
  /** Default `text/csv`. */
  contentType?: string;
  signal?: AbortSignal;
  /** Milliseconds before the upload is abandoned. Default: no timeout. */
  timeout?: number;
}

export interface WaitOptions {
  /** Milliseconds between polls. Default 5,000. */
  pollInterval?: number;
  /** Give up after this many milliseconds (an APITimeoutError). Default: no limit. */
  timeout?: number;
  signal?: AbortSignal;
  /** Called with the batch after each poll. */
  onPoll?: (batch: Batch) => void;
}

export interface ListBatchesParams {
  /** 1 to 100, default 20. */
  limit?: number;
  /** The next_cursor of the page before. */
  cursor?: string;
}

/**
 * Batch files: CSVs of up to 10,000,000 rows, answered within 24 hours of the
 * start call. Flow: {@link Batches.create} → {@link Batches.upload} →
 * {@link Batches.start} → {@link Batches.waitUntilDone} →
 * {@link Batches.results}. Test keys cannot make batches.
 */
export class Batches {
  readonly #http: HTTPClient;

  constructor(http: HTTPClient) {
    this.#http = http;
  }

  /** `POST /v1/batches`: creates a batch. The answer holds `upload_url`, only this once. */
  create(body: BatchCreateRequest, options?: RequestOptions): APIPromise<Batch> {
    // Not repeated after an unclear failure, so that one call never makes two batches.
    return this.#http.request({ method: 'POST', path: '/v1/batches', body, idempotent: false }, options);
  }

  /** `GET /v1/batches`: one page of batches, newest first. */
  list(params: ListBatchesParams = {}, options?: RequestOptions): APIPromise<BatchList> {
    return this.#http.request(
      { method: 'GET', path: '/v1/batches', query: { limit: params.limit, cursor: params.cursor } },
      options,
    );
  }

  /** Every batch, newest first, following next_cursor page by page. */
  async *listAll(params: Omit<ListBatchesParams, 'cursor'> = {}, options?: RequestOptions): AsyncGenerator<Batch> {
    let cursor: string | undefined;
    do {
      const page: BatchList = await this.list({ limit: params.limit, cursor }, options);
      yield* page.batches;
      cursor = page.next_cursor;
    } while (cursor);
  }

  /** `GET /v1/batches/{batch_id}`: the state of one batch. */
  get(batchId: string, options?: RequestOptions): APIPromise<Batch> {
    return this.#http.request({ method: 'GET', path: `/v1/batches/${seg(batchId)}` }, options);
  }

  /** `POST /v1/batches/{batch_id}/start`: the upload is complete; count the rows and start. */
  start(batchId: string, options?: RequestOptions): APIPromise<Batch> {
    // A repeat answers 409, so only refusals (429, 503) are retried.
    return this.#http.request({ method: 'POST', path: `/v1/batches/${seg(batchId)}/start`, idempotent: false }, options);
  }

  /** `POST /v1/batches/{batch_id}/cancel`: stop a batch. A cancelled batch counts nothing. */
  cancel(batchId: string, options?: RequestOptions): APIPromise<Batch> {
    return this.#http.request({ method: 'POST', path: `/v1/batches/${seg(batchId)}/cancel` }, options);
  }

  /** `DELETE /v1/batches/{batch_id}`: delete a finished batch's input and results now. */
  deleteFiles(batchId: string, options?: RequestOptions): APIPromise<Batch> {
    return this.#http.request({ method: 'DELETE', path: `/v1/batches/${seg(batchId)}` }, options);
  }

  /** `GET /v1/batches/{batch_id}/results`: a signed download URL (valid one hour) of the result CSV. */
  results(batchId: string, options?: RequestOptions): APIPromise<BatchResults> {
    return this.#http.request({ method: 'GET', path: `/v1/batches/${seg(batchId)}/results` }, options);
  }

  /**
   * PUTs the CSV to the batch's upload URL. The upload URL needs no key, and
   * the key is not sent to it. Pass the batch from {@link Batches.create}, or
   * its `upload_url`. Not retried: a stream cannot be sent twice.
   */
  async upload(target: Batch | string, body: UploadBody, options: UploadOptions = {}): Promise<void> {
    const url = typeof target === 'string' ? target : target.upload_url;
    if (!url) {
      throw new MolluskError('This batch has no upload_url. It is only in the answer to batches.create().');
    }
    const init: RequestInit & { duplex?: 'half' } = {
      method: 'PUT',
      headers: { 'Content-Type': options.contentType ?? 'text/csv' },
      body: body as BodyInit,
    };
    if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) init.duplex = 'half';
    const response = await this.#raw(url, init, options.signal, options.timeout);
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw makeAPIError(response.status, response.headers, text || undefined);
    }
    await response.body?.cancel().catch(() => undefined);
  }

  /**
   * Polls a batch until it reaches a final state (succeeded, failed,
   * cancelled or expired) and returns it. It does not throw for a failed
   * batch: check `state`.
   */
  async waitUntilDone(batchId: string, options: WaitOptions = {}): Promise<Batch> {
    const interval = options.pollInterval ?? 5_000;
    const deadline = options.timeout === undefined ? undefined : Date.now() + options.timeout;
    for (;;) {
      const batch = await this.get(batchId, { signal: options.signal });
      options.onPoll?.(batch);
      if (FINAL_BATCH_STATES.includes(batch.state)) return batch;
      if (deadline !== undefined && Date.now() + interval > deadline) {
        throw new APITimeoutError(`Batch ${batchId} was still ${batch.state} after ${options.timeout} ms.`);
      }
      await sleep(interval, options.signal);
    }
  }

  /**
   * Fetches the result CSV of a succeeded batch. Returns the raw Response so
   * that large files can be streamed (`response.body`) or read whole
   * (`await response.text()`).
   */
  async download(batchId: string, options: { signal?: AbortSignal; timeout?: number } = {}): Promise<Response> {
    const { download_url } = await this.results(batchId, { signal: options.signal });
    const response = await this.#raw(download_url, { method: 'GET' }, options.signal, options.timeout);
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw makeAPIError(response.status, response.headers, text || undefined);
    }
    return response;
  }

  /** A request to a URL outside the API (upload and download links): no key, no retries. */
  async #raw(url: string, init: RequestInit, signal?: AbortSignal, timeout?: number): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const timer =
      timeout === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeout);
    const onAbort = (): void => controller.abort();
    if (signal?.aborted) throw new APIUserAbortError(undefined, { cause: signal.reason });
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await this.#http.fetch(url, { ...init, signal: controller.signal });
    } catch (e) {
      if (signal?.aborted) throw new APIUserAbortError(undefined, { cause: signal.reason });
      if (timedOut) throw new APITimeoutError(`Request timed out after ${timeout} ms.`, { cause: e });
      throw new APIConnectionError(`Connection error: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

function seg(id: string): string {
  if (typeof id !== 'string' || id === '') throw new MolluskError('A batch id is required.');
  return encodeURIComponent(id);
}
