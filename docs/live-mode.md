# Live mode: private things stay off the screen while you are live

The owner, 01-01: while he is live on OpenVibe, Twitch or Kick, his messages should be covered, "smart and smooth", and
"anything else we can sync across all sites too". Live mode does this for every site in one way.

## For a site

1. **Leave it out on the server where you can.** Text nobody sends cannot leak from a page, JSON or push. OpenVibe.Chat
   does this for message lists (`server/chat/dm-cover.js`). Everything the page still shows goes through step 2.
2. **Mark what is private** with one attribute. The value says what it is:

   ```html
   <span data-ov-private="message">see you at 5</span>
   <p data-ov-private="mail">ann@example.com</p>
   <input data-ov-private="key" value="live_…">
   ```

   `mail` (e-mail addresses), `message` (unread message text, drafts, notification text), `key` (stream keys, API keys),
   `code` (one-time codes), `address` (IP and home addresses), `money` (balances), `name` (a real name).
3. **Turn it on:** `OpenVibeNavbar.init({ liveMode: true })`. Off by default. With it on, the bar loads `live-mode.js`
   for a signed-in person, and it asks Network whether they are live.

## What the person sees

- While they are live anywhere, `<html data-ov-live-mode>` is set. `theme-loader.css` covers every `[data-ov-private]`:
  the text is not painted, nothing inside it shows, and it cannot be selected or copied. The styles are in force before
  the first paint on every page (`shell.firstPaint()`, or `theme-first.js`).
- The next page load is covered from the first frame: `live-mode.js` keeps `ov_live_cover` (1 covered, 0 not), and
  `theme-first.js` reads it. A first visit to a site is covered from its first frame too, until Network answers, when the
  link came from a covered OpenVibe page (the carried look says `lc: 1`) or the person is signed in there
  (`ov_sso_hint=account`) and nothing is kept yet. A page that shows marked things without `navbar.js` loads
  `live-mode.js` itself, or that held cover stays.
- A marked picture (`<img>`, `<svg>`, `<video>`, `<canvas>`, a frame) is not painted at all, nor what a marked thing draws
  `::before` or `::after` itself.
- A quiet mark beside their picture says "Live: private things are covered". It opens the three choices.
- A tap on a covered thing shows it for 15 seconds. Only one thing shows at a time. A covered link opens on the next tap.
  A covered field still takes the focus.
- The choice is the display setting `cover`: While I am live (`auto`, the default), Always, or Never. It sits in the Look
  settings as "Cover private things" and goes with the other display settings to the account.
- A look carried by a link (`?ov_look=`) may turn the cover on, never off: a link's Never (or Auto over Always) is not
  the person's choice, on this site or in the account. The cover keeps its own date (`cat` in `ov_display`), when it was
  chosen here or taken from the account, so a record a link re-dated never sends an older cover over the account's.

## Live or not

- `GET {apiBase}/api/v1/me/live-now` with the person's token. The answer is `{ live }`, or Live's
  `{ openvibe, twitch, kick, youtube }`.
- It is asked once a minute at most for all of a site's tabs (`ov_live_now` in storage). A hidden tab does not ask.
- A 404 or 501 means Network cannot answer yet: no question for ten minutes.
- Any other failure keeps the last answer, so a network error never lifts the cover. So does a body that says neither
  `live` nor a place (`null`, a list, `{}`).
- The answer is kept per person: the `usr_…` subject, or the account's id when the data has none.
- A `live-mode.js` that fails to load is tried again (after 15, 30 and 45 seconds).
- A page with a realtime connection can push the answer sooner:
  `document.dispatchEvent(new CustomEvent('ov:live-now', { detail: { live } }))`.
- Signing out forgets both keys.
