# Content-addressed assets, minifying and clearing dead files

OpenVibe.Shared serves browser files with a **content hash in the FILENAME** — `/shared/navbar.<12-hex>.js`,
`/shared/showcase.<12-hex>.css`, `/shared/ov-brand.<12-hex>.woff2` — not behind `?v=<hash>`. `serve.url()` and the
asset helpers (`assets.url()`, `social.url()`, `appIcons.url()`, `appIcon.faviconUrl()`) emit that hashed name, and
`serve.manifest()` maps every logical name to its current hashed filename. A changed file gets a new URL; an unchanged
file keeps its cache.

- **Immutable only for the current hash.** A request naming the current hash is `public, max-age=31536000, immutable`
  at the browser and CDN. A wrong hash, a bare name or a legacy `?v=` alias is short-lived and never immutable, so an old
  query URL can never pin the wrong bytes. The `?v=` alias is kept for one release as a compatibility alias and then
  removed.
- **Strict names.** Fractions, spaces and uppercase are out: every asset path segment is lowercase `[a-z0-9._-]` and every
  content-addressed filename carries a 12-hex hash segment. `node scripts/check-asset-names.js` (also an npm script,
  `check:asset-names`) runs in CI and fails on a bad file or generated URL.
- **Minifying.** JS and CSS are minified at serve time (`openvibe-shared/minify`: terser and clean-css level 1). The
  minified body is used only when it is smaller than raw; minifier failure falls back to raw bytes, never a 500. Bodies
  are cached by content hash, so the work happens once per release/file. Production serves no source maps.
- **Dead-asset clean-up.** `serve.handler({ manifest })` accepts a manifest (or a `Set`/array of logical or hashed names)
  and answers 404 for anything not listed. `node scripts/asset-manifest.js --root <site-dir>` scans a site's files for
  references to the `openvibe-shared/files` names and outputs the manifest mapping only those logical names to their
  hashed filenames; unreferenced (dead) files are no longer served.

## Cloudflare zone runbook: Ignore Query String (after the hashed-name rollout)

Only enable this per zone **after** the site is serving hashed filenames in its HTML/twins and its lazy script/style URLs.
Ignoring query strings while `?v=` is still the address collapses distinct releases onto one cache key and serves stale
bytes. Roll one zone at a time:

1. Confirm the site's generated URLs are hashed filenames (`/shared/navbar.<12hex>.js`, not `?v=`), and run its asset
   cache tests. Confirm origin headers: current hashed URL → `Cache-Control: public, max-age=31536000, immutable`
   (`CDN-Cache-Control: immutable` on Live), bare/old URL → short/no-cache.
2. Cloudflare dashboard → the zone → **Caching → Cache Rules**: add a rule for the hashed asset paths (`/js/*`,
   `/css/*`, `/shared/*`, static media) with Edge TTL 1 year, Browser TTL respect origin, and Cache Level /
   **Cache Key → Query String: Ignore query string** on the zone (or scoped to those prefixes first). Purge only by the
   hashed manifest on deploy, never wildcard-purge `?v=` URLs.
3. Byte-compare the zone: fetch a current hashed asset and a bare/old URL (`assets.hashOf` bytes vs response body), and
   check `curl -sI` headers; confirm both the hashed URL and the one-release `?v=` alias return identical current bytes
   and the old hash is never immutable. Re-run the site's tests and the estate checker.
4. If a zone still has a service emitting `?v=`, do not enable Ignore Query String there; wait for that service's
   hashed-name release and repeat from step 1.
