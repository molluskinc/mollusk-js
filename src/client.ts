import { type APIPromise, type ClientOptions, HTTPClient, type RequestOptions } from './core.js';
import { MolluskError } from './errors.js';
import { Batches } from './resources/batches.js';
import type {
  BulkGeocodeItem,
  BulkGeocodeRequest,
  BulkResponse,
  BulkReversePoint,
  BulkReverseRequest,
  GeocodeRequest,
  GeocodeResponse,
  ParcelId,
  ParcelResponse,
  PriceList,
  ReverseRequest,
  ReverseResponse,
  Usage,
  Version,
} from './types.js';

/** Options of the single lookups, which the API takes as GET (query) or POST (JSON body). */
export interface LookupOptions extends RequestOptions {
  /** Default `POST`. Both answer the same; GET puts the address in the URL. */
  method?: 'GET' | 'POST';
}

/**
 * The Mollusk Geocoder client.
 *
 * ```ts
 * import { MolluskGeocoder } from '@mollusk-inc/geocoder';
 * const mollusk = new MolluskGeocoder(); // reads MOLLUSK_API_KEY
 * const { result } = await mollusk.geocode('10 Main St, Springfield, ZZ 00001');
 * ```
 *
 * Server-side only: API keys are secret.
 */
export class MolluskGeocoder {
  readonly #http: HTTPClient;
  /** Batch files of up to 10,000,000 rows. */
  readonly batches: Batches;

  constructor(options: ClientOptions = {}) {
    this.#http = new HTTPClient(options);
    this.batches = new Batches(this.#http);
  }

  /** The base URL the client calls. */
  get baseURL(): string {
    return this.#http.baseURL;
  }

  /**
   * Geocodes one address (`POST /v1/geocode`, or `GET` with `method: 'GET'`).
   * A string is sent as the one-line `address`. One record.
   *
   * NO_MATCH, AMBIGUOUS and the other answer codes are not errors: check
   * `result.code`.
   */
  geocode(input: string | GeocodeRequest, options: LookupOptions = {}): APIPromise<GeocodeResponse> {
    const body: GeocodeRequest = typeof input === 'string' ? { address: input } : input;
    if (typeof body !== 'object' || body === null) throw new MolluskError('geocode() takes a string or an object.');
    const { method = 'POST', ...rest } = options;
    if (method === 'GET') {
      return this.#http.request({ method: 'GET', path: '/v1/geocode', query: { ...body } }, rest);
    }
    return this.#http.request({ method: 'POST', path: '/v1/geocode', body }, rest);
  }

  /**
   * Finds the address at one coordinate (`POST /v1/reverse`, or `GET` with
   * `method: 'GET'`). One record.
   */
  reverse(input: ReverseRequest, options: LookupOptions = {}): APIPromise<ReverseResponse> {
    if (typeof input !== 'object' || input === null) throw new MolluskError('reverse() takes { lat, lon }.');
    const { method = 'POST', ...rest } = options;
    if (method === 'GET') {
      return this.#http.request(
        {
          method: 'GET',
          path: '/v1/reverse',
          query: { lat: input.lat, lon: input.lon, inside_parcel: input.inside_parcel },
        },
        rest,
      );
    }
    return this.#http.request({ method: 'POST', path: '/v1/reverse', body: input }, rest);
  }

  /**
   * Geocodes up to 1,000 addresses in one call (`POST /v1/geocode/bulk`).
   * Strings are sent as `{ address }`. Results come back in the order sent;
   * an item that was not answered has `error` (see `isBulkError`).
   */
  geocodeBulk(
    input: ReadonlyArray<string | BulkGeocodeItem> | BulkGeocodeRequest,
    options?: RequestOptions,
  ): APIPromise<BulkResponse> {
    const addresses = Array.isArray(input) ? input : (input as BulkGeocodeRequest).addresses;
    if (!Array.isArray(addresses)) throw new MolluskError('geocodeBulk() takes an array of addresses.');
    const body: BulkGeocodeRequest = {
      addresses: addresses.map((a: string | BulkGeocodeItem) => (typeof a === 'string' ? { address: a } : a)),
    };
    return this.#http.request({ method: 'POST', path: '/v1/geocode/bulk', body }, options);
  }

  /**
   * Finds the addresses at up to 1,000 coordinates in one call
   * (`POST /v1/reverse/bulk`). Pass an array of points, or
   * `{ points, inside_parcel }` to ask for the parcel read for every point.
   */
  reverseBulk(input: ReadonlyArray<BulkReversePoint> | BulkReverseRequest, options?: RequestOptions): APIPromise<BulkResponse> {
    const body: BulkReverseRequest = Array.isArray(input)
      ? { points: [...(input as ReadonlyArray<BulkReversePoint>)] }
      : (input as BulkReverseRequest);
    if (!Array.isArray(body.points)) throw new MolluskError('reverseBulk() takes an array of points.');
    return this.#http.request({ method: 'POST', path: '/v1/reverse/bulk', body }, options);
  }

  /**
   * The boundary and the buildings of one parcel (`GET /v1/parcels/{parcel_id}`).
   * The parcel_id comes from a forward or reverse answer. One record.
   */
  parcel(parcelId: ParcelId, options?: RequestOptions): APIPromise<ParcelResponse> {
    if (typeof parcelId !== 'string' || parcelId === '') throw new MolluskError('A parcel_id is required.');
    return this.#http.request({ method: 'GET', path: `/v1/parcels/${encodeURIComponent(parcelId)}` }, options);
  }

  /** Records used this month (`GET /v1/usage`). Not counted. */
  usage(options?: RequestOptions): APIPromise<Usage> {
    return this.#http.request({ method: 'GET', path: '/v1/usage' }, options);
  }

  /** The price list (`GET /v1/plans`). No key needed. */
  plans(options?: RequestOptions): APIPromise<PriceList> {
    return this.#http.request({ method: 'GET', path: '/v1/plans', auth: false }, options);
  }

  /** The code and data versions (`GET /v1/version`). No key needed. */
  version(options?: RequestOptions): APIPromise<Version> {
    return this.#http.request({ method: 'GET', path: '/v1/version', auth: false }, options);
  }
}
