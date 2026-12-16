#!/usr/bin/env node
/**
 * Refreshes the vendored OpenAPI document and the types generated from it.
 *
 *   npm run openapi:refresh               # download, write openapi/openapi.yaml, regenerate types
 *   npm run openapi:refresh -- --from FILE  # take a local copy instead of downloading
 *   npm run openapi:check                 # exit 1 if the live document differs from the vendored one
 *   node scripts/refresh-openapi.mjs --check-generated  # exit 1 if openapi.gen.ts is stale
 *
 * The source URL is MOLLUSK_OPENAPI_URL or https://geocoder.mollusk.io/openapi.yaml.
 * After a refresh, run `npm test`: the contract tests say what the client must change.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vendored = join(root, 'openapi', 'openapi.yaml');
const generated = join(root, 'test', 'contract', 'openapi.gen.ts');
const url = process.env.MOLLUSK_OPENAPI_URL ?? 'https://geocoder.mollusk.io/openapi.yaml';
const args = process.argv.slice(2);

function generate(input, output) {
  const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'openapi-typescript.cmd' : 'openapi-typescript');
  execFileSync(bin, [input, '--default-non-nullable=false', '-o', output], { stdio: ['ignore', 'ignore', 'inherit'] });
}

async function fetchSpec() {
  const from = args.indexOf('--from');
  if (from !== -1) return readFileSync(args[from + 1], 'utf8');
  const res = await fetch(url, { headers: { Accept: 'application/yaml, text/yaml, */*' } });
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (!/^openapi:\s*3\./m.test(text)) throw new Error(`${url} did not return an OpenAPI 3 document`);
  return text;
}

if (args.includes('--check-generated')) {
  const dir = mkdtempSync(join(tmpdir(), 'mollusk-openapi-'));
  try {
    const out = join(dir, 'openapi.gen.ts');
    generate(vendored, out);
    if (readFileSync(out, 'utf8') !== readFileSync(generated, 'utf8')) {
      console.error('test/contract/openapi.gen.ts is stale: run npm run openapi:generate');
      process.exit(1);
    }
    console.log('openapi.gen.ts matches openapi/openapi.yaml');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (args.includes('--check')) {
  const live = await fetchSpec();
  if (live !== readFileSync(vendored, 'utf8')) {
    console.error(`openapi/openapi.yaml differs from ${url}: run npm run openapi:refresh, then npm test`);
    process.exit(1);
  }
  console.log(`openapi/openapi.yaml matches ${url}`);
} else {
  const text = await fetchSpec();
  const before = readFileSync(vendored, 'utf8');
  writeFileSync(vendored, text);
  generate(vendored, generated);
  console.log(text === before ? 'No change.' : 'openapi/openapi.yaml updated; types regenerated. Now run npm test.');
}
