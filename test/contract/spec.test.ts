/**
 * Runtime contract tests against the vendored OpenAPI document
 * (openapi/openapi.yaml; refresh with `npm run openapi:refresh`).
 *
 * - every operation in the document has a client method, which calls the
 *   right method and path;
 * - every mock answer the tests use validates against the document's schema;
 * - the document's own response examples validate against its schemas;
 * - the error codes and note codes the client knows match the document.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { KNOWN_ERROR_CODES, KNOWN_NOTES, MolluskGeocoder } from '../../src/index.js';
import * as fx from '../fixtures/index.js';
import { json, mockFetch } from '../helpers/mock-fetch.js';

interface Operation {
  operationId: string;
  responses: Record<string, { content?: Record<string, { schema?: unknown; examples?: Record<string, { value: unknown }> }> }>;
}
type Spec = {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, { properties?: Record<string, { description?: string }> }> };
};

const specPath = fileURLToPath(new URL('../../openapi/openapi.yaml', import.meta.url));
const spec = parse(readFileSync(specPath, 'utf8'), { merge: true, maxAliasCount: -1 }) as Spec;

const HTTP_METHODS = ['get', 'post', 'put', 'delete', 'patch'];
const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([m]) => HTTP_METHODS.includes(m))
    .map(([method, op]) => ({ path, method: method.toUpperCase(), op })),
);

const any = json({});
type Call = (c: MolluskGeocoder) => PromiseLike<unknown>;

/** How the client calls each operation of the document. A new operation fails the coverage test until it is added here. */
const COVERAGE: Record<string, { call: Call; path: string }> = {
  geocodeGet: { call: (c) => c.geocode('x', { method: 'GET' }), path: '/v1/geocode' },
  geocodePost: { call: (c) => c.geocode('x'), path: '/v1/geocode' },
  reverseGet: { call: (c) => c.reverse({ lat: 1, lon: 2 }, { method: 'GET' }), path: '/v1/reverse' },
  reversePost: { call: (c) => c.reverse({ lat: 1, lon: 2 }), path: '/v1/reverse' },
  geocodeBulk: { call: (c) => c.geocodeBulk(['x']), path: '/v1/geocode/bulk' },
  reverseBulk: { call: (c) => c.reverseBulk([{ lat: 1, lon: 2 }]), path: '/v1/reverse/bulk' },
  getParcel: { call: (c) => c.parcel('99001.12-0034'), path: '/v1/parcels/99001.12-0034' },
  createBatch: { call: (c) => c.batches.create({ operation: 'geocode' }), path: '/v1/batches' },
  listBatches: { call: (c) => c.batches.list(), path: '/v1/batches' },
  getBatch: { call: (c) => c.batches.get('b1'), path: '/v1/batches/b1' },
  deleteBatchFiles: { call: (c) => c.batches.deleteFiles('b1'), path: '/v1/batches/b1' },
  startBatch: { call: (c) => c.batches.start('b1'), path: '/v1/batches/b1/start' },
  cancelBatch: { call: (c) => c.batches.cancel('b1'), path: '/v1/batches/b1/cancel' },
  batchResults: { call: (c) => c.batches.results('b1'), path: '/v1/batches/b1/results' },
  usage: { call: (c) => c.usage(), path: '/v1/usage' },
  plans: { call: (c) => c.plans(), path: '/v1/plans' },
  version: { call: (c) => c.version(), path: '/v1/version' },
};

