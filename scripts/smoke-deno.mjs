// Deno and Bun smoke test of the built ESM file. No network: a mocked fetch.
import { MolluskGeocoder, VERSION } from '../dist/index.js';

const fetch = async () =>
  new Response(JSON.stringify({ code_version: '0', data_version: '0', data_built: '0', region: 'x', attribution: ['a'] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
const v = await new MolluskGeocoder({ fetch }).version();
if (v.region !== 'x') throw new Error('bad answer');
console.log(`ok (${VERSION})`);
