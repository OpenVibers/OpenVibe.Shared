# OVFlow: where a stream goes and how much of the line it uses

`ov-flow.js` (with `ov-flow.css` beside it) draws the picture of a stream for Live's Restream tab, openre.stream,
openvibe.link and the admin page: the stream comes in on the left, runs through the machine that sends it, and goes
out as one line to each place. A line is as thick as what it uses, in the platform's colour, moves while it sends,
turns amber when it retries and stops when it is off. Under it is one bar: the upload in use, the line's measured
upload, and the limit as a handle to drag. While somebody drags, the words under it say at once what would happen:
"6 Mbit/s: Twitch, Kick and YouTube fit, TikTok waits".

```html
<div id="flow"></div>
<script src="/shared/ov-flow.js"></script>
<script>
  const host = document.getElementById('flow');
  const flow = OVFlow.mount(host, {
    source: { name: 'OBS', icon: 'video' },          // a glyph name
    machine: { name: 'My PC', icon: 'computer' },    // OpenVibe's machines, an official node, a person's own
    places: [
      { id: 'feed', name: 'OpenVibe', icon: 'openvibe', state: 'live', mbps: 4, wants: 4 },
      { id: 7, name: 'Twitch', icon: 'twitch', state: 'live', mbps: 6, wants: 6 },
      { id: 8, name: 'TikTok', icon: 'tiktok', state: 'waits', mbps: 0, wants: 4, why: 'Over your limit' },
    ],
    limit: 12,          // Mbit/s; null for none
    measured: 20,       // what the line can send, Mbit/s
    history: [9, 10, 10, 11],   // upload in use over the last minutes, oldest first
  });
  host.addEventListener('limit', (e) => e.detail.done && save(e.detail.limit));   // while dragging, and at the end
  host.addEventListener('place', (e) => openPreview(e.detail.id));
  host.addEventListener('toggle', (e) => setOn(e.detail.id, e.detail.on));
  // later: flow.update(next) with what is true now; flow.destroy()
</script>
```

- **Data in, events out.** The part fetches nothing and changes nothing: the page sends what it wants and calls
  `update()` with what the sender says is true. A limit is held by the sender, never only by the page.
- **`OVFlow.plan(places, limit)`** is the one pure function behind the words: places in the person's order with the
  OpenVibe feed (icon `openvibe`) always first; from the first place that does not fit, every later one waits, so the
  last in the order waits first; the feed goes even over the limit. It returns `{ fit, wait, used, over, words }`.
- **States:** `live` (sends), `retry`, `waits`, `off`. `mbps` is what a place uses now, `wants` what it needs to send.
- **Many places.** From 8 on, the feed and the ones that need a look (retrying, waiting) come first, six rows in all, and
  the rest are one group that opens to a list under the picture.
- **Marks and colours** are ov-connectors.js's (`OVConnectors.get`, `OVConnectors.tint`); ov-flow.js loads it from beside
  itself when the page has not.
- **Cheap.** The beads move two steps a second by one attribute on each picture, never while the page is hidden or the
  picture is off screen: 12 places use under 2 % of a 4×-throttled main thread (`test/flow-chrome.test.js`). Calm moves
  them half as fast, Off holds them still.
- **Reading it.** Every place is a button (44 px) with its name and rate, every switch a real switch; the limit is a range
  (drag, arrow keys) and a number field that do the same; a table for screen readers says it all again.
