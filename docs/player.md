# One player (`ov-player-core.js`)

One set of media controls for every site, built from the parts Shared already has (plan-one-player §4). A page asks for
a preset; the player loads only the parts that preset needs, from beside itself, when the page asks. No page loads it
first, so no home page grows.

```html
<div class="watch"><video playsinline preload="metadata" src="…"></video></div>
<script src="/shared/ov-player-core.js" defer></script>
<script type="module">
const p = OVPlayer.create(document.querySelector('.watch'), {
    preset: 'recording',
    controls: { float: true },                       // a part on (true or its options) or off (false)
    data: { framesUrl: 'https://openvibe.media/v1/timelines/med_…', chapters: [{ at: 0, title: 'Hello' }] },
});
await p.ready;              // every part is on; p.parts names them
p.part('timeline');         // a part's own handle (OVCaptions, OVFloat, the OpenVibePlayer api…)
p.destroy();                // every part gone, their listeners too; the <video> as it was
</script>
```

| Preset | Parts | Options and data |
| --- | --- | --- |
| `recording` | prefs, player, captions, timeline (vod) | `data.framesUrl` (hover pictures), `data.chapters` `[{ at, title }]` in ms, `data.tracks` (captions), `data.durationMs` (the length until the video says its own) |
| `clip` | prefs, player, captions, timeline (vod, no chapters) | `data.framesUrl`, `data.tracks`, `data.durationMs` |
| `live` | prefs (`liveEdge`), player, timeline (live) | `data.timeline` (the host's `{ start, ranges, liveEdge, … }`; without it the player's own bar stays), `data.startMs` (the wall clock at the video's zero) |
| `audio` | prefs, player (labelled "Sound player"), captions | `data.tracks` |

The parts, each a file that works on its own too:

- **prefs** (`player-prefs.js`): the person's speed, volume and mute are put on the media and kept (`OVPlayerPrefs`,
  same keys as today; per setting the newest choice wins). Only a value the person chose is put on the media, and a value
  is written only when the media moved: putting a kept value back is not a new choice, so an older device's speed never
  beats a newer one. A speed the person picks while the later parts still load is kept and stays on the media. A choice
  made on another tab or device is put on the media too. A page's own mute (the `muted`
  attribute, autoplay) stays, and is not kept as the person's. A site needs no sync of its own.
  - `liveEdge: true` (on in `live` only): the kept speed plays on a rewind, the live edge plays 1x, and a speed picked
    there is kept for the next rewind. `controls: { prefs: { liveEdge: false } }` puts the kept speed on live too.
- **player** (`player.js`, `player.css`): play, the bar, volume, time, captions and AD buttons, speed, PiP, fullscreen,
  keys and touch, exactly as `video[data-ov-player]` gets them. Options are `OpenVibePlayer.enhance`'s, plus `narrow`
  (recording and clip: 520), the width at or under which the picture gets one slim row (below).
- **captions** (`ov-captions.js`): `OVCaptions.attach` on the player; its options are attach's. It loads only when there
  is something to caption: `data.tracks` (or `tracks`), `live: true`, or a captions or subtitles track on the media. A
  video without any gets no captions file and no CC button; player.js's own CC serves a track that comes later.
