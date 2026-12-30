# Small shared actions: a single readable pair

The Wiki case was reproduced locally using the public article-header markup and
relevant Wiki layout rules, with an inert split palette (`--bg-card:#e6edf7`,
`--text-primary:#c5c5c5`). This recreates the reported 1.47:1 problem without
opening a live account. Actual Chrome pixels gave 1.46:1 on both viewports before
the change, and 16.29:1 after it.

| Width | Before | After |
| --- | --- | --- |
| 390 | ![Original 390](wiki-before-390.png) | ![Fixed 390](wiki-after-390.png) |
| 1280 | ![Original 1280](wiki-before-1280.png) | ![Fixed 1280](wiki-after-1280.png) |

The one canonical `ov-small-actions.css` uses the opaque system
`Canvas` / `CanvasText` pair, from the chosen theme's color scheme or the
device's light/dark setting if unnamed. It deliberately does not mix an
arbitrary site's card/background variable with an independent text variable.
Hover and active tint that same pair; pressed inverts it, busy never dims it,
and focus has a contrasting inner ring which is not clipped by a card. A theme's crossfade does not interpolate the control or its label through an unreadable midpoint. The
widgets keep their own dimensions, labels, icons and interaction semantics.
Follow's existing displayed state selects the same pair. Each standalone
stylesheet imports the same, content-addressed file; no site-specific copy
or script-injected style is needed.

Run the real Chrome fixture with the repository's test runner:
```sh
CHROME_BIN=/path/to/chromium node test/run.js --strict small-actions save-chrome save-touch-target kit-buttons ov-user ov-views-chrome feed-share-row-chrome
```
Use `node scripts/small-actions-css.js` after editing the canonical CSS to
refresh its import addresses. `small-actions-css.test.js` rejects stale imports.
The contrast matrix uses actual screenshot pixels (solid surface, glyph, text,
border and focus), 50 built-in themes plus four partial/transparent palettes in
both modes, 11 states at 390 and 1280. It is an offline fixture, not a live
site audit.
