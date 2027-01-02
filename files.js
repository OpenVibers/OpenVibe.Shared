'use strict';
// ═══════════════════════════════════════════════════════════════
// openvibe-shared/files — which files of this package are browser scripts.
// Sites serve exactly these at /shared/<file> (openvibe-sw.js at /openvibe-sw.js,
// same origin, scope "/"); everything else in the package is Node-only and must
// not be served. The size report and the browser-bundle test read this list too.
//
//   const shared = require('openvibe-shared/files');
//   app.get('/shared/:file', (req, res, next) => shared.isBrowserFile(req.params.file)
//       ? res.sendFile(shared.path(req.params.file)) : next());
//
// The same subpath reads files a person attached (files/, docs/files.md), loaded only when first used:
//   const model = require('openvibe-shared/files').read(bytes, { name: 'report.csv' });   // file-view@1
//   const copy = require('openvibe-shared/files').cover(bytes, { name: 'report.csv' });   // personal data covered
//   await require('openvibe-shared/files').readSafe(bytes, { name });   // the same in a thread with a hard stop: for a file somebody sent
// ═══════════════════════════════════════════════════════════════

const path = require('path');

const BROWSER = Object.freeze([
    'ov-ai-choice.js',      // the model chip and its choice sheet (openvibe-shared/ov-ai-choice)
    'navbar.js',            // shared top bar (eager on every site)
    'nav-icons.js',         // navbar glyphs beyond its own, fetched by navbar.js after first paint
    'theme-loader.js',      // applies the theme before first paint
    'theme-first.js',       // a person's own look before first paint, from what theme-loader.js kept (docs/first-paint.md)
    'ov-fold-first.js',     // in <head>: a page's blocks far below the first screen are folded until near (docs/fold.md); OVFold
    'ov-fold.js',           // opens the folded blocks as they come near; ov-fold-first.js loads it only when it folds a page
    'theme-try.js',        // the "Trying <theme>" bar (4.461.0), loaded by theme-loader.js only while a theme is being tried
    'footer.js',            // shared footer (also required on the server by frame.js)
    'shipped.js',           // "Recently shipped" from the network changelog (openvibe.blog)
    'notification-ui.js',   // bell + notification panel
    'live-mode.js',         // Live mode: private things covered while you are live; navbar.js loads it (liveMode: true)
    'notification-live.js', // the bell's realtime feed over OpenVibe.Events; notification-ui loads it on demand (realtime on)
    'action-center.js',     // the ✦ Action Center; notification-ui loads it on the first click
    'dock.js',              // the Dock and its pill; navbar.js loads it for a signed-in person
    'dock-mount.js',        // the Dock body inside another sheet; dock.js loads it on first mountInto
    'dock-runs.js',         // the Dock's content-aware Agents rows and overview, loaded with that tab
    'ai-marks-client.js',   // maker marks on a run receipt, loaded only in Agents
    'presence.js', 'purse.js', 'machines.js', 'ov-drop.js', 'mini.js', 'ov-tip.js', 'ov-trending.js', 'ov-compat.js', 'ov-agent.js', 'ov-tabs.js', 'ov-save.js', 'ov-chat-cards.js', 'overlay.js', 'nav-slots.js',          // your online status: the dot, the heartbeat, the picker; navbar.js loads it for a signed-in person
    'dock-vibe.js',         // the Dock's Vibe tab (L48 V2); dock.js loads it the first time the tab opens
    'dock-code.js',         // the Dock's Code tab (4.201.0); dock.js loads it the first time the tab opens
    'dock-timer.js',        // the Dock's timer (L48 R2); dock.js loads it while a timer runs or its menu opens
    'dock-share.js',        // the Dock's Send to… (4.144.0); dock.js loads it the first time something is sent
    'dock-card.js',         // a known OpenVibe link's card under a Dock message (4.147.0); loaded the first time one shows
    'dock-chat-edits.js',   // live edits in an open Dock DM; loaded with that conversation
    'ov-canvas.js',         // an agent's live panel (actor.canvas@1, 4.145.0); a page that shows canvases loads it
    'dock-actor.js',        // the Dock's Actor block (Actor v3 A3); dock.js loads it the first time the Actor tab opens
    'dock-agent.js',        // the Dock's agent view (K-D3); dock.js loads it the first time the Agents tab opens
    'dock-timeline.js',     // the Dock's one timeline (A6); dock.js loads it with the Agent panel
    'account-switcher.js',
    'user-card.js',
    'usernames.js',         // opt-in ASCII spelling and structured mention helpers
    'names.js',             // two-word names: read and drawn by every site, dealt by the server (OVNames, item 124)
    'name-art.js',          // a name draws its own picture: art(name) → SVG, mount() for the living one (OVNameArt, item 124)
    'faces.js',             // somebody without a picture wears their name's drawing: OV.face, OVFaces.paint / svg (item 124)
    'name-cards.js',        // three names dealt as living cards: mount(el, { cards, onPick, … }) (OVNameCards, item 124)
    'ov-user.js',           // public user-card read and opt-in mention/avatar hook; plain kit markup
    'ov-mark.js',           // the OV brand mark drop-in
    'ov-icon-picker.js',    // pick an icon from the glyphs: input[data-ov-icon-picker] (4.366.0; served from 4.366.1)
    'ov-glyphs.js',         // the network's own icons in place of Font Awesome's (built from glyphs.js; navbar.js loads it)
    'brands.js',            // brand logos (Simple Icons, CC0), fetched by ov-glyphs.js the first time a page shows one (4.72.0)
    'ov-look.js',           // the Look panel: themes, the season, more on openvibe.design (navbar.js loads it on first open)
    'ov-fx.js',             // the network's effects (data-fx): glint, glow, lift, press, ripple, tilt, reveal, count, confetti
    'ov-feed.js',           // one live feed (plan 5.1): kept rows, rows that slide in, merged repeats ×N, moving times (window.OVFeed)
    'ov-emotes.js',         // OpenVibe's emotes (plan 2.4): codes drawn as pictures in [data-ov-emotes], and the composer's OpenVibe row
    'ov-views.js',          // the two view counts (12-16): impressions, opens, previews, player heartbeats, counts and the real-numbers sheet; navbar.js loads it where a page has [data-ov-view]
    'player-prefs.js',      // the one set of player choices (M25): captions, volume, speed, quality… local + account-synced (OVPlayerPrefs); players load it before their first frame
    'ov-audio.js',          // the one sound player (OVAudio): a 48 px play button, the drawn wave, the words, a line plays from there; the same player as a Publishing audio block
    'ov-code-edit.js',      // a code editor on a plain textarea[data-ov="code"] (ask 170, CODE_EDIT): colours while typing, numbers, brackets, keys, mistakes; ov-forms.js loads it
    'ov-code.js',           // code in colour, with notes, marks and mistakes (ask 170): OVCode.block(text, info) in Node and here; colours a plain pre > code.language-…
    'ov-files.js',          // every file drawn the same way (ask 166): OVFiles.draw(file-view@1 model, options) → HTML in Node and here; enhance() adds sort, search, filters, copy, full size
    'ov-captions.js',       // captions drawn the same way in every player (M25): two-line rolling cards, speaker colours, sound descriptions, the CC language menu (OVCaptions)
    'ov-labels.js',         // content labels (L1): each viewer's show / blur / hide; navbar.js loads it when a page has [data-ov-labels]
    'ov-related.js',        // an item's relatives on the other OpenVibe sites (4.419.0, plan 10r c); navbar.js loads it when a page has [data-ov-related]
    'ov-analytics.js',      // the browser half of the shared analytics system (plan-analytics-1219): SPA routes, time/scroll, Web Vitals, JS errors, cross-site clicks; a site supplies endpoint or transport
    'ov-forms.js',          // OpenVibe's own select (a menu on a computer, a sheet on a phone); navbar.js loads it when a page has a form control
    'ov-qr.js',             // a QR code from a link, on the device: the Share sheet's QR code (ov-share.js loads it on first use)
    'ov-phone-deck.js',
    'ov-arrange.js',        // the Arrange editor (make your own controls, 2026-11-11): a person moves and resizes a surface's parts; a product loads it when Arrange is pressed
    'ov-arrange-core.js',   // openvibe-sdk/ui-layout for the browser, generated (scripts/build-arrange-core.js): the one validator
    'ov-locker-core.js',    // openvibe-sdk/locker for the browser, generated (scripts/build-locker-core.js): WebCrypto only, the SDK's own vectors
    'ov-locker.js',         // Locker in the browser (plan Q2): a locked item's card, making and unlocking your locker; crypto in ov-locker-core.js
    'ov-wallet.js',
    'ov-payments-note.js',  // what a page shows in place of a price while Billing takes no payments; the wallet sheet loads it
    'ov-find-core.js',      // openvibe-sdk/find for the browser, generated (scripts/build-find-core.js): the card's amounts by the SDK's factText
    'ov-find.js',           // OpenVibe Find (plan-find-1221 step 7): the one find box and result card; a site mounts it with its own endpoint
    'ov-tv.js',             // TV mode (plan 178): a remote's arrows move focus, distance text; navbar.js loads it where a site said tv: true and the browser opted in with ?tv=1
    'ov-scroll.js',         // OpenVibe's scrollbars (4.454.0): ‹ › on sideways strips, an overlay thumb on lists; navbar.js loads it where a page has [data-ov-scroll]
    'ov-view-switch.js',    // the view switcher remembered per place (R1220-0803-2): channel/forum/media/feed over ov-thread's views; a page loads it where it has [data-ov-view-switch]
    'ov-chat-embed.js',     // OpenVibe.Chat in any page (4.454.0): OpenVibeChatEmbed.mount(box, { path, shell: app|server|channel, token })
    'ov-share.js',          // the one Share sheet (plan track Q): who can open a thing, people by @name, transfer; navbar.js loads it on the first press of a [data-ov-share-sheet] button
    'ov-upload.js',         // shared file picker, upload queue and ov-progress
    'ov-gate.js',           // one-time confirmations (18+, flashing lights, graphic, spoilers): covers and the prompt (4.418.0)
    'ov-transfer.js',       // one transfer engine: pieces, retries, resume, speed and time left (4.416.0)
    'chat-ai-mark-client.js',  // the AI viewer line disclosure and room display rules (openvibe-shared/chat-ai-mark)
    'messages.js',          // Chat's two views: room lines and texting bubbles (openvibe-shared/messages)
    'ov-relay-lines.js',    // a line from Twitch, Kick, YouTube and the others: paid lines and linked people, the same in every chat
    'ov-thread.js',         // one conversation UI (L55 C4): the drawer, search, composer, copy, streaming turns; markup from openvibe-shared/thread, drawn with thread.css
    'ov-composer.js',       // shared composer
    'ov-color-picker.js',   // one colour picker for every site (S6; docs/forms.md)
    'ov-date.js',           // dates and times of our own: a month, a list of times, typed words (INPUTS_DATE; docs/forms.md); ov-forms.js loads it
    'ov-fields.js',         // passwords (show, caps lock, strength), one-time code cells, growing long texts; ov-forms.js loads it (docs/forms.md)
    'ov-kinds.js',          // money and lengths from a plain input (data-ov="money" | "duration"); ov-forms.js loads it (docs/forms.md)
    'ov-write.js',          // a writing surface over <textarea data-ov="write">: Markdown as it will look, / for blocks, a bar over a selection, the preview beside it, find, full size, a key row; ov-forms.js loads it (docs/write.md)
    'ov-timeline.js',     // the one seek control (4.463.0)
    'ov-stream-player.js', // reusable playback selection and lifecycle (4.468.0); loaded by the calling player
    'ov-player-core.js',   // OVPlayer.create(box, { preset, controls, data }): one player from the parts below, loaded by a page that asks
    'ov-seek-preview.js',  // OVSeekPreview: where the seek bar's hover pictures come from (frames, sprite, VTT, retry); ov-player-core loads it
    'ov-player-canvas.js', // OVPlayerCanvas: a host's JSMpeg <canvas> as the one player's media; ov-player-core loads it for create's canvas
    'ov-player-row.js',    // OVPlayerRow: the in-place row with the live timeline fits the picture (More holds the rest); ov-player-core loads it for inPlace
    'ov-picker.js',         // 4.264.0: OpenVibePicker, the animated picker for every choice (the composer loads it)
    'ov-stage.js',          // 4.309.0: OpenVibeStage, our product-demo kit (scripted beats, a cursor, a phone scene, Calm/Off, Pause)
    'ov-speak.js',          // 4.308.0: OpenVibeSpeak, answers read aloud (this device's voices or OpenVibe's; ov-session loads it)
    'ov-session.js',        // 4.265.0: OpenVibeSession, one session surface for every agent (plan §AD.8)
    'ov-guest-ask.js',      // 4.330.0: OpenVibeGuestAsk, a signed-out visitor's question to Vibe (plan §V.1 guests)
    'ov-face.js',           // 4.318.0: OVFace, an agent's face on every surface (ov-run.js and ov-session.js draw with it)
    'ov-linkcard.js',
    'ov-preview.js',        // content previews in cards and the shared tooltip
    'ov-card-preview.js',   // OVCardPreview: one moving preview for every video card, by its data-ov-preview attributes (navbar.js loads it)
    'ov-connectors.js',     // 12-20: OVConnectors, the cards for linked accounts and outside places (restreams, apps, keys), on every site
    'ov-flow.js',           // 2027-01-01: OVFlow, the picture of where a stream goes, the upload limit to drag and what would happen
    'link-names.js',        // a link that shows an address shows the site's name: GitHub, PayPal, OpenVibe.Video (navbar.js loads it)
    'ov-terms.js',          // the network's term linker (plan-link-graph-1218): our terms link to our pages, server or browser
    'ov-termcard.js',       // the hover/focus card on the linker's term links (plan-link-graph-1218): name, line, site, actions
    'ov-embeds.js',         // 4.335.0: OVEmbeds, rich content in an agent's answer (link cards, charts, live HTML previews)       // 4.320.0: OVLinkCard, the card under a chat message that carries an address (Chat, Live, the menu)
    'ov-run.js',            // 4.224.0: the one run thread (OpenVibeRun), loaded beside the navbar
    'ov-harness.js',        // 4.257.0: the coding-harness layout over ov-run.js (projects, threads, changes): openvibe.codes
    'ov-metrics.js',        // 4.232.0: the one way to show numbers (tiles, sparklines, bars, percentiles, splits, tables)
    'ov-capture.js',        // OVCapture: camera, microphone, screen, photo and recording for Live, Cam and the composer (4.216.0)
    'ov-combo.js',          // shared field dropdown
    'ov-searchbox.js',      // the one search field (4.229.0): pill, suggestions, recent searches, ghost completion; its list is ov-combo
    'ov-window.js',         // shared dialog, sheet, and panel
    'agent-sheet.js',       // an agent's sheet in the one window (4.211.0)
    'ov-float.js',          // the move engine behind a PiP or a panel: dock/float, tuck, size, place (4.208.0)
    'ov-float-ui.js',       // OVFloatUI: the one look of every floating player (header, state chip, sound/chat/open/close)
    'ov-icons.js',          // ring icons (also required on the server as openvibe-shared/icons)
    'ov-app-row.js',        // optional drifting showcase launcher
    'ov-home.js',           // the menu's home screen and wall (search.js loads it for You and Feed)
    'history.js',           // cross-site history
    'sso-client.js',        // link hand-off, FedCM
    'panels.js',            // one-open-at-a-time panel coordinator
    'surfaces.js',          // scroll locking and gestures for sheets; outside pointer for pop-overs
    'ui.js',                // toasts and page notices
    'route-transition.js',  // page-move bar, loading line and fade-in; web-runtime.js fetches it on the first move
    'boost.js',             // smooth same-site page moves for a server-rendered site (OVBoost; plan T11)
    'soft.js',              // speculation-rule prefetch and cross-document view transitions (soft pages, 2026-11-10)
    'island.js',            // activity island
    'items.js',             // what people wear (OpenVibe.Inventory name effects, plan T21); draw with items.css
    'name-motion.js',       // animated names move only while seen and someone is there (navbar.js loads it, 12-28)
    'profile-panel.js',     // a person's stuff on any site (worn items, badges, achievements), from the Network profile
    'quest.js',             // the daily quest card any site can show (OpenVibeQuest.mount); draw with quest.css
    'guide.js',             // the opaque quest step guide (OpenVibeQuestGuide.startFromLocation)
    'tooltip.js',
    'player.js',            // the network's one video player look: enhances video[data-ov-player]; draw with player.css
    'credentials.js',       // C2PA structural verifier the player loads beside itself for signed posters
    'ov-sync.js',           // one timeline for many players (seven domains B4): OVSync.attach(media, { room, socket }); no dependencies
    'vibes-pay.js',         // Vibes Pay: OpenVibe.vibes.pay() and <button data-ov-vibes-pay> (MONEY.md, D12); 4.111.0
    'release-watch.js',     // keeps open tabs on a supported release (ADR-016), loaded after first paint
    'release-update.js',    // plans a new release and applies style/content in place; release-watch loads it on demand
    'web-runtime.js',       // feature loader and route lifecycle (OVWebRuntime), from Live's ov-loader
    'bottom.js',            // the bottom of the screen measured once (plan 279): --ovb-lift for the app bar, the small player and the Dock
    'appbar.js',            // the phone app bar; navbar.js loads it only for a site that sets appBar
    'kit.js',               // the OpenVibe Kit's builders in the page (for pages that draw themselves; with kit-web.js)
    'kit-web.js',           // the OpenVibe Kit's behaviour (copy, menus, Enter to send, confirms, sheets): all a server-rendered site loads
    'kit-data-web.js',      // Kit 2's behaviour: chart readouts, scatter labels, drop zones (4.37.0; with kit-data.css)
    'tokens.js',            // OpenVibe Tokens: a theme as DTCG tokens, compiled to CSS, Tailwind, Compose, SwiftUI, Flutter, Figma (4.40.0)
    'components.js',        // the kit's components as a contract (anatomy, tokens, states, a11y), kit documents, native reference views (4.42.0)
    'search.js',            // search everything from the navbar's magnifier, / or Ctrl+K; navbar.js loads it on first use
    'loading.js',           // the one loading look: a poster-backed overlay with status and progress, and skeleton rows
    'agent-session.js',     // a coding agent's session as people read it: steps grouped, live output, diffs, helpers, hand-offs
    'motion.js',            // reveal on scroll, number ticker, typed hints (4.28.0; the server writes the end state)
    'rooms.js',             // the rooms' accents, lines and motifs (OpenVibeRooms; 4.28.0)
    'openvibe-sw.js',       // Web Push service worker
    'title-hand.js',        // titles made by hand, for a page that draws a post's scene in the browser (OVTitleHand)
    'devblog.js',           // the devblog look: title art, the banner, cards, a post's sections (OVDevblog; 4.348.0)
]);

