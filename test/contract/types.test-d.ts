/**
 * Type-level contract: the client's hand-written types against the types
 * generated from the vendored OpenAPI document (openapi.gen.ts, made by
 * `npm run openapi:generate`). Checked by `vitest` (typecheck) and `tsc`.
 *
 * Responses: what the document allows must fit the client's type, and the
 * other way round, with the same field names (so a field the API adds fails
 * here until the client has it). Requests: whatever the client sends must be
 * valid for the document.
 */
import { describe, expectTypeOf, it } from 'vitest';
import type * as M from '../../src/index.js';
import type { KnownErrorCode } from '../../src/index.js';
import type { components, operations } from './openapi.gen.js';

type S = components['schemas'];
type Json<O extends keyof operations, C extends keyof operations[O]['responses']> =
  operations[O]['responses'][C] extends { content: { 'application/json': infer T } } ? T : never;

/** Same field names, and each assignable to the other. */
function same<A, B>(_check: [keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? (A extends B ? (B extends A ? true : 'B not assignable to A') : 'A not assignable to B') : 'B has more keys') : 'A has more keys'): void {}

describe('response types match the document', () => {
  it('answers', () => {
    same<M.Answer, S['Answer']>(true);
    same<M.Address, S['Address']>(true);
    same<M.Correction, S['Correction']>(true);
    same<M.Candidate, S['Candidate']>(true);
    same<M.GeocodeResponse, S['GeocodeResponse']>(true);
    same<M.BulkResponse['data_version'], S['BulkResponse']['data_version']>(true);
    expectTypeOf<keyof M.BulkResponse>().toEqualTypeOf<keyof S['BulkResponse']>();
    same<M.Attribution, S['Attribution']>(true);
    expectTypeOf<M.BulkId>().toEqualTypeOf<S['BulkId']>();
  });

  it('bulk items', () => {
    // The generated BulkItem cannot express the document's oneOf; check the parts.
    expectTypeOf<M.BulkItemError['error']>().toEqualTypeOf<NonNullable<S['BulkItem']['error']>>();
    expectTypeOf<M.BulkItemAnswer['index']>().toEqualTypeOf<S['BulkItem']['index']>();
    expectTypeOf<Omit<M.BulkItemAnswer, 'index' | 'id' | 'error'>>().toEqualTypeOf<Omit<M.Answer, never>>();
    expectTypeOf<M.BulkItem>().toMatchTypeOf<{ index: number; id?: M.BulkId }>();
  });

  it('parcels', () => {
    same<M.Polygon, S['Polygon']>(true);
    same<M.Building, S['Building']>(true);
    same<M.ParcelDetail, S['ParcelDetail']>(true);
    same<M.ParcelResponse, S['ParcelResponse']>(true);
  });

  it('batches', () => {
    same<M.Batch, S['Batch']>(true);
    same<M.BatchList, Json<'listBatches', 200>>(true);
    same<M.BatchResults, Json<'batchResults', 200>>(true);
    expectTypeOf<M.BatchState>().toEqualTypeOf<S['Batch']['state']>();
  });

  it('account and service', () => {
    same<M.Usage, S['Usage']>(true);
    same<M.PriceList, S['PriceList']>(true);
    same<M.Version, Json<'version', 200>>(true);
  });

  it('enums are the same sets', () => {
    expectTypeOf<M.AnswerCode>().toEqualTypeOf<S['Answer']['code']>();
    expectTypeOf<M.Accuracy>().toEqualTypeOf<NonNullable<S['Answer']['accuracy']>>();
    expectTypeOf<M.CandidateAccuracy>().toEqualTypeOf<S['Candidate']['accuracy']>();
    expectTypeOf<M.BulkItemErrorCode>().toEqualTypeOf<NonNullable<S['BulkItem']['error']>['code']>();
    expectTypeOf<M.BatchOperation>().toEqualTypeOf<S['BatchCreate']['operation']>();
  });

  it('every documented operation answers with the client type', () => {
    expectTypeOf<Json<'geocodeGet', 200>>().toEqualTypeOf<S['GeocodeResponse']>();
    expectTypeOf<Json<'reversePost', 200>>().toEqualTypeOf<S['GeocodeResponse']>();
    expectTypeOf<Json<'geocodeBulk', 200>>().toEqualTypeOf<S['BulkResponse']>();
    expectTypeOf<Json<'reverseBulk', 200>>().toEqualTypeOf<S['BulkResponse']>();
    expectTypeOf<Json<'getParcel', 200>>().toEqualTypeOf<S['ParcelResponse']>();
    expectTypeOf<Json<'createBatch', 201>>().toEqualTypeOf<S['Batch']>();
    expectTypeOf<Json<'startBatch', 202>>().toEqualTypeOf<S['Batch']>();
    expectTypeOf<Json<'usage', 200>>().toEqualTypeOf<S['Usage']>();
    expectTypeOf<Json<'plans', 200>>().toEqualTypeOf<S['PriceList']>();
    expectTypeOf<Json<'getParcel', 404>>().toEqualTypeOf<S['Error']>();
  });

  it('error codes', () => {
    expectTypeOf<S['Error']['error']['code']>().toEqualTypeOf<string>();
    expectTypeOf<KnownErrorCode>().toMatchTypeOf<string>();
  });
});

describe('request types are valid for the document', () => {
  it('requests', () => {
    // The generated GeocodeRequest is `unknown` (its anyOf/not cannot be expressed); its fields are the bulk item's without id.
    expectTypeOf<M.GeocodeRequest>().toMatchTypeOf<Omit<S['BulkGeocodeRequest']['addresses'][number], 'id'>>();
    expectTypeOf<keyof M.GeocodeRequest>().toEqualTypeOf<Exclude<keyof S['BulkGeocodeRequest']['addresses'][number], 'id'>>();
    expectTypeOf<M.ReverseRequest>().toMatchTypeOf<S['ReverseRequest']>();
    expectTypeOf<keyof M.ReverseRequest>().toEqualTypeOf<keyof S['ReverseRequest']>();
    expectTypeOf<M.BulkGeocodeRequest>().toMatchTypeOf<S['BulkGeocodeRequest']>();
    expectTypeOf<keyof M.BulkGeocodeItem>().toEqualTypeOf<keyof S['BulkGeocodeRequest']['addresses'][number]>();
    expectTypeOf<M.BulkReverseRequest>().toMatchTypeOf<S['BulkReverseRequest']>();
    expectTypeOf<keyof M.BulkReversePoint>().toEqualTypeOf<keyof S['BulkReverseRequest']['points'][number]>();
    expectTypeOf<keyof M.BulkReverseRequest>().toEqualTypeOf<keyof S['BulkReverseRequest']>();
    same<M.BatchCreateRequest, S['BatchCreate']>(true);
  });
});
