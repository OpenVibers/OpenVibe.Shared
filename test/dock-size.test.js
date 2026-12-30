'use strict';
// dock.js — the Dock itself: the pill, the card, its tabs and (K-D4) the window it can move into. It loads for
// signed-in people only, on every page, so its size is a budget like any other browser file.
// Covers the brotli budget for dock.js and the other Dock siblings it pulls in at runtime.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { sizes, brotli } = require('../scripts/size-report');

const ROOT = path.join(__dirname, '..');
const DOCK_PATH = path.join(ROOT, 'dock.js');
// dock.js was 12.27 KB brotli on 2026-10-30 (4.53.1, before the pop-out). K-D4 added 1.45 KB; the budget was that
// plus 1.5 KB. 4.56.0 adds the async token (the extension refreshes it) and the read-only scope controls; the
// budget is 14.0 KB, a 0.25 KB increase, so both still have to stay inside it.
// 4.74.0 (2026-11-01, L48 V2) adds the Vibe tab's entry, its loader and Alt+V: +568 bytes (14757). The conversation
// and the mic are dock-vibe.js (4.1 KB brotli), loaded the first time the tab opens, not on every page.
// 4.76.0 (2026-11-01, L48 R2) adds the timer's button, its loader and the pill's countdown hook: +456 bytes (15213).
// 4.120.0 (2026-11-06, K-D3) adds the agent view's container and its lazy loader: +222 bytes (15435). The view itself
// (the embed, Curtain now, End, the still) is dock-agent.js, 3.9 KB brotli, loaded the first time the Agents tab opens.
// Send to… (4.144.0: a conversation or a new name for what the share sheet sends) is dock-share.js, loaded the first
// time something is sent, not on every page.
// The timer itself (menu, countdown, chime, focus rounds) is dock-timer.js (3.7 KB brotli), loaded only while a timer
// runs or its menu opens; the header's tab rail and narrow-width rules came with it.
// 4.263.0: 22343 bytes with the Chat tab's four segments (Friends, Global and Servers panes, the top bar's @name rows);
// budgets may grow (the owner), so 22800 holds it with room for a platform's few bytes.
// 4.267.0: 24033 bytes with files in the Chat tab's DMs (the paperclip, the chips, a message's pictures, players and
// files); budgets may grow (the owner), so 24400.
const DOCK_BROTLI_BUDGET = require('../scripts/size-budgets').BUDGETS['dock.js'];   // 40000 bytes. 12-16: subject-bound accounts, names and mentions (ovAccountLabel/ovMentionText, friend requests and conversations by subject); measured 38.63 KB here. Was 38800 (4.422.0, 2026-12-13: Vibe inside the Chat door opens the menu's own Vibe tab; CI measured 37.70 KB). Budgets may grow (the owner).
// Before: 38500;   // 4.419.0 (2026-12-12): your own bubbles readable on every theme's accent (the owner's phone on a DM in the menu: "font improve, colorize, revamp"); measured 37.48 KB here. Budgets may grow (the owner).
// Before: 38200;   // 4.405.0 (2026-12-11): Chat is OpenVibe.Chat's own app in the panel (the owner: "Just use openvibe.chat"); measured 36.87 KB on CI. Budgets may grow (the owner).
// Before: 37000;   // 4.316.0 (2026-11-18): Global's pill clears at the end and on Mark read (the owner: "doesn't work or clear on scroll"); measured 35.65 KB on CI. Budgets may grow (the owner).
// Before: 36200;   // 4.312.0 (2026-11-18): a name opens its person, the jump bar in words (the owner: "tap don't open user menu"); measured 35.18 KB. Before: 4.295.0 (2026-11-17): the menu button's waiting count and the bubble that says it once (the owner: "What is this yellow dot trying to indicate?"); measured 33.99 KB; budgets grow for a feature.
// Before: 34400;   // 4.293.0 (2026-11-17): Global remembers where you stopped reading: the New messages line, lines read as you look, the pill, older lines, the mark on this device and on Chat (the owner: "remember where you were in the chat last … smart and fast"); CI measured 33.30 KB; budgets grow for a feature.
// Before: 29600;   // 4.288.0 (2026-11-16): the people you talk to stay suggested beside your friends, the add field in the menu box's shape, a row's message chip (the owner: "how come the suggested friends goes away"; measured 28.63 KB); budgets grow for a feature.
// Before: 29000;   // 4.284.0 (2026-11-16): names on their own line beside their hats, initials in colour, Add as a quiet pill (measured 28.26 KB); Global's quiet count of new posts (measured 27.99 KB); Global draws events as cards (ov-chat-cards.js, measured 27.69 KB); the Servers foot with New server in its corner and the tab ink (the owner's phone: "move … float … improve animation"); measured 27.42 KB here.
// Before: 27600;   // 4.275.0 (2026-11-15): the Chat tab's Friends suggestions, Global with its box and Servers to start and join (the owner's phone: "built in"); CI measured 26.63 KB; budgets grow for a feature. Before: 24400 bytes. 4.208.0: 21310 bytes on Windows after 4.206.0, 10 over the old 21300; the budget is bytes, not platform.
// 4.203.0 adds 0.13 KB for the lazy DM edit loader and button; prior budget was 21100 bytes. // 20.61 KB with 4.202.0 page-end docking (#442, 2026-11-11); was 20.55 KB with the Code tab (ask 350, 2026-11-10: Chat · Code · Agents; the tab lives in dock-code.js, only its mount branch ships in dock.js); was 20940 with "Open in Chat" as an icon over your chats and in a thread (ask 336, 2026-11-10); 20.30 KB 20.30 KB with a robot for Agents, so the spark means one thing (Vibe) in the Dock as in the menu's row of places (4.194.0, 2026-11-10); 20.25 KB: 20.04 KB with a phone's sheet opening and closing as the menu's does (a circle from the orb, the menu's close button in the menu's place, a ring as it opens; 4.186.0, 2026-11-10); 20.00 KB: 19.80 KB with a phone's sheet opening out of the navbar's orb (4.185.0, 2026-11-10: the hand-off's styles and its two functions, about 0.95 KB; it runs as the sheet opens, so it cannot be a sibling loaded later); 19.00 KB: 18.63 KB with Dock v2's AI chats row, the conversation list, the group faces and the maker's marks (2026-11-09); 18.50 KB: 18.1 KB with the Actor tab, the sheets' shared surface and Dock chats from a site's session (4.162.0, 2026-11-09); 18.34 KB measured on 2026-11-09 with Dock v2's Chats summary and its lazy Agents rows; 18.00 KB: 17.9 KB with the orb's × as Close, dots drawn on the centre line and the pop from the pill (4.161.0, 2026-11-09); 17.50 KB: 17.28 KB with the full-screen phone Dock, the one-row header and its More menu (2026-11-09, owner: the pin unclear, pop-overs that did not close) + headroom; 16.80 KB: 16.55 KB with the phone header's two rows (4.150.0, 2026-11-08: the open tab read "Ac") + headroom; 16.40 KB: 16.30 KB with the link cards' loader (4.147.0, 2026-11-08; the card itself is dock-card.js, loaded the first time one shows) + headroom; 16.25 KB: 16.07 KB with OpenVibe Chat's hooks (share(), canSend(), the draft; 4.144.0, 2026-11-08), Send to… itself is dock-share.js (1.9 KB, loaded on first use); 16.0 KB: 15.74 KB with its siblings' ?v= content hashes (4.137.0, 2026-11-07) + headroom; 15.70 KB: 15.55 KB with Ask your agent (4.135.0, 2026-11-07) + headroom; was 15.50 KB (15435 after 4.120.0)
const SIBLINGS = ['action-center.js', 'notification-ui.js', 'notification-live.js', 'ov-mark.js', 'dock-vibe.js', 'dock-mount.js', 'dock-runs.js', 'ai-marks-client.js', 'dock-timer.js', 'dock-agent.js', 'dock-share.js', 'dock-card.js', 'dock-chat-edits.js'];

// ── the budget ──────────────────────────────────────────────
{
    const size = brotli(fs.readFileSync(DOCK_PATH));
    assert.ok(size <= DOCK_BROTLI_BUDGET, `dock.js is ${(size / 1024).toFixed(2)} KB brotli, budget ${(DOCK_BROTLI_BUDGET / 1024).toFixed(2)} KB — the Dock is loaded on every page for signed-in people`);
}

// ── the Dock's siblings are browser files too, and the report knows them ──
{
    const s = sizes();
    assert.ok(s['dock.js'], 'the size report counts dock.js');
    for (const f of SIBLINGS) assert.ok(s[f], `the size report counts ${f}`);
}
