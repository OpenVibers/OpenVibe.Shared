/*!
 * ov-linkcard.js (openvibe-shared 4.320.0; html() and ov-linkcard.css 4.321.0): the card under a chat message that carries a web address, drawn the same on
 * every surface.
 *
 * OpenVibe.Chat reads each address a message carries (server/chat/link-previews.js) and hands the result to every
 * place that shows the message: a room's line carries `embeds`, a stream chat line gets a `chat_embeds` frame a moment
 * later, a room line a `room_message_embeds` frame. Chat's own page drew them; Live's stream chat and the menu's Chat
 * drew nothing (plan §Y.1 A8). They all draw with this now.
 *
 *   OVLinkCard.make(embed, { onHide, hideLabel, play, details, compact })   one card, or null for an embed it will not draw
 *   OVLinkCard.render(host, embeds, { onHide, max })  replaces the cards in `host` (at most `max`, 3); returns the count
 *   OVLinkCard.html(embed, { hideAction, hideLabel })  4.321.0: the same card as HTML, for a server (no document): the
 *                                                     same rules, every field escaped; hideAction (a same-site path)
 *                                                     adds the × as a form post, so it works without JavaScript
 *   OVLinkCard.watch(root)                           drop the picture of a server-drawn card that does not load
 *   OVLinkCard.KINDS, OVLinkCard.CSS                 (ov-linkcard.css is the same stylesheet as a file, for pages that
 *                                                     draw cards on the server; the script injects it otherwise)
 *
 *   embed: { url, title, description?, site_name?, image?, kind?, by?, live?, viewers?, duration?, price?, was?,
 *            published_at?, stats?: { views, likes, comments }, details? }
 *          (link-previews.js's shape; 12-12: a deal's price now and before, a video's length on its picture, a live
 *          stream's viewers beside LIVE; the owner: "interconnect the websites … everything better")
 *
 * 12-28 (the owner on YouTube links in chat: "why isnt there previews / … view count / description / comments"): a video
 * card is a 16:9 picture with its length, the title, the channel and one line of numbers ("1.2M views · 3 years ago ·
 * 48K likes · 2.1K comments"; what is missing is left out). Narrower than about 340 px the picture stands above the words.
 *   play: true      the page allows a youtube-nocookie.com frame: one press on a YouTube picture plays it in the card
 *                   (the frame is made only then, one plays at a time; a frame the page's policy refuses opens YouTube
 *                   in a new tab). Without it the picture is part of the link, as before.
 *   details(url)    → a promise of { about, comments: [{ by, text, likes, published_at }] }: with embed.details === true the
 *                   card gets a small More that opens them (asked once per address). Addresses in them are links, all text.
 *   compact: true   one row: a 64 x 36 picture, the title, "channel · views" (overlays, very narrow panes).
 * A card that plays or opens dispatches `ov-linkcard-size` (bubbles; detail { height, change }) when its height changes,
 * so a chat list can stay pinned to its end.
 *
 * Everything is data: text goes in as text, a link must be https, and a picture must already be on OpenVibe.Media
 * (Chat brings a page's picture there first; a page's own picture is never loaded from the page's site). The whole card
 * opens the address in a new tab (its title is the one link; the rest of the card is its target area); `onHide`, when
 * given, adds a small × that calls it (Chat: the author or a room moderator takes the cards back).
 * Colours are the page's tokens with fallbacks for both modes; the card enters with a short rise that follows
 * html[data-ov-motion] (Calm shortens it, Off has none).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-linkcard.css': '0adc021af6a9' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    if (!root || root.OVLinkCard) return;
    const KINDS = ['link', 'video', 'image', 'live', 'picture', 'design', 'post', 'profile', 'game', 'deal'];
    /** 754 → "12:34", 3720 → "1:02:00"; '' for anything that is not a positive number of seconds. */
    const lengthOf = (v) => { const s = Math.round(Number(v)); if (!Number.isFinite(s) || s <= 0 || s > 360000) return ''; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
    const viewersOf = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? `${n.toLocaleString('en-US')} watching` : ''; };
    const MEDIA = /^https:\/\/openvibe\.media\/[^\s"'<>]+$/;
    const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };
    const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
    const intl = (make) => { try { return make(); } catch { return null; } };
    const SHORT = intl(() => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }));
    const REL = intl(() => new Intl.RelativeTimeFormat('en', { numeric: 'always' }));
    /** 1234567, 'view' → "1.2M views"; '' when it is not a number. */
    const count = (v, word) => { const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) && n >= 0 && SHORT ? `${SHORT.format(n)} ${word}${n === 1 ? '' : 's'}` : ''; };
    const AGES = [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
    /** An ISO time → "3 years ago"; '' when it is not a time or is in the future. */
    const ago = (iso) => {
        const s = (Date.now() - Date.parse(iso)) / 1000;
        if (!Number.isFinite(s) || s < -60 || !REL) return '';
        const [size, unit] = AGES.find(([k]) => s >= k) || [];
        return size ? REL.format(-Math.floor(s / size), unit) : 'just now';
    };
    const statsOf = (e) => (e.stats && typeof e.stats === 'object' ? e.stats : {});
    /** A video's one line: views, age, likes, comments, each left out (with its dot) when it is missing or does not fit. */
    const numbers = (e) => { const s = statsOf(e); return [count(s.views, 'view'), ago(e.published_at), count(s.likes, 'like'), count(s.comments, 'comment')].filter(Boolean).map((t, i) => (i ? ` · ${t}` : t)); };
    /** The eleven-letter id of a YouTube video address, or ''. */
    const youtubeOf = (href) => {
        let u; try { u = new URL(href); } catch { return ''; }
        const h = u.hostname.replace(/^(www|m)\./, '');
        const id = h === 'youtu.be' ? u.pathname.split('/')[1]
            : h === 'youtube.com' ? (u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(shorts|live|embed)\/([^/]+)/.exec(u.pathname) || [])[2]) : '';
        return /^[\w-]{11}$/.test(id || '') ? id : '';
    };
    /** What make() and html() both draw: the site line, the numbers, the description, the length, the price. */
    const partsOf = (e, href, kind, o) => {
        const full = !o.compact, by = text(e.by, 60), watching = e.live === true ? viewersOf(e.viewers) : '';
        const from = o.compact && by ? { name: by, address: false } : siteOf(e, href);
        const rest = (o.compact ? [kind === 'video' ? count(statsOf(e).views, 'view') : '', watching] : [by ? `by ${by}` : '', watching]).filter(Boolean);
        const nums = full && kind === 'video' ? numbers(e) : [];
        return { full, from, rest, nums, line: full && !nums.length ? text(e.description, 300) : '', len: full && kind === 'video' ? lengthOf(e.duration) : '', price: full ? text(e.price, 24) : '' };
    };
    const classOf = (pic, kind, o) => 'ovlc' + (pic ? (kind === 'video' && !o.compact ? ' ovlc-vid' : '') : ' ovlc-plain') + (o.compact ? ' ovlc-compact' : '');
    /**
     * The card's site: the name the page gives itself, as written, or else its address. 12-23 (Ask 47, the owner: links
     * written like the brand, GitHub.com, PayPal.com, OpenVibe.Video): the address is marked data-ov-address, so
     * link-names.js writes it as its site does (now when it is loaded, else when the navbar loads it); an address it does
     * not know stays as typed.
     */
    const siteOf = (e, href) => {
        const named = text(e.site_name, 60);
        if (named) return { name: named, address: false };
        let host = '';
        try { host = new URL(href).hostname.replace(/^www\./, ''); } catch { return { name: '', address: false }; }
        const L = root.OVLinkNames;
        return { name: L && typeof L.text === 'function' ? L.text(host) : host, address: true };
    };

    const CSS = `
.ovlc { --ovlc-bg: var(--bg-card, var(--surface, #131c2e)); --ovlc-line: var(--border, rgba(148, 163, 184, .22));
  --ovlc-text: var(--text-primary, #e6edf7); --ovlc-muted: var(--text-secondary, #96a7c2); --ovlc-accent: var(--accent, #4f8cff);
  --ovlc-live: var(--danger, #ef4444);
  position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px;
  box-sizing: border-box; width: 100%; max-width: 440px; margin: 6px 0 2px; padding: 8px 10px 8px 8px;
  border: 1px solid var(--ovlc-line); border-radius: 12px; background: var(--ovlc-bg); color: var(--ovlc-text);
  font: inherit; text-align: left; transition: border-color .15s, transform .15s, box-shadow .15s;
  animation: ovlc-in .28s cubic-bezier(.2, .8, .2, 1) both; }
html[data-theme-mode="light"] .ovlc { --ovlc-bg: var(--bg-card, var(--surface, #ffffff)); --ovlc-line: var(--border, rgba(15, 23, 42, .14));
  --ovlc-text: var(--text-primary, #0f172a); --ovlc-muted: var(--text-secondary, #475569); }
.ovlc.ovlc-plain { grid-template-columns: minmax(0, 1fr); padding-left: 12px; }
.ovlc:hover, .ovlc:focus-within { border-color: color-mix(in srgb, var(--ovlc-accent) 55%, var(--ovlc-line)); box-shadow: 0 6px 18px -12px rgba(0, 0, 0, .55); transform: translateY(-1px); }
.ovlc-pic { position: relative; width: 64px; height: 64px; border-radius: 9px; overflow: hidden; background: color-mix(in srgb, var(--ovlc-muted) 18%, transparent); }
.ovlc[data-kind="video"] .ovlc-pic, .ovlc[data-kind="live"] .ovlc-pic { width: 96px; height: 54px; }
.ovlc-pic > img { display: block; width: 100%; height: 100%; object-fit: cover; }
.ovlc-play { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; pointer-events: none; }
.ovlc-play > svg { width: 22px; height: 22px; filter: drop-shadow(0 1px 3px rgba(0, 0, 0, .6)); }
.ovlc-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ovlc-len { position: absolute; right: 4px; bottom: 4px; padding: 0 4px; border-radius: 4px; background: rgba(0, 0, 0, .72); color: #fff; font-size: 11px; font-weight: 700; line-height: 16px; font-variant-numeric: tabular-nums; pointer-events: none; }
.ovlc-price { margin: 1px 0 0; display: flex; align-items: baseline; gap: 6px; font-size: 14px; line-height: 1.3; }
.ovlc-price b { color: var(--success-text, var(--success, #22c55e)); font-weight: 800; }
.ovlc-price s { color: var(--ovlc-muted); font-size: 12.5px; }
.ovlc-site { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--ovlc-muted); font-size: 12px; line-height: 1.3; }
.ovlc-site > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovlc-live { flex: 0 0 auto; padding: 1px 6px; border-radius: 999px; background: var(--ovlc-live); color: #fff; font-size: 12px; font-weight: 700; letter-spacing: .04em; }
.ovlc-title { color: var(--ovlc-text); font-size: 14px; font-weight: 600; line-height: 1.3; text-decoration: none;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ovlc-title::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.ovlc-title:focus-visible { outline: none; }
.ovlc:has(.ovlc-title:focus-visible) { outline: 2px solid var(--ovlc-accent); outline-offset: 2px; }
.ovlc-line { margin: 0; color: var(--ovlc-muted); font-size: 12.5px; line-height: 1.35;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ovlc-hide { position: absolute; top: -8px; right: -8px; z-index: 1; display: grid; place-items: center; width: 24px; height: 24px; padding: 0;
  border: 1px solid var(--ovlc-line); border-radius: 999px; background: var(--ovlc-bg); color: var(--ovlc-muted); font: 600 14px/1 system-ui, sans-serif;
  cursor: pointer; opacity: 0; transition: opacity .15s, color .15s, border-color .15s; }
.ovlc:hover .ovlc-hide, .ovlc:focus-within .ovlc-hide, .ovlc-hide:focus-visible { opacity: 1; }
.ovlc-hide:hover, .ovlc-hide:focus-visible { color: var(--ovlc-text); border-color: var(--ovlc-accent); }
.ovlc-hide::before { content: ""; position: absolute; inset: -10px; }
.ovlc-hide-form { display: contents; }
.ovlc-vid:not(.ovlc-plain) { display: flex; flex-wrap: wrap; row-gap: 8px; }
.ovlc.ovlc-vid > .ovlc-pic { flex: 1 0 128px; width: auto; height: auto; aspect-ratio: 16 / 9; }
.ovlc-vid > .ovlc-body { flex: 999 1 180px; }
.ovlc.ovlc-vid > .ovlc-frame { flex-basis: 100%; z-index: 1; }
.ovlc-frame > iframe { display: block; width: 100%; height: 100%; border: 0; }
.ovlc-vid .ovlc-play > svg { box-sizing: border-box; width: 40px; height: 40px; padding: 10px 9px 10px 11px; border-radius: 999px; background: rgba(0, 0, 0, .55); }
button.ovlc-pic { z-index: 1; padding: 0; border: 0; color: inherit; font: inherit; cursor: pointer; }
.ovlc-pic:focus-visible, .ovlc-more:focus-visible, .ovlc-about:focus-visible { outline: 2px solid var(--ovlc-accent); outline-offset: 2px; }
.ovlc-vid .ovlc-site, .ovlc-compact .ovlc-site { order: 1; }
.ovlc-nums { order: 2; display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; color: var(--ovlc-muted); font-size: 12px; line-height: 18px; }
.ovlc-stats { display: flex; flex-wrap: wrap; min-width: 0; height: 18px; overflow: hidden; font-variant-numeric: tabular-nums; }
.ovlc-stats > span { white-space: pre; }
.ovlc-vid .ovlc-line { order: 3; -webkit-line-clamp: 1; }
.ovlc-more { position: relative; z-index: 1; flex: none; margin-left: auto; padding: 0 8px; border: 1px solid var(--ovlc-line); border-radius: 999px;
  background: transparent; color: var(--ovlc-text); font: inherit; font-size: 12px; font-weight: 600; line-height: 16px; cursor: pointer; }
.ovlc-more:hover, .ovlc-more[aria-expanded="true"] { border-color: var(--ovlc-accent); }
.ovlc-about { flex: 1 1 100%; grid-column: 1 / -1; position: relative; z-index: 1; max-height: 240px; overflow: auto; padding-top: 8px;
  border-top: 1px solid var(--ovlc-line); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
.ovlc-about p { margin: 0 0 8px; white-space: pre-line; }
.ovlc-about ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.ovlc-about small, .ovlc-about .ovlc-about-h { display: block; color: var(--ovlc-muted); font-size: 12px; font-weight: 600; }
.ovlc-about a { color: var(--ovlc-accent); }
.ovlc.ovlc-compact { gap: 8px; margin: 4px 0 2px; padding: 4px 8px 4px 4px; border-radius: 10px; }
.ovlc.ovlc-compact.ovlc-plain { padding-left: 10px; }
.ovlc.ovlc-compact .ovlc-pic { width: 64px; height: 36px; border-radius: 6px; }
.ovlc-compact .ovlc-title { -webkit-line-clamp: 1; font-size: 13px; }
.ovlc-compact .ovlc-play > svg { width: 16px; height: 16px; }
@media (pointer: coarse) { .ovlc-more::before { content: ""; position: absolute; inset: -14px -4px; } }
@media (hover: none) { .ovlc-hide { opacity: 1; } }
@keyframes ovlc-in { from { opacity: 0; transform: translateY(calc(6px * var(--ov-move, 1))); } }
html[data-ov-motion="calm"] .ovlc { animation-duration: .18s; }
html[data-ov-motion="off"] .ovlc { animation: none; transition: none; }
html[data-ov-motion="off"] .ovlc:hover, html[data-ov-motion="off"] .ovlc:focus-within { transform: none; }
`;
    function css() { cssLink('ov-linkcard-css', 'ov-linkcard.css', CSS_REV['ov-linkcard.css']); }
    function el(tag, cls, content) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (content != null) n.textContent = content;
        return n;
    }
    const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>';

    // ── a video that plays in its card, and its description and comments ──
    const FRAME = 'https://www.youtube-nocookie.com';
    let playing = null, heard = false, seq = 0, sizer = null;
    const asked = new Map();
    function stop() { const p = playing; playing = null; if (p && p.frame.isConnected) p.frame.replaceWith(p.box); }
    function play(box, id, title, href) {
        stop();
        const frame = el('div', 'ovlc-pic ovlc-frame'), f = document.createElement('iframe');
        f.src = `${FRAME}/embed/${id}?autoplay=1&playsinline=1&rel=0`;
        f.title = title; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
        f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
        frame.appendChild(f); box.replaceWith(frame); f.focus();
        playing = { frame, box, href };
        // A page whose policy refuses the frame: the picture comes back and YouTube opens in a new tab.
        if (!heard) {
            heard = true;
            document.addEventListener('securitypolicyviolation', (ev) => {
                if (!playing || !String(ev.blockedURI || '').startsWith(FRAME)) return;
                const to = playing.href; stop(); root.open(to, '_blank', 'noopener');
            });
        }
    }
    /** Text with its https addresses as links; never markup. */
    function linked(n, s) {
        s.split(/(https:\/\/[^\s<>"]+)/).forEach((part, i) => {
            const u = i % 2 ? part.replace(/[).,!?;:'"]+$/, '') : '', to = u && httpsUrl(u);
            if (!to) { if (part) n.appendChild(document.createTextNode(part)); return; }
            const a = el('a', '', u); a.href = to; a.target = '_blank'; a.rel = 'noopener nofollow ugc';
            n.appendChild(a);
            if (u.length < part.length) n.appendChild(document.createTextNode(part.slice(u.length)));
        });
        return n;
    }
    function fill(box, d) {
        box.removeAttribute('aria-busy'); box.replaceChildren();
        const about = d && typeof d.about === 'string' ? d.about.trim().slice(0, 1500) : '';
        if (about) box.appendChild(linked(el('p'), about));
        const list = (d && Array.isArray(d.comments) ? d.comments : []).filter((c) => c && text(c.text, 300)).slice(0, 5);
        if (list.length) {
            box.appendChild(el('p', 'ovlc-about-h', 'Top comments'));
            const ul = el('ul');
            for (const c of list) {
                const li = el('li');
                li.appendChild(el('small', '', [text(c.by, 60), count(c.likes, 'like'), ago(c.published_at)].filter(Boolean).join(' · ')));
                li.appendChild(linked(el('span'), String(c.text).trim().slice(0, 300)));
                ul.appendChild(li);
            }
            box.appendChild(ul);
        }
        if (!box.firstChild) box.appendChild(el('p', '', 'No description or comments.'));
    }
    function more(card, b, href, title, ask) {
        const say = (on) => { b.textContent = on ? 'Less' : 'More'; b.setAttribute('aria-label', `${on ? 'Less' : 'More'} about ${title}`); b.setAttribute('aria-expanded', String(on)); };
        const open = card.querySelector(':scope > .ovlc-about');
        if (open) { open.remove(); say(false); return; }
        const box = el('div', 'ovlc-about');
        box.id = `ovlc-about-${++seq}`; box.tabIndex = 0; box.setAttribute('role', 'region'); box.setAttribute('aria-label', `About ${title}`);
        box.setAttribute('aria-busy', 'true'); box.appendChild(el('p', '', 'Loading…'));
        card.insertBefore(box, card.querySelector(':scope > .ovlc-hide'));
        b.setAttribute('aria-controls', box.id); say(true);
        if (!asked.has(href)) asked.set(href, Promise.resolve().then(() => ask(href)));
        asked.get(href).then((d) => fill(box, d), () => { asked.delete(href); box.removeAttribute('aria-busy'); box.replaceChildren(el('p', '', 'The details did not load. Close this and press More to try again.')); });
    }
    /** A card that grows or shrinks tells its list, so a chat that was at its end can stay there. */
    function sized(card) {
        if (typeof ResizeObserver !== 'function') return;
        sizer = sizer || new ResizeObserver((all) => {
            for (const x of all) {
                if (!x.target.isConnected) { sizer.unobserve(x.target); continue; }
                const h = Math.round(x.target.getBoundingClientRect().height), was = x.target.__ovlcH;
                x.target.__ovlcH = h;
                if (was != null && was !== h) x.target.dispatchEvent(new CustomEvent('ov-linkcard-size', { bubbles: true, detail: { height: h, change: h - was } }));
            }
        });
        sizer.observe(card);
    }

    /** One card, or null: an embed needs a title and an https address. */
    function make(e, opts) {
        const o = opts || {};
        if (!e || typeof e !== 'object' || typeof document === 'undefined') return null;
        const title = text(e.title, 200);
        const href = httpsUrl(e.url);
        if (!title || !href) return null;
        css();
        const kind = KINDS.includes(e.kind) ? e.kind : 'link';
        const pic = typeof e.image === 'string' && MEDIA.test(e.image) ? httpsUrl(e.image) : '';
        const P = partsOf(e, href, kind, o);
        const card = el('div', classOf(pic, kind, o));
        card.dataset.kind = kind;
        const yt = o.play === true && P.full && kind === 'video' ? youtubeOf(href) : '';
        const want = P.full && e.details === true && typeof o.details === 'function';
        if (pic) {
            const box = el(yt ? 'button' : 'span', 'ovlc-pic');
            if (yt) {
                box.type = 'button'; box.setAttribute('aria-label', `Play ${title}`);
                box.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); play(box, yt, title, href); });
            }
            const img = document.createElement('img');
            img.src = pic; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
            img.referrerPolicy = 'no-referrer';
            // A picture that will not load leaves the words alone, not a broken frame.
            img.addEventListener('error', () => { box.remove(); card.classList.add('ovlc-plain'); }, { once: true });
            box.appendChild(img);
            if (kind === 'video' || kind === 'live') { const mark = el('span', 'ovlc-play'); mark.innerHTML = PLAY; box.appendChild(mark); }
            if (P.len) box.appendChild(el('span', 'ovlc-len', P.len));
            card.appendChild(box);
        }
        const body = el('span', 'ovlc-body');
        const site = el('span', 'ovlc-site');
        if (e.live === true) site.appendChild(el('span', 'ovlc-live', 'LIVE'));
        const from = P.from, rest = P.rest;
        const said = el('span');
        if (from.address) { const at = el('span', '', from.name); at.setAttribute('data-ov-address', ''); said.appendChild(at); } else if (from.name) said.textContent = from.name;
        if (rest.length) said.appendChild(document.createTextNode((from.name ? ' · ' : '') + rest.join(' · ')));
        site.appendChild(said);
        body.appendChild(site);
        const link = el('a', 'ovlc-title', title);
        link.href = href; link.target = '_blank'; link.rel = 'noopener nofollow ugc';
        body.appendChild(link);
        if (P.price) { const pr = el('p', 'ovlc-price'); pr.appendChild(el('b', '', P.price)); const was = text(e.was, 24); if (was) pr.appendChild(el('s', '', was)); body.appendChild(pr); }
        if (P.nums.length || want) {
            const row = el('p', 'ovlc-nums');
            if (P.nums.length) { const list = el('span', 'ovlc-stats'); for (const t of P.nums) list.appendChild(el('span', '', t)); row.appendChild(list); }
            if (want) {
                const b = el('button', 'ovlc-more', 'More');
                b.type = 'button'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', `More about ${title}`);
                b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); more(card, b, href, title, o.details); });
                row.appendChild(b);
            }
            body.appendChild(row);
        }
        if (P.line) body.appendChild(el('p', 'ovlc-line', P.line));
        card.appendChild(body);
        if (typeof o.onHide === 'function') {
            const label = text(o.hideLabel, 60) || 'Hide this preview';
            const b = el('button', 'ovlc-hide', '×');
            b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
            b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); o.onHide(e, card); });
            card.appendChild(b);
        }
        if (yt || want) sized(card);
        return card;
    }

    /** The cards of one message: the old ones in `host` go, the new list (at most `max`) is drawn. */
    function render(host, embeds, opts) {
        if (!host || typeof host.querySelectorAll !== 'function') return 0;
        for (const old of host.querySelectorAll(':scope > .ovlc')) old.remove();
        const o = opts || {};
        const max = Math.max(0, Math.min(10, Number(o.max) || 3));
        let n = 0;
        for (const e of Array.isArray(embeds) ? embeds : []) {
            if (n >= max) break;
            const card = make(e, o);
            if (card) { host.appendChild(card); n += 1; }
        }
        return n;
    }

    const escHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    /** The card as HTML for a server: the same markup make() builds, or '' for an embed it will not draw. */
    function html(e, opts) {
        const o = opts || {};
        if (!e || typeof e !== 'object') return '';
        const title = text(e.title, 200);
        const href = httpsUrl(e.url);
        if (!title || !href) return '';
        const kind = KINDS.includes(e.kind) ? e.kind : 'link';
        const pic = typeof e.image === 'string' && MEDIA.test(e.image) ? httpsUrl(e.image) : '';
        const { from, rest, nums, line, len, price } = partsOf(e, href, kind, o);
        const site = (from.address ? `<span data-ov-address>${escHtml(from.name)}</span>` : escHtml(from.name))
            + escHtml((from.name && rest.length ? ' · ' : '') + rest.join(' · '));
        const was = price ? text(e.was, 24) : '';
        const hide = typeof o.hideAction === 'string' && /^\/[^/\\]/.test(o.hideAction) ? o.hideAction : '';
        const label = text(o.hideLabel, 60) || 'Hide this preview';
        return `<div class="${classOf(pic, kind, o)}" data-kind="${kind}">`
            + (pic ? `<span class="ovlc-pic"><img src="${escHtml(pic)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ovlc-pic>`
                + (kind === 'video' || kind === 'live' ? `<span class="ovlc-play">${PLAY}</span>` : '') + (len ? `<span class="ovlc-len">${escHtml(len)}</span>` : '') + '</span>' : '')
            + '<span class="ovlc-body"><span class="ovlc-site">'
            + (e.live === true ? '<span class="ovlc-live">LIVE</span>' : '') + `<span>${site}</span></span>`
            + `<a class="ovlc-title" href="${escHtml(href)}" target="_blank" rel="noopener nofollow ugc">${escHtml(title)}</a>`
            + (price ? `<p class="ovlc-price"><b>${escHtml(price)}</b>${was ? `<s>${escHtml(was)}</s>` : ''}</p>` : '')
            + (nums.length ? `<p class="ovlc-nums"><span class="ovlc-stats">${nums.map((t) => `<span>${escHtml(t)}</span>`).join('')}</span></p>` : '')
            + (line ? `<p class="ovlc-line">${escHtml(line)}</p>` : '') + '</span>'
            + (hide ? `<form class="ovlc-hide-form" method="post" action="${escHtml(hide)}"><input type="hidden" name="hidden" value="1">`
                + `<button type="submit" class="ovlc-hide" title="${escHtml(label)}" aria-label="${escHtml(label)}">×</button></form>` : '')
            + '</div>';
    }

    /** A server-drawn card whose picture does not load keeps its words, not a broken frame. */
    function watch(scope) {
        if (typeof document === 'undefined') return;
        const all = (scope || document).querySelectorAll ? (scope || document).querySelectorAll('img[data-ovlc-pic]') : [];
        for (const img of all) {
            if (img.__ovlcWatched) continue;
            img.__ovlcWatched = true;
            const drop = () => { const box = img.closest('.ovlc-pic'); const card = img.closest('.ovlc'); if (box) box.remove(); if (card) card.classList.add('ovlc-plain'); };
            if (img.complete && img.naturalWidth === 0) drop(); else img.addEventListener('error', drop, { once: true });
        }
    }
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => watch(document), { once: true });
        else watch(document);
    }

    const api = Object.freeze({ KINDS, CSS, make, render, html, watch, version: '4.321.0' });
    root.OVLinkCard = api;
    if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
