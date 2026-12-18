// ═══════════════════════════════════════════════════════════════
// OpenVibe — the menu's home screen and wall (plan 2026-11-09, ~/openvibe/OpenVibe_Menu_Home_Feed_Plan_2026-11-09.md)
//
// search.js loads this the first time the You or Feed tab paints (a sibling, by content hash) and hands it an
// element and what it knows:
//   OpenVibeHome.home(el, o)       You: your Actor, Recent, your Home grid (long-press or Edit, drag to arrange,
//                                  folders), All apps (the drawer)
//   OpenVibeHome.wallTop(el, o)    Feed: what's new with you (the composer, when Community says you can post) and
//                                  today's numbers
//   OpenVibeHome.timeline(el, o)   Feed: the network's wall, newest first, "Show more"
//
// The owner, 11-09: "make it more like a phone… hold down on an icon and move it around, just like on Android or
// iOS… the most popular sites until you set it up… recent apps at the top… tools as a folder of apps… the Actor
// built in… the feed more like a Facebook wall… who went live recently… how many people today".
//
// The arrangement is kept on this device (localStorage ovs-home) and, signed in, on Network
// (GET/PUT /api/v1/me/home-screen, network.home-screen@1); Network's copy wins when it answers. Everything a person or
// a site wrote is set as text; links are https or same-site only. No spinners: grey bars hold the place of what loads.
// ═══════════════════════════════════════════════════════════════
(function (root) {
    'use strict';
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers
    if (typeof document === 'undefined' || root.OpenVibeHome) return;

    const HOME_KEY = 'ovs-home';
    const INVITE_KEY = 'ovs-actor-invite';
    const LONG_MS = 450;
    const ARM_MS = 200;           // in Edit, a finger holds an app this long before it moves it (a quicker swipe scrolls)
    const HOME_MAX = 40;
    const ACTOR = 'https://openvibe.actor';
    // The Feed, the wall and the composer go through Network's frame relay (/api/frame/feed, /wall, /status): every
    // site's connect-src lets the navbar reach openvibe.network and refuses openvibe.community (11-09: the Feed fell back
    // to its old sections on every site but five). o.frameBase overrides it (tests, staging).
    const FRAME = 'https://openvibe.network/api/frame';

    // Nothing in, nothing out: an empty value resolved against the page would be the page's own address (a card with no
    // picture drew a broken image of the page itself, 11-09).
    const safe = (u) => { if (u == null || String(u).trim() === '') return null; try { const x = new URL(String(u), location.href); return x.protocol === 'https:' || x.origin === location.origin ? x.href : null; } catch { return null; } };
    const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const ago = (iso) => {
        // A time without a zone is UTC (see search.js utcOf).
        const v = String(iso || ''); const t = Date.parse(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v) ? `${v.replace(' ', 'T')}Z` : v); if (!t) return '';
        const s = Math.max(1, Math.round((Date.now() - t) / 1000));
        if (s < 60) return 'now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
        const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : `${d} days ago`;
    };
    const num = (n) => { const v = Number(n) || 0; return v >= 10000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : v.toLocaleString('en-US'); };

    function styles() {
        if (document.getElementById('ovh-styles')) return;
        const st = document.createElement('style');
        st.id = 'ovh-styles';
        st.textContent = `
.ovh { list-style: none; padding: 2px 4px 6px; }
.ovh-sec { display: flex; align-items: center; gap: 8px; padding: 10px 6px 4px; font-size: 12px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted, #93a0b4); }
.ovh-sec > span { flex: 1; }
.ovh-share { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 10px 14px; margin: 0 0 12px; border: 1px solid var(--border, #1f2d47); border-radius: 16px; background: var(--bg-card, #0f1729); color: var(--text-primary, inherit); text-decoration: none; transition: border-color var(--ov-dur-2, .15s), transform var(--ov-dur-2, .15s); }
.ovh-share:hover, .ovh-share:focus-visible { border-color: var(--accent, #3b82f6); }
.ovh-share:active { transform: scale(.99); }
.ovh-share [data-ov-icon] { --ovi-size: 20px; color: var(--accent, #3b82f6); flex: none; }
.ovh-share-w { display: grid; gap: 2px; min-width: 0; }
.ovh-share-w b { font-weight: 650; }
.ovh-share-w small { font-size: 12px; color: var(--text-secondary, #96a7c2); }
.ovh-sec button, .ovh-link { min-height: 36px; padding: 0 10px; border: 0; border-radius: 999px; background: transparent; color: var(--accent, #3b82f6); font: inherit; font-size: 13px; font-weight: 700; letter-spacing: 0; text-transform: none; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
.ovh-sec button.is-done { background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); }
.ovh-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 2px; }
@media (min-width: 400px) { .ovh-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
@media (min-width: 861px) { .ovh-grid { grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); } }
.ovh-grid { position: relative; }
/* Home fills its width (owner, 11-09: "offset … use more of the space"): the tile grows with its cell up to 72 px,
   its glyph is about half the tile, folders scale their four with it, and the grid lines up with the cards above. */
.ovh-grid:not(.ovh-recent) { gap: 4px 2px; padding: 2px 0 0; justify-items: stretch; }
.ovh-grid:not(.ovh-recent) .ovh-app { min-height: 0; padding: 6px 0 8px; gap: 7px; }
.ovh-grid:not(.ovh-recent) .ovh-ic, .ovh-own-apps .ovh-ic { width: min(100% - 12px, 72px); height: auto; aspect-ratio: 1; border-radius: var(--ov-app-corner, 22.5%); }
.ovh-ic > .ov-icon { --ovi-size: 74.4%; display: grid; place-items: center; }
/* 4.415.0: All apps as an app library (the owner 12-12: "like a phone where you can group things … an app drawer"; "why
   the plus"): Groups | A–Z, each group a card with its first apps one tap away, no badge unless arranging Home. */
.ovh-libbar { display: flex; gap: 6px; margin: 2px 4px 12px; }
.ovh-libbar button { flex: 1 1 0; min-height: 38px; border-radius: 999px; border: 1px solid var(--border, rgba(255,255,255,.12)); background: none; color: var(--text-secondary, #a8b3c4); font: 650 13.5px/1 Inter, system-ui, sans-serif; cursor: pointer; transition: background .18s, color .18s, border-color .18s; }
.ovh-libbar button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); border-color: color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent); color: var(--text-primary, #e6edf7); }
.ovh-lib-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 0 4px 6px; }
@media (min-width: 720px) { .ovh-lib-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.ovh-lib-card { display: grid; gap: 6px; min-width: 0; padding: 8px 8px 6px; border-radius: 20px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 5%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.08));
  animation: ovh-lib-in .34s cubic-bezier(.2, .9, .3, 1.12) both; animation-delay: calc(var(--i, 0) * 32ms); }
@keyframes ovh-lib-in { from { opacity: 0; transform: translateY(10px) scale(.97); } }
html[data-ov-motion=off] .ovh-lib-card { animation: none; }
.ovh-lib-head { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 32px; padding: 0 4px; border: 0; border-radius: 10px; background: none; color: var(--text-primary, #e6edf7); font: 700 13.5px/1.2 Inter, system-ui, sans-serif; cursor: pointer; text-align: left; }
.ovh-lib-head:hover, .ovh-lib-head:focus-visible { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 7%, transparent); }
.ovh-lib-head b { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-lib-head .ovh-sec-ic { flex: none; }
.ovh-lib-n { flex: none; font-size: 12px; font-weight: 650; color: var(--text-muted, #7386a3); font-variant-numeric: tabular-nums; }
.ovh-lib-cells { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 2px; }
.ovh-lib-cells .ovh-app { min-width: 0; padding: 4px 0; }
.ovh-lib-cells .ovh-ic { width: 52px; height: 52px; border-radius: 16px; background: linear-gradient(150deg, hsl(var(--ovh-h, 215) 72% 58% / .34), hsl(var(--ovh-h, 215) 70% 38% / .18)); box-shadow: inset 0 0 0 1px hsl(var(--ovh-h, 215) 70% 64% / .28), 0 4px 14px hsl(var(--ovh-h, 215) 70% 30% / .18); overflow: hidden; }
.ovh-lib-cells .ovh-name { font-size: 11.5px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-lib-more { display: grid; justify-items: center; align-content: start; gap: 4px; border: 0; background: none; color: var(--text-secondary, #a8b3c4); cursor: pointer; font: inherit; }
.ovh-lib-mini { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px; width: 52px; height: 52px; padding: 5px; box-sizing: border-box; border-radius: 16px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 6%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.1)); }
.ovh-lib-mini > span { position: relative; overflow: hidden; border-radius: 6px; background: linear-gradient(150deg, hsl(var(--ovh-h, 215) 72% 58% / .45), hsl(var(--ovh-h, 215) 70% 38% / .22)); }
.ovh-lib-mini .ov-icon { position: absolute; inset: 0; width: 100%; height: 100%; display: block; --ovi-glyph: hsl(var(--ovh-h, 215) 90% 84%); color: hsl(var(--ovh-h, 215) 90% 84%); }
.ovh-lib-mini .ov-icon svg { position: absolute; left: -13%; top: -13%; width: 126%; height: 126%; margin: 0; }
.ovh-lib-mini .ovi-ring, .ovh-lib-mini .ovi-bg, .ovh-lib-mini .ovi-comet, .ovh-lib-mini .ovi-prog { display: none; }
.ovh-lib-cells .ovh-ic .ovi-ring, .ovh-lib-cells .ovh-ic .ovi-bg, .ovh-lib-cells .ovh-ic .ovi-comet, .ovh-lib-cells .ovh-ic .ovi-prog { display: none; }
.ovh-lib .ovh-app { -webkit-touch-callout: none; user-select: none; }
.ovh-app.is-added .ovh-ic { animation: ovh-added .5s cubic-bezier(.2, 1.4, .4, 1); }
@keyframes ovh-added { 40% { transform: scale(.86); } 100% { transform: scale(1); } }
html[data-ov-motion=off] .ovh-app.is-added .ovh-ic { animation: none; }
.ovh-toast { position: sticky; bottom: 10px; z-index: 5; width: max-content; max-width: calc(100% - 24px); margin: 8px auto 0; padding: 10px 16px; border-radius: 999px; background: color-mix(in srgb, var(--bg-card, #131c2e) 92%, var(--accent, #3b82f6)); color: var(--text-primary, #e6edf7); font: 600 13.5px/1.3 Inter, system-ui, sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,.35), inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 40%, transparent); opacity: 0; transform: translateY(8px); pointer-events: none; transition: opacity .2s, transform .25s cubic-bezier(.2, 1.3, .4, 1); }
.ovh-toast.is-on { opacity: 1; transform: none; }
html[data-ov-motion=off] .ovh-toast { transition: none; }
.ovh-ic > .ov-icon svg { width: 100%; height: 100%; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic { grid-template-columns: repeat(2, 36%); grid-auto-rows: 36%; gap: 7%; place-content: center; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span { width: 100%; height: 100%; border-radius: var(--ov-app-corner, 22.5%); }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span .ov-icon { display: grid; place-items: center; width: 100%; height: 100%; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span .ov-icon svg { width: 150%; height: 150%; }
.ovh-grid:not(.ovh-recent) .ovh-name { font-size: 12.5px; color: var(--text-primary, #e8ecf3); opacity: .86; }
.ovh-sec .ovh-edit { display: inline-grid; place-items: center; width: 36px; min-height: 36px; padding: 0; border-radius: 50%;
    background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); color: var(--text-secondary, #a8b3c4); }
.ovh-sec .ovh-edit svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.ovh-sec .ovh-edit:hover { color: var(--text-primary, #e8ecf3); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 13%, transparent); }
.ovh-sec .ovh-edit.is-done { display: inline-flex; gap: 6px; width: auto; padding: 0 14px 0 11px; border-radius: 999px; background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); }
.ovh-sec .ovh-edit:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (pointer: coarse) { .ovh-sec .ovh-edit { width: 44px; min-height: 44px; } .ovh-sec .ovh-edit.is-done { width: auto; } }
.ovh.is-edit .ovh-grid:not(.ovh-recent) { touch-action: pan-y; -webkit-user-select: none; user-select: none; }
.ovh-recent .ovh-app { min-height: 80px; }
.ovh-app { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; min-height: 88px; padding: 8px 2px 6px; border: 0; border-radius: 16px;
    background: transparent; color: inherit; font: inherit; text-decoration: none; cursor: pointer; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.ovh-app:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: -2px; }
.ovh-ic { position: relative; display: grid; place-items: center; width: 56px; height: 56px; border-radius: 17px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 6%, transparent);
    box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.1)); transition: transform .18s cubic-bezier(.2,1.4,.4,1); }
.ovh-recent .ovh-ic { width: 48px; height: 48px; border-radius: 15px; }
/* App icons: the ring goes, the glyph fills the tile, each app keeps its own hue (11-09). */
.ovh-grid .ovh-ic, .ovh-own-apps .ovh-ic, .ovh-recent .ovh-ic, .ovh-card .ovh-ic, .ovh-key .ovh-ic { background: linear-gradient(150deg, hsl(var(--ovh-h, 215) 72% 58% / .34), hsl(var(--ovh-h, 215) 70% 38% / .18)); box-shadow: inset 0 0 0 1px hsl(var(--ovh-h, 215) 70% 64% / .28), 0 4px 14px hsl(var(--ovh-h, 215) 70% 30% / .18); overflow: hidden; }
.ovh-ic .ovi-ring, .ovh-ic .ovi-bg, .ovh-ic .ovi-comet, .ovh-ic .ovi-prog { display: none; }
.ovh-ic .ov-icon { --ovi-glyph: hsl(var(--ovh-h, 215) 90% 82%); color: hsl(var(--ovh-h, 215) 90% 82%); }
:root[data-theme-mode="light"] .ovh-ic .ov-icon { --ovi-glyph: hsl(var(--ovh-h, 215) 70% 32%); color: hsl(var(--ovh-h, 215) 70% 32%); }
.ovh-folder .ovh-ic { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 7%, transparent); grid-template-columns: repeat(2, 22px); grid-auto-rows: 22px; gap: 3px; }
.ovh-folder .ovh-ic > span { width: 22px; height: 22px; border-radius: 7px; overflow: hidden; background: hsl(var(--ovh-h, 215) 70% 50% / .3); }
.ovh-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 650; color: var(--text-secondary, #a8b3c4); }
.ovh-folder .ovh-ic { display: grid; grid-template-columns: repeat(2, 18px); grid-auto-rows: 18px; gap: 4px; place-content: center; }
.ovh-folder .ovh-ic > span { display: grid; place-items: center; width: 18px; height: 18px; }
.ovh-glyph { display: grid; place-items: center; width: 100%; height: 100%; }
.ovh-glyph svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; color: var(--accent, #3b82f6); }
.ovh-badge { position: absolute; top: -6px; left: -6px; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; border: 0; padding: 0; cursor: pointer;
    background: var(--bg-tertiary, #2a3140); color: var(--text-primary, #e8ecf3); font: 700 16px/1 system-ui, sans-serif; box-shadow: 0 0 0 2px var(--bg-secondary, #141a24); }
.ovh-badge::after { content: ""; position: absolute; inset: -10px; }
.ovh-badge.is-add { background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); }
.ovh.is-edit .ovh-grid:not(.ovh-recent) .ovh-app { touch-action: pan-y; }
.ovh.is-edit .ovh-grid:not(.ovh-recent) .ovh-ic { animation: ovh-wiggle .32s ease-in-out infinite alternate; }
.ovh.is-edit .ovh-grid:not(.ovh-recent) .ovh-app:nth-child(2n) .ovh-ic { animation-delay: -.16s; }
.ovh-app.is-lifted { opacity: .18; transform: scale(.92); }
.ovh-app.is-armed .ovh-ic { transform: scale(1.1); box-shadow: 0 12px 26px -10px rgba(0, 0, 0, .7); transition: transform .18s cubic-bezier(.34, 1.56, .64, 1); }
.ovh-ghost .ovh-ic { width: 64px; height: 64px; border-radius: 19px; }
html[data-ov-motion=reduced] .ovh.is-edit .ovh-grid:not(.ovh-recent) .ovh-ic { animation-name: ovh-wiggle-calm !important; }
@keyframes ovh-wiggle-calm { from { transform: rotate(-.6deg); } to { transform: rotate(.6deg); } }
.ovh-ghost { position: fixed; z-index: 10040; pointer-events: none; width: 64px; height: 64px; margin: -32px 0 0 -32px; border-radius: 19px; display: grid; place-items: center;
    background: var(--bg-secondary, #141a24); box-shadow: 0 12px 30px rgba(0,0,0,.35), inset 0 0 0 1px var(--border, rgba(255,255,255,.14)); transform: scale(1.08); }
@keyframes ovh-wiggle { from { transform: rotate(-1.6deg); } to { transform: rotate(1.6deg); } }
.ovh-hint { margin: 10px 6px 4px; font-size: 12.5px; color: var(--text-muted, #93a0b4); }
.ovh-calm { transition: opacity .2s; }
.ovh.is-edit .ovh-calm { opacity: .38; pointer-events: none; }
.ovh-headtools { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.ovh-sec .ovh-allbtn { all: unset; box-sizing: border-box; text-transform: none; letter-spacing: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 11px 0 10px; border-radius: 999px; cursor: pointer; font-size: 13px; font-weight: 700;
  color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 7%, transparent); transition: color .15s, background-color .15s, transform .12s; }
.ovh-sec .ovh-allbtn svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.ovh-sec .ovh-allbtn b { font-weight: 800; font-variant-numeric: tabular-nums; color: var(--text-primary, #e8ecf3); }
.ovh-sec .ovh-allbtn:hover { color: var(--text-primary, #e8ecf3); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 13%, transparent); }
.ovh-sec .ovh-allbtn:active { transform: scale(.96); }
.ovh-sec .ovh-allbtn:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (pointer: coarse) { .ovh-sec .ovh-allbtn { min-height: 44px; padding: 0 13px 0 12px; } }
.ovh-all[hidden], .ovh[hidden] { display: none !important; }
.ovh-all { display: flex; align-items: center; justify-content: center; gap: 8px; width: calc(100% - 8px); min-height: 44px; margin: 6px 4px 2px; border: 1px solid var(--border, rgba(255,255,255,.12));
    border-radius: 14px; background: transparent; color: var(--text-primary, #e8ecf3); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.ovh-head { display: flex; align-items: center; gap: 8px; padding: 6px 2px; }
.ovh-head b { flex: 1; font-size: 16px; }
/* 4.229.0: a place's head inside You (All apps, a folder): its name, its count and a quiet hint, coming in with the view. */
.ovh-head-t { flex: 1; min-width: 0; display: grid; gap: 1px; animation: ovh-head-in .28s cubic-bezier(.2, .8, .2, 1) both; }
.ovh-head-t b { display: inline-flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 800; letter-spacing: -.01em; color: var(--text-primary, #e6edf7); }
.ovh-head-n { min-width: 24px; padding: 0 8px; box-sizing: border-box; border-radius: 999px; background: color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent); color: var(--accent-light, #93c5fd); font-size: 12.5px; font-weight: 800; line-height: 22px; text-align: center; font-variant-numeric: tabular-nums; }
.ovh-head-t small { font-size: 12.5px; color: var(--text-muted, #8a96a8); }
@keyframes ovh-head-in { from { opacity: 0; transform: translateX(-6px); } }
html[data-ov-motion=off] .ovh-head-t { animation: none; }
.ovh-back { min-height: 44px; padding: 0 12px; border: 0; border-radius: 12px; background: transparent; color: var(--accent, #3b82f6); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.ovh-filter { width: calc(100% - 8px); min-height: 44px; margin: 2px 4px 4px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border, rgba(255,255,255,.14));
    background: var(--bg-primary, rgba(0,0,0,.2)); color: inherit; font: inherit; font-size: 15px; }
.ovh-actor { box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: calc(100% - 8px); min-height: 64px; margin: 6px 4px 4px; padding: 10px 12px; border-radius: 16px; border: 0; text-align: left; cursor: pointer;
    background: color-mix(in srgb, var(--accent, #3b82f6) 11%, var(--bg-secondary, #141a24)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 28%, transparent); color: inherit; font: inherit; }
.ovh-face { flex: none; display: grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; overflow: hidden; background: var(--accent, #3b82f6); color: #fff; font-weight: 800; font-size: 17px; }
.ovh-face img { width: 100%; height: 100%; object-fit: cover; }
.ovh-actor-txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
.ovh-actor-txt b { font-size: 14.5px; }
.ovh-actor-txt small { font-size: 12.5px; color: var(--text-secondary, #a8b3c4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-chip { display: inline-flex; align-items: center; gap: 5px; margin-left: 6px; font-size: 12px; font-weight: 700; color: var(--text-secondary, #a8b3c4); }
.ovh-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-muted, #8b8b96); }
.ovh-chip.is-working .ovh-dot { background: var(--success, #22c55e); animation: ovh-pulse 1.8s ease-in-out infinite; }
.ovh-chip.is-waiting .ovh-dot { background: var(--warning, #f5a524); }
.ovh-go { flex: none; color: var(--accent, #3b82f6); font-weight: 700; font-size: 13px; }
.ovh-x { flex: none; min-width: 44px; min-height: 44px; border: 0; background: transparent; color: var(--text-muted, #93a0b4); font: inherit; font-size: 12.5px; cursor: pointer; }
@keyframes ovh-pulse { 50% { opacity: .35; } }
.ovh-actor.is-invite { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 10px 12px; padding: 12px 14px; cursor: default; }
.ovh-actor.is-invite .ovh-face { width: 48px; height: 48px; border-radius: 15px; background: linear-gradient(135deg, var(--accent, #3b82f6), color-mix(in srgb, var(--accent, #3b82f6) 45%, #a855f7)); box-shadow: 0 6px 18px color-mix(in srgb, var(--accent, #3b82f6) 35%, transparent); }
.ovh-actor.is-invite .ovh-actor-txt small { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.4; }
.ovh-actor.is-invite .ovh-acts { grid-column: 2; display: flex; gap: 8px; }
.ovh-actor.is-invite .ovh-go { display: inline-flex; align-items: center; height: 36px; padding: 0 16px; border-radius: 999px; background: var(--accent, #3b82f6); color: var(--on-accent, #fff); text-decoration: none; font-size: 13.5px; }
.ovh-actor.is-invite .ovh-x { min-height: 36px; height: 36px; padding: 0 14px; border-radius: 999px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); color: var(--text-secondary, #a8b3c4); font-weight: 600; }
@media (min-width: 560px) { .ovh-actor.is-invite { grid-template-columns: 48px minmax(0, 1fr) auto; } .ovh-actor.is-invite .ovh-acts { grid-column: auto; } }
.ovh-skel { display: block; height: 14px; margin: 10px 8px; border-radius: 7px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); }
.ovh-note { margin: 2px 8px 6px; font-size: 12.5px; color: var(--text-muted, #93a0b4); }
.ovh-today { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 4px 4px 6px; }
.ovh-stat { display: grid; gap: 2px; align-content: start; min-width: 0; padding: 10px; border-radius: 14px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent); }
.ovh-stat b { font-size: 18px; font-variant-numeric: tabular-nums; }
.ovh-stat small { font-size: 12px; color: var(--text-muted, #93a0b4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-stat svg { width: 100%; height: 18px; color: var(--accent, #3b82f6); }
@media (max-width: 380px) { .ovh-today { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ovh-wall { list-style: none; margin: 0; padding: 0; }
.ovh-entry { display: flex; gap: 12px; align-items: flex-start; min-height: 56px; padding: 10px 8px; border-radius: 14px; color: inherit; text-decoration: none; }
.ovh-entry + .ovh-entry { margin-top: 2px; }
@media (hover: hover) { .ovh-entry:hover, .ovh-app:hover { background: var(--bg-hover, rgba(255,255,255,.07)); } }
.ovh-entry .ovh-ic { width: 40px; height: 40px; border-radius: 12px; flex: none; }
.ovh-entry-txt { flex: 1; min-width: 0; display: grid; gap: 3px; }
.ovh-entry-txt b { font-size: 14px; font-weight: 650; line-height: 1.35; overflow-wrap: anywhere; }
.ovh-entry-txt small { font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovh-lives { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.ovh-lives a { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border-radius: 999px; background: color-mix(in srgb, var(--live, #ef4444) 12%, transparent); color: inherit; text-decoration: none; font-size: 13px; font-weight: 650; }
.ovh-lives a::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--live, #ef4444); }

/* You (11-09, the owner: "the U tab still sucks"; 11-10: "Your home should be above Jump back in… the thing at the top
   a little more compact… links to whatever the user uses the most"): you on top in one short bar, with Display and
   Settings beside your name; then your home; then what you use most, as shortcuts under one bar; then where you were
   last, as a rail of cards. */
.ovh-me { display: flex; align-items: center; gap: 6px; margin: 2px 4px 6px; padding: 4px 4px 4px 8px; border-radius: 16px;
    background: radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, var(--accent, #3b82f6) 20%, transparent), transparent 60%), color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 18%, var(--border, rgba(255,255,255,.08))); }
.ovh-who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; border-radius: 12px; color: inherit; text-decoration: none; }
.ovh-av { position: relative; flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: linear-gradient(135deg, var(--accent, #3b82f6), color-mix(in srgb, var(--accent, #3b82f6) 50%, #a855f7)); color: #fff; font-size: 15px; font-weight: 800; }
.ovh-av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.ovh-av::after { content: ""; position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; background: var(--success, #22c55e); box-shadow: 0 0 0 2px var(--bg-secondary, #141a24); }
.ovh-who-txt { min-width: 0; display: grid; gap: 0; line-height: 1.25; }
.ovh-who-txt b { overflow-wrap: anywhere; font-size: 15px; font-weight: 800; letter-spacing: -.01em; }
.ovh-who-txt small { overflow-wrap: anywhere; font-size: 12px; color: var(--text-secondary, #a8b3c4); }
.ovh-ib { flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; cursor: pointer; text-decoration: none;
    background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); color: var(--text-primary, #e8ecf3); transition: background .16s, color .16s, transform .16s cubic-bezier(.2,1.4,.4,1); }
.ovh-ib svg { display: block; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.ovh-ib[aria-expanded="true"] { background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); }
.ovh-ib:active { transform: scale(.9); }
.ovh-ib:focus-visible, .ovh-who:focus-visible, .ovh-card:focus-visible, .ovh-key:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (hover: hover) { .ovh-ib:hover { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 14%, transparent); } .ovh-ib[aria-expanded="true"]:hover { background: var(--accent-strong, var(--accent, #2563eb)); } }
.ovh-me-look { margin: -2px 4px 8px; }
.ovh-me .ovh-ib { width: 40px; }
.ovh-out:hover { color: var(--danger-text, var(--danger, #f87171)); }
.ovh-own { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 4px 8px; }
.ovh .ovh-own > .ovh-own-i { font-size: 13px; font-weight: 600; line-height: 1; }
.ovh-own-i { display: inline-flex; align-items: center; min-height: 36px; padding: 0 13px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 6%, transparent); color: var(--text-secondary, #a8b3c4); font: 600 13px/1 inherit; text-decoration: none; cursor: pointer; transition: background-color .15s, color .15s; }
.ovh-own-i:hover, .ovh-own-i:focus-visible { background: color-mix(in srgb, var(--accent, #3b82f6) 16%, transparent); color: var(--text-primary, #e8ecf3); }
@media (pointer: coarse) { .ovh-own-i { min-height: 44px; } }
.ovh-rail { display: flex; gap: 8px; margin: 0 -2px; padding: 2px 6px 8px; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scroll-padding: 0 6px; scrollbar-width: none;
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent); }
.ovh-rail::-webkit-scrollbar { display: none; }
.ovh-rail.is-end { -webkit-mask-image: none; mask-image: none; }
.ovh-card { position: relative; flex: 0 0 auto; display: grid; grid-template-columns: 40px minmax(0, 1fr); grid-template-rows: auto auto; align-content: center; column-gap: 10px; row-gap: 3px; align-items: center;
    box-sizing: border-box; width: min(74%, 240px); min-height: 68px; padding: 10px 12px 10px 10px; border-radius: 16px; scroll-snap-align: start; color: inherit; text-decoration: none;
    background: color-mix(in srgb, var(--text-primary, #e8ecf3) 5%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.08));
    animation: ovh-rise .38s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i, 0) * 40ms); }
.ovh-card .ovh-ic { grid-row: 1 / 3; width: 40px; height: 40px; border-radius: 12px; }
.ovh-card b { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: 13.5px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
.ovh-card small { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; color: var(--text-muted, #93a0b4); }
.ovh-card small > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-card.is-live { background: color-mix(in srgb, var(--live, #ef4444) 9%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--live, #ef4444) 40%, transparent); }
.ovh-card.is-live .ovh-ic { animation: ovh-onair 2.4s ease-in-out infinite; }
.ovh-live { flex: none; padding: 2px 6px; border-radius: 6px; background: color-mix(in srgb, var(--live, #ef4444), #000 20%); color: #fff; font-size: 12px; font-weight: 800; letter-spacing: .05em; line-height: 1.2; }
@media (hover: hover) { .ovh-card:hover { background: var(--bg-hover, rgba(255,255,255,.08)); } }
@media (min-width: 861px) { .ovh-card { width: 232px; } }
.ovh-use { margin: 0 4px 8px; padding: 12px 12px 4px; border-radius: 16px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent); }
.ovh-use-bar { display: flex; gap: 3px; height: 12px; border-radius: 999px; overflow: hidden; }
.ovh-use-bar > span { flex: var(--n, 1) 1 0; min-width: 8px; background: var(--c, #3b82f6); transform-origin: left center; animation: ovh-grow .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i, 0) * 60ms); }
/* The bar's key is the apps themselves: each one its icon (a way in, not a legend), its name, and how often, with the
   bar's own colour beside the number. Five across, as the home grid is. */
.ovh-use-apps { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px; margin: 8px -8px 0; }
.ovh-key { display: grid; justify-items: center; align-content: start; gap: 3px; min-width: 0; padding: 6px 0; border-radius: 14px; color: inherit; text-decoration: none; -webkit-tap-highlight-color: transparent; }
.ovh-key .ovh-ic { width: 44px; height: 44px; border-radius: 14px; transition: transform .16s cubic-bezier(.2,1.4,.4,1); }
.ovh-key b { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 650; letter-spacing: -.01em; color: var(--text-secondary, #a8b3c4); }
.ovh-key small { display: inline-flex; align-items: center; gap: 4px; color: var(--text-muted, #93a0b4); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
.ovh-key small::before { content: ""; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--c, #3b82f6); }
.ovh-key:active .ovh-ic { transform: scale(calc(1 - .08 * var(--ov-move, 1))); }
@media (hover: hover) { .ovh-key:hover { background: var(--bg-hover, rgba(255,255,255,.07)); } .ovh-key:hover b { color: var(--text-primary, #e8ecf3); } }
.ovh-sec small { flex: none; font-size: 12px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--text-muted, #93a0b4); }
@keyframes ovh-rise { from { opacity: 0; transform: translateY(6px) scale(.98); } }
@keyframes ovh-grow { from { transform: scaleX(0); } }
@keyframes ovh-onair { 50% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--live, #ef4444) 55%, transparent), 0 0 18px color-mix(in srgb, var(--live, #ef4444) 35%, transparent); } }
/* Calm is gentle, not still (the owner, 11-09): shorter travel, slower breath. */
html[data-ov-motion=reduced] .ovh-card { animation-name: ovh-fade; animation-duration: .5s; }
@keyframes ovh-fade { from { opacity: 0; } }
/* The invitation, one compact row (11-09): mark, words, Set it up, and an × to put it away. */
.ovh-actor.is-invite { grid-template-columns: 44px minmax(0, 1fr) auto auto; grid-template-rows: auto auto; gap: 2px 10px; align-items: center; min-height: 0; padding: 10px 6px 12px 12px; }
.ovh-actor.is-invite .ovh-face { grid-row: 1 / 3; align-self: start; width: 44px; height: 44px; border-radius: 14px; }
.ovh-actor.is-invite .ovh-actor-txt { display: contents; }
.ovh-actor.is-invite .ovh-actor-txt b { grid-column: 2; grid-row: 1; font-size: 15px; }
.ovh-actor.is-invite .ovh-actor-txt small { grid-column: 2 / 5; grid-row: 2; -webkit-line-clamp: 3; }
.ovh-actor.is-invite .ovh-acts { display: contents; }
.ovh-actor.is-invite .ovh-go { grid-column: 3; grid-row: 1; }
.ovh-actor.is-invite .ovh-x { grid-column: 4; grid-row: 1; display: grid; place-items: center; width: 36px; min-width: 36px; padding: 0; border-radius: 50%; }
.ovh-actor.is-invite .ovh-x svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }

/* 4.223.0: You's three tabs, the one notice above them, and an empty tab said with its mark (openvibe.design rule 141). */
.ovh-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; margin: 10px 0 12px; padding: 4px; border-radius: 16px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 5%, transparent); }
.ovh-tab { all: unset; box-sizing: border-box; position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 44px; padding: 0 8px; border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 650; color: var(--text-secondary, #a8b3c4); }
.ovh-tab svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.ovh-tab:hover { color: var(--text-primary, #e6edf7); }
.ovh-tab:focus-visible { outline: 2px solid var(--accent-light, var(--accent, #60a5fa)); outline-offset: -2px; }
.ovh-tab[aria-selected="true"] { color: var(--text-primary, #e6edf7); background: var(--bg-secondary, #121826); box-shadow: 0 1px 2px rgba(0,0,0,.3), inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 30%, transparent); }
.ovh-tab[aria-selected="true"] svg { color: var(--accent-light, var(--accent, #60a5fa)); }
.ovh-tab-n { min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 999px; font: 750 11px/18px Inter, system-ui, sans-serif; letter-spacing: -.01em; text-align: center; font-variant-numeric: tabular-nums; color: #fff; box-shadow: 0 0 0 2px var(--bg-secondary, #141a24), 0 3px 8px -2px rgba(0, 0, 0, .55); animation: ovhBadgeIn .3s cubic-bezier(.34, 1.56, .64, 1); background: var(--danger, #ef4444); }
@keyframes ovhBadgeIn { from { transform: scale(.5); opacity: 0; } }
html[data-ov-motion=off] .ovh-tab-n { animation: none; }
@media (max-width: 380px) { .ovh-tab { gap: 5px; font-size: 13px; } .ovh-tab svg { width: 16px; height: 16px; } }
.ovh-notes { min-height: 120px; }
.ovh-empty { display: flex; align-items: center; gap: 14px; margin: 6px 0; padding: 14px 16px; border-radius: 14px; border: 1px dashed color-mix(in srgb, var(--text-muted, #93a0b4) 45%, transparent); }
.ovh-empty > svg { width: 22px; height: 22px; flex: none; fill: none; stroke: var(--accent-light, var(--accent, #60a5fa)); stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.ovh-empty > div { display: grid; gap: 2px; } .ovh-empty b { font-size: 14.5px; } .ovh-empty span { font-size: 13px; color: var(--text-muted, #93a0b4); }
.ovh-empty--err { border-style: solid; border-color: color-mix(in srgb, var(--warning, #f59e0b) 40%, transparent); }
.ovh-empty--err > svg { stroke: var(--warning, #f59e0b); }
.ovh-retry { justify-self: start; margin-top: 8px; min-height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--accent, #3b82f6) 45%, transparent); background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); color: var(--text-primary, #e6edf7); font: inherit; font-size: 14px; font-weight: 650; cursor: pointer; }
.ovh-retry:disabled { opacity: .65; cursor: default; }
/* Your own AI is one notice under your row: a slim line, not a card (the owner: "make that a notification … up there"). */
.ovh-notice .ovh-actor.is-invite { margin: 8px 0 0; padding: 8px 8px 8px 10px; gap: 10px; min-height: 0; border-radius: 14px; }
.ovh-notice .ovh-actor.is-invite .ovh-face { width: 32px; height: 32px; border-radius: 10px; }
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt small { display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.ovh-notice .ovh-actor.is-invite .ovh-acts { flex-direction: row; align-items: center; }
@media (max-width: 480px) { .ovh-notice .ovh-actor.is-invite { flex-wrap: nowrap; } .ovh-notice .ovh-actor.is-invite .ovh-actor-txt small { -webkit-line-clamp: 2; } }

/* ── 4.223.0: You, redone (the owner, 11-12) ──────────────────────────────────────────────────────────────────────────
   One top (you, and your AI beside you when there is room), one tab row (Apps · Notifications · Recent, with All and
   Edit at its end), then the tab. App icons draw the glyph at 58% of the tile, placed absolutely so a hover can never
   pull it off centre; a folder's four sit in an even 2×2 with their glyphs at two thirds. Names wrap to two balanced
   lines and never end in "…". */
.ovh { container: ovh / inline-size; }
.ovh-top { display: grid; gap: 6px; margin: 0 4px; }
.ovh-top > * { min-width: 0; }
.ovh-top .ovh-me, .ovh-top .ovh-notice .ovh-actor { margin: 0; width: 100%; }
@container ovh (min-width: 600px) {
  /* 12-12 (the owner's desktop shot of You: "bad sizing and padding"): your row and the notice now sit inside
     .ovh-youcard, so the old rule (any .ovh-notice below .ovh-top) split .ovh-top into two columns with one child in
     them, and your row and Actor's notice took 1.25fr, half the menu, with nothing beside them. The two columns are
     the card's own now, side by side. */
  .ovh-top:has(> .ovh-notice > *) { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: stretch; }
  .ovh-youcard:has(> .ovh-notice > *) { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 6px; align-items: stretch; }
  .ovh-top .ovh-notice > .ovh-actor { height: 100%; }
}
.ovh-notice:empty { display: none; }
.ovh-notice .ovh-actor { box-sizing: border-box; min-height: 56px; padding: 8px 12px; border-radius: 16px; }
.ovh-notice .ovh-actor .ovh-face { width: 36px; height: 36px; font-size: 15px; }
/* Your row: you, then your round buttons (this site's own first). On a narrow screen the buttons go under your name. */
.ovh-me { flex-wrap: wrap; row-gap: 0; padding: 6px 6px 6px 8px; min-height: 56px; box-sizing: border-box; }
.ovh-acts { display: flex; align-items: center; gap: 4px; flex: none; }
/* 4.237.0, you: one slim row (your picture with its online dot, your name, Display, your account's menu); the menu sits
   in the top layer; what the site gives you are apps at the start of the grid. */
.ovh-mebox { margin: 2px 4px 8px; }
.ovh-mebox > .ovh-me { display: flex; align-items: center; gap: 6px; margin: 0; padding: 6px 6px 6px 8px; min-height: 0; border-radius: 18px; flex-wrap: nowrap;
  background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 8%, transparent); }
.ovh-mebox .ovh-who { flex: 1 1 auto; min-width: 0; min-height: 44px; gap: 11px; padding: 2px 6px 2px 2px; border-radius: 14px; transition: background-color .15s; }
@media (hover: hover) and (pointer: fine) { .ovh-mebox .ovh-who:hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 5%, transparent); } }
.ovh-mebox .ovh-av { width: 40px; height: 40px; }
.ovh-mebox .ovh-who-txt b { font-size: 15.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }
.ovh-mebox .ovh-who-txt small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; }
.ovh-mebox .ovh-me .ovh-ib { flex: none; width: 42px; height: 42px; border-radius: 13px; color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
.ovh-mebox .ovh-acct svg { transition: transform .25s cubic-bezier(.3, 1.4, .4, 1); }
.ovh-mebox .ovh-acct[aria-expanded="true"] { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); }
.ovh-mebox .ovh-acct[aria-expanded="true"] svg { transform: rotate(180deg); }
.ovh-acct-menu { min-width: 230px; padding: 6px; border-radius: 16px; background: var(--bg-secondary, #141a24); color: var(--text-primary, #e6edf7);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 10%, transparent), 0 18px 40px -12px rgba(0, 0, 0, .7); }
.ovh-acct-i { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 12px; border-radius: 11px; cursor: pointer; font-size: 14.5px; font-weight: 650; }
.ovh-acct-i svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; color: var(--text-secondary, #a8b3c4); }
.ovh-acct-i:hover, .ovh-acct-i:focus-visible { background: color-mix(in srgb, var(--text-primary, #e6edf7) 8%, transparent); }
.ovh-acct-i.is-danger, .ovh-acct-i.is-danger svg { color: var(--danger-text, var(--danger, #f87171)); }
.ovh-own-apps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 2px; margin-bottom: 4px; padding-bottom: 10px; border-bottom: 1px solid color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); }
.ovh-own-ic { color: hsl(var(--ovh-h, 220) 80% 72%); }
.ovh-own-ic svg { width: 46%; height: 46%; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
html[data-ov-motion=off] .ovh-mebox .ovh-acct svg { transition: none; }
/* Your AI plans (4.339.0): each coding agent's tightest plan window, what is left and when it resets, under the apps. */
.ovh-plans { margin: 12px 2px 4px; padding: 6px 10px 10px; border-radius: 18px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); border: 1px solid color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); }
.ovh-plans[hidden] { display: none; }
.ovh-plans-head { display: flex; align-items: center; gap: 10px; min-height: 44px; margin: 0 -4px; padding: 0 4px; border-radius: 12px; color: var(--text-primary, #e6edf7); text-decoration: none; }
.ovh-plans-head:hover, .ovh-plans-head:focus-visible { background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); }
.ovh-plans-head svg { width: 20px; height: 20px; flex: none; fill: none; stroke: var(--accent-light, var(--accent, #60a5fa)); stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.ovh-plans-head b { font-size: 14px; }
.ovh-plans-head small { margin-left: auto; font-size: 12px; font-weight: 600; color: var(--text-secondary, #a8b3c4); }
.ovh-plans-list { display: grid; gap: 10px; margin: 2px 0 0; padding: 0; list-style: none; }
.ovh-plan { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; gap: 5px 10px; font-size: 13px; }
.ovh-plan-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 650; color: var(--text-primary, #e6edf7); }
.ovh-plan-say { font-size: 12px; white-space: nowrap; color: var(--text-secondary, #a8b3c4); }
.ovh-plan-bar { grid-column: 1 / -1; height: 6px; overflow: hidden; border-radius: 99px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 10%, transparent); }
.ovh-plan-bar > i { display: block; width: var(--left, 0%); height: 100%; border-radius: inherit; background: var(--accent, #3b82f6); animation: ovhPlanGrow var(--ov-dur-4, .6s) var(--ov-ease-out, ease-out) both; }
.ovh-plan.is-low .ovh-plan-bar > i { background: var(--warning, #f59e0b); }
.ovh-plan.is-out .ovh-plan-bar > i { background: var(--danger, #f87171); }
@keyframes ovhPlanGrow { from { width: 0; } }
html[data-ov-motion=off] .ovh-plan-bar > i { animation: none; }
.ovh-ib.is-own { color: var(--accent-light, var(--accent, #60a5fa)); background: color-mix(in srgb, var(--accent, #3b82f6) 13%, transparent); }
.ovh-ib.is-text { width: auto; padding: 0 12px; border-radius: 999px; font-size: 12.5px; font-weight: 750; white-space: nowrap; }
@container ovh (max-width: 520px) {
  .ovh-me { padding: 8px 8px 6px 10px; }
  .ovh-acts { flex: 1 1 100%; flex-wrap: wrap; gap: 6px; padding: 6px 0 0 52px; }
  .ovh-acts .ovh-out { margin-left: auto; }
}
/* The tab row: on a phone only the chosen tab says its name (the others are their glyph and count), so the row also
   holds All and Edit; from 520 px every tab says its name. It stays at the top while the apps scroll. */
.ovh-tabrow { position: sticky; top: 0; z-index: 4; display: flex; align-items: center; gap: 8px; margin: 8px 0 6px; padding: 4px;
  background: color-mix(in srgb, var(--bg-secondary, #121826) 90%, transparent); -webkit-backdrop-filter: blur(14px) saturate(1.3); backdrop-filter: blur(14px) saturate(1.3); border-radius: 16px; }
/* 4.420.0 (the owner's phone, 12-13: "too much space" between the search bar and your card): 24 px of margins on nested
   boxes became 12, and the card is as wide as the cards under it (it sat 4 px in on each side). */
.ovh-youcard { margin: 0 0 8px; }
.ovh-youcard > .ovh-mebox { margin: 0 0 8px; }
/* 4.236.0 (the owner, 11-13: "more apparent that these are tabs … apps, then notifications, then history … the edit
   button twice … use the icon only"): the three tabs are one segmented track, each with its glyph and name, the chosen
   one lit; All and Edit are two round glyphs at the end (Edit turns into the check while you arrange). */
.ovh-tabrow .ovh-tabs { flex: 1 1 auto; min-width: 0; display: flex; gap: 2px; margin: 0; padding: 3px; border-radius: 14px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-primary, #e6edf7) 7%, transparent); }
.ovh-tabrow .ovh-tab { flex: 1 1 0; min-width: 0; min-height: 40px; padding: 0 6px; gap: 6px; border-radius: 11px; justify-content: center; transition: background-color .18s, color .18s; }
.ovh-tabrow .ovh-tab .ovh-tab-t { font-size: 13.5px; font-weight: 750; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-tabrow .ovh-tab svg { width: 19px; height: 19px; }
.ovh-tabrow .ovh-headtools { gap: 8px; }
.ovh-headtools .ovh-edit.is-done { background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); animation: ovhDoneIn .3s cubic-bezier(.34, 1.56, .64, 1); }
@keyframes ovhDoneIn { from { transform: scale(.8) rotate(-20deg); } }
html[data-ov-motion=off] .ovh-headtools .ovh-edit.is-done { animation: none; }
.ovh-tabrow .ovh-headtools { flex: none; display: flex; align-items: center; gap: 4px; }
@container ovh (max-width: 519px) {
  .ovh-tabrow .ovh-tab { padding: 0 4px; gap: 5px; }
}
@container ovh (max-width: 340px) { .ovh-tabrow .ovh-tab:not([aria-selected="true"]) .ovh-tab-t { display: none; } }
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { min-height: 42px; }
.ovh-tabrow .ovh-edit { width: 42px; }
.ovh-setlist { display: grid; gap: 2px; padding: 4px 0 8px; }
.ovh-setlist .ovh-acct-i { min-height: 52px; color: var(--text-primary, #e6edf7); text-decoration: none; }
.ovh-set-t { display: grid; min-width: 0; gap: 1px; }
.ovh-set-t b { font-size: 14.5px; font-weight: 700; }
.ovh-set-t small { font-size: 12.5px; font-weight: 500; color: var(--text-secondary, #a8b3c4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-headtools .ovh-edit.is-done { width: auto; }
/* Section heads: a marked glyph, the name, its count; buttons at the end. */
.ovh-sec { gap: 8px; padding: 12px 6px 6px; }
.ovh-sec > span { flex: 0 1 auto; min-width: 0; }
.ovh-sec-sp { flex: 1; }
.ovh-sec-ic { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 8px; background: color-mix(in srgb, var(--accent, #3b82f6) 15%, transparent); color: var(--accent-light, var(--accent, #60a5fa)); }
.ovh-sec-ic svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
.ovh-sec-n { flex: none; min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 9%, transparent); color: var(--text-secondary, #a8b3c4); font-size: 12px; font-weight: 750; line-height: 20px; letter-spacing: 0; text-align: center; }
/* Back is a round arrow; in All apps the search sits beside it. */
.ovh-head { gap: 8px; padding: 6px 4px; }
.ovh-back { flex: none; display: inline-grid; place-items: center; width: 44px; height: 44px; min-height: 44px; padding: 0; border-radius: 50%; background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); color: var(--text-primary, #e8ecf3); transition: background-color .15s, transform .12s; }
.ovh-back svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
.ovh-back:active { transform: scale(.92); }
.ovh-back:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (hover: hover) { .ovh-back:hover { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 15%, transparent); } }
.ovh-head .ovh-filter { flex: 1; min-width: 0; width: auto; margin: 0; }
/* The grid: four across on a phone, as many as fit from 560 px. */
.ovh-grid, .ovh-own-apps { grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (min-width: 560px) { .ovh-grid, .ovh-own-apps { grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); } }
/* App icons: the glyph at 58% of the tile. */
.ovh-ic > .ov-icon { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.ovh-ic > .ov-icon svg { position: absolute; left: -13%; top: -13%; width: 126%; height: 126%; margin: 0; transform: none !important; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: auto; gap: 9%; padding: 14%; box-sizing: border-box; place-content: center stretch; align-content: center; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span { position: relative; display: block; width: 100%; height: auto; aspect-ratio: 1; align-self: center; border-radius: var(--ov-app-corner, 22.5%); overflow: hidden;
  background: linear-gradient(150deg, hsl(var(--ovh-h, 215) 72% 58% / .55), hsl(var(--ovh-h, 215) 70% 38% / .35)); box-shadow: inset 0 0 0 1px hsl(var(--ovh-h, 215) 70% 66% / .3); }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span > .ov-icon { position: absolute; inset: 0; width: 100%; height: 100%; display: block; --ovi-glyph: hsl(var(--ovh-h, 215) 92% 86%); color: hsl(var(--ovh-h, 215) 92% 86%); }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic > span > .ov-icon svg { position: absolute; left: -23%; top: -23%; width: 146%; height: 146%; margin: 0; transform: none !important; }
:root[data-theme-mode="light"] .ovh-grid .ovh-folder .ovh-ic > span > .ov-icon { --ovi-glyph: hsl(var(--ovh-h, 215) 70% 28%); color: hsl(var(--ovh-h, 215) 70% 28%); }
/* Names: two balanced lines, centred, never "…". */
.ovh-name { white-space: normal; text-overflow: clip; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-align: center; line-height: 1.2; text-wrap: balance; overflow-wrap: normal; word-break: normal; }
.ovh-grid:not(.ovh-recent) .ovh-name { font-size: 12px; letter-spacing: -.005em; }
/* A + to put an app on Home sits on its icon's corner, not in the cell's. */
.ovh-grid .ovh-app > .ovh-badge { top: 0; left: calc(50% - min(50% - 6px, 36px) - 8px); width: 24px; height: 24px; font-size: 15px; }
/* Touch, pen and mouse: a press sinks the icon at once; a mouse lifts it and lights it in its own hue. */
.ovh-ic { transition: transform .22s cubic-bezier(.2, 1.4, .4, 1), box-shadow .22s; }
.ovh-app:active .ovh-ic { transform: scale(.93); transition-duration: .08s; }
@media (hover: hover) and (pointer: fine) {
  .ovh-app:hover .ovh-ic { transform: translateY(-3px) scale(1.04); box-shadow: inset 0 0 0 1px hsl(var(--ovh-h, 215) 75% 70% / .5), 0 12px 26px -8px hsl(var(--ovh-h, 215) 75% 45% / .6); }
  .ovh-app:hover .ovh-name { opacity: 1; }
}
html[data-ov-motion=off] .ovh-ic { transition: none; }
/* Recent: where you were, in days, as cards with the whole title; two columns when there is room. */
.ovh-hist-list { display: grid; gap: 8px; padding: 0 4px; }
@container ovh (min-width: 600px) { .ovh-hist-list { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ovh-hist-day { grid-column: 1 / -1; margin: 8px 4px 0; font-size: 12px; font-weight: 800; letter-spacing: .02em; color: var(--text-muted, #93a0b4); }
.ovh-hist-day:first-child { margin-top: 0; }
.ovh-hrow { box-sizing: border-box; display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 70px; padding: 10px 12px; border-radius: 16px; color: inherit; text-decoration: none;
  background: color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.08));
  transition: background-color .15s, transform .15s; animation: ovh-rise .34s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i, 0) * 22ms); }
.ovh-hrow .ovh-ic { flex: none; width: 48px; height: 48px; border-radius: 15px; }
.ovh-htxt { min-width: 0; display: grid; gap: 3px; }
.ovh-htxt b { font-size: 14.5px; font-weight: 700; line-height: 1.28; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ovh-htxt small { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-secondary, #a8b3c4); }
.ovh-hrow.is-live { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--live-red, #ef4444) 45%, transparent); }
.ovh-hrow:active { transform: scale(.985); }
.ovh-hrow:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) { .ovh-hrow:hover { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); transform: translateY(-1px); } }
.ovh-hist-more[hidden] { display: none; }
/* 4.317.0: a row drawn again (a pick while editing, the history arriving) stays still; only rows added as you scroll come in. */
.ovh-hrow.is-seen { animation: none; }
/* 4.380.0: Saved, at the top of History, drawn as one of its rows (ovh-srow, not ovh-hrow: it is not a place you were). */
.ovh-saved { padding: 0 4px 6px; }
.ovh-srow { box-sizing: border-box; display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 60px; padding: 8px 12px; border-radius: 14px; color: inherit; text-decoration: none;
  background: color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent); box-shadow: inset 0 0 0 1px var(--border, rgba(255,255,255,.08)); transition: background-color .15s, transform .15s; }
.ovh-srow .ovh-ic { flex: none; width: 42px; height: 42px; border-radius: 13px; }
.ovh-srow .ovh-htxt { flex: 1; gap: 2px; }
@media (hover: hover) and (pointer: fine) { .ovh-srow:hover { background: color-mix(in srgb, var(--text-primary, #e8ecf3) 8%, transparent); } }
.ovh-srow:active { transform: scale(.985); }
.ovh-srow:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
html[data-ov-motion=off] .ovh-srow { transition: none; }
/* 4.317.0: a History row is one tight line of title with its time at the right, and its site under it in its colour. */
.ovh-hist .ovh-hrow { min-height: 60px; padding: 8px 12px; gap: 12px; border-radius: 14px; }
.ovh-hist .ovh-hrow .ovh-ic { width: 42px; height: 42px; border-radius: 13px; }
.ovh-hist .ovh-htxt { flex: 1; gap: 2px; }
.ovh-htop { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
.ovh-htxt .ovh-htop b { flex: 1; min-width: 0; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: unset; font-size: 14.5px; }
.ovh-htxt small.ovh-when { flex: none; display: block; font-size: 12px; color: var(--text-muted, #8b97ab); font-variant-numeric: tabular-nums; }
.ovh-htxt small.ovh-hmeta { min-width: 0; }
.ovh-site { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: normal; font-weight: 650; color: hsl(var(--ovh-h, 215) 70% 74%); }
.ovh-htxt .ovh-site b { display: inline; font-size: inherit; line-height: inherit; font-weight: 650; -webkit-line-clamp: unset; overflow: visible; }   /* History's .ovh-htxt b is a two-line block: not here */
.ovh-site i { font-style: normal; font-weight: 500; color: var(--text-muted, #8b97ab); }
:root[data-theme-mode="light"] .ovh-site { color: hsl(var(--ovh-h, 215) 65% 34%); }
.ovh-hist-more.is-busy { pointer-events: none; opacity: .65; }
.ovh-hist-more.is-busy::after { content: ""; display: inline-block; width: 6px; height: 6px; margin-left: 8px; border-radius: 50%; background: currentColor; vertical-align: middle; animation: ovh-hist-wait 1s ease-in-out infinite; }
@keyframes ovh-hist-wait { 50% { opacity: .2; transform: scale(.6); } }
html[data-ov-motion=off] .ovh-hist-more.is-busy::after { animation: none; }
@keyframes ovh-rise { from { opacity: 0; transform: translateY(8px); } }
@keyframes ovh-rise-calm { from { opacity: 0; } }
html[data-ov-motion=reduced] .ovh-hrow { animation-name: ovh-rise-calm; animation-delay: 0s; }
html[data-ov-motion=off] .ovh-hrow { animation: none; }

/* 4.223.0, round two: All and Edit in the tab row; the tabs as one segmented control whose ink slides to the chosen tab,
   and the tab's content slides in from its side (the owner, 11-12: "animations, effects to the tabs … aligned more
   perfectly … bigger font size and better icon size"). */
.ovh-tabrow .ovh-tabs { position: relative; isolation: isolate; }
.ovh-tabrow .ovh-tab[aria-selected="true"] { background: transparent; box-shadow: none; }
.ovh-tabrow .ovh-tab { font-size: 14.5px; gap: 8px; }
.ovh-tabrow .ovh-tab svg { width: 19px; height: 19px; transition: transform .25s cubic-bezier(.3, 1.4, .4, 1); }
.ovh-tabrow .ovh-tab[aria-selected="true"] svg { transform: scale(1.08); }
@media (hover: hover) and (pointer: fine) { .ovh-tabrow .ovh-tab:not([aria-selected="true"]):hover { background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); } }
.ovh-tabrow .ovh-tab:active svg { transform: scale(.9); }
html[data-ov-motion=off] .ovh-tabrow .ovh-tab svg { transition: none; }
.ovh[data-enter] > :not(.ovh-top):not(.ovh-tabrow) { animation: ovh-pane-r .3s cubic-bezier(.2, .8, .2, 1) both; }
/* 4.238.0, labels and glyphs (the owner, 11-13: "the icons are so small, make them use more of the space, less padding …
   the text apps … a little bigger … better consistency"): every app's name (yours too) one size and weight; the glyphs
   fill more of their tiles and of the round buttons. */
.ovh-grid:not(.ovh-recent) .ovh-name, .ovh-own-apps .ovh-name { font-size: 13.5px; font-weight: 800; letter-spacing: .005em; color: color-mix(in srgb, var(--text-primary, #e8ecf3) 94%, transparent); opacity: 1; }
.ovh-own-apps .ovh-name { font-family: 'OV Brand', Nunito, Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
.ovh-own-ic svg { width: 56%; height: 56%; stroke-width: 2; }
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { width: 48px; min-width: 48px; height: 48px; }
.ovh-tabrow .ovh-allbtn svg, .ovh-tabrow .ovh-edit svg { width: 26px; height: 26px; }
.ovh-tabrow .ovh-tab .ovh-tab-t { text-overflow: clip; }
.ovh-mebox .ovh-me .ovh-ib svg { width: 26px; height: 26px; }
/* 4.238.0, round two (the owner's phone, 11-13: "the tabs are still off center … the icons aren't big enough, not even
   nearly … and neither are the button icons"): the ink sits on its tab by the track's geometry; glyphs are 26 px on the
   tabs and 22-24 px on every round button. */
.ovh-tabrow .ovh-tab { min-height: 48px; gap: 8px; }
.ovh-tabrow .ovh-tab svg { width: 26px; height: 26px; }
/* Round three (the owner, 11-13: "hide the label of the inactive tabs … add the badges back"): the chosen tab is lit and
   widens to show its name; the others are their glyphs; the count sits on the bell's corner. */
.ovh-tabrow .ovh-tabs { gap: 4px; }
.ovh-tabrow .ovh-tab { flex: 1 1 0; min-width: 52px; min-height: 48px; padding: 0 10px; gap: 0; transition: flex-grow .36s cubic-bezier(.3, 1.2, .4, 1), background-color .25s, box-shadow .25s, color .2s; }
.ovh-tabrow .ovh-tab[aria-selected="true"]:not(.is-new), .ovh-tabrow .ovh-tab.is-was { flex-grow: 2.4; color: var(--text-primary, #e6edf7); background: var(--bg-secondary, #121826);
  box-shadow: 0 1px 2px rgba(0,0,0,.3), inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 35%, transparent), 0 6px 18px -8px color-mix(in srgb, var(--accent, #3b82f6) 60%, transparent); }
:root[data-theme-mode="light"] .ovh-tabrow .ovh-tab[aria-selected="true"]:not(.is-new), :root[data-theme-mode="light"] .ovh-tabrow .ovh-tab.is-was { background: #fff; }
.ovh-tabrow .ovh-tab .ovh-tab-t { display: block; max-width: 0; margin-left: 0; opacity: 0; font-size: 14.5px; font-weight: 750; transition: max-width .36s cubic-bezier(.3, 1.1, .4, 1), margin-left .36s, opacity .2s; }
.ovh-tabrow .ovh-tab[aria-selected="true"]:not(.is-new) .ovh-tab-t, .ovh-tabrow .ovh-tab.is-was .ovh-tab-t { max-width: 8em; margin-left: 8px; opacity: 1; }
.ovh-tab-g { position: relative; flex: none; display: grid; place-items: center; }
.ovh-tab-g .ovh-tab-n { position: absolute; top: -8px; left: calc(100% - 10px); margin: 0; }
html[data-ov-motion=reduced] .ovh-tabrow .ovh-tab, html[data-ov-motion=reduced] .ovh-tabrow .ovh-tab .ovh-tab-t { transition-duration: .15s; }
html[data-ov-motion=off] .ovh-tabrow .ovh-tab, html[data-ov-motion=off] .ovh-tabrow .ovh-tab .ovh-tab-t { transition: none; }
.ovh-mebox .ovh-me .ovh-ib { width: 44px; height: 44px; }
.ovh-mebox .ovh-me .ovh-ib svg { width: 24px; height: 24px; }
.ovh-actor .ovh-go.is-ic svg, .ovh-actor .ovh-go.is-answer svg { width: 24px; height: 24px; }
.ovh-tabrow .ovh-allbtn svg, .ovh-tabrow .ovh-edit svg { width: 22px; height: 22px; }
.ovh-sec .ovh-edit svg { width: 22px; height: 22px; }
.ovh-sec .ovh-allbtn svg { width: 20px; height: 20px; }
.ovh-back svg { width: 24px; height: 24px; }
.ovh-actor.is-invite .ovh-x svg, .ovh-notice .ovh-actor.is-invite .ovh-x svg { width: 20px; height: 20px; }
.ovh[data-enter="left"] > :not(.ovh-top):not(.ovh-tabrow) { animation-name: ovh-pane-l; }
@keyframes ovh-pane-r { from { opacity: 0; transform: translateX(18px); } }
/* History's Edit (4.284.0): a row is picked with a tap, its check pops in; the bar sits at the foot, in reach of a thumb;
   forgotten rows fold away. Off keeps the states, without the motion. */
.ovh-hrow.is-pick { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; cursor: pointer; padding: 8px 10px; border-radius: 14px; }
.ovh-hrow.is-pick:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovh-hrow.is-pick.is-on { background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); }
.ovh-check { flex: none; order: -1; width: 24px; height: 24px; border-radius: 50%; box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--text-secondary, #a8b3c4) 70%, transparent); display: grid; place-items: center; transition: background-color .15s, box-shadow .15s; }
.ovh-hrow.is-on .ovh-check { background: var(--accent, #3b82f6); box-shadow: none; animation: ovh-check-pop .3s cubic-bezier(.3, 1.6, .4, 1); }
.ovh-hrow.is-on .ovh-check::after { content: ''; width: 10px; height: 5px; border: solid #fff; border-width: 0 0 2.5px 2.5px; transform: translateY(-1px) rotate(-45deg); }
@keyframes ovh-check-pop { from { transform: scale(.5); } }
.ovh-hrow.is-going { animation: ovh-hrow-go .26s ease-in both; }
@keyframes ovh-hrow-go { to { opacity: 0; transform: translateX(calc(-24px * var(--ov-move, 1))); max-height: 0; padding-block: 0; } }
.ovh-hbar { position: sticky; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); z-index: 2; display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 8px 8px 8px 14px; border-radius: 16px;
  background: color-mix(in srgb, var(--bg-secondary, #141a24) 92%, transparent); box-shadow: 0 10px 28px -12px rgba(0, 0, 0, .7), inset 0 0 0 1px var(--border, rgba(148, 163, 184, .2));
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: ovh-hbar-in .24s cubic-bezier(.2, .8, .2, 1) both; }
.ovh-hbar[hidden] { display: none; }
@keyframes ovh-hbar-in { from { opacity: 0; transform: translateY(calc(12px * var(--ov-move, 1))); } }
.ovh-hbar-n { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; color: var(--text-secondary, #b6b6c0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovh-hbar-b { flex: none; min-height: 40px; padding: 0 14px; border: 0; border-radius: 999px; font: inherit; font-size: 14px; font-weight: 750; cursor: pointer;
  color: var(--text-primary, #ececf1); background: color-mix(in srgb, var(--text-primary, #ececf1) 8%, transparent); }
.ovh-hbar-b.is-danger { color: #fff; background: var(--danger, #dc2626); }
.ovh-hbar-b:disabled { opacity: .45; cursor: default; }
html[data-ov-motion=off] .ovh-hrow.is-on .ovh-check, html[data-ov-motion=off] .ovh-hrow.is-going, html[data-ov-motion=off] .ovh-hbar { animation: none; }
@keyframes ovh-pane-l { from { opacity: 0; transform: translateX(-18px); } }
html[data-ov-motion=reduced] .ovh[data-enter] > :not(.ovh-top):not(.ovh-tabrow) { animation-name: ovh-rise-calm; }
html[data-ov-motion=off] .ovh[data-enter] > :not(.ovh-top):not(.ovh-tabrow) { animation: none; }
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 42px; border-radius: 12px; cursor: pointer;
  font-size: 13.5px; font-weight: 700; color: var(--text-secondary, #a8b3c4); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 6%, transparent); transition: background-color .15s, color .15s, transform .12s; -webkit-tap-highlight-color: transparent; }
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { position: relative; width: 44px; min-width: 44px; height: 44px; padding: 0; }
.ovh-headtools .ovh-edit.is-done { background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); }
.ovh-tabrow .ovh-allbtn svg, .ovh-tabrow .ovh-edit svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.ovh-headtools .ovh-allbtn b { font-weight: 800; font-variant-numeric: tabular-nums; color: var(--text-primary, #e8ecf3); }
.ovh-tabrow .ovh-allbtn b { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; display: grid; place-items: center; font-size: 12px; line-height: 1;
  background: var(--bg-tertiary, #1f2937); box-shadow: 0 0 0 2px var(--bg-secondary, #141a24); }
.ovh-tabrow .ovh-allbtn:focus-visible, .ovh-tabrow .ovh-edit:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.ovh-tabrow .ovh-allbtn:active, .ovh-tabrow .ovh-edit:active { transform: scale(.94); }
@media (hover: hover) and (pointer: fine) { .ovh-tabrow .ovh-allbtn:hover, .ovh-tabrow .ovh-edit:not(.is-done):hover { color: var(--text-primary, #e8ecf3); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 13%, transparent); } }
@container ovh (max-width: 380px) { .ovh-tabrow .ovh-allbtn span { display: none; } }

/* Your own AI, not yet set up: one slim row under you (its mark, two short lines, Set it up, ×). */
.ovh-notice .ovh-actor.is-invite { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 8px 8px 10px; }
.ovh-notice .ovh-actor.is-invite .ovh-face { flex: none; grid-row: auto; align-self: center; width: 40px; height: 40px; border-radius: 12px; }
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt { display: grid; flex: 1; min-width: 0; gap: 1px; }
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt small { -webkit-line-clamp: 2; font-size: 12.5px; line-height: 1.3; }
.ovh-notice .ovh-actor.is-invite .ovh-acts { flex: none; display: flex; flex-direction: row; align-items: center; gap: 4px; grid-column: auto; padding: 0; }
.ovh-notice .ovh-actor.is-invite .ovh-go { height: 38px; padding: 0 14px; }
.ovh-notice .ovh-actor.is-invite .ovh-x { display: grid; place-items: center; width: 38px; min-height: 38px; height: 38px; padding: 0; }
.ovh-notice .ovh-actor.is-invite .ovh-x svg { width: 16px; height: 16px; }

/* Names in the brand face (OV Brand, Nunito 700–900, loaded by the navbar on every site): app names, the tabs, section
   heads; the words you read (times, notes) stay in the UI face. Section heads are names now, not small capitals. */
.ovh-name, .ovh-tab, .ovh-sec > span, .ovh-allbtn, .ovh-hist-day, .ovh-htxt b, .ovh-who-txt b, .ovh-actor-txt b { font-family: 'OV Brand', Nunito, Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
.ovh-grid:not(.ovh-recent) .ovh-name { font-size: 13px; font-weight: 800; letter-spacing: .005em; color: color-mix(in srgb, var(--text-primary, #e8ecf3) 92%, transparent); opacity: 1; }
.ovh-tabrow .ovh-tab { font-weight: 800; letter-spacing: .005em; }
.ovh-sec { font-size: 15px; font-weight: 800; letter-spacing: .005em; text-transform: none; color: var(--text-primary, #e8ecf3); }
.ovh-sec small { font-family: inherit; }
.ovh-hist-day { font-size: 13px; font-weight: 800; letter-spacing: .01em; color: var(--text-secondary, #a8b3c4); }
.ovh-who-txt b { font-size: 16px; font-weight: 800; letter-spacing: .005em; }
.ovh-actor-txt b { font-weight: 800; }
.ovh-grid:not(.ovh-recent) .ovh-folder .ovh-ic { gap: 7%; padding: 11%; }

/* The AI card: its face says what it is doing (a glyph on its picture's corner, or the whole face), working ones breathe
   (Calm: slower; Off: still); Open is a round arrow, Answer a pill with its glyph. */
.ovh-actor .ovh-face { position: relative; overflow: visible; }
.ovh-actor .ovh-face img { border-radius: 50%; }
.ovh-doing { position: absolute; right: -4px; bottom: -4px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; color: #fff;
  background: linear-gradient(140deg, var(--accent, #3b82f6), color-mix(in srgb, var(--accent, #3b82f6) 45%, #a855f7)); box-shadow: 0 0 0 2px var(--bg-secondary, #141a24); }
.ovh-doing svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; }
.ovh-face.is-glyph { border-radius: 13px; background: linear-gradient(140deg, var(--accent, #3b82f6), color-mix(in srgb, var(--accent, #3b82f6) 45%, #a855f7)); }
.ovh-face.is-glyph .ovh-doing { position: static; width: 100%; height: 100%; border-radius: inherit; background: none; box-shadow: none; }
.ovh-face.is-glyph .ovh-doing svg { width: 22px; height: 22px; }
.ovh-doing.is-waiting { background: linear-gradient(140deg, #f59e0b, #ef4444); }
.ovh-face.is-glyph:has(.is-waiting) { background: linear-gradient(140deg, #f59e0b, #ef4444); }
.ovh-face.is-glyph:has(.is-working) { animation: ovh-breathe 2.4s ease-in-out infinite; }
@keyframes ovh-breathe { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); } }
html[data-ov-motion=reduced] .ovh-face.is-glyph:has(.is-working) { animation-duration: 5s; }
html[data-ov-motion=off] .ovh-face.is-glyph:has(.is-working) { animation: none; }
.ovh-actor .ovh-go.is-ic { flex: none; display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border-radius: 50%; color: var(--accent-light, var(--accent, #60a5fa));
  background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); transition: transform .2s cubic-bezier(.3, 1.4, .4, 1), background-color .15s; }
.ovh-actor .ovh-go.is-ic svg, .ovh-actor .ovh-go.is-answer svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.ovh-actor .ovh-go.is-answer { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px 0 11px; border-radius: 999px; background: var(--accent-strong, var(--accent, #2563eb)); color: var(--on-accent-strong, #fff); font-weight: 750; font-size: 13.5px; }
@media (hover: hover) and (pointer: fine) { .ovh-actor:hover .ovh-go.is-ic { transform: translate(2px, -2px); background: color-mix(in srgb, var(--accent, #3b82f6) 24%, transparent); } }

/* 4.223.1: the notice's name stays on one line ("Your own AI", not "Your own / AI"); its sentence takes the wrap. */
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt b { white-space: nowrap; overflow: hidden; text-overflow: clip; }
/* 12-12 (the owner's desktop shot of You, "bad sizing"): in the notice the invitation is a flex row (a rule above), but its
   words kept the grid's placements (name in column 2, the sentence across 2 to 5), so they made a grid of four implicit
   columns of 32 px and "Your own AI" was cut to "Your". In the notice the words are one plain column. */
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt { display: grid; grid-template-columns: minmax(0, 1fr); }
.ovh-notice .ovh-actor.is-invite .ovh-actor-txt > * { grid-column: auto; grid-row: auto; }
@container ovh (max-width: 400px) { .ovh-notice .ovh-actor.is-invite .ovh-go { padding: 0 12px; font-size: 13px; } }

/* 4.238.0, the last word (later than every rule above): the round buttons' glyphs fill more of them (the owner, 11-13:
   "the icons are so small, make them use more of the space, less padding"); the bell rings once when something is new;
   the notifications tab takes the menu's whole height, its foot at the bottom ("take up the full height properly"). */
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { width: 48px; min-width: 48px; height: 48px; }
.ovh-tabrow .ovh-allbtn svg, .ovh-tabrow .ovh-edit svg { width: 26px; height: 26px; }
.ovh-actor .ovh-go.is-ic { width: 44px; height: 44px; }
.ovh-actor .ovh-go.is-ic svg, .ovh-actor .ovh-go.is-answer svg { width: 24px; height: 24px; }
.ovh-mebox .ovh-me .ovh-ib { width: 46px; height: 46px; }
.ovh-mebox .ovh-me .ovh-ib svg { width: 26px; height: 26px; }
.ovh-tab.has-new .ovh-tab-g > svg { transform-origin: 50% 14%; animation: ovh-ring 1.6s cubic-bezier(.36, .07, .19, .97) .3s 1 both; }
@keyframes ovh-ring { 10% { transform: rotate(16deg); } 22% { transform: rotate(-13deg); } 34% { transform: rotate(9deg); } 46% { transform: rotate(-6deg); } 58% { transform: rotate(3deg); } 70%, 100% { transform: rotate(0); } }
html[data-ov-motion=reduced] .ovh-tab.has-new .ovh-tab-g > svg { animation-duration: .9s; }
html[data-ov-motion=off] .ovh-tab.has-new .ovh-tab-g > svg { animation: none; }
.ovs-list > .ovh:has(> .ovh-notes) { min-height: 100%; box-sizing: border-box; display: flex; flex-direction: column; }
.ovh > .ovh-notes { flex: 1 1 auto; display: flex; flex-direction: column; }
.ovh > .ovh-notes > .openvibe-notif-dock { flex: 1 1 auto; }
.ovh > .ovh-notes .openvibe-nv-foot { margin-top: auto; }
.ovh > .ovh-notes .openvibe-nv-list:has(> .openvibe-nv-empty) { flex: 1 1 auto; display: grid; place-items: center; }
.ovh-tabrow { margin: 0 0 4px; padding: 3px; gap: 6px; }
.ovh-tabrow .ovh-tabs { padding: 2px; }
.ovh-tabrow .ovh-tab { min-height: 42px; }
.ovh-tabrow .ovh-tab svg { width: 27px; height: 27px; }
.ovh-tabrow .ovh-allbtn, .ovh-tabrow .ovh-edit { width: 44px; min-width: 44px; height: 44px; }
`;
        document.head.appendChild(st);
    }

    // ── The arrangement ────────────────────────────────────────────────────────────────────────────────────────
    function readLocal() { try { const v = JSON.parse(localStorage.getItem(HOME_KEY) || 'null'); return v && Array.isArray(v.home) ? v : null; } catch { return null; } }
    function writeLocal(l) { try { localStorage.setItem(HOME_KEY, JSON.stringify(l)); } catch { /* a private window keeps it for this opening */ } }
    const homeUrl = (o) => `${o.apiBase || 'https://openvibe.network'}/api/v1/me/home-screen`;
    const signedIn = (o) => !!(o.token && o.user && !o.user.is_anon);
    // A person the bar knows, with or without a token for the network's reads (a site with its own session, Run's):
    // You's tabs are theirs either way (4.236.0; the owner, 11-13: "what happened to all the tabs … bring all that back").
    const known = (o) => !!(o.user && !o.user.is_anon);
    let putTimer = 0;
    function pushRemote(o, l) {
        if (!signedIn(o) || typeof fetch !== 'function') return;
        clearTimeout(putTimer);
        putTimer = setTimeout(() => {
            fetch(homeUrl(o), { method: 'PUT', credentials: 'omit', headers: { Authorization: `Bearer ${o.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ home: l.home.slice(0, HOME_MAX), folders: l.folders }) }).catch(() => {});
        }, 600);
    }
    let remoteAsked = false;
    async function pullRemote(o) {
        if (remoteAsked || !signedIn(o) || typeof fetch !== 'function') return null;
        remoteAsked = true;
        try {
            const r = await fetch(homeUrl(o), { credentials: 'omit', headers: { Authorization: `Bearer ${o.token}` } });
            if (!r.ok) return null;
            const j = await r.json();
            return j && Array.isArray(j.home) ? { home: j.home.filter((x) => typeof x === 'string').slice(0, HOME_MAX), folders: Array.isArray(j.folders) ? j.folders : [] } : null;
        } catch { return null; }
    }

    /** Every app the menu knows, by id: sites, the person's own places (Files, Wallet…), the folders. */
    function universe(o) {
        const byId = new Map();
        (o.apps || []).forEach((a) => { if (a && a.id && safe(a.url)) byId.set(a.id, a); });
        (o.yours || []).forEach((a) => { if (a && a.id && safe(a.url)) byId.set(a.id, a); });
        return byId;
    }
    // The network's eight groups, in the menu's own order (OpenVibe.Network frame/sites.js GROUPS, the owner's
    // regrouping of 2026-11-10), as folders for the sites past the first page (until the person arranges their home).
    const GROUP_FOLDERS = [['watch', 'Watch & stream'], ['talk', 'Talk & belong'], ['play', 'Play'], ['read', 'Read & ask'], ['shop', 'Shop & money'], ['tools', 'Free tools'], ['make', 'Make with AI'], ['build', 'For developers']];
    // A group folder's id: `g-watch` …; Build keeps `build`, the id saved home screens already use.
    const folderId = (g) => (g === 'build' ? 'build' : `g-${g}`);
    // Saved before the regrouping: the old group ids map onto the new folders.
    const FOLDER_ALIAS = { 'g-streams': 'g-watch', 'g-people': 'g-talk', 'g-games': 'g-play', 'g-answers': 'g-read' };
    const normalizeFolder = (id) => (id.startsWith('folder:') ? `folder:${FOLDER_ALIAS[id.slice(7)] || id.slice(7)}` : id);
    function topSites(o) {
        const mineFirst = (o.yours || []).filter((y) => ['you:vibe', 'you:codes', 'you:files', 'you:wallet'].includes(y.id));
        const limit = Math.max(6, 12 - 2 - mineFirst.length);
        // Leave at least one app in every group for its folder: a group that is all singles has no folder to open.
        const left = new Map();
        for (const a of o.apps || []) left.set(a.group, (left.get(a.group) || 0) + 1);
        const sites = [];
        for (const a of o.apps || []) {
            if (a.group === 'build') continue;
            if ((left.get(a.group) || 0) <= 1) continue;
            left.set(a.group, left.get(a.group) - 1);
            sites.push(a.id);
            if (sites.length >= limit) break;
        }
        return sites;
    }
    function folderDefs(o) {
        const apps = o.apps || [];
        const top = new Set(topSites(o));
        const groups = GROUP_FOLDERS.map(([g, name]) => ({ id: folderId(g), name, group: g, apps: apps.filter((a) => a.group === g && !top.has(a.id)).map((a) => a.id), glyph: 'grid' }))
            .filter((f) => f.apps.length);
        return groups.concat([
            { id: 'tools', name: 'Quick tools', apps: (o.tools || []).map((t) => t.id), glyph: 'tools', more: { label: `All ${o.toolCount || (o.tools || []).length} tools`, href: 'https://openvibe.tools/' } },
        ]).filter((f) => f.apps.length);
    }
    /** Until the person arranges it: their own places first (signed in), then the most used and popular sites, then
     *  one folder per group (the menu's eight, in its order) and the quick tools. */
    function defaultHome(o) {
        const mineFirst = (o.yours || []).filter((y) => ['you:vibe', 'you:codes', 'you:files', 'you:wallet'].includes(y.id)).map((y) => y.id);
        const groupFolders = folderDefs(o).filter((f) => f.group).map((f) => `folder:${f.id}`);
        return mineFirst.concat(topSites(o), groupFolders, ['folder:tools']);
    }
    function layoutOf(o) {
        const byId = universe(o);
        const folders = folderDefs(o);
        const known = (id) => byId.has(id) || (id.startsWith('folder:') && folders.some((f) => `folder:${f.id}` === id));
        const l = readLocal();
        const home = (l ? l.home : defaultHome(o)).map(normalizeFolder).filter((id, i, a) => known(id) && a.indexOf(id) === i).slice(0, HOME_MAX);
        return { home, folders, arranged: !!l, byId };
    }

    // Line icons for the buttons beside your name (24-unit boxes, optically centred), built as nodes.
    const ICON = {
        pencil: [['path', { d: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z' }], ['path', { d: 'M13.5 6.5l4 4' }]],
        check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
        chev: [['path', { d: 'M6.5 9.5l5.5 5.5 5.5-5.5' }]],
        briefcase: [['rect', { x: 3.5, y: 7.2, width: 17, height: 12.3, rx: 2.4 }], ['path', { d: 'M8.8 7.2V5.6a1.8 1.8 0 0 1 1.8-1.8h2.8a1.8 1.8 0 0 1 1.8 1.8v1.6M3.5 12.6h17' }]],
        bell: [['path', { d: 'M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5Z' }], ['path', { d: 'M9.94 18.97a2.16 2.16 0 0 0 4.13 0' }]],
        history: [['path', { d: 'M3.8 12.1a8.3 8.3 0 1 0 2.5-5.9L3.8 8.5M3.8 4.2v4.2h4.2' }], ['path', { d: 'M12 7.9v4.3l3.1 1.9' }]],
        attach: [['path', { d: 'M12 5v14M5 12h14' }]],
        plus: [['circle', { cx: 9.5, cy: 8.5, r: 3.2 }], ['path', { d: 'M3.5 18.5c1-2.900 3.300-4.400 6-4.400 1.300 0 2.500.300 3.500 1' }], ['path', { d: 'M18 13.500v6M15 16.500h6' }]],
        out: [['path', { d: 'M13.500 4.500h4a1.500 1.500 0 0 1 1.500 1.500v12a1.500 1.500 0 0 1-1.500 1.500h-4' }], ['path', { d: 'M9.500 8l-4 4 4 4M5.500 12h9.500' }]],
        grid: [['rect', { x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.6 }], ['rect', { x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.6 }]],
        look: [['path', { d: 'M12 3a9 9 0 1 0 0 18c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-1 .8-1.7 1.7-1.7h2.1A4.4 4.4 0 0 0 21 11c0-4.4-4-8-9-8Z' }],
            ['circle', { cx: 7.6, cy: 11.4, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 10.4, cy: 7.4, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 15, cy: 7.6, r: 1.1, fill: 'currentColor', stroke: 'none' }]],
        gear: [['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z' }]],
        x: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
        image: [['rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 }], ['circle', { cx: 9, cy: 10, r: 1.8 }], ['path', { d: 'M4 17.5l4.6-4.4a1.5 1.5 0 0 1 2 0l2.4 2.3 2.2-2a1.5 1.5 0 0 1 2 0l3.3 3' }]],
        eye: [['path', { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z' }], ['circle', { cx: 12, cy: 12, r: 2.8 }]],
        heart: [['path', { d: 'M12 20s-7.2-4.4-8.9-8.8C1.9 7.9 4 4.8 7.2 4.8c1.9 0 3.4 1 4.8 2.9 1.4-1.9 2.9-2.9 4.8-2.9 3.2 0 5.3 3.1 4.1 6.4C19.2 15.6 12 20 12 20Z' }]],
        reply: [['path', { d: 'M20.5 11.6a8 8 0 0 1-11.7 7.1L4 20l1.3-4.4a8 8 0 1 1 15.2-4Z' }]],
        people: [['circle', { cx: 9, cy: 8.5, r: 3.2 }], ['path', { d: 'M3 19.5c.8-3.2 3.1-5 6-5s5.2 1.8 6 5' }], ['circle', { cx: 16.8, cy: 9.2, r: 2.4 }], ['path', { d: 'M16.6 14.6c2.2.2 3.8 1.7 4.4 4.4' }]],
        trophy: [['path', { d: 'M8 4h8v5.2a4 4 0 0 1-8 0V4Z' }], ['path', { d: 'M8 6H5.2c0 2.3 1.2 3.8 3.1 4.1M16 6h2.8c0 2.3-1.2 3.8-3.1 4.1M12 13.2V17M8.8 20h6.4M10 17h4' }]],
        calendar: [['rect', { x: 3.5, y: 5, width: 17, height: 15.5, rx: 3 }], ['path', { d: 'M3.5 10h17M8 3v4M16 3v4' }]],
        chat: [['path', { d: 'M5 5h11a2.5 2.5 0 0 1 2.5 2.5v6A2.5 2.5 0 0 1 16 16H10l-4.5 3.5V16H5a2.5 2.5 0 0 1-2.5-2.5v-6A2.5 2.5 0 0 1 5 5Z' }], ['path', { d: 'M7 9.5h7M7 12.5h4' }]],
        page: [['path', { d: 'M6.5 3h7.5l4 4v14h-11.5Z' }], ['path', { d: 'M14 3v4h4M9.5 12h5M9.5 15.5h5' }]],
        play: [['path', { d: 'M8 5.5v13l10.5-6.5Z' }]],
        // 4.223.0: drawings from the glyph registry (openvibe-shared/glyphs.js).
        arrow: [['path', { d: 'M7 17L17 7M9 7h8v8' }]],
        go: [['path', { d: 'M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3' }]],
        clock: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
        back: [['path', { d: 'M20.8 12H4M10.3 5.7l-6.3 6.3l6.3 6.3' }]],
        game: [['rect', { x: 3.7, y: 7.2, width: 16.7, height: 9.7, rx: 4.4 }], ['path', { d: 'M7.6 10.7v2.7M6.4 12h2.7M15.1 11.6h0M17.4 12.9h0' }]],
        video: [['rect', { x: 3.4, y: 6.4, width: 12.3, height: 11.3, rx: 1.9 }], ['path', { d: 'M15.6 10.2l4.7-2.8v9.4l-4.7-2.8' }]],
        book: [['path', { d: 'M12 6.3C10 4.8 7 4.3 3.5 4.9v13.2c3.5-0.6 6.5-0.1 8.5 1.4c2-1.5 5-2 8.5-1.4V4.9C17 4.3 14 4.8 12 6.3Z' }], ['path', { d: 'M12 6.3v13.2' }]],
        store: [['path', { d: 'M3.7 8.8L5.3 3.7h13.4L20.3 8.8M3.7 8.8h16.5v1.6a2.8 2.8 0 0 1-5.4 0a2.8 2.8 0 0 1-5.6 0A2.8 2.8 0 0 1 3.7 10.4ZM4.8 12.9v7.2h14.5v-7.2M9.9 20.1v-4.1h4.1v4.1' }]],
        wrench: [['path', { d: 'M14.6 3.6a5.2 5.2 0 0 0-4.6 7.3L3.7 17.3V20.3h3.1l6.4-6.4a5.2 5.2 0 0 0 7.3-4.6l-3.2 1.2l-2.5-2.5l1.2-3.2Z' }]],
        code: [['path', { d: 'M7.8 7.8l-4.2 4.2l4.2 4.2M16.2 7.8l4.2 4.2l-4.2 4.2M14.2 4.6l-4.2 14.8' }]],
        spark: [['path', { d: 'M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z' }]],
        user: [['circle', { cx: 12, cy: 7.4, r: 3.8 }], ['path', { d: 'M4.3 20.5c0-3.9 3.4-6.6 7.7-6.6s7.7 2.6 7.7 6.6' }]],
        star: [['path', { d: 'M12 4l2.6 5.3l5.7 0.6l-4.3 3.9l1.2 5.7L12 16.8l-5.2 2.9l1.2-5.7l-4.3-3.9l5.7-0.6Z' }]],
        toolbox: [['rect', { x: 3.5, y: 8.1, width: 17, height: 11.3, rx: 1.9 }], ['path', { d: 'M9.2 8.1V5.8A1.4 1.4 0 0 1 10.6 4.3h2.8A1.4 1.4 0 0 1 14.8 5.8V8.1M3.5 12.8h17M8.2 11.4v2.8M15.8 11.4v2.8' }]],
        compass: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'm15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z' }]],
        home: [['path', { d: 'M3.6 10.6L12 3.3l8.4 7.3v8.4a1 1 0 0 1-1 1h-4.2v-6.3h-6.3v6.3H4.7a1 1 0 0 1-1-1Z' }]],
        live: [['circle', { cx: 12, cy: 11.8, r: 2 }], ['path', { d: 'M8.6 8.4a4.9 4.9 0 0 0 0 7.1M15.4 8.4a4.9 4.9 0 0 1 0 7.1M6.3 6.1a8.1 8.1 0 0 0 0 11.9M17.7 6.1a8.1 8.1 0 0 1 0 11.9' }]],
        shield: [['path', { d: 'M12 3.7L5.5 6.6v5.6c0 4.1 2.8 7.1 6.5 8.4c3.7-1.3 6.5-4.2 6.5-8.4V6.6Z' }]],
        // 4.241.0: the feed's chips and actions.
        tag: [['path', { d: 'M3.8 11.2V3.8h7.4l9.3 9.3l-7.4 7.4Z' }], ['circle', { cx: 8, cy: 8, r: 1.2 }]],
        chart: [['path', { d: 'M3.9 3.4v16.7h16.7' }], ['path', { d: 'M7.7 14.5l3.6-4.1l3.2 2.7l5.2-6.3' }]],
        scissors: [['circle', { cx: 6, cy: 7, r: 2.6 }], ['circle', { cx: 6, cy: 17, r: 2.6 }], ['path', { d: 'M8.2 8.6 20 18M8.2 15.4 20 6' }]],
        smile: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01' }]],
        share: [['path', { d: 'M12 15.2V3.3M7.4 8.1L12 3.3L16.6 8.1M4.9 12.9v6.1a1 1 0 0 0 1 1h12.2a1 1 0 0 0 1-1v-6.1' }]],
    };
    function svgIcon(name) {
        const NS = 'http://www.w3.org/2000/svg';
        const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
        const def = ICON[name] || ICON.grid;
        def.forEach(([tag, at]) => { const n = document.createElementNS(NS, tag); Object.keys(at).forEach((k) => n.setAttribute(k, String(at[k]))); s.append(n); });
        return s;
    }

    // ── Drawing an icon ────────────────────────────────────────────────────────────────────────────────────────
    /** 4.229.0: a card with no person behind it (Deals, Community, Report) wears its site's app icon (design rule 142),
     *  40 px like a person's face beside it, the glyph filling it (the owner, 11-12: "icons to increase size"). */
    function appFace(site) {
        const s = h('span', 'ov-appicon'); s.setAttribute('data-icon', site || 'ov'); s.setAttribute('data-size', '40'); s.setAttribute('aria-hidden', 'true');
        return s;
    }
    /**
     * A site's names for a card, from the card's own address (12-11, the owner: "domains being shown … unless there's no
     * space for it … full names or the short names depending on the domain or circumstances"): the domain (openvibe.work)
     * and the short name (Work); the card shows the domain and, where it is narrow, the short name (a container query).
     */
    /** A shown address reads as the brand (design rule addresses-read-as-the-brand): OpenVibe.Live, Search.OpenVibe.Network. */
    const brandHost = (d) => String(d || '').split('.').map((x) => (x === 'openvibe' ? 'OpenVibe' : x === 'openre' ? 'OpenRe' : x.charAt(0).toUpperCase() + x.slice(1))).join('.');
    function siteNames(c) {
        let domain = '';
        try { domain = new URL(String(c.url || '')).hostname.replace(/^www\./, ''); } catch { domain = ''; }
        const short = String(c.site_name || c.site || '').slice(0, 40);
        const out = h('span', 'ovfd-sitename');
        if (domain && /(^|\.)openvibe\.|^open\.shoes$|^openre\.stream$/.test(domain)) { out.append(h('span', 'ovfd-dom', brandHost(domain)), h('span', 'ovfd-sn', short || brandHost(domain))); }
        else out.append(h('span', '', short || domain));
        return out;
    }
    /**
     * 4.456.0 (the owner: "instead of this tiny icon use the actual branding from the site it came from, short or long name
     * format depending on space"): a card's site as its brand (navbar.js siteBadge: the site's mark and OpenVibe.Live, or Live
     * where the card is narrow). A card on another domain (a deal at a shop) is its OpenVibe site's; a site the brand list
     * does not know, or a page without the navbar, keeps its icon and names.
     */
    function brandOf(c, { mark = true } = {}) {
        const N = root.OpenVibeNavbar;
        if (N && typeof N.siteBadge === 'function') {
            const b = N.siteBadge(String((c && c.url) || '')) || (c && /^[a-z][a-z0-9-]{0,30}$/.test(String(c.site || '')) ? N.siteBadge(`https://openvibe.${c.site}/`) : null);
            if (b) {
                // Beside the site's own face (a card nobody posted) the mark would say it twice: the name alone.
                if (!mark) { const m = b.querySelector('.ov-mark'); if (m) m.remove(); b.classList.add('is-bare'); }
                return b;
            }
        }
        const box = h('span', 'ovfd-brand');
        if (mark) box.append(siteIcon((c && c.site) || 'ov', 20), document.createTextNode(' '));
        box.append(siteNames(c || {}));
        return box;
    }
    // A piece that is an element (the site's name) keeps its separator with it, so the two shrink or hide together (4.408.0).
    const joinMeta = (el, parts) => { parts.filter(Boolean).forEach((p, i) => {
        // A separator is its own element (4.438.0), so it goes with a site name a narrow card hides (it was left: "· 12 min ago").
        if (typeof p === 'string') { if (i) el.append(h('span', 'ovfd-sep', ' · ')); el.append(document.createTextNode(p)); return; }
        const w = h('span', 'ovfd-mp'); if (i) w.append(document.createTextNode('· ')); w.append(p); el.append(w);
    }); };
    /** The OV mark at a size (ov-mark.js draws it when the feed is decorated), or the site's icon where the page has no ov-mark.js. */
    function ovMarkEl(size, site) {
        if (!root.OVMark || typeof root.OVMark.mount !== 'function') return siteIcon(site || 'ov', size);
        const m = h('span', 'ov-mark ovfd-ovmark'); m.setAttribute('data-size', String(size)); m.setAttribute('aria-hidden', 'true');
        return m;
    }
    function siteIcon(site, size) {
        const s = h('span', 'ov-icon'); s.setAttribute('data-icon', site || 'ov'); s.setAttribute('data-size', String(size)); s.setAttribute('data-fx', 'none');
        return s;
    }
    /** A section's glyph from its name, so every group of apps is marked (the owner, 11-12: "each section should have an icon"). */
    function groupGlyph(name) {
        const n = String(name || '').toLowerCase();
        return /your|yours/.test(n) ? 'user' : /watch|stream|video|live/.test(n) ? 'video' : /talk|belong|chat|social|community/.test(n) ? 'chat'
            : /play|game|fun/.test(n) ? 'game' : /read|ask|news|learn/.test(n) ? 'book' : /shop|money|buy|market/.test(n) ? 'store'
            : /quick/.test(n) ? 'toolbox' : /tool/.test(n) ? 'wrench' : /\bai\b|make/.test(n) ? 'spark' : /develop|build|code/.test(n) ? 'code'
            : /home|popular/.test(n) ? 'home' : /used|most/.test(n) ? 'star' : /recent|where|history/.test(n) ? 'history' : 'compass';
    }
    /** A steady hue per site (the same on every page and device), so each app has its own colour. */
    function hueOf(id) { let x = 7; const t = String(id || 'ov'); let i = 0; while (i < t.length) { x = (x * 31 + t.charCodeAt(i)) % 360; i++; } return x; }
    function appTile(o, a, { tag = 'a', size = 40, small = false } = {}) {
        const el = h(tag, 'ovh-app');
        if (tag === 'a') el.href = safe(a.url) || '#'; else el.type = 'button';
        el.setAttribute('data-id', a.id);
        // An app icon, not a ring (11-09, the owner: "icons need major improvement, make use of the full space… more
        // consistent"): the site's glyph large on a squircle tinted with its own steady hue.
        const ic = h('span', 'ovh-ic');
        ic.style.setProperty('--ovh-h', String(hueOf(a.site || a.id)));
        ic.append(siteIcon(a.site, small ? 44 : 60));
        el.append(ic, h('span', 'ovh-name', a.title));
        if (tag === 'a') el.addEventListener('click', () => { if (o.onOpen) o.onOpen(a); });
        return el;
    }
    function folderTile(o, f, byId, tag) {
        const el = h(tag, 'ovh-app ovh-folder');
        if (tag === 'button') el.type = 'button'; else { el.href = '#'; el.setAttribute('role', 'button'); }
        el.setAttribute('data-id', `folder:${f.id}`);
        el.setAttribute('aria-label', `${f.name} folder, ${f.apps.length} apps`);
        const ic = h('span', 'ovh-ic');
        // Each app's own icon (a tool's own glyph, not the folder's: four identical </> was the owner's complaint, 11-09).
        const glyphOf = (id) => { const a = byId.get(id) || (o.tools || []).find((t) => t.id === id); return a ? (a.site || a.icon || f.glyph) : f.glyph; };
        const seenG = new Set(), cells = [];
        f.apps.forEach((id) => { const g = glyphOf(id); if (cells.length < 4 && !seenG.has(g)) { seenG.add(g); cells.push([id, g]); } });
        f.apps.forEach((id) => { if (cells.length < 4 && !cells.some((c) => c[0] === id)) cells.push([id, glyphOf(id)]); });
        cells.forEach(([id, g]) => { const cell = h('span'); cell.style.setProperty('--ovh-h', String(hueOf(g + id))); cell.append(siteIcon(g, 26)); ic.append(cell); });
        el.append(ic, h('span', 'ovh-name', f.name));
        return el;
    }

    // ── You: the home screen ───────────────────────────────────────────────────────────────────────────────────
    /** Your row: you (to your profile), Display, and your account's menu (profile, settings, switch, Sign out). Drawn by
     *  the menu's top sheet (youCard) since 4.238.0, and by You where the top does not show you. */
    function meRow(o) {
        const u = o.user || {};
        const m = o.me || {};
        const meBox = h('div', 'ovh-mebox');
        const bar = h('div', 'ovh-me');
        const profile = u.username ? `https://openvibe.network/@${encodeURIComponent(u.username)}` : 'https://openvibe.network/my';
        const who = h('a', 'ovh-who'); who.href = profile; who.setAttribute('data-ov-tip', 'Your profile');
        const av = h('span', 'ovh-av');
        const pic = /^https:\/\//.test(String(u.avatar_url || '')) ? u.avatar_url : '';
        if (pic) faceImg(av, pic, ovAccountLabel(u)); else av.textContent = String(ovAccountLabel(u) || '?').trim().charAt(0).toUpperCase();
        const txt = h('span', 'ovh-who-txt');
        txt.append(h('b', '', ovAccountLabel(u) || 'You'), h('small', '', [u.username ? `@${u.username}` : '', 'Online'].filter(Boolean).join(' · ')));
        who.append(av, txt);
        const look = h('a', 'ovh-ib ovh-me-look-btn'); look.append(svgIcon('look')); look.href = 'https://openvibe.design/look'; look.setAttribute('data-ov-look-open', '');
        look.setAttribute('aria-expanded', 'false'); look.setAttribute('aria-label', 'Display: theme, text size, motion'); look.setAttribute('data-ov-tip', 'Display');
        const acct = h('button', 'ovh-ib ovh-acct'); acct.type = 'button'; acct.append(svgIcon('chev'));
        acct.setAttribute('aria-haspopup', 'menu'); acct.setAttribute('aria-expanded', 'false');
        acct.setAttribute('aria-label', 'Your account'); acct.setAttribute('data-ov-tip', 'Your account');
        bar.append(who, look, acct);

        const menu = h('div', 'ovh-acct-menu'); menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Your account'); menu.hidden = true;
        const item = (glyph, label, act, danger) => {
            const it = typeof act === 'string' ? h('a', 'ovh-acct-i') : h('button', 'ovh-acct-i');
            if (typeof act === 'string') it.href = act; else { it.type = 'button'; it.addEventListener('click', () => { close(); try { act(); } catch { /* the site's */ } }); }
            if (danger) it.classList.add('is-danger');
            it.setAttribute('role', 'menuitem');
            it.append(svgIcon(glyph), h('span', '', label));
            menu.append(it);
        };
        item('user', 'Your profile', profile);
        // 4.379.0: what you saved on any site (ov-save.js), one tap from every site's You (12-09 recheck: no way there).
        if (!(o.user && o.user.is_anon)) item('star', 'Saved', 'https://openvibe.network/saved');
        item('gear', 'Account and settings', 'https://openvibe.network/my');
        if (m.add && safe(m.add)) item('plus', 'Add or switch account', m.add);
        if (typeof m.out === 'function') item('out', 'Sign out', () => m.out(), true);
        let anchored = null;
        const onDown = (e) => { if (!menu.contains(e.target) && !acct.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape') { close(); acct.focus(); } };
        function close() {
            if (menu.hidden) return;
            menu.hidden = true; acct.setAttribute('aria-expanded', 'false');
            if (anchored) { anchored.release(); anchored = null; }
            document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true);
        }
        acct.addEventListener('click', () => {
            if (!menu.hidden) { close(); return; }
            menu.hidden = false; acct.setAttribute('aria-expanded', 'true');
            const S = typeof window !== 'undefined' ? window.OVSurfaces : null;
            if (S && typeof S.anchor === 'function') anchored = S.anchor(menu, acct, { place: 'bottom-end', sheet: false });
            document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
            const first = menu.querySelector('.ovh-acct-i'); if (first) first.focus({ preventScroll: true });
        });
        const panel = h('div', 'ud-look ovh-me-look'); panel.hidden = true;
        meBox.append(bar, menu, panel);
        return meBox;
    }

    /* Your AI plans (4.339.0; plan AD.39 item 9, "Shared ov-usage in every menu"): what is left of each of your coding
     * agents' plan windows (Claude Code's week, Codex's five hours …) and when it resets, so a plan about to reset with
     * use left is seen from any site, under the apps on You. From the Network's GET /api/me/usage, which asks
     * OpenVibe.Codes with your token (no site's CSP allows openvibe.codes); asked once a page; nothing shows until an
     * agent has reported. o.plans === false leaves it out. */
    const PLANS_MORE = 'https://openvibe.codes/settings/spare';
    let _plansGot, _plansAsk = null;
    function plansIn(at, now) {
        const ms = Date.parse(at) - now;
        if (!(ms > 0)) return '';
        const hrs = ms / 3600000;
        return hrs < 1 ? 'resets within the hour' : hrs < 48 ? `resets in ${Math.round(hrs)} h` : `resets in ${Math.round(hrs / 24)} d`;
    }
    /** The rows to show: each agent's tightest window (a week with room behind a spent five hours is still spent). */
    function plansRows(got, now = Date.now()) {
        const agents = got && Array.isArray(got.agents) ? got.agents : [];
        return agents.filter((a) => a && a.name && Array.isArray(a.windows) && a.windows.length).slice(0, 4).map((a) => {
            const w = a.windows.reduce((low, x) => (Number(x.left_pct) < Number(low.left_pct) ? x : low));
            const left = Math.max(0, Math.min(100, Math.round(Number(w.left_pct) || 0)));
            return { name: String(a.name).slice(0, 60), window: String(w.name || '').slice(0, 40), left, level: left <= 5 ? 'out' : left <= 20 ? 'low' : '',
                say: [`${w.name ? `${w.name}: ` : ''}${left}% left`, plansIn(w.resets_at, now)].filter(Boolean).join(' · ') };
        });
    }
    function askPlans(o) {
        if (!_plansAsk) {
            _plansAsk = fetch(`${o.apiBase || 'https://openvibe.network'}/api/me/usage`, { credentials: 'omit', headers: { Accept: 'application/json', Authorization: `Bearer ${o.token}` } })
                .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((got) => { _plansGot = got || { agents: [] }; return _plansGot; });
        }
        return _plansAsk;
    }
    function fillPlans(box, got) {
        const rows = plansRows(got);
        if (!rows.length) { box.hidden = true; return; }
        const head = h('a', 'ovh-plans-head'); head.href = PLANS_MORE;
        head.append(svgIcon('chart'), h('b', '', 'AI plans'), h('small', '', 'Spare usage'));
        const list = h('ul', 'ovh-plans-list');
        rows.forEach((r) => {
            const li = h('li', `ovh-plan${r.level ? ` is-${r.level}` : ''}`);
            const bar = h('span', 'ovh-plan-bar'); bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-label', `${r.name}${r.window ? ` ${r.window}` : ''} left`);
            bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(r.left));
            const fill = h('i'); fill.style.setProperty('--left', `${r.left}%`); bar.append(fill);
            li.append(h('span', 'ovh-plan-name', r.name), h('span', 'ovh-plan-say', r.say), bar);
            list.append(li);
        });
        box.replaceChildren(head, list);
        box.hidden = false;
    }
    /** The section under the apps: drawn at once from what was read, or empty and filled when the Network answers (it
     *  sits after the grid, so nothing above it moves). */
    function plansSlot(o) {
        const box = h('section', 'ovh-plans'); box.setAttribute('aria-label', 'Your AI plans'); box.hidden = true;
        if (_plansGot) fillPlans(box, _plansGot);
        else askPlans(o).then((got) => fillPlans(box, got));
        return box;
    }

    function home(el, o) {   // o is replaced by update() when the menu learns more (history, the catalogue)
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'home');
        // 4.223.0: You is three tabs (Apps first); the one a person chose stays for this tab of the browser.
        let keptTab = null; try { keptTab = sessionStorage.getItem('ovh-you-tab'); } catch { /* */ }
        // 4.411.0 (the owner, 12-12: "migrate … the apps into the first tab … then clean up the You tab"): o.only 'apps'
        // draws the Apps alone (the menu's first door: no tabs, no name row); o.tabs picks You's tabs (Alerts, History);
        // o.youCard puts your card with what runs for you at You's top (it was the search bar's lead).
        const ALL_TABS = ['apps', 'notifications', 'recent'];
        const allowed = () => (o.only === 'apps' ? ['apps'] : (Array.isArray(o.tabs) && o.tabs.length ? ALL_TABS.filter((t) => o.tabs.includes(t)) : ALL_TABS));
        if (o.only !== 'apps' && keptTab && !allowed().includes(keptTab)) keptTab = null;
        const state = { view: 'home', edit: false, folder: null, filter: '', drag: null, suppress: 0, hedit: false, hsel: new Set(), hseen: new Set(), hfilter: '', nedit: false, tab: (o.startTab && allowed().includes(o.startTab) ? o.startTab : null) || (allowed().includes(keptTab) ? keptTab : allowed()[0]) };
        let L = layoutOf(o);
        const save = () => { const keep = { home: L.home.slice(0, HOME_MAX), folders: L.folders.map((f) => ({ id: f.id, name: f.name, apps: f.apps.slice(0, 400) })) }; writeLocal(keep); pushRemote(o, keep); L.arranged = true; };
        const icons = () => { if (typeof o.mountIcons === 'function') { try { o.mountIcons(el); } catch { /* optional */ } } };
        let meBox = null, notesBox = null;
        // The Look panel (theme, text size, motion, icons) opens under your name, drawn by the navbar (the account menu's).
        if (typeof o.look === 'function') { try { o.look(el); } catch { /* the button stays a link to openvibe.design/look */ } }

        /** You: your picture (online), your name, and Display and Settings beside it. Made once per opening, so an open
         *  Look panel survives the repaints that come as history and the catalogue arrive. */
        // Your row (4.195.0): the old account block is not set here any more (the owner: "get rid of this thing … we
        // didn't really need [it] here, other than like adding your account"). The row has the five things a person needs of
        // an account; under it, only what has no other home in the menu.
        /**
         * You (4.237.0; the owner, 11-13: "completely redesign this card … I hate that thing … the buttons are below"):
         * one slim row, your picture, your name and that you are online, Display, and your account's menu. The menu
         * (anchored in the top layer, OVSurfaces) holds your profile, settings, switching account and signing out. What
         * this site gives you as staff or as a creator (your channel, Admin, moderation) are apps at the start of the
         * grid, not buttons here (ownApps below).
         */
        function me() { if (!meBox) meBox = meRow(o); return meBox; }
        let cardEl = null;
        function cardBox() { if (!cardEl) { cardEl = h('div', 'ovh-youcard'); try { if (typeof o.youTop === 'function') o.youTop(cardEl); else youCard(cardEl, o); } catch { cardEl.append(me()); } } return cardEl; }

        /** What this site gives you (your channel, Admin, moderation): apps at the start of the grid, by your rank. */
        function ownApps() {
            const m = o.me || {};
            const OWN = { 'ov-channel': ['live', 'Your channel'], 'ov-admin': ['shield', 'Admin'], 'ov-mod': ['shield', 'Moderation'] };
            const own = (Array.isArray(m.own) ? m.own : []).filter((it) => it && it.label && (typeof it.onClick === 'function' || (it.href && safe(it.href)))).slice(0, 8);
            if (!own.length) return null;
            const row = h('div', 'ovh-own-apps'); row.setAttribute('aria-label', 'Yours on this site');
            own.forEach((it) => {
                const [g, name] = OWN[it.id] || [ICON[it.glyph] ? it.glyph : 'star', it.short || it.label];
                const el = it.href ? h('a', 'ovh-app ovh-own-app') : h('button', 'ovh-app ovh-own-app');
                if (it.href) el.href = it.href; else { el.type = 'button'; el.addEventListener('click', () => { try { it.onClick(); } catch { /* the site's */ } }); }
                el.setAttribute('data-ov-tip', it.label);
                const ic = h('span', 'ovh-ic ovh-own-ic'); ic.style.setProperty('--ovh-h', String(hueOf(it.id))); ic.append(svgIcon(g));
                el.append(ic, h('span', 'ovh-name', name));
                row.append(el);
            });
            return row;
        }

        /** The three tabs under your row; Notifications carries how many wait. */
        let countBound = false, tabWas = null;
        function youTabs() {
            const bar = h('div', 'ovh-tabs'); bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'My');
            if (!countBound && typeof document !== 'undefined') {
                countBound = true;
                const onCount = () => {
                    if (!el.isConnected) { document.removeEventListener('openvibe-notifications-count', onCount); countBound = false; return; }
                    const t = el.querySelector('.ovh-tab[data-tab="notifications"]'); if (!t) return;
                    let n = 0; try { n = typeof o.unread === 'function' ? Number(o.unread()) || 0 : 0; } catch { n = 0; }
                    let b = t.querySelector('.ovh-tab-n');
                    if (n > 0) { if (!b) { b = h('b', 'ovh-tab-n'); (t.querySelector('.ovh-tab-g') || t).append(b); } b.textContent = n > 99 ? '99+' : String(n); t.setAttribute('aria-label', `Notifications, ${n} new`); }
                    else if (b) { b.remove(); t.setAttribute('aria-label', 'Notifications'); }
                };
                document.addEventListener('openvibe-notifications-count', onCount);
            }
            let unread = 0; try { unread = typeof o.unread === 'function' ? Number(o.unread()) || 0 : 0; } catch { unread = 0; }
            [['apps', 'Apps', 'grid'], ['notifications', 'Notifications', 'bell', 'Alerts'], ['recent', 'History', 'history']].filter(([id]) => allowed().includes(id)).forEach(([id, label, ic, short]) => {
                const b = h('button', 'ovh-tab'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.tab = id;
                b.setAttribute('aria-selected', String(state.tab === id));
                const g = h('span', 'ovh-tab-g'); g.append(svgIcon(ic));
                b.append(g, h('span', 'ovh-tab-t', short || label)); b.setAttribute('aria-label', label); b.setAttribute('data-ov-tip', label);
                if (id === 'notifications' && unread > 0) { g.append(h('b', 'ovh-tab-n', unread > 99 ? '99+' : String(unread))); b.setAttribute('aria-label', `Notifications, ${unread} new`); b.classList.add('has-new'); }
                b.addEventListener('click', () => {
                    if (state.tab === id) return;
                    tabWas = state.tab;
                    state.tab = id; try { sessionStorage.setItem('ovh-you-tab', id); } catch { /* */ } paint();
                });
                // Arrow keys move along the tabs (a tablist's own keys).
                b.addEventListener('keydown', (e) => {
                    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                    const all = [...bar.querySelectorAll('.ovh-tab')]; const k = all.indexOf(b);
                    const next = all[(k + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
                    e.preventDefault(); next.click(); requestAnimationFrame(() => { const t = el.querySelector(`.ovh-tab[data-tab="${next.dataset.tab}"]`); if (t) t.focus(); });
                });
                b.tabIndex = state.tab === id ? 0 : -1;
                bar.append(b);
            });
            // The chosen tab is lit and widens to show its name; the others are their glyphs (the owner, 11-13: "hide the
            // label of the inactive tabs"). Switching, the last one folds as the new one opens (Calm: shorter; Off: at once).
            const order = ['apps', 'notifications', 'recent'];
            const dir = tabWas ? Math.sign(order.indexOf(state.tab) - order.indexOf(tabWas)) : 0;
            const was = tabWas && tabWas !== state.tab ? bar.querySelector(`.ovh-tab[data-tab="${tabWas}"]`) : null;
            const now = bar.querySelector(`.ovh-tab[data-tab="${state.tab}"]`);
            tabWas = null;
            if (was && now) {
                was.classList.add('is-was'); now.classList.add('is-new');
                requestAnimationFrame(() => requestAnimationFrame(() => { was.classList.remove('is-was'); now.classList.remove('is-new'); }));
            }
            if (dir) el.dataset.enter = dir > 0 ? 'right' : 'left'; else delete el.dataset.enter;
            return bar;
        }
        /** The whole notifications list, made once per opening (the menu gives the mount): a repaint keeps its place. */
        function notes() {
            if (notesBox) return notesBox;
            notesBox = h('div', 'ovh-notes');
            // Without a token here (a site with its own session) the list is on the person's account page, one tap away.
            if (!o.token) {
                notesBox.append(h('p', 'ovh-hint', 'Your notifications are on your account.'));
                const go = h('a', 'ovh-ib is-text', 'Open notifications'); go.href = 'https://openvibe.network/my#notifications';
                notesBox.append(go);
                return notesBox;
            }
            if (typeof o.notifications === 'function') { try { o.notifications(notesBox); } catch { notesBox.append(h('p', 'ovh-hint', 'Notifications did not load. Close the menu and open it again.')); } }
            else notesBox.append(h('p', 'ovh-hint', 'Notifications are on openvibe.network/my.'));
            return notesBox;
        }

        /** Recent (4.223.0; the owner, 11-12: "jump back in … shows a little more … like in the feed, longer"; "view full
         *  history doesn't even work"): every place you were, newest first, in days, each a card with its whole title. */
        /** The way to what you saved on any site (openvibe.network/saved), drawn as a History row. */
        function savedRow() {
            // Its own classes (ovh-srow), drawn like a History row: it is not a place you were, so nothing that counts or
            // picks History's rows (Edit, the next page) sees it.
            const wrap = h('div', 'ovh-saved');
            const c = h('a', 'ovh-srow'); c.href = 'https://openvibe.network/saved';
            // The star outlined in a warm tint, as the site's own apps draw their glyphs (.ovh-own-ic).
            c.style.setProperty('--ovh-h', '42');
            const ic = h('span', 'ovh-ic ovh-own-ic'); ic.style.setProperty('--ovh-h', '42'); ic.append(svgIcon('star'));
            const t = h('span', 'ovh-htxt');
            const top = h('span', 'ovh-htop'); top.append(h('b', '', 'Saved'));
            t.append(top, h('small', 'ovh-hmeta', 'What you kept on any OpenVibe site'));
            c.append(ic, t);
            wrap.append(c);
            return wrap;
        }

        function history() {
            // 4.284.0: the menu's box filters it (the owner, 11-16: the box "should change … if you hit the history tab, you
            // know it'll switch to a history icon"), and Edit selects places to forget ("so people can delete shit from
            // their history … multi-select … easy and seamless").
            const all = (o.back || []).filter((x) => x && safe(x.url));
            const words = state.hfilter.trim().toLowerCase();
            const items = words ? all.filter((x) => `${x.title} ${x.site || ''} ${x.url}`.toLowerCase().includes(words)) : all;
            if (!all.length) return null;
            const wrap = h('div', 'ovh-hist');
            const dayOf = (at) => {
                const t = Date.parse(at || ''); if (!t) return 'Earlier';
                const d0 = new Date(); d0.setHours(0, 0, 0, 0);
                const d = new Date(t); d.setHours(0, 0, 0, 0);
                const diff = Math.round((d0 - d) / 864e5);
                return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier';
            };
            const list = h('div', 'ovh-hist-list'); list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'Where you were');
            const more = h('button', 'ovh-all ovh-hist-more', 'Show more'); more.type = 'button';
            // 4.317.0 (the owner's phone, 11-18: "as you scroll everything fades in flashing", "not infinite scroll"): the
            // next rows are appended, and only they come in; a row drawn again (a pick, the history arriving) stays still; and
            // past what was loaded, the next page of the account's history comes by itself (o.moreBack).
            let shown = 0, lastDay = '', fetching = false;
            let ended = typeof o.moreBack !== 'function' || !!words;
            /** A site's name as a row says it: "Design"; a sub-site ("barcode.Tools") as "Barcode · Tools", the part you were
             *  on first and its home quieter. An em, so a row's only plain spans are its times. */
            const siteWords = (label) => {
                const w = h('em', 'ovh-site');
                const m = /^([a-z0-9][a-z0-9-]{0,40})\.([A-Za-z][A-Za-z0-9]{1,30})$/.exec(String(label).trim());
                if (m) { w.append(h('b', '', m[1].charAt(0).toUpperCase() + m[1].slice(1).replace(/-/g, ' ')), h('i', '', ` · ${m[2]}`)); w.title = String(label); }
                else w.textContent = String(label);
                return w;
            };
            const rowOf = (x, i) => {
                const live = x.tag === 'Live';
                const picking = state.hedit && x.id != null;
                const c = h(picking ? 'button' : 'a', `ovh-hrow${live ? ' is-live' : ''}${picking ? ' is-pick' : ''}${picking && state.hsel.has(String(x.id)) ? ' is-on' : ''}`);
                if (picking) {
                    c.type = 'button'; c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', String(state.hsel.has(String(x.id))));
                    c.addEventListener('click', () => { const k = String(x.id); if (state.hsel.has(k)) state.hsel.delete(k); else state.hsel.add(k); draw(true); paintBar(); });
                    c.append(h('span', 'ovh-check'));
                } else c.href = safe(x.url);
                if (!picking) c.setAttribute('role', 'listitem');
                c.style.setProperty('--i', String(i % 12));
                // A row this view has shown already stays still when it is drawn again (the history arriving, a repaint).
                if (state.hseen.has(x.url)) c.classList.add('is-seen'); else state.hseen.add(x.url);
                c.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov')));
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov'))); ic.append(siteIcon(x.site || 'ov', 44));
                // 4.317.0 (the owner's phone, 11-18, "barcode.Tools · 6 h ago": "improve formatting"): the title and, at its
                // right, when (as Sessions' rows); under it the site in its own colour, a sub-site as "Barcode · Tools".
                const t = h('span', 'ovh-htxt');
                const top = h('span', 'ovh-htop');
                const name = h('b', '', x.title); name.title = x.title;
                const whenBox = h('small', 'ovh-when');
                const when = h('span', '', ago(x.at) || '');
                if (x.at) { when.dataset.at = x.at; when.dataset.pre = ''; }   // search.js keeps the times current
                whenBox.append(when);
                top.append(name, whenBox);
                const meta = h('small', 'ovh-hmeta');
                if (live) meta.append(h('span', 'ovh-live', 'LIVE'));
                const pre = String(x.metaPre || '').replace(/^Live now(?: · )?/, '') || (x.at ? '' : String(x.meta || ''));
                if (pre) meta.append(siteWords(pre));
                t.append(top, meta);
                c.append(ic, t);
                return c;
            };
            const append = (to) => {
                for (let i = shown; i < to; i++) {
                    const x = items[i];
                    const d = dayOf(x.at);
                    if (d !== lastDay) { lastDay = d; list.append(h('div', 'ovh-hist-day', d)); }
                    list.append(rowOf(x, i - shown));
                }
                shown = Math.max(shown, to);
            };
            const draw = (still) => {
                const keep = still ? shown : 12;
                list.textContent = ''; lastDay = ''; shown = 0;
                if (!items.length) { list.append(h('p', 'ovh-hint', `Nothing in your history matches “${state.hfilter.trim().slice(0, 60)}”.`)); more.hidden = true; return; }
                append(Math.min(items.length, keep));
                more.hidden = shown >= items.length && ended;
            };
            const showMore = async () => {
                if (shown < items.length) { append(Math.min(items.length, shown + 12)); icons(); }
                else if (!ended && !fetching) {
                    fetching = true; more.classList.add('is-busy');
                    let got = [];
                    try { got = (await o.moreBack()) || []; } catch { got = []; }
                    fetching = false; more.classList.remove('is-busy');
                    const known = new Set(items.map((x) => x.url));
                    const fresh = got.filter((x) => x && safe(x.url) && !known.has(x.url));
                    if (!fresh.length || (got && got.end)) ended = true;
                    if (fresh.length) { (o.back = o.back || []).push(...fresh); items.push(...fresh); append(Math.min(items.length, shown + 12)); icons(); }
                }
                more.hidden = shown >= items.length && ended;
            };
            more.addEventListener('click', showMore);
            autoPress(more);
            // Editing: a bar at the foot of the list says how many are picked, picks them all, and forgets them.
            const bar = h('div', 'ovh-hbar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Your history');
            const count = h('span', 'ovh-hbar-n');
            const pickAll = h('button', 'ovh-hbar-b', 'Select all'); pickAll.type = 'button';
            const forget = h('button', 'ovh-hbar-b is-danger', 'Delete'); forget.type = 'button';
            const paintBar = () => {
                bar.hidden = !state.hedit;
                const n = state.hsel.size;
                count.textContent = n ? `${n} selected` : 'Tap the places to forget';
                const ids = items.filter((x) => x.id != null).map((x) => String(x.id));
                pickAll.textContent = ids.length && ids.every((k) => state.hsel.has(k)) ? 'Select none' : 'Select all';
                forget.disabled = !n;
            };
            pickAll.addEventListener('click', () => {
                const ids = items.filter((x) => x.id != null).map((x) => String(x.id));
                if (ids.every((k) => state.hsel.has(k))) ids.forEach((k) => state.hsel.delete(k)); else ids.forEach((k) => state.hsel.add(k));
                draw(true); paintBar();
            });
            forget.addEventListener('click', async () => {
                const ids = [...state.hsel];
                if (!ids.length || typeof o.forget !== 'function') return;
                forget.disabled = true; count.textContent = 'Forgetting…';
                list.querySelectorAll('.ovh-hrow.is-on').forEach((r) => r.classList.add('is-going'));
                let gone = [];
                try { gone = (await o.forget(ids)) || []; } catch { gone = []; }
                if (gone.length) { const g = new Set(gone.map(String)); o.back = (o.back || []).filter((x) => !g.has(String(x.id))); }
                state.hsel.clear();
                if (gone.length < ids.length) { count.textContent = 'Some did not delete. Try again.'; }
                setTimeout(() => paint(), gone.length ? 260 : 0);
            });
            bar.append(count, pickAll, forget);
            draw(false);
            paintBar();
            const head = sec('Where you were', 'history');
            const full = h('a', 'ovh-link', 'Full history'); full.href = 'https://openvibe.my/history'; head.append(full);
            wrap.append(head, list, more, bar);
            histDraw = () => { draw(true); paintBar(); icons(); };
            return wrap;
        }

        /** Jump back in: the last places, as cards you swipe; a stream that is live now says so. */
        function backRail() {
            const items = (o.back || []).filter((x) => x && safe(x.url)).slice(0, 8);
            if (!items.length) return null;
            const wrap = h('div');
            const head = sec('Jump back in');
            head.append(h('small', '', 'where you were last'));
            wrap.append(head);
            const rail = h('div', 'ovh-rail'); rail.setAttribute('role', 'list'); rail.setAttribute('aria-label', 'Jump back in');
            items.forEach((x, i) => {
                const live = x.tag === 'Live';
                const c = h('a', `ovh-card${live ? ' is-live' : ''}`); c.href = safe(x.url); c.setAttribute('role', 'listitem'); c.style.setProperty('--i', String(i));
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(x.site || 'ov'))); ic.append(siteIcon(x.site || 'ov', 44));
                const meta = h('small');
                if (live) meta.append(h('span', 'ovh-live', 'LIVE'));
                const pre = String(x.metaPre || '').replace(/^Live now(?: · )?/, '');
                const when = h('span', '', [pre, ago(x.at)].filter(Boolean).join(' · ') || x.meta || '');
                if (x.at) { when.dataset.at = x.at; when.dataset.pre = pre; }   // search.js keeps the times current
                meta.append(when);
                c.append(ic, h('b', '', x.title), meta);
                rail.append(c);
            });
            const ends = () => rail.classList.toggle('is-end', rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4);
            rail.addEventListener('scroll', ends, { passive: true });
            requestAnimationFrame(ends);
            wrap.append(rail);
            const all = h('a', 'ovh-link', 'View full history'); all.href = 'https://openvibe.my/my#history';
            wrap.append(all);
            return wrap;
        }

        /** Most used: the pages you opened, by site, as one bar; its key is the apps themselves, each a way in. */
        function usage() {
            const rows = (o.usage || []).map((u) => ({ a: L.byId.get(u.id), n: u.count })).filter((r) => r.a && r.n > 0).sort((x, y) => y.n - x.n).slice(0, 5);
            if (rows.length < 2) return null;
            const wrap = h('div');
            const head = sec('Most used', 'star');
            // Your stats on Report (private by default; you choose what is public), as the section's link.
            const more = h('a', 'ovh-link', 'Your stats'); more.href = 'https://openvibe.report/me';
            head.append(more);
            wrap.append(head);
            const box = h('div', 'ovh-use');
            const bar = h('div', 'ovh-use-bar'); bar.setAttribute('role', 'img');
            bar.setAttribute('aria-label', rows.map((r) => `${r.a.title} ${r.n}`).join(', '));
            const keys = h('div', 'ovh-use-apps'); keys.setAttribute('role', 'list');
            const CHART = ['#3b82f6', '#a855f7', '#f59e0b', '#14b8a6', '#ec4899'];   // five that tell apart in dark and light
            rows.forEach((r, i) => {
                const c = CHART[i % CHART.length];
                const seg = h('span'); seg.style.setProperty('--n', String(r.n)); seg.style.setProperty('--c', c); seg.style.setProperty('--i', String(i)); bar.append(seg);
                const k = h('a', 'ovh-key'); k.href = safe(r.a.url) || '#'; k.style.setProperty('--c', c); k.setAttribute('role', 'listitem');
                k.setAttribute('aria-label', `${r.a.title}, opened ${num(r.n)} ${r.n === 1 ? 'time' : 'times'}`);
                const ic = h('span', 'ovh-ic'); ic.style.setProperty('--ovh-h', String(hueOf(r.a.site || r.a.id))); ic.append(siteIcon(r.a.site, 44));
                k.append(ic, h('b', '', r.a.title), h('small', '', num(r.n)));
                k.addEventListener('click', () => { if (o.onOpen) o.onOpen(r.a); });
                keys.append(k);
            });
            box.append(bar, keys);
            wrap.append(box);
            return wrap;
        }

        function paintHome() {
            el.textContent = '';
            el.classList.toggle('is-edit', state.edit);
            // Edit keeps everything where it was: a long-press goes straight on to drag the app under the finger, so
            // nothing above the grid may come or go (the macOS run of #394 dropped onto the wrong place when the hint
            // pushed the grid down mid-drag). The cards above stay, quiet and inert; the hint goes under the grid.
            const calm = (x) => { x.classList.add('ovh-calm'); x.inert = state.edit; return x; };
            // The account's block wherever the bar has a person (a site with its own session may have no token for
            // the network's reads yet: sign out and the rest must still be there); else the short bar.
            const top = h('div', 'ovh-top');
            if (o.only === 'apps') { /* the first door's Apps: no name row */ }
            else if (o.youCard && typeof youCard === 'function' && ((o.user && !o.user.is_anon) || signedIn(o))) { top.append(calm(cardBox())); }
            else if (((o.user && !o.user.is_anon) || signedIn(o)) && !o.meInTop) top.append(calm(me()));
            if (top.childNodes.length) el.append(top);
            // 4.223.0 (the owner, 11-12: "at the top … the goosely Online bar. Under that is tabs … put the apps more front
            // facing … the first tab"; then "compact … waste of space"): one row of tabs, and on Apps the All and Edit
            // buttons at its end, so no head of its own. Edit stays pressable while the rest is quiet.
            let tab = known(o) ? state.tab : 'apps';
            if (!allowed().includes(tab)) tab = allowed()[0];
            const tools = tab === 'apps' ? homeTools() : tab === 'recent' && typeof o.forget === 'function' && (o.back || []).some((x) => x && x.id != null) ? historyTools()
                : tab === 'notifications' && o.token ? notesTools() : null;
            if (o.only === 'apps') {
                // The first door's Apps: the grid's own heading below (yours, kept in this browser and on your account when
                // you are signed in), with All and Edit at its end; no tab row.
            } else if (known(o)) {
                const row = h('div', 'ovh-tabrow');
                row.append(calm(youTabs()));
                // Settings, one tap from every part of You (the owner, 11-30: "we need to be able to access user settings
                // easily from this menu"; they were under the name bar's small arrow, and not on Alerts or History at all).
                const gear = (o.user && !o.user.is_anon) || signedIn(o) ? settingsBtn() : null;
                if (tools && gear) tools.append(gear);
                if (tools) row.append(tools);
                else if (gear) { const t = h('div', 'ovh-headtools'); t.append(gear); row.append(t); }
                el.append(row);
            }
            const later = () => { icons(); };
            if (tab === 'notifications') { el.append(notes()); return later(); }
            if (tab === 'recent') {
                // 4.379.0: Saved leads History (12-09 recheck: Saved was in no menu anyone saw). What you kept, beside where you were.
                if ((o.user && !o.user.is_anon) || signedIn(o)) el.append(savedRow());
                const u = usage(), b = history();
                if (u) el.append(u);
                if (b) el.append(b);
                if (!u && !b && o.historyError) {
                    // 4.292.0: the read failed (the owner, 11-17: "The history tab no longer loads"), so this is not an
                    // empty history: say so, and read it again on request.
                    const e = h('div', 'ovh-empty ovh-empty--err'); e.setAttribute('role', 'status'); e.append(svgIcon('history'));
                    const w = h('div'); w.append(h('b', '', "Couldn't load your history"), h('span', '', 'The network did not answer this time.'));
                    const again = h('button', 'ovh-retry', 'Try again'); again.type = 'button';
                    again.addEventListener('click', () => { again.disabled = true; again.textContent = 'Loading…'; Promise.resolve(typeof o.reloadHistory === 'function' ? o.reloadHistory() : false).then((ok) => { if (!ok) { again.disabled = false; again.textContent = 'Try again'; } }); });
                    w.append(again); e.append(w); el.append(e); return later();
                }
                if (!u && !b) { const e = h('div', 'ovh-empty'); e.append(svgIcon('history')); const w = h('div'); w.append(h('b', '', 'Nothing here yet'), h('span', '', 'The places you open and the apps you use most show up here.')); e.append(w); el.append(e); }
                return later();
            }
            if (!signedIn(o) || o.only === 'apps') {
                const head = sec(L.arranged ? (o.only === 'apps' ? 'Your apps' : 'Your home') : 'Popular on OpenVibe', 'home');
                if (tools) head.append(tools);
                el.append(head);
            }
            if (known(o)) { const own = ownApps(); if (own) el.append(calm(own)); }
            const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', 'Your home');
            L.home.forEach((id, i) => grid.append(homeTile(id, i)));
            el.append(grid);
            if (signedIn(o) && o.plans !== false && !state.edit) el.append(plansSlot(o));
            if (state.edit) {
                el.append(h('p', 'ovh-hint', 'Hold an app, then drag it (a quick swipe scrolls), or use the arrow keys. − takes it off Home; All puts it back.'));
            }
            // Signed out there are no tabs: what you use most and where you were stay under the apps.
            if (!signedIn(o)) { const u = usage(); if (u) el.append(calm(u)); const b = backRail(); if (b) el.append(calm(b)); }
            icons();
        }

        function homeTile(id, i) {
            let t;
            if (id.startsWith('folder:')) {
                const f = L.folders.find((x) => `folder:${x.id}` === id);
                t = folderTile(o, f, L.byId, state.edit ? 'button' : 'a');
                if (!state.edit) t.addEventListener('click', (e) => { e.preventDefault(); if (Date.now() < state.suppress) return; state.view = 'folder'; state.folder = f.id; paint(); });
            } else {
                const a = L.byId.get(id);
                t = appTile(o, a, { tag: state.edit ? 'button' : 'a' });
            }
            const name = t.querySelector('.ovh-name').textContent;
            if (state.edit) {
                t.setAttribute('aria-label', `${name}, ${i + 1} of ${L.home.length}. Arrow keys move it; Delete takes it off Home.`);
                const rm = h('button', 'ovh-badge', '−'); rm.type = 'button'; rm.setAttribute('aria-label', `Take ${name} off Home`);
                rm.addEventListener('click', (e) => { e.stopPropagation(); L.home.splice(L.home.indexOf(id), 1); save(); paint(); });
                rm.addEventListener('pointerdown', (e) => e.stopPropagation());
                t.append(rm);
                t.addEventListener('keydown', (e) => keyMove(e, id));
            }
            press(t, id);
            return t;
        }

        function keyMove(e, id) {
            const i = L.home.indexOf(id); let j = i;
            const cols = Math.max(1, getComputedStyle(el.querySelector('.ovh-grid:not(.ovh-recent)')).gridTemplateColumns.split(' ').length);
            if (e.key === 'ArrowLeft') j = i - 1; else if (e.key === 'ArrowRight') j = i + 1;
            else if (e.key === 'ArrowUp') j = i - cols; else if (e.key === 'ArrowDown') j = i + cols;
            else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); L.home.splice(i, 1); save(); paint(); const n = el.querySelector('.ovh-grid:not(.ovh-recent) .ovh-app'); if (n) n.focus(); return; }
            else return;
            e.preventDefault(); e.stopPropagation();
            j = Math.max(0, Math.min(L.home.length - 1, j));
            if (j === i) return;
            L.home.splice(i, 1); L.home.splice(j, 0, id); save(); paint();
            const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.focus();
        }

        // Long-press starts Edit (and keeps hold of the app, so a finger can drag at once); in Edit a press drags.
        function press(t, id) {
            t.addEventListener('contextmenu', (e) => { if (state.edit || state.drag) e.preventDefault(); });
            t.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
                // 4.225.0, a phone (the owner: a long press then a move lost the icon): entering Edit repaints the grid, so
                // the tile under the finger leaves the page and the grid's own touchmove guard no longer hears this touch;
                // the browser scrolled the menu and cancelled the press. The guard rides on the pressed tile itself, which
                // keeps getting the touch's events after it is replaced, until the finger lifts.
                // 4.236.0 (the owner, 11-13: "in edit mode … trying to scroll up on mobile … you can't"): in Edit a touch
                // only holds the page once it has taken an app (a hold of ARM_MS, or a sideways move); a quick swipe up or
                // down scrolls the menu as anywhere else.
                let armed = false, armTimer = 0;
                if (e.pointerType === 'touch') {
                    const hold = (ev) => { if ((armed || state.drag) && ev.cancelable) ev.preventDefault(); };
                    const done = () => { t.removeEventListener('touchmove', hold); t.removeEventListener('touchend', done); t.removeEventListener('touchcancel', done); };
                    t.addEventListener('touchmove', hold, { passive: false });
                    t.addEventListener('touchend', done);
                    t.addEventListener('touchcancel', done);
                }
                let timer = 0;
                const cancel = () => { clearTimeout(timer); clearTimeout(armTimer); window.removeEventListener('pointermove', early); window.removeEventListener('pointerup', cancel); window.removeEventListener('pointercancel', cancel); };
                const early = (m) => {
                    if (m.pointerId !== start.id) return;
                    const dx = m.clientX - start.x, dy = m.clientY - start.y;
                    if (Math.hypot(dx, dy) <= 8) return;
                    // A touch not yet holding an app that moves mostly up or down is a scroll: let it go.
                    if (e.pointerType === 'touch' && state.edit && !armed && Math.abs(dy) > Math.abs(dx)) { cancel(); return; }
                    cancel(); if (state.edit) beginDrag(id, m);
                };
                if (e.pointerType === 'touch' && state.edit) {
                    armTimer = setTimeout(() => {
                        armed = true;
                        try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ }
                        const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.classList.add('is-armed');
                        window.addEventListener('pointerup', () => { const k = el.querySelector('.is-armed'); if (k) k.classList.remove('is-armed'); }, { once: true });
                    }, ARM_MS);
                }
                window.addEventListener('pointermove', early);
                window.addEventListener('pointerup', cancel);
                window.addEventListener('pointercancel', cancel);
                if (!state.edit) {
                    timer = setTimeout(() => {
                        cancel();
                        state.suppress = Date.now() + 700;
                        try { if (navigator.vibrate) navigator.vibrate(12); } catch { /* */ }
                        setEdit(true);
                        // The finger is still down: the next move drags this app.
                        const follow = (m) => { if (m.pointerId === start.id && Math.hypot(m.clientX - start.x, m.clientY - start.y) > 6) { window.removeEventListener('pointermove', follow); beginDrag(id, m); } };
                        window.addEventListener('pointermove', follow);
                        window.addEventListener('pointerup', () => window.removeEventListener('pointermove', follow), { once: true });
                    }, LONG_MS);
                }
            });
            // A long-press must not also open the app.
            t.addEventListener('click', (e) => { if (Date.now() < state.suppress && !(e.target.closest && e.target.closest('.ovh-badge'))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
        }

        // While editing, a finger on the grid never scrolls the page (11-09, the owner: holding an icon "scrolled up and
        // down… even though I'm in edit mode").
        if (!el.__ovhTouch) { el.__ovhTouch = true; el.addEventListener('touchmove', (e) => { if (state.drag && e.target.closest && e.target.closest('.ovh-grid:not(.ovh-recent)') && e.cancelable) e.preventDefault(); }, { passive: false }); }
        function beginDrag(id, e) {
            if (state.drag) return;
            const ghost = h('div', 'ovh-ghost');
            const src = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"] .ovh-ic`);
            if (src) { const c = src.cloneNode(true); c.style.animation = 'none'; ghost.append(c); }
            document.body.append(ghost);
            state.drag = { id, ghost };
            const at = (m) => { ghost.style.left = `${m.clientX}px`; ghost.style.top = `${m.clientY}px`; };
            at(e);
            const lift = () => { const n = el.querySelector(`.ovh-grid:not(.ovh-recent) [data-id="${CSS.escape(id)}"]`); if (n) n.classList.add('is-lifted'); };
            lift();
            // Near the top or bottom of the menu's list, the list scrolls under the finger (one page of apps can be longer
            // than the screen); nothing else scrolls while an app is held.
            const scroller = (() => { let n = el.parentElement; while (n && n !== document.body) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight) return n; n = n.parentElement; } return null; })();
            const move = (m) => {
                if (m.cancelable) m.preventDefault();
                if (scroller) { const r = scroller.getBoundingClientRect(); if (m.clientY < r.top + 56) scroller.scrollTop -= 12; else if (m.clientY > r.bottom - 56) scroller.scrollTop += 12; }
                at(m);
                // Which place the finger is over, by the grid's slots (offsetLeft/offsetTop: where each place IS, not where
                // a sliding app is drawn this frame; the old hit test read the slide in progress, so an app passing under
                // the finger took the drop and it landed one place off), and only well inside it (the middle 70% by 80%),
                // so the grid never flickers between two places.
                const grid = el.querySelector('.ovh-grid:not(.ovh-recent)');
                if (!grid) return;
                const gr = grid.getBoundingClientRect();
                const kids = [...grid.children];
                const to = kids.findIndex((n) => { const x = gr.left + n.offsetLeft, y = gr.top + n.offsetTop; return m.clientX >= x && m.clientX < x + n.offsetWidth && m.clientY >= y && m.clientY < y + n.offsetHeight; });
                const from = L.home.indexOf(id);
                if (to < 0 || to >= L.home.length || to === from) return;
                const sn = kids[to], cx = gr.left + sn.offsetLeft + sn.offsetWidth / 2, cy = gr.top + sn.offsetTop + sn.offsetHeight / 2;
                if (Math.abs(m.clientX - cx) > sn.offsetWidth * 0.35 || Math.abs(m.clientY - cy) > sn.offsetHeight * 0.4) return;
                const before = new Map([...grid.children].map((n) => [n.getAttribute('data-id'), n.getBoundingClientRect()]));
                L.home.splice(from, 1); L.home.splice(to, 0, id);
                grid.textContent = ''; L.home.forEach((x, i) => grid.append(homeTile(x, i)));
                icons(); lift();
                // Each app slides from where it was to where it now is (FLIP), so the grid moves like a phone's.
                [...grid.children].forEach((n) => {
                    const b = before.get(n.getAttribute('data-id')); if (!b) return;
                    const a = n.getBoundingClientRect(); const dx = b.left - a.left, dy = b.top - a.top;
                    if (!dx && !dy) return;
                    n.style.transition = 'none'; n.style.transform = `translate(${dx}px, ${dy}px)`;
                    requestAnimationFrame(() => { n.style.transition = 'transform .26s cubic-bezier(.2, .9, .3, 1)'; n.style.transform = ''; });
                });
            };
            const end = () => {
                window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
                ghost.remove(); state.drag = null; state.suppress = Date.now() + 300; save(); paint();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', end);
            window.addEventListener('pointercancel', end);
        }

        function homeTools() {
            const edit = h('button', state.edit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.edit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.edit ? 'Done arranging Home' : 'Edit Home');
            edit.setAttribute('data-ov-tip', state.edit ? 'Done' : 'Edit Home: move apps, remove them, add folders');
            edit.setAttribute('aria-pressed', state.edit ? 'true' : 'false');
            edit.addEventListener('click', () => setEdit(!state.edit));
            // All apps sits beside Edit, small, with its count (the owner, 2026-11-10: "all apps should just be in a
            // button in the corner so it's more compact").
            const total = L.byId.size;
            const all = h('button', 'ovh-allbtn'); all.type = 'button';
            all.append(svgIcon('grid'), h('b', '', String(total)));
            all.setAttribute('aria-label', `All apps (${total})`); all.setAttribute('data-ov-tip', `All apps (${total})`);
            all.addEventListener('click', () => { state.view = 'drawer'; paint(); });
            const tools = h('div', 'ovh-headtools'); tools.append(all, edit);
            return tools;
        }
        function setEdit(on) { state.edit = on; paint(); const b = el.querySelector('.ovh-edit:not(.ovh-set)'); if (b && !on) b.focus(); }
        /** The gear: Settings inside the menu (paintSettings), the same button as Edit beside it. */
        function settingsBtn() {
            const b = h('button', 'ovh-edit ovh-set'); b.type = 'button';
            b.append(svgIcon('gear'));
            b.setAttribute('aria-label', 'Settings'); b.setAttribute('data-ov-tip', 'Settings');
            b.addEventListener('click', () => { state.view = 'settings'; paint(); const f = el.querySelector('.ovh-setlist .ovh-acct-i'); if (f) f.focus({ preventScroll: true }); });
            return b;
        }
        /**
         * Settings (4.359.0): the account's own pages on openvibe.network/my, each a row, and this site's settings first
         * when the site gives them (o.siteSettings { url, label }). Back returns to the part of You you were on.
         */
        function paintSettings() {
            el.textContent = '';
            const head = backHead('Settings', { hint: 'Your OpenVibe account, on every site' });
            const back = head.querySelector('.ovh-back');
            if (back) { back.setAttribute('aria-label', 'Back'); back.setAttribute('data-ov-tip', 'Back'); }
            el.append(head);
            const list = h('div', 'ovh-setlist'); list.setAttribute('role', 'list');
            const row = (glyph, label, url, note) => {
                if (!safe(url)) return;
                const a = h('a', 'ovh-acct-i'); a.href = url; a.setAttribute('role', 'listitem');
                const words = h('span', 'ovh-set-t'); words.append(h('b', '', label));
                if (note) words.append(h('small', '', note));
                a.append(svgIcon(glyph), words);
                list.append(a);
            };
            const site = o.siteSettings && safe(o.siteSettings.url) ? o.siteSettings : null;
            if (site) row('gear', String(site.label || "This site's settings").slice(0, 60), site.url, 'Chat, sounds and what this site shows you');
            const my = (part) => `https://openvibe.network/my#${part}`;
            row('user', 'Profile and picture', my('profile'), 'Your name, picture and bio');
            row('look', 'Theme', my('themes'), 'Colours and seasonal looks');
            row('bell', 'Notifications', my('notifications'), 'What reaches you, and where');
            row('history', 'History', my('history'), 'Where you were, and what is kept');
            row('shield', 'Sign-in and security', my('security'), 'Password, sessions and sign-in');
            row('people', 'Accounts', my('accounts'), 'Add or switch accounts');
            row('share', 'Linked accounts', my('linked'), 'Twitch, YouTube, Kick and more');
            row('page', 'Your data', my('data'), 'Download it or delete your account');
            el.append(list);
            icons();
        }
        /** History's Edit (4.284.0): the same pencil as Home's; while on, the places are picked instead of opened. */
        function historyTools() {
            const edit = h('button', state.hedit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.hedit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.hedit ? 'Done editing your history' : 'Edit your history');
            edit.setAttribute('data-ov-tip', state.hedit ? 'Done' : 'Edit: pick places to forget');
            edit.setAttribute('aria-pressed', state.hedit ? 'true' : 'false');
            edit.addEventListener('click', () => { state.hedit = !state.hedit; state.hsel.clear(); paint(); const b = el.querySelector('.ovh-edit'); if (b) b.focus(); });
            const tools = h('div', 'ovh-headtools'); tools.append(edit);
            return tools;
        }
        let histDraw = null;
        /** Alerts' Edit (4.284.0): the same pencil; the inbox hears it on its box (ov-notes-edit) and picks instead of opening. */
        function notesTools() {
            const edit = h('button', state.nedit ? 'ovh-edit is-done' : 'ovh-edit');
            edit.type = 'button';
            edit.append(svgIcon(state.nedit ? 'check' : 'pencil'));
            edit.setAttribute('aria-label', state.nedit ? 'Done editing your notifications' : 'Edit your notifications');
            edit.setAttribute('data-ov-tip', state.nedit ? 'Done' : 'Edit: pick notices to mark read or delete');
            edit.setAttribute('aria-pressed', state.nedit ? 'true' : 'false');
            edit.addEventListener('click', () => {
                state.nedit = !state.nedit;
                if (notesBox) notesBox.dispatchEvent(new CustomEvent('ov-notes-edit', { detail: { on: state.nedit } }));
                edit.classList.toggle('is-done', state.nedit);
                edit.textContent = ''; edit.append(svgIcon(state.nedit ? 'check' : 'pencil'));
                edit.setAttribute('aria-pressed', state.nedit ? 'true' : 'false');
                edit.setAttribute('aria-label', state.nedit ? 'Done editing your notifications' : 'Edit your notifications');
            });
            const tools = h('div', 'ovh-headtools'); tools.append(edit);
            return tools;
        }

        function paintFolder() {
            const f = L.folders.find((x) => x.id === state.folder);
            if (!f) { state.view = 'home'; return paintHome(); }
            el.textContent = '';
            el.append(backHead(f.name));
            const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', f.name);
            const ranked = f.apps.map((id) => L.byId.get(id) || (o.tools || []).find((t) => t.id === id)).filter(Boolean);
            const shown = f.id === 'tools' ? ranked.slice(0, 24) : ranked;
            shown.forEach((a) => grid.append(appTile(o, a)));
            el.append(grid);
            if (f.more) { const m = h('a', 'ovh-all', f.more.label); m.append(svgIcon('go')); m.href = f.more.href; el.append(m); }
            icons();
        }

        /**
         * All apps as a phone's app library (4.415.0; the owner 12-12, All apps on a phone with "why the plus" over it: "I
         * don't think I clicked on edit mode … I still see plus buttons … I miss the old groups … like a phone where you can
         * group things … an app drawer … weird and inconsistent … not intuitive"). Groups are cards: their first apps one
         * tap away, the card's corner (or its name) opens the whole group. A–Z is every app in one grid; typing in the pill
         * finds one. No badge unless you are arranging Home (Edit, where + puts an app on it); otherwise a long press puts
         * the app on Home and says so.
         */
        function libSets(q) {
            const groups = (o.groups && o.groups.length ? o.groups : [{ id: '', name: 'OpenVibe' }]).slice();
            const all = [...L.byId.values()].filter((a) => !q || a.title.toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
            const sets = [];
            const yours = all.filter((a) => a.id.startsWith('you:'));
            if (yours.length) sets.push({ key: 'yours', name: 'Yours', list: yours });
            groups.forEach((g, gi) => {
                const list = all.filter((a) => !a.id.startsWith('you:') && (g.id ? a.group === g.id : true));
                if (list.length) sets.push({ key: `g:${g.id || gi}`, name: g.name, list });
            });
            const placed = new Set(sets.flatMap((x) => x.list.map((a) => a.id)));
            const rest = all.filter((a) => !placed.has(a.id));
            if (rest.length) sets.push({ key: 'more', name: 'More', list: rest });
            L.folders.forEach((f) => {
                const list = f.apps.map((id) => L.byId.get(id)).filter(Boolean).filter((a) => !q || a.title.toLowerCase().includes(q));
                if (list.length) sets.push({ key: `f:${f.id}`, name: f.name, list, folder: true });
            });
            return { sets, all };
        }
        /** An app in the library: opens on a tap; a long press puts it on Home; in Edit, + does. */
        function libTile(a, { small = false } = {}) {
            const t = appTile(o, a, { small });
            const onHome = L.home.includes(a.id);
            if (state.edit && !onHome && L.home.length < HOME_MAX) {
                const add = h('button', 'ovh-badge is-add', '+'); add.type = 'button';
                add.setAttribute('aria-label', `Put ${a.title} on Home`);
                add.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); L.home.push(a.id); save(); add.remove(); libToast(`${a.title} is on Home`); });
                t.append(add);
            } else if (!state.edit) {
                let timer = 0, x0 = 0, y0 = 0;
                const cancel = () => { clearTimeout(timer); timer = 0; };
                t.addEventListener('pointerdown', (e) => {
                    if (e.button > 0) return;
                    x0 = e.clientX; y0 = e.clientY; cancel();
                    timer = setTimeout(() => {
                        timer = 0;
                        t.__ovhHeld = Date.now() + 700;   // this tile's own: Home's taps are not held
                        if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* not every phone */ }
                        if (L.home.includes(a.id)) { libToast(`${a.title} is already on Home`); return; }
                        if (L.home.length >= HOME_MAX) { libToast(`Home is full (${HOME_MAX}): take something off first`); return; }
                        L.home.push(a.id); save(); t.classList.add('is-added'); libToast(`${a.title} is on Home`);
                    }, LONG_MS);
                });
                t.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
                t.addEventListener('pointerup', cancel); t.addEventListener('pointercancel', cancel); t.addEventListener('pointerleave', cancel);
                t.addEventListener('contextmenu', (e) => e.preventDefault());
                t.addEventListener('click', (e) => { if (Date.now() < (t.__ovhHeld || 0)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
            }
            return t;
        }
        let toastTimer = 0;
        function libToast(text) {
            let t = el.querySelector('.ovh-toast');
            if (!t) { t = h('div', 'ovh-toast'); t.setAttribute('role', 'status'); el.append(t); }
            t.textContent = text;
            t.classList.remove('is-on'); void t.offsetWidth; t.classList.add('is-on');
            clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 1800);
        }
        function libCard(set, i) {
            const card = h('section', 'ovh-lib-card'); card.style.setProperty('--i', String(i));
            card.setAttribute('aria-label', `${set.name}, ${set.list.length} apps`);
            const head = h('button', 'ovh-lib-head'); head.type = 'button';
            const gi = h('i', 'ovh-sec-ic'); gi.append(svgIcon(set.folder ? 'home' : groupGlyph(set.name)));
            head.append(gi, h('b', '', set.name), h('span', 'ovh-lib-n', String(set.list.length)));
            head.setAttribute('aria-label', `Open ${set.name}: ${set.list.length} apps`);
            head.addEventListener('click', () => { state.view = 'group'; state.group = set.key; paint(); });
            const cells = h('div', 'ovh-lib-cells');
            const many = set.list.length > 4;
            (many ? set.list.slice(0, 3) : set.list.slice(0, 4)).forEach((a) => cells.append(libTile(a, { small: true })));
            if (many) {
                const more = h('button', 'ovh-app ovh-lib-more'); more.type = 'button';
                more.setAttribute('aria-label', `All ${set.list.length} apps in ${set.name}`);
                const mini = h('span', 'ovh-lib-mini');
                set.list.slice(3, 7).forEach((a) => { const c = h('span'); c.style.setProperty('--ovh-h', String(hueOf(a.site || a.id))); c.append(siteIcon(a.site, 22)); mini.append(c); });
                more.append(mini, h('span', 'ovh-name', `${set.list.length - 3} more`));
                more.addEventListener('click', () => { state.view = 'group'; state.group = set.key; paint(); });
                cells.append(more);
            }
            card.append(head, cells);
            return card;
        }

        function paintDrawer() {
            el.textContent = '';
            // 4.229.0 (the owner, 11-12: "confusing"): one search. The menu's own pill reads "Find among 64 apps" and
            // filters this list as you type (OpenVibeHome's filter()); the head is the place's name and its count.
            const head = backHead('All apps', { count: L.byId.size });
            el.append(head);
            let field = null;
            if (typeof o.onView !== 'function') {   // a host without the menu's pill keeps the box of its own
                field = h('input', 'ovh-filter'); field.type = 'search'; field.placeholder = `Find among ${L.byId.size} apps`; field.setAttribute('aria-label', 'Find an app'); field.value = state.filter;
                head.append(field);
            }
            const bar = h('div', 'ovh-libbar'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show apps');
            const seg = (label, az) => {
                const b = h('button', '', label); b.type = 'button'; b.setAttribute('aria-pressed', String(Boolean(state.az) === az));
                b.addEventListener('click', () => { state.az = az; bar.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); });
                return b;
            };
            bar.append(seg('Groups', false), seg('A–Z', true));
            el.append(bar);
            if (state.edit) el.append(h('p', 'ovh-hint', 'Arranging Home: + puts an app on it. Tap Done on Home when you are finished.'));
            const body = h('div', 'ovh-lib');
            el.append(body);
            const draw = () => {
                body.textContent = '';
                const q = state.filter.trim().toLowerCase();
                const { sets, all } = libSets(q);
                if (!all.length && !sets.length) { body.append(h('p', 'ovh-note', 'No app has that name.')); return; }
                if (q || state.az) {
                    const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', q ? `Apps named like ${q}` : 'Every app, A to Z');
                    all.forEach((a) => grid.append(libTile(a)));
                    body.append(grid);
                    if (!state.edit) body.append(h('p', 'ovh-hint', 'Hold an app to put it on Home.'));
                    icons();
                    return;
                }
                const lib = h('div', 'ovh-lib-grid');
                sets.forEach((set, i) => lib.append(libCard(set, i)));
                body.append(lib);
                if (!state.edit) body.append(h('p', 'ovh-hint', 'Tap a group to see all of it. Hold an app to put it on Home.'));
                icons();
            };
            if (field) field.addEventListener('input', () => { state.filter = field.value; draw(); });
            drawerDraw = draw;
            draw();
        }
        /** One group of the library, whole: its apps in a grid, Back to All apps. */
        function paintGroup() {
            const { sets } = libSets('');
            const set = sets.find((x) => x.key === state.group);
            if (!set) { state.view = 'drawer'; return paintDrawer(); }
            el.textContent = '';
            const head = backHead(set.name, { count: set.list.length });
            const back = head.querySelector('.ovh-back');
            if (back) {
                const fresh = back.cloneNode(true);
                fresh.setAttribute('aria-label', 'Back to all apps'); fresh.setAttribute('data-ov-tip', 'All apps');
                fresh.addEventListener('click', () => { state.view = 'drawer'; state.group = null; paint(); });
                back.replaceWith(fresh);
            }
            el.append(head);
            const grid = h('div', 'ovh-grid'); grid.setAttribute('aria-label', set.name);
            set.list.forEach((a) => grid.append(libTile(a)));
            el.append(grid);
            if (!state.edit) el.append(h('p', 'ovh-hint', 'Hold an app to put it on Home.'));
            icons();
        }
        let drawerDraw = null;

        function backHead(title, { count = null, hint = '' } = {}) {
            const head = h('div', 'ovh-head');
            const back = h('button', 'ovh-back'); back.type = 'button'; back.append(svgIcon('back'));
            back.setAttribute('aria-label', 'Back to your home'); back.setAttribute('data-ov-tip', 'Back to your home');
            back.addEventListener('click', () => { state.view = 'home'; state.folder = null; state.filter = ''; paint(); const b = el.querySelector('.ovh-allbtn'); if (b) b.focus(); });
            const name = h('div', 'ovh-head-t');
            const b = h('b', '', title);
            if (count != null) b.append(h('span', 'ovh-head-n', String(count)));
            name.append(b);
            if (hint) name.append(h('small', '', hint));
            head.append(back, name);
            return head;
        }
        function sec(text, glyph, count) {
            const s = h('div', 'ovh-sec');
            if (glyph) { const i = h('i', 'ovh-sec-ic'); i.append(svgIcon(glyph)); s.append(i); }
            s.append(h('span', '', text));
            if (count != null) s.append(h('b', 'ovh-sec-n', String(count)));
            s.append(h('i', 'ovh-sec-sp'));
            return s;
        }

        function paint() {
            // The menu hears which view shows, so its pill can search inside it (All apps) or go back to searching OpenVibe.
            // A group of All apps is still All apps to the pill (its words, its finder).
            if (typeof o.onView === 'function') { try { o.onView(state.view === 'group' ? 'drawer' : state.view, { apps: L.byId.size, tab: known(o) ? state.tab : 'apps' }); } catch { /* the menu's own */ } }
            if (state.view === 'folder') return paintFolder(); if (state.view === 'drawer') return paintDrawer();
            if (state.view === 'group') return paintGroup();
            if (state.view === 'settings') return paintSettings();
            return paintHome();
        }
        paint();
        // Network's copy wins when it answers and differs.
        pullRemote(o).then((r) => {
            if (!r) return;
            const now = JSON.stringify(L.home);
            const known = r.home.filter((id) => L.byId.has(id) || (id.startsWith('folder:') && L.folders.some((f) => `folder:${f.id}` === id)));
            if (!known.length || JSON.stringify(known) === now) return;
            writeLocal({ home: known, folders: r.folders });
            L = layoutOf(o);
            if (!state.drag && el.isConnected) paint();
        });
        return {
            repaint: paint,
            /** 4.229.0: which view shows ('home', 'drawer' for All apps, 'folder'), and the pill's words for All apps. */
            get view() { return state.view === 'group' ? 'drawer' : state.view; },   // 4.415.0: a group of All apps is All apps to the menu
            apps: () => L.byId.size,
            filter(q) {
                state.filter = String(q || '');
                if (state.view === 'group' && state.filter.trim()) { state.view = 'drawer'; state.group = null; paint(); return; }
                if (state.view === 'drawer' && drawerDraw) drawerDraw();
            },
            /** 4.284.0: the menu's box, on History, filters the places you were. */
            filterRecent(q) { state.hfilter = String(q || '').slice(0, 80); if (histDraw) histDraw(); },
            get tab() { return state.tab; },
            /** Show 'drawer' (All apps) or 'home' from outside: a menu address (you/apps) opens All apps. */
            show(view) { if (view !== 'drawer' && view !== 'home') return; state.view = view; state.folder = null; state.group = null; state.filter = ''; paint(); },
            /** The menu learned more (history, the catalogue): redraw with it, unless the person is arranging. */
            update(next) { o = next; L = layoutOf(o); if (!state.drag && !state.edit && state.view === 'home') paint(); },
        };
    }

    // ── Your Actor, on top of You ──────────────────────────────────────────────────────────────────────────────
    /** The glyph for what an agent is doing now (the owner, 11-12: "put an icon depending on the agent status … custom for
     *  the agent"): its step's words first, then its state. A site or Actor may name one (`a.now.glyph`) from the registry. */
    function doingGlyph(a, st) {
        const named = a && a.now && a.now.glyph; if (named && ICON[named]) return named;
        const t = String((a && a.now && a.now.current_step) || '').toLowerCase();
        if (st === 'waiting') return 'chat';
        if (st === 'paused') return 'clock';
        if (/read|review|look|watch/.test(t)) return 'book';
        if (/search|find|hunt|scan|brows/.test(t)) return 'compass';
        if (/writ|draft|post|reply|edit/.test(t)) return 'pencil';
        if (/code|build|fix|deploy|test/.test(t)) return 'code';
        if (/stream|live|clip|video/.test(t)) return 'live';
        if (/buy|deal|shop|price|sell/.test(t)) return 'store';
        if (/game|play/.test(t)) return 'game';
        if (/think|plan|idea/.test(t)) return 'spark';
        return st === 'working' ? 'spark' : 'clock';
    }
    async function actor(box, o) {
        // Actor's own site, for the card's links (11-28: this line went missing in 4.242.0, so the card threw "base is not
        // defined" before it drew: the invitation never showed and a tap on your Actor did nothing; Live's RUM).
        const base = String(o.actorBase || ACTOR).replace(/\/+$/, '');
        // 4.242.0: through the Frame unless the page names Actor itself (every site's connect-src allows openvibe.network
        // and most refuse openvibe.actor, so a direct read failed there and the card said "Set it up" to people who had one).
        const url = o.actorBase ? `${String(o.actorBase).replace(/\/+$/, '')}/api/v1/me/actor` : o.frameBase ? `${String(o.frameBase).replace(/\/+$/, '')}/actor` : `${String(o.apiBase || 'https://openvibe.network').replace(/\/+$/, '')}/api/frame/actor`;
        let a = null;
        try {
            const r = await fetch(url, { credentials: 'omit', headers: { Accept: 'application/json', Authorization: `Bearer ${o.token}` } });
            if (r.ok) a = await r.json();
        } catch { a = null; }
        if (!box.isConnected) return;
        box.textContent = '';
        if (a && a.id && a.enabled !== false) {
            const asks = Array.isArray(a.asks) ? a.asks : [];
            const st = asks.length ? 'waiting' : ['working', 'resting', 'paused'].includes(a.status) ? a.status : 'resting';
            const label = { working: 'Working', resting: 'Resting', paused: 'Paused', waiting: 'Waiting for you' }[st];
            const b = h('button', 'ovh-actor'); b.type = 'button';
            const face = h('span', 'ovh-face');
            const pic = a.avatar && /^https:\/\//.test(String(a.avatar.url || '')) ? a.avatar.url : '';
            if (pic) faceImg(face, pic, a.name || 'A'); else face.textContent = String(a.name || 'A').trim().charAt(0).toUpperCase() || 'A';
            // What it is doing, as a glyph on its face (its whole face when it has no picture).
            const doing = h('span', `ovh-doing is-${st}`); doing.append(svgIcon(doingGlyph(a, st))); doing.setAttribute('aria-hidden', 'true');
            if (!pic) { face.textContent = ''; face.classList.add('is-glyph'); }
            face.append(doing);
            const txt = h('span', 'ovh-actor-txt');
            const name = h('b', '', 'Actor');
            const chip = h('span', `ovh-chip is-${st}`); chip.append(h('span', 'ovh-dot'), document.createTextNode(label));
            name.append(chip);
            const now = a.now || {};
            txt.append(name, h('small', '', (a.name && !asks.length ? `${a.name} · ` : '') + (asks.length ? `It asks you: ${asks[0].text || ''}` : now.current_step ? String(now.current_step) : st === 'paused' ? 'Paused until you resume it' : 'Resting until its next goal is due')));
            const go = h('span', asks.length ? 'ovh-go is-answer' : 'ovh-go is-ic'); go.append(svgIcon(asks.length ? 'chat' : 'arrow'));
            if (asks.length) go.append(h('span', '', 'Answer'));
            b.setAttribute('aria-label', `${a.name || 'Your Actor'}, ${label}: ${asks.length ? 'answer it' : 'open it'}`);
            b.append(face, txt, go);
            b.addEventListener('click', () => {
                if (root.OpenVibeNavbar && typeof root.OpenVibeNavbar.openDock === 'function') { if (o.close) o.close(); try { root.OpenVibeNavbar.openDock('agent'); return; } catch { /* */ } }
                location.href = `${base}/you`;
            });
            box.append(b);
            return;
        }
        // No Actor yet: one invitation, which the person can put away.
        try { if (localStorage.getItem(INVITE_KEY) === 'off') return; } catch { /* */ }
        const card = h('div', 'ovh-actor'); card.setAttribute('role', 'group'); card.setAttribute('aria-label', 'Your own AI');
        // 11-09, the owner: the line was cut off, the icon small, the buttons plain words: the whole sentence on two lines,
        // a bigger mark, and two real buttons (beside the words on a wide menu, under them on a phone).
        card.classList.add('is-invite');
        const face = h('span', 'ovh-face'); face.append(siteIcon('actor', 30));
        const txt = h('span', 'ovh-actor-txt');
        txt.append(h('b', '', 'Your own AI'), h('small', '', 'It works for you while you watch.'));
        const acts = h('span', 'ovh-acts');
        const go = h('a', 'ovh-go', 'Set it up'); go.href = `${base}/you`;
        const no = h('button', 'ovh-x'); no.append(svgIcon('x')); no.type = 'button'; no.setAttribute('aria-label', 'Not now'); no.title = 'Not now';
        no.addEventListener('click', () => { try { localStorage.setItem(INVITE_KEY, 'off'); } catch { /* */ } box.textContent = ''; });
        acts.append(go, no);
        card.append(face, txt, acts);
        box.append(card);
        if (typeof o.mountIcons === 'function') { try { o.mountIcons(box); } catch { /* */ } }
    }

    // ── Feed: what's new with you, and today ───────────────────────────────────────────────────────────────────
    function wallTop(el, o) {
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'wall-top');
        el.textContent = '';
        const compose = h('div'); const today = h('div');
        el.append(compose, today);
        // The composer shows for a signed-in person unless an answer says they cannot post (viewer.can_post === false).
        // 4.423.0 (Codex's notes #664/#665, 12-13): it waited for pulse viewer.can_post, which Community stopped sending
        // when the pulse moved onto Network's one feed (Community #402), so the Feed had no box on any site. A post that
        // would be refused still says so in words (Network's /api/frame/status answers why).
        // 4.427.0 (UI note #680, 12-13): a site whose browser never holds a Network token (Watch keeps its own session
        // by design, Run too) showed a signed-in person no box at all; it now offers a row to where posting works.
        o.pulseReady.then((p) => {
            const can = !(p && p.viewer && p.viewer.can_post === false);
            if (!can || !compose.isConnected) return;
            if (signedIn(o)) composer(compose, o);
            else if (known(o)) shareRow(compose, o);
        });
        fetch(`${o.apiBase || 'https://openvibe.network'}/api/v1/frame/today`, { credentials: 'omit', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : null)).then((t) => { if (t && today.isConnected) paintToday(today, t); }).catch(() => {});
    }
    // "Share what's new" where this site cannot post for the person: a row that opens OpenVibe.Community's Feed, whose
    // composer posts to the same network feed. The person's first name, a pen, and where it goes.
    function shareRow(box, o) {
        const first = String((o.user && (ovAccountLabel(o.user))) || '').split(/\s+/)[0];
        const a = h('a', 'ovh-share');
        a.href = o.shareUrl || 'https://openvibe.community/feed';
        const pen = h('i'); pen.setAttribute('data-ov-icon', 'pen'); pen.setAttribute('aria-hidden', 'true');
        const words = h('span', 'ovh-share-w');
        words.append(h('b', '', first ? `Share what's new, ${first}` : "Share what's new"), h('small', '', 'Opens OpenVibe.Community, where your post goes to the feed'));
        a.append(pen, words);
        box.append(a);
        if (typeof o.mountIcons === 'function') { try { o.mountIcons(box); } catch { /* */ } }
    }
    // A picture for a post: scaled to at most 2560 px on its long side (phone photos are often 12 MB; Community takes 8 MB),
    // and a small preview drawn to a data: address (every site's img-src allows data:, not all allow blob:).
    async function preparePicture(file) {
        const out = { file, thumb: '' };
        try {
            const bmp = await createImageBitmap(file);
            const draw = (w, hgt) => { const c = document.createElement('canvas'); c.width = w; c.height = hgt; c.getContext('2d').drawImage(bmp, 0, 0, w, hgt); return c; };
            const t = 112 / Math.max(bmp.width, bmp.height);
            out.thumb = draw(Math.max(1, Math.round(bmp.width * t)), Math.max(1, Math.round(bmp.height * t))).toDataURL('image/jpeg', 0.8);
            const k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
            if ((k < 1 || file.size > 7.5e6) && !/gif/i.test(file.type)) {
                const blob = await new Promise((ok) => draw(Math.round(bmp.width * k), Math.round(bmp.height * k)).toBlob(ok, 'image/jpeg', 0.86));
                if (blob) out.file = new File([blob], `${String(file.name || 'picture').replace(/\.[a-z0-9]+$/i, '')}.jpg`, { type: 'image/jpeg' });
            }
        } catch { /* the original goes as it is */ }
        return out;
    }
    // The Feed's composer is the shared one (ov-composer.js 4.215.0, composer v2, preset post): the person's picture, a
    // box that grows, photos as tiles each with its description, files, emoji, voice, the ring and Post. The 11-12
    // owner: "this composer is completely ugly and broken … doesn't have the file attachment" (its own + drew an icon
    // with no stroke, so it could not be seen). What it posts is still the Feed's: pictures through the frame with their
    // descriptions, other files to Media, then the post or the status.
    function composer(box, o) {
        const first = String((o.user && (ovAccountLabel(o.user))) || '').split(/\s+/)[0];
        const auth = { Authorization: `Bearer ${o.token}` };
        const upload = async (url, f) => {
            const fd = new FormData(); fd.append('file', f, f.name || 'file');
            const r = await fetch(url, { method: 'POST', credentials: 'omit', headers: auth, body: fd });
            const j = await r.json().catch(() => ({}));
            const id = (j.attachment && (j.attachment.media_id || j.attachment.id)) || j.id;
            if (!r.ok || !id) throw new Error(j.detail || `${f.name || 'File'} did not upload.`);
            return id;
        };
        const start = () => {
            if (!root.OpenVibeComposer || !root.OpenVibeComposer.mount || !box.isConnected || box.querySelector('#ovh-feed-composer')) return;
            const pics = new Map();
            const c = root.OpenVibeComposer.mount(box, {
                preset: 'post', id: 'ovh-feed-composer', user: o.user, maxLength: 2000, maxFiles: 10, maxMb: 300,
                placeholder: first ? `What's new, ${first}?` : "What's new?", label: "What's new",
                async onSubmit(v, api) {
                    const images = v.files.filter((f) => /^image\//.test(f.type));
                    if (images.length > 4) { api.ctx.note('Choose up to four pictures.'); return false; }
                    // 4.228.0: words and descriptions are optional (the owner, 11-12: a picture alone, as on any social
                    // app). A picture nobody described is described by AI as it posts (Network /api/frame/caption, the
                    // person's own allowance); if that cannot be done it posts without, never stops the post.
                    for (const f of images) {
                        const field = pics.get(f);
                        if (!field || field.value.trim()) continue;
                        c.send.textContent = 'Describing your picture';
                        try { await api.ctx.caption(f); } catch { /* posts without */ }
                        if (!field.value.trim() && api.ctx.alt(f)) field.value = api.ctx.alt(f);
                    }
                    const pictures = [], attachments = [];
                    for (const f of v.files) {
                        c.send.textContent = `Uploading ${f.name || 'file'}`;
                        if (/^image\//.test(f.type)) {
                            const prepared = await preparePicture(f);
                            const media_id = await upload(`${o.frameBase || FRAME}/attachments`, prepared.file);
                            pictures.push({ media_id, alt: ((pics.get(f) && pics.get(f).value) || '').trim().slice(0, 300) });
                        } else attachments.push(await upload('https://openvibe.media/api/v1/attachments', f));
                    }
                    c.send.textContent = 'Posting';
                    const url = v.files.length ? `${o.frameBase || FRAME}/posts` : `${o.frameBase || FRAME}/status`;
                    const body = v.files.length ? { text: v.text, pictures, attachments } : { text: v.text };
                    try {
                        const r = await fetch(url, { method: 'POST', credentials: 'omit', headers: Object.assign({ 'Content-Type': 'application/json' }, auth), body: JSON.stringify(body) });
                        const j = await r.json().catch(() => ({}));
                        if (!r.ok) throw new Error(j.detail || 'It did not post. Try again in a moment.');
                        pics.clear();
                        api.ctx.note('Posted. It is on your profile and in the Feed.');
                        if (o.onPosted) o.onPosted(j);
                    } finally { c.send.textContent = 'Post'; }
                    return true;
                },
            });
            // Each picture asks what it shows (the Feed shows pictures with their descriptions).
            c.form.addEventListener('ovc:file-added', (e) => {
                const { file: f, chip } = e.detail;
                if (!/^image\//.test(f.type)) return;
                chip.classList.add('ovc-image');
                const alt = h('input'); alt.type = 'text'; alt.maxLength = 300; alt.placeholder = 'What it shows (or ✨ AI)';
                alt.setAttribute('aria-label', `What ${f.name || 'the picture'} shows (optional: AI writes it if you leave it)`);
                chip.append(alt); pics.set(f, alt);
            });
            // ✨ on a picture wrote its description: it goes in the picture's field unless the person wrote one.
            c.form.addEventListener('ovc:caption', (e) => {
                const field = pics.get(e.detail.file);
                if (field && !field.value.trim() && e.detail.alt) field.value = e.detail.alt;
            });
            c.form.addEventListener('ovc:file-removed', (e) => { pics.delete(e.detail.file); });
        };
        if (root.OpenVibeComposer && root.OpenVibeComposer.mount) start();
        else if (typeof o.sibling === 'function') {
            let script = document.getElementById('ov-composer-script');
            if (!script) { script = document.createElement('script'); script.id = 'ov-composer-script'; script.src = o.sibling('ov-composer.js'); script.onload = start; document.head.append(script); }
            else script.addEventListener('load', start, { once: true });
        }
    }
    function spark(series) {
        const v = (Array.isArray(series) ? series : []).map(Number).filter((x) => Number.isFinite(x)).slice(-14);
        if (v.length < 2) return null;
        const max = Math.max(...v, 1), w = 100, hgt = 18;
        const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${hgt - (x / max) * (hgt - 2) - 1}`).join(' ');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
        const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', 'currentColor'); pl.setAttribute('stroke-width', '1.6'); pl.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(pl);
        return svg;
    }
    function paintToday(box, t) {
        const rows = [['people', 'People'], ['streams', 'Streams'], ['posts', 'Posts'], ['videos', 'New videos']]
            .map(([k, label]) => [label, t[k] && typeof t[k] === 'object' ? t[k] : { today: t[k] }]).filter(([, v]) => v && Number.isFinite(Number(v.today)));
        if (!rows.length) return;
        const s = h('div', 'ovh-sec'); s.append(h('span', '', 'Today on OpenVibe')); box.append(s);
        const grid = h('div', 'ovh-today');
        rows.forEach(([label, v]) => {
            const c = h('div', 'ovh-stat');
            c.append(h('b', '', num(v.today)), h('small', '', label));
            const sp = spark(v.series); if (sp) c.append(sp);
            grid.append(c);
        });
        box.append(grid);
    }

    // ── Feed: the wall ─────────────────────────────────────────────────────────────────────────────────────────
    const LIVE_RE = /^(.{1,60}?) went live(?::\s*(.*))?$/;
    function pulseUrl(o, cursor) {
        const p = new URLSearchParams({ limit: '20' });
        if (signedIn(o)) p.set('for', 'me');
        if (cursor) p.set('after', cursor);
        return `${o.frameBase || FRAME}/wall?${p}`;
    }
    function loadPulse(o, cursor) {
        return fetch(pulseUrl(o, cursor), { credentials: 'omit', headers: Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {}) })
            .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    function timeline(el, o) {
        styles();
        el.classList.add('ovh');
        el.setAttribute('data-sec', 'wall');
        el.textContent = '';
        const s = h('div', 'ovh-sec'); s.append(h('span', '', 'On OpenVibe'));
        const list = h('div', 'ovh-wall');
        for (let k = 0; k < 3; k++) list.append(h('span', 'ovh-skel'));
        el.append(s, list);
        let next = null;
        const more = h('button', 'ovh-all', 'Show more'); more.type = 'button'; more.hidden = true;
        el.append(more);
        const draw = (j, append) => {
            if (!append) list.textContent = '';
            const items = (j && Array.isArray(j.items) ? j.items : []).filter((x) => x && typeof x.title === 'string' && safe(x.url));
            // Nothing to show: the section goes, not a line saying so (11-09, the owner: "why does it say show more if there's
            // nothing new").
            if (!items.length && !append) { el.hidden = true; more.hidden = true; return; }
            el.hidden = false;
            // Went live, back to back: one row of names.
            let lives = null;
            items.forEach((x) => {
                const m = LIVE_RE.exec(x.title.trim());
                if (m) {
                    if (!lives) {
                        const row = h('div', 'ovh-entry');
                        const ic = h('span', 'ovh-ic'); ic.append(siteIcon('live', 26));
                        const txt = h('span', 'ovh-entry-txt'); txt.append(h('b', '', 'Went live recently'));
                        lives = h('span', 'ovh-lives'); txt.append(lives, h('small', '', ago(x.occurred_at || x.at)));
                        row.append(ic, txt); list.append(row);
                    }
                    if (lives.childNodes.length < 8) { const a = h('a', '', m[1]); a.href = safe(x.url); a.title = m[2] || ''; lives.append(a); }
                    return;
                }
                lives = null;
                const a = h('a', 'ovh-entry'); a.href = safe(x.url);
                const svc = String((x.ref && x.ref.service) || x.service || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
                const ic = h('span', 'ovh-ic'); ic.append(siteIcon(svc || 'ov', 26));
                const txt = h('span', 'ovh-entry-txt');
                txt.append(h('b', '', x.title.slice(0, 220)));
                const meta = [ago(x.occurred_at || x.at), x.via ? `via ${String(x.via).slice(0, 40)}` : '', x.origin === 'ai' ? 'made by AI' : ''].filter(Boolean).join(' · ');
                if (meta) txt.append(h('small', '', meta));
                a.append(ic, txt); list.append(a);
            });
            next = j && j.next_cursor ? j.next_cursor : null;
            more.hidden = !next;
            if (typeof o.mountIcons === 'function') { try { o.mountIcons(el); } catch { /* */ } }
        };
        o.pulseReady.then((j) => { if (el.isConnected) draw(j, false); });
        more.addEventListener('click', async () => { more.disabled = true; const j = await loadPulse(o, next); more.disabled = false; if (j) draw(j, true); });
        autoPress(more);
    }


    // ── Feed v2: a real feed (owner, 11-09: "a real feed… you scroll through easy content… sections or a filter system…
    // clean, intuitive"). Community's GET /api/v1/feed (plan "Feed v2"): one stream of cards by kind, chips on top, more as
    // you near the end. When the API is not there yet, the pulse wall above stands (timeline()).
    // Following needs a signed-in person (the feed reads their Network follows); the rest are the feed's kinds (Community
    // #310: wiki pages, quest badges, busy chat rooms, calendar events and the people who joined, beside the media kinds).
    const KINDS = [['', 'For you'], ['following', 'Following'], ['live', 'Live'], ['video', 'Videos'], ['clip', 'Clips'], ['pic', 'Pics'], ['post', 'Posts'], ['rundown', 'Rundown'], ['meme', 'Memes'], ['game', 'Games'], ['chat', 'Chat'], ['event', 'Events'], ['work', 'Jobs'], ['deal', 'Deals'], ['report', 'Stats'], ['wiki', 'Wiki'], ['quest', 'Quests'], ['update', 'Updates']];
    // 4.241.0: each kind's glyph on its chip.
    const KIND_GL = { '': 'spark', following: 'people', live: 'live', video: 'video', clip: 'scissors', pic: 'image', post: 'pencil', rundown: 'page', meme: 'smile', game: 'game', chat: 'chat', event: 'calendar', work: 'briefcase', deal: 'tag', report: 'chart', wiki: 'book', quest: 'trophy', update: 'bell' };
    function feedUrl(o, kind, cursor) {
        const p = new URLSearchParams({ limit: '12' });
        if (kind === 'following') p.set('following', '1'); else if (kind) p.set('kind', kind);
        if (cursor) p.set('cursor', cursor);
        return `${o.frameBase || FRAME}/feed?${p}`;
    }
    function loadFeed(o, kind, cursor) {
        return fetch(feedUrl(o, kind, cursor), { credentials: 'omit', headers: Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {}) })
            .then((r) => (r.ok ? r.json() : null)).then((j) => (j && Array.isArray(j.items) ? j : null)).catch(() => null);
    }
    // A preview is a video that starts by itself: Calm and Off both leave it to a tap (as does a data saver).
    const still = () => { try { const m = document.documentElement.getAttribute('data-ov-motion'); return m === 'off' || m === 'reduced' || (!m && matchMedia('(prefers-reduced-motion: reduce)').matches) || !!(navigator.connection && navigator.connection.saveData); } catch { return false; } };
    const count = (n) => { const v = Number(n) || 0; return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v); };
    let player = null;   // one IntersectionObserver plays the preview in view and pauses the rest
    function watchPreview(box, c) {
        const media = c.media || {};
        const preview = safe(media.preview);
        if (!preview || still() || typeof IntersectionObserver !== 'function') return;
        player = player || new IntersectionObserver((es) => es.forEach((x) => {
            const v = x.target.querySelector('video');
            if (x.isIntersecting && x.intersectionRatio >= 0.6) {
                if (!v) { const nv = document.createElement('video'); nv.muted = true; nv.loop = true; nv.playsInline = true; nv.setAttribute('playsinline', ''); nv.preload = 'none'; nv.src = x.target.getAttribute('data-preview'); nv.className = 'ovfd-video'; x.target.append(nv); nv.play().catch(() => {}); }
                else v.play().catch(() => {});
            } else if (v) v.pause();
        }), { threshold: [0, 0.6] });
        box.setAttribute('data-preview', preview);
        player.observe(box);
    }
    const glyph = (name) => { const g = svgIcon(name); g.setAttribute('class', 'ovfd-gl'); return g; };
    // A moment in the reader's own zone and clock (theme-loader's time, 4.248.0; the owner, 11-14: "show the time based on the
    // users computer by default or configurable setting"). Without the loader: this device's.
    const tf = (v, kind) => {
        const L = root.OpenVibeThemeLoader;
        if (L && L.time && typeof L.time.format === 'function') return L.time.format(v, kind);
        const d = new Date(typeof v === 'string' ? Date.parse(v) : v); if (!Number.isFinite(d.getTime())) return '';
        return kind === 'time' ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    };
    const when = (iso) => {
        const t = Date.parse(iso || ''); if (!t) return '';
        // Today: how long ago; before that, the day and the time (it used to print a bare time, as if it were today's).
        return Date.now() - t < 12 * 3600000 ? ago(iso) : tf(t, 'day');
    };
    // When an event starts: the card's starts_at (the Network sends it), else Today's "Starts 2026-11-12 18:00 UTC" at the
    // head of its words. 4.341.0: an event with a description ("Starts … UTC · Bring snacks") kept the UTC line and lost its
    // date tile, since only the bare line was read; now the start is the reader's own time and the rest stays.
    const STARTS_RE = /^Starts (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC(?: · |$)/;
    const startOf = (c) => {
        const t = Date.parse(c.starts_at || '');
        if (Number.isFinite(t)) return t;
        const m = STARTS_RE.exec(String(c.text || ''));
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : 0;
    };
    const startsLine = (c, at) => [`Starts ${tf(at, 'day')}`, String(c.text || '').replace(STARTS_RE, '').trim()].filter(Boolean).join(' · ');
    const tidy = (v) => String(v || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const cap = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : v);
    // 12-16 (Community's Pulse fallback avatar): keep the person's colour as the background and pick the initials' colour
    // (near-white or near-black) by the background's WCAG luminance, so every colour reads at 4.5:1 or more.
    function faceInk(bg) {
        const m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/i.exec(String(bg || '').trim());
        if (!m) return null;
        const a = m[4] === undefined ? 1 : Number(m[4]);
        if (!(a > 0)) return null;
        const lin = (v) => { const x = Math.max(0, Math.min(255, Number(v))) / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
        const L = 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
        return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#000000';
    }
    function paintFaceInk(face) {
        if (!face || !face.classList || !face.classList.contains('ovfd-face') || face.classList.contains('is-site') || face.classList.contains('is-rundown')) return false;
        if (!face.isConnected) return false;
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle : root.getComputedStyle;
        if (typeof cs !== 'function') return false;
        const ink = faceInk(cs(face).backgroundColor);
        if (ink && face.style) face.style.color = ink;
        return !!ink;
    }
    function inkFace(face) {
        if (!face || !face.classList || !face.classList.contains('ovfd-face') || face.classList.contains('is-site') || face.classList.contains('is-rundown')) return;
        if (paintFaceInk(face)) return;
        // The face is made before its card is in the page: read its resolved background once it is attached.
        const run = () => paintFaceInk(face);
        if (typeof Promise === 'function') Promise.resolve().then(() => { if (!run() && typeof setTimeout === 'function') setTimeout(run, 0); });
    }
    /** A face: the person's picture, else their initial; the site's icon on its hue when nobody is behind the card. */
    /** A face's picture; one that does not load becomes the name's first letter, never an empty ring (11-14). */
    function faceImg(face, src, name) {
        const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = src;
        img.onerror = () => { img.remove(); face.textContent = String(name || '?').trim().charAt(0).toUpperCase() || '?'; inkFace(face); };
        face.append(img);
        return img;
    }
    /**
     * The designed stand-in for a card's picture that is missing or did not load (plan §AB.43; the owner, 11-14: "lots of
     * broken and missing icons and images"): the site's own mark on a soft field of its colour, never an empty frame.
     */
    function mediaArt(box, site) {
        if (box.querySelector('.ovfd-art')) return;
        box.classList.add('is-art');
        const art = h('span', 'ovfd-art'); art.setAttribute('aria-hidden', 'true');
        const mark = appFace(site || 'ov'); mark.setAttribute('data-size', '56');
        art.style.setProperty('--ovfd-hue', String(hueOf(site || 'ov')));
        art.append(mark); box.append(art);
    }
    function faceOf(c, cls) {
        const face = h('span', cls || 'ovfd-face');
        const av = c.actor && safe(c.actor.avatar);
        if (av && /^https:/.test(av)) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = av; img.onerror = () => { img.remove(); face.textContent = String((c.actor && c.actor.name) || '?').charAt(0).toUpperCase(); inkFace(face); }; face.append(img); }
        else if (!c.actor) { face.classList.add('is-site'); face.append(appFace(c.site || 'ov')); }
        else { face.textContent = String(c.actor.name || '?').charAt(0).toUpperCase(); inkFace(face); }
        return face;
    }
    /**
     * Something that happened, as one row (11-09, the owner: "all kinds of events and even global chat… everything date
     * by date"): who or what on the left, what happened in words, then the kind, the site and when. A thing to look at
     * (a video, a picture, a post) stays a card; a busy room, people joining, a badge, a calendar entry, a wiki edit
     * and a stream that is over read better as a line.
     */
    function actRow(c, { tile, title, what, icon, mark, text, site = true }) {
        const a = h('a', `ovfd-act ovfd-k-${String(c.kind || '').replace(/[^a-z]/g, '')}`); a.href = safe(c.url);
        const body = h('span', 'ovfd-act-txt');
        body.append(h('b', '', String(title || c.title || '').slice(0, 200)));
        const meta = h('small', '');
        if (mark) meta.append(mark); else if (icon) meta.append(glyph(icon));
        meta.append(document.createTextNode(' '));
        // The words in one box that wraps, so the views at the end are never the part cut (4.413.0: "👁 2" lost its 2 at 390
        // when the site's name was long; 4.438.0, the owner: "avoid '...' truncation": it wraps rather than cutting), and the
        // time apart from them (the owner: "put time separate from the streamed text").
        const words = h('span', 'ovfd-act-mt');
        joinMeta(words, [what, site ? brandOf(c) : '']);
        meta.append(words);
        const t = when(c.at);
        if (t) meta.append(h('span', 'ovfd-act-when', t));
        // A line's views too (4.259.0: every card in the feed says how many saw it), at the end of its meta line.
        const seenBy = countsRow(c.counts).querySelector('.ovfd-views, [aria-label$="watched"]');
        if (seenBy) { seenBy.classList.add('ovfd-act-views'); meta.append(seenBy); }
        body.append(meta);
        if (text) body.append(h('span', 'ovfd-act-more', String(text).slice(0, 200)));
        a.append(tile, body);
        return a;
    }
    function activity(c) {
        const kind = String(c.kind || '');
        const title = String(c.title || '');
        const who = String((c.actor && c.actor.name) || '').slice(0, 60);
        if (kind === 'member') {
            const n = (/^(\d[\d,]*)\s/.exec(title) || [])[1];
            const tile = h('span', 'ovfd-tile ovfd-tile-num'); tile.append(h('b', '', n ? `+${n}` : '+'), glyph('people'));
            return actRow(c, { tile, what: 'New on OpenVibe', icon: 'people', text: c.text, site: false });
        }
        if (kind === 'chat') {
            const m = /^#(\S{1,64}):\s*(\d+) messages this hour$/.exec(title);
            return actRow(c, { tile: faceOf({ site: c.site || 'chat' }), title: m ? `#${m[1]} is busy` : title, what: m ? `${m[2]} messages this hour` : 'Chat', icon: 'chat', text: c.text });
        }
        if (kind === 'event') {
            const m = /^(Live|Event):\s*(.+)$/.exec(title);
            const at = startOf(c);
            let tile;
            if (at) {
                const d = new Date(at);
                tile = h('span', 'ovfd-tile ovfd-tile-date');
                tile.append(h('small', '', d.toLocaleDateString('en-US', { month: 'short' })), h('b', '', String(d.getDate())));
            } else tile = faceOf(c.actor ? c : { site: c.site || 'today' });
            return actRow(c, { tile, title: m ? m[2] : title, what: m && m[1] === 'Live' ? 'Stream on the calendar' : 'Event', icon: 'calendar', text: at ? startsLine(c, at) : c.text, site: false });
        }
        if (kind === 'quest') {
            const m = /^Finished a quest:\s*(.+)$/.exec(title);
            const tile = h('span', 'ovfd-tile-wrap'); tile.append(faceOf(c), h('span', 'ovfd-badge')); tile.lastChild.append(glyph('trophy'));
            return actRow(c, { tile, title: m ? m[1] : title, what: who ? `${who} finished a quest` : 'Quest finished', icon: 'trophy' });
        }
        if (kind === 'wiki') {
            const m = /^Wiki:\s*([^/]{1,40}?)\s*\/\s*(.+)$/.exec(title);
            return actRow(c, { tile: faceOf(c), title: m ? cap(tidy(m[2])) : title, what: m ? `${who ? `${who} · ` : ''}Wiki page in ${tidy(m[1])}` : `${who ? `${who} · ` : ''}Wiki page`, icon: 'page', text: c.text, site: false });
        }
        if (kind === 'update') return actRow(c, { tile: faceOf({ site: c.site || 'ov' }), what: 'Update', text: c.text });
        if (kind === 'stream') {
            const t = title.replace(/^.{1,60}? went live:?\s*/i, '');
            // 12-12 (the owner: "redundant"): a title that names the person needs no "Alex streamed" under it.
            // 4.438.0 (the owner: "icon is too tiny … using lil OV logo icon … went OV Live"): the site's own mark and
            // "went live", the site's name not again beside its mark.
            return actRow(c, { tile: faceOf(c), title: t || `${who} went live`, what: who && !(t || '').includes(who) ? `${who} went live` : 'Went live', mark: ovMarkEl(16, c.site || 'live'), site: false });
        }
        return null;
    }
    const ACTS = new Set(['member', 'chat', 'event', 'quest', 'wiki', 'stream', 'update']);
    /** A "Show more" that presses itself as it comes within a screen of view (4.260.0; the owner, 11-15: "auto-load more
     *  as you scroll down … lazy load … in an optimized async way"). One page at a time: it waits while the button is
     *  disabled (a page loading) or hidden (nothing more), and looks again when that changes. The button stays for a
     *  keyboard and for a browser without IntersectionObserver. */
    function autoPress(btn) {
        if (!btn || typeof IntersectionObserver !== 'function') return;
        btn.classList.add('is-auto');
        const look = () => { io.unobserve(btn); io.observe(btn); };
        const io = new IntersectionObserver((es) => {
            if (!es.some((e) => e.isIntersecting) || btn.hidden || btn.disabled || !btn.isConnected) return;
            btn.click();
            setTimeout(() => { if (btn.isConnected && !btn.disabled && !btn.hidden) look(); }, 250);
        }, { rootMargin: '0px 0px 700px 0px' });
        io.observe(btn);
        if (typeof MutationObserver === 'function') new MutationObserver(() => { if (!btn.disabled && !btn.hidden) look(); }).observe(btn, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
    }
    /** The cards a person actually saw, counted as views (4.250.0; the owner, 11-14: "add view count to this feed and
     *  everything in the feed … so you can see analytics … like Twitter does"). A card at least half on screen for a
     *  second is seen, once per page; the ids go to the Network in batches of up to 20 (a beacon, so leaving the page
     *  still sends them), which counts each as one preview view in Media's one view store, where counts.views comes
     *  from. A page session id (sessionStorage) lets the store count one person scrolling past twice once.
     *  o.views === false turns it off; o.viewsUrl overrides the address (tests). */
    function seenCounter(o, el) {
        const none = { watch() {}, flush() {} };
        if (o.views === false || typeof IntersectionObserver !== 'function') return none;
        const fb = String(o.frameBase || '');
        const url = o.viewsUrl || `${/^https:\/\/[^/]+\/api\/frame\/?$/.test(fb) ? fb.replace(/\/api\/frame\/?$/, '') : 'https://openvibe.network'}/api/v1/feed/views`;
        const fresh = () => `${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
        let session = '';
        try { session = sessionStorage.getItem('ovfd-sess') || ''; if (!/^[A-Za-z0-9_-]{8,64}$/.test(session)) { session = fresh(); sessionStorage.setItem('ovfd-sess', session); } } catch { session = fresh(); }
        const sent = new Set(), queue = [], timers = new Map();
        let flushT = 0;
        const flush = () => {
            clearTimeout(flushT); flushT = 0;
            while (queue.length) {
                const body = JSON.stringify({ ids: queue.splice(0, 20), session });
                let ok = false;
                try { ok = !!(navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))); } catch { ok = false; }
                if (!ok) { try { fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' } }).catch(() => {}); } catch { /* a view lost, never the page */ } }
            }
        };
        const counted = (card, id) => {
            timers.delete(id);
            if (sent.has(id) || !card.isConnected || document.visibilityState === 'hidden') return;
            sent.add(id); io.unobserve(card); queue.push(id); bumpViews(card);
            if (queue.length >= 20) flush(); else if (!flushT) flushT = setTimeout(flush, 4000);
        };
        const io = new IntersectionObserver((es) => {
            es.forEach((e) => {
                const card = e.target, id = card.dataset.feedId;
                if (!id || sent.has(id)) { io.unobserve(card); return; }
                if (e.isIntersecting && e.intersectionRatio >= 0.5) { if (!timers.has(id)) timers.set(id, setTimeout(() => counted(card, id), 1000)); }
                else if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id); }
            });
        }, { root: el.closest('.ovs-list') || null, threshold: [0, 0.5] });
        addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
        return {
            // f: one thing's card; g: a run of them (an hour of deals or jobs), counted under its own id (4.259.0).
            watch(card, id) { if (!card || !card.dataset || typeof id !== 'string' || !/^[fg]:/.test(id) || sent.has(id)) return; card.dataset.feedId = id; io.observe(card); },
            flush,
        };
    }
    /** A card's numbers (4.259.0; the owner, 11-15: "why is there no view count on everything on the feed?"): every
     *  card shows its views, 0 included, like a post anywhere else (a live card shows who watched instead); likes and
     *  replies only when there are some. The views span carries its number, so seeing the card adds one in place. */
    function countsRow(n) {
        const watched = Number(n && n.watchers) > 0;
        const parts = [['views', 'eye', 'views'], ['watchers', 'eye', 'watched'], ['likes', 'heart', 'likes'], ['comments', 'reply', 'replies']]
            .filter(([k]) => Number(n && n[k]) > 0 || (k === 'views' && !watched));
        const row = h('span', 'ovfd-counts');
        parts.forEach(([k, g, word]) => {
            const v = Math.max(0, Number(n && n[k]) || 0);
            const s = h('span', k === 'views' ? 'ovfd-views' : '');
            if (k === 'views') s.dataset.n = String(v);
            s.setAttribute('aria-label', `${num(v)} ${word}`); s.title = `${num(v)} ${word}`;
            s.append(glyph(g), document.createTextNode(count(v)));
            row.append(s);
        });
        return row;
    }
    /** The person just saw this card: its views say one more (once a page, like the view the beacon sends). */
    function bumpViews(card) {
        const s = card && card.querySelector && card.querySelector('.ovfd-views');
        if (!s || s.dataset.bumped) return;
        const v = (Number(s.dataset.n) || 0) + 1;
        s.dataset.n = String(v); s.dataset.bumped = '1';
        s.setAttribute('aria-label', `${num(v)} views`); s.title = `${num(v)} views`;
        if (s.lastChild && s.lastChild.nodeType === 3) s.lastChild.nodeValue = count(v);
    }
    /** A length as people read it: 5203 → 1:26:43, 95 → 1:35; a length already written ("12:04") stays. */
    function lenOf(v) {
        const t = String(v == null ? '' : v).trim();
        if (!/^\d+(\.\d+)?$/.test(t)) return t.slice(0, 10);
        const n = Math.round(Number(t)); const hh = Math.floor(n / 3600), mm = Math.floor((n % 3600) / 60), ss = n % 60;
        return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
    }
    /** The Rundown's episodes (Live writes them from what streamers said): Network's kind `rundown`, or the older items
     *  that came as "System" with a "Rundown:" title. */
    function isRundown(c) { return c.kind === 'rundown' || (/^Rundown:\s*/i.test(String(c.title || '')) && (!c.actor || /^system$/i.test(String(c.actor.name || '')))); }
    /** The person behind a card (4.241.0): their name wears its effect (items.css; Inventory by subject where the page
     *  has items.js), their level and @handle beside it. "System" is nobody: the site speaks for itself. */
    const personOf = (c) => (c.actor && c.actor.name && !/^system$/i.test(String(c.actor.name)) ? c.actor : null);
    const FX = /^name-fx-[a-z]{2,24}$/;
    let itemsCss = false;
    let itemsJs = null;
    // Where this file came from, so a page that passes no o.sibling (Live's home feed) still finds items.js beside it.
    const SELF_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const besideMe = (o, name) => {
        if (o && typeof o.sibling === 'function') return o.sibling(name);
        if (!SELF_SRC) return null;
        try { return new URL(name, SELF_SRC).href; } catch { return null; }
    };
    /**
     * openvibe-shared items.js (and items.css) beside this file, once a page (4.438.0, the owner: "add name effects to
     * everything in feed across all websites and also the feed seen within the navbar menu, same universal … shared
     * system"): the feed's names carry data-ov-subject, but only a page that had loaded items.js itself drew what people
     * wear (Live's home did; the menu's Feed on every other site did not). → a promise that settles when it is there or not.
     */
    function loadItems(o) {
        if (itemsJs) return itemsJs;
        itemsJs = new Promise((done) => {
            const js = typeof document !== 'undefined' ? besideMe(o, 'items.js') : null;
            if (!js) { done(); return; }
            if (!itemsCss && !document.querySelector('link[data-ov-items-css]')) {
                itemsCss = true;
                const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = besideMe(o, 'items.css'); l.setAttribute('data-ov-items-css', ''); document.head.append(l);
            }
            const prev = document.querySelector('script[data-ov-items]');
            if (prev) { prev.addEventListener('load', () => done(), { once: true }); setTimeout(done, 5000); return; }
            const sc = document.createElement('script'); sc.src = js; sc.async = true; sc.setAttribute('data-ov-items', '');
            sc.onload = () => done(); sc.onerror = () => done();
            document.head.append(sc);
        });
        return itemsJs;
    }
    function nameOf(c, actor, o) {
        const name = h('b', 'ovfd-name', String(actor.name || '').slice(0, 60));
        // 4.438.0 (the owner: "no need for the lowercase '@alex' under … have it use/read their display name formatting"):
        // the name as they set it; their @handle is its tooltip, not a second line.
        if (actor.handle && /^[A-Za-z0-9_.-]{1,40}$/.test(String(actor.handle))) name.title = `@${actor.handle}`;
        if (c.subject && /^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(String(c.subject))) name.setAttribute('data-ov-subject', String(c.subject));
        if (actor.fx && FX.test(String(actor.fx))) {
            name.classList.add('ov-fx', String(actor.fx));
            if (!itemsCss && typeof document !== 'undefined' && o && typeof o.sibling === 'function' && !document.querySelector('link[data-ov-items-css]')) {
                itemsCss = true;
                const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = o.sibling('items.css'); l.setAttribute('data-ov-items-css', ''); document.head.append(l);
            }
        }
        const line = h('span', 'ovfd-nameline'); line.append(name);
        const lv = Number(actor.level);
        if (Number.isInteger(lv) && lv > 0) { const b = h('span', 'ovfd-lvl', `Lv ${lv}`); b.setAttribute('aria-label', `level ${lv}`); line.append(b); }
        return line;
    }
    const KIND_WORD = { post: 'Post', pic: 'A picture', clip: 'Clip', video: 'Video', live: 'Live', meme: 'Meme', deal: 'Deals', work: 'Jobs', report: 'Report', game: 'Game', wiki: 'Wiki', news: 'News', poll: 'Poll' };
    /** Under a post, a picture, a clip or a video: reply (with the count), likes, and share. Never inside the card's link. */
    /** 4.250.0 (plan §AA.21; the owner: "it shouldn't bring you to a new page … seamless, like Facebook or Twitter … but
     *  you can also go to the actual forum post … icon buttons … replies"): a card's Comment opens its thread in a sheet
     *  over the menu, read and answered through the Frame (POST /api/frame/comments/resolve, GET …/threads/:id, POST
     *  …/threads/:id/comments, …/:id/votes → Community's comment threads). What people wrote is text, never markup. A card
     *  Community takes no comments for, or no answer: the post's own page, as before. */
    function cardRef(c) {
        const m = /^f:([a-z][a-z0-9-]{0,39}):([a-z][a-z0-9_-]{0,39}):([A-Za-z0-9._:~-]{1,160})$/.exec(String((c && c.id) || ''));
        return m ? { service: m[1], type: m[2], id: m[3] } : null;
    }
    function commentSheet(c, url, o, onCount) {
        const ref = cardRef(c);
        if (!ref || typeof fetch !== 'function') return false;
        feedStyles();
        const base = `${o.frameBase || FRAME}/comments`;
        const auth = () => (signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {});
        const old = document.querySelector('.ovfd-sheet-wrap'); if (old) old.remove();
        const wrap = h('div', 'ovfd-sheet-wrap');
        const scrim = h('div', 'ovfd-sheet-scrim');
        const sheet = h('section', 'ovfd-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', 'Comments');
        const head = h('div', 'ovfd-sheet-h');
        const title = h('b', 'ovfd-sheet-t', String(c.title || 'Comments').replace(/\s+/g, ' ').slice(0, 140));
        const open = h('a', 'ovfd-sheet-ib'); open.href = url; open.setAttribute('aria-label', 'Open the post'); open.title = 'Open the post'; open.append(glyph('out'));
        const x = h('button', 'ovfd-sheet-ib'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close'; x.append(glyph('x'));
        head.append(title, open, x);
        const list = h('div', 'ovfd-sheet-list'); list.setAttribute('aria-live', 'polite');
        list.append(h('p', 'ovh-note', 'Loading the comments…'));
        const form = h('form', 'ovfd-sheet-f');
        const to = h('p', 'ovfd-sheet-to'); to.hidden = true;
        const box = h('textarea'); box.rows = 1; box.maxLength = 10000; box.setAttribute('aria-label', 'Your reply');
        box.placeholder = signedIn(o) ? 'Write a reply' : 'Sign in to reply'; box.disabled = !signedIn(o);
        const send = h('button', 'ovfd-sheet-send'); send.type = 'submit'; send.setAttribute('aria-label', 'Send'); send.title = 'Send'; send.append(glyph('go')); send.disabled = true;
        const err = h('p', 'ovfd-sheet-err'); err.hidden = true;
        const field = h('div', 'ovfd-sheet-field'); field.append(box, send);
        form.append(to, field, err);
        sheet.append(head, list, form); wrap.append(scrim, sheet); document.body.append(wrap);
        requestAnimationFrame(() => wrap.classList.add('is-in'));
        // The layer manager (OVSurfaces) dismisses its top layer on Escape, in the capture phase and before any listener added
        // later: the sheet joins it, so Escape (and a swipe down) closes the sheet alone, never the menu under it. Its own
        // Escape listener ran second, and a slow machine closed both (macOS CI, 11-14 … 11-17; reproduced at 6x CPU).
        const S = typeof window !== 'undefined' ? window.OVSurfaces : null;
        let shut = false;
        const layer = S && typeof S.sheet === 'function' ? S.sheet({ el: sheet, header: head, body: list, close: () => close(true) }) : null;
        const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
        const close = (fromLayer) => {
            if (shut) return; shut = true;
            document.removeEventListener('keydown', esc, true);
            if (layer) { if (fromLayer !== true) layer.close(); layer.destroy(); }
            wrap.classList.remove('is-in'); wrap.classList.add('is-leaving'); setTimeout(() => wrap.remove(), 200);
        };
        if (layer) layer.open(); else document.addEventListener('keydown', esc, true);
        scrim.addEventListener('click', () => close()); x.addEventListener('click', () => close());
        box.addEventListener('input', () => { send.disabled = !box.value.trim(); box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight, 160)}px`; });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!send.disabled) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); } });
        let thread = null, parent = null, total = 0;
        const replyTo = (m) => { parent = m; to.hidden = false; to.textContent = ''; const name = String(ovAccountLabel(m) || ovAccountLabel(m.author) || 'them').slice(0, 60); to.append(h('span', '', `Replying to ${name}`)); const un = h('button', 'ovfd-sheet-un', 'Cancel'); un.type = 'button'; un.addEventListener('click', () => { parent = null; to.hidden = true; }); to.append(un); box.focus(); };
        function row(m, nested) {
            const li = h('article', `ovfd-cm${nested ? ' is-reply' : ''}`);
            const face = h('span', 'ovfd-cm-face');
            const av = m.author && typeof m.author.avatar_url === 'string' && /^https:\/\//.test(m.author.avatar_url) ? m.author.avatar_url : '';
            const name = String(ovAccountLabel(m) || ovAccountLabel(m.author) || 'Someone').slice(0, 60);
            if (av) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = av; img.onerror = () => { img.remove(); face.textContent = name.charAt(0).toUpperCase(); }; face.append(img); }
            else face.textContent = name.charAt(0).toUpperCase();
            const body = h('div', 'ovfd-cm-b');
            const top = h('div', 'ovfd-cm-top'); top.append(h('b', '', name), h('small', '', ago(m.created_at)));
            const text = h('p', 'ovfd-cm-t', m.deleted ? 'Deleted' : String(m.message || '').slice(0, 10000));
            if (m.deleted) text.classList.add('is-gone');
            const acts = h('div', 'ovfd-cm-acts');
            if (!m.deleted) {
                const like = h('button', `ovfd-cm-a${m.my_vote === 1 ? ' is-on' : ''}`); like.type = 'button';
                const score = Math.max(0, Number(m.upvotes != null ? m.upvotes : m.score) || 0);
                like.append(glyph('heart'), h('span', '', score ? count(score) : 'Like')); like.setAttribute('aria-pressed', String(m.my_vote === 1)); like.setAttribute('aria-label', 'Like');
                like.disabled = !signedIn(o);
                like.addEventListener('click', async () => {
                    const on = like.getAttribute('aria-pressed') !== 'true';
                    like.setAttribute('aria-pressed', String(on)); like.classList.toggle('is-on', on);
                    const n = Math.max(0, (Number(String(like.lastChild.textContent).replace(/\D/g, '')) || 0) + (on ? 1 : -1));
                    like.lastChild.textContent = n ? count(n) : 'Like';
                    try { await fetch(`${base}/${encodeURIComponent(m.id)}/votes`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() }, body: JSON.stringify({ value: on ? 1 : 0 }) }); } catch { /* stays as shown */ }
                });
                acts.append(like);
                if (!nested && signedIn(o)) { const rp = h('button', 'ovfd-cm-a'); rp.type = 'button'; rp.append(glyph('reply'), h('span', '', 'Reply')); rp.addEventListener('click', () => replyTo(m)); acts.append(rp); }
            }
            body.append(top, text, acts);
            li.append(face, body);
            const wrapRow = h('div', 'ovfd-cm-wrap'); wrapRow.__id = m.id; wrapRow.append(li);
            if (Array.isArray(m.replies) && m.replies.length) { const rs = h('div', 'ovfd-cm-replies'); m.replies.forEach((r) => rs.append(row(r, true))); wrapRow.append(rs); }
            return wrapRow;
        }
        const fallback = () => { wrap.remove(); document.removeEventListener('keydown', esc, true); try { location.assign(`${url}#comments`); } catch { /* */ } };
        (async () => {
            try {
                const r = await fetch(`${base}/resolve`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() }, body: JSON.stringify({ ref }) });
                if (!r.ok) return fallback();
                // Network answers { created, thread: { id, … } } (Community's resolve). Read it there: the old read took the
                // id from the top, found none and left for the item's page on every card (the owner's phone, 12-12: the
                // comment button "doesn't work"; the tests' fakes answered a shape Network never sends).
                const got = await r.json();
                thread = got && got.thread && typeof got.thread === 'object' ? got.thread : null;
                if (!thread || !/^cth_/.test(String(thread.id || ''))) return fallback();
                const t = await fetch(`${base}/threads/${encodeURIComponent(thread.id)}?sort=old&limit=50`, { credentials: 'omit', headers: { Accept: 'application/json', ...auth() } });
                if (!t.ok) return fallback();
                const d = await t.json();
                const items = Array.isArray(d.comments) ? d.comments : [];
                total = Number(d.thread && d.thread.comment_count) || items.length;
                list.textContent = '';
                if (!items.length) list.append(h('p', 'ovh-note ovfd-sheet-none', 'No comments yet. Say the first thing.'));
                items.forEach((m) => list.append(row(m)));
                const forum = d.thread && typeof d.thread.forum_url === 'string' && /^\/forum\//.test(d.thread.forum_url) ? `https://openvibe.community${d.thread.forum_url}` : '';
                if (forum) { open.href = forum; open.setAttribute('aria-label', 'Open the forum post'); open.title = 'Open the forum post'; }
                if (signedIn(o)) box.focus({ preventScroll: true });
            } catch { fallback(); }
        })();
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const message = box.value.trim();
            if (!message || !thread) return;
            send.disabled = true; box.disabled = true; err.hidden = true;
            try {
                const r = await fetch(`${base}/threads/${encodeURIComponent(thread.id)}/comments`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...auth() },
                    body: JSON.stringify({ message, ...(parent ? { parent_id: parent.id } : {}) }) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(j.detail || j.error || 'That did not send');
                const none = list.querySelector('.ovfd-sheet-none'); if (none) none.remove();
                const mine = { username: o.user && o.user.username, display_name: (o.user && (ovAccountLabel(o.user))) || 'You', author: o.user ? { avatar_url: o.user.avatar_url } : null, created_at: new Date().toISOString(), my_vote: 0, upvotes: 0, ...j, message: j.message || message };
                if (parent) {
                    const at = [...list.querySelectorAll('.ovfd-cm-wrap')].find((w) => w.__id === parent.id);
                    let rs = at && at.querySelector(':scope > .ovfd-cm-replies');
                    if (at && !rs) { rs = h('div', 'ovfd-cm-replies'); at.append(rs); }
                    (rs || list).append(row(mine, !!rs));
                } else list.append(row(mine));
                box.value = ''; box.style.height = ''; parent = null; to.hidden = true;
                total += 1; if (typeof onCount === 'function') onCount(total);
                list.scrollTop = list.scrollHeight;
            } catch (x2) { err.hidden = false; err.textContent = (x2 && x2.message) || 'That did not send. Try again.'; }
            box.disabled = !signedIn(o); send.disabled = !box.value.trim();
            box.focus();
        });
        return true;
    }
    function actsOf(c, url, o = {}, { talk = true } = {}) {
        const n = c.counts || {};
        const row = h('div', 'ovfd-acts');
        // 12-12 (the owner's phone: "use full width", "move views x comment share here", circling the icons in the corner):
        // one row under the card, views first, then comments, likes and share, each a cell of the row.
        // The views cell is the card's .ovfd-views (0 included, as every card says its views; bumpViews adds the person's
        // own look to its last text), unless the card says who watched it live and nobody viewed it since.
        const seen = Math.max(0, Number(n.views) || 0);
        const live = Math.max(0, Number(n.watchers) || 0);
        if (seen || !live) { const vw = h('span', 'ovfd-act-b is-static ovfd-act-views ovfd-views'); vw.dataset.n = String(seen); vw.append(glyph('eye'), document.createTextNode(count(seen))); vw.setAttribute('aria-label', `${num(seen)} views`); vw.title = `${num(seen)} views`; row.append(vw); }
        // Who watched it live (a stream, its recording): its own cell and face, never a second eye beside the views.
        if (live) { const wt = h('span', 'ovfd-act-b is-static ovfd-act-views'); wt.append(glyph('people'), document.createTextNode(count(live))); wt.setAttribute('aria-label', `${num(live)} watched`); wt.title = `${num(live)} watched it live`; row.append(wt); }
        // 12-12 (the owner's phone on an ended "went live" card: "live chat data + add chat replay"): its chat, from Network's
        // ended-stream analytics, a cell that opens the replay (Network points an ended stream's card at /replay/<id>,
        // where the chat replays beside the recording).
        const chats = Math.max(0, Number(n.chats) || 0);
        if (chats) {
            const ppl = Math.max(0, Number(n.chatters) || 0);
            const words = `${num(chats)} chat message${chats === 1 ? '' : 's'}${ppl ? ` from ${num(ppl)} ${ppl === 1 ? 'person' : 'people'}` : ''}`;
            const ch = h('a', 'ovfd-act-b ovfd-act-chat'); ch.href = url; ch.append(glyph('chat'), document.createTextNode(count(chats)));
            ch.setAttribute('aria-label', `${words}: the chat replay`); ch.title = `${words}: watch it with the chat`; row.append(ch);
        }
        // 12-11 (the owner: "just stick to just the icon and make it more compact in the corner"): an icon with the count
        // beside it, never a word; the card keeps its words for what it is.
        const reply = h('a', 'ovfd-act-b ovfd-reply'); reply.href = `${url}#comments`; reply.append(glyph('reply'), h('span', 'ovfd-act-n', Number(n.comments) > 0 ? count(n.comments) : ''));
        reply.setAttribute('aria-label', Number(n.comments) > 0 ? `${num(n.comments)} comments` : 'Comment'); reply.title = 'Comment';
        reply.addEventListener('click', (e) => {
            if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab, as asked
            if (commentSheet(c, url, o, (total) => { reply.lastChild.textContent = count(total); reply.setAttribute('aria-label', `${num(total)} comments`); })) e.preventDefault();
        });
        if (talk) row.append(reply);
        // 4.456.0: a heart on every card that is one thing (likeButton); a card that is not keeps its likes as a number.
        if (talk && cardRef(c)) row.append(likeButton(c, o));
        else if (Number(n.likes) > 0) { const lk = h('span', 'ovfd-act-b is-static'); lk.append(glyph('heart'), h('span', 'ovfd-act-n', count(n.likes))); lk.setAttribute('aria-label', `${num(n.likes)} likes`); row.append(lk); }
        const sh = h('button', 'ovfd-act-b'); sh.type = 'button'; sh.append(glyph('share'));
        sh.setAttribute('aria-label', 'Share'); sh.title = 'Share';
        sh.addEventListener('click', async () => {
            const data = { title: String(c.title || '').slice(0, 120), url };
            try { if (typeof navigator.share === 'function') { await navigator.share(data); return; } } catch { return; }
            // No share sheet (most computers): the link is copied, and the button says so for a moment.
            let ok = false;
            try { ok = window.OVCompat ? await window.OVCompat.copy(url) : (navigator.clipboard ? (await navigator.clipboard.writeText(url), true) : false); } catch { ok = false; }
            sh.title = ok ? 'Link copied' : 'Copy did not work here'; sh.classList.toggle('is-done', ok);
            setTimeout(() => { sh.title = 'Share'; sh.classList.remove('is-done'); }, 1800);
        });
        row.append(sh);
        return row;
    }
    const SOCIAL = new Set(['post', 'pic', 'clip', 'video', 'meme', 'rundown']);
    // 12-11 (the owner: "the feed also, you should be able to comment on things, like if you can comment on shit on
    // Facebook … interconnected with the openvibe.community and, like, the forum"): every card that is one thing (a news
    // story, a stream, a game, a wiki page, a job, a deal, a blog post) has the reply and share row a post has. Its thread
    // is the item's own (Network opens it for any public item, Network #1337) and, on the forum, a thread on Around
    // OpenVibe (Community #571). 4.456.0: every card has the row (withTalk); a run or the site's numbers have their views
    // and share, and the comments and heart of the thing they show first (withActs).
    function withTalk(el, c, url, o, kind) {
        if (!el) return el;
        // 4.456.0 (the owner: "the community posts need the comment and share and other buttons, like ideally everything in
        // feed has that"): every card has the row now; one that is not one thing (a run, a site's numbers) has its views and
        // share, and its comments and heart go to the thing it shows first (withActs).
        if (!cardRef(c)) return withActs(el, c, url, o);
        // Its views are the row's first cell now (12-12): not said again inside the card.
        if (el.querySelectorAll) el.querySelectorAll('.ovfd-act-views, .ovfd-counts .ovfd-views, .ovfd-counts [aria-label$="watched"]').forEach((v) => { const box = v.parentElement; v.remove(); if (box && box.classList.contains('ovfd-counts') && !box.children.length) box.remove(); });
        const line = el.classList && el.classList.contains('ovfd-act');
        const post = h('article', `ovfd-post ovfd-k-${kind.replace(/[^a-z]/g, '')}${line ? ' is-line' : ''}`);
        post.append(el, actsOf(c, url, o));
        return post;
    }
    /**
     * 4.456.0: the row under a card that is not one thing (a run of deals, a run of posts, the updates, the site's numbers):
     * its views and share, and the comments and heart of the item it shows first, when that item is one thing.
     */
    function withActs(el, c, url, o) {
        if (!el) return el;
        const items = c && c.group && Array.isArray(c.group.items) ? c.group.items : [];
        const focus = items.find((x) => cardRef(x)) || null;
        const target = focus ? { ...focus, counts: { ...(focus.counts || {}), views: Number(c.counts && c.counts.views) || Number(focus.counts && focus.counts.views) || 0 } } : { ...c, id: '' };
        const post = h('article', `ovfd-post ovfd-k-${String(c.kind || 'post').replace(/[^a-z]/g, '')} is-run`);
        if (el.querySelectorAll) el.querySelectorAll(':scope > .ovfd-counts .ovfd-views').forEach((v) => { const box = v.parentElement; v.remove(); if (box && !box.childElementCount) box.remove(); });
        post.append(el, actsOf(target, url, o, { talk: !!focus }));
        return post;
    }
    // The likes a person gave on this page (card id → { on, n }), so a card drawn again (the menu's feed, then the page's)
    // says the same.
    const likedHere = new Map();
    /** A burst of little hearts from a button (4.456.0): Calm moves them less, Off draws none. */
    function burst(btn) {
        if (typeof document === 'undefined') return;
        const motion = document.documentElement.getAttribute('data-ov-motion');
        if (motion === 'off') return;
        btn.classList.remove('is-pop'); void btn.offsetWidth; btn.classList.add('is-pop');
        for (let i = 0; i < 7; i++) {
            const s = h('span', 'ovfd-spark'); s.setAttribute('aria-hidden', 'true');
            s.style.setProperty('--a', `${Math.round(i * (360 / 7) + Math.random() * 20)}deg`);
            s.style.setProperty('--d', `${16 + Math.round(Math.random() * 10)}px`);
            btn.append(s);
            setTimeout(() => s.remove(), 700);
        }
    }
    /**
     * 4.456.0 (the owner: "add a like / rating feature like lots of sites and platforms … for more user interaction and
     * engagement … sdk/api enabled"): a heart that is the item's rating in its own Community thread, beside its comments
     * (the thread's section reaction `item`: 1, or 0 to take it back; GET …/section-reactions gives every count). Signed
     * out it opens the sign-in. The number moves at once and goes back if Community does not take it.
     */
    function likeButton(c, o) {
        const ref = cardRef(c);
        const key = String(c.id || '');
        const kept = likedHere.get(key);
        let on = kept ? kept.on : (c.liked === true || Number(c.counts && c.counts.liked) > 0);
        let total = kept ? kept.n : Math.max(0, Number(c.counts && c.counts.likes) || 0);
        let busy = false;
        const b = h('button', 'ovfd-act-b ovfd-like'); b.type = 'button';
        const n = h('span', 'ovfd-act-n');
        b.append(glyph('heart'), n);
        const paint = () => {
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            n.textContent = total > 0 ? count(total) : '';
            b.setAttribute('aria-label', `${on ? 'Liked' : 'Like'}${total ? `, ${num(total)} ${total === 1 ? 'like' : 'likes'}` : ''}`);
            b.title = on ? 'Liked (press again to take it back)' : 'Like';
        };
        paint();
        b.addEventListener('click', async (e) => {
            e.preventDefault(); e.stopPropagation();
            if (busy || !ref) return;
            if (!signedIn(o)) {
                const login = typeof document !== 'undefined' && document.getElementById('openvibe-login-btn');
                if (login && typeof login.click === 'function') login.click();
                b.title = 'Sign in to like';
                return;
            }
            busy = true;
            const was = { on, total };
            on = !on; total = Math.max(0, total + (on ? 1 : -1)); paint();
            if (on) burst(b);
            const base = `${o.frameBase || FRAME}/comments`;
            const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${o.token}` };
            try {
                const r = await fetch(`${base}/resolve`, { method: 'POST', credentials: 'omit', headers, body: JSON.stringify({ ref }) });
                const body = r.ok ? await r.json() : null;
                const thread = body && (body.thread || body);
                if (!thread || !/^cth_/.test(String(thread.id || ''))) throw new Error('no thread');
                const v = await fetch(`${base}/threads/${encodeURIComponent(thread.id)}/section-reactions`, { method: 'POST', credentials: 'omit', headers,
                    body: JSON.stringify({ section_id: 'item', value: on ? 1 : 0 }) });
                if (!v.ok) throw new Error(String(v.status));
                likedHere.set(key, { on, n: total });
            } catch {
                on = was.on; total = was.total; paint();
                b.title = 'That did not go through: try again';
            } finally { busy = false; }
        });
        return b;
    }
    function feedCard(c, o) {
        const kind = isRundown(c) ? 'rundown' : String(c.kind || 'post');
        const url = safe(c.url);
        if (!url) return null;
        // 4.456.0 (the owner, on an ended "went live" card: "so it doesnt look empty, add earliest thumbnail available from
        // that stream itself, have it update if empty at first"): a stream is a picture card, its first frame when there is
        // one (Network), the site's art until then, tried again as the frame arrives.
        if (ACTS.has(kind) && kind !== 'stream' && !(c.media && safe(c.media.thumb))) return withTalk(activity(c), c, url, o, kind);
        if (kind === 'update' && !(c.media && safe(c.media.thumb))) {
            const a = h('a', 'ovfd-update'); a.href = url;
            const ic = h('span', 'ovh-ic'); ic.append(siteIcon(c.site || 'ov', 20));
            const sm = h('small', ''); joinMeta(sm, [brandOf(c), ago(c.at)]);
            const t = h('span', 'ovfd-update-txt'); t.append(h('b', '', String(c.title || '').slice(0, 160)), sm);
            a.append(ic, t); return withTalk(a, c, url, o, kind);
        }
        const a = h('a', `ovfd-card ovfd-k-${kind.replace(/[^a-z]/g, '')}`); a.href = url;
        if (kind === 'rundown') a.setAttribute('aria-label', `The Rundown: ${String(c.title || '').replace(/^Rundown:\s*/i, '').slice(0, 160)}`);
        const head = h('span', 'ovfd-head');
        const face = h('span', 'ovfd-face');
        const av = personOf(c) && safe(c.actor.avatar);
        // No person behind it (the network's trending pictures, a report): the site's icon, not a "?".
        if (av && /^https:/.test(av)) { const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = av; img.onerror = () => { img.remove(); face.textContent = String((c.actor && c.actor.name) || '?').charAt(0).toUpperCase(); inkFace(face); }; face.append(img); }
        else if (!personOf(c)) { face.classList.add('is-site'); face.append(appFace(c.site || 'ov')); }
        else { face.textContent = String(c.actor.name || '?').charAt(0).toUpperCase(); inkFace(face); }
        const who = h('span', 'ovfd-who');
        const meta = h('small', '');
        if (kind === 'rundown') {
            // 4.223.0 (the owner, 11-12: "the rundown should look visually distinct versus the live feeds"): its own face and
            // name, whom it is about, and its picture marked as the Rundown's.
            face.textContent = ''; face.className = 'ovfd-face is-rundown'; face.style.color = ''; face.append(glyph('page'));
            // feed.item@1 (Contracts 0.415.0): `subject` is a person's id, so whom it is about is its actor's name.
            const about = (c.subject && typeof c.subject === 'object' && c.subject.name ? String(c.subject.name) : '') || (c.actor && c.actor.name && !/^system$/i.test(String(c.actor.name)) ? String(c.actor.name) : '')
                || (/^Rundown:\s*([^:]{1,40}?)\s*(?:prep|:)/i.exec(String(c.title || '')) || [])[1] || '';
            who.append(h('b', '', 'The Rundown'));
            joinMeta(meta, [brandOf({ url: 'https://openvibe.live/rundown', site: 'live' }), about ? `about ${about}` : 'from today’s streams', when(c.at)]);
            a.classList.add('ovfd-k-rundown');
        } else if (personOf(c)) {
            const p = personOf(c);
            who.append(nameOf(c, p, o));
            joinMeta(meta, [brandOf(c), when(c.at)]);
        } else {
            // Nobody behind it (a site's own card, or a picture whose author the feed does not know yet): the site's name,
            // then what it is and when, never "Community · Community".
            who.append(h('b', '', String(c.label && !/^system$/i.test(String(c.label)) ? c.label : c.site_name || '').slice(0, 60)));
            // A report says its sentence beside its number (statOf); a member card says it here.
            const what0 = kind === 'member' ? String(c.text || '').slice(0, 60) : kind === 'report' ? '' : KIND_WORD[kind] || '';
            // 4.261.0 (the owner, 11-15, circling "Deals · Deals · 57 min ago"): the kind's word only when it adds something.
            const named = String(c.label && !/^system$/i.test(String(c.label)) ? c.label : c.site_name || '').trim().toLowerCase();
            const what = what0 && what0.toLowerCase() === named ? '' : what0;
            // 12-12 (the owner circling "Community / OpenVibe.Community · Post · 10 h ago"): the bold name is the site's,
            // so the line under it says what and when, not the site again. 4.456.0: that name is the site's brand.
            const siteNamed = named && named === String(c.site_name || '').trim().toLowerCase();
            if (siteNamed) { const bt = brandOf(c, { mark: false }); bt.classList.add('ovfd-brand-title'); who.replaceChildren(bt); }
            joinMeta(meta, [siteNamed ? '' : brandOf(c, { mark: false }), what, when(c.at)]);
            // The site's live line ("79 new deals today") lands here once the feed has it (siteLines, plan §AB.46).
            if (SITE_ID.test(String(c.site || ''))) meta.setAttribute('data-ovfd-site', String(c.site));
        }
        who.append(meta);
        head.append(face, who);
        // LIVE sits on the picture (12-11, the owner on a phone, "terrible design": in the head it squeezed the name and its
        // line until "@alex · openvibe.live · 2 min ago" broke into three columns); with no picture, after the name.
        let liveChip = null;
        if (kind === 'live' && c.live_now) { a.classList.add('is-on'); liveChip = h('span', 'ovfd-livechip', 'LIVE'); }
        a.append(head);
        const media = c.media || {};
        const thumb = safe(media.thumb);
        const reel = reelOf(c, a);
        if (reel) a.append(reel.reel);
        else if (thumb && /^https:/.test(thumb)) {
            const box = h('span', 'ovfd-media');
            const r = Number(media.ratio) > 0 ? Math.max(0.8, Math.min(1.91, Number(media.ratio))) : (kind === 'pic' || kind === 'meme' ? 1 : 16 / 9);
            box.style.aspectRatio = String(r);
            const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = thumb; box.append(img);
            // A picture that does not load leaves no empty frame (11-14, the owner: "broken images").
            img.onerror = () => {
                if (!['clip', 'video', 'live', 'stream'].includes(kind)) { box.classList.add('is-broken'); return; }
                box.classList.add('is-empty'); mediaArt(box, c.site);
                // A stream's first frame may not be there yet: asked again a few times, and drawn when it comes.
                const tries = Number(img.dataset.tries || 0);
                if ((kind === 'stream' || kind === 'live') && tries < 3) {
                    setTimeout(() => { if (!img.isConnected) return; img.dataset.tries = String(tries + 1); img.src = `${thumb}${thumb.includes('?') ? '&' : '?'}try=${tries + 1}`; }, 40000 * (tries + 1));
                }
            };
            img.onload = () => { if (!box.classList.contains('is-empty')) return; box.classList.remove('is-empty', 'is-art'); const art = box.querySelector('.ovfd-art'); if (art) art.remove(); };
            const len = media.length || c.duration_s;
            if (len) box.append(h('span', 'ovfd-len', lenOf(len)));
            if (kind === 'rundown') { const rib = h('span', 'ovfd-ribbon'); rib.append(glyph('page'), document.createTextNode('Rundown')); box.append(rib); }
            if (kind === 'live' && c.counts && c.counts.viewers) box.append(h('span', 'ovfd-len ovfd-viewers', `${count(c.counts.viewers)} watching`));
            if (kind === 'stream' && /\/replay\//.test(url)) box.append(h('span', 'ovfd-len ovfd-ended', 'Replay'));
            a.append(box);
            if (kind === 'clip' || kind === 'video' || kind === 'live') watchPreview(box, c);
        } else if ((kind === 'live' && c.live_now) || kind === 'stream') {
            const box = h('span', 'ovfd-media is-empty'); box.style.aspectRatio = String(16 / 9);
            mediaArt(box, c.site || 'live');
            if (c.counts && c.counts.viewers) box.append(h('span', 'ovfd-len ovfd-viewers', `${count(c.counts.viewers)} watching`));
            a.append(box);
        }
        if (liveChip) {
            const box = Array.prototype.find.call(a.children, (x) => x.classList && x.classList.contains('ovfd-media'));
            const line = who.querySelector('.ovfd-nameline');
            if (box) { liveChip.classList.add('is-over'); box.append(liveChip); } else if (line) line.append(liveChip); else head.append(liveChip);
        }
        let title = String(c.title || '');
        if (kind === 'post' && /^Status:\s*/.test(title) && c.text && String(c.text).startsWith(title.replace(/^Status:\s*/, '').replace(/…$/, '').slice(0, 40))) title = '';
        if (kind === 'live' || kind === 'stream') title = title.replace(/^.{1,60}? went live:?\s*/i, '') || title;
        if (kind === 'rundown') title = title.replace(/^Rundown:\s*/i, '') || title;
        if (title) a.append(h('b', 'ovfd-title', title.slice(0, 200)));
        if (reel && reel.same && reel.same !== title) a.append(h('small', 'ovfd-reel-same', reel.same.slice(0, 120)));
        if (kind === 'report') { const st = statOf(c); if (st) a.append(st); }
        // A card without a person says its text in the line under its name already (not twice).
        const textInMeta = !personOf(c) && kind === 'member' && !!c.text;
        // An update (a blog post) says its opening lines under its picture too (12-11, the owner: "the blog ones should
        // have the image … and formatting where it shows … the first section").
        if (c.text && (kind === 'post' || kind === 'update' || !thumb) && kind !== 'report' && !textInMeta) a.append(h('p', `ovfd-text${kind === 'update' ? ' is-lede' : ''}`, String(c.text).slice(0, 500)));
        const many = reel ? null : groupList(c);
        if (many) a.append(many);
        // A run of deals says its count in its own link ("See all 37 deals"), not again under it.
        const people = many && kind === 'deal' ? null : peopleOf(kind, c);
        const counts = countsRow(c.counts);
        if (SOCIAL.has(kind)) {
            // 4.241.0: a post reads like a post: the card, then reply, likes and share under it (outside its link).
            if (people) { const row = h('span', 'ovfd-counts'); row.append(people); a.append(row); }
            // Views and who watched live are cells of the row under the card (12-12), not a line inside it.
            const post = h('article', `ovfd-post ovfd-k-${kind.replace(/[^a-z]/g, '')}`);
            post.append(a, actsOf(c, url, o));
            return post;
        }
        // A run of deals says its views once, over its rows (4.261.0); the count row would say the same again.
        if (many && kind === 'deal' && many.querySelector('.ovfd-group-sum')) return withActs(a, c, url, o);
        if (people || counts) { const row = counts || h('span', 'ovfd-counts'); if (people) row.prepend(people); a.append(row); }
        return many ? withActs(a, c, url, o) : withTalk(a, c, url, o, kind);
    }
    /** 4.226.0, the one feed's new kinds (feed.item@1). A report is its number, large, with which way it moved. */
    function statOf(c) {
        const n = c.counts && Number(c.counts.people);
        const t = c.trend && typeof c.trend === 'object' ? c.trend : null;
        if (!Number.isFinite(n) && !t && !(c.stat && typeof c.stat === 'object')) return null;
        const box = h('span', 'ovfd-stat');
        if (Number.isFinite(n)) box.append(h('b', 'ovfd-stat-n', num(n)));
        // feed.item@1 1.2.0 stat.at: when it happened, in the reader's time (the words no longer carry "01:10 UTC").
        const st = c.stat && typeof c.stat === 'object' ? c.stat : null;
        const at = st && Date.parse(String(st.at || ''));
        if (c.text || at) box.append(h('small', 'ovfd-stat-l', [String(c.text || '').slice(0, 120), at ? `at ${tf(at, 'time')}` : ''].filter(Boolean).join(', ')));
        if (t && ['up', 'down', 'flat'].includes(t.direction)) {
            const pct = Number.isFinite(Number(t.pct)) ? `${Math.round(Number(t.pct))}%` : '';
            const was = Number.isFinite(Number(t.previous)) ? `was ${num(Number(t.previous))}` : '';
            const pill = h('span', `ovfd-trend is-${t.direction}`, [t.direction === 'up' ? '▲' : t.direction === 'down' ? '▼' : '=', pct].filter(Boolean).join(' '));
            pill.setAttribute('aria-label', `${t.direction === 'flat' ? 'about the same' : `${t.direction} ${pct}`}${was ? `, ${was}` : ''}`);
            box.append(pill);
            if (was) box.append(h('small', 'ovfd-stat-was', was));
        }
        // Today's side numbers (stat.facts; the owner, 11-14: "add total users per day or other cool metrics").
        const facts = st && Array.isArray(st.facts) ? st.facts.filter((x) => x && Number.isFinite(Number(x.n)) && x.label).slice(0, 6) : [];
        if (facts.length) {
            const row = h('span', 'ovfd-facts');
            facts.forEach((x) => { const f = h('span', 'ovfd-fact'); f.append(h('b', '', num(Number(x.n))), document.createTextNode(` ${String(x.label).slice(0, 40)}`)); row.append(f); });
            box.append(row);
        }
        return box;
    }
    /**
     * 4.438.0 (the owner, on "Alex posted 2 videos": "compacter"): a run of videos, clips or pictures is its pictures, two
     * a row (three for three), each with its length, instead of the first one large and then every one again as a row
     * under it. Titles all the same ("Recording: Cat" twice) are said once, under the card's title. Pointing at a picture
     * points the card's link at it, so each opens its own page (a middle click and Copy link too).
     */
    function reelOf(c, a) {
        if (!['video', 'clip', 'pic', 'meme'].includes(String(c.kind || ''))) return null;
        const g = c.group && Array.isArray(c.group.items) ? c.group.items : [];
        const pic = (x) => { const th = x && x.media && safe(x.media.thumb); return th && /^https:/.test(th) ? th : ''; };
        const shown = g.filter((x) => pic(x)).slice(0, 4);
        if (shown.length < 2) return null;
        const reel = h('span', `ovfd-reel is-n${shown.length}`);
        const titles = new Set(shown.map((x) => String(x.title || '').trim()));
        const same = titles.size === 1 ? [...titles][0] : '';
        const home = a.href;
        const more = Math.max(0, (Number(c.group.count) || g.length) - shown.length);
        shown.forEach((x, i) => {
            const tile = h('span', 'ovfd-reel-i'); tile.style.setProperty('--i', String(i));
            const box = h('span', 'ovfd-reel-pic');
            const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = pic(x); box.append(img);
            img.onerror = () => { img.remove(); box.classList.add('is-empty'); mediaArt(box, c.site); };
            const len = x.media && x.media.length;
            if (len) box.append(h('span', 'ovfd-len', lenOf(len)));
            if (more > 0 && i === shown.length - 1) box.append(h('span', 'ovfd-reel-more', `+${num(more)}`));
            tile.append(box);
            if (!same && x.title) tile.append(h('span', 'ovfd-reel-t', String(x.title).slice(0, 120)));
            const url = safe(x.url);
            if (url) {
                const point = () => { a.href = url; };
                tile.addEventListener('pointerenter', point);
                tile.addEventListener('pointerdown', point);
                tile.addEventListener('pointerleave', () => { a.href = home; });
            }
            reel.append(tile);
        });
        return { reel, same };
    }
    /** A folded run of the same kind (new jobs, new deals): its first three, each to its own page. */
    function groupList(c) {
        const g = c.group && Array.isArray(c.group.items) ? c.group.items : [];
        if (g.length < 2) return null;
        const list = h('span', 'ovfd-group');
        const pic = (x) => { const th = x && x.media && safe(x.media.thumb); return th && /^https:/.test(th) ? th : ''; };
        const anyPic = g.slice(0, 3).some((x) => !!pic(x));
        const money = (p) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency }).format(Number(p.amount)); } catch { return `${Number(p.amount).toFixed(2)} ${p.currency}`; } };
        const isDeal = c.kind === 'deal';
        if (isDeal) list.classList.add('is-deals');
        // 4.261.0 (the owner, 11-15: "improve … redo … views … total views"): the run says how many saw it in all (the
        // feed's group.views when Network sends it, feed.item@1 1.3.0, else the card's own views), each row its own views.
        const viewsOf = (x) => (x && Number.isFinite(Number(x.views)) ? Math.max(0, Number(x.views)) : null);
        const total = Number.isFinite(Number(c.group.views)) ? Math.max(0, Number(c.group.views)) : g.some((x) => viewsOf(x) != null) ? g.reduce((n, x) => n + (viewsOf(x) || 0), 0) : null;
        if (isDeal && total != null) {
            const sum = h('span', 'ovfd-group-sum');
            sum.setAttribute('aria-label', `${num(total)} views across ${num(Number(c.group.count))} deals`);
            sum.append(glyph('eye'), h('b', '', count(total)), document.createTextNode(` views across ${num(Number(c.group.count))} deals`));
            list.append(sum);
        }
        g.slice(0, isDeal ? 4 : 3).forEach((x, i) => {
            const row = h('span', 'ovfd-group-i');
            row.style.setProperty('--i', String(i));
            const th = pic(x);
            // Rows line up: where one has a picture, the others hold its place (a deal's: its store's first letter).
            if (th) {
                const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = th; row.append(img);
                img.onerror = () => { const ph = h('i', `ovfd-group-ph${isDeal ? ' is-deal' : ''}`); ph.append(isDeal ? glyph('tag') : siteIcon(c.site || 'ov', 20)); img.classList.add('is-broken'); img.before(ph); };
            }
            else if (isDeal) { const ph = h('i', 'ovfd-group-ph is-deal'); ph.append(glyph('tag')); row.append(ph); }
            else if (anyPic) { const ph = h('i', 'ovfd-group-ph'); ph.append(siteIcon(c.site || 'ov', 20)); row.append(ph); }
            const t = h('span', 'ovfd-group-t'); t.append(h('span', 'ovfd-group-n', String(x.title || '').replace(/\s+[—-]\s+[^—-]{2,40}$/, '').slice(0, 120)));
            if (isDeal) {
                const line = h('span', 'ovfd-price');
                const p = x.price && Number.isFinite(Number(x.price.amount)) && /^[A-Z]{3}$/.test(String(x.price.currency || '')) ? x.price : null;
                if (p) line.append(h('b', '', Number(p.amount) === 0 ? 'Free' : money(p)));
                if (p && Number(x.was) > Number(p.amount)) { line.append(h('s', '', money({ amount: x.was, currency: p.currency }))); line.append(h('em', '', `-${Math.round((1 - Number(p.amount) / Number(x.was)) * 100)}%`)); }
                const store = x.store || (/\s[—-]\s([^—-]{2,40})$/.exec(String(x.title || '')) || [])[1];
                if (store) line.append(h('small', '', String(store).slice(0, 40)));
                const seen = viewsOf(x);
                if (seen != null) { const vv = h('small', 'ovfd-row-views'); vv.setAttribute('aria-label', `${num(seen)} views`); vv.append(glyph('eye'), document.createTextNode(count(seen))); line.append(vv); }
                if (line.childNodes.length) t.append(line);
            }
            row.append(t);
            list.append(row);
        });
        const more = Number(c.group.count) - Math.min(c.kind === 'deal' ? 4 : 3, g.length);
        if (more > 0) list.append(h('small', 'ovfd-group-more', `and ${num(more)} more`));
        if (more > 0 && isDeal) { list.lastChild.textContent = `See all ${num(Number(c.group.count))} deals`; list.lastChild.append(glyph('go')); }
        return list;
    }
    /** What `counts.people` means for a kind: jobs, voters, people online; nothing where it means nothing. */
    function peopleOf(kind, c) {
        const n = c.counts && Number(c.counts.people);
        if (!Number.isFinite(n) || n <= 0 || kind === 'report') return null;
        // 4.438.0 (the owner, of "2 people": "improve the labeling, like 2 people what?"): a video, clip or stream says watched.
        const word = kind === 'work' ? (n === 1 ? 'job' : 'jobs') : kind === 'poll' ? 'voted' : kind === 'deal' ? (n === 1 ? 'deal' : 'deals') : kind === 'member' ? 'joined'
            : /^(video|clip|live|stream)$/.test(kind) ? 'watched' : 'people';
        const sp = h('span', ''); sp.setAttribute('aria-label', `${num(n)} ${word}`); sp.title = `${num(n)} ${word}`;
        sp.append(glyph(kind === 'work' ? 'briefcase' : kind === 'poll' ? 'check' : 'user'), document.createTextNode(`${count(n)} ${word}`));
        return sp;
    }
    /**
     * Several streams that went live (and are not live now), as one card: one face and one chip per person, then each
     * chip to their channel. A person who went live again and again is one chip, "Adeept · 4 times · 3 watched" (the owner,
     * 11-30: a robot restarted four times drew "alex, alex and 6 more went live" over eight chips, each go-live and each
     * "N people watched" card its own). The chip says the titles once, the times, and the most who watched at once.
     */
    /**
     * A run of a site's updates (12-12, the owner circling eight "Every site, 4.4xx.0: …" cards: "improve to be less spam
     * somehow, consolidate"): one card that says how many and from where, a row each (its version a chip, its words, its
     * views), the first four shown and the rest a tap away. Each row opens its own update.
     */
    /**
     * 4.456.0 (the owner: "a better grid layout", "fill up the available space"): cards that pack like bricks. As many
     * columns as the list's width takes (each at least `min` px), every card spanning the 4 px grid rows its height needs
     * (measured, and again when it changes: a picture arriving, a card opening), so a short card leaves no hole under it
     * and the cards read left to right, newest first. Without ResizeObserver the list stays one column.
     */
    function masonry(list, min) {
        if (typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
        list.classList.add('is-masonry');
        list.style.setProperty('--ovfd-col', `${Math.max(160, Math.min(520, min))}px`);
        const GAP = 14, ROW = 4;
        const fit = (card) => {
            if (!card.isConnected) return;
            if (card.classList.contains('ovfd-day') || card.classList.contains('ovfd-section')) { card.style.gridRowEnd = ''; return; }
            const hgt = card.getBoundingClientRect().height;
            card.style.gridRowEnd = `span ${Math.max(1, Math.ceil((hgt + GAP) / ROW))}`;
        };
        const ro = new ResizeObserver((entries) => entries.forEach((e) => fit(e.target)));
        const watchAll = () => Array.prototype.forEach.call(list.children, (card) => { if (!card.__ovfdFit) { card.__ovfdFit = true; ro.observe(card); fit(card); } });
        new MutationObserver(watchAll).observe(list, { childList: true });
        watchAll();
    }
    function updatesCard(items) {
        const first = items[0];
        const box = h('div', 'ovfd-card ovfd-updates');
        const head = h('div', 'ovfd-head');
        const face = h('span', 'ovfd-face is-site'); face.append(appFace(first.site || 'ov'));
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', `${items.length} updates`));
        const meta = h('small', ''); joinMeta(meta, [brandOf(first, { mark: false }), when(first.at)]);
        who.append(meta); head.append(face, who); box.append(head);
        const ol = h('ol', 'ovfd-ups');
        items.forEach((x, i) => {
            const li = h('li', i >= 4 ? 'is-more' : '');
            const a = h('a', 'ovfd-up'); a.href = safe(x.url);
            const t = String(x.title || '').replace(/\s+/g, ' ').trim();
            const m = /^(.{0,40}?),?\s*v?(\d+\.\d+\.\d+):\s*(.+)$/.exec(t);
            if (m) a.append(h('span', 'ovfd-up-v', m[2]));
            // 4.423.0 (the owner's shot of this card: "one missing", "improve"): each row says when it landed under its
            // title, and every row has its count in one column (a release minutes old had none, so the column broke);
            // one under a day old with no views yet says New.
            const words = h('span', 'ovfd-up-w');
            words.append(h('span', 'ovfd-up-t', (m ? m[3] : t).slice(0, 160)));
            const at = when(x.at);
            if (at) words.append(h('small', 'ovfd-up-at', at));
            a.append(words);
            const v = Number(x.counts && x.counts.views) || 0;
            const young = Date.now() - Date.parse(String(x.at || '')) < 86400000;
            const sv = h('span', `ovfd-up-n${!v && young ? ' is-new' : ''}`);
            if (!v && young) sv.textContent = 'New';
            else { sv.append(glyph('eye'), document.createTextNode(count(v))); sv.setAttribute('aria-label', `${num(v)} views`); }
            a.append(sv);
            li.append(a); ol.append(li);
        });
        box.append(ol);
        if (items.length > 4) {
            const more = h('button', 'ovfd-ups-more', `Show ${items.length - 4} more`); more.type = 'button';
            more.addEventListener('click', () => { box.classList.add('is-open'); more.remove(); });
            box.append(more);
        }
        return box;
    }
    function livesCard(items) {
        const box = h('div', 'ovfd-card ovfd-lives');
        const head = h('div', 'ovfd-head');
        const faces = h('span', 'ovfd-faces');
        const nameOf = (x) => String((x.actor && x.actor.name) || '').slice(0, 40);
        const people = new Map();
        for (const x of items) {
            const name = nameOf(x);
            const key = name.toLowerCase() || safe(x.url);
            let p = people.get(key);
            if (!p) { p = { name, first: x, url: '', lives: 0, ended: 0, watched: 0, chats: 0, titles: [] }; people.set(key, p); }
            // 12-12 ("live chat data"): an ended stream's chat, from Network's analytics, summed over the person's streams.
            const said = Number(x.counts && x.counts.chats); if (Number.isFinite(said) && said > 0) p.chats += said;
            if (x.kind === 'live') {
                p.lives++;
                if (!p.url) p.url = safe(x.url);
                const t = String(x.title || '').replace(/^.*?went live:\s*/i, '').replace(/^.*?went live$/i, '').trim().slice(0, 60);
                if (t && !p.titles.includes(t)) p.titles.push(t);
            } else {
                p.ended++;
                const w = Number((x.counts && (x.counts.watchers || x.counts.people)) || (/^([\d,]+)\s+(?:people|person)\s+watched/i.exec(String(x.title || '')) || [])[1]?.replace(/,/g, ''));
                if (Number.isFinite(w) && w > p.watched) p.watched = w;
            }
        }
        const list = [...people.values()];
        list.slice(0, 4).forEach((p) => {
            const f = h('span', 'ovfd-face');
            const x = p.first;
            const av = x.actor && safe(x.actor.avatar);
            if (av && /^https:/.test(av)) faceImg(f, av, p.name); else { f.textContent = String(p.name || '?').charAt(0).toUpperCase(); inkFace(f); }
            faces.append(f);
        });
        const names = list.map((p) => p.name).filter(Boolean);
        const times = (n) => (n === 2 ? 'twice' : `${n} times`);
        const sessions = (p) => Math.max(p.lives, p.ended, 1);
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', names.length === 1
            ? `${names[0]} went live${sessions(list[0]) > 1 ? ` ${times(sessions(list[0]))}` : ''}`
            : names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more went live` : `${names.join(' and ')} went live`));
        // 4.456.0: the site's brand, not a tiny icon; when, from the first to the last of them.
        const meta = h('small');
        joinMeta(meta, [brandOf({ url: 'https://openvibe.live/', site: 'live' }), ...[when(items[items.length - 1].at), items.length > 1 ? when(items[0].at) : ''].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i)]);
        who.append(meta);
        head.append(faces, who);
        const row = h('div', 'ovfd-lives-row');
        list.forEach((p) => {
            const l = h('a', 'ovfd-pill'); l.href = p.url || safe(p.first.url);
            l.append(h('b', '', p.name));
            const bits = [p.titles.slice(0, 2).join(', ')];
            if (sessions(p) > 1 && names.length > 1) bits.push(times(sessions(p)));
            if (p.watched > 0) bits.push(`${count(p.watched)} watched`);
            if (p.chats > 0) bits.push(`${count(p.chats)} chat${p.chats === 1 ? '' : 's'}`);
            const words = bits.filter(Boolean).join(' · ');
            if (words) l.append(h('span', '', words));
            row.append(l);
        });
        // 4.456.0 (the owner, on these runs: "so it doesnt look empty"): their pictures (each stream's first frame), the
        // site's art where a stream has none yet, two or three a row.
        const pics = items.map((x) => { const t = x.media && safe(x.media.thumb); return t && /^https:/.test(t) ? { t, url: safe(x.url) } : null; }).filter(Boolean).slice(0, 3);
        const strip = h('span', `ovfd-reel ovfd-lives-pics${pics.length === 3 ? ' is-n3' : pics.length < 2 ? ' is-n1' : ''}`);
        (pics.length ? pics : [null]).forEach((p) => {
            const cell = h('span', 'ovfd-media'); cell.style.aspectRatio = pics.length ? String(16 / 9) : '2.6';
            if (p) {
                const img = h('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = p.t;
                img.onerror = () => { cell.classList.add('is-empty'); mediaArt(cell, 'live'); };
                cell.append(img);
            } else { cell.classList.add('is-empty'); mediaArt(cell, 'live'); }
            strip.append(cell);
        });
        box.append(head, strip, row);
        return box;
    }
    /**
     * One page, in order (4.334.0): { live, rest }. live: what is live now (first page only; it leads). rest: newest
     * first; a card with no time of its own keeps the place of the card before it. The network's numbers of one day (Report's
     * cards, nobody behind them) become one entry { ovfdPulse: [...] }; the same thing done by several people on one day
     * (kind, site and the words without the name) one entry { ovfdSame: [...] }, at the newest one's place.
     */
    function arrangeFeed(items, { first = true, kind = '' } = {}) {
        const live = [];
        const timed = [];
        let lastT = Infinity;
        items.forEach((x, i) => {
            if (first && x.kind === 'live' && x.live_now === true) { live.push(x); return; }
            const t = Date.parse(String(x.at || ''));
            const at = Number.isFinite(t) ? t : lastT;
            if (Number.isFinite(t)) lastT = t;
            timed.push({ x, at, i });
        });
        timed.sort((a, b) => (b.at - a.at) || (a.i - b.i));
        const dayOf = (t) => (Number.isFinite(t) ? new Date(t).toDateString() : '');
        const nobody = (x) => !(x.actor && x.actor.name && !/^system$/i.test(String(x.actor.name)));
        const sameWords = (x) => String(x.title || '').replace(new RegExp(String((x.actor && x.actor.name) || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/\s+/g, ' ').trim().toLowerCase();
        const rest = [];
        const pulses = new Map();
        const sames = new Map();
        for (const { x, at } of timed) {
            if (!kind && x.kind === 'report' && nobody(x) && !(x.media && safe(x.media.thumb))) {
                const k = dayOf(at);
                if (pulses.has(k)) { pulses.get(k).ovfdPulse.push(x); continue; }
                const e = { ovfdPulse: [x] }; pulses.set(k, e); rest.push(e); continue;
            }
            if (!nobody(x) && ['game', 'quest', 'member', 'follow', 'avatar', 'banner'].includes(String(x.kind)) && !x.group) {
                const k = `${dayOf(at)}|${x.kind}|${x.site}|${sameWords(x)}`;
                const e = sames.get(k);
                if (e && !e.ovfdSame.some((y) => y.actor && x.actor && y.actor.name === x.actor.name)) { e.ovfdSame.push(x); continue; }
                if (!e) { const n = { ovfdSame: [x] }; sames.set(k, n); rest.push(n); continue; }
            }
            rest.push(x);
        }
        // A pulse of one is its own card; a "same" of one is the card it was.
        return { live, rest: rest.map((e) => (e.ovfdPulse && e.ovfdPulse.length < 2 ? e.ovfdPulse[0] : e.ovfdSame && e.ovfdSame.length < 2 ? e.ovfdSame[0] : e)) };
    }
    /** A quiet line like the day's, naming a part of the feed (Live now). */
    function sectionLine(label, tone) {
        const line = h('div', `ovfd-day ovfd-sec is-${tone}`); line.setAttribute('role', 'separator');
        if (tone === 'live') line.append(h('i', 'ovfd-sec-dot'));
        line.append(h('span', '', label));
        return line;
    }
    /**
     * One tile of the numbers card (12-11, the owner: "so which is it, 8 or 29 … what the hell is this even representing"):
     * a Report title "Heading: number words" gives the heading over the number ("Most at once today", "Online now"), the
     * number (the card's own count, else the first number in its words) and the words after it. The heading was dropped,
     * so "29 people online at once" (today's peak) and "8 people on 6 sites" (now) read as two answers to one question.
     */
    function pulseTile(c, fmt) {
        const n = c.counts && Number(c.counts.people);
        const title = String(c.title || '');
        const hm = /^([^:]{2,32}):\s*(.*)$/.exec(title);
        const heading = hm ? hm[1].trim() : '';
        const rest = hm ? hm[2] : title;
        const m = /(\d[\d,.]*\s*[%×]?)/.exec(rest);
        const own = Number.isFinite(n) && n > 0;
        const big = own ? fmt(n) : m ? m[1].trim() : '';
        // The count's own digits leave the words; another number in them (2.4× its views) stays.
        const same = m && (!own || m[1].replace(/[^\d]/g, '') === String(Math.round(n)));
        const words = (same ? rest.replace(m[1], '') : rest).replace(/\s+/g, ' ').replace(/^[\s,·-]+/, '').trim();
        return { heading, big, words: (words || String(c.text || '')).slice(0, 80) };
    }
    /** The network's numbers of one day as one card (4.334.0; four Report cards in a row were a third of the first page). */
    function pulseCard(items, o) {
        const top = items[0];
        const a = h('a', 'ovfd-card ovfd-pulse'); a.href = safe(top.url) || 'https://openvibe.report';
        const head = h('span', 'ovfd-head');
        const face = h('span', 'ovfd-face is-site'); face.append(appFace(top.site || 'report'));
        const who = h('span', 'ovfd-who'); who.append(h('b', '', 'OpenVibe right now'));
        const meta = h('small', ''); joinMeta(meta, [brandOf({ url: 'https://openvibe.report/', site: 'report' }, { mark: false }), when(top.at)]);
        who.append(meta); head.append(face, who); a.append(head);
        const grid = h('span', 'ovfd-pulse-grid');
        items.slice(0, 8).forEach((c, i) => {
            const cell = h('span', 'ovfd-pulse-c'); cell.style.setProperty('--i', String(i));
            const tile = pulseTile(c, num);
            if (tile.heading) cell.append(h('small', 'ovfd-pulse-h', tile.heading));
            if (tile.big) cell.append(h('b', 'ovfd-pulse-n', tile.big));
            const t = c.trend && typeof c.trend === 'object' ? c.trend : null;
            const pill = t && ['up', 'down'].includes(t.direction) && Number.isFinite(Number(t.pct));
            // 4.412.0 (Codex's phone walk, UI note 566: "59 sites open · 597 accounts · +137% on th…" cut off, and the
            // +137% was the pill under it): with a pill, the line leaves out its percentage clause; it takes three lines,
            // and the whole sentence is the cell's tooltip.
            const line = pill ? tile.words.split(' · ').filter((part) => !/^[+\-−]?\d+(?:\.\d+)?%/.test(part.trim())).join(' · ') : tile.words;
            cell.append(h('small', 'ovfd-pulse-l', line || tile.words));
            if (c.text) cell.title = String(c.text).slice(0, 200);
            if (pill) cell.append(h('span', `ovfd-trend is-${t.direction}`, `${t.direction === 'up' ? '▲' : '▼'} ${Math.round(Number(t.pct))}%`));
            grid.append(cell);
        });
        a.append(grid);
        return a;
    }
    /** The same thing done by several people on one day, as one card of their faces (4.334.0: "Unlocked First Visit in
     *  Scraplandia", once per person, was half a screen). Each name goes to its own card's page. */
    function sameCard(items, o) {
        const top = items[0];
        const box = h('div', 'ovfd-card ovfd-lives ovfd-same');
        const head = h('div', 'ovfd-head');
        const faces = h('span', 'ovfd-faces');
        items.slice(0, 4).forEach((x) => {
            const f = h('span', 'ovfd-face');
            const av = x.actor && safe(x.actor.avatar);
            if (av && /^https:/.test(av)) faceImg(f, av, x.actor && x.actor.name); else { f.textContent = String((x.actor && x.actor.name) || '?').charAt(0).toUpperCase(); inkFace(f); }
            faces.append(f);
        });
        const names = items.map((x) => String((x.actor && x.actor.name) || '').slice(0, 40)).filter(Boolean);
        const said = String(top.title || '').replace(String((top.actor && top.actor.name) || ''), '').replace(/^\s*[:·-]?\s*/, '').trim();
        const who = h('span', 'ovfd-who');
        who.append(h('b', '', names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ')));
        const meta = h('small'); joinMeta(meta, [brandOf(top), when(top.at)]);
        who.append(meta); head.append(faces, who);
        const what = h('a', 'ovfd-same-what'); what.href = safe(top.url) || '#';
        what.append(h('b', '', said.slice(0, 120) || String(top.title || '').slice(0, 120)));
        if (top.text) what.append(h('span', '', String(top.text).slice(0, 120)));
        const row = h('div', 'ovfd-lives-row');
        items.forEach((x) => { const l = h('a', 'ovfd-pill'); l.href = safe(x.url) || '#'; l.append(h('b', '', String((x.actor && x.actor.name) || '').slice(0, 40))); row.append(l); });
        box.append(head, what, row);
        return box;
    }
    function dayLine(t) {
        const d = new Date(t); const now = new Date();
        const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
        const diff = Math.round((start(now) - start(d)) / 86400000);
        const label = diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? d.toLocaleDateString('en-US', { weekday: 'long' })
            : d.toLocaleDateString('en-US', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
        const line = h('div', 'ovfd-day'); line.setAttribute('role', 'separator'); line.append(h('span', '', label));
        return line;
    }
    /**
     * Each site's live line (4.252.0, plan §AB.46; the owner: "needs more metrics"): Network's GET /api/frame/feed/sites
     * ({ sites: { deals: { line: '79 new deals today', url }, live: { line: '3 live now', url } } }), read once per page
     * and kept five minutes; a site's own card (no person behind it) says it under its name. No answer: no line.
     */
    const SITE_ID = /^[a-z][a-z0-9-]{0,30}$/;
    let siteLinesAsk = null;
    function siteLines(o) {
        if (siteLinesAsk) return siteLinesAsk;
        const fb = String(o.frameBase || '');
        const url = `${/^https:\/\/[^/]+\/api\/frame\/?$/.test(fb) ? fb.replace(/\/+$/, '') : FRAME}/feed/sites`;
        siteLinesAsk = (async () => {
            try { const c = JSON.parse(sessionStorage.getItem('ovfd-sites') || 'null'); if (c && Date.now() - c.at < 5 * 60000 && c.sites) return c.sites; } catch { /* */ }
            try {
                const r = await fetch(url, { credentials: 'omit', headers: { Accept: 'application/json' } });
                const j = r.ok ? await r.json() : null;
                const sites = {};
                for (const [k, v] of Object.entries((j && j.sites) || {})) {
                    if (SITE_ID.test(k) && v && typeof v.line === 'string' && v.line.trim()) sites[k] = { line: v.line.replace(/\s+/g, ' ').trim().slice(0, 40) };
                }
                try { sessionStorage.setItem('ovfd-sites', JSON.stringify({ at: Date.now(), sites })); } catch { /* */ }
                return sites;
            } catch { return {}; }
        })();
        return siteLinesAsk;
    }
    function wearSiteLines(scope, o) {
        if (o.siteLines === false) return;
        siteLines(o).then((sites) => {
            // Once a feed: a site's first card says it (4.253.0; Deals' hourly cards each repeated "3,839 new deals today").
            const said = scope.__ovfdSaid || (scope.__ovfdSaid = new Set());
            scope.querySelectorAll('[data-ovfd-site]:not([data-ovfd-lined])').forEach((m) => {
                m.setAttribute('data-ovfd-lined', '');
                const site = m.getAttribute('data-ovfd-site');
                const s = sites[site];
                if (s && !said.has(site)) { said.add(site); m.append(h('span', 'ovfd-line', s.line)); }
            });
        });
    }
    function feed(el, o) {
        styles(); feedStyles();
        el.classList.add('ovh', 'ovfd');
        el.setAttribute('data-sec', 'wall');
        el.textContent = '';
        const examples = h('div', 'ovfd-examples'); examples.setAttribute('aria-label', 'Example feed searches');
        const resultHead = h('div', 'ovfd-results'); resultHead.hidden = true;
        const chips = h('div', 'ovfd-chips'); chips.setAttribute('role', 'tablist'); chips.setAttribute('aria-label', 'Feed');
        const list = h('div', 'ovfd-list');
        const sentinel = h('div', 'ovfd-more');
        el.append(examples, resultHead, chips, list, sentinel);
        // 4.329.0, a glimpse (the plan's §V.1 and the owner's #800: "a glimpse into the feed … on the homepage that shows
        // the beginning and then opens … the feed"): o.glimpse = how many cards; no chips, examples, days or endless
        // loading, and the end is a Show more button (o.onMore, else o.moreHref, else Network's feed).
        const glimpse = Number.isInteger(o.glimpse) && o.glimpse > 0 ? Math.min(o.glimpse, 12) : 0;
        if (glimpse) { el.classList.add('ovfd--glimpse'); examples.hidden = true; chips.hidden = true; }
        // 4.456.0 (the owner: "a better grid layout"): o.masonry (the narrowest column in px, or true for 250) packs the
        // cards like bricks, the newest along the top.
        if (o.masonry) { el.classList.add('ovfd--wide'); masonry(list, Number(o.masonry) > 120 ? Number(o.masonry) : 250); }
        let kind = '', cursor = null, busy = false, done = false, seq = 0, lastDay = '';
        // 4.229.0: a card already on the list is never drawn again (the owner, 11-12: "112 new deals" three times, one
        // per page of a Deals poll; Network now names a burst once, and this keeps any repeat off the screen).
        const shownIds = new Set();
        const seen = seenCounter(o, el);
        const add = (x, card) => { if (!card) return; list.append(card); seen.watch(card, x && x.id); };
        // Names wear what their people wear (OpenVibe.Inventory through items.js, where the page has it).
        const decorate = () => {
            wearSiteLines(list, o);
            try { if (root.OVMark && typeof root.OVMark.mount === 'function') root.OVMark.mount(list); } catch { /* the marks stay empty */ }
            const run = () => { try { if (root.OpenVibeItems && typeof root.OpenVibeItems.decorate === 'function') root.OpenVibeItems.decorate(list); } catch { /* names stay plain */ } };
            if (root.OpenVibeItems) { run(); return; }
            // A page without items.js gets it, once, when the feed has someone to dress (loadItems, 4.438.0).
            if (list.querySelector && list.querySelector('[data-ov-subject]')) loadItems(o).then(run);
        };
        let query = '', searchSeq = 0;
        const loaded = [];
        const feedBase = `${o.frameBase || FRAME}/feed`;
        const headers = () => Object.assign({ Accept: 'application/json' }, signedIn(o) ? { Authorization: `Bearer ${o.token}` } : {});
        const fallbackExamples = ["Who's live", 'New photos', 'Clips from today', 'Videos this week'];
        const showExamples = (values) => {
            examples.textContent = '';
            // 12-11 (the owner: "a search button where all these like suggestions are, and then when you click that, it
            // should open the thing at the top"): the menu tucks its box away on the Feed and hands over how to bring it.
            if (typeof o.searchButton === 'function') {
                const s = h('button', 'ovfd-searchbtn'); s.type = 'button'; s.setAttribute('aria-label', 'Search');
                const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
                svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18'); svg.setAttribute('aria-hidden', 'true');
                const ring = document.createElementNS(NS, 'circle');
                for (const [k, v] of [['cx', '11'], ['cy', '11'], ['r', '6.5'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2.2']]) ring.setAttribute(k, v);
                const handle = document.createElementNS(NS, 'path');
                for (const [k, v] of [['d', 'm16 16 4.5 4.5'], ['stroke', 'currentColor'], ['stroke-width', '2.2'], ['stroke-linecap', 'round']]) handle.setAttribute(k, v);
                svg.append(ring, handle); s.append(svg);
                s.addEventListener('click', () => { try { o.searchButton(); } catch { /* the menu's */ } });
                examples.append(s);
            }
            [...new Set([...values, ...fallbackExamples])].slice(0, 6).forEach((value) => {
                const b = h('button', 'ovfd-ex', value); b.type = 'button';
                b.addEventListener('click', () => { if (o.onSearch) o.onSearch(value); });
                examples.append(b);
            });
        };
        showExamples(fallbackExamples);
        fetch(`${feedBase}/examples`, { credentials: 'omit', headers: headers() }).then((r) => r.ok ? r.json() : null).then((j) => {
            const values = j && Array.isArray(j.examples) ? j.examples.map((x) => x && x.text).filter((x) => typeof x === 'string' && x.trim()) : [];
            if (values.length) showExamples(values);
        }).catch(() => {});
        const matches = (x, q) => {
            const words = q.toLowerCase().replace(/^(new |who's |from |this )/g, '').split(/\s+/).filter((w) => !['the', 'today', 'week'].includes(w));
            const hay = [x.title, x.text, x.kind, x.site, x.site_name, x.actor && x.actor.name].join(' ').toLowerCase();
            if (q.toLowerCase().includes('today') && String(x.at || '').slice(0, 10) !== new Date().toISOString().slice(0, 10)) return false;
            if (q.toLowerCase().includes('this week') && Date.parse(x.at || '') < Date.now() - 7 * 864e5) return false;
            return words.filter((w) => !['from', 'this', 'week'].includes(w)).every((w) => {
                const word = w.replace(/s$/, '');
                return hay.includes(word) || word === 'photo' && x.kind === 'pic';
            });
        };
        async function search(q) {
            query = String(q || '').trim(); const current = ++searchSeq;
            resultHead.textContent = '';
            resultHead.hidden = !query; chips.hidden = !!query; sentinel.hidden = !!query;
            examples.hidden = !!query;
            if (!query) { cursor = null; done = false; busy = false; more(true); return; }
            list.textContent = '';
            resultHead.append(h('span', '', 'Searching…'));
            let found = null;
            try {
                const r = await fetch(`${feedBase}/search?q=${encodeURIComponent(query)}`, { credentials: 'omit', headers: headers() });
                if (r.ok) { const j = await r.json(); if (Array.isArray(j.items)) found = j.items; }
            } catch { /* the loaded cards remain searchable */ }
            if (current !== searchSeq) return;
            if (!found) found = loaded.filter((x) => matches(x, query));
            resultHead.textContent = '';
            resultHead.append(h('span', '', `${found.length} result${found.length === 1 ? '' : 's'}`));
            const clear = h('button', 'ovk-btn ovk-btn--quiet', '×'); clear.type = 'button'; clear.setAttribute('aria-label', 'Clear feed search');
            clear.addEventListener('click', () => { if (o.onSearch) o.onSearch(''); }); resultHead.append(clear);
            list.textContent = '';
            found.forEach((x) => add(x, feedCard(x, o))); decorate();
            if (typeof o.mountIcons === 'function') o.mountIcons(list);
        }
        const skeletons = () => { for (let k = 0; k < 3; k++) list.append(h('span', 'ovfd-skel')); };
        const clearSkels = () => list.querySelectorAll('.ovfd-skel').forEach((x) => x.remove());
        // 4.266.0: the observer below, kept so a page that ends with the end still in view asks for the next one.
        let io = null;
        // 4.452.0 (the owner's home shot, 12-16: "this doesnt fill up enough anymore", two cards in a row of five): a page of
        // 12 can fold into two cards (seven updates into one, five reports into the numbers), so a glimpse reads on, a page
        // at a time, until it has its cards, at most four pages.
        let glimpsePages = 0;
        async function more(first) {
            if (busy || done) return;
            busy = true; const my = ++seq;
            if (glimpse) glimpsePages++;
            if (first) { list.textContent = ''; shownIds.clear(); lastDay = ''; skeletons(); } else skeletons();
            const j = await loadFeed(o, kind, cursor);
            if (my !== seq) return;
            clearSkels();
            if (!j) {
                busy = false;
                if (first && !kind && glimpse) { el.textContent = ''; if (o.feedMissing) o.feedMissing(); return; }   // a glimpse just goes
                if (first && !kind) { el.textContent = ''; if (o.feedMissing) o.feedMissing(); timeline(el, o); return; }   // the API is not there: the wall stands
                done = true; sentinel.textContent = ''; sentinel.append(h('p', 'ovh-note', 'That did not load. Pull the menu again to retry.')); return;
            }
            if (first && o.feedLive) o.feedLive();
            if (!kind) { if (first) loaded.length = 0; loaded.push(...j.items); }
            if (query) { busy = false; search(query); return; }
            // Back-to-back go-lives that are over fold into one card of faces (a wall of "X went live" was the whole feed).
            const past = (x) => x && (x.kind === 'stream' || (x.kind === 'live' && !x.live_now)) && safe(x.url);
            let run = [];
            // A site's updates in a row, without pictures, fold into one card of rows (12-12: "less spam … consolidate").
            const updateish = (x) => x && x.kind === 'update' && !(x.media && safe(x.media.thumb)) && safe(x.url);
            let urun = [];
            const flushUpdates = () => {
                if (urun.length >= 3) {
                    const views = urun.reduce((sum, x) => sum + (Number(x.counts && x.counts.views) || 0), 0);
                    list.append(withActs(updatesCard(urun), { kind: 'update', url: urun[0].url, counts: { views }, group: { items: urun } }, safe(urun[0].url), o));
                } else urun.forEach((x) => add(x, feedCard(x, o)));
                urun = [];
            };
            const flushLives = () => {
                if (run.length >= 2) {
                    const views = run.reduce((sum, x) => sum + (Number(x.counts && x.counts.views) || 0), 0);
                    list.append(withActs(livesCard(run), { kind: 'stream', url: run[0].url, counts: { views }, group: { items: run } }, safe(run[0].url), o));
                } else run.forEach((x) => add(x, feedCard(x, o)));
                run = [];
            };
            const flush = () => { flushUpdates(); flushLives(); decorate(); };
            // Date by date (the owner, 11-09): a quiet day line where the day changes. The network's trending cards
            // (no time of their own) sit between, under the day they were woven into.
            // 4.334.0 (the owner, 11-21: "the way everything is organized and listed and ordered is … broken … It needs to be
            // better in order"): For you came ranked (score, then one site at a time), so the day lines read Yesterday,
            // Today, Yesterday. A page is drawn in time now, newest first; what is live now leads under its own line; a day
            // line is drawn only when the day is older than the last one; the network's numbers are one card; and the same
            // thing done by several people (an achievement, a quest) is one card of their faces.
            const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
            const mark = (x) => {
                if (glimpse) return;
                // A time a little ahead of this clock (a release dated later today, a server's clock ahead) counts as now
                // (4.413.0: the updates landed on tomorrow, labelled Today, and the next card drew a second Today).
                const t = Math.min(Date.parse(String((x && x.at) || '')), Date.now());
                if (!Number.isFinite(t)) return;
                const d = dayStart(t);
                if (lastDay !== '' && d >= Number(lastDay)) return;
                flush(); lastDay = String(d); list.append(dayLine(t));
            };
            const fresh = j.items.filter((x) => x && x.id && !shownIds.has(x.id) && shownIds.add(x.id));
            const parts = arrangeFeed(fresh, { first, kind });
            if (parts.live.length && !glimpse) { list.append(sectionLine('Live now', 'live')); parts.live.forEach((x) => add(x, feedCard(x, o))); }
            parts.rest.forEach((x) => {
                if (x.ovfdPulse) { mark(x.ovfdPulse[0]); flush(); add(x.ovfdPulse[0], withActs(pulseCard(x.ovfdPulse, o), { kind: 'report', url: x.ovfdPulse[0].url, counts: {} }, safe(x.ovfdPulse[0].url) || 'https://openvibe.report', o)); return; }
                if (x.ovfdSame) { mark(x.ovfdSame[0]); flush(); add(x.ovfdSame[0], withActs(sameCard(x.ovfdSame, o), { kind: String(x.ovfdSame[0].kind || 'post'), url: x.ovfdSame[0].url, counts: {}, group: { items: x.ovfdSame } }, safe(x.ovfdSame[0].url), o)); return; }
                mark(x);
                if (past(x) && !kind) { flushUpdates(); run.push(x); return; }
                if (updateish(x) && !kind) { flushLives(); if (urun.length && urun[0].site !== x.site) flushUpdates(); urun.push(x); return; }
                flush(); add(x, feedCard(x, o));
            });
            flush();
            if (glimpse) { while (list.children.length > glimpse) list.lastElementChild.remove(); }
            if (typeof o.mountIcons === 'function') { try { o.mountIcons(list); } catch { /* */ } }
            cursor = j.next_cursor || null;
            done = !cursor || (!!glimpse && (list.children.length >= glimpse || glimpsePages >= 4));
            busy = false;
            sentinel.textContent = '';
            if (glimpse) {
                if (!list.children.length && done) { el.textContent = ''; if (o.feedMissing) o.feedMissing(); return; }
                if (!done) { setTimeout(() => more(false), 0); return; }
                const go = h('button', 'ovfd-glimpse-more'); go.type = 'button';
                go.append(h('span', '', o.moreLabel || 'Show more of the feed'), svgIcon('go'));
                go.addEventListener('click', () => { if (typeof o.onMore === 'function') { try { o.onMore(); return; } catch { /* the link below */ } } location.href = o.moreHref || 'https://openvibe.network/feed'; });
                sentinel.append(go);
                return;
            }
            // An observer speaks only when the end comes into view or leaves it. A page that finished with the end still in
            // view (a short page, a slow answer while the person kept scrolling) would never load the next: observing the
            // end afresh reports where it is now (a slow macOS runner caught this, menu-feed-v2-chrome).
            if (!done && io) { io.unobserve(sentinel); io.observe(sentinel); }
            if (done) sentinel.append(h('p', 'ovh-note ovfd-caught', list.querySelector('.ovfd-card,.ovfd-act,.ovfd-update') ? "You're all caught up."
                : (kind === 'following' ? 'Nothing yet from the people you follow. Follow someone on their profile and what they share shows here.' : 'Nothing here yet.')));
        }
        if (!glimpse) KINDS.forEach(([k, label]) => {
            if (k === 'following' && !signedIn(o)) return;
            const b = h('button', 'ovfd-chip'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', k === kind ? 'true' : 'false');
            { const g = svgIcon(KIND_GL[k] || 'spark'); g.setAttribute('class', 'ovfd-chip-g'); b.append(g, h('span', '', label)); }
            b.addEventListener('click', () => {
                if (k === kind) return;
                kind = k; cursor = null; done = false; busy = false; lastDay = '';
                chips.querySelectorAll('.ovfd-chip').forEach((x) => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
                // 4.266.0: another kind starts at the top of the feed (its first page), wherever the person had scrolled.
                try { const sc = el.closest('.ovs-list'); if (sc && sc.scrollTop > el.offsetTop) sc.scrollTop = el.offsetTop; if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' }); } catch { /* no scrolling here */ }
                more(true);
            });
            chips.append(b);
        });
        if (glimpse) { more(true); return { update() {}, search, get query() { return query; } }; }
        if (typeof IntersectionObserver === 'function') {
            io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) more(false); }, { root: el.closest('.ovs-list') || null, rootMargin: '600px 0px' });
            io.observe(sentinel);
        }
        // 4.266.0: and whatever scrolls (the menu's list, or the page when the list grows instead), a scroll that brings
        // the end within 600 px asks for the next page: the observer alone missed it where the list was not the
        // scrolling box (menu-feed-v2-chrome on macOS runners).
        const nearEnd = () => { const r = sentinel.getBoundingClientRect(); return r.top - (root.innerHeight || document.documentElement.clientHeight || 0) < 600; };
        const onScroll = () => { if (!sentinel.isConnected) { document.removeEventListener('scroll', onScroll, true); return; } if (!busy && !done && nearEnd()) more(false); };
        document.addEventListener('scroll', onScroll, { passive: true, capture: true });
        more(true);
        return { update() {}, search, get query() { return query; } };
    }
    function feedStyles() {
        if (document.getElementById('ovfd-styles')) return;
        const st = document.createElement('style'); st.id = 'ovfd-styles';
        st.textContent = `
/* A glimpse (4.329.0): the first cards, then Show more. */
.ovfd--glimpse .ovfd-more { padding: 4px 0 0; }
.ovfd-glimpse-more { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; border-radius: 14px; border: 1px solid var(--border, rgba(255,255,255,.12)); background: color-mix(in srgb, var(--text-primary, #e8ecf3) 4%, transparent); color: var(--text-primary, #e8ecf3); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: background-color .15s, border-color .15s; }
.ovfd-glimpse-more svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: transform .2s cubic-bezier(.2, 1.2, .3, 1); }
.ovfd-glimpse-more:hover { background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); border-color: color-mix(in srgb, var(--accent, #3b82f6) 40%, transparent); }
.ovfd-glimpse-more:hover svg { transform: translateX(calc(3px * var(--ov-move, 1))); }
.ovfd-glimpse-more:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
html[data-ov-motion=off] .ovfd-glimpse-more svg { transition: none; }
.ovfd-chips{position:sticky;top:0;z-index:2;display:flex;gap:6px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;padding:8px 4px;margin:0 -4px;background:var(--bg-secondary,#141a24)}
.ovfd-chips[hidden],.ovfd-examples[hidden]{display:none}
.ovfd-chips::-webkit-scrollbar{display:none}
.ovfd-examples{display:flex;gap:6px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;padding:2px 4px 6px;margin:0 -4px}.ovfd-searchbtn{flex:none;display:grid;place-items:center;width:40px;min-height:32px;padding:0;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent,#3b82f6) 40%,transparent);background:color-mix(in srgb,var(--accent,#3b82f6) 16%,transparent);color:var(--accent-light,var(--accent,#60a5fa));cursor:pointer;transition:transform .15s,background .15s}.ovfd-searchbtn:hover{background:color-mix(in srgb,var(--accent,#3b82f6) 26%,transparent)}.ovfd-searchbtn:active{transform:scale(.94)}.ovfd-searchbtn:focus-visible{outline:2px solid var(--accent,#3b82f6);outline-offset:2px}.ovfd-examples::-webkit-scrollbar{display:none}.ovfd-examples[hidden]{display:none}
.ovfd-ex{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 12px;border-radius:999px;border:0;background:color-mix(in srgb,var(--accent,#3b82f6) 12%,transparent);color:var(--accent-light,var(--accent,#60a5fa));font:inherit;font-size:13px;font-weight:650;cursor:pointer;white-space:nowrap;transition:background .15s}
.ovfd-ex::before{content:"";width:12px;height:12px;flex:none;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E") center/contain no-repeat;opacity:.8}
.ovfd-ex:hover,.ovfd-ex:focus-visible{background:color-mix(in srgb,var(--accent,#3b82f6) 22%,transparent)}
.ovfd-chip{flex:none;min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.12));background:transparent;color:var(--text-secondary,#a8b3c4);font:inherit;font-size:13.5px;font-weight:650;cursor:pointer}
.ovfd-chip[aria-selected=true]{background:var(--text-primary,#e8ecf3);color:var(--bg-primary,#0b1220);border-color:transparent}
.ovfd-list{display:grid;gap:10px;padding:4px 0}
.ovfd-sheet-wrap{position:fixed;inset:0;z-index:10060;display:flex;align-items:flex-end;justify-content:center}
.ovfd-sheet-scrim{position:absolute;inset:0;background:rgba(4,8,16,.55);opacity:0;transition:opacity .2s}
.ovfd-sheet-wrap.is-in .ovfd-sheet-scrim{opacity:1}
.ovfd-sheet{position:relative;display:flex;flex-direction:column;width:min(100%,600px);max-height:min(86dvh,780px);box-sizing:border-box;border-radius:20px 20px 0 0;background:var(--bg-secondary,#141a24);color:var(--text-primary,#e8ecf3);box-shadow:0 -12px 40px rgba(0,0,0,.4);transform:translateY(calc(24px * var(--ov-move,1)));opacity:0;transition:transform .24s cubic-bezier(.2,.9,.3,1),opacity .2s;padding-bottom:env(safe-area-inset-bottom,0px)}
.ovfd-sheet-wrap.is-in .ovfd-sheet{transform:none;opacity:1}
@media (min-width:700px){.ovfd-sheet-wrap{align-items:center}.ovfd-sheet{border-radius:20px;max-height:min(80dvh,760px)}}
.ovfd-sheet-h{display:flex;align-items:center;gap:6px;padding:12px 10px 10px 18px;border-bottom:1px solid var(--border,rgba(255,255,255,.08))}
.ovfd-sheet-t{flex:1 1 auto;min-width:0;font-size:15px;font-weight:750;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovfd-sheet-ib{all:unset;box-sizing:border-box;display:grid;place-items:center;width:44px;height:44px;border-radius:12px;cursor:pointer;color:var(--text-secondary,#a8b3c4)}
.ovfd-sheet-ib:hover,.ovfd-sheet-ib:focus-visible{color:var(--text-primary,#e8ecf3);background:color-mix(in srgb,var(--text-primary,#e8ecf3) 7%,transparent)}
.ovfd-sheet-ib svg{width:20px;height:20px}
.ovfd-sheet-list{flex:1 1 auto;min-height:120px;overflow-y:auto;overscroll-behavior:contain;padding:10px 14px;display:flex;flex-direction:column;gap:12px}
.ovfd-cm{display:flex;gap:10px;align-items:flex-start}
.ovfd-cm-face{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;overflow:hidden;font-weight:800;font-size:15px;background:color-mix(in srgb,var(--accent,#3b82f6) 22%,var(--bg-tertiary,#1d2533))}
.ovfd-cm.is-reply .ovfd-cm-face{width:28px;height:28px;font-size:12px}
.ovfd-cm-face img{width:100%;height:100%;object-fit:cover;display:block}
.ovfd-cm-b{min-width:0;flex:1 1 auto}
.ovfd-cm-top{display:flex;align-items:baseline;gap:8px}.ovfd-cm-top b{font-size:14px}.ovfd-cm-top small{font-size:12px;color:var(--text-muted,#8a96a8)}
.ovfd-cm-t{margin:2px 0 0;font-size:14.5px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}.ovfd-cm-t.is-gone{font-style:italic;color:var(--text-muted,#8a96a8)}
.ovfd-cm-acts{display:flex;gap:4px;margin-top:2px}
.ovfd-cm-a{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:0 8px;border-radius:9px;cursor:pointer;font-size:12.5px;font-weight:650;color:var(--text-secondary,#a8b3c4)}
.ovfd-cm-a svg{width:16px;height:16px}.ovfd-cm-a:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 7%,transparent)}
.ovfd-cm-a.is-on{color:#f472b6}.ovfd-cm-a[disabled]{cursor:default;opacity:.7}
.ovfd-cm-replies{display:flex;flex-direction:column;gap:10px;margin:8px 0 0 46px}
.ovfd-sheet-f{display:flex;flex-direction:column;gap:6px;padding:10px 12px 12px;border-top:1px solid var(--border,rgba(255,255,255,.08))}
.ovfd-sheet-field{display:flex;align-items:flex-end;gap:8px;padding:6px 6px 6px 14px;border-radius:22px;background:var(--bg-tertiary,#1d2533);border:1px solid var(--border,rgba(255,255,255,.1))}
.ovfd-sheet-field:focus-within{border-color:color-mix(in srgb,var(--accent,#3b82f6) 60%,transparent)}
.ovfd-sheet-field textarea{flex:1 1 auto;min-width:0;resize:none;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-size:15px;line-height:1.4;padding:7px 0;max-height:160px}
.ovfd-sheet-send{all:unset;box-sizing:border-box;flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;cursor:pointer;color:#fff;background:var(--accent,#3b82f6)}
.ovfd-sheet-send[disabled]{opacity:.45;cursor:default}.ovfd-sheet-send svg{width:18px;height:18px}
.ovfd-sheet-to{display:flex;align-items:center;gap:8px;margin:0;font-size:12.5px;color:var(--text-secondary,#a8b3c4)}
.ovfd-sheet-un{all:unset;cursor:pointer;font-weight:700;color:var(--accent-light,#60a5fa)}
.ovfd-sheet-err{margin:0;font-size:13px;color:var(--danger-text, #f87171)}
@media (min-width:861px){.ovfd{max-width:720px;margin-inline:auto}}
.ovfd-stat{display:grid;grid-template-columns:auto 1fr;align-items:baseline;column-gap:10px;row-gap:2px;padding:4px 2px}
.ovfd-stat-n{font-family:'OV Brand',Nunito,Inter,sans-serif;font-size:34px;font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.ovfd-stat-l{font-size:13px;color:var(--text-secondary,#a8b3c4);align-self:center}
.ovfd-facts{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.ovfd-fact{display:inline-flex;align-items:baseline;gap:4px;padding:4px 10px;border-radius:999px;font-size:12.5px;color:var(--text-secondary,#a8b3c4);background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}
.ovfd-fact b{color:var(--text-primary,#e8ecf3);font-weight:750;font-variant-numeric:tabular-nums}
.ovfd-media.is-empty{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}.ovfd-media.is-empty img{visibility:hidden}
.ovfd-art{position:absolute;inset:0;display:grid;place-items:center;background:radial-gradient(120% 90% at 50% 40%,hsl(var(--ovfd-hue,220) 70% 55% / .22),hsl(var(--ovfd-hue,220) 60% 40% / .06) 70%,transparent)}
.ovfd-art .ov-appicon{width:56px;height:56px;filter:drop-shadow(0 6px 18px rgb(0 0 0 / .28))}.ovfd-media.is-broken{display:none}.ovfd-group-i img.is-broken{display:none}
.ovfd-trend{grid-column:1;justify-self:start;font-size:12.5px;font-weight:750;padding:1px 8px;border-radius:999px;font-variant-numeric:tabular-nums}
.ovfd-trend.is-up{color:color-mix(in oklab,var(--success-text, #34d399) 70%,var(--text-primary,#fff));background:color-mix(in srgb,var(--success,#10b981) 8%,transparent)}.ovfd-trend.is-down{color:color-mix(in oklab,var(--danger-text, #f87171) 70%,var(--text-primary,#fff));background:color-mix(in srgb,var(--danger,#ef4444) 8%,transparent)}.ovfd-trend.is-flat{color:var(--text-secondary,#a8b3c4);background:color-mix(in srgb,var(--text-primary,#e8ecf3) 8%,transparent)}
.ovfd-stat-was{font-size:12px;color:var(--text-muted,#93a0b4);align-self:center}
.ovfd-group{display:grid;gap:4px;padding:2px 0}
.ovfd-group-i{display:flex;align-items:center;gap:8px;min-width:0;font-size:13.5px;color:var(--text-secondary,#a8b3c4)}
.ovfd-group-i img,.ovfd-group-ph{flex:none;width:36px;height:36px;border-radius:8px;object-fit:cover}
.ovfd-group-ph{display:grid;place-items:center;color:var(--text-secondary,#9aa4b2);background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}
.ovfd-group:not(:has(img)) .ovfd-group-i::before{content:'';flex:none;width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.55}
.ovfd-group-i span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.ovfd-group-more{font-size:12px;color:var(--text-muted,#93a0b4)}
.ovfd-card{display:grid;gap:8px;padding:10px;border-radius:16px;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 4%,transparent);box-shadow:inset 0 0 0 1px var(--border,rgba(255,255,255,.08));color:inherit;text-decoration:none;min-width:0}
@media (hover:hover){.ovfd-card:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 7%,transparent)}}
.ovfd-head{display:flex;align-items:center;gap:8px;min-width:0}
.ovfd-face{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;overflow:hidden;background:var(--accent,#3b82f6);color:#fff;font-weight:800;font-size:15px}
.ovfd-face img{width:100%;height:100%;object-fit:cover}
.ovfd-face.is-site{border-radius:var(--ov-app-corner, 22.5%);background:none;overflow:visible}.ovfd-face.is-site>.ov-appicon{--ova-size:40px}
.ovfd-who{min-width:0;display:grid}
.ovfd-who b{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovfd-who small{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--text-muted,#93a0b4)}
.ovfd-line{display:inline-flex;align-items:center;gap:4px;margin-left:2px;padding:1px 7px;border-radius:999px;font-weight:600;font-size:12px;color:color-mix(in srgb,var(--accent,#5b8cff) 70%,var(--text-primary,#e6edf7));background:color-mix(in srgb,var(--accent,#5b8cff) 12%,transparent);white-space:nowrap}
.ovfd-line::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.8}
.ovfd-who small[data-ovfd-site]{flex-wrap:wrap;row-gap:3px}
.ovfd-livechip{margin-left:auto;padding:2px 8px;border-radius:6px;background:color-mix(in srgb,var(--live,#ef4444),#000 20%);color:#fff;font-size:12px;font-weight:800;letter-spacing:.06em;animation:ovfd-onair 2.4s ease-in-out infinite}
.ovfd-card.is-on{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--live,#ef4444) 45%,transparent);background:color-mix(in srgb,var(--live,#ef4444) 7%,transparent)}
@keyframes ovfd-onair{50%{box-shadow:0 0 0 4px color-mix(in srgb,var(--live,#ef4444) 25%,transparent)}}
.ovfd-faces{display:flex;flex:none}.ovfd-faces .ovfd-face{width:30px;height:30px;box-shadow:0 0 0 2px var(--bg-secondary,#141a24)}.ovfd-faces .ovfd-face+.ovfd-face{margin-left:-9px}
.ovfd-lives-row{display:flex;flex-wrap:wrap;gap:6px}
.ovfd-updates{gap:6px}
.ovfd-ups{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.ovfd-ups>li.is-more{display:none}.ovfd-updates.is-open .ovfd-ups>li.is-more{display:block;animation:ovfd-up-in .24s cubic-bezier(.2,.8,.2,1) both}
.ovfd-up{display:flex;align-items:center;gap:10px;min-height:42px;padding:3px 8px;border-radius:12px;color:inherit;text-decoration:none;min-width:0}
@media (hover:hover){.ovfd-up:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}}
.ovfd-up:focus-visible{outline:2px solid var(--accent,#3b82f6);outline-offset:1px}
.ovfd-up-v{flex:none;font-size:11.5px;font-weight:800;font-variant-numeric:tabular-nums;padding:2px 7px;border-radius:999px;color:var(--accent-light,#93c5fd);background:color-mix(in srgb,var(--accent,#3b82f6) 14%,transparent)}
.ovfd-up-w{flex:1;min-width:0;display:grid;gap:1px}.ovfd-up-t{min-width:0;font-size:13.5px;font-weight:650;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.ovfd-up-at{font-size:11.5px;color:var(--text-muted,#93a0b4)}
.ovfd-up-n{flex:none;display:inline-flex;align-items:center;justify-content:flex-end;gap:4px;min-width:46px;font-size:12px;color:var(--text-muted,#93a0b4);font-variant-numeric:tabular-nums}.ovfd-up-n.is-new{justify-content:center;min-width:0;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em;color:var(--success-text,var(--success,#22c55e));background:color-mix(in srgb,var(--success,#22c55e) 14%,transparent)}
.ovfd-up-n .ovfd-gl{width:15px;height:15px}
.ovfd-ups-more{all:unset;box-sizing:border-box;justify-self:start;min-height:40px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:700;color:var(--accent-light,#93c5fd);cursor:pointer}
.ovfd-ups-more:focus-visible{outline:2px solid var(--accent,#3b82f6)}
@keyframes ovfd-up-in{from{opacity:0;transform:translateY(calc(-4px * var(--ov-move,1)))}to{opacity:1;transform:none}}
.ovfd-lives .ovfd-who b{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3}
.ovfd-pill{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:36px;padding:6px 12px;border-radius:999px;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent);color:inherit;text-decoration:none;font-size:13px;line-height:1.2}
.ovfd-pill b{flex:none;font-weight:700}.ovfd-pill span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-muted,#93a0b4)}
@media (hover:hover){.ovfd-pill:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 11%,transparent)}}
.ovfd-media{position:relative;display:block;border-radius:12px;overflow:hidden;background:var(--bg-tertiary,#1f2633)}
.ovfd-media img,.ovfd-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ovfd-len{position:absolute;right:8px;bottom:8px;padding:2px 7px;border-radius:6px;background:rgba(0,0,0,.72);color:#fff;font-size:12px;font-weight:700}
.ovfd-viewers{left:8px;right:auto}
.ovfd-title{font-size:14.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ovfd-text{margin:0;font-size:14px;line-height:1.5;color:var(--text-secondary,#a8b3c4);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ovfd-counts{display:flex;flex-wrap:wrap;gap:14px;font-size:12.5px;font-weight:650;color:var(--text-muted,#93a0b4);font-variant-numeric:tabular-nums}
.ovfd-counts span{display:inline-flex;align-items:center;gap:5px}
.ovfd svg.ovfd-gl{flex:none;width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.ovfd-act{display:flex;gap:12px;align-items:flex-start;padding:10px;border-radius:16px;color:inherit;text-decoration:none;min-width:0}
@media (hover:hover){.ovfd-act:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 5%,transparent)}}
.ovfd-act .ovfd-face,.ovfd-tile,.ovfd-tile-wrap{flex:none;width:40px;height:40px}
.ovfd-act .ovfd-face.is-site{border-radius:12px}
.ovfd-act-txt{min-width:0;display:grid;gap:3px;padding-top:1px}
.ovfd-act-txt b{font-size:14px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ovfd-act-txt small{display:flex;align-items:center;gap:5px;min-width:0;font-size:12px;color:var(--text-muted,#93a0b4)}
.ovfd-act-txt small .ovfd-act-mt{min-width:0;flex:1 1 auto;overflow-wrap:anywhere;line-height:1.35}
.ovfd-act-txt small .ovfd-act-when{flex:none;white-space:nowrap;font-variant-numeric:tabular-nums}
.ovfd-act-txt small>.ov-icon{flex:none;width:18px;height:18px;overflow:hidden;border-radius:5px}
.ovfd-act-txt small .ovfd-act-mt .ovfd-mp{margin-left:4px}
.ovfd-act-txt small .ovfd-act-views{flex:none;display:inline-flex;align-items:center;gap:4px;margin-left:auto;padding-left:8px;font-weight:650;font-variant-numeric:tabular-nums}
.ovfd-act-more{font-size:13px;line-height:1.45;color:var(--text-secondary,#a8b3c4);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ovfd-tile{box-sizing:border-box;display:grid;place-items:center;border-radius:12px;font-variant-numeric:tabular-nums}
.ovfd-tile-num{position:relative;background:linear-gradient(150deg,hsl(152 62% 48% / .32),hsl(152 60% 32% / .16));color:hsl(152 70% 78%)}
.ovfd-tile-num b{font-size:15px;font-weight:800;letter-spacing:-.02em}
.ovfd-tile-num svg.ovfd-gl{position:absolute;right:-3px;bottom:-3px;width:16px;height:16px;padding:2px;border-radius:50%;background:var(--bg-secondary,#141a24);color:hsl(152 70% 70%)}
.ovfd-tile-date{grid-template-rows:auto 1fr;place-items:stretch;overflow:hidden;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 8%,transparent);text-align:center}
.ovfd-tile-date small{display:block;padding:1px 0;background:color-mix(in srgb,var(--live,#ef4444),#000 20%);color:#fff;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.ovfd-tile-date b{display:grid;place-items:center;font-size:16px;font-weight:800;line-height:1}
.ovfd-tile-wrap{position:relative}
.ovfd-tile-wrap .ovfd-face{width:40px;height:40px}
.ovfd-badge{position:absolute;right:-4px;bottom:-4px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:hsl(43 92% 56%);color:#3a2600;box-shadow:0 0 0 2px var(--bg-secondary,#141a24)}
.ovfd-badge svg.ovfd-gl{width:12px;height:12px;stroke-width:2.4}
.ovfd-day{grid-column:1/-1;display:flex;align-items:center;gap:10px;margin:8px 2px 0;font-size:12px;font-weight:750;letter-spacing:.04em;color:var(--text-muted,#93a0b4)}
.ovfd-day::after{content:"";flex:1;height:1px;background:var(--border,rgba(255,255,255,.1))}
.ovfd-sec.is-live{color:var(--ovfd-live,#ef4444)}.ovfd-sec-dot{flex:none;width:8px;height:8px;border-radius:50%;background:currentColor;box-shadow:0 0 0 0 currentColor;animation:ovfd-pulse-dot 1.8s ease-out infinite}
@keyframes ovfd-pulse-dot{0%{box-shadow:0 0 0 0 color-mix(in srgb,currentColor 55%,transparent)}70%,100%{box-shadow:0 0 0 7px transparent}}
html[data-ov-motion=off] .ovfd-sec-dot{animation:none}
.ovfd-pulse-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.ovfd-pulse-c{display:grid;align-content:start;gap:2px;min-width:0;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 4%,transparent);animation:ovfd-rise .35s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0) * 50ms)}
.ovfd-pulse-h{font-size:12px;font-weight:750;letter-spacing:.05em;text-transform:uppercase;color:var(--text-muted,#8793a3);line-height:1.25;overflow-wrap:anywhere}
.ovfd-pulse-n{font-family:'OV Brand',Nunito,Inter,sans-serif;font-size:24px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.ovfd-pulse-l{font-size:12.5px;line-height:1.3;color:var(--text-secondary,#a8b3c4);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.ovfd-pulse-c .ovfd-trend{justify-self:start}
@keyframes ovfd-rise{from{opacity:0;transform:translateY(calc(6px * var(--ov-move,1)))}to{opacity:1;transform:none}}
html[data-ov-motion=off] .ovfd-pulse-c{animation:none}
.ovfd-reel{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.ovfd-reel.is-n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.ovfd-reel-i{display:grid;align-content:start;gap:4px;min-width:0;animation:ovfd-rise .35s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0) * 50ms)}
.ovfd-reel-pic{position:relative;display:block;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:var(--bg-tertiary,#1f2633)}
.ovfd-reel-pic img{display:block;width:100%;height:100%;object-fit:cover}
.ovfd-reel-pic .ovfd-len{right:5px;bottom:5px;padding:1px 5px;font-size:11px}
.ovfd-reel-more{position:absolute;inset:0;display:grid;place-items:center;background:rgb(0 0 0 / .55);color:#fff;font-size:18px;font-weight:800}
.ovfd-reel-t{font-size:12.5px;line-height:1.3;color:var(--text-secondary,#a8b3c4);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ovfd-reel-same{display:block;margin-top:-4px;font-size:13px;color:var(--text-muted,#93a0b4)}
html[data-ov-motion=off] .ovfd-reel-i{animation:none}
/* 4.438.0, the owner: "reorganize" the numbers card: two tiles a row in a 260 px column broke every heading over two
   lines and the card was cut before its fourth number. Narrow, each number is a row: heading and words on the left, the
   number and its trend on the right. */
@container (max-width:420px){.ovfd-pulse-grid{grid-template-columns:minmax(0,1fr);gap:4px}.ovfd-pulse-c{grid-template-columns:minmax(0,1fr) auto;column-gap:12px;row-gap:1px;align-items:center;padding:8px 12px}.ovfd-pulse-h{grid-column:1;grid-row:1}.ovfd-pulse-l{grid-column:1;grid-row:2;-webkit-line-clamp:2}.ovfd-pulse-n{grid-column:2;grid-row:1/span 2;font-size:21px;text-align:right}.ovfd-pulse-c .ovfd-trend{grid-column:2;grid-row:3;justify-self:end}}
.ovfd-same-what{display:grid;gap:2px;color:inherit;text-decoration:none}.ovfd-same-what b{font-size:15px;line-height:1.3}.ovfd-same-what span{font-size:13px;color:var(--text-muted,#93a0b4)}
.ovfd-list>.ovfd-day:first-child{margin-top:0}
.ovfd-update{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:12px;color:inherit;text-decoration:none}
.ovfd-update .ovh-ic{width:34px;height:34px;border-radius:10px;flex:none}
.ovfd-update-txt{min-width:0;display:grid;gap:2px}.ovfd-update-txt b{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ovfd-update-txt small{font-size:12px;color:var(--text-muted,#93a0b4)}
.ovfd-skel{display:block;height:180px;border-radius:16px;background:linear-gradient(90deg,color-mix(in srgb,var(--text-primary,#e8ecf3) 5%,transparent) 0,color-mix(in srgb,var(--text-primary,#e8ecf3) 9%,transparent) 50%,color-mix(in srgb,var(--text-primary,#e8ecf3) 5%,transparent) 100%);background-size:200% 100%;animation:ovfd-shimmer 1.4s ease-in-out infinite}
.ovfd-more{min-height:1px}.ovfd-caught{text-align:center;padding:10px 0}
@keyframes ovfd-shimmer{to{background-position:-200% 0}}

/* 4.223.0 (the owner, 11-12: "these icons are tiny … fix this icon shit"): the kind glyph beside the time at 18 px and a
   site's face drawn as an app icon; lengths read as times. The Rundown has its own card: its mark, whom it is about, a
   ribbon on its picture, and the picture graded so it never reads as the stream's own card above it. */
.ovfd-who small{gap:6px;font-size:12.5px}
.ovfd-who small .ov-icon{position:relative;flex:none;width:22px;height:22px;overflow:hidden;border-radius:6px}
.ovfd-who small .ov-icon .ovi-ring,.ovfd-who small .ov-icon .ovi-comet,.ovfd-who small .ov-icon .ovi-prog{display:none}
.ovfd-who small .ov-icon svg{position:absolute;left:-26%;top:-26%;width:152%;height:152%;transform:none!important}
.ovfd-face{width:36px;height:36px}
.ovfd-face.is-site{position:relative}
.ovfd-face.is-site .ov-icon{position:absolute;inset:0;width:100%;height:100%;display:block;--ovi-glyph:hsl(var(--ovh-h,215) 90% 82%)}
.ovfd-face.is-site .ov-icon .ovi-ring,.ovfd-face.is-site .ov-icon .ovi-bg,.ovfd-face.is-site .ov-icon .ovi-comet,.ovfd-face.is-site .ov-icon .ovi-prog{display:none}
.ovfd-face.is-site .ov-icon svg{position:absolute;left:-13%;top:-13%;width:126%;height:126%;transform:none!important}
.ovfd-act .ovfd-face,.ovfd-tile,.ovfd-tile-wrap{width:44px;height:44px}
.ovfd-face.is-rundown{border-radius:12px;background:linear-gradient(140deg,#f59e0b,#ef4444 55%,#a855f7);color:#fff;box-shadow:0 4px 14px -4px rgba(239,68,68,.55)}
.ovfd-face.is-rundown svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}
.ovfd-k-rundown{box-shadow:inset 0 0 0 1px color-mix(in srgb,#f59e0b 38%,transparent);background:linear-gradient(180deg,color-mix(in srgb,#f59e0b 7%,transparent),transparent 60%)}
.ovfd-k-rundown .ovfd-media img{filter:saturate(1.35) contrast(1.06) sepia(.12)}
.ovfd-k-rundown .ovfd-media::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,transparent 55%,rgba(15,8,30,.55)),linear-gradient(120deg,rgba(245,158,11,.18),transparent 40%,rgba(168,85,247,.18))}
.ovfd-ribbon{position:absolute;left:10px;top:10px;z-index:1;display:inline-flex;align-items:center;gap:6px;padding:5px 10px 5px 8px;border-radius:999px;font-size:12px;font-weight:800;letter-spacing:.02em;color:#fff;background:linear-gradient(140deg,#f59e0b,#ef4444 60%,#a855f7);box-shadow:0 4px 12px -2px rgba(0,0,0,.45)}
.ovfd-ribbon svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.ovfd-media{position:relative}
.ovfd-len{font-variant-numeric:tabular-nums;z-index:1}

/* 4.241.0: the feed as social posts. Chips with glyphs; a person's line (face, name with its effect, level, @handle);
   a post is its card and its reply, likes and share; a run of deals is a listing (picture, price, old price, store). */
.ovfd-chip{display:inline-flex;align-items:center;gap:7px;min-height:38px;padding:0 15px 0 11px;transition:background-color .2s,color .2s,border-color .2s,transform .18s cubic-bezier(.3,1.4,.4,1)}
.ovfd-chip-g{flex:none;width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
.ovfd-chip[aria-selected=true]{background:color-mix(in srgb,var(--accent,#3b82f6) 18%,transparent);color:var(--accent-light,#93c5fd);border-color:color-mix(in srgb,var(--accent,#3b82f6) 55%,transparent)}
.ovfd-chip[aria-selected=true] .ovfd-chip-g{opacity:1}
.ovfd-chip:active{transform:scale(.94)}
@media (hover:hover){.ovfd-chip:not([aria-selected=true]):hover{color:var(--text-primary,#e8ecf3);border-color:color-mix(in srgb,var(--text-primary,#e8ecf3) 28%,transparent)}}
.ovfd-nameline{display:flex;align-items:center;gap:6px;min-width:0}
.ovfd-nameline .ovfd-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14.5px;font-weight:800}
.ovfd-lvl{flex:none;display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:6px;font-size:12px;font-weight:800;letter-spacing:.02em;color:#fde68a;background:linear-gradient(135deg,color-mix(in srgb,#f59e0b 32%,transparent),color-mix(in srgb,#f59e0b 14%,transparent));box-shadow:inset 0 0 0 1px color-mix(in srgb,#f59e0b 40%,transparent)}
.ovfd-post{display:grid;border-radius:18px;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 4%,transparent);box-shadow:inset 0 0 0 1px var(--border,rgba(255,255,255,.08));min-width:0;overflow:hidden}
.ovfd-post>.ovfd-card{border-radius:18px 18px 0 0;background:none;box-shadow:none;padding:12px 12px 8px}
.ovfd-post .ovfd-face{width:42px;height:42px}
.ovfd-post .ovfd-media{border-radius:14px}
.ovfd-post>.ovfd-act,.ovfd-post>.ovfd-update{border-radius:18px 18px 0 0}

/* 12-11: reply and share are icons in the card's top corner, not a row of their own (the owner: "more compact in the corner"). */
.ovfd-post{position:relative}
.ovfd-post>.ovfd-acts{position:static;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;padding:2px 6px 4px;margin:0 6px;border-top:1px solid color-mix(in srgb,var(--text-primary,#e8ecf3) 7%,transparent);background:none}
.ovfd-post>.ovfd-acts .ovfd-act-b{min-height:40px;min-width:0;padding:0 8px;justify-content:center;gap:6px;font-size:13px;margin:0}
.ovfd-post.is-line>.ovfd-acts{padding-top:0;padding-bottom:2px}
.ovfd-post>.ovfd-acts .ovfd-act-views{color:var(--text-muted,#93a0b4)}
.ovfd-post>.ovfd-acts .ovfd-act-n:empty{display:none}
.ovfd-post>.ovfd-acts .ovfd-act-b.is-done{color:var(--accent,#2dd4bf)}
/* 12-12: the head runs the card's full width (the icons left the corner for the row under it). */
.ovfd-post>.ovfd-card{border-radius:18px 18px 0 0;padding:12px 12px 8px}

.ovfd-post>.ovfd-act,.ovfd-post>.ovfd-update{border-radius:18px}
/* The site's domain where the card has room, its short name where it does not (12-11). */
.ovfd-card,.ovfd-act,.ovfd-update{container-type:inline-size}
.ovfd-sitename .ovfd-sn{display:none}
@container (max-width:340px){.ovfd-sitename .ovfd-dom{display:none}.ovfd-sitename .ovfd-sn{display:inline}}
.ovfd-text.is-lede{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.ovfd-acts{display:flex;align-items:center;gap:4px;padding:2px 6px 6px;border-top:1px solid color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}
.ovfd-act-b{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:0 12px;border-radius:999px;cursor:pointer;font-size:13.5px;font-weight:650;color:var(--text-secondary,#a8b3c4);text-decoration:none;transition:background-color .2s,color .2s,transform .18s cubic-bezier(.3,1.4,.4,1)}
.ovfd-act-b .ovfd-gl{width:19px;height:19px}
.ovfd-act-b:last-child{margin-left:auto}
.ovfd-act-b.is-static{cursor:default}
.ovfd-act-b:not(.is-static):active{transform:scale(.94)}
.ovfd-act-b:focus-visible{outline:2px solid var(--accent,#3b82f6);outline-offset:2px}
@media (hover:hover){.ovfd-act-b:not(.is-static):hover{color:var(--accent-light,#93c5fd);background:color-mix(in srgb,var(--accent,#3b82f6) 12%,transparent)}.ovfd-post:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}}
.ovfd-group.is-deals{gap:6px}
.ovfd-group.is-deals .ovfd-group-i{align-items:center;gap:10px;padding:6px;border-radius:12px;background:color-mix(in srgb,var(--text-primary,#e8ecf3) 4%,transparent)}
.ovfd-group.is-deals .ovfd-group-i::before{display:none}
.ovfd-group.is-deals .ovfd-group-i img,.ovfd-group-ph.is-deal{width:48px;height:48px;border-radius:10px}
.ovfd-group-ph.is-deal{display:grid;place-items:center;color:#facc15;background:color-mix(in srgb,#facc15 12%,transparent)}
.ovfd-group-ph.is-deal .ovfd-gl{width:22px;height:22px}
.ovfd-group-t{min-width:0;display:grid;gap:2px}
.ovfd-group-n{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:14px;font-weight:650;color:var(--text-primary,#e8ecf3)}
.ovfd-price{display:flex;align-items:baseline;gap:7px;min-width:0;font-size:13px;white-space:nowrap}
.ovfd-price b{font-size:14.5px;font-weight:800;color:color-mix(in srgb,#22c55e 55%,var(--text-primary,#e6edf7));font-variant-numeric:tabular-nums}
.ovfd-price s{color:var(--text-muted,#93a0b4);font-variant-numeric:tabular-nums}
.ovfd-price em{font-style:normal;font-weight:800;font-size:12px;padding:1px 6px;border-radius:6px;color:color-mix(in srgb,#22c55e 55%,var(--text-primary,#e6edf7));background:color-mix(in srgb,#22c55e 14%,transparent)}
.ovfd-price small{min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--text-muted,#93a0b4)}
.ovfd-group.is-deals .ovfd-group-more{justify-self:start;padding:4px 2px;font-size:13px;font-weight:700;color:var(--accent-light,#93c5fd)}
/* 4.438.0: two columns by the card's own width (a 260 px glimpse column showed "Ne…" four times), names on two lines. */
@container (min-width:520px){.ovfd-group.is-deals{grid-template-columns:repeat(2,minmax(0,1fr))}.ovfd-group.is-deals .ovfd-group-more{grid-column:1/-1}}
.ovfd-group.is-deals .ovfd-group-n{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3}
@media (prefers-color-scheme:light){:root:not([data-theme=dark]) .ovfd-lvl{color:#92400e}:root:not([data-theme=dark]) .ovfd-price b,:root:not([data-theme=dark]) .ovfd-price em{color:color-mix(in srgb,#22c55e 55%,var(--text-primary,#e6edf7))}:root:not([data-theme=dark]) .ovfd-group-ph.is-deal{color:#a16207}}
/* 4.261.0, a run of deals (the owner, 11-15: "improve … redo … views … total views"): the total views over the run, each
   row a product tile, its price, its store and its views, rising in turn; one full-width press to all of them. */
.ovfd-group-sum{display:inline-flex;align-items:center;gap:6px;justify-self:start;margin:0 0 2px;padding:4px 10px;border-radius:999px;font-size:12.5px;color:var(--text-secondary,#a8b3c4);background:color-mix(in srgb,var(--text-primary,#e8ecf3) 6%,transparent)}
.ovfd-group-sum b{color:var(--text-primary,#e8ecf3);font-weight:800}.ovfd-group-sum .ovfd-gl{width:15px;height:15px}
.ovfd-group.is-deals .ovfd-group-i{padding:8px;gap:12px;border-radius:14px;animation:ovfd-row-in .45s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0) * 50ms);transition:background-color .18s,transform .15s}
.ovfd-group.is-deals .ovfd-group-i:hover{background:color-mix(in srgb,var(--text-primary,#e8ecf3) 8%,transparent)}
.ovfd-group.is-deals .ovfd-group-i:active{transform:scale(.985)}
.ovfd-group.is-deals .ovfd-group-i img{width:56px;height:56px;border-radius:12px;object-fit:contain;background:#fff;padding:3px;box-sizing:border-box;box-shadow:0 0 0 1px color-mix(in srgb,var(--text-primary,#e8ecf3) 10%,transparent)}
.ovfd-group.is-deals .ovfd-group-ph.is-deal{width:56px;height:56px;border-radius:12px}
.ovfd-group.is-deals .ovfd-group-t{flex:1 1 auto}.ovfd-row-views{display:inline-flex;align-items:center;gap:3px;margin-left:auto;color:var(--text-muted,#93a0b4)}.ovfd-row-views .ovfd-gl{width:13px;height:13px}
.ovfd-group.is-deals .ovfd-price{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px}
.ovfd-group.is-deals .ovfd-group-more{justify-self:stretch;display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;margin-top:2px;border-radius:12px;background:color-mix(in srgb,var(--accent,#3b82f6) 12%,transparent);transition:background-color .18s}
.ovfd-group.is-deals .ovfd-group-more .ovfd-gl{width:16px;height:16px;transition:transform .2s cubic-bezier(.2,.8,.2,1)}
.ovfd-card:hover .ovfd-group.is-deals .ovfd-group-more{background:color-mix(in srgb,var(--accent,#3b82f6) 18%,transparent)}
.ovfd-card:hover .ovfd-group.is-deals .ovfd-group-more .ovfd-gl{transform:translateX(calc(3px * var(--ov-move,1)))}
@keyframes ovfd-row-in{from{opacity:0;transform:translateY(calc(8px * var(--ov-move,1)))}}
html[data-ov-motion=off] .ovfd-group.is-deals .ovfd-group-i{animation:none}
:root[data-theme=light] .ovfd-lvl{color:#92400e} :root[data-theme=light] .ovfd-price b,:root[data-theme=light] .ovfd-price em{color:color-mix(in srgb,#22c55e 55%,var(--text-primary,#e6edf7))}
html[data-ov-motion=off] :is(.ovfd-chip,.ovfd-act-b){transition:none}
/* 4.408.0 (12-11, the owner on a phone: "terrible design", circling a live card's head): the line under the name is one
   line, never a row of pieces that each break ("@alex ·" / "openvibe.live" / "· 2 min ago"): its pieces keep whole and
   only the site's name gives way with "…"; LIVE sits on the picture's corner, out of the head. */
.ovfd-who small{display:flex;flex-wrap:nowrap;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;line-height:20px}
.ovfd-who small .ov-icon{flex:none}
.ovfd-who small .ovfd-mp{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
@container (max-width:300px){.ovfd-who small .ovfd-mp:has(.ovfd-sitename){display:none}.ovfd-who small .ovfd-mp:has(.ovfd-sitename)+.ovfd-sep{display:none}}
.ovfd-sep{white-space:pre}
.ovfd-who small[data-ovfd-site]{flex-wrap:wrap;row-gap:3px}
.ovfd-media>.ovfd-livechip.is-over{position:absolute;top:10px;left:10px;z-index:2;margin:0;box-shadow:0 6px 16px -8px rgba(0,0,0,.7)}
.ovfd-nameline>.ovfd-livechip{flex:none;margin-left:2px;padding:1px 7px;font-size:12px}
/* The filter rows run from screen edge to screen edge (they stopped 10 px short of the right edge, cutting a chip in the
   air, and the sticky row let the cards show through a 10 px strip at its left); the first chip stays where it was. */
.ovs-list .ovfd>.ovfd-examples,.ovs-list .ovfd>.ovfd-chips{margin-left:-10px;margin-right:-10px;padding-left:10px;padding-right:10px;scroll-padding-inline:10px}
/* The sticky row sticks to the list's very top, over its 6 px padding (cards showed through that gap while scrolling). */
.ovs-list .ovfd>.ovfd-chips{top:-6px}
/* 12-12 (ui-note #633, the menu Feed at 390 px: "the Videos chip extends past the right edge, cutting its label"): a row
   that scrolls sideways says so. Its end fades into the panel (a sticky veil at the row's end, the row's own colour), so
   a cut label reads as "more this way"; the veil takes no taps and no room. */
.ovfd-chips::after{content:"";position:sticky;right:-4px;flex:0 0 28px;margin-left:-28px;align-self:stretch;pointer-events:none;background:linear-gradient(to right,transparent,var(--bg-secondary,#141a24) 85%)}
.ovfd-examples{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 28px),transparent)}
/* 12-12 (the owner: "make taller, less margin top/bot"): the two rows above the cards sit close (they took 110 px of a
   phone's screen before the first card); the cards start sooner. */
.ovs-list .ovfd>.ovfd-examples{padding-top:0;padding-bottom:2px}
.ovs-list .ovfd>.ovfd-chips{padding-top:4px;padding-bottom:4px}
.ovs-list .ovfd .ovfd-list{padding-top:0}
.ovs-list .ovfd .ovfd-day{margin-top:2px}
/* 4.456.0 (the owner's shot of the feed: "consistency and cohesiveness between the feed items and their icons and make them
   way bigger like they should, fill up the available space … a better grid layout … like / rating … looks clean and nice
   visually with animations and effects throughout"). */
.ovfd .ovfd-face,.ovfd .ovfd-post .ovfd-face{width:46px;height:46px;font-size:17px}
.ovfd .ovfd-face.is-site>.ov-appicon{--ova-size:46px}
.ovfd .ovfd-act .ovfd-face,.ovfd .ovfd-tile,.ovfd .ovfd-tile-wrap,.ovfd .ovfd-tile-wrap .ovfd-face{width:46px;height:46px}
.ovfd .ovfd-head{gap:11px}
.ovfd .ovfd-who>b,.ovfd .ovfd-nameline .ovfd-name{font-size:15px}
.ovfd .ov-site-chip.is-badge{font-size:12.5px;line-height:1.3;padding:0 7px 0 2px;margin-right:2px;vertical-align:-.28em}
.ovfd .ov-site-chip.is-badge.is-bare{padding-left:7px}
.ovfd .ov-site-chip.is-badge .ov-mark{width:16px;height:16px}
.ovfd .ovfd-brand-title.ov-site-chip{font-size:15px;padding:2px 11px 2px 3px;background:none;box-shadow:none}
.ovfd .ovfd-brand-title .ov-mark{--ov-mark-size:24px}
.ovfd-lives-pics{margin:2px 0}.ovfd-lives-pics.is-n1{grid-template-columns:minmax(0,1fr)}
.ovfd .ovfd-brand-title.ov-site-chip.is-bare{padding-left:0}
@container (max-width:250px){.ovfd .ov-site-chip .ovsc-long{display:none}.ovfd .ov-site-chip .ovsc-short{display:inline}}
.ovfd-brand{display:inline}
.ovfd-like{position:relative;overflow:visible}
.ovfd-like.is-on{color:#f43f5e}
.ovfd-like.is-on .ovfd-gl{fill:currentColor}
.ovfd-like .ovfd-gl{transition:transform .2s cubic-bezier(.2,1.6,.4,1)}
.ovfd-like:hover .ovfd-gl{transform:scale(calc(1 + .12 * var(--ov-move,1)))}
.ovfd-like.is-pop .ovfd-gl{animation:ovfd-pop .5s cubic-bezier(.2,1.6,.4,1)}
@keyframes ovfd-pop{0%{transform:scale(1)}30%{transform:scale(calc(1 + .5 * var(--ov-move,1)))}60%{transform:scale(calc(1 - .08 * var(--ov-move,1)))}100%{transform:scale(1)}}
.ovfd-spark{position:absolute;left:calc(12px + 9px);top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#f43f5e;pointer-events:none;animation:ovfd-spark .65s cubic-bezier(.2,.8,.3,1) forwards}
.ovfd-spark:nth-child(odd){background:#fb7185}
@keyframes ovfd-spark{0%{transform:rotate(var(--a)) translateX(0) scale(1);opacity:1}100%{transform:rotate(var(--a)) translateX(calc(var(--d) * var(--ov-move,1))) scale(.3);opacity:0}}
html[data-ov-motion=off] .ovfd-like .ovfd-gl,html[data-ov-motion=off] .ovfd-like.is-pop .ovfd-gl{transition:none;animation:none}
.ovfd-post{transition:transform .22s cubic-bezier(.2,.9,.3,1),box-shadow .22s}
@media (hover:hover){.ovfd-post:hover{transform:translateY(calc(-2px * var(--ov-move,1)));box-shadow:0 10px 26px rgba(0,0,0,.22),inset 0 0 0 1px color-mix(in srgb,var(--accent,#3b82f6) 30%,transparent)}}
html[data-ov-motion=off] .ovfd-post,html[data-ov-motion=off] .ovfd-post:hover{transition:none;transform:none}
.ovfd.ovfd--wide{max-width:none;margin-inline:0}
.ovfd .ovfd-list.is-masonry{display:grid;columns:auto;grid-template-columns:repeat(auto-fill,minmax(min(var(--ovfd-col,250px),100%),1fr));grid-auto-rows:4px;row-gap:0;column-gap:14px;align-items:start}
.ovfd .ovfd-list.is-masonry>*{margin:0;break-inside:auto}
.ovfd .ovfd-list.is-masonry>.ovfd-day,.ovfd .ovfd-list.is-masonry>.ovfd-section{grid-column:1/-1}
.ovfd-media .ovfd-ended{left:auto;right:8px}
`;
        document.head.appendChild(st);
    }

    // actorCard(box, o): your Actor's card (or the invitation to make one), drawn by the menu's top since 4.238.0.
    // youCard(box, o) (4.238.0; the owner, 11-13: "merge the actors … this little online thing … move up here … the colors
    // and other settings"): the menu's top sheet: your row (Display, your account's menu) and your Actor's card.
    function youCard(box, o) {
        styles();
        box.textContent = '';
        box.append(meRow(o));
        if (o.token) { const a = h('div', 'ovh-notice'); box.append(a); actor(a, o); }
        if (typeof o.look === 'function') { try { o.look(box); } catch { /* the Display button stays a link */ } }
    }
    // glimpse: true says feed() takes { glimpse } (4.329.0); a page checks it before asking for one.
    root.OpenVibeHome = { home, wallTop, timeline, feed, loadPulse, youCard, actorCard: (box, o) => actor(box, o), _defaultHome: defaultHome, _plans: { rows: plansRows, in: plansIn }, glimpse: true };
})(typeof window !== 'undefined' ? window : globalThis);
