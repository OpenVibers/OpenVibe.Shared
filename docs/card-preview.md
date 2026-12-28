# Card previews: one moving preview for every video card

`ov-card-preview.js` (with `ov-card-preview.css`) is the one moving preview for every OpenVibe site, on a computer and on
a phone. The owner, ask 57: previews "never seem to work properly", and every site should share one system. A card takes
part by its attributes alone, whatever its classes and whoever drew it, now or later. navbar.js loads the file once a page
has such a card, after the page is there. A page without the Frame adds
`<script src="/shared/ov-card-preview.js" defer></script>` itself.

Try it: serve the package root and open [`/docs/card-preview-demo.html`](card-preview-demo.html) (add `?src=` with a
short video of your own). `test/ov-card-preview-chrome.test.js` runs that page at 390 px (touch) and at 1280 px (mouse and
keyboard).

## The attributes

| Attribute | On | What it gives |
| --- | --- | --- |
| `data-ov-preview="URL"` | the card | A short muted video: MP4 for every browser (any file the browser plays works). An address ending `.m3u8` is HLS |
| `data-ov-preview-webm="URL"` | the card | The same video as WebM, tried before the MP4 |
| `data-ov-preview-hls="URL"` | the card | An HLS playlist (a live picture). Safari plays it itself; elsewhere the page's `Hls`, or the hls.js a site names (below). Without either, the MP4 plays |
| `data-ov-preview-strip="URL"` | the card | Pictures side by side in one image (a storyboard). Played frame by frame when there is no video, and its middle is the still |
| `data-ov-preview-frames="10"` or `"5x4"` | the card | How many pictures the strip has (across, or across x down). Without it: one row, counted from the image's shape |
| `data-ov-preview-poster="URL"` | the card | The still shown instead of motion under Calm, Off and Data: Saver |
| `data-ov-preview-auto` | the card | Plays by itself while most of the card (60 %) is on screen, as a live card does in the Feed. A card someone points at goes first |
| `data-ov-preview-box` | a child | Where the preview is drawn and where a finger holds it (the card's picture). Without it, the card itself |

Addresses must be `https://` or start with one `/`; anything else is ignored. A card needs one of `data-ov-preview`,
`-hls` or `-strip`.

```html
<a href="/watch?v=abc" data-ov-preview="https://openvibe.media/p/abc.mp4" data-ov-preview-webm="https://openvibe.media/p/abc.webm">
  <img src="https://openvibe.media/t/abc?w=640" alt="">
  <span>A recording</span>
</a>
```

## What it does

- **On a computer:** resting the mouse on the card for a moment plays it; leaving stops it. Keyboard focus on the card,
  or on the link around it, does the same. A card the page removed (or swapped out and back) before that moment was up
  never starts: it waits for a fresh hover or focus.
- **On a phone:** holding the picture for 350 ms plays it. Sliding the finger moves through it (a strip moves frame by
  frame) and the page does not scroll. Letting go ends it and opens nothing, not even a button that slid under the
  finger. A short tap opens the card as before. A finger that moves first is a scroll and starts nothing. The browser's
  own menu for the link stays: a hold outside the picture, or the next hold on the same card. A card the page removed
  (or swapped out and back) before its 350 ms were up never starts.
- **One at a time,** always muted, with a thin line along the bottom for how far it has played (not for a live picture).
  The card's own picture stays under it until the video really plays, and badges drawn after the picture stay on top.
- **A still instead of motion** under Calm (`data-ov-motion="reduced"` or the system's reduced motion), Off and
  Data: Saver (or the browser's data saver, unless the person chose Full): the poster, else the strip's middle picture,
  else the video's middle frame. A card that plays by itself does not play at all then, nor while a sound on the page
  plays aloud (also one that started muted and was turned up; it plays again once that sound is paused or muted), nor
  in a hidden tab. A new Motion or Data choice (`ov:display`) ends the one playing.
- **Nothing is loaded before** a card is hovered, focused, held, or (auto) on screen.
- **A preview that does not come** (a 404, a 5xx, a strip or still that does not load, no way to play HLS) ends: the
  card keeps its picture and hears `{ on: false }`, and a card that plays by itself is not tried again on that page.
  A hold that has nothing to show (a `data-ov-preview` that is no address, as Live's paste cards' tip JSON) is the
  browser's. Attributes set, changed or taken away later count: a card marked auto later plays by itself, and a playing
  card whose preview is taken away (the item hidden) stops.

The card hears `ov:card-preview` (it bubbles) when a preview starts, `{ on: true, video }`, and when it stops,
`{ on: false }`. Live counts preview views with it. While one plays the card has the class `ovcp-playing`.

A site with its own hls.js names it before this file loads: `window.OVCardPreview = { hlsSrc: '/js/vendor/hls.min.js' }`.
`OVCardPreview.stop()` ends the one playing.

## Who uses it

- `kit.card({ video })` marks the card with `data-ov-preview` and its picture with `data-ov-preview-box`.
- The Feed (`ov-home.js`) marks each recording's and clip's picture with `data-ov-preview`, and a live one with
  `data-ov-preview-auto` too.

## Moving to it

- **OpenVibe.Live:** drop `public/js/card-preview.js` and its tests. `previewAttrs(row)` writes `data-ov-preview` (the
  row's `preview_url`), `data-ov-preview-webm` (`preview_webm_url`) and, for a live row, `data-ov-preview-hls` (its DVR
  playlist) plus `data-ov-preview-auto` in place of the phone's settle-in-the-middle rule. `.stream-card-thumb` gets
  `data-ov-preview-box`. Set `window.OVCardPreview = { hlsSrc: '/js/vendor/hls-1.7.4.min.js' }`, and count preview
  views from `ov:card-preview` instead of the file's own `OpenVibeViews.preview` calls.
- **OpenVibe.MediaHub (openvibe.video):** `card()` in `server/video/pages.js` puts the attributes on `article.ovv-card`
  and `data-ov-preview-box` on `.ovv-card-media`. A recording (`vodCard`, `feedCard` with kind `vod`) and a clip
  (`clipCard`, `feedCard` with kind `clip`) give `preview_url` as `data-ov-preview` and `preview_webm_url` as
  `data-ov-preview-webm`. A live card gives Live's DVR playlist as `data-ov-preview-hls` and `data-ov-preview-auto`, with
  `hlsSrc` set to its own `/vendor/hls.light.min.js`. A playlist row (`li.ovv-item-row`) gets the same attributes for
  its item, with `data-ov-preview-box` on `.ovv-item-media`. Holding a card on a phone then plays it instead of opening it.
