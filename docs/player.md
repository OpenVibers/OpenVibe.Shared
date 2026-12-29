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
  keys and touch, exactly as `video[data-ov-player]` gets them. Options are `OpenVibePlayer.enhance`'s.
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
- **float** (`ov-float.js`): off in every preset; `controls: { float: true }` or its `OVFloat.attach` options.

A name no part has is warned about in the console and left out; so is a part whose file did not load. An unknown preset
is warned about and is `recording`. `OVPlayer.use(name, { files, prepare?, mount(ctx, options) })` adds a part: `mount`
returns its teardown (or `{ api, destroy }`); `files` may be a function of `(ctx, options)`, `when(ctx, options)` false
leaves the part out without loading it, and `ctx.after(fn)` runs fn once every part is on. `OVPlayer.plan(preset,
controls)` says what a create would mount, and `OVPlayer.files(preset, { controls, data })` the files it would load.

## A live player that keeps its own picture

OpenVibe.Live's picture is WebRTC, HLS, FLV or JSMpeg, and a rewind plays the recording or an earlier part, each from
its own zero. Its host keeps the `<video>` and its own buttons, and takes the speed and the bar:

```js
OVPlayer.create(box, { preset: 'live', data: { timeline }, controls: { player: false,
    timeline: { mount: overlay, seek: (at, how) => dvr.go(at), playhead: () => dvr.at() } } });
```

`docs/player-demo.html?preset=live&host=1` is such a host. player.js can't sit on a picture it does not wrap yet, so
`player: false` keeps the host's own buttons and keys.

## Bytes before the first press

Minified and brotli, as `/shared` sends them, `ov-player-core.js` and every file its parts load, for a video with no
tracks and no hover pictures (`test/ov-player-core.test.js` holds them to `PLAYER_PRESETS` in `scripts/size-budgets.js`):

| Preset | 4.565.0 | Now |
| --- | --- | --- |
| `recording`, `clip` | 36,598 | 32,175 |
| `live` | 33,083 | 20,562 |
| `audio` | 23,112 | 20,562 |

Hover pictures add `ov-seek-preview.js` (1,970), captions `ov-captions.js` and its sheet (3,515).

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
