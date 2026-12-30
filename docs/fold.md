# Drawn when near: folding what is far below the first screen

12-29, OpenVibe.Live's home, measured on the real page at 390 px with the processor 4x slower: the main thread was blocked
5.6 s and style work took 3.0 s in the first seconds. With the blocks far below the first screen folded until the reader
gets near them: blocked 3.4 s, style work 2.3 s. At 1280 px: blocked 8.4 → 4.6 s, and the worst layout shift 0.33 → 0.07.

The reason is simple: an element that is `display: none` is never styled. `content-visibility: auto` does not save that
work, because the browser still styles what it skips drawing. So the part hides the insides of a folded block and keeps
its place, and draws it when it comes near.

`ov-fold-first.js` and `ov-fold.js` make this a part any site can use. The source of what is right is Live's home
(`public/js/home-fold.js` and its head and end scripts), with four repairs listed below.

## When to use it

Use it on a page that is long, mostly read from the top, and slow to style: a home page with many parts, a feed glimpse,
moving belts, long lists of cards. Do not use it on a short page: it saves nothing when nothing is far below.

Measure first, and only fold the blocks that cost something:

1. Chrome DevTools, Performance panel: CPU 4x slowdown, the device toolbar at 390 px. Record a fresh load of the page (not
   a reload: open it from a link or the address bar).
2. In the Summary, note **Rendering** (style and layout) and the total time the main thread was blocked.
3. For each candidate block, hide its insides in DevTools (Elements → the block → add `display: none` to its children, or
   a local override with `.the-block > * { display: none !important }`), and record again. The difference is what that
   block costs. OpenVibe.Network's home: its moving belt of sites, two screens down on a phone, cost 1.1 of 3.8 s of style
   work; everything after it 0.4 s.
4. Fold the blocks that cost tens of milliseconds or more. Leave the cheap ones alone: each block is one more place that
   must be kept.

## The lines for a site

In `<head>`, after the site's own stylesheets, from the same place the page loads `theme-first.js`:

```html
<script src="/shared/ov-fold-first.js"></script>
```

A page drawn on a server can name the hashed address: `serve.url('ov-fold-first.js')`. It is a same-origin file with no
inline script; its rules go in a constructed stylesheet, so a strict `style-src` shows them too. It loads `ov-fold.js`
from beside itself, by its hash, only when the page folds.

Then mark the root and the blocks in the HTML:

```html
<main data-ov-fold-root>
  <section class="hero">…</section>                     <!-- not a block: never folded -->
  <section data-ov-fold="belt">…</section>
  <section data-ov-fold="feed">…</section>
  <section data-ov-fold="about" style="--ov-fold-guess: 2400px">…</section>
</main>
```

- `data-ov-fold-root` with no value folds on whatever path loads the HTML. A page that serves the same HTML on many paths (a
  single-page app) gives the one path: `data-ov-fold-root="/"`.
- `data-ov-fold="name"`: a short name in `a-z`, `0-9` and `-`, unique on the page. It keys the place kept for the next visit.
- `--ov-fold-guess`: the place a block takes before it was ever seen at this width (600 px when not set).

Scripts that fill a block wait for it, so nothing is measured or written inside a folded block:

```js
// Called as often as the data comes; while the block is folded, the newest call per key waits for it.
const render = OVFold.later(listEl, 'list', (items) => draw(items));
const count = OVFold.later(listEl, 'count', (n) => writeCount(n));

await OVFold.opened(beltEl);            // resolves once the block is open (at once when it is)
OVFold.isOpen(el);                      // true when the block holding el is open, or the page is not folded
beltEl.addEventListener('ov-fold-open', (e) => startBelt(e.detail.name));   // bubbles; once per block
```

`OVFold.open(el)` and `OVFold.openAll()` open one block or all of them. `OVFold` is there on every visit, folded or not: on
a visit that does not fold, `later` calls straight through and `opened` resolves at once. `OVFold.width()` is the width
places are kept under (below).

The shared scripts already wait: `navbar.js` (a field's ring, a scroller made reachable by keyboard), `ov-trending.js` (a
search box's line, and the headings it suggests), `ov-icons.js` and `ov-glyphs.js` read and draw nothing inside a folded
block, and do it all as the block opens. A search box's `OVTrending.attach` and `detach` calls made while it waits are
done as it opens, in order, as with nothing folded: a detach is the last word, and a later attach without a list keeps the
list its page gave. A site's own script does the same with `OVFold.later` or the opening event.

## What it does

The page is folded only on a fresh visit to that page: never without scripts, on a reload, on an `#anchor`, on back or
forward, when printed, or in a browser without `IntersectionObserver` and `ResizeObserver`. If `ov-fold.js` fails or has not
started by the page's load event, everything opens. `ov-fold.js` is asked for once the first block is read; a page with the
head line and no block ends the fold once it is read and loads nothing more.

- **Before the first paint**, each block on the first screen is opened as the parser adds it (a block that opens shorter
  than its place brings the next one up). A crawler that draws a very tall window sees everything open.
- **A folded block keeps its place**: the height it took when it opened at the last visit at this width, and the margins it
  met its neighbours with (a child's margin that reaches through its edge too, negative or not; one that does not collapse,
  inside a flex or grid item or above a parent with a height of its own, is not counted), so the page below moves by nothing
  when it opens, even when that is exactly its guess. Kept in `localStorage` `ov_fold`, per page path and per width (four
  widths per page, eight pages). The width is the window's; on a phone whose page is wider than its screen (the window
  grows to the page there, media queries do not), the screen's. Resized while folded (a phone turned, a window widened),
  what is still folded takes the place kept for the new width.
