# A chat line drawn on the server

A page of chat lines that people, search engines and readers without script read (OpenVibe.Chat's `/logs`) draws its
lines with the same row as the chat itself. There is one description of a room line, `roomRow()` in `messages.js`:

- in a page, `OVMessages.render(list, { view: 'room', messages })` draws with it;
- on a server, `openvibe-shared/messages-server` runs the same `roomRow()` on linkedom and returns the finished,
  escaped HTML: the same elements, classes and styles.

`test/message-row.test.js` holds both to the same HTML for thirty invented lines of every kind, including hostile markup
in every field. `test/message-row-chrome.test.js` shows the printed lines at 390 and 1280 px, dark and light, lets the
script take them over, and checks that no line moves.

## The three lines a log page needs

```js
const { listHtml } = require('openvibe-shared/messages-server');                                    // the route
`<link rel="stylesheet" href="${serve.url('messages.css')}"><link rel="stylesheet" href="${serve.url('ov-linkcard.css')}">`   // <head>
`${listHtml(rows, { emotes, label: 'Global, 30 December' })}`                                       // where the lines go
```

`rows` are the messages the chat already sends (the object `render()` takes). `emotes` is the list `OVEmotes.list()`
gives (`[{ code, url, title }]`; only an https or same-site picture is drawn). The list is an
`<ol class="ovm-messages" data-view="room">`, so it scrolls and wraps like the chat. On a phone the words wrap under the
name, and nothing scrolls sideways.

## What a line shows

| Part | From the message | Drawn as |
| --- | --- | --- |
| Time | `created_at`, `at` or `timestamp` | `<time datetime>` in UTC, 24-hour words (`locale`, `timeZone` change it) |
| Name | `username` (with `display_name` by the network's name rule), else `display_name`, `anon_id` | `.ovm-room-author`: its person's hue, `profile_color` when it is a `#hex`, `data-ov-subject` so the name wears its effect |
| Anon | no account, no platform | `.ovm-room-author.is-anon`, in muted words |
| Rank | `role` / `user_role`: `admin`, `global_mod` | `.ovm-rank` (`staff`, `mod`) before the name |
| Source | `source_platform`, or a `[Twitch] ` tag on the name | `.ovm-from[data-from]`: the brand's drawing from brands.js, named "From Twitch"; a platform not on the list draws no badge, and a relayed line drops its tag |
| Reply | `reply_to: { username, message, removed }` | `.ovm-reply` above the line, one line long |
| Words | `message` / `text`, `mentions` | links as `.ovm-link`, mentions as `<a data-ov-mention="usr_…">` with no address until the page's `items.js` gives it the person's current `/@handle` (never the handle in the words, which a rename can pass to someone else; unresolved, it stays words). A row that stays on the page is pointed again by its subject whenever the page is decorated again and before it is followed once its read is over 60 s old, so it never keeps an address that now opens someone else; unresolved then, its address is cleared, `dir="auto"` for right-to-left words |
| Emotes | whole-word codes in `emotes` | `<img class="ovem">` with the code as its text |
| Covered words | `██████` as the chat gives it | `.ovm-bar`, read as "covered words" |
| Deleted | `is_deleted` / `deleted_at` | the line keeps its place, "Message deleted", no cards or actions |
| Edited | `edited_at` | the quiet "edited" word |
| Link cards | `embeds` (at most 3) | ov-linkcard.js's own `html()`, the plain card that needs no script |

## Taking it over in the page

Nothing has to run: the page is complete without script. A page that wants the chat's actions (reply, copy…) loads
`messages.js` (with `ov-linkcard.js`, which takes away a card's picture that does not load, and `brands.js`, so a relayed
line drawn later wears its platform's drawing as the server's do, not its letters) and hands over the same messages:

```js
OVMessages.adopt(document.querySelector('.ovm-messages'), { messages, me, actions: ['reply', 'copy'], onAction });
```

`adopt()` adds the action cluster (it floats, so no line moves), a tap to show it on a phone, and each name's effect.
It never draws a line again. A line is matched to its message by its id alone: a line printed as deleted, whose id
two messages share (`7` and `"7"` are one id), or whose id is printed on another line too, gets no actions, and
`adopt()` run again with new messages first takes away what it added before (its buttons and its open state). The buttons are out of sight, not gone: Tab reaches them, and their focus shows them.
New lines that come later are drawn with `render()` or `roomRow()` (with its cards from `ov-linkcard.js`), so they look
the same.
