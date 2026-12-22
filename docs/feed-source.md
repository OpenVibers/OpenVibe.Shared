# feed-source: a site's public list for the one feed

`openvibe-shared/feed-source` serves `GET /api/v1/feed/public?limit=1..100` from one function a site writes, `list({ limit })`.
Network reads every site's list the same way and keeps the one feed in step with it.

```js
const { createFeedSource, FEED_PATH } = require('openvibe-shared/feed-source');
app.get(FEED_PATH, createFeedSource({
    site: 'tools', siteName: 'Tools', origin: 'https://openvibe.tools',
    list: async ({ limit }) => db.newestPublicTools(limit),
}));
```

## What list() gives

- A bare array of rows (legacy, what every site writes today). It says nothing about what is missing.
- Or `{ items, complete?, more? }`. `complete: true` is the site's own claim that `items` holds every public thing it
  has, not just the newest ones its query found. `more: true` (or no `complete: true`) says there is more.

## The answer

`{ site, site_name, items, coverage, complete?, generated_at }`

- `items`: the newest public things, newest first, at most `limit`. A malformed row (no https address on the site, no
  title, no time, a bad id or type) is left out, so one bad row never breaks the list.
- Twins: one thing is one `type:id`. When a twin is marked private the thing is withheld, whichever copy comes first.
  Otherwise the first copy is served.
- `coverage` says what the answer can prove. A short list never proves it is whole, because a site's query may filter
  (by time, by state, by a page size of its own):

| coverage    | when                                                                                     |
|-------------|------------------------------------------------------------------------------------------|
| `legacy`    | `list()` gave a bare array                                                               |
| `continued` | `{ items }` without `complete: true`, with `more: true`, or with as many rows as the limit  |
| `malformed` | a row was dropped as unreadable, or two twins disagree: the list may hide a public thing |
| `complete`  | the site said `complete: true`, gave fewer rows than the limit, and every row was read whole |

- `complete: true` is in the answer only when `coverage` is `complete`. An empty list is truly empty only so: an empty
  bare array is `legacy`.
- Unavailable is not a list: a failing `list()`, or one that gives neither an array nor `{ items: [] }`, answers 503
  `feed.unavailable` with `no-store`.

## Removals

Network may remove what a list no longer holds only on verified complete coverage (`complete: true`). On `legacy`,
`continued` or `malformed` it removes nothing a list could have hidden: losing a public row is worse than keeping a
removed one a little longer.

Nothing sends `complete` until a site's `list()` claims it, so this release changes no site's feed. A site adopts the
claim in its own reviewed change, and only once Network's reader takes removals from `complete` alone and keeps every
row on any other coverage.

## Caching and state

- Public, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=60`, and an ETag (304 on `If-None-Match`).
  The ETag covers `coverage` and the flag: the same items, whole or not, are two different answers.
- Stateless for GET and HEAD: the handler reads no session or cookie and never answers `Set-Cookie`, even when session
  middleware runs in front of it.
- A failing `list()` answers 503 with `no-store`, never an empty list that looks real.