- **Opened near**: within about one screen of the viewport, and further ahead the way a fast scroll goes (as far as it
  travels in 400 ms), so a hard swipe never meets an empty block.
- **Opened when still**: 10 s after load with nothing moving, one block per idle moment, in the page's order. A scroll, a
  touch, a wheel or a key stops it until the page is still again.
- **All at once**: Tab, Ctrl+F (or F3, End, Page Up, Page Down; handled in `ov-fold-first.js`, so a press before
  `ov-fold.js` has come is not lost), the focus moving with no pointer just before it (a screen
  reader), a link or a jump to an `#anchor` inside the page (the page goes there once it is open), back to the page from the
  back-forward cache, printing.

### What Live's readers noted, repaired here

- A height measured before the window was resized was kept under the new width. Each height is now kept under the width it
  was measured at.
- Focus with no pointer in the page's first second did not count (the last pointer press was taken as time 0). It counts
  from the first moment. A field the page focuses itself (`autofocus`) does not.
- The waiting fill calls ran in the order of their newest call. They now run in the order their keys were first asked,
  each with its newest arguments: a list is drawn before the count written into it.
- The idle opening went on while the reader scrolled again. It stops, and starts over once the page is still for 10 s.

Live kept the place as the block's height plus what the gaps around it gained when it opened. Two neighbours that opened
together gave one's heading margin to the other (24 px off on the demo page at 390 px). The folded block now carries the
margins itself.

## What must not be folded

- **The first screen's content and the page's main picture.** They are opened before the first paint anyway; marking them
  only costs a measurement.
- **Anything a script measures or starts at load** without `OVFold.later` or `opened`: a carousel that reads its width, a
  player that starts, a chart that sizes itself. Wrap the start in `OVFold.opened(el)` first.
- **A form a person may type into from the start**, a skip link's target, and `aria-live` regions that must speak while
  folded.
- **Content added by a script after the page is read.** The part watches the blocks that are in the HTML; a block added
  later stays folded until the page is still or something opens all.
- **Sticky or fixed elements, and blocks inside blocks.** A block must be a box in the page's flow (not `display: contents`),
  and its insides must be elements (text right inside a block is not hidden).
- **A page that moves focus by itself as it starts** (other than with `autofocus`): that focus has no pointer, so it opens
  everything.

## OpenVibe.Live can move to it

Live would delete its own copy: the head script in `public/index.html` that folds the home (the `data-home-fold` block,
about 20 lines), the end script of `public/fragments/home.html` that opens the first screen, and `public/js/home-fold.js`
(165 lines). In their place: the one line above in `<head>`, `data-ov-fold-root="/"` on `#page-home`, `data-fold` renamed to
`data-ov-fold`, `OVHomeFold` to `OVFold`, the `ov-home-fold-open` event to `ov-fold-open`, its CSS keyed on
`html[data-home-fold]` and `[data-open]` to `html[data-ov-folding]` and `[data-ov-open]`, and its 2400 px rule for the
OpenVibe part to `--ov-fold-guess: 2400px`. The places kept under `ov_home_fold` are not read: the first visit after the
move guesses once. `test/home-fold-chrome.test.js` stays, reading the new names.

## Tests

`test/ov-fold-chrome.test.js` and `test/ov-fold-open-chrome.test.js` run the demo page (`docs/fold-demo.html`) in real
Chrome at 390 (touch), 768 and 1280 px: the first frame, what stays folded, the fill order, places kept with no shift in
view, a hard swipe, every way everything opens, every case that never folds, and the four repairs.
`test/ov-fold-place-chrome.test.js`: the place follows a resize while folded, negative margins that collapse through a block
are kept, and a page with no block loads nothing more.
`test/ov-fold-frame-chrome.test.js`, at 320, 390 and 1280 px: a page with the bar `frame.serverNav` prints is as wide as
its screen in every frame, before and after `navbar.js` takes over, signed in and out, and nothing below the bar moves; its name and links
are readable (4.5:1) before any script, on a page with no theme tokens and on a light theme's; a page
wider than its phone's screen keeps its places under the screen's width; the shared scripts read and write nothing inside a
folded block and do it all once it opens; a block as tall as its guess is kept.

`test/trending-fold-chrome.test.js`: a search box in a folded block, detached while it waits, stays detached as the block
opens; a page's own list given before the file's scan attaches it again keeps showing; a box taken off the page is attached
once it is back.
