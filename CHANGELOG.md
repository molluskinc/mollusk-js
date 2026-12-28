# Changelog

All notable changes to this package are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `h3` on `Answer` (forward, candidate and reverse answers, and bulk items, with a point): the H3 v4
  resolution-15 cell as 15 lower-case hex digits; absent without a point.

## [0.1.0] - 2026-12-16

First version, covering every operation of the Mollusk Geocoder API v1. Published as `@mollusk-inc/geocoder`.

### Added

- `MolluskGeocoder` client: `geocode`, `reverse` (POST by default, GET on request), `geocodeBulk`, `reverseBulk`
  (up to 1,000 items), `parcel`, `usage`, `plans`, `version`.
- `batches`: `create`, `upload`, `start`, `get`, `list`, `listAll`, `waitUntilDone`, `results`, `download`,
  `cancel`, `deleteFiles`.
- Full TypeScript types for every request and answer, checked against the API's OpenAPI document
  (including `source_id`, the `test_key_not_allowed` error code and the full list of note codes in `KNOWN_NOTES`).
- Typed errors by status (`RateLimitError`, `PaymentRequiredError`, ...) with the stable `code` and `requestId`.
- Retries with exponential backoff on 429 and 5xx, honouring `Retry-After`; per-attempt timeouts; `AbortSignal`.
- `.withMeta()` on every call for the request id, rate-limit and quota headers.
- API key from the `apiKey` option or `MOLLUSK_API_KEY`; refuses to run with a key in a browser.
- ESM and CommonJS builds with type declarations; no runtime dependencies; Node 18+, Deno, Bun and edge runtimes.

[Unreleased]: https://github.com/molluskinc/mollusk-js/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/molluskinc/mollusk-js/releases/tag/v0.1.0
