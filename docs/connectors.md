# Connectors: linked accounts and outside places

`ov-connectors.js` (with `ov-connectors.css` beside it) draws one card per place a person has linked: where a stream
goes out to (Twitch, YouTube, Kick, RobotStreamer, any RTMP or SRT address), the accounts an app acts as (Discord,
GitHub, Google), storage, AI keys, payments, webhooks. Every site draws them the same way: Live's Restreams, OpenRestream
(openre.stream), Network's connected accounts, an app's integrations.

```js
OVConnectors.render(document.getElementById('restreams'), [
    { id: 11, connector: 'twitch', title: 'Main channel', account: '@OpenVibeLive',
      state: { tone: 'live', text: 'Live · 1h 12m · 40 watching' }, on: true,
      chips: [{ text: 'Chat', glyph: 'chat', title: 'Chat comes into your chat' }],
      actions: [{ label: 'Edit', glyph: 'pencil', run: (it) => edit(it.id) },
                { label: 'Remove', glyph: 'trash', danger: true, run: (it) => remove(it.id) }] },
], {
    add: { label: 'Add a platform', hint: 'and any RTMP or SRT address', connectors: ['twitch', 'youtube', 'kick'], run: openAddSheet },
    onToggle: (on, it) => api(`/restream/destinations/${it.id}`, { method: 'PUT', body: { enabled: on } }),
});
```

- **The card:** the connector's mark (its logo through `data-ov-brand`, else a glyph), the place's name, the account it
  is linked as, and what it is doing now. Tones: `live`, `busy`, `bad`, `off`, `ready`, `linked`.
- **The switch** appears when `on` is true or false. It changes at once and calls `onToggle(on, item)`; a rejected
  promise puts it back. While the call is out, a redraw of the same place (same connector and `id`) shows the asked-for
  state, busy, and takes no second tap; the answer paints the card that is on the page. A poll loop should stamp each
  redraw with when its request was sent (`render(host, items, { asOf: Date.now() at the poll's request })`): a place
  then keeps a fence, the newest thing known about it (a write that succeeded, or a stamped poll), and a poll older
  than the fence draws the fence's state, however late it comes back and whatever came between (a poll that agreed, a
  refused write). A redraw without `asOf` cannot be ordered: for ten seconds after a write it draws the written state,
  agreeing or not, and after that what it says.
- **The ⋯ menu** holds the actions. It opens beside its button as a popover (above a modal dialog or a Kit sheet and
  still inside it), moves with the arrow keys, closes on Escape (which stops at it), a tap elsewhere, or its button
  hidden or removed, and gives focus back. Tab and Shift+Tab close it and move on from its button. A redraw of its own
  list opens it again on the same item; another list's redraw leaves it alone. The same item is the same card (connector
  and `id`) and the same action (its `id`, else its words when no other action has them): when that action is gone or
  cannot be told apart, focus goes to the ⋯ button, when the card is gone, to the list, never to whatever now stands in
  its place. A card without an `id` is never surely the same place: a redraw opens no menu on it and gives its switch's
  or action's focus to its ⋯ button (the one card that looks the same), else to the list. A hidden (by `hidden`,
  `display`, `visibility` or `content-visibility`, with or without `checkVisibility`), inert or removed button closes
  its menu at once, and its items run nothing.
- **A note** across the card's foot says what is wrong and offers the way out (`note: { tone: 'bad', text, action }`).
- **The add tile** ends the list: a plus, the label, the marks of what can be added.
- **Once per tap:** the note's way out, a ⋯ menu's action and the add tile run once for a double click. When `run`
  returns a promise, its button is busy (`aria-busy`) until it settles and runs nothing meanwhile, also on a card a
  redraw drew for the same place (same connector and `id`; a menu action also by its `id`, else its words), on a card
  the run itself redrew before its first `await`, and on the add tile a redraw of the same list drew.
- **Connectors** are a registry: `OVConnectors.register('mastodon-social', { name, kind, color, brand | glyph })` adds one
  for every card on the page. Kinds: stream, social, chat, code, account, storage, ai, payment, webhook, device, custom.

Everything is DOM nodes with text set as text. A connector's colour tints its card; a near-black brand (GitHub, X)
takes the accent. Motion follows `html[data-ov-motion]`. Tested in `test/connectors-chrome.test.js` and
`test/connectors-a11y-chrome.test.js` (real keys and pointer, dialogs, redraws, contrast in Paper and Vibe).
