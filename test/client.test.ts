import { afterEach, describe, expect, it, vi } from 'vitest';
import { MolluskGeocoder, MolluskError, VERSION, isBulkError } from '../src/index.js';
import * as fx from './fixtures/index.js';
import { json, mockFetch } from './helpers/mock-fetch.js';

const KEY = 'mgk_test_unit';

function client(fetch: ReturnType<typeof mockFetch>, extra: Record<string, unknown> = {}): MolluskGeocoder {
  return new MolluskGeocoder({ apiKey: KEY, fetch, maxRetries: 0, ...extra });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('geocode', () => {
  it('POSTs a string as the one-line address', async () => {
    const f = mockFetch(json(fx.geocodeOk));
    const res = await client(f).geocode('10 Main, Springfield, ZZ 00002');
    expect(res).toEqual(fx.geocodeOk);
    expect(res.result.h3).toMatch(/^[0-9a-f]{15}$/);
    const call = f.calls[0]!;
    expect(call.method).toBe('POST');
    expect(call.url.toString()).toBe('https://geocoder.mollusk.io/v1/geocode');
    expect(call.body).toEqual({ address: '10 Main, Springfield, ZZ 00002' });
    expect(call.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(call.headers.get('content-type')).toBe('application/json');
    expect(call.headers.get('accept')).toBe('application/json');
    expect(call.headers.get('user-agent')).toBe(`mollusk-inc-geocoder-js/${VERSION}`);
  });

  it('POSTs address parts', async () => {
    const f = mockFetch(json(fx.geocodeOk));
    await client(f).geocode({ street: '10 Main St', unit: 'Apt 4', county: 'Alpha', state: 'ZZ' });
    expect(f.calls[0]!.body).toEqual({ street: '10 Main St', unit: 'Apt 4', county: 'Alpha', state: 'ZZ' });
  });

  it('uses GET with query parameters when asked, and never puts the key in the URL', async () => {
    const f = mockFetch(json(fx.geocodeAmbiguous));
    const res = await client(f).geocode({ street: '10 Main St', state: 'ZZ', zip: undefined }, { method: 'GET' });
    expect(res.result.code).toBe('AMBIGUOUS');
    const call = f.calls[0]!;
    expect(call.method).toBe('GET');
    expect(call.url.pathname).toBe('/v1/geocode');
    expect([...call.url.searchParams]).toEqual([
      ['street', '10 Main St'],
      ['state', 'ZZ'],
    ]);
    expect(call.url.toString()).not.toContain(KEY);
    expect(call.body).toBeUndefined();
    expect(call.headers.get('content-type')).toBeNull();
  });

  it('repeats with a candidate_id', async () => {
    const f = mockFetch(json(fx.geocodeAmbiguous), json(fx.geocodeOk));
    const c = client(f);
    const first = await c.geocode({ street: '10 Main St', state: 'ZZ' });
    const id = first.result.candidates![0]!.candidate_id;
    await c.geocode({ candidate_id: id });
    expect(f.calls[1]!.body).toEqual({ candidate_id: 'c1.ZZ.99001.main_20st.10.00001' });
  });
});

describe('reverse', () => {
  it('POSTs the point', async () => {
    const f = mockFetch(json(fx.reverseNearest));
    const res = await client(f).reverse({ lat: 30.00018, lon: -139.99896, inside_parcel: true });
    expect(res.result.accuracy).toBe('inside_parcel');
    expect(res.result.h3).toBe('8f364267116ab54');
    expect(f.calls[0]!.url.pathname).toBe('/v1/reverse');
    expect(f.calls[0]!.body).toEqual({ lat: 30.00018, lon: -139.99896, inside_parcel: true });
  });

  it('GETs with inside_parcel as true/false', async () => {
    const f = mockFetch(json(fx.reverseNearest), json(fx.reverseNearest));
    const c = client(f);
    await c.reverse({ lat: 30.5, lon: -139.5, inside_parcel: true }, { method: 'GET' });
    await c.reverse({ lat: 30.5, lon: -139.5 }, { method: 'GET' });
    expect(f.calls[0]!.url.search).toBe('?lat=30.5&lon=-139.5&inside_parcel=true');
    expect(f.calls[1]!.url.search).toBe('?lat=30.5&lon=-139.5');
  });
});

describe('bulk', () => {
  it('geocodeBulk maps strings to { address } and keeps objects', async () => {
    const f = mockFetch(json(fx.bulkMixed));
    const res = await client(f).geocodeBulk(['10 Main St, Springfield, ZZ 00001', { id: 2, street: '10 Main St' }]);
    expect(f.calls[0]!.url.pathname).toBe('/v1/geocode/bulk');
    expect(f.calls[0]!.body).toEqual({
      addresses: [{ address: '10 Main St, Springfield, ZZ 00001' }, { id: 2, street: '10 Main St' }],
    });
    const [ok, bad] = res.results;
    expect(isBulkError(ok!)).toBe(false);
    expect(isBulkError(bad!)).toBe(true);
    if (bad && isBulkError(bad)) expect(bad.error.code).toBe('bad_request');
  });

  it('geocodeBulk accepts the request body form', async () => {
    const f = mockFetch(json(fx.bulkMixed));
    await client(f).geocodeBulk({ addresses: [{ id: 'a1', zip: '00001' }] });
    expect(f.calls[0]!.body).toEqual({ addresses: [{ id: 'a1', zip: '00001' }] });
  });

  it('reverseBulk takes an array or { points, inside_parcel }', async () => {
    const f = mockFetch(json(fx.bulkMixed), json(fx.bulkMixed));
    const c = client(f);
    await c.reverseBulk([{ id: 'p1', lat: 30.1, lon: -139.9 }]);
    await c.reverseBulk({ inside_parcel: true, points: [{ id: 'p1', lat: 30.1, lon: -139.9 }] });
    expect(f.calls[0]!.url.pathname).toBe('/v1/reverse/bulk');
    expect(f.calls[0]!.body).toEqual({ points: [{ id: 'p1', lat: 30.1, lon: -139.9 }] });
    expect(f.calls[1]!.body).toEqual({ inside_parcel: true, points: [{ id: 'p1', lat: 30.1, lon: -139.9 }] });
  });
});

describe('parcel, usage, plans, version', () => {
  it('parcel encodes the id into the path', async () => {
    const f = mockFetch(json(fx.parcel), json(fx.parcel));
    const c = client(f);
    const res = await c.parcel('99001.12-0034');
    expect(res.parcel.buildings).toHaveLength(1);
    expect(f.calls[0]!.url.pathname).toBe('/v1/parcels/99001.12-0034');
    await c.parcel('99001~mp_01/x');
    expect(f.calls[1]!.url.pathname).toBe('/v1/parcels/99001~mp_01%2Fx');
  });

  it('usage sends the key', async () => {
    const f = mockFetch(json(fx.usage));
    expect(await client(f).usage()).toEqual(fx.usage);
    expect(f.calls[0]!.url.pathname).toBe('/v1/usage');
    expect(f.calls[0]!.headers.get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it('plans and version need no key and do not send one', async () => {
    const f = mockFetch(json(fx.plans), json(fx.version));
    const c = new MolluskGeocoder({ fetch: f, apiKey: KEY });
    expect(await c.plans()).toEqual(fx.plans);
    expect(await c.version()).toEqual(fx.version);
    expect(f.calls.map((x) => x.url.pathname)).toEqual(['/v1/plans', '/v1/version']);
    for (const call of f.calls) expect(call.headers.get('authorization')).toBeNull();
  });

  it('plans works with no key at all', async () => {
    vi.stubEnv('MOLLUSK_API_KEY', '');
    const f = mockFetch(json(fx.plans));
    const c = new MolluskGeocoder({ fetch: f });
    await expect(c.plans()).resolves.toEqual(fx.plans);
  });
});

describe('metadata', () => {
  it('withMeta returns the rate-limit and quota headers', async () => {
    const f = mockFetch(json(fx.geocodeOk));
    const { data, meta } = await client(f).geocode('x').withMeta();
    expect(data).toEqual(fx.geocodeOk);
    expect(meta).toMatchObject({
      status: 200,
      requestId: '0123456789abcdef01234568',
      rateLimit: 10,
      quotaLimit: 2500,
      quotaRemaining: 2499,
      quotaReset: '2027-01-01T00:00:00Z',
      attempts: 1,
    });
  });

  it('APIPromise supports then/catch/finally', async () => {
    const f = mockFetch(json(fx.version));
    const p = client(f).version();
    expect(Object.prototype.toString.call(p)).toBe('[object APIPromise]');
    const done = vi.fn();
    const v = await p.then((x) => x.code_version).finally(done);
    expect(v).toBe('0.1.0');
    expect(done).toHaveBeenCalledOnce();
  });
});

describe('configuration', () => {
  it('reads MOLLUSK_API_KEY when no key is passed', async () => {
    vi.stubEnv('MOLLUSK_API_KEY', 'mgk_test_from_env');
    const f = mockFetch(json(fx.usage));
    await new MolluskGeocoder({ fetch: f }).usage();
    expect(f.calls[0]!.headers.get('authorization')).toBe('Bearer mgk_test_from_env');
  });

  it('prefers the option over the environment', async () => {
    vi.stubEnv('MOLLUSK_API_KEY', 'mgk_test_from_env');
    const f = mockFetch(json(fx.usage));
    await new MolluskGeocoder({ fetch: f, apiKey: 'mgk_test_option' }).usage();
    expect(f.calls[0]!.headers.get('authorization')).toBe('Bearer mgk_test_option');
  });

  it('rejects a keyed call without a key, pointing to sign-up', async () => {
    vi.stubEnv('MOLLUSK_API_KEY', '');
    const f = mockFetch();
    const c = new MolluskGeocoder({ fetch: f });
    await expect(c.geocode('x')).rejects.toThrow(/accounts\.mollusk\.io/);
    await expect(c.geocode('x')).rejects.toBeInstanceOf(MolluskError);
    expect(f.calls).toHaveLength(0);
  });

  it('takes baseURL from the option or MOLLUSK_BASE_URL, trimming slashes', async () => {
    vi.stubEnv('MOLLUSK_BASE_URL', 'http://localhost:8080/');
    const f = mockFetch(json(fx.version), json(fx.version));
    const fromEnv = new MolluskGeocoder({ fetch: f, apiKey: KEY });
    expect(fromEnv.baseURL).toBe('http://localhost:8080');
    await fromEnv.version();
    await new MolluskGeocoder({ fetch: f, apiKey: KEY, baseURL: 'https://staging.example.test//' }).version();
    expect(f.calls.map((c) => c.url.toString())).toEqual([
      'http://localhost:8080/v1/version',
      'https://staging.example.test/v1/version',
    ]);
  });

  it('sends default and per-call headers', async () => {
    const f = mockFetch(json(fx.usage));
    await client(f, { defaultHeaders: { 'X-Trace': 'a' } }).usage({ headers: { 'X-Call': 'b' } });
    expect(f.calls[0]!.headers.get('x-trace')).toBe('a');
    expect(f.calls[0]!.headers.get('x-call')).toBe('b');
  });

  it('refuses a key in a browser unless dangerouslyAllowBrowser', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    expect(() => new MolluskGeocoder({ apiKey: KEY, fetch: mockFetch() })).toThrow(/must not be used in a browser/);
    const c = new MolluskGeocoder({ apiKey: KEY, fetch: mockFetch(), dangerouslyAllowBrowser: true });
    expect(c).toBeInstanceOf(MolluskGeocoder);
  });

  it('does not set User-Agent in a browser', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    const f = mockFetch(json(fx.version));
    await new MolluskGeocoder({ fetch: f }).version();
    expect(f.calls[0]!.headers.get('user-agent')).toBeNull();
  });

  it('rejects bad maxRetries', () => {
    expect(() => new MolluskGeocoder({ apiKey: KEY, fetch: mockFetch(), maxRetries: -1 })).toThrow(MolluskError);
  });

  it('rejects an empty parcel id', () => {
    expect(() => client(mockFetch()).parcel('')).toThrow(MolluskError);
  });

  it('accepts an empty 2xx body', async () => {
    const f = mockFetch(new Response(null, { status: 200 }));
    await expect(client(f).usage()).resolves.toBeUndefined();
  });

  it('throws an APIError for a 2xx body that is not JSON', async () => {
    const f = mockFetch(new Response('<html>', { status: 200 }));
    await expect(client(f).usage()).rejects.toMatchObject({ code: 'invalid_response', status: 200 });
  });
});
