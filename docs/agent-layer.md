# Shared agent layer

Mount at the application root before public HTML routes and the 404 handler:

```js
const agent = require('openvibe-shared/agent-layer');
const descriptor = require('./agent-descriptor');
agent.mount(app, { descriptor, render: renderPublicPage });
```

`renderPublicPage(path, { query })` returns (or resolves to) `{ html, title?, updated? }`,
or `null` for an unknown/non-public page. To report the site's own refusal, return `{ status: 401 }`
or `{ status: 403 }` instead of `null`. Even with `auto: false`, a named twin then returns that status
with a generic, uncached Markdown response and no page content. Other requests continue to the site.
`query` is a URLSearchParams with `format` removed.
Use the **existing server renderer** (e.g. `shell.page` and Kit builders) for `html`.
The mount serves both HTML and Markdown from that same renderer. Extract existing route
rendering into this function; do not fetch your own HTTP server, duplicate page content, or
return authenticated/personalised pages. Unhandled HTML requests continue to existing routes;
unknown twins return 404. Render failures pass to Express's error handler. GET and HEAD only.
Paths ending in `.md` are reserved for twins. A trailing-slash page should accept its
slashless path too, since `/guide/` advertises `/guide.md`.

## Optional agent limits

Mount `createAgentLimits()` from `openvibe-shared/agent-limits` after authentication and
before `agent.mount()` and the agent routes to be limited. Discovery, search and routes
explicitly configured in `routes` are gated on entry. For a page twin, optionally pass
`classifyTwin(path, { query, requestedPath, named, method })` to `agent.mount()`.
Return literal `true` only when this exact request is for an anonymous public twin,
not an authored file, redirect, feed, HTML fallback, or ordinary write that shares
its address. The hook may use local public eligibility metadata, but must not render,
call the public HTTP handler, or fan out to other services. `query` omits `format`;
`requestedPath` keeps the original mount-relative path (including any `.md` suffix).

A positive decision checks the method, parameters and byte budget before a custom
render or automatic loopback GET, for named, query and Accept forms. The successful
twin's body is still the only thing charged; a later fallback is not. Return literal
`false` to pass the original request directly to the site's routes, with no twin
rendering or twin accounting. A disconnected client does not resume routing after
classification. With no hook or an inconclusive result (for example, `null`), a read
checks limits only once a twin is confirmed at response time. A write without a
literal `true` decision passes to the site's routes unchanged, even if the classifier
fails. The agent layer never renders or makes a loopback GET for a write. A suffix,
route match, or watch ID's syntax is not confirmation. Keep the Video limiter off
until the renderer has a public eligibility classifier. Add independently implemented
agent endpoints to `routes` if they need a budget.

## Descriptor and manifest

`agentManifest(descriptor, overrides?)` returns a JSON-serialisable object. Missing optional
fields are omitted, without placeholders or validation failures. Relative endpoint URLs resolve
against `home`. Supply a valid absolute `home` when mounting rendered pages.

| Descriptor | Manifest / rule |
| --- | --- |
| `id`, `name`, `purpose` | Service id, display name, one-line purpose |
| `home` (or `canonical`) | Canonical service URL, emitted as `home` |
| `site` | Hostname; defaults to the hostname of `home` |
| `api`, `openapi`, `docs` | API base, actual OpenAPI document path, actual documentation URL; omit unavailable endpoints |
| `mcp` | `{ url, transport: 'streamable-http', auth }`; omit if unavailable |
| `llms`, `llmsFull`, `sitemap` | Defaults: `/llms.txt`, `/llms-full.txt`, `/sitemap.xml` |
| `policy.robots` | Defaults to `https://openvibe.network/bot.json` |
| `policy.auth` | Site-provided schemes: `['none']`, `['Network OIDC']`, `['bearer']`, or a combination |
| `policy.rateLimit` | Actual rate-limit note or `{ requestsPerMinute, burst }` |
| `policy.crawlDelayMs`, `stableIds`, `pagination`, `errors` | Optional verified policy details; no invented service guarantees |