describe('coverage of the OpenAPI document', () => {
  it('has a client method for every operation, and no extra', () => {
    expect(Object.keys(COVERAGE).sort()).toEqual(operations.map((o) => o.op.operationId).sort());
  });

  for (const { path, method, op } of operations) {
    it(`${op.operationId}: ${method} ${path}`, async () => {
      const entry = COVERAGE[op.operationId];
      expect(entry, `no client method for ${op.operationId}`).toBeDefined();
      const f = mockFetch(any.clone());
      await entry!.call(new MolluskGeocoder({ apiKey: 'mgk_test_contract', fetch: f, maxRetries: 0 }));
      expect(f.calls).toHaveLength(1);
      expect(f.calls[0]!.method).toBe(method);
      const template = new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}$`);
      expect(f.calls[0]!.url.pathname).toMatch(template);
      expect(f.calls[0]!.url.pathname).toBe(entry!.path);
    });
  }
});

describe('schemas', () => {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(spec as object, 'spec');
  const validate = (ref: string, value: unknown): string[] => {
    const v = ajv.getSchema(`spec${ref}`);
    if (!v) throw new Error(`no schema at ${ref}`);
    return v(value) ? [] : (v.errors ?? []).map((e) => `${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`);
  };

  for (const { name, ref, value } of fx.FIXTURE_SCHEMAS) {
    it(`mock ${name} matches ${decodeURIComponent(ref)}`, () => {
      expect(validate(ref, JSON.parse(JSON.stringify(value)))).toEqual([]);
    });
  }

  it('rejects a mock that breaks the document (the validator is live)', () => {
    const bad = { ...fx.geocodeOk, result: { ...fx.geocodeOk.result, code: 'MAYBE', extra: 1 } };
    expect(validate('#/components/schemas/GeocodeResponse', bad).length).toBeGreaterThan(0);
  });

  const examples = operations.flatMap(({ path, method, op }) =>
    Object.entries(op.responses).flatMap(([status, res]) => {
      const media = res.content?.['application/json'];
      return Object.entries(media?.examples ?? {}).map(([exName, ex]) => ({ path, method, status, exName, ex, media }));
    }),
  );
  it('the document has response examples to check', () => {
    expect(examples.length).toBeGreaterThan(0);
  });
  for (const { path, method, status, exName, ex } of examples) {
    it(`document example ${method} ${path} ${status} "${exName}" matches its schema`, () => {
      const p = path.replace(/~/g, '~0').replace(/\//g, '~1').replace(/{/g, '%7B').replace(/}/g, '%7D');
      const ref = `#/paths/${p}/${method.toLowerCase()}/responses/${status}/content/application~1json/schema`;
      expect(validate(ref, ex.value)).toEqual([]);
    });
  }
});

describe('codes', () => {
  it('KNOWN_ERROR_CODES are exactly the codes Error.code lists', () => {
    const desc = (spec.components.schemas.Error as unknown as {
      properties: { error: { properties: { code: { description: string } } } };
    }).properties.error.properties.code.description;
    const listed = desc
      .replace(/^Stable;[^-]*-/s, '')
      .replace(/Treat a code.*$/s, '')
      .replace(/\(with an Allow header\)/g, '')
      .match(/\b[a-z]+(?:_[a-z]+)*\b/g)!;
    expect([...KNOWN_ERROR_CODES].sort()).toEqual([...new Set(listed)].sort());
  });

  it('KNOWN_NOTES are exactly the notes the document lists for answers and parcels', () => {
    const answer = spec.components.schemas.Answer!.properties!.notes!.description!;
    const list = answer.split('Every note given today:')[1]!.replace(/\([^)]*\)/g, '');
    const answerNotes = [...list.matchAll(/ - ([^.]+)\./g)].flatMap((m) => m[1]!.split(',').map((n) => n.trim()));
    expect(answerNotes.length).toBeGreaterThan(50);
    for (const n of answerNotes) expect(n).toMatch(/^[a-z0-9_]+$/);
    const parcel = (spec.components.schemas.ParcelDetail!.properties!.notes as { description: string }).description;
    const parcelNotes = [...parcel.matchAll(/\b([a-z0-9]+_[a-z0-9_]+)\b/g)].map((m) => m[1]!);
    expect([...KNOWN_NOTES].sort()).toEqual([...new Set([...answerNotes, ...parcelNotes])].sort());
  });

  it('every note named anywhere in the document is known', () => {
    const named = new Set<string>();
    for (const m of JSON.stringify(spec).matchAll(/\bnotes? ([a-z0-9]+(?:_[a-z0-9]+)+)/g)) named.add(m[1]!);
    expect([...named].filter((n) => !(KNOWN_NOTES as readonly string[]).includes(n))).toEqual([]);
  });
});