- **timeline** (`ov-timeline.js`, `ov-seek-preview.js`): the seek bar with hover pictures takes the player's scrubber's
  place once its look has loaded. Options are `OpenVibeTimeline.create`'s (`stepKinds`, `labels`, `onAction`,
  `broadcastId` …). `ov-seek-preview.js` loads only with `data.framesUrl`; a live player without `data.timeline` keeps
  the player's own bar and loads neither. With `data.durationMs` the bar stands before the video knows its length
  (`preload="none"`, a long fragmented MP4). The bar's kept place (under `broadcastId`, or the `position` option) is
  played from when it binds. A seek made before the video knows its length is kept and done once it does.
  - `seek(atMs, how)`: each seek goes to the host, and the bar never sets the video's time itself (a rewind that
    changes the source or the part). `controls: { timeline: { seek: (at) => dvr.go(at) } }`
  - `playhead()`: where the host is, in ms on the bar's clock, read on each `timeupdate`; `p.part('timeline').setPosition(ms)`
    gives it at any other time. `controls: { timeline: { seek, playhead: () => part.zero + video.currentTime * 1000 } }`
    The host's place also says whether the player is at the live edge, either way: a host that starts behind it, or
    rewinds with its own buttons, gets the kept speed. A scrub in hand is not moved, and while a seek is on its way a
    place on the other side of the live edge from it, within 10 s of where the host was before, is the old one and waits.
  - `mount`: the element the bar goes in (the host's overlay on the picture) instead of the player's scrubber.
    `controls: { timeline: { mount: document.querySelector('.overlay') } }`
  - `ranges()`: the host's timeline (`{ start, ranges, liveEdge, markers, … }`, as `data.timeline`), read when the bar
    starts and on each `timeupdate`. A new object draws the bar again; the same object costs nothing, so a host keeps one
    and makes a new one only when its parts or its live edge change. `p.part('timeline').setTimeline(t)` gives one at any
    other time. Until there is one, a live player keeps its own bar and the timeline draws nothing; the first one puts the
    bar up. With `ranges` the timeline part loads even without `data.timeline`.
    `controls: { timeline: { seek, playhead, ranges: () => dvr.model() } }`
  - Highlights are the timeline's `markers` (`{ at, label, kind: 'highlight' }`): ticks on the bar, named in the hover
    picture, and the steps of Previous and Next moment (`stepKinds: ['highlight']` steps only them).
  - LIVE and "Copy link to this moment" go through the host too: LIVE is a seek to the bar's live edge (`seek(liveEdge,
    'button')`), and the link is the moment the host's `playhead` says, as `?t=<ISO>` on the page's address (or the
    `shareUrl(at)` option's). `onAction('golive' | 'share', at, url)` follows each.
  - `framesAt(at)`: hover pictures for each recording part. It returns `{ frames, offset }`, the frames index of the part
    that holds `at` and where that part's own 0 is on the bar (in ms), or `null`, which falls back to the one index
    (`data.framesUrl`, or the timeline's `frames`). Each part's pictures are found from its own 0, and the sheets near the
    pointer are loaded ahead from that part's index. It is an `OpenVibeTimeline.create` option, so a bar without the
    player takes it too. `controls: { timeline: { framesAt: (at) => dvr.picturesAt(at) } }`
  - The preview above the pointer, at a moment with no picture (see "The preview above the pointer" below):
    `emptyPicture: 'time'` shows the time and its chapter with no box, `'box'` keeps the quiet glyph box.
    `controls: { timeline: { emptyPicture: 'time' } }`, and `p.part('timeline').timeline.repaintPreview()` draws the
    open one again.
- **float** (`ov-float.js`): off in every preset; `controls: { float: true }` or its `OVFloat.attach` options.

A name no part has is warned about in the console and left out; so is a part whose file did not load. An unknown preset
is warned about and is `recording`. `OVPlayer.use(name, { files, prepare?, mount(ctx, options) })` adds a part: `mount`
returns its teardown (or `{ api, destroy }`); `files` may be a function of `(ctx, options)`, `when(ctx, options)` false
leaves the part out without loading it, and `ctx.after(fn)` runs fn once every part is on. `OVPlayer.plan(preset,
controls)` says what a create would mount, and `OVPlayer.files(preset, { controls, data, canvas })` the files it would load.

## A live player that keeps its own picture

OpenVibe.Live's picture is WebRTC, HLS, FLV or JSMpeg, and a rewind plays the recording or an earlier part, each from
its own zero. Its host keeps the `<video>` and its own buttons, and takes the speed and the bar:

```js
OVPlayer.create(box, { preset: 'live', data: { timeline }, controls: { player: false,
    timeline: { mount: overlay, seek: (at, how) => dvr.go(at), playhead: () => dvr.at() } } });
```

`docs/player-demo.html?preset=live&host=1` is such a host. With `player: false` it keeps its own buttons and keys.

### The shared bar on the host's picture

The same host can take the shared row instead, and the picture still never moves. Each option is off by default, so
Media and Video get the player exactly as before:

```js
const p = OVPlayer.create(box, { preset: 'live', data: { timeline }, controls: {
    player: { inPlace: true, live: true, fullscreen: stage, buttons: [statsBtn, clipBtn, robotBtn, chatBtn, popOutBtn] },
    captions: { live: true },
    timeline: { seek: (at) => dvr.go(at), playhead: () => dvr.at() } } });
