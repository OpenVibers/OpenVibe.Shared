# The bottom of the screen (plan 279) and the page's end (plan 280)

The owner, 2026-11-10:

> "That fixed bottom position is kind of buggy … as you scroll up and down, so let's make that nice and smooth and
> perfect across all sites."

> "That huge wasted space … in between that and the footer … It's just waste."

## One measured number

A phone's visible viewport is not its layout viewport. The browser's toolbar slides away while the page scrolls, a
keyboard opens, an orientation turns; a bar placed at `bottom: 0` of the layout viewport is then behind the very
thing the person is looking at. `bottom.js` measures the difference and writes it where CSS can use it:

| variable | meaning |
|---|---|
| `--ovb-lift` | px between the layout viewport's bottom and the visible (visual) viewport's bottom; every bottom-docked part moves up by it with `translate` (a paint, never layout) |
| `--ovb-vh` | the visible viewport's height in px, measured — never a `100vh`/`100dvh` guess |
| `--ovb-bar` | the app bar's height while it is on screen (0 when it is away) |
| `--ovb-mini` | the small player's height plus its 8 px gap while it is the full-width bar on a phone |
| `--ovb-base` | `max(--ovb-bar, env(safe-area-inset-bottom))`: where the first docked part starts |
| `--ovb-dock` | `--ovb-base + --ovb-mini`: how far anything above all of them sits from the bottom edge |

### Page ends

On a phone, `--ovb-page-clearance` (the old `--ovnav-appbar-h` is an alias) is the visible app
bar's measured border-box height, including the safe-area inset. The app bar's natural height
is the first-paint fallback. The shared page reserve looks at a document's trailing content
or an independently scrolling main/role=main (a custom scrollport can use `data-ov-page-scroll`).
It adds only missing end padding, preserves the page's own inline or responsive padding,
and sets the actual scrollport's bottom scroll padding for anchors and focus. It does not
stack another bar-height spacer on a page with enough trailing room. Slack that a min-height
holds (a border-box body of `min-height: 100vh` ending just under the bar) is not scroll room:
after writing, it reads the scroll range once more and adds whatever padding the min-height
absorbed, so the end still scrolls clear of the bar. The reserve is removed
when the app bar is hidden, including typing, sheets, fullscreen, desktop and embedded pages;
other fixed parts can use the same variable. Its geometry is refreshed on layout/visibility
changes, not on every scroll.

It measures only when something moved (12-28; a clock in `<main>` made it let the padding go and write it again every
second). A `ResizeObserver` watches the bars, each scrollport, each main landmark and its last children, and every child
of a scrollport that scrolls by itself (a fixed-height `<main>` or app shell keeps its size while an early line in it
grows); a text or an element changing deeper inside costs nothing unless it changes one of their sizes. A size change is first only read:
when the room below the content is still what the last measurement left, nothing is written. The padding is let go
and measured again only when the window, the bar's height, the hash or the page in `<main>` changes; a class on `<html>`
or `<body>`, the load event and the bar's entrance are only read (12-29: each let the padding go and wrote the same 58 px
back, four to five times a visit). `test/bottom-rests-chrome.test.js` counts it: a ticking clock for 5 s, no writes and
at most two restyles a second.

It reads in the Frame's read phase: `OpenVibeFrame.measure(key, read)` (navbar.js) runs every part's reads (the navbar's
top state and keyboard, the app bar's pill, this file, the footer's floor) and then every part's writes, once a frame;
`read` only reads and returns a function that writes. `test/frame-start-restyles-chrome.test.js` counts what a page of
1,500 elements costs while the whole Frame starts. The page's room is read there too, and written with the rest: letting
our padding and the CSS fallback (`ovb-page-ready`) go first restyles only `<html>` and `<body>`. While `--ovb-bar`,
`--ovb-mini`, `--ovb-lift` or `--ovb-vh` changes, the room is measured on the next frame, so a page whose own CSS makes
room with them is measured with their new values; the padding a `min-height` absorbed is read and added on the next frame.

`navbar.js` loads `bottom.js` on every page before the bar and the small player draw. Every rule that uses
these variables keeps its old value as the fallback, so a page that did not get `bottom.js` keeps the bar it had.

