/**
 * Request and response types of the Mollusk Geocoder API, v1.
 *
 * These mirror the schemas of the API's OpenAPI document (vendored in
 * `openapi/openapi.yaml`); `test/contract` checks that they stay in step.
 * The API changes only by adding, so responses may carry fields that are
 * not listed here yet.
 */

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

/** Credit lines to show wherever results are shown or resold. */
export type Attribution = string[];

/** A caller's own id for a bulk item: a string or a number, at most 128 characters. */
export type BulkId = string | number;

/**
 * The id of an address from the `candidates` of an AMBIGUOUS answer, such as
 * `c1.ZZ.99001.main_20st.10.00001`.
 */
export type CandidateId = string;

/**
 * County FIPS, a dot (or `~`) and the parcel number, such as `99001.12-0034`.
 * The key of {@link MolluskGeocoder.parcel}.
 */
export type ParcelId = string;

/** Mollusk's own opaque id of a parcel, shared with other Mollusk datasets. */
export type MolluskParcelId = string;

/** The parcel's opaque id in Mollusk's parcels data. */
export type ParcelsParcelId = string;

/** Present only for some service accounts, beside a parcel_id; ignore it if absent. Opaque. */
export type SourceId = string;

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

/**
 * One address to geocode. Send either `address` (the whole address in one
 * line) or `street` (not both), with any of `unit`, `city`, `county`, `state`
 * and `zip`; or a `zip` or `city` alone; or a `candidate_id`.
 */
export interface GeocodeRequest {
  /** The whole address in one line. Not with `street`. */
  address?: string;
  /** House number and street. Not with `address`. */
  street?: string;
  /** Returned as given, never matched. At most 40 bytes. */
  unit?: string;
  city?: string;
  /** The county name (with state) or its 5-digit FIPS code. At most 100 bytes. */
  county?: string;
  /** The two-letter code or the name. */
  state?: string;
  zip?: string;
  /** From the candidates of an AMBIGUOUS answer; alone or with the first input. */
  candidate_id?: CandidateId;
}

/** One coordinate to reverse geocode. */
export interface ReverseRequest {
  /** Latitude, -90 to 90. */
  lat: number;
  /** Longitude, -180 to 180. */
  lon: number;
  /** Read the parcel at the point first. Default false. */
  inside_parcel?: boolean;
}

/** One item of a bulk forward call: the fields of {@link GeocodeRequest} and an optional id. */
export interface BulkGeocodeItem extends GeocodeRequest {
  /** Returned with the item's result as sent. */
  id?: BulkId;
}

/** The body of `POST /v1/geocode/bulk`. */
export interface BulkGeocodeRequest {
  /** 1 to 1,000 items. */
  addresses: BulkGeocodeItem[];
}

/** One point of a bulk reverse call. */
export interface BulkReversePoint {
  id?: BulkId;
  lat: number;
  lon: number;
  /** For this point alone. */
  inside_parcel?: boolean;
}

/** The body of `POST /v1/reverse/bulk`. */
export interface BulkReverseRequest {
  /** For every point. Default false. */
  inside_parcel?: boolean;
  /** 1 to 1,000 points. */
  points: BulkReversePoint[];
}

/** The operation of a batch file. */
export type BatchOperation = 'geocode' | 'reverse';

/** The body of `POST /v1/batches`. */
export interface BatchCreateRequest {
  operation: BatchOperation;
  /** Not kept. At most 120 characters. */
  filename?: string;
  /** Optional row count; a count over the month's remaining records is refused at once (402). */
  rows?: number;
  /** Reserved: accepted, but no notification is sent yet. Poll the batch instead. */
  webhook_url?: string;
}

/* ------------------------------------------------------------------ */
/* Answers                                                             */
/* ------------------------------------------------------------------ */

/** The answer code. Every one of these is an HTTP 200 and counts as one record. */
export type AnswerCode = 'OK' | 'APPROXIMATE' | 'AMBIGUOUS' | 'NO_MATCH' | 'UNSUPPORTED' | 'BAD_ADDRESS';

/**
 * What the point is. Forward, best first: rooftop, address_point, parcel,
 * range, street, zip, city. Reverse: inside_parcel, nearest_address,
 * nearest_street.
 */
export type Accuracy =
  | 'rooftop'
  | 'address_point'
  | 'parcel'
  | 'range'
  | 'street'
  | 'zip'
  | 'city'
  | 'inside_parcel'
  | 'nearest_address'
  | 'nearest_street';

/** The accuracy an AMBIGUOUS candidate would have. */
export type CandidateAccuracy = 'rooftop' | 'address_point' | 'parcel' | 'range';

/** An address as the data holds it (OK, APPROXIMATE) or as the request was read (other codes). */
export interface Address {
  house_number?: string;
  street?: string;
  unit?: string;
  city?: string;
  state?: string;
  zip?: string;
  formatted?: string;
}

/** One difference between the input and the address as the data holds it. */
export interface Correction {
  field: 'street' | 'city' | 'state' | 'zip';
  /** What the caller sent. */
  from: string;
  /** What the data holds. */
  to: string;
}

