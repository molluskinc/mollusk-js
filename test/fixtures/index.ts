/**
 * Mock answers used by the tests. Every one is checked against the vendored
 * OpenAPI document by test/contract/spec.test.ts, so the mocks cannot drift
 * from the real API's contract. Invented state ZZ only.
 */
import type {
  Batch,
  BatchList,
  BatchResults,
  BulkResponse,
  GeocodeResponse,
  ParcelResponse,
  PriceList,
  Usage,
  Version,
} from '../../src/index.js';

const attribution = ['Public parcel, building footprint and address data'];

export const geocodeOk: GeocodeResponse = {
  request_id: '0123456789abcdef01234568',
  result: {
    code: 'OK',
    accuracy: 'rooftop',
    lat: 30.000203,
    lon: -139.998951,
    confidence: 0.85,
    county_fips: '99001',
    parcel_id: '99001.12-0034',
    mollusk_parcel_id: 'mp_01jb2x',
    parcels_parcel_id: '3f9c2a7d41e0b86c',
    source_id: 'src_test_1',
    h3: '8f364267116ab74',
    address: {
      house_number: '10',
      street: 'Main St',
      city: 'Springfield',
      state: 'ZZ',
      zip: '00001',
      formatted: '10 Main St, Springfield, ZZ 00001',
    },
    corrections: [{ field: 'zip', from: '00002', to: '00001' }],
    notes: ['zip_differs'],
  },
  data_version: '2026m12d',
  code_version: '0.1.0',
  attribution,
};

export const geocodeAmbiguous: GeocodeResponse = {
  request_id: '0123456789abcdef01234569',
  result: {
    code: 'AMBIGUOUS',
    confidence: 0,
    notes: ['statewide_search'],
    candidates: [
      {
        candidate_id: 'c1.ZZ.99001.main_20st.10.00001',
        county_fips: '99001',
        accuracy: 'parcel',
        address: { house_number: '10', street: 'Main St', city: 'Springfield', state: 'ZZ', zip: '00001', formatted: '10 Main St, Springfield, ZZ 00001' },
      },
      {
        candidate_id: 'c1.ZZ.99003.main_20st.10.00003',
        county_fips: '99003',
        accuracy: 'address_point',
        address: { house_number: '10', street: 'Main St', city: 'Fairview', state: 'ZZ', zip: '00003', formatted: '10 Main St, Fairview, ZZ 00003' },
      },
    ],
  },
  data_version: '2026m12d',
  code_version: '0.1.0',
  attribution,
};

export const reverseNearest: GeocodeResponse = {
  request_id: '0123456789abcdef0123456b',
  result: {
    code: 'OK',
    accuracy: 'inside_parcel',
    lat: 30.00018,
    lon: -139.99896,
    confidence: 1,
    distance_m: 2.4,
    h3: '8f364267116ab54',
    county_fips: '99001',
    parcel_id: '99001.12-0034',
    address: { house_number: '10', street: 'Main St', city: 'Springfield', state: 'ZZ', zip: '00001', formatted: '10 Main St, Springfield, ZZ 00001' },
    corrections: [],
  },
  data_version: '2026m12d',
  code_version: '0.1.0',
  attribution,
};

export const bulkMixed: BulkResponse = {
  request_id: '0123456789abcdef0123456a',
  results: [
    {
      index: 0,
      id: 'a1',
      code: 'OK',
      accuracy: 'rooftop',
      lat: 30.000203,
      lon: -139.998951,
      confidence: 0.95,
      h3: '8f364267116ab74',
      county_fips: '99001',
      parcel_id: '99001.12-0034',
      address: { house_number: '10', street: 'Main St', city: 'Springfield', state: 'ZZ', zip: '00001', formatted: '10 Main St, Springfield, ZZ 00001' },
      corrections: [],
    },
    { index: 1, id: 2, error: { code: 'bad_request', message: 'Send either address or street.' } },
  ],
  data_version: '2026m12d',
  code_version: '0.1.0',
  attribution,
};

export const parcel: ParcelResponse = {
  request_id: '0123456789abcdef0123456c',
  parcel: {
    parcel_id: '99001.12-0034',
    mollusk_parcel_id: 'mp_01jb2x',
    county_fips: '99001',
    tolerance_m: 1,
    geometry: {
      type: 'Polygon',
      coordinates: [[[-139.9991, 30.0001], [-139.9988, 30.0001], [-139.9988, 30.0003], [-139.9991, 30.0003], [-139.9991, 30.0001]]],
    },
    buildings: [
      {
        rooftop: true,
        area_m2: 180.5,
        height_m: null,
        confidence: null,
        geometry: {
          type: 'Polygon',
          coordinates: [[[-139.99903, 30.00014], [-139.99887, 30.00014], [-139.99887, 30.00026], [-139.99903, 30.00014]]],
        },
      },
    ],
  },
  data_version: '2026m12d',
  code_version: '0.1.0',
  attribution,
};