The parts move with `translate: 0 calc(-1 * var(--ovb-lift, 0px))`, never by changing `bottom` or `height` while the
person scrolls; `--ovb-bar`/`--ovb-mini` are measured from the elements themselves by a `ResizeObserver`, so a bar
that steps aside for the keyboard or a player that changes shape is followed without a guess.

## One stacking order

The bottom of the screen, low to high (these are the only z-indexes that belong to it; all of them live in
`bottom.js`):

| layer | class | z-index |
|---|---|---|
| the app bar | `.ovnav-appbar` | `--ovb-z-bar` (9990) |
| the small player | `.ovmini` | `--ovb-z-mini` (9991) |

Sheets (10060), the notification panel (99999) and toasts/notices
(2147483000+) sit above all of these and do not belong to the bottom stack.

## The page's end

Content ends, then **32 px on a computer (24 on a phone)**, then the footer. That gap is the footer's own
`margin-top` (`footer.js`); a site may not add its own bottom padding above it. The last block's bottom margin
collapses with the footer's, so it does not add — but a container's `padding-bottom` does, and is removed in the
site that has it.

### A short page: the footer's floor and the bar's room together (12-29)

On a page shorter than the window, `footer.js` brings the footer down (its floor: a top margin of exactly the missing
height) and `bottom.js` keeps the end out from under the app bar. Worked out apart, each undid the other, and which file
arrived first decided the end: 45 px of empty scroll with the footer under the bar, or the footer floating over 149 px
of it. Now `footer.js` names its footer on `OpenVibeFrame.footer`, and once `bottom.js` is on the page the floor is
worked out there, in the same read as the bar's room, and written with it; a change the footer sees only calls
`OpenVibeBottom.floor()` to look. Whichever file comes later joins in: the floor `footer.js` wrote alone is read as the
stylesheet's margin plus what it added, never undone on screen. The rule for the end state:

- a page shorter than the room above the bar does not scroll at all, and the footer's end is at the bar's top (at the
  window's end without a bar: a computer, a panel open, the keyboard, a phone turned wider than 760 px);
- a longer page gets no floor; scrolled to the end, its last line clears the bar, no more.

A site can ask `shell.page` or `frame.finishDocument` for `footerFloor: true` (off by default): the body of a
standard document with a direct, printed footer is then named before paint, and becomes a flex column at least
the visible window tall (`100dvh`). The footer's adjacent stylesheet takes the free space above the footer as an
auto margin, retaining the footer's usual margin; JavaScript does not have to move a short page's footer into
place. The app bar's existing clearance stays in place through the measured handoff. A site's explicit body
layout still wins: its own `flex: 1` pane keeps the free height, and in a row body the footer does not move.
Without the option (the renderer cannot see a site's CSS: a fixed-height app body, a hidden footer), and for
nested and script-only mounts, the page keeps the measured legacy floor.

The last line is what is shown: what a closed `<details>` holds (the compact footer's "More from OpenVibe") is laid out
but does not count. Without `bottom.js` (an older copy, or a page without the navbar) `footer.js` keeps its own floor at
the window's end. `test/short-page-end-chrome.test.js` loads such pages at 390 × 844, 1500 and 2100 with either file
first, cold and cached.

`scripts/audit-page-end.js` measures the gap on every site's home at 390 and 1280 and lists every page over the rule:

```
node scripts/audit-page-end.js
node scripts/audit-page-end.js --footer-rule        # with the Shared rule applied (what is left for the sites)
node scripts/audit-page-end.js --hosts openvibe.wiki --width 390
```

## The check

`test/bottom-chrome.test.js` drives a real headless Chrome at 360×740, 390×844 and 430×932. It scrolls up and down
while a shimmed `visualViewport` opens and closes the toolbar (the layout viewport stays put, as a real toolbar's
update reaches the visible viewport first), and fails when:

- the app bar's bottom edge is more than 1 px from the visible viewport's bottom;
- the small player is not 8 px above the bar;
- any of the three overlaps another;
- a gap jumps by more than 1 px between samples.

```
ov test test/bottom-chrome.test.js
```