/** One address that fits an AMBIGUOUS input. It has no point; geocode its candidate_id for one. */
export interface Candidate {
  candidate_id: CandidateId;
  address: Address;
  county_fips: string;
  accuracy: CandidateAccuracy;
}

/**
 * Note codes the API documents. New notes are added as rules are added: treat
 * one you do not know as information.
 */
export const KNOWN_NOTES = [
  // Answers (Answer.notes), in the order the API document lists them.
  'empty',
  'too_long',
  'no_house_number',
  'intersection',
  'po_box',
  'house_range_first_used',
  'hyphenated_house_number',
  'hyphenated_or_range',
  'grid_house_digits',
  'grid_prefix_added',
  'statewide_search',
  'need_zip_city_or_county',
  'fence_widened',
  'county_unknown',
  'county_conflict',
  'zip_city_conflict',
  'state_zip_conflict',
  'state_corrected',
  'state_from_zip',
  'zip_area_search',
  'zip_leading_zero_added',
  'zip_extra_digit_dropped',
  'zip_dropped',
  'zip_corrected',
  'zip_differs',
  'zip_point_far',
  'city_spelling',
  'city_unknown',
  'city_corrected',
  'outside_named_city',
  'unknown_zip',
  'unknown_city',
  'unknown_zip_or_city',
  'street_spelling',
  'street_direction_added',
  'street_direction_dropped',
  'street_direction_moved',
  'street_type_changed',
  'street_text_dropped',
  'street_grid_form',
  'several_streets',
  'several_faults',
  'address_point_ambiguous',
  'parcel_ambiguous',
  'range_ambiguous',
  'range_mixed_parity',
  'range_from_neighbours',
  'range_along_known',
  'range_on_building',
  'range_chain_known',
  'range_gap',
  'range_gap_known',
  'range_extrapolated',
  'house_number_outside_ranges',
  'point_far_from_parcel',
  'several_parcels',
  'parcel_from_same_address',
  'parcel_point_from_building',
  'unit_matched',
  'unit_not_found',
  'same_address_twice',
  'more_candidates',
  'duplicate_candidates',
  'candidate_gone',
  'bad_coordinate',
  'house_number_estimated',
  'house_number_unknown',
  'bad_candidate_id',
  // Parcels (ParcelDetail.notes).
  'parcel_id_shared',
  'buildings_truncated',
] as const;

/** A note code the API documents. `unknown_zip_or_city` is deprecated (kept until at least 2027-06-14). */
export type KnownNote = (typeof KNOWN_NOTES)[number];

/** A note code: one of {@link KnownNote} or a newer one. */
export type Note = KnownNote | (string & {});

/** The answer for one address or one coordinate. */
export interface Answer {
  code: AnswerCode;
  /** Not there with AMBIGUOUS, NO_MATCH, UNSUPPORTED or BAD_ADDRESS. */
  accuracy?: Accuracy;
  lat?: number;
  lon?: number;
  /** How sure the match is: a rank from 0 to 1, not a probability. 0 with AMBIGUOUS and NO_MATCH. */
  confidence: number;
  address?: Address;
  /** With OK and APPROXIMATE: what differs between the input and the data. Not address validation. */
  corrections?: Correction[];
  /** The 5-digit county FIPS code of the answer's point. */
  county_fips?: string;
  /** The parcel that holds the point; the key of {@link MolluskGeocoder.parcel}. */
  parcel_id?: ParcelId;
  mollusk_parcel_id?: MolluskParcelId;
  parcels_parcel_id?: ParcelsParcelId;
  /** Only for some service accounts, beside parcel_id; ignore it if absent. */
  source_id?: SourceId;
  /**
   * The H3 (v4) cell at resolution 15 of `lat` and `lon` as returned: 15 lower-case hex digits. There whenever
   * `lat` and `lon` are; coarser cells follow from it with any H3 library (`cellToParent`).
   */
  h3?: string;
  /** Reverse only: distance from the given point, in metres. */
  distance_m?: number;
  /** How far apart the places with this address are, when there are several, in metres. */
  spread_m?: number;
  /** Only with AMBIGUOUS: up to 10 addresses that fit. */
  candidates?: Candidate[];
  notes?: Note[];
}

/** The answer of a single forward or reverse call. */
export interface GeocodeResponse {
  request_id: string;
  result: Answer;
  /** The data that answered, such as `2026m12d`. */
  data_version: string;
  code_version: string;
  attribution: Attribution;
}

/** A single reverse call answers in the same form as a forward call. */
export type ReverseResponse = GeocodeResponse;

/** Codes of a bulk item that was not answered (and not counted). */
export type BulkItemErrorCode = 'bad_request' | 'not_answered' | 'internal';

/** A bulk item that was answered: the fields of {@link Answer} inline. */
export interface BulkItemAnswer extends Answer {
  /** The item's place in the request, from 0. */
  index: number;
  id?: BulkId;
  error?: never;
}