// Stylesheets sites serve at /shared/<file> beside the scripts.
const STYLES = Object.freeze([
    'navbar.css',          // navbar.js's look, linked beside the script so a strict style-src shows it (12-16)
    'showcase.css',         // openvibe-shared/showcase's sections + the ring icons (generated: scripts/build-styles.js)
    'ov-parts.css',         // a page's sections as tabs on a phone, alone (showcase.parts(); generated: scripts/build-styles.js; 4.228.0)
    'devblog.css',          // devblog.js's look, for a page that links it (generated: scripts/build-styles.js; 4.348.0)
    'ov-feed.css',          // ov-feed.js's look as a file, for a page whose CSP refuses an injected <style> (generated; 4.384.0)
    'items.css',            // Live's name effects for items.js (live.name_effect.css@1)
    'profile-panel.css',    // the panel profile-panel.js draws
    'player.css',           // player.js's controls
    'ov-player-row.css',    // ov-player-row.js's one row on a host's picture
    'quest.css',            // quest.js's card: the daily quest any site can show
    'kit.css',              // the OpenVibe Kit's look (kit.js / openvibe-shared/kit build the markup; docs/kit.md)
    'ov-forms.css',         // the look of ov-forms.js's select, the site-coloured checkboxes, switches and sliders, .ov-field (docs/forms.md)
    'ov-color-picker.css',  // the colour picker's look (ov-color-picker.js)
    'ov-date.css',          // ov-date.js's look: the glyph in the field's ground, the month and the times
    'ov-fields.css',        // ov-fields.js's look
    'ov-kinds.css',         // ov-kinds.js's look
    'ov-write.css',         // ov-write.js's look: the surface, the bar, the blocks under a /, the tools and the key row
    'ov-locker.css',        // ov-locker.js's look: the locked card, the locker sheets, the recovery kit (docs/locker.md)
    'ov-wallet.css',
    'ov-payments-note.css', // ov-payments-note.js's look
    'ov-ai-choice.css',     // the model chip and its choice sheet (ov-ai-choice.js)
    'ov-connectors.css',    // ov-connectors.js's look: the cards, the switch, the ⋯ menu, the add tile
    'ov-flow.css',          // ov-flow.js's look: the lines, the places, the limit bar
    'ov-code-edit.css',     // ov-code-edit.js's look: the text area on its coloured lines, pixel for pixel, the numbers, the mistakes
    'ov-code.css',          // ov-code.js's look: the frame, the lines, the notes, the colours on a light and a dark ground
    'ov-files.css',         // ov-files.js's look: chip, line, card and open, the tables, trees, lines and the full size view
    'ov-linkcard.css',      // 4.321.0: OVLinkCard's look, for a page that draws link cards on the server (OVLinkCard.html)
    'ov-preview.css',       // OvPreview cards and rich tooltip
    'ov-card-preview.css',  // the card preview's video, still, strip, progress line and hold (ov-card-preview.js links it)
    'name-cards.css',       // the dealt cards' hand, field and buttons (name-cards.js links it)
    'ov-share.css',         // ov-share.js's look: the sheet, the recipient's offer banner, the not-on-the-list gate (docs/share.md)
    'ov-upload.css',        // picker, queue and ov-progress states
    'chat-ai-mark.css',   // shared, always-on AI viewer disclosure
    'messages.css',         // the room and bubble views' look
    'ov-relay-lines.css',   // ov-relay-lines.js's look: the paid chip, note and ground; a linked person's name
    'room.css',             // kit.card, kit.rail and a room's accent (4.29.1; load after kit.css where cards, rails or sc.room() are)
    'thread.css',           // the conversation UI's look (openvibe-shared/thread, ov-thread.js; plan L55 C4)
    'thread-inline.css',    // the inline Community thread's look (openvibe-shared/thread renderThread; 4.215.0)
    'kit-layout.css',       // the fluid scale, the layout primitives (.ov-stack, .ov-switcher…) and the opt-in .ov-base (4.78.0; after kit.css)
    'kit-data.css',         // Kit 2's look: steps, tables, charts, rankings, meters, drop zones, receipts (4.37.0; after kit.css)
    'agent-session.css',    // agent-session.js's look (4.32.0; the script links it from beside itself unless the page does)
    'ov-glyphs-font.css',   // the glyphs as a font: <i class="ovi ovi-eye"> (4.62.0; built with the font, scripts/build-glyph-fonts.py)
    'ov-glyphs-fa.css',     // Font Awesome's class names on the glyph font, for a site that drops Font Awesome's own (4.62.0)
    // The looks each script links from beside itself (12-16: no Shared script creates a <style> element, so a strict
    // style-src shows every sheet; each is served here and links by its own sibling hash).
    'account-switcher.css',
    'action-center.css',
    'agent-sheet.css',
    'appbar.css',
    'bottom.css',
    'dock-actor.css',
    'dock-agent.css',
    'dock-card.css',
    'dock-code.css',
    'dock-mount.css',
    'dock-runs.css',
    'dock-share.css',
    'dock-timeline.css',
    'dock-timer.css',
    'dock-vibe.css',
    'dock.css',
    'footer.css',
    'island.css',
    'loading.css',
    'machines.css',
    'mini.css',
    'motion.css',
    'nav-slots.css',
    'notification-ui.css',
    'ov-agent.css',
    'ov-phone-deck.css',
    'ov-arrange.css',
    'ov-canvas.css',
    'ov-chat-cards.css',
    'ov-chat-embed.css',
    'ov-combo.css',
    'ov-composer.css',
    'ov-drop.css',
    'ov-embeds.css',
    'ov-emotes.css',
    'ov-face.css',
    'ov-float.css',
    'ov-float-ui.css',
    'ov-fx.css',
    'ov-gate.css',
    'ov-glyphs.css',
    'ov-harness.css',
    'ov-app-row.css',
    'ov-home.css',
    'ov-captions.css',
    'ov-audio.css',
    'ov-timeline.css',
    'ov-icon-picker.css',
    'ov-icons.css',
    'ov-labels.css',
    'ov-look.css',
    'ov-mark.css',
    'ov-metrics.css',
    'ov-picker.css',
    'ov-related.css',
    'ov-termcard.css',
    'ov-run.css',
    'ov-save.css',
    'ov-small-actions.css', // one opaque colour pair for the standalone action buttons
    'ov-scroll.css',
    'ov-tv.css',
    'ov-find.css',
    'ov-searchbox.css',
    'ov-session.css',
    'ov-stage.css',
    'ov-tabs.css',
    'ov-tip.css',
    'ov-trending.css',
    'ov-user.css',
    'ov-view-switch.css',
    'ov-views.css',
    'ov-window.css',
    'overlay.css',
    'presence.css',
    'live-mode.css',
    'purse.css',
    'route-transition.css',
    'search.css',
    'shipped.css',
    'soft.css',
    'surfaces.css',
    'theme-loader.css',
    'tooltip.css',
    'ui.css',
    'user-card.css',
    'vibes-pay.css',
    'web-runtime.css',
]);
// Fonts sites serve at /shared/<file>: the brand face the names are set in (navbar.js declares it from beside itself),
// and the glyph font.
const FONTS = Object.freeze([
    'ov-brand.woff2',       // Nunito (SIL OFL 1.1, OFL-Nunito.txt), Latin, weights 700-900: the OpenVibe names (4.59.0)
    'ov-glyphs.woff2',      // the OpenVibe glyphs as a font (4.62.0; TTF and OTF for desktop apps are in glyph-fonts/)
    'ov-glyphs-thin.woff2', 'ov-glyphs-light.woff2', 'ov-glyphs-bold.woff2', 'ov-glyphs-solid.woff2',
]);
// Pictures sites serve at /shared/<file>.
const IMAGES = Object.freeze([
    'ov-glyphs.svg',        // every glyph as a <symbol>: <svg><use href="/shared/ov-glyphs.svg#ovg-eye"/></svg> (4.62.0)
]);
const served = (name) => BROWSER.includes(String(name)) || STYLES.includes(String(name)) || FONTS.includes(String(name)) || IMAGES.includes(String(name));

const reader = () => require('./files/index.js');
module.exports = {
    read: (bytes, opts) => reader().read(bytes, opts),
    cover: (bytes, opts) => reader().cover(bytes, opts),
    readSafe: (bytes, opts) => reader().readSafe(bytes, opts),
    coverSafe: (bytes, opts) => reader().coverSafe(bytes, opts),
    dir: __dirname,
    BROWSER,
    STYLES,
    FONTS,
    IMAGES,
    isBrowserFile: served,
    path: (name) => {
        if (!served(name)) throw new Error(`openvibe-shared: ${name} is not a browser file`);
        return path.join(__dirname, name);
    },
};
