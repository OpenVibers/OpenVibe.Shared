# The first paint in the right colours

12-29, at 390 px with the processor 4x slower: openvibe.live, openvibe.network and openvibe.tools painted the default blue
(`--accent` #3b82f6, background rgb(10,15,28)) and turned teal (Frost, the Winter season) one to two seconds later. Only the
deferred `theme-loader.js` knew the season, and the stylesheets carried the default. A person with a chosen theme saw the
same: the default first, their own a second later. openvibe.blog was right only because it waited on all of
`theme-loader.js` (14 KB) before painting.

Now three small pieces put the right colours in force before the first paint, and `theme-loader.js` waits for nobody:

| Piece | What it does | Size sent |
|---|---|---|
| `theme-season.css` | Today's look for a visitor with no theme of their own: the season's theme on its days, the default otherwise. Built by `serve.js` from `theme-season.js`, which reads `builtin-themes.js` `SEASONS` (the table `theme-loader.js` is built from). It sits on `html:root`, so it beats a site's own `:root` and loses to the inline style a chosen theme writes. | about 380 B |
| `theme-first.js` | A person's own look (a chosen, light or custom theme, seasons off, a display setting such as text size, contrast or OLED). It reads the one entry `theme-loader.js` kept at the last visit (`localStorage` `ov_paint`: the values, the attributes, and `f`, what it was made from). Motion as it comes follows the system: when it asks for less motion, `data-ov-motion=reduced` (Calm) is set here, as `theme-loader.js` derives it, also for a look from no choice and on a first visit; a chosen Full, Off or Calm wins. What the system decided is never kept as a choice: with motion on Auto the entry has no `data-ov-motion`, and with Light and Dark on Auto it keeps both halves (`o`, the one the system did not ask for), so the first frame follows the system as it is now. An older entry is told apart by the display settings (`ov_display`): a Calm nobody chose is dropped, and a half the system no longer asks for is left to `theme-loader.js`. A display setting brings in `theme-loader.css` with `blocking="render"`, so the first frame already has the text size. | about 1 KB |
| `theme-loader.js` | Unchanged in what it does later (the account's theme, tabs in step, the preview bar, theme-color, favicons). Before it writes a colour, it reads what is already in force. Default and season colours from a stylesheet, and a look `theme-first.js` put in force, are written again only where they differ. A stale entry (another theme picked on another site, a season that ended) is corrected as before, then kept again. | deferred |

## How each site gets it

**By the pin alone:** every page drawn by `openvibe-shared/shell` (`shell.page()` or `shell.scripts()`). Its head now
starts with `shell.firstPaint()` (the season sheet, the display styles and `theme-first.js`), and `theme-loader.js` is
deferred. That covers OpenVibe.Blog (through openvibe-publishing's layout), OpenVibe.AI, OpenVibe.Codes, OpenVibe.Coupons,
and every site made by `scripts/create-site.js`. The pages Shared draws with its own head start with it too: the legal
pages (`legal.js`) and the numbers page (`open-stats.js`, `/stats`). Pages that inline `openvibe-shared/look-boot` (OpenVibe.Chat's layout,
OpenVibe.Live's legal pages) get the new `theme-first.js` code by the pin too, but still need line 1 for a visitor with
no theme.

**One line each:** sites with their own `index.html` add these two lines in `<head>`. They go after the site's own
stylesheet or critical CSS and before `<body>`, from the same place the page already loads `theme-loader.js`:

```html
<link rel="stylesheet" href="/shared/theme-season.css">
<script src="/shared/theme-first.js"></script>
```

- OpenVibe.Live `public/index.html`: line 1 after its critical CSS. Its `<!--ov:look-boot-->` mark already inlines the
  same code as line 2 (`server/web/assets.js`), so line 2 is optional there.
- OpenVibe.Network `public/index.html`
- OpenVibe.Tools `apps/*/public/index.html`
- OpenVibe.Games `apps/client/index.html`
- OpenVibe.Chat `server/web/layout.js`: line 1 before its look-boot script, which already runs `theme-first.js`'s code
  from the pin. Its colour test is read from the same `,ok=/…/i,m=` shape, which `test/look-boot.test.js` holds.

A page drawn on a server can name the hashed addresses instead: `serve.url('theme-season.css')` and
`serve.url('theme-first.js')`, or `shell.firstPaint()` for all three.

Both lines are same-origin files, with no inline script and no new origin, so every site's CSP (`csp.js`) allows them.

## Season changes and caches

- `serve.url('theme-season.css')` is `?v=<hash of today's answer>`. The address changes only when the season does, not
  every day.
- The current hash is cached until the answer changes: `max-age` runs to the local midnight after the season's last day,
  and is never `immutable`. Any other address (none, or yesterday's hash) gets today's answer for five minutes at most.
  So a page an edge kept from yesterday still paints today's look.
- The day is the server's. On the night a season turns, a visitor far from the server's time zone gets the correction
  from `theme-loader.js`, as before.
- Only the dark half is in the sheet. With no display setting, the scheme is Manual and the default and season themes
  are dark. Light and Auto are display settings, so `theme-first.js` carries them.

## What it costs and what it saves

- The page now waits on two small files instead of 14 KB of `theme-loader.js` (shell pages). Sites that deferred the
  loader now wait on about 1.4 KB more.
- During a season, `theme-loader.js` no longer writes the 35 values on `<html>` that restyled the whole page twice
  (about 850 ms of 3.8 s restyling on Live's home at 4x).

Tests: `test/theme-season.test.js` (the answer, its address and cache life, nothing written when in force),
`test/theme-first-paint-chrome.test.js` (the first painted frame in real Chrome at 4x, for every case above, a blocked
`theme-first.js`, and `shell.page()` at 390 and 1280 px), `test/frame-start-restyles-chrome.test.js` (a season start
with no whole-page restyle from colours), `test/look-boot.test.js`, `test/theme-first-motion.test.js` (reduced motion in
the first frame; the legal and numbers heads; nothing the system decided kept as a choice, for motion and Light or Dark on
Auto, old entries too).