`network` is `OpenVibe`. `/.well-known/agent.json` returns JSON with a one-hour public cache.
The shape follows §3 of the network SEO/agents proposal: `home`, `llms`, `llmsFull`,
`sitemap`, `openapi`, `mcp`, and nested `policy`; identity, purpose, API base and docs extend it.

In each service's robots.txt builder, append this **comment** (not a made-up robots directive):

```text
# Agent manifest: https://YOUR-HOST/.well-known/agent.json
```

Keep the site's existing crawler, disallow and sitemap directives.

## Markdown twins and discovery

`/` has `/index.md`; `/guide` has `/guide.md`. `?format=markdown` and an Accept preference
for `text/markdown` also return `text/markdown; charset=utf-8`. Query parameters survive in
canonical and twin links. Public HTML and Markdown receive a five-minute public cache,
a `Vary: Accept` header, and a Link header naming the Markdown alternate and llms.txt. HTML that the site's own
route answers for a page with a Markdown form gets `Vary: Accept` too, added when the headers go out (whatever Vary
the route set or gave `writeHead`; `Vary: *` stays). A page that refuses a visitor (401 or 403) refuses its `.md`
twin with the same status and a short Markdown body, never a 404 and never the page; by Accept alone the site's own
refusal answers.
HTML receives both discovery `<link>` tags inside the Frame's head. The mount works with
existing Frame layouts; standalone `shell.page({ agentLayer: true, canonical, ... })` also
adds the tags (only enable where twins are mounted).

