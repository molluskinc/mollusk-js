import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APITimeoutError,
  type Batch,
  ConflictError,
  GoneError,
  MolluskError,
  MolluskGeocoder,
} from '../src/index.js';
import * as fx from './fixtures/index.js';
import { apiError, json, mockFetch } from './helpers/mock-fetch.js';

const KEY = 'mgk_live_unit_never_real';

function client(f: ReturnType<typeof mockFetch>): MolluskGeocoder {
  return new MolluskGeocoder({ apiKey: KEY, fetch: f, maxRetries: 0 });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('batches', () => {
  it('create, get, start, cancel, deleteFiles, results hit the right endpoints', async () => {
    const f = mockFetch(
      json(fx.batchCreated, 201),
      json(fx.batchRunning),
      json(fx.batchRunning, 202),
      json(fx.batchRunning, 202),
      json(fx.batchSucceeded),
      json(fx.batchResults),
    );
    const c = client(f);
    const created = await c.batches.create({ operation: 'geocode', filename: 'addresses.csv', rows: 3 });
    expect(created.upload_url).toBe(fx.batchCreated.upload_url);
    await c.batches.get('b_test_1');
    await c.batches.start('b_test_1');
    await c.batches.cancel('b_test_1');
    await c.batches.deleteFiles('b_test_1');
    const res = await c.batches.results('b_test_1');
    expect(res.rows).toBe(3);
    expect(f.calls.map((x) => `${x.method} ${x.url.pathname}`)).toEqual([
      'POST /v1/batches',
      'GET /v1/batches/b_test_1',
      'POST /v1/batches/b_test_1/start',
      'POST /v1/batches/b_test_1/cancel',
      'DELETE /v1/batches/b_test_1',
      'GET /v1/batches/b_test_1/results',
    ]);
    expect(f.calls[0]!.body).toEqual({ operation: 'geocode', filename: 'addresses.csv', rows: 3 });
    expect(f.calls[2]!.body).toBeUndefined();
  });

  it('list passes limit and cursor; listAll follows next_cursor', async () => {
    const f = mockFetch(json(fx.batchPage1), json(fx.batchPage1), json(fx.batchPage2));
    const c = client(f);
    await c.batches.list({ limit: 5, cursor: 'abc' });
    expect(f.calls[0]!.url.search).toBe('?limit=5&cursor=abc');
    const ids: string[] = [];
    for await (const b of c.batches.listAll({ limit: 1 })) ids.push(b.batch_id);
    expect(ids).toEqual(['b_test_1', 'b_test_0']);
    expect(f.calls[1]!.url.search).toBe('?limit=1');
    expect(f.calls[2]!.url.search).toBe('?limit=1&cursor=cur_2');
  });

  it('encodes batch ids and refuses an empty one', async () => {
    const f = mockFetch(json(fx.batchRunning));
    await client(f).batches.get('a/b');
    expect(f.calls[0]!.url.pathname).toBe('/v1/batches/a%2Fb');
    expect(() => client(mockFetch()).batches.get('')).toThrow(MolluskError);
  });

  it('upload PUTs the CSV to upload_url without the key', async () => {
    const f = mockFetch(new Response(null, { status: 200 }));
    await client(f).batches.upload(fx.batchCreated, 'address\n10 Main St, Springfield, ZZ 00001\n');
    const call = f.calls[0]!;
    expect(call.method).toBe('PUT');
    expect(call.url.toString()).toBe(fx.batchCreated.upload_url);
    expect(call.headers.get('content-type')).toBe('text/csv');
    expect(call.headers.get('authorization')).toBeNull();
    expect(call.headers.get('x-api-key')).toBeNull();
    expect(call.rawBody).toBe('address\n10 Main St, Springfield, ZZ 00001\n');
  });

  it('upload takes a URL string, bytes or a stream', async () => {
    const f = mockFetch(new Response(null, { status: 200 }), new Response(null, { status: 200 }));
    const c = client(f);
    await c.batches.upload('https://upload.example.test/s/1', new TextEncoder().encode('a\n'), { contentType: 'text/plain' });
    expect(f.calls[0]!.headers.get('content-type')).toBe('text/plain');
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode('a\n'));
        ctrl.close();
      },
    });
    let duplex: unknown;
    const capture = (_u: string, init?: RequestInit): Promise<Response> => {
      duplex = (init as { duplex?: string } | undefined)?.duplex;
      return Promise.resolve(new Response(null, { status: 200 }));
    };
    await new MolluskGeocoder({ apiKey: KEY, fetch: capture }).batches.upload('https://upload.example.test/s/2', stream);
    expect(duplex).toBe('half');
  });

  it('upload accepts 201 as done', async () => {
    const f = mockFetch(new Response(null, { status: 201 }));
    await expect(client(f).batches.upload(fx.batchCreated, 'a\n')).resolves.toBeUndefined();
  });

  it('upload without an upload_url is an error', async () => {
    await expect(client(mockFetch()).batches.upload(fx.batchRunning, 'x')).rejects.toThrow(/upload_url/);
  });

  it('a failed upload throws an APIError with the status', async () => {
    const f = mockFetch(new Response('denied', { status: 403 }));
    await expect(client(f).batches.upload(fx.batchCreated, 'x')).rejects.toMatchObject({ status: 403 });
  });

  it('waitUntilDone polls until a final state', async () => {
    vi.useFakeTimers();
    const f = mockFetch(json(fx.batchRunning), json(fx.batchRunning), json(fx.batchSucceeded));
    const seen: string[] = [];
    const p = client(f).batches.waitUntilDone('b_test_1', { pollInterval: 1000, onPoll: (b) => seen.push(b.state) });
    await vi.advanceTimersByTimeAsync(2000);
    const done: Batch = await p;
    expect(done.state).toBe('succeeded');
    expect(seen).toEqual(['running', 'running', 'succeeded']);
  });

  it('waitUntilDone returns a failed batch rather than throwing', async () => {
    const f = mockFetch(json({ ...fx.batchRunning, state: 'failed', error: 'too many rows' }));
    await expect(client(f).batches.waitUntilDone('b_test_1')).resolves.toMatchObject({ state: 'failed' });
  });

  it('waitUntilDone gives up after its timeout', async () => {
    vi.useFakeTimers();
    const f = mockFetch(json(fx.batchRunning), json(fx.batchRunning), json(fx.batchRunning));
    const p = client(f).batches.waitUntilDone('b_test_1', { pollInterval: 1000, timeout: 2500 });
    const assertion = expect(p).rejects.toBeInstanceOf(APITimeoutError);
    await vi.advanceTimersByTimeAsync(3000);
    await assertion;
  });

  it('download fetches the signed URL without the key', async () => {
    const csv = 'id,code\n1,OK\n';
    const f = mockFetch(json(fx.batchResults), new Response(csv, { status: 200 }));
    const res = await client(f).batches.download('b_test_1');
    expect(await res.text()).toBe(csv);
    expect(f.calls[1]!.url.toString()).toBe(fx.batchResults.download_url);
    expect(f.calls[1]!.headers.get('authorization')).toBeNull();
  });

  it('results maps 409 and 410 to ConflictError and GoneError', async () => {
    const f = mockFetch(apiError(409, 'conflict'), apiError(410, 'gone'));
    const c = client(f);
    await expect(c.batches.results('b')).rejects.toBeInstanceOf(ConflictError);
    await expect(c.batches.results('b')).rejects.toBeInstanceOf(GoneError);
  });
});
