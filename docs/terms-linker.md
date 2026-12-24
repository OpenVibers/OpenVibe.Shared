# Server-side registry terms linker

One server-side reader and link pass for every OpenVibe site's prose: `openvibe-shared/ov-terms-linker`.
It reads OpenVibe.Network's public term registry (`GET /api/v1/terms`) and applies the shared
`ov-terms` matcher to a safe HTML fragment. Sites no longer copy their own `server/terms-linker.js`.

```js
const { createLinker } = require('openvibe-shared/ov-terms-linker');
const terms = createLinker({
    url: config.networkInternalUrl || config.networkUrl, // base URL or the full /api/v1/terms URL
    site: 'live',
    fetch: fetchImpl,           // optional; defaults to globalThis.fetch
    log: console,               // optional warn logger
    drill: config.drill,        // true/function: never fetch
});

const { html, mentions } = terms.link(pageHtml, {
    self: '/live',              // the page's own subject id/url(s), never linked
    optOut: post.autolink === false,
    noindex: page.noindex,
    public: page.visibility === 'public',
    short: message.short,       // at most one link in a short message
});
res.send(html);
const jsonLd = terms.jsonLd(mentions);       // schema.org DefinedTerm entries
const cacheKey = terms.version();            // registry version for page cache keys
```

`link` is synchronous and never waits on the network. The first eligible call starts one bounded
background refresh (single flight, ETag/If-None-Match, 5 s timeout by default, 2 MiB body cap read from the
body stream — a web `ReadableStream` or an async-iterable Node stream — 30 s retry floor after a failure). A 304, 5xx, bad JSON/document, partial/count-mismatched reply (the document's
`count` must match `terms.length`; only an explicit `count: 0` empty list is accepted as empty, so a non-empty
list in which no term is linkable — say every url `http:` or `javascript:` — is refused) or timeout
keeps the last good compiled matcher, releases the rejected response body, and leaves it untouched; an
unchanged 200 document reuses the matcher. `version()` names the accepted content for page-cache keys and
changes whenever accepted terms change, even under the same or absent registry version/ETag; the same
accepted terms written out differently (whitespace, key order, a dropped invalid term) keep the key. Call
`refresh()` for an explicit (test/manual) refresh and `close()` on shutdown to abort any in-flight request
and stop future reads.

`link(html, options)` returns the input unchanged (`mentions: []`) for an opted-out, non-public or
noindex page without fetching the registry. Otherwise `ov-terms`' rules decide where a term links
(first mention per section, density, authored links/quotes/code/headings/`data-ov-noterms`/`self`
skipped), and this module additionally preserves raw URLs, bare host paths, root-relative links,
`#` tokens and `@handles` byte-for-byte while keeping sentence punctuation visible to the matcher so no
unintended autolinks appear. Two plain words around one slash (`Connect/Wiki`, `and/or`) and an unknown
`word:word` are prose and keep their links; a lowercase directory before a name (`docs/Connect`) and known
opaque schemes (`mailto:`, `tel:`, `urn:` …) stay protected. Input over 500,000 characters (`ov-terms`' own
bound) and a fragment with an unterminated tag or comment come back unchanged, and masking is linear in the
input, so a long unbroken run of text cannot stall a render. `short: true` caps the whole fragment at one link. Invalid registry terms
are skipped individually and a non-HTTPS `sameAs` is dropped from JSON-LD. `drill` disables all
registry reads.