/** A bulk item that was not answered and is not counted. */
export interface BulkItemError {
  index: number;
  id?: BulkId;
  error: {
    code: BulkItemErrorCode;
    message: string;
  };
  code?: never;
}

/** One result of a bulk call; check `'error' in item` (or {@link isBulkError}). */
export type BulkItem = BulkItemAnswer | BulkItemError;

/** The answer of a bulk call: one result for each item, in the order sent. */
export interface BulkResponse {
  request_id: string;
  results: BulkItem[];
  data_version: string;
  code_version: string;
  attribution: Attribution;
}

/** True when a bulk item was not answered. */
export function isBulkError(item: BulkItem): item is BulkItemError {
  return item.error !== undefined;
}

/* ------------------------------------------------------------------ */
/* Parcels                                                             */
/* ------------------------------------------------------------------ */

/** A GeoJSON polygon, WGS 84, longitude first. */
export interface Polygon {
  type: 'Polygon';
  coordinates: number[][][];
}

/** One building outline on a parcel. */
export interface Building {
  /** True for at most one building of the parcel. */
  rooftop: boolean;
  geometry: Polygon;
  area_m2: number;
  height_m: number | null;
  /** The footprint data's own value for the outline. */
  confidence: number | null;
}

/** The boundary and the buildings of one parcel. */
export interface ParcelDetail {
  parcel_id: ParcelId;
  mollusk_parcel_id?: MolluskParcelId;
  parcels_parcel_id?: ParcelsParcelId;
  /** Only for some service accounts; ignore it if absent. */
  source_id?: SourceId;
  county_fips: string;
  /** The boundary was simplified by up to this many metres. Not a survey. */
  tolerance_m?: number;
  /** Set when there is no geometry because of the boundary's licence. */
  withheld?: 'licence';
  geometry?: Polygon;
  /** Largest first, at most 100. */
  buildings: Building[];
  buildings_withheld?: 'licence';
  notes?: Note[];
}

/** The answer of `GET /v1/parcels/{parcel_id}`. */
export interface ParcelResponse {
  request_id: string;
  parcel: ParcelDetail;
  data_version: string;
  code_version: string;
  attribution: Attribution;
}

/* ------------------------------------------------------------------ */
/* Batches                                                             */
/* ------------------------------------------------------------------ */

/** A batch's state. succeeded, failed, cancelled and expired are final. */
export type BatchState =
  | 'waiting_for_upload'
  | 'checking'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelling'
  | 'cancelled'
  | 'expired';

/** The final batch states. */
export const FINAL_BATCH_STATES: readonly BatchState[] = ['succeeded', 'failed', 'cancelled', 'expired'];

/** A batch file job. */
export interface Batch {
  batch_id: string;
  operation: BatchOperation;
  state: BatchState;
  created: string;
  started?: string;
  finished?: string;
  /** 24 hours after start. */
  deadline?: string;
  /** Finished after its deadline: results are delivered and no rows are counted. */
  late?: boolean;
  rows?: number;
  rows_done?: number;
  /** Rows by answer code. */
  codes?: Record<string, number>;
  data_version?: string;
  /** Why a batch failed. */
  error?: string;
  /** When you had the input and results deleted. */
  files_deleted?: string;
  /** Only in the answer to create: a resumable upload session; PUT the whole CSV here, without a key. */
  upload_url?: string;
  /** Only in the answer to create. */
  upload_expires?: string;
}

/** One page of batches, newest first. */
export interface BatchList {
  batches: Batch[];
  /** There when more batches follow. */
  next_cursor?: string;
}

/** The download link of a succeeded batch's result file. */
export interface BatchResults {
  /** Signed, valid one hour. */
  download_url: string;
  expires: string;
  /** SHA-256 of the result file, hex. Left out when none is recorded. */
  sha256?: string;
  rows: number;
}

/* ------------------------------------------------------------------ */
/* Account and service                                                 */
/* ------------------------------------------------------------------ */

/** Records used this month. */
export interface Usage {
  plan: string;
  records_used: number;
  records_limit: number;
  records_remaining: number;
  /** When the month's count starts again. */
  resets: string;
  note?: string;
}

/** One paid plan of the price list. */
export interface Plan {
  id: string;
  records_per_month: number;
  monthly_usd: number;
  annual_usd: number;
}

/** The price list. */
export interface PriceList {
  price_list_id: string;
  currency: 'USD';
  billing: string;
  record: string;
  free: {
    id: 'free';
    records_per_month: number;
    rate_per_second: number;
    max_batch_rows: number;
    card_required: boolean;
  };
  plans: Plan[];
  plan_defaults: {
    rate_per_second: number;
    max_batch_rows: number;
    free_records_stack: boolean;
    rate_note: string;
  };
  overage: {
    default: 'stop';
    choices: 'stop'[];
    at_the_limit: string;
  };
}

/** The code and data versions. */
export interface Version {
  code_version: string;
  data_version: string;
  /** The build date of the data, such as `2026-12-12`. */
  data_built: string;
  region: string;
  attribution: Attribution;
}
