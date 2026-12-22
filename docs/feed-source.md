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

## The answer

`{ site, site_name, items, complete?, generated_at }`

- `items`: the newest public things, newest first. A row marked private, a twin, or a malformed row (no https address on
  the site, no title, no time, a bad id or type) is left out, so one bad row never breaks the list.
- `complete: true`: the list is whole. It is there only when `list()` gave fewer rows than the limit it was asked for
  and no row was dropped as malformed. A private row or a twin does not stop a whole list; a full list (as many rows as
  the limit) or a malformed row does, because there may be more the feed did not see.

## Removals: a site writes only list()

Network removes what a complete list no longer holds. When a thing is deleted or made private, the next whole list
simply does not have it, and it leaves the feed. A site needs no withdrawn or restored lists of its own: it writes only
`list()`. Without the flag (a full list, or one with a malformed row) Network removes only inside the time the list
covers, so older history is never lost to a list it could not read whole.

## Caching and state

- Public, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=60`, and an ETag (304 on `If-None-Match`).
  The ETag covers the flag: the same items, whole or not, are two different answers.
- Stateless for GET and HEAD: the handler reads no session or cookie and never answers `Set-Cookie`, even when session
  middleware runs in front of it.
- A failing `list()` answers 503 with `no-store`, never an empty list that looks real (an empty list is whole).
