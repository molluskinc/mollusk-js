# Releasing @mollusk-inc/geocoder

Releases are published to npm by `.github/workflows/release.yml` when a GitHub release is published. The workflow
runs typecheck, lint, tests, build and the smoke test, then `npm publish --provenance --access public`.

It refuses to run while `package.json` has `"private": true`, and when the release tag is not `v` + the
`package.json` version.

## One-time setup (owner)

### 1. On npmjs.com

The `mollusk-inc` organization already exists.

**Preferred: trusted publishing (OIDC).** No long-lived token is stored anywhere. Each publish carries a provenance
statement that links the package to this repository and workflow run.

1. Open the package's settings: npmjs.com → `@mollusk-inc/geocoder` → Settings → **Trusted Publisher** →
   **GitHub Actions**, and enter exactly:
   - Organization or user: `molluskinc`
   - Repository: `mollusk-js`
   - Workflow filename: `release.yml`
   - Environment: `npm`
2. Optional, recommended once this works: in the same settings, under **Publishing access**, choose
   "Require two-factor authentication and disallow tokens", so only the trusted workflow can publish.

**If npmjs.com does not offer the Trusted Publisher settings yet** (a package that has never been published may
not have a settings page), do the first publish with a token, then switch:

1. npmjs.com → your avatar → Access Tokens → Generate New Token → **Granular Access Token**: permission
   **Read and write**, scope **only** the `@mollusk-inc` organization's packages (or `@mollusk-inc/geocoder`),
   short expiry (7 days), and allow it to bypass 2FA for publishing.
2. Store it as the GitHub secret `NPM_TOKEN` (step 2 below).
3. Make the first release (see "Each release").
4. Set up the trusted publisher as described above, then **delete the `NPM_TOKEN` secret and revoke the token**.

### 2. On GitHub (molluskinc/mollusk-js)

1. Settings → Environments → **New environment** `npm`. Optionally add yourself as a required reviewer, so every
   publish waits for your approval.
2. Only for the token route: Settings → Secrets and variables → Actions → in the `npm` environment, add the secret
   `NPM_TOKEN`.
3. Provenance needs a public repository: npm rejects provenance from a private one. Make the repository public
   before the first release.

### 3. In this repository

Remove `"private": true` from `package.json` in a pull request. That is the owner's go-ahead to publish; the
release workflow refuses to run until it is gone.

## Each release

1. In a pull request: bump `version` in `package.json` and `src/version.ts` (a test keeps them equal), and move the
   `[Unreleased]` notes in `CHANGELOG.md` under the new version with today's date. Merge when CI is green.
2. On GitHub: Releases → Draft a new release → tag `v<version>` (for example `v0.1.0`) on `main`, title the same,
   notes from the CHANGELOG → **Publish release**.
3. Watch the Release workflow. When it is green, check https://www.npmjs.com/package/@mollusk-inc/geocoder shows
   the version with a provenance badge.

A failed publish can be re-run from the Actions tab. A published version cannot be replaced: fix forward with a
new patch version.