// a new method or a reconnect puts a new <video> in: the same bar follows it
p.setMedia(nextVideo);
```

- `inPlace`: the `<video>` stays where the host put it, not wrapped, so the mini player and picture in picture can
  move it. The controls are a layer over it in `mount` (else the video's parent). The host keeps the source, its
  loading, its poster and its glow.
- `buttons`: the host's own buttons, in the host's order, in the shared row after the time. `p.part('player').slot` is
  the element that holds them, so more can go in later. A row that holds them wraps on a phone (with the live
  timeline in it, see below, it stays one row).
- `fullscreen`: the element Fullscreen fills (the stage with its chat), instead of the player alone. Without it an
  in-place player fills the nearest element that holds both the picture and its controls, never the controls alone.
- `live`: J, L, 0-9 and the left and right arrows don't seek (the host may use the arrows for its own keys), and the
  stall guard is off.
- `inPlace` with `live`: a click, a double click and a tap on the picture are the host's. The player does not play,
  pause, skip, unmute or go full screen on them; a press on the picture only shows the row. The row's own buttons and
  keys work as before. Without `live`, a click on the picture still plays or pauses and a double click fills the screen.
- With `inPlace` no frame is copied from the picture (no canvas and no JPEG every second): the host shows its own
  poster and its own last frame, so the player's poster layer is never shown.
- With `inPlace`, captions the host pushes (`captions: { live: true }`) use the row's CC button.
- With `inPlace` and the live timeline in the row (the `timeline` part with no `mount`), the bar fits a phone-wide
  picture (`ov-player-row.js` and `ov-player-row.css`, loaded only with `inPlace`):
  - The timeline's buttons and the player's share one row under the track, and no strip is kept above the track: its
    hover picture floats over the picture. The player's time readout steps out (the timeline says where the picture is).
  - What does not fit goes into the player's own menu (the one CC opens), behind a More button (⋯) before Full screen.
    It folds first Share, Start, Previous and Next moment and Catch up, then the host's buttons from the last, then
    picture in picture, speed, captions and audio description, and last Back 10 s. Play, the sound, Go live and Full
    screen always stay in the row. The buttons in the menu are the same elements, so a press does what it did, and they
    keep the row's order. A press in the menu or anywhere else, or the controls fading, closes it; Escape closes it
    and goes back to More.
  - On a phone (520 px or less) the track is 16 px high, like the player's own, and the line of times under it steps
    out. Then the middle of the picture, and 60 px above the track, stay the host's at 320 and 390 px: a finger there
    never lands on the track.
  - The big Play button stands above the row, never on the track. Without the timeline in the row nothing changes:
    no More, no menu, and the row wraps as before.
- `canvas: { play, pause, volume, mute, paused }` (a `create` option, next to `controls`): the picture is a `<canvas>`
  (JSMpeg). `ov-player-canvas.js` loads, and only then. Play, pause, volume (0 to 1) and mute (true or false) go to the
  host's functions, each only when it changes. `paused` (a function or a boolean) says how it starts. There is no
  speed and no picture in picture. A canvas has no clock of its own, so a line the host pushes runs on the time since
  the captions started and ends on time (a 4 s line is gone 4 s after it was pushed). A `play` that throws, or returns
  a promise that rejects, leaves the picture paused and the bar on Play.
- `p.setMedia(next)`: the host replaced its element. The volume, the mute and the speed go over to the new one, and
  every part follows it: the same bar (it never blinks, and focus stays), the same captions with the line on screen
  (it keeps its own end even when the new element's clock starts again at 0), the timeline. The old element is left with no listener. An element another player already drives is refused, and nothing on it
  changes. `OpenVibePlayer`'s own `api.setMedia(next)` moves only the
  controls.
- `p.part('player').wake()` (`OpenVibePlayer`'s `api.wake()`): shows the row and starts its fade anew, just as a
  pointer moving over the player does. A host that keeps the picture's presses for itself calls it on its own pointer,
  touch or key, so it does not have to send a made-up `pointermove`. A press on a row that is still fading in only
  shows it, as before, and so does a press that began on the host's layer while the row was hidden and is let go over
  a button that has since appeared. A press that began on the whole row still counts when the row fades out under it
  and a small move shows it again. It returns the player. `test/player-api-wake-chrome.test.js` covers it.
  Older hosts can still wake the row by dispatching a plain `Event('pointermove')` on `api.root`: the signal does not
  need coordinates or a trusted pointer event. It wakes the row only, not playback. Prefer `api.wake()` in new code;
  `test/player-legacy-wake-chrome.test.js` holds the older host contract.
- The row's glyphs (play, pause, the sound in all its states, captions, picture in picture, full screen) are the
  registry's solid drawings, 22 px in a 40 px button (44 px on touch), with the time's shadow centred under them. A
  host's own registry glyphs in the row (Live's quality and clip) show their solid drawing too, unless the person chose
  line icons. `test/player-row-solid-chrome.test.js` measures the contrast over a white, a green and a black picture.

`docs/player-demo.html?preset=live&host=1&bar=1` is such a host (add `&canvas=1` for a canvas).
`?preset=live&host=1&feed=1` feeds the bar as Live's rewind does: its ranges come a moment later (`ranges()`), its
highlights are markers, and its two recording parts each have their own hover pictures (`framesAt`).
`test/ov-player-host-feed-chrome.test.js` runs both at 390 px (touch) and 1280 px (mouse). `test/ov-player-core-chrome.test.js`
holds the one row at 320, 390 and 1280 px, with a mouse and on touch: every control lies whole on the picture and on no
other, each is 44 px high on touch, what is left over is behind More and still works, and a press in the middle of the
picture and 60 px above the track is the host's.

### A recording or a clip on a phone

On a phone-wide picture (520 px or less, the player's own width) a recording or a clip has the same one row
(`ov-player-row.js` and its sheet), instead of the track with its times, the timeline's buttons and the player's row:

- Under the track (16 px high, the timeline's or the player's own scrubber): Play, the sound, the time, Back 10 s when
  it fits, More and Full screen. On a touch screen the volume slider steps out (the phone's buttons set the volume), so
  Back 10 s fits at 320 px.
- Share, Start, Previous and Next moment, the captions, audio description, speed and picture in picture are always in
  More's menu. Escape or a press outside closes it.
- The bar covers 78 px of the picture on touch (74 with a mouse): at 390 px, a 201 px picture keeps 123 px clear. The
  hover or drag picture then has room for a picture beside its time, above the finger, inside the player.
- The files load only when the picture is that narrow. A picture that turns phone-wide later (a window made narrow, a
  phone turned upright) loads them then; one that grows gets the full bar back. Each way the place, the sound and the
  focus stay: a focused button keeps the focus, or More gets it when the button went into the closed menu.
- Wider than 520 px nothing changes: at 521 and 1280 px the player is pixel for pixel as before.
  `controls: { player: { narrow: 0 } }` keeps the full bar at every width.

`docs/player-demo.html?preset=recording&edge=1` runs the picture edge to edge, and `&timeline=0` leaves a recording the
player's own scrubber. `test/ov-player-core-chrome.test.js` (checkPhone, checkTurn) holds it at 320, 390, 520, 521 and
1280 px, mouse and touch, dark and light, for a recording with and without a timeline and for a clip.

### A host's own timeline box

A site may keep the timeline (`OpenVibeTimeline.create`) in a box of its own (OpenVibe.Video: the track and a line of
text in the bar where the scrubber was, the timeline's buttons in its own ⋯ menu in the row). The one row works with it:

- Any child of the bar but the row, whatever its class, and anything in the row that holds a track (`.ovtl-track`) get
  the whole line above the buttons. A track never ends up beside them.
- Each timeline button says what it is in its class (`ovtl-start`, `ovtl-back`, `ovtl-prev`, `ovtl-next`,
  `ovtl-catchup`, `ovtl-share`; Go live `is-golive`). The row finds them wherever the host keeps them, and a missing one
  changes nothing. On a phone they fold into the one More. They are the same elements, moved, so their handlers,
  disabled states and copy feedback stay.
- A host's piece they leave with no control (its own menu: a `<details>` with only its `<summary>`) steps out
  (`.ov-player-emptied`) while they are away. It comes back with them when the player grows, and if the focus was on a
  button that went back into the closed menu, it lands on the menu's opener.
- Back 10 s, out of sight in such a menu, comes to the row after the time while it fits.

`docs/player-demo.html?preset=recording&edge=1&box=1` is a host shaped like Video's.
`test/ov-player-row-hosts-chrome.test.js` holds it at 320, 390, 520, 521 and 1280 px, fine and coarse. It also fails
when any host's track (the shared box, the live bar in place, the host's own box) is narrower than half of its player.

### The strip above the track

In every player the seek bar in the bar keeps a strip above its track for the hover picture. A press on that strip,
or where the hover picture floats, is the picture's: a recording plays or pauses, an in-place live picture is the
host's. Only the track and the buttons take a press. Media and Video keep today's look, at 1280 px and on a phone: the
strip, the bar and the buttons are where they were.

### The preview above the pointer

The card over the bar says the time under the pointer, with its picture when there is one (`ov-timeline.js`):

- **A moment with no picture.** `emptyPicture: 'time'` shows the time, its words and the chapter the moment is in, with
  no box. `emptyPicture: 'box'` keeps the quiet glyph box where the picture would be. Unset, a host that gives any
  picture source (`frames` or `thumbs` in the timeline, `thumbAt`, `framesAt`, `framesUrl`) keeps the box, and one that
  gives none gets the time alone, as it never had a picture to show.
- **Under a finger** it ends at least 24 px above the finger and inside the player and the window. It tries its smaller
  sizes first (the picture beside the time, a smaller picture, the time alone); only when not even the time fits that
  far up does it come down, never out of the player or the window. Under a finger it fades in place instead of rising
  into it.
- **`tl.repaintPreview()`** draws the open card again where it is, and asks for its picture again: a host whose
  `thumbAt` has since seen that picture fail returns `null`, and the picture goes without the pointer moving. It returns
  `false` and draws nothing when no card is open. There is no timer: the host calls it when it knows (an image's
  `error`, a frames answer that changed).

How each host uses it:

| Host | Picture source | Without an option |
| --- | --- | --- |
| OpenVibe.Media (`pages.js`, `OVPlayer.create`) | `data.framesUrl` on every item | the box, as before |
| OpenVibe.Video (its own timeline box) | the source it gives `OpenVibeTimeline.create` today | with a source, the box, as before; `emptyPicture: 'time'` for the time alone |
| `OVPlayer.create` | `data.framesUrl` | with it, the box, as before; without it, the time alone. `controls: { timeline: { emptyPicture: 'box' } }` keeps the box |
| OpenVibe.Live (`thumbAt`, its own resolver) | `thumbAt` | the box; `emptyPicture: 'time'` and `repaintPreview()` from its picture's `error` |

## Bytes before the first press

Minified and brotli, as `/shared` sends them, `ov-player-core.js` and every file its parts load, for a video with no
tracks and no hover pictures (`test/ov-player-core.test.js` holds them to `PLAYER_PRESETS` in `scripts/size-budgets.js`):

| Preset | 4.565.0 | Now |
| --- | --- | --- |
| `recording`, `clip` | 36,598 | 33,719 |
| `live` | 33,083 | 21,820 |
| `audio` | 23,112 | 21,820 |

Hover pictures add `ov-seek-preview.js` (1,970), captions `ov-captions.js` and its sheet (3,515), a canvas
`ov-player-canvas.js` (about 700). The shared bar on a host's picture added 881 to every preset, in the core,
`player.js` and `player.css`. A host's own ranges and hover pictures for each part, with the picture left to an in-place
live host, added 93 to `live` and `audio`, and 138 to `recording` and `clip` (with `ov-timeline.js`). The strip above
the track left to the picture, and loading the one row with `inPlace`, added 14 to each preset: player.css lost the
declarations a later rule with the same selector always overrode, so the budgets hold. The one row itself is in
`ov-player-row.js` and its sheet, which only an `inPlace` player loads. The one row on a phone-wide recording or clip
added 156 to each preset, in the core (the row's own files load only on such a picture). The preview with no picture
(the time and its chapter, no box), `repaintPreview()` and its fade under a finger added 208 to `recording` and `clip`,
in `ov-timeline.js` and its sheet.

Nothing a site uses today changes: `video[data-ov-player]`, `OpenVibePlayer.enhance`, `OpenVibeTimeline.create`, the
class names, the keys and the saved settings are the same, and `OVPlayer` calls them.

## Hover pictures (`ov-seek-preview.js`)

`OVSeekPreview.load(url, { onChange })` reads Media's timeline snapshot and gives the bar its pictures: the frames
index, one sprite (`thumbs`), or a WebVTT storyboard (`thumbnails.vtt_url`, each sheet measured from its image). A failed
answer or an index still `pending` is asked again after 2, 5, 15, 30 and 60 s. Whatever fails, the state is `time`:
the bar shows the time alone and still seeks. `OpenVibeTimeline.create(el, { framesUrl })` uses it when the page has
it (`tl.preview()` says the state). Pictures in the timeline itself (`frames` or `thumbs`, at create or in a later
`tl.setTimeline`) win: an answer that arrives after them is kept for a timeline with none, never painted over them. Its pure helpers (`readIndex`, `parseStoryboard`, `absolutize`, `retryUrl`) are
exported for players that draw their own bar.

## Try it

`docs/player-demo.html`: serve the package root and open `/docs/player-demo.html?preset=live`; add `&src=` (a video),
`&frames=` (a timeline address) and `&float=1`. `test/ov-player-core-chrome.test.js` runs it for every preset at 390 and
1280 px, dark and light: every control is there, does what it says, and nothing covers the picture.
