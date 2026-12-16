#!/usr/bin/env node
/** Loads the built package both ways (ESM and CommonJS) and makes one mocked call. No network. */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esm = await import('@mollusk-inc/geocoder');
const cjs = require('@mollusk-inc/geocoder');

for (const [name, mod] of [['esm', esm], ['cjs', cjs]]) {
  for (const key of ['MolluskGeocoder', 'APIError', 'RateLimitError', 'isBulkError', 'VERSION', 'KNOWN_ERROR_CODES']) {
    if (mod[key] === undefined) throw new Error(`${name}: missing export ${key}`);
  }
  const fetch = async () =>
    new Response(JSON.stringify({ code_version: '0', data_version: '0', data_built: '0', region: 'x', attribution: ['a'] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const v = await new mod.MolluskGeocoder({ fetch }).version();
  if (v.region !== 'x') throw new Error(`${name}: bad answer`);
  console.log(`${name}: ok (${mod.VERSION})`);
}
