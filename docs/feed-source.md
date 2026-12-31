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
- Or `{ items, complete?, total?, more? }`. `complete: true` is the site's own claim that `items` holds every public thing
  it has, not just the newest ones its query found. A continuation says there is more: `next`, `next_cursor`, `cursor`,
  `more`, `has_more`, `partial` or `truncated` set to anything but `false` or `null` (an invalid value such as
  `more: 'yes'` counts too). So do `restored` things (anything but an empty array) and `sources` with a part not `'ok'`:
  the answer serves neither, and beside `complete: true` the reader would take them as gone. A `total`, when the site
  states one, must be the number of rows it gave.

## The answer

`{ site, site_name, items, coverage, complete?, total?, generated_at }`

- `items`: the newest public things, newest first, at most `limit`. A malformed row (no https address on the site, no
  title, no time, a bad id or type) is left out, so one bad row never breaks the list.
- `view_ref` (optional, per item): the item's own view ref, `service:kind:id`, the one its own page and cards use
  (`ov-views.js`), so a site that shows the item from this list counts and shows its views under the same ref. It is
  served only when it is such a ref (a service id, an item type, an id of 1–200 characters with no control character);
  anything else is dropped and the item stays. An item without one is served as before.
- A `list()` may give more rows than `limit` (Tools gives every tool it has). Every row is scanned for privacy, but
  only the first 1000 are read whole, so one public GET costs a scan, not a parse and sort of a whole table. Such a
  list is cut, never `complete`.
- Twins: one thing is one `type:id`. When a twin is marked private the thing is withheld, whichever copy comes first.
  Otherwise the first copy is served; identical twins are one thing.
- `coverage` says what the answer can prove, and the wire says it in the fields the feed's reader (Network
  `server/feed/site-feeds.js`) keys on. A short list never proves it is whole, because a site's query may filter (by
  time, by state, by a page size of its own):

| coverage    | when                                                                                                  | on the wire                              |
|-------------|-------------------------------------------------------------------------------------------------------|------------------------------------------|
| `legacy`    | `list()` gave a bare array (a malformed bare array is `malformed`, on the same wire)                   | no `complete`, no `total`: today's answer |
| `continued` | `{ items }` without `complete: true`, with a continuation, `restored` or a `sources` part not `'ok'`, with a `total` other than the rows given, or with as many rows as the limit | `complete: false`                        |
| `malformed` | a row was dropped as unreadable, or two twins disagree: the list may hide a public thing               | `complete: false` (object shape)          |
| `complete`  | the site said `complete: true` with no continuation, gave fewer rows than the limit, and every row was read whole | `complete: true`, `total` = items served |

- `complete: true` comes only with `total`, the number of items served, never with a continuation field, and only
  when `coverage` is `complete`. The reader believes a whole list only with a `total` equal to its items. An empty
  list is truly empty only so (`{ items: [], complete: true }` answers `total: 0`); an empty bare array is `legacy`.
- Unavailable is not a list: a failing `list()`, or one that gives neither an array nor `{ items: [] }`, answers 503
  `feed.unavailable` with `no-store`, also to a request with the last good ETag.

## Removals

- `complete` (`complete: true` with `total`): the one answer from which Network may remove what the list no longer holds.
- `continued` and `malformed`: `complete: false`, which the reader takes as a list that is not whole: it removes
  nothing by silence on that read. Losing a public row is worse than keeping a removed one a little longer.
- `legacy`: inert. A bare array carries none of the fields the reader keys removals on (`complete`, `total`, `partial`,
  `truncated`, a continuation); its one new key, `coverage`, is one the reader does not read. So the reader's existing
  rules for today's sites (the two-read window rule, `withdrawn`) are unchanged. Sending `complete: false` there would stop
  deleted and newly private things from leaving the feed for every site, so it is not sent.

Nothing sends `complete` until a site's `list()` claims it, so this release changes no site's feed. A site adopts the
object shape in its own reviewed change, and only once Network's reader takes removals from `complete` with `total`
alone and removes nothing on `complete: false`.

## Caching and state

- Public, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=60`, and an ETag (304 on `If-None-Match`).
  The ETag covers `coverage`, `complete` and `total`: the same items, whole or not, are two different answers, so a
  304 never stands for an answer with other coverage. A 304 has no body; HEAD revalidates the same way.
- Stateless for GET and HEAD: the handler reads no session or cookie and never answers `Set-Cookie`, even when session
  middleware runs in front of it.
- A failing `list()` answers 503 with `no-store`, never an empty list that looks real.
