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
| `recording` | prefs, player, captions, timeline (vod) | `data.framesUrl` (hover pictures), `data.chapters` `[{ at, title }]` in ms, `data.tracks` (captions) |
| `clip` | prefs, player, captions, timeline (vod, no chapters) | `data.framesUrl`, `data.tracks` |
| `live` | prefs, player, timeline (live) | `data.timeline` (the host's `{ start, ranges, liveEdge, … }`; without it the player's own bar stays), `data.startMs` (the wall clock at the video's zero) |
| `audio` | prefs, player (labelled "Sound player"), captions | `data.tracks` |

The parts, each a file that works on its own too:

- **prefs** (`player-prefs.js`): the person's speed is applied and kept (`OVPlayerPrefs`, same keys as today).
- **player** (`player.js`, `player.css`): play, the bar, volume, time, captions and AD buttons, speed, PiP, fullscreen,
  keys and touch, exactly as `video[data-ov-player]` gets them. Options are `OpenVibePlayer.enhance`'s.
- **captions** (`ov-captions.js`): `OVCaptions.attach` on the player; its options are attach's.
- **timeline** (`ov-timeline.js`, `ov-seek-preview.js`): the seek bar with hover pictures takes the player's scrubber's
  place once its look has loaded. Options are `OpenVibeTimeline.create`'s (`stepKinds`, `labels`, `onAction` …).
- **float** (`ov-float.js`): off in every preset; `controls: { float: true }` or its `OVFloat.attach` options.

A name no part has is warned about in the console and left out; so is a part whose file did not load. An unknown preset
is warned about and is `recording`. `OVPlayer.use(name, { files, prepare?, mount(ctx, options) })` adds a part: `mount`
returns its teardown (or `{ api, destroy }`), and `OVPlayer.plan(preset, controls)` says what a create would mount.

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