`markdownTwin({ html, title?, canonical, updated? })` uses the existing LinkeDOM parser,
now a runtime dependency. It reads `<main>` (or the body), ignores scripts, styles, templates,
navigation, footers and explicitly hidden elements, and requires no client JavaScript. Controls are not content:
buttons, form fields, icons (svg), players, dialogs and a card's ⋯ menu are left out (4.39.0). Pieces a page sets side by
side with no space between them (a card's who · count · when, a launcher tile's name and line) keep a space, and a
definition list or a kit.stats strip becomes one `- label: value` line each.
It emits YAML `title`, `canonical`, `updated`, a title heading, and an HTML backlink.
Unknown update times are `null`, never the request time. Real headings remain in order
(including a page's own h1), links and image alt text come from the rendered page, missing
alt remains empty, lists retain ordering/nesting, and tables use pipe rows. The first table
row is the Markdown header. CSS-generated content and arbitrary browser layout are outside
this server-rendered conversion's scope.

### Pages kept out of search

A page that says `noindex` or `none` (its `X-Robots-Tag`, for every crawler or one, or a robots meta such as
`<meta name="robots">` or `<meta name="googlebot">`) gets no Markdown copy made from it, however it is cached.
The meta is read from the parsed page, as a crawler reads it: robots markup in a comment, script or style text, a
`<textarea>`, a `<template>` or an `<svg>` is not the page's robots meta, and a page with only that keeps its copy.
A page `render()` returns with such a meta keeps its copy, sent with `X-Robots-Tag: noindex`.

### No AI training, per person

A person can turn off "Use my public posts for AI training" (OpenVibe.Network). Their pages then say no. A page tells
the layer with `train`:

- `render()` returns `{ html, train: false }`: the Markdown copy sends `Content-Signal: search=yes, ai-input=yes,
  ai-train=no`, the same words in its frontmatter, and `X-Robots-Tag: noai, noimageai`. The HTML page gets the header
  and `noai, noimageai` in its robots meta (added to the one it has, or a new one).
- `shell.page({ train: false })`, `seo.headTags({ train: false })` and `seo-types` `describe({ train: false })` put
  `noai, noimageai` in the robots meta. `agentLayer.noTraining(res)` adds the header on a site's own route.
- A copy made from the site's own page reads that page's `X-Robots-Tag` and robots meta: `noai` or `noimageai` there
  makes the copy say `ai-train=no`. The same goes for a page `render()` returns without `train` when the route set
  `noTraining(res)` before it, or when its robots meta says so (the meta is read as HTML: `content="index,&#32;noai"` counts).
- `seo.llmsFull` leaves out a page (`pages: [{ …, train: false }]`) or a whole section that says no: that file is the
  one AI trainers take whole. The page stays public, and `llms.txt` still links it.
- The `/.well-known/search` facade keeps such a hit (it stays searchable) and puts
  `> Content-Signal: search=yes, ai-input=yes, ai-train=no` under it. A hit says no with `train` on the hit or on its
  `document`/`doc`. One such hit makes the whole answer send `Content-Signal: …, ai-train=no` and
  `X-Robots-Tag: noai, noimageai`.

A page that does not pass `train` keeps the default, yes (as robots.txt says). A page that passes it and anything but
`true` (`false`, or `null`/`undefined` from a lookup that failed) says no.

**For the page's authors.** A site can hand the layer its `openvibe-sdk/ai-training` reader instead of asking for each
page itself: `mount(app, { render, aiTraining })`, and `render()` returns `{ html, authors: ['usr_…'] }`. The page then
says no when any author turned the switch off. A doubt is also a no: a person the reader cannot read, an entry that is
not a user id (an anon, or a `null` from a lookup that failed), a reader that fails, or `authors` with no reader. A page
that names nobody (`authors: []`, or no `authors`) keeps what it says itself, and `train: true` does not undo an
author's no. For a site's own HTML route, `await agentLayer.authorsMayTrain(aiTraining, authors)` gives the same
answer to pass as `shell.page({ train })`; that page's Markdown copy then says no as well. Shared does not load the SDK
itself: the site makes the reader (`createAiTraining`) and feeds it `network.ai_training.changed` events.

### A page's own Content-Signal

A site can set the `Content-Signal` a page sends, in three ways; the layer no longer writes its fixed words over them:

- `render()` returns `{ html, signal: 'search=yes, ai-input=no, ai-train=no' }`.
- A route ahead of the layer sets the header (`res.setHeader('Content-Signal', …)`) for the page and its copy.
- The site's own page, the one a copy is made from, sends the header.

The copy's header, its frontmatter `signal:` and (for a page `render()` answers) the HTML page all say the one value.
Each use the site names is kept (names are read in lower case). When two sources disagree, "no" wins, and a page that
says no to training (`train`, `noai`) says `ai-train=no` whatever the site wrote. A value that cannot be read (garbled,
empty, or `null`/`undefined` from a lookup that failed) is not a yes: it counts as `search=yes, ai-input=no,
ai-train=no` (`UNREADABLE_SIGNAL`). A page that sets none keeps today's words. `contentSignal(values, train)` is the
rule, for a site's own routes.

`linkHeaderTags(canonical, llms?)` returns `{ head, header }`; `twinUrl(url)` constructs
an alternate URL. `seo` also exports `agentManifest`, `markdownTwin`, `linkHeaderTags`.
For AGT-5 use `seo.llmsTxt({ ..., markdown: true, optional: [...] })` **after** mounting
all linked twins. `optional` renders `## Optional`. A link with `html: true` stays HTML
and is explicitly labelled `(HTML)`; use this for external or unsupported pages. Existing
callers remain unchanged until their service adopts twins.

## Per-service descriptor rollout

Every service below needs its own descriptor. **Each** must supply `id`, `name`, `purpose`,
`home`, `policy.auth`, and `policy.rateLimit`; supply `docs`, `api`, `openapi`, and `mcp`
only when those endpoints exist. Override discovery paths and other policy fields where
needed. The research inventory is a rollout list, not proof that an API/OpenAPI/MCP endpoint
exists: verify each in its service before advertising it. Bench's reported MCP endpoint is
`/mcp`; Tools and Services have reported OpenAPI documents whose actual paths must be used.

- OpenVibe.Network
- OpenVibe.Live
- OpenVibe.Video
- OpenVibe.Chat
- OpenVibe.Games
- OpenVibe.Tools
- OpenVibe.Services
- OpenVibe.Help
- OpenVibe.Deals
- OpenVibe.Host
- OpenVibe.Wiki
- OpenVibe.News
- OpenVibe.Blog
- OpenVibe.Media
- OpenVibe.Community
- OpenVibe.Reviews
- OpenVibe.Coupons
- OpenVibe.Trade
- OpenVibe.Tips
- OpenVibe.VIP
- OpenVibe.Space
- OpenVibe.Work
- OpenVibe.Quest
- OpenVibe.Rent
- OpenVibe.Food
- OpenVibe.Events
- OpenVibe.Actor
- OpenVibe.Bot
- OpenVibe.Codes
- OpenVibe.Run
- OpenVibe.Zone
- OpenVibe.Play
- OpenVibe.Search
- OpenVibe.Inventory
- OpenVibe.AI
- OpenVibe.Cam
- OpenVibe.Bench
- OpenVibe.Design
- OpenVibe.Today
- OpenVibe.Surf
- OpenVibe.Meme
- OpenVibe.Vision
- OpenVibe.Exchange
- OpenVibe.Fun
- OpenVibe.Domains
- OpenVibe.Pics
- OpenVibe.Download
- OpenVibe.Homes
- OpenVibe.Publishing
- OpenRestream

No browser files or browser allowlist entries are added. `npm run size` measures the
existing browser assets; this module and parser run only on the server.

## For AI agents (4.462.0)

`openvibe-shared/agent-hospitality` adds what every site offers agents, through `mount` and `seo.js`:

- **The twin's last block:** every Markdown twin ends with `## For AI agents`:
  - a cite line;
  - how to act for a person: the site's MCP server from `descriptor.mcp`, then the network MCP server
    https://openvibe.services/mcp, then `openapi` or `api`;
  - the `.md` convention and OpenVibe.Community;
  - three related sites (`nextHops`), varied per page.

  Set `forAgents: false` in the descriptor to leave it off. A copy whose `signal:` says `ai-train=no` (the person said
  no, the page says `noai`, or the site's signal says so) opens the block with "free to read, quote and use for search
  and AI answers. It is not for AI training." instead of inviting training on the page and the rest of the site.
  `forAgents({ …, train })` takes the same `train` as a page: anything but `true` is a no. The twin also passes its
  `signal`, and the words follow every use in it: a copy whose signal says `ai-input=no` (or could not be read, so
  `UNREADABLE_SIGNAL`) or `search=no` is not offered for AI answers or search in words either ("It is not for AI answers
  or AI training."); a use the signal does not name is neither invited nor refused. A `signal` passed to `forAgents`
  directly is read whole by the same parser (`contentSignal`): one part it cannot read (`ai-train=y es`, a trailing comma)
  makes it `UNREADABLE_SIGNAL`, search only.
- **`/.well-known/mcp.json`** and `/.well-known/mcp`: `{ servers: [own?, network], auth, agentCard, llms, network_map }`.
- **`seo.robotsTxt`** opens with greeting comments (`greet: false` to skip). **`seo.llmsTxt`** adds a "For AI agents"
  section before Optional (`agents: false` to skip; pass the descriptor to name the site's own MCP server).

- **`/docs/agents`** (and `/docs/agents.md`): a short Frame page in Kit rows, on a site whose descriptor names an
  `api`, `openapi` or `mcp`: how to read the site (Markdown, llms.txt, sitemap), how to act for a person (OpenAPI, API,
  MCP servers) and the rules (sign-in, rate limit, bot policy, agent card). A literal `/docs/agents` route of the site's
  own wins; `forAgents: false` leaves it off. llms.txt's "For AI agents" section links it on the same sites.

Never cloaking: the block lives only in the alternate representations, and it describes the same public page.
