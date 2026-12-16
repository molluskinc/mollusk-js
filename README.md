# @mollusk-inc/geocoder

The official TypeScript and JavaScript client for the [Mollusk Geocoder API](https://geocoder.mollusk.io/docs):
forward and reverse geocoding of US addresses, one at a time, up to 1,000 in one call, or in CSV files of up to
10,000,000 rows; and the boundary and buildings of a parcel.

- Full TypeScript types for every request and answer
- Retries with backoff on 429 and 5xx, honouring `Retry-After`
- Timeouts and `AbortSignal` on every call
- Typed errors with the API's stable error codes
- No runtime dependencies: uses the built-in `fetch`. Node 18+, Deno, Bun and edge runtimes
- ESM and CommonJS

## Get a key

Sign up free at **https://accounts.mollusk.io** and create an API key.

Keys come in two kinds:

- `mgk_live_...` answers from the full data and counts records against your plan.
- `mgk_test_...` answers from sample data for an invented state, `ZZ` (try `10 Main St, Springfield, ZZ 00001`),
  and is never counted. Use it in your own tests and CI.

> **Keys are secret. Use this client on a server, never in a browser.** Anyone who can open a web page can read a
> key shipped in it. The client refuses to start with a key in a browser unless you pass
> `dangerouslyAllowBrowser: true` (meant only for local experiments with a test key).

## Install

```sh
npm install @mollusk-inc/geocoder
```

## Quickstart

```ts
import { MolluskGeocoder } from '@mollusk-inc/geocoder';

const mollusk = new MolluskGeocoder(); // reads MOLLUSK_API_KEY; or new MolluskGeocoder({ apiKey: '...' })

const { result, attribution } = await mollusk.geocode('10 Main St, Springfield, ZZ 00001');

if (result.code === 'OK') {
  console.log(result.lat, result.lon, result.accuracy, result.address?.formatted);
}
```

CommonJS works too:

```js
const { MolluskGeocoder } = require('@mollusk-inc/geocoder');
```

## Forward geocoding

Send the whole address in one line, or its parts:

```ts
await mollusk.geocode('10 Main St, Springfield, ZZ 00001');
await mollusk.geocode({ street: '10 Main St', city: 'Springfield', state: 'ZZ' });
await mollusk.geocode({ street: '10 Main St', unit: 'Apt 4', county: 'Alpha', state: 'ZZ' });
await mollusk.geocode({ zip: '78701' }); // APPROXIMATE, at the ZIP's centre
```

Calls are sent as `POST` with a JSON body. Pass `{ method: 'GET' }` to send them as a query string instead; both
answer the same. The key is always sent in a header, never in the URL.

### Answer codes are not errors

Every answer below is an HTTP 200 and counts as one record. Check `result.code`:

| `code` | Meaning |
|:--|:--|
| `OK` | A point for this house number. `accuracy` says what the point is (`rooftop`, `address_point`, `parcel`, `range`). |
| `APPROXIMATE` | A street, ZIP or city centre (also a ZIP or city sent alone, and a PO box). |
| `AMBIGUOUS` | Several addresses fit; see `result.candidates`. |
| `NO_MATCH` | Not found; `notes` say why when the API can tell. |
| `UNSUPPORTED` | An address the API does not place, such as an intersection. |
| `BAD_ADDRESS` | The text cannot be read as an address. |

An `AMBIGUOUS` answer lists up to 10 candidates. Repeat the call with one's `candidate_id` to get its point:

```ts
const first = await mollusk.geocode({ street: '10 Main St', state: 'ZZ' });
if (first.result.code === 'AMBIGUOUS') {
  const pick = first.result.candidates![0]!;
  const { result } = await mollusk.geocode({ candidate_id: pick.candidate_id });
}
```

`result.corrections` lists what differs between your input and the address as the data holds it. It is not address
validation.

## Reverse geocoding

```ts
const { result } = await mollusk.reverse({ lat: 30.00018, lon: -139.99896 });
// result.accuracy: 'nearest_address' (with distance_m) or 'nearest_street'

// Read the parcel at the point first:
await mollusk.reverse({ lat: 30.00018, lon: -139.99896, inside_parcel: true });
```

## Bulk: up to 1,000 in one call

```ts
import { isBulkError } from '@mollusk-inc/geocoder';

const { results } = await mollusk.geocodeBulk([
  '10 Main St, Springfield, ZZ 00001',
  { id: 'row-2', street: '10 Main St', city: 'Fairview', state: 'ZZ' },
]);

for (const item of results) {
  if (isBulkError(item)) {
    console.warn(item.index, item.id, item.error.code); // bad_request, not_answered or internal: not counted
  } else {
    console.log(item.index, item.id, item.code, item.lat, item.lon);
  }
}

await mollusk.reverseBulk({
  inside_parcel: true,
  points: [{ id: 'p1', lat: 30.00018, lon: -139.99896 }],
});
```

Results come back in the order sent. A bulk call of n items spends n of the key's calls a second; after a large
call the API may answer 429 with `Retry-After`, which the client waits for.

## Parcels

```ts
const { parcel } = await mollusk.parcel(result.parcel_id!);
console.log(parcel.geometry, parcel.buildings.length);
```

## Batch files

CSV files of up to 10,000,000 rows, answered within 24 hours. Test keys cannot make batches.

```ts
import { readFile } from 'node:fs/promises';

const batch = await mollusk.batches.create({ operation: 'geocode', filename: 'addresses.csv' });
await mollusk.batches.upload(batch, await readFile('addresses.csv')); // PUT to batch.upload_url, no key sent
await mollusk.batches.start(batch.batch_id);

const done = await mollusk.batches.waitUntilDone(batch.batch_id, {
  pollInterval: 30_000,
  onPoll: (b) => console.log(b.state, b.rows_done, '/', b.rows),
});

if (done.state === 'succeeded') {
  const response = await mollusk.batches.download(batch.batch_id); // a fetch Response; stream response.body
  console.log(await response.text());
}
```

Also: `batches.get(id)`, `batches.list({ limit, cursor })`, `for await (const b of batches.listAll())`,
`batches.results(id)` (the signed download URL), `batches.cancel(id)` and `batches.deleteFiles(id)`.

The upload accepts a `Blob`, `ArrayBuffer`, typed array, string or `ReadableStream`, and sends the whole file in
one PUT (done when it answers 200 or 201). The upload URL is a resumable session that also takes a file in parts;
the API documentation describes that protocol, which this client does not drive. The file's columns are
described in the [API documentation](https://geocoder.mollusk.io/docs).

## Usage, plans and version

```ts
await mollusk.usage();   // records used this month (not counted)
await mollusk.plans();   // the price list (no key needed)
await mollusk.version(); // code and data versions (no key needed)
```

## Rate limit and quota headers

Every call returns an `APIPromise`. Await it for the body, or call `.withMeta()` for the headers too:

```ts
const { data, meta } = await mollusk.geocode('10 Main St, Springfield, ZZ 00001').withMeta();
meta.requestId;      // quote it to support
meta.rateLimit;      // calls a second for this key
meta.quotaLimit;     // records a month
meta.quotaRemaining; // records left this month
meta.quotaReset;     // when the month starts again (UTC)
meta.attempts;       // 1, or more after retries
```

## Errors

Every error is a `MolluskError`. An error answer from the API is an `APIError` with `status`, a stable `code`,
`message`, `requestId` and `headers`; a subclass is chosen by status:

| Status | Class | Codes |
|:--|:--|:--|
| 400 | `BadRequestError` | `bad_request`, `test_key_not_allowed` (batch files need a live key) |
| 401 | `AuthenticationError` | `missing_key`, `invalid_key`, `expired_key` |
| 402 | `PaymentRequiredError` | `quota_exceeded`, `free_network_exhausted`, `payment_required` |
| 403 | `PermissionDeniedError` | `key_revoked` |
| 404 | `NotFoundError` | `not_found` |
| 405 | `MethodNotAllowedError` | `method_not_allowed` |
| 409 | `ConflictError` | `conflict` |
| 410 | `GoneError` | `gone` |
| 413 | `RequestTooLargeError` | `request_too_large` |
| 429 | `RateLimitError` (with `retryAfter`, seconds) | `rate_limited` |
| 500, other 5xx | `InternalServerError` | `internal`; `unknown` for a 502 or 504 from the load balancer, whose body may not be JSON |
| 501 | `NotImplementedError` | `not_implemented` |
| 503 | `ServiceUnavailableError` | `not_ready` (with `Retry-After: 60`), `not_available` |

Without an answer: `APIConnectionError`, `APITimeoutError` (a subclass of it) or `APIUserAbortError`.

```ts
import { PaymentRequiredError, RateLimitError } from '@mollusk-inc/geocoder';

try {
  await mollusk.geocode('10 Main St, Springfield, ZZ 00001');
} catch (err) {
  if (err instanceof RateLimitError) console.log('slow down for', err.retryAfter, 's');
  else if (err instanceof PaymentRequiredError) console.log(err.code); // e.g. quota_exceeded
  else throw err;
}
```

Codes do not change; messages may. Treat a code you do not know by its status.

## Retries, timeouts and cancelling

The client tries a call again on 408, 429, 500, 502, 503, 504 and network errors, up to `maxRetries` times
(default 2). It waits `Retry-After` when the API sends one, and otherwise backs off exponentially with jitter
(about 0.5 s, 1 s, 2 s, ... up to 8 s). A 503 `not_ready` (the server is starting) asks for 60 s, which the
default waits; lower `maxRetryDelay` to fail fast instead. A `Retry-After` longer than `maxRetryDelay` (default 60 s) is not waited
for: the `RateLimitError` is thrown at once. Error answers (4xx and 5xx) are not counted, so retrying after one does
not count twice. `batches.create` and `batches.start` are retried only on 429 and 503, so that one call never makes two
batches.

Each attempt has its own timeout (default 30 s). Every call takes an `AbortSignal`:

```ts
const mollusk = new MolluskGeocoder({ timeout: 10_000, maxRetries: 4 });

await mollusk.geocode('10 Main St, Springfield, ZZ 00001', {
  signal: AbortSignal.timeout(20_000), // stops the call and any wait between attempts
  maxRetries: 0,                       // per-call overrides: timeout, maxRetries, headers
});
```

## Options

```ts
new MolluskGeocoder({
  apiKey: process.env.MOLLUSK_API_KEY, // default: MOLLUSK_API_KEY
  baseURL: 'https://geocoder.mollusk.io', // default: MOLLUSK_BASE_URL or this
  timeout: 30_000,        // ms per attempt
  maxRetries: 2,
  maxRetryDelay: 60_000,  // ms, longest single wait
  fetch: customFetch,     // any WHATWG fetch
  defaultHeaders: {},
});
```

## Runtimes

Node.js 18 or later, Deno, Bun, and edge or worker runtimes with a standard `fetch`. In Deno, reading
`MOLLUSK_API_KEY` needs `--allow-env`; or pass `apiKey`.

## Attribution

Every answer carries an `attribution` array. Show it wherever you show or resell results.

## Development

```sh
npm ci
npm test          # vitest, mocked HTTP only; also type-checks the contract tests
npm run typecheck
npm run lint
npm run build     # dist/: ESM, CommonJS, .d.ts
npm run smoke     # loads the build both ways
```

The tests never call the API and need no key. Releases: [RELEASING.md](RELEASING.md).

### Contract with the API

`openapi/openapi.yaml` is a copy of the API's document at https://geocoder.mollusk.io/openapi.yaml.
`test/contract` checks that every operation in it has a client method, that the client's types match the
document's schemas (through types generated into `test/contract/openapi.gen.ts`), and that every mock answer the
tests use is valid for the document.

```sh
npm run openapi:refresh  # download the live document and regenerate the types
npm test                 # then see what the client must change
npm run openapi:check    # does the live document still match the copy?
```

## License

[MIT](LICENSE)
