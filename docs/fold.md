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

The shared scripts already wait: `navbar.js` (a field's ring, a scroller made reachable by keyboard), `ov-trending.js`
(a search box's line, and the headings it suggests), `ov-icons.js` and `ov-glyphs.js` read and draw nothing inside a
folded block, and do it all as the block opens. The navbar's pass also steps over a closed `<details>` whose insides the
browser skips (`::details-content`), and reads it as it opens: one read there made the browser style them all (12-30,
Coupons' closed list of the 61 sites, 390 px, CPU 4x: blocked 394 ms, control 351, then 189). One a script opens inside a
closed one waits for every closed one above it, and a pass stops at one that closes between its idle slices (12-30,
`test/closed-details-scan-chrome.test.js`). A search box's `OVTrending.attach` and `detach` calls made while it waits
are done as it opens, in order, as with nothing folded: a detach is the last word, and a later attach without a list
keeps the list its page gave. A site's own script does the same with `OVFold.later` or the opening event.

## The footer and the "What shipped" strip, on every page

12-29, measured on the real homes of openvibe.blog, openvibe.tools and openvibe.wiki at 390 px with the processor 4x slower
(7 runs each, against a control that removes nothing): taking the shared footer away saved 87, 238 and 197 ms of style work,
where the control moved by 62, 24 and 22 ms. Blocking `footer.js` or `shipped.js` alone saved less than the control's own
difference: the cost is the footer's styling, then footer.js drawing it again (1,300 more nodes on every page). The compact
footer of a Blog post cost less than a run's noise.

So `shell.page` puts the head line on every page it builds (`fold: false` leaves it out), and the server prints:

- **the full footer as a block of its own:** `<footer id="ov-footer" class="ovf" data-ov-fold-root data-ov-fold="ov-footer">`
  (`frame.footer`; `fold: false` prints none, and the compact footer is never a block). An element that is a root and a
  block at once folds on every path. Its every link stays in the HTML, for search engines, readers without scripts, the
  page's text version, find and print. `footer.js` starts it at once but draws it again (the site order, the phone's
  groups, the account row, the pulse, the "shipped" line) only as it opens. Its place before it was ever seen is guessed
  per width in `footer.css`, measured 12-30 at 360 to 1920 px where its columns change: 1060 px up to 560 px, then 1330
  px with touch or 1070 px with a mouse, 620 px from 1100 px, 485 px from 1200 px (520 px with touch, 12-31); then the height last seen.
- **the strip as a block of the page's root:** `frame.shipped` marks a strip that has rows `data-ov-fold="ov-shipped"`. It is
  folded only inside a page's fold root (Quest's home); outside a root nothing happens. A block inside another block is part
  of that one (Wiki's home holds the strip in its own `shipped` block), so a page's own block around it still works.
  `shipped.js` mounts an element in a folded block as the block opens. Its guess is in `shipped.css` (590 px on a phone, 325 px wider with touch, 210 px with a mouse or from 1200 px).

A page without the head line, or with an older one that does not know a block of its own, shows and starts the footer as
before: `footer.js` waits only while the fold really keeps its footer folded.

12-30, the same tool on copies of the three homes (their HTML as served, the shared files from main, then from this
change with the footer printed as a block; 7 runs, 390 px, CPU 4x): blocked time 671 → 601 ms on Blog (control 15),
571 → 328 ms on Tools (control 9), 555 → 407 ms on Wiki (control 44); 2,000 fewer styled nodes on each.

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
- **The end stays the end**: a reader who jumped to the end (End, Ctrl+End, the scroll bar dragged down, a fling, a
  script's `scrollTo`, a link to the last part) stays there while what is above and below takes its real size, until
  their own wheel, touch, press or key, a script's scroll a screen up, or 3 s with nothing growing (10 s at most). A reader
  anywhere else, or who came to the end slowly, is not moved: scroll anchoring is left as it is.
  The 10 s are counted from the jump and are not moved by the page's own following: the scroll this file makes to keep up with
  the page is not read as a new jump, so a page that grows again and again is followed until 10 s after the reader's jump
  (to the millisecond: 10 s less 1 ms still follows, 10 s does not) and then left to scroll anchoring. A jump made while
  the hold lasts keeps its deadline; a jump after it ended, or after the reader's own move, begins a new one. End is the
  reader's move and begins a new hold.

  Measured 12-30 on the real homes at 1280 px: End left 73 px below on Rent, 72 on Wiki, 160 on Trade and 127 on News.
  The browser had already scrolled against the opened page; what grew after it was the "What shipped" strip
  (`shipped.js` draws its feed, more rows and the devblog card, once the strip opens: +41 to +161 px). The footer's guess
  at 1280 was 5 to 66 px too tall (heights 454–515 px, guess 520 px); the 12-31 desktop guess without touch is 485 px, centred on that range.
  Its maximum difference from those measurements falls from 66 to 31 px; a guess cannot know a feed that comes later. The touch and smaller-width guesses are unchanged.
  At 390 the footer is taller than the screen, so scroll anchoring holds on to it and the end stayed the end; at 1280 the
  strip is on the screen above a short footer and grows below the node anchoring holds.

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

## Pages that boost.js swaps in

`boost.js` swaps a page in place only when its scripts are the same as the next page's. `ov-fold.js` is added by the fold
itself, so it carries `data-ov-added` where it is added, and boost leaves out every script marked so. Until 12-30 it was not
marked, and every click on a folded page was a full load (Network, Trade, Wiki, Quest, Rent, Tools, Blog). A tap on a slow
phone (CPU 4x, 150 ms network), to the next page painted: Wiki 1165 to 869 ms, Quest 1830 to 1150 ms, 47 to 14 requests.
A script the library adds by itself is marked where it is added, never kept in a list of names.

As it swaps, boost calls `OVFold.page({ fold })`. The old page's watcher lets go: its places are kept, and its observers,
listeners and timers are let go. Then a page reached forward folds again from its top: its first screen opens before the
paint, and the rest opens as the reader comes near, as on a fresh visit. Back, forward and a link to another page's
`#part` show the page open, as a full load does. A visit that did not fold (a reload) still folds the pages swapped in after it.
Boost's focus on the `<main>` it swapped in does not open everything: boost sets `OVFold.handoff` to that `<main>` only while
it focuses it, and `ov-fold.js` lets that one focus pass. Until 12-30 it let pass a focus on anything that held a whole root, so
on a page whose only folded block is the footer beside its `<main>` boost's focus opened the footer at once, and a later focus
on a `<main>` that is a root (a skip link, a screen reader) opened nothing. Every other focus with no pointer just before it
is the reader's and opens everything. Boost also asks for the next page once, while the transition's file comes, and uses that
answer after it, however long the file took. `test/boost-fold-chrome.test.js` covers it at 390 and 1280 px (also a page whose
only fold is the footer, and one whose `<main>` is a root too), with ten changes in a row that do not grow;
`test/boost-one-fetch.test.js` covers the one request.

## What must not be folded

- **The first screen's content and the page's main picture.** They are opened before the first paint anyway; marking them
  only costs a measurement.
- **Anything a script measures or starts at load** without `OVFold.later` or `opened`: a carousel that reads its width, a
  player that starts, a chart that sizes itself. Wrap the start in `OVFold.opened(el)` first.
- **A form a person may type into from the start**, a skip link's target, and `aria-live` regions that must speak while
  folded.
- **Content added by a script after the page is read.** The part watches the blocks that are in the HTML; a block added
  later stays folded until the page is still or something opens all.
- **Sticky or fixed elements.** (A block inside a block is part of the outer one: only the outer one folds.) A block must be a box in the page's flow (not `display: contents`),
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

`test/ov-fold-end-chrome.test.js`, at 390 (touch), 768, 1280 and 1920 px, on a page `shell.page` builds with the footer and
several folded blocks, the last drawing more rows a moment after it opens: End, Ctrl+End, a drag of the scroll bar (not
on a phone), `scrollTo` the end and a link to the footer each end at the end; a slow scroll to the end is not pulled
down as the page grows below it; a reader in the middle is not moved by a pixel.

The same file, at 1280 px with the page's `performance.now` set by the test (no waiting): after a fast jump
the page grows by 900 px at +2, 4, 6, 8, 9.999 s (followed: 0 px left below), at +10 s (900 left) and +10.001 s (1800);
the same with 100 px; one growth 2.999 s after the jump is followed, 3 s and 3.001 s after are not; the wheel after the
jump leaves the growth at 900.

`test/footer-fold-chrome.test.js`, at 390 (touch) and 1280 px, on pages `shell.page` builds: a long page's footer is
folded in its guessed place, unstyled and not drawn again, every link in the HTML, shown in print; near the screen it opens
and `footer.js` draws it (its groups tap targets on a phone); the next visit keeps the height last seen and nothing moves as
it opens; Tab, a link to an anchor in it and a Boost swap to a short page open it; a short page shows it in every frame;
`fold: false` starts it at once; the strip is mounted by `shipped.js` as it opens. `test/footer-fold.test.js`: the markup
and the guesses the server prints, and the block selector.

`test/trending-fold-chrome.test.js`: a search box in a folded block, detached while it waits, stays detached as the block
opens; a page's own list given before the file's scan attaches it again keeps showing; a box taken off the page is attached
once it is back.