export const batchCreated: Batch = {
  batch_id: 'b_test_1',
  operation: 'geocode',
  state: 'waiting_for_upload',
  created: '2026-12-16T10:00:00Z',
  upload_url: 'https://upload.example.test/session/abc',
  upload_expires: '2026-12-23T10:00:00Z',
};

export const batchRunning: Batch = {
  batch_id: 'b_test_1',
  operation: 'geocode',
  state: 'running',
  created: '2026-12-16T10:00:00Z',
  started: '2026-12-16T10:05:00Z',
  deadline: '2026-12-17T10:05:00Z',
  rows: 3,
  rows_done: 1,
};

export const batchSucceeded: Batch = {
  ...batchRunning,
  state: 'succeeded',
  finished: '2026-12-16T10:06:00Z',
  rows_done: 3,
  late: false,
  codes: { OK: 2, NO_MATCH: 1 },
  data_version: '2026m12d',
};

export const batchPage1: BatchList = { batches: [batchSucceeded], next_cursor: 'cur_2' };
export const batchPage2: BatchList = {
  batches: [{ batch_id: 'b_test_0', operation: 'reverse', state: 'expired', created: '2026-12-01T10:00:00Z' }],
};

export const batchResults: BatchResults = {
  download_url: 'https://download.example.test/results.csv?sig=x',
  expires: '2026-12-16T11:06:00Z',
  sha256: 'a'.repeat(64),
  rows: 3,
};

export const usage: Usage = {
  plan: 'free',
  records_used: 1,
  records_limit: 2500,
  records_remaining: 2499,
  resets: '2027-01-01T00:00:00Z',
};

export const plans: PriceList = {
  price_list_id: 'test-1',
  currency: 'USD',
  billing: 'Paid in advance.',
  record: 'One answered address or coordinate.',
  free: { id: 'free', records_per_month: 2500, rate_per_second: 10, max_batch_rows: 10000, card_required: false },
  plans: [{ id: 'p1', records_per_month: 100000, monthly_usd: 10, annual_usd: 100 }],
  plan_defaults: { rate_per_second: 50, max_batch_rows: 10000000, free_records_stack: false, rate_note: 'Per key.' },
  overage: { default: 'stop', choices: ['stop'], at_the_limit: 'Calls stop until the next month.' },
};

export const version: Version = {
  code_version: '0.1.0',
  data_version: '2026m12d',
  data_built: '2026-12-12',
  region: 'test-region',
  attribution,
};

/** Each fixture with the schema (or operation response) it must satisfy. */
export const FIXTURE_SCHEMAS: Array<{ name: string; ref: string; value: unknown }> = [
  { name: 'geocodeOk', ref: '#/components/schemas/GeocodeResponse', value: geocodeOk },
  { name: 'geocodeAmbiguous', ref: '#/components/schemas/GeocodeResponse', value: geocodeAmbiguous },
  { name: 'reverseNearest', ref: '#/components/schemas/GeocodeResponse', value: reverseNearest },
  { name: 'bulkMixed', ref: '#/components/schemas/BulkResponse', value: bulkMixed },
  { name: 'parcel', ref: '#/components/schemas/ParcelResponse', value: parcel },
  { name: 'batchCreated', ref: '#/components/schemas/Batch', value: batchCreated },
  { name: 'batchRunning', ref: '#/components/schemas/Batch', value: batchRunning },
  { name: 'batchSucceeded', ref: '#/components/schemas/Batch', value: batchSucceeded },
  { name: 'usage', ref: '#/components/schemas/Usage', value: usage },
  { name: 'plans', ref: '#/components/schemas/PriceList', value: plans },
  { name: 'batchPage1', ref: op('/v1/batches', 'get', '200'), value: batchPage1 },
  { name: 'batchPage2', ref: op('/v1/batches', 'get', '200'), value: batchPage2 },
  { name: 'batchResults', ref: op('/v1/batches/{batch_id}/results', 'get', '200'), value: batchResults },
  { name: 'version', ref: op('/v1/version', 'get', '200'), value: version },
];

/** A JSON pointer to an operation's JSON response schema. */
function op(path: string, method: string, status: string): string {
  const p = path.replace(/~/g, '~0').replace(/\//g, '~1').replace(/{/g, '%7B').replace(/}/g, '%7D');
  return `#/paths/${p}/${method}/responses/${status}/content/application~1json/schema`;
}
