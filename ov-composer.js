/**
 * ov-composer.js (openvibe-shared 4.201.0): one composer on every site. Ask 349, the owner: "how come on this composer
 * there's no file attaching system and all the other features … a better composer system unified across all sites …
 * moddable and fully customizable". ov-thread.js loads it for each thread.composer() form, and a site's own box joins
 * with OpenVibeComposer.enhance(form). The form's markup and its submit stay the site's; this adds:
 *   - files: the + menu, a paste, a drop; each one a chip above the box (a picture's thumbnail, the name and size, ×).
 *     A long paste becomes a text file, which you can put back in the box. Files go with the form (multipart); where a
 *     mod gives upload(file, onProgress), they go ahead of it, the chip shows the progress, and the form carries the ids;
 *   - "/" for commands (the site's, its mods', your own snippets) and "@" for mentions (the mods' sources);
 *   - voice, where the browser can listen; a draft kept per box until it is sent; Ctrl/⌘+B, I, E for bold, italic and
 *     code; the count near the box's limit;
 *   - your settings (what sends, voice, compact, your snippets), from "/settings" or the slash list's last row.
 *
 * 4.215.0, composer v2: OpenVibeComposer.mount(host, { preset: 'post' | 'chat' | 'agent' | 'comment', … }) draws a whole
 * composer (see mount() below); OpenVibeComposer.tool(id, spec) adds or replaces a tool module for every box.
 *
 * Mods (a site, or a script on it): OpenVibeComposer.mod({
 *   id, match(form) → bool,                         which boxes it joins (all when absent)
 *   tools: [{ id, label, path (24-unit path data), run(ctx) }],
 *   commands: [{ name, hint, insert } | { name, hint, run(ctx) }],
 *   mentions: { search(q) → Promise<[{ label, handle, sub, avatar, insert }]> },
 *   upload(file, onProgress) → Promise<{ id }>,      files go to the site's store before the send
 *   beforeSend(ctx) → false to hold the send })
 * ctx: { form, text, value, set(v), insert(s), files(), alt(file), altSource(file, written), caption(file), add(files), note(s),
 *   send() }. altSource says who wrote a picture's description: 'ai' (what Caption it gave), 'person', or '' (none).
 * Events on the form: ovc:file-added and ovc:file-removed { file, chip }, ovc:caption { file, chip, alt, caption, tags },
 *   ovc:file-changed { file, was, chip } when a smaller copy takes a picture's place (data-ovc-resize).
 * A box its page sends by script (a chat, an agent's run): form.__ovc.files() → the files (File objects), uploads(): the
 * ids a mod's upload gave, clear() after the send (the text, the chips, the draft); a form 'reset' clears the same.
 * A site without script says the same in data: data-ovt-commands='[{"name","hint","insert"}]', data-ovc-max-files,
 * data-ovc-max-mb, data-ovc-no-draft, data-ovc-media (4.247.0: the files go to Media's composer attachments).
 * data-ovc-no-more drops the + and data-ovc-no-files the file chips: a search box takes words, typed or spoken.
 *
 * 4.241.0, the +: one sheet of what you can add. Big tiles first (Camera, Photos, Files), then rows (Paste, Screenshot,
 * the phone's own camera app, Share to an app, Timer, GitHub, the mods' tools, what a narrow row hides). A phone gets
 * it as a sheet from the bottom (swipe it down, or tap outside); a wide screen as a panel under the box's row.
 *   Which ones: mount(host, { plus: { tiles: [ids], rows: [ids], only } }), the form's data-ovc-plus='{"tiles":…}',
 *   or the site's OpenVibeComposer.configure({ plus }); `only: true` leaves out the extras not named.
 *   A tool says where it fits: OpenVibeComposer.tool(id, { label, sub, tile, path, accept, capture, when(env), run })
 *   (env: files, anyFile, touch, camera, screen, share, clip). A tool with `accept` (and `capture`) is a file picker:
 *   on Android, a picker with no `accept` is the system's Choose an action (Camera, Camcorder, Files).
 */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers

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

    if (root.OpenVibeComposer || typeof document === 'undefined') return;

    // 4.203.0: the composer carries its own look (it was in thread.css), so any box on any page gets it: the Dock's
    // Vibe and Code boxes included. Injected once, before the first box is joined.
    function styles() { cssLink('ovc-styles', 'ov-composer.css', COMPOSER_REV['ov-composer.css']); }
    const mods = [];
    // 4.202.0: your settings open in the one window (ov-window.js: a sheet on a phone, swiped down to close), loaded
    // from beside this file; without it, a plain <dialog>.
    const COMPOSER_REV = { 'ov-window.js': '2bdef0b671fe', 'ov-capture.js': '4f2b47480685', 'ov-picker.js': '38d9abc082e4', 'ov-emotes.js': '34067c23acef', 'ov-composer.css': '451ce641409d' };
    const selfSrc = (document.currentScript && document.currentScript.src) || '';
    // 4.383.0: the form a tool's panel goes in is the one its button is in now. A site that mounts the composer and moves
    // its parts into its own server form (OpenVibe.Community's composer.js) left the composer's form detached and empty,
    // and the Emoji, GIF and tool panels were added there, off the page: Emoji opened nothing (Codex 12-09).
    function homeForm(node, form) {
        const f = node && node.isConnected && typeof node.closest === 'function' ? node.closest('form') : null;
        return f || form;
    }
    // 4.384.0: a tool's panel opens above the box when it fits on screen; when it would start above the top (a reply box
    // low in a long server form, Codex 12-09 on openvibe.community: the Emoji panel's top at y -28, its first row behind
    // the site bar) it opens under the button that opened it, as tall as the screen allows.
    function fitPanel(panel, button, form) {
        if (!panel || panel.hidden || typeof panel.getBoundingClientRect !== 'function') return;
        panel.style.top = ''; panel.style.bottom = ''; panel.style.maxHeight = ''; panel.style.boxSizing = '';
        const bar = document.querySelector('.openvibe-navbar, #navbar-mount nav');
        const ceiling = Math.max(0, bar && bar.getBoundingClientRect ? bar.getBoundingClientRect().bottom : 0) + 6;
        // 4.385.0: the floor is the app's bottom bar on a phone, not the screen's edge (Codex 12-09 at 390: the Emoji
        // panel ended under the bar and the GIF search sat behind it).
        // 4.387.0: the bar's resting place, not where it is this moment. The Add sheet (body.ov-panel-open) slides the
        // bar off the screen and it comes back once the sheet closes: a GIF panel opened from the sheet was fitted to
        // the whole screen and then ended 50 px under the bar (Codex 12-09 on openvibe.community at 390). A transform
        // does not change offsetHeight, so the window less the bar's height is where its top will be.
        const appbar = document.querySelector('.ovnav-appbar');
        const vh = window.innerHeight || document.documentElement.clientHeight;
        const floor = () => {
            if (!appbar || getComputedStyle(appbar).display === 'none') return vh - 8;
            const h = appbar.offsetHeight || 0;
            return (h > 0 ? vh - h : vh) - 8;
        };
        const r = panel.getBoundingClientRect();
        // Judged by the height the panel will grow to (its own max-height, at most 420 px), not by how tall it is before
        // its results load: an empty GIF panel fitted above, then grew off the top (Codex 12-09).
        const cap = parseFloat(getComputedStyle(panel).maxHeight);
        const tall = Math.min(420, Math.max(r.height, Number.isFinite(cap) ? cap : r.height));
        // Where it opens by itself is kept only when all of it is on the screen, between the two bars. 4.387.0 (Codex
        // 12-09 on openvibe.community, Add then GIF at 390: the panel opened at 887-1302 px, under an 844 px screen):
        // the check only asked whether it fit above its bottom, and a panel whose bottom is below the screen passed.
        if ((r.bottom - tall >= ceiling && r.bottom <= floor()) || !button || typeof button.getBoundingClientRect !== 'function') return;
        // The anchor: the button when it is the composer's own and has a box; a row of the Add sheet (outside the
        // composer, gone once the sheet closes) or a button the phone layout hides gives way to the composer's tool row.
        const own = typeof form.contains === 'function' && form.contains(button);
        const anchor = own && button.getClientRects && button.getClientRects().length ? button : (form.querySelector('.ovt-c-row') || form);
        let b = anchor.getBoundingClientRect();
        // Too little room under it: the page scrolls up first, as far as it can, so the panel opens with its search and
        // first row in sight.
        const short = (b.bottom + 8 + tall) - floor();
        if (short > 0 && typeof window.scrollBy === 'function') { window.scrollBy(0, short); b = anchor.getBoundingClientRect(); }
        const f = form.getBoundingClientRect();
        const below = floor() - (b.bottom + 8);
        const above = (b.top - 8) - ceiling;
        panel.style.boxSizing = 'border-box';   // the cap counts the panel's padding and border too
        // A box that cannot scroll any further (the page's end, a fixed composer): the side with more room, above when
        // below is short of what the panel needs.
        if (below < Math.min(tall, 240) && above > below) {
            const h = Math.max(160, Math.floor(Math.min(above, tall)));
            panel.style.bottom = 'auto';
            panel.style.top = `${Math.round(b.top - f.top - 8 - h)}px`;
            panel.style.maxHeight = `${h}px`;
            panel.style.height = '';
            return;
        }
        panel.style.bottom = 'auto';
        panel.style.top = `${Math.round(b.bottom - f.top + 8)}px`;
        panel.style.maxHeight = `${Math.max(160, Math.floor(Math.min(below, tall)))}px`;
    }
    // 4.382.0 (plan 2.4): OpenVibe's emotes for the Emoji panel, from ov-emotes.js beside this file.
    function needEmotes() {
        return new Promise((ok) => {
            if (root.OVEmotes) return ok(root.OVEmotes);
            const m = /^(https?:\/\/[^?#]*\/)ov-composer(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m) return ok(null);
            const sc = document.createElement('script');
            sc.src = m[1] + 'ov-emotes.js' + (COMPOSER_REV['ov-emotes.js'] ? '?v=' + COMPOSER_REV['ov-emotes.js'] : '');
            sc.onload = () => ok(root.OVEmotes || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
    }
    // Whose "My emotes" a panel may show (Shared#913). Every confirmed identity change (the navbar's session answer with
    // another person or none) and every account switch or auth change starts a new session generation: a private read
    // lands only in the generation it was sent in, and the rows already drawn go at once, open panel or closed. The
    // public sets are nobody's and stay.
    const emotePanels = new Set();
    const mineSession = { gen: 0, who: undefined };
    const whoOf = (u) => (u ? String(subjectOf(u) || u.id || u.subject_id || u.sub || u.username || '?') : '');
    function mineIdentityChanged(signedIn) {
        mineSession.gen += 1;
        emotePanels.forEach((p) => { if (!p.isConnected) emotePanels.delete(p); else p._ovMineReset(signedIn); });
    }
    let watchingIdentity = false;
    function watchIdentity() {
        if (watchingIdentity || typeof document === 'undefined' || !document.addEventListener) return;
        watchingIdentity = true;
        document.addEventListener('openvibe-navbar-auth', (e) => {
            const who = whoOf(e && e.detail && e.detail.user);
            if (who === mineSession.who) return;
            mineSession.who = who;
            mineIdentityChanged(!!who);
        });
        // A switch or an auth change says who no longer, only that it changed: until the navbar confirms, nobody's.
        const unknown = () => { mineSession.who = undefined; mineIdentityChanged(false); };
        for (const t of ['openvibe-auth-changed', 'openvibe-switch-account']) {
            document.addEventListener(t, unknown);
            if (root.addEventListener && root !== document) root.addEventListener(t, unknown);
        }
    }
    function needWindow() {
        return new Promise((ok) => {
            if (root.OVWindow) return ok(root.OVWindow);
            const m = /^(https?:\/\/[^?#]*\/)ov-composer(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m) return ok(null);
            const sc = document.createElement('script');
            sc.src = m[1] + 'ov-window.js' + (COMPOSER_REV['ov-window.js'] ? '?v=' + COMPOSER_REV['ov-window.js'] : '');
            sc.onload = () => ok(root.OVWindow || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
    }
    // 4.264.0 (plan §AD.8 step 4; the owner: "the drop downs … not custom animations"): every choice in the box opens
    // OpenVibePicker (ov-picker.js), loaded from beside this file when a box mounts; until it has loaded, the browser's
    // own list still works.
    let pickerAsked = null;
    function needPicker() {
        if (root.OpenVibePicker) return Promise.resolve(root.OpenVibePicker);
        if (pickerAsked) return pickerAsked;
        pickerAsked = new Promise((ok) => {
            const m = /^(https?:\/\/[^?#]*\/)ov-composer(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m) return ok(null);
            const sc = document.createElement('script');
            sc.src = m[1] + 'ov-picker.js' + (COMPOSER_REV['ov-picker.js'] ? '?v=' + COMPOSER_REV['ov-picker.js'] : '');
            sc.onload = () => ok(root.OpenVibePicker || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
        return pickerAsked;
    }
    // 4.217.0: the camera button opens the shared capture core (ov-capture.js, OVCapture), loaded from beside this file.
    function needCapture() {
        return new Promise((ok) => {
            if (root.OVCapture && root.OVCapture.version >= 2) return ok(root.OVCapture);
            const m = /^(https?:\/\/[^?#]*\/)ov-composer(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
            if (!m) return ok(root.OVCapture || null);
            const sc = document.createElement('script');
            sc.src = m[1] + 'ov-capture.js' + (COMPOSER_REV['ov-capture.js'] ? '?v=' + COMPOSER_REV['ov-capture.js'] : '');
            sc.onload = () => ok(root.OVCapture || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
    }
    // 4.217.0: a picture bigger than the box wants (data-ovc-resize, the long side in pixels; mount(): 2560, an agent's
    // 1568 as the agents portal sent them) is made smaller here before it uploads. GIFs and SVGs are left alone.
    async function shrink(file, max) {
        if (!max || !/^image\/(jpeg|png|webp)$/.test(file.type || '') || typeof createImageBitmap !== 'function') return file;
        let bmp = null;
        try { bmp = await createImageBitmap(file); } catch { return file; }
        const long = Math.max(bmp.width, bmp.height);
        if (long <= max) { if (bmp.close) bmp.close(); return file; }
        const k = max / long, w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
        if (bmp.close) bmp.close();
        const blob = await new Promise((r) => canvas.toBlob(r, file.type, 0.9));
        if (!blob || blob.size >= file.size) return file;
        try { return new File([blob], file.name, { type: file.type, lastModified: file.lastModified }); } catch { return file; }
    }
    // 4.241.0: the +'s glyphs, the registry's line drawings (glyphs.js), and what a site chose for its boxes' +.
    const GL = {
        camera: '<path d="M3.5 8h3.4l1.8-2.8h6.6L17.1 8h3.4v11.5h-17Z"/><circle cx="12" cy="13.3" r="3.4"/>',
        image: '<rect x="3.5" y="5.4" width="16.7" height="13" rx="2.8"/><circle cx="9.1" cy="10" r="1.5"/><path d="M20.3 15.6l-4.7-4.7l-7.4 7.4"/>',
        file: '<path d="M6.4 3.5h7.6l3.8 3.8v13.2H6.4Z"/><path d="M13.9 3.5v3.8h3.8"/>',
        folder: '<path d="M3.8 7.3a1.9 1.9 0 0 1 1.9-1.9h3.6l1.9 1.9h7.4a1.9 1.9 0 0 1 1.9 1.9v7.4a1.9 1.9 0 0 1-1.9 1.9H5.8a1.9 1.9 0 0 1-1.9-1.9Z"/>',
        clipboard: '<rect x="5.7" y="5" width="12.6" height="15.5" rx="1.9"/><path d="M9.1 5V3.5h5.8V5M9.1 10.8h5.8M9.1 14.7h3.9"/>',
        computer: '<rect x="3.5" y="4.5" width="17" height="11.3" rx="1.9"/><path d="M8.2 19.7h7.6M12 15.9v3.8"/>',
        share: '<path d="M12 15.2V3.3M7.4 8.1L12 3.3L16.6 8.1M4.9 12.9v6.1a1 1 0 0 0 1 1h12.2a1 1 0 0 0 1-1v-6.1"/>',
        video: '<rect x="3.4" y="6.4" width="12.3" height="11.3" rx="1.9"/><path d="M15.6 10.2l4.7-2.8v9.4l-4.7-2.8"/>',
        chevron: '<path d="M7.9 3.6l8.4 8.4l-8.4 8.4"/>',
    };
    // 4.242.0: the + as its own mark (plan §Z.1.6): two arms, four petals that peek and burst, all drawn on the 24 grid.
    // BEGIN REGISTRY PLUS — generated by scripts/build-control-glyphs.js
    const PLUS_MARK = '<svg class="ovc-plus" viewBox="2.5 2.5 19 19" width="20.6" height="20.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="ovc-plus-p" stroke="none"><circle cx="6.2" cy="6.2" r="1.35"/><circle cx="17.8" cy="6.2" r="1.35"/><circle cx="6.2" cy="17.8" r="1.35"/><circle cx="17.8" cy="17.8" r="1.35"/></g><g class="ovc-plus-x"><path d="M12 3.5v17M3.5 12h17"/></g><g class="ovc-plus-close"><path d="M3.7 3.7l16.7 16.7M20.4 3.7L3.7 20.4"/></g></svg>';
    // END REGISTRY PLUS
    const gsvg = (inner) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
    const PLUS_DEFAULT = { tiles: ['camera', 'photo', 'file'], rows: ['gif', 'emoji', 'paste', 'screenshot', 'camapp', 'share', 'timer', 'github', 'tools'], only: false };
    const CONFIG = { plus: null };
    function configure(o = {}) {
        if (o && o.plus && typeof o.plus === 'object') CONFIG.plus = cleanPlus(o.plus);
        if (o && o.tools && typeof o.tools === 'object') Object.keys(o.tools).forEach((id) => tool(id, o.tools[id]));
        return { plus: CONFIG.plus };
    }
    function cleanPlus(p) {
        const ids = (v, n) => (Array.isArray(v) ? v.map(String).filter((x) => /^[\w-]{1,30}$/.test(x)).slice(0, n) : null);
        const out = {};
        const t = ids(p.tiles, 4), r = ids(p.rows, 16);
        if (t) out.tiles = t;
        if (r) out.rows = r;
        if (typeof p.only === 'boolean') out.only = p.only;
        return out;
    }
    const live = new Set();
    const PREFS_KEY = 'ov:composer';
    const DEFAULTS = { send_key: 'enter', voice: true, density: 'comfy', snippets: [] };
    const PATH_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9 ,.\-]{1,2000}$/;
    const Speech = root.SpeechRecognition || root.webkitSpeechRecognition || null;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    const IC = {
        mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
        plus: 'M12 5v14M5 12h14',
        timer: 'M12 4.5a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4zM12 8.6v4.2l2.7 1.7M9.6 2.6h4.8',
        // A wrench over a spark: a tool that does the work (4.280.0).
        tools: 'M14.6 6.1a4.2 4.2 0 0 0-5.5 5.5l-5.2 5.2a1.6 1.6 0 0 0 2.3 2.3l5.2-5.2a4.2 4.2 0 0 0 5.5-5.5l-2.6 2.6-2.3-.6-.6-2.3zM18.5 14.5v3M17 16h3',
        // A repository: a branch from one commit to two (the registry's git-branch; no company's mark).
        repo: 'M6.5 4.5v15M17.5 10a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM6.5 21.8a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM17.5 10c0 4.5-4 6.2-11 6.6',
        star: 'M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z',
        up: 'M12 19V5.5M6.2 11.2L12 5.4l5.8 5.8',
        x: 'M7 7l10 10M17 7L7 17',
        file: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5',
        slash: 'M15 4L9 20',
        at: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
        gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7',
        back: 'M9 14l-5-5 5-5M4 9h11a5 5 0 0 1 0 10h-3',
        photo: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01',
        clip: 'M20 11.5l-8.3 8.3a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9',
        smile: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
        gif: 'M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5zM9.5 10H8a1.5 1.5 0 0 0-1.5 1.5v1A1.5 1.5 0 0 0 8 14h1.5v-1.6M12.5 9.8v4.4M15.5 14.2V9.8h2.6M15.5 12h2',
        globe: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM3 12h18M12 3c2.5 2.7 3.6 5.7 3.6 9s-1.1 6.3-3.6 9c-2.5-2.7-3.6-5.7-3.6-9S9.5 5.7 12 3z',
        spark: 'M12 3l1.9 5.1 5.1 1.9-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
        send: 'M5 12h14M13 6l6 6-6 6',
        stop: 'M7 7h10v10H7z',
        cpu: 'M8 8h8v8H8zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3',
        gauge: 'M5 18a8 8 0 1 1 14 0M12 14l3-4',
        reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
        pen: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
        check: 'M5 12.5l4.5 4.5L19 7',
        camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
        flip: 'M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 4v4h-4M4 20v-4h4',
        retry: 'M4 12a8 8 0 1 0 2.3-5.7L4 8.5M4 4v4.5h4.5',
        bolt: 'M13 3L5 13.5h6L10 21l9-11h-6.2z',
        model: 'M12 3l7.5 4.3v8.4L12 20l-7.5-4.3V7.3zM12 8v4.2M12 12.2l3.6 2.1M12 12.2l-3.6 2.1',
        // 4.260.0, the run line's: an agent (a head with an antenna) and a computer (a screen on its stand).
        agent: 'M7.5 8.5h9a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16v-5a2.5 2.5 0 0 1 2.5-2.5zM12 8.5V5.2M9.6 13.2h.01M14.4 13.2h.01M2.8 12.2v2.6M21.2 12.2v2.6',
        computer: 'M4.5 5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 20h6M12 16v4',
        layers: 'M12 4l8.5 4.5L12 13 3.5 8.5zM3.5 13L12 17.5 20.5 13',
        ext: 'M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4',
    };
    // BEGIN REGISTRY COMPOSER — generated by scripts/build-control-glyphs.js
    const SHARED_ICONS = new Map([
        [IC.mic, '<rect x="9.2" y="3.5" width="5.7" height="10.4" rx="2.8"/><path d="M5.4 11.1a6.6 6.6 0 0 0 13.2 0M12 17.7v2.8"/>'],
        [IC.plus, '<path d="M12 3.5v17M3.5 12h17"/>'],
        [IC.timer, '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'],
        [IC.tools, '<path d="M14.6 3.6a5.2 5.2 0 0 0-4.6 7.3L3.7 17.3V20.3h3.1l6.4-6.4a5.2 5.2 0 0 0 7.3-4.6l-3.2 1.2l-2.5-2.5l1.2-3.2Z"/>'],
        [IC.repo, '<circle cx="6.7" cy="5.6" r="1.9"/><circle cx="6.7" cy="18.6" r="1.9"/><circle cx="17.9" cy="7.5" r="1.9"/><path d="M6.7 7.5v9.3M17.9 9.3c0 5.1-6 3.7-10.2 7.9"/>'],
        [IC.star, '<path d="M12 3.93L14.52 9.39L20.48 10.1L16.07 14.17L17.24 20.07L12 17.13L6.76 20.07L7.93 14.17L3.52 10.1L9.48 9.39Z"/>'],
        [IC.up, '<path d="M12 20.8V4M5.7 10.3l6.3-6.3l6.3 6.3"/>'],
        [IC.x, '<path d="M3.7 3.7l16.7 16.7M20.4 3.7L3.7 20.4"/>'],
        [IC.file, '<path d="M6.4 3.5h7.6l3.8 3.8v13.2H6.4Z"/><path d="M13.9 3.5v3.8h3.8"/>'],
        [IC.slash, '<path d="M3.6 3.6l16.7 16.7"/>'],
        [IC.at, '<circle cx="12" cy="12" r="3.4"/><path d="M15.4 12v1.3a2.5 2.5 0 0 0 4.9 0V12a8.3 8.3 0 1 0-3.2 6.5"/>'],
        [IC.gear, '<path d="M10.45 5.74L10.67 3.62A8.48 8.48 0 0 1 13.33 3.62L13.55 5.74A6.45 6.45 0 0 1 15.33 6.47L16.98 5.14A8.48 8.48 0 0 1 18.86 7.02L17.53 8.67A6.45 6.45 0 0 1 18.26 10.45L20.38 10.67A8.48 8.48 0 0 1 20.38 13.33L18.26 13.55A6.45 6.45 0 0 1 17.53 15.33L18.86 16.98A8.48 8.48 0 0 1 16.98 18.86L15.33 17.53A6.45 6.45 0 0 1 13.55 18.26L13.33 20.38A8.48 8.48 0 0 1 10.67 20.38L10.45 18.26A6.45 6.45 0 0 1 8.67 17.53L7.02 18.86A8.48 8.48 0 0 1 5.14 16.98L6.47 15.33A6.45 6.45 0 0 1 5.74 13.55L3.62 13.33A8.48 8.48 0 0 1 3.62 10.67L5.74 10.45A6.45 6.45 0 0 1 6.47 8.67L5.14 7.02A8.48 8.48 0 0 1 7.02 5.14L8.67 6.47A6.45 6.45 0 0 1 10.45 5.74Z"/><circle cx="12" cy="12" r="2.4"/>'],
        [IC.back, '<path d="M9.2 14.2L4 8.9l5.2-5.2"/><path d="M4 8.9h11a5.8 5.8 0 0 1 0 11.5H11.3"/>'],
        [IC.photo, '<rect x="3.5" y="5.4" width="16.7" height="13" rx="2.8"/><circle cx="9.1" cy="10" r="1.5"/><path d="M20.3 15.6l-4.7-4.7l-7.4 7.4"/>'],
        [IC.gif, '<rect x="3.5" y="4.4" width="17" height="15.1" rx="1.9"/><path d="M7.7 4.4v15.1M16.3 4.4v15.1M3.5 9.2h4.3M3.5 14.8h4.3M16.3 9.2H20.5M16.3 14.8H20.5"/>'],
        [IC.clip, '<path d="M9.9 14.1a4.3 4.3 0 0 0 6.1 0l3.2-3.2a4.3 4.3 0 0 0-6.1-6.1l-1.1 1.1M14.1 9.9a4.3 4.3 0 0 0-6.1 0l-3.2 3.2a4.3 4.3 0 0 0 6.1 6.1l1.1-1.1"/>'],
        [IC.smile, '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>'],
        [IC.globe, '<circle cx="11.9" cy="11.9" r="8.3"/><path d="M3.6 11.9h16.7M11.9 3.6c2.7 2.7 2.7 13.9 0 16.7M11.9 3.6c-2.7 2.7-2.7 13.9 0 16.7"/>'],
        [IC.spark, '<path d="M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z"/>'],
        [IC.send, '<path d="M12 20.7V4.2M3.7 12.4l8.3-8.3l8.3 8.3"/>'],
        [IC.stop, '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 8.5 7 7"/>'],
        [IC.cpu, '<rect x="7" y="7" width="10" height="10" rx="1.6"/><rect x="10.4" y="10.4" width="3.2" height="3.2" rx="0.6"/><path d="M9.5 3.5v3.5M14.5 3.5v3.5M9.5 17v3.5M14.5 17v3.5M3.5 9.5h3.5M3.5 14.5h3.5M17 9.5h3.5M17 14.5h3.5"/>'],
        [IC.gauge, '<path d="M3.6 16.9a8.4 8.4 0 1 1 16.7 0"/><path d="M11.9 13.2l4.1-5.7"/><circle cx="11.9" cy="13.2" r="1.4"/>'],
        [IC.reply, '<path d="M9.2 5.8L4 11l5.1 5.1M4 11h10.3a6.2 6.2 0 0 1 6.2 6.2v1"/>'],
        [IC.pen, '<path d="M11.9 19.6h8.4M16.1 4.2a2 2 0 0 1 2.8 2.8L7.2 18.7l-3.7 0.9l0.9-3.7Z"/>'],
        [IC.check, '<path d="M3.7 12.1l5.4 5.4L20.4 6.1"/>'],
        [IC.camera, '<path d="M3.5 8h3.4l1.8-2.8h6.6L17.1 8h3.4v11.5h-17Z"/><circle cx="12" cy="13.3" r="3.4"/>'],
        [IC.flip, '<path d="M3.5 8h3.4l1.8-2.8h6.6L17.1 8h3.4v11.5h-17Z"/><path d="M15 12.6a3.1 3.1 0 0 0-5.6-1.2M9 14.4a3.1 3.1 0 0 0 5.6 1.2M9.3 9.5v2h2M14.7 17.5v-2h-2"/>'],
        [IC.retry, '<path d="M3.7 12a8.2 8.2 0 0 1 14.1-5.9L20.2 8.4M20.2 3.8v4.6h-4.6M20.2 12a8.2 8.2 0 0 1-14.1 5.9L3.7 15.6M3.7 20.3v-4.6h4.6"/>'],
        [IC.bolt, '<path d="M13.4 3.5L5.9 12.9h5.7l-0.9 7.6l7.6-9.4h-5.7Z"/>'],
        [IC.model, '<path d="M3.6 7.9L11.9 3.9l8.4 3.9v8.4L11.9 20.1l-8.4-3.9Z"/><path d="M3.6 7.9L11.9 11.8l8.4-3.9M11.9 11.8v8.4M7.8 5.9l8.4 3.9"/>'],
        [IC.agent, '<rect x="5.4" y="8.3" width="13.2" height="10.4" rx="2.8"/><path d="M12 4.6v3.8M9.2 13.1h0M14.8 13.1h0M9.6 16.4h4.7M3.5 13.1v1.9M20.5 13.1v1.9"/>'],
        [IC.computer, '<rect x="3.5" y="4.5" width="17" height="11.3" rx="1.9"/><path d="M8.2 19.7h7.6M12 15.9v3.8"/>'],
        [IC.layers, '<path d="M12 5.4l8.3 4.6l-8.3 4.6l-8.3-4.6Z"/><path d="M3.8 14l8.3 4.6l8.3-4.6"/>'],
        [IC.ext, '<path d="M14 3.8h6.3v6.3M20.2 3.8l-9.4 9.4M18.2 14.2v4.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4.2"/>'],
    ]);
    // END REGISTRY COMPOSER
    const svg = (d, cls) => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHARED_ICONS.get(d) || `<path d="${d}"/>`}</svg>`;
    const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the data carries is what is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data || typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    // The attribute a name wears, when the data carries a subject. Never invented.
    const setSubject = (node, data) => { const s = subjectOf(data); if (s && node && node.setAttribute) node.setAttribute('data-ov-subject', s); return node; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };
    const store = {
        get(k) { try { return JSON.parse(root.localStorage.getItem(k) || 'null'); } catch { return null; } },
        set(k, v) { try { if (v == null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    };
    const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`);

    // 4.247.0 (plan §Z.9, composer v3's file queue): Media's composer attachments, where a box's files go when it says
    // data-ovc-media (mount({ media: true })). One table of limits, Media's own (OpenVibe.Media docs/attachments.md);
    // the bytes decide the kind there, the type or the extension guides it here. Each file goes as it is picked, with
    // the viewer's own token, its chip shows the progress, × cancels it, and the form carries its id.
    const MEDIA_URL = 'https://openvibe.media/api/v1/attachments';
    const MEDIA_MB = { image: 20, video: 300, audio: 50, other: 25 };
    const MEDIA_WORD = { image: 'Pictures', video: 'Videos', audio: 'Sound files', other: 'Files' };
    const EXT = { video: /\.(mp4|m4v|mov|mkv|avi|webm|ogv|wmv|flv|mpe?g|3gp|3g2|ts|mts|m2ts|vob)$/i, audio: /\.(mp3|m4a|aac|wav|flac|oga|ogg|opus|wma|aiff?)$/i, image: /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?)$/i };
    function mediaKind(file) {
        const t = String((file && file.type) || '').toLowerCase(), n = String((file && file.name) || '');
        const top = t.split('/')[0];
        if (top === 'image' || top === 'video' || top === 'audio') return top;
        for (const k of ['video', 'audio', 'image']) if (EXT[k].test(n)) return k;
        return 'other';
    }
    function viewerToken() {
        try { const N = root.OpenVibeNavbar; return N && typeof N.viewerToken === 'function' ? String(N.viewerToken() || '') : ''; } catch { return ''; }
    }
    function mediaUpload(file, onProgress, signal) {
        return new Promise((resolve, reject) => {
            const tok = viewerToken();
            if (!tok) { reject(new Error('Sign in again to attach files.')); return; }
            const fd = new FormData();
            fd.append('file', file, file.name || 'file');
            const x = new XMLHttpRequest();
            x.open('POST', MEDIA_URL);
            x.setRequestHeader('Authorization', `Bearer ${tok}`);
            x.setRequestHeader('Accept', 'application/json');
            if (x.upload && onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(e.loaded / e.total); };
            x.onload = () => {
                let j = {};
                try { j = JSON.parse(x.responseText || '{}'); } catch { j = {}; }
                if (x.status >= 200 && x.status < 300 && j && /^att_/.test(String(j.id || ''))) { resolve({ id: j.id, attachment: j }); return; }
                reject(new Error((j && (j.detail || j.title)) || (x.status === 413 ? 'That file is too large to attach.' : x.status === 415 ? 'That kind of file cannot be attached.' : 'The file did not upload.')));
            };
            x.onerror = () => reject(new Error('The file did not upload. Check the connection and try again.'));
            if (signal) signal.addEventListener('abort', () => { try { x.abort(); } catch { /* gone */ } reject(Object.assign(new Error('Cancelled'), { cancelled: true })); }, { once: true });
            x.send(fd);
        });
    }

    // ── Your settings: this browser's copy, and your account's when the Network keeps them (the same on every site).
    // The account's version (rev) is kept beside them, so a tab that got another tab's settings saves on top of them.
    // This browser's copy says whose it is (OF_KEY: the person's subject or @name, '' for nobody signed in) and is only
    // shown to that person (12-27): one person's /commands never paint in the next one's box, after a reload too. A copy
    // of the release before says nobody's name and is nobody's: a signed-in person reads theirs from their account.
    const REV_KEY = 'ov:composer:rev', OF_KEY = 'ov:composer:of';
    const tidy = (p) => { p = Object.assign({}, DEFAULTS, p); p.snippets = (p.snippets || []).filter((s) => s && /^[\w-]{1,30}$/.test(s.trigger || '') && s.text).slice(0, 50); return p; };
    let prefsOf = draftWho();
    const ownCopy = () => store.get(OF_KEY) === prefsOf;
    const localPrefs = () => Object.assign({}, DEFAULTS, (ownCopy() && store.get(PREFS_KEY)) || {});
    function keepPrefs() { store.set(OF_KEY, prefsOf); store.set(PREFS_KEY, prefs); }   // the owner first: a tab told of the settings already knows whose
    let prefs = localPrefs();
    let synced = false, rev = null;
    const token = () => { try { const n = root.OpenVibeNavbar; return n && typeof n.token === 'function' ? n.token() : null; } catch { return null; } };
    const NET = 'https://openvibe.network/api/v1/me/composer';
    async function serverCopy(t) {
        const r = await ovFetch(NET, { headers: { authorization: `Bearer ${t}`, accept: 'application/json' }, credentials: 'omit' });
        if (!r.ok) return null;
        const j = await r.json();
        return { prefs: j.prefs || j, rev: j.rev != null ? j.rev : null };
    }
    function adopt(next, r) {
        prefs = next; rev = r;
        keepPrefs(); store.set(REV_KEY, rev);
        live.forEach((c) => c.refresh());
    }
    // Whose settings these are (12-27): `era` moves on whenever the person changes, and a read or a save begun for one
    // person (its token and its era, bound when it was asked for) does nothing once another person, or nobody, is here.
    let era = 0;
    const still = (t, e) => e === era && token() === t;
    async function pull() {
        const t = token(), e = era; if (!t) return;
        try {
            const s = await serverCopy(t);
            if (!s || !still(t, e)) return;
            synced = true; adopt(Object.assign({}, DEFAULTS, s.prefs), s.rev);
        } catch { /* local only */ }
    }
    // One save at a time, each with the newest version. A save refused as out of date (409: another tab or device saved
    // first) reads the account's copy, puts this change on top of it and goes again with that version.
    let saving = Promise.resolve();
    function push(change) { const t = token(), e = era; saving = saving.then(() => save(change || {}, t, e)); return saving; }
    async function save(change, t, e) {
        if (!t || !synced || !still(t, e)) return;   // queued for someone who is no longer here: not this person's change
        try {
            for (let tries = 0; tries < 3; tries++) {
                if (!still(t, e)) return;   // another account now: this change was not its
                const r = await ovFetch(NET, { method: 'PUT', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', accept: 'application/json' }, credentials: 'omit', body: JSON.stringify({ prefs, rev }) });
                if (!still(t, e)) return;
                if (r.status === 409) {
                    const s = await serverCopy(t);
                    if (!s || !still(t, e)) return;
                    adopt(tidy(Object.assign({}, s.prefs, change)), s.rev);
                    continue;
                }
                if (r.ok) { const j = await r.json().catch(() => ({})); if (j.rev != null) { rev = j.rev; store.set(REV_KEY, rev); } }
                return;
            }
        } catch { /* kept locally */ }
    }
    function setPrefs(next) {
        prefs = tidy(Object.assign({}, prefs, next));
        keepPrefs();
        live.forEach((c) => c.refresh());
        push(next);
    }
    root.addEventListener('storage', (e) => {
        if (e.key === PREFS_KEY || e.key === OF_KEY) { prefs = localPrefs(); live.forEach((c) => c.refresh()); }
        else if (e.key === REV_KEY && ownCopy()) rev = store.get(REV_KEY);
    });

    // 4.239.0 (the owner, 11-13: the stream's side chat cut "Send a message…" beside its tools): a box narrower than its
    // words says their short form ("Message…", or the site's data-ovc-short), and the long one again when there is
    // room. A site that changes the words later is followed (the long form is whatever it set last).
    function fitPlaceholder(text) {
        if (typeof ResizeObserver !== 'function' || text.__ovcFit) return;
        text.__ovcFit = true;
        let full = text.placeholder || '', written = full;
        let ctx = null;
        const width = (s) => {
            try {
                ctx = ctx || document.createElement('canvas').getContext('2d');
                const cs = getComputedStyle(text);
                ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
                return ctx.measureText(s).width + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 4;
            } catch { return 0; }
        };
        // 4.463.0 (the owner, 12-17: the placeholder "buggy" — it jumped between the full example and a generic
        // short form as the examples turned): the words on show are always this box's own, measured to fit and
        // cut with an ellipsis when they do not (a site's data-ovc-short still wins when it fits). One owner:
        // a placeholder set from outside is adopted as the new full text at once, not on the next resize.
        const fitted = (str, w) => {
            if (!str || width(str) <= w) return str;
            const short = text.getAttribute('data-ovc-short');
            if (short && width(short) <= w) return short;
            const letters = Array.from(str);
            const cut = (n) => `${letters.slice(0, n).join('')}…`;
            let lo = 0, hi = letters.length;
            while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (width(cut(mid)) <= w) lo = mid; else hi = mid - 1; }
            return cut(lo);
        };
        const fit = () => {
            const now = text.placeholder || '';
            // Compare with what we actually wrote at the previous width, not a fresh fit at this width.
            if (now !== written) full = now;
            const w = text.clientWidth;
            // Folded to one row (polish F1): the words keep their long form and the CSS ellipsises them on the row,
            // instead of a cut or short form — the row still says what it is for.
            const holder = text.closest && text.closest('form');
            const folded = !!(holder && holder.classList.contains('ovc-folded'));
            written = w && !folded ? fitted(full, w) : full;
            if (written !== now) text.placeholder = written;
        };
        new ResizeObserver(fit).observe(text);
        // The change is fitted at once, and again at the next frame: a width read between frames (a box resized in
        // the same task) is one the ResizeObserver may never report, and the cut words would then stay at full width.
        const refit = () => { fit(); if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fit); };
        if (typeof MutationObserver === 'function') new MutationObserver(refit).observe(text, { attributes: true, attributeFilter: ['placeholder', 'data-ovc-short'] });
        fit();
    }

    // Whose drafts (12-27): the signed-in person's subject (else their name), or nobody, and then no draft is kept. A
    // sign-out or another account drops every draft in this browser; drafts of the release before (no account in the
    // key: ov:draft:/path#form) are dropped at once.
    const DRAFT = 'ov:draft:';
    function draftWho() {
        try {
            const n = root.OpenVibeNavbar, v = n && typeof n.viewer === 'function' ? n.viewer() : null;
            return v && v.signedIn ? String(v.id || (v.username ? `@${v.username}` : '')) : '';
        } catch { return ''; }
    }
    function dropDrafts(old) {
        try {
            const ls = root.localStorage;
            for (let i = ls.length - 1; i >= 0; i--) { const k = ls.key(i); if (k && k.startsWith(DRAFT) && (!old || k.charAt(DRAFT.length) === '/')) ls.removeItem(k); }
        } catch { /* private mode */ }
    }
    dropDrafts(true);
    let draftsOf = draftWho();
    if (root.addEventListener) {
        root.addEventListener('openvibe-viewer', () => {
            const who = draftWho();
            if (who === draftsOf) return;
            const had = draftsOf;
            if (had) dropDrafts(false);
            draftsOf = who;
            // The settings follow the person too: saves still queued for the one before are dropped, the one before's
            // settings and /commands leave the page (this browser's copy is shown to its owner only), and the new
            // person's are read from their account.
            era++; synced = false; rev = null; prefsOf = who;
            prefs = localPrefs();
            live.forEach((c) => { c.refresh(); if (c.redraft) c.redraft(); });
            pull();
        });
    }
    if (document.addEventListener) document.addEventListener('openvibe-switch-account', () => dropDrafts(false));

    // ── One box.
    function enhance(form) {
        if (!form || form.__ovc) return form && form.__ovc;
        styles();
        const text = form.querySelector('[data-ovt-text]') || form.querySelector('textarea');
        if (!text) return null;
        fitPlaceholder(text);
        const row = form.querySelector('.ovt-c-row');
        // A box drawn by its own page marks its row with data-ovc-tools (Vibe's); else the composer's own row.
        const tools = form.querySelector('.ovt-c-tools') || form.querySelector('[data-ovc-tools]');
        const note = form.querySelector('[data-ovt-note]');
        const send = form.querySelector('[data-ovt-send]') || form.querySelector('[type="submit"]');
        const inputs = () => [...form.querySelectorAll('input[type="file"]')];
        const mine = () => mods.filter((m) => !m.match || m.match(form));
        const media = () => form.hasAttribute('data-ovc-media') && !!viewerToken();
        const uploader = () => { const m = mine().find((x) => typeof x.upload === 'function'); return m ? m.upload : (media() ? mediaUpload : null); };
        // data-ovc-no-files: the box handles its own files (the Dock's Vibe box uploads a picture as it is picked).
        const noFiles = form.hasAttribute('data-ovc-no-files');
        const canFile = () => !noFiles && !!(inputs().length || uploader());
        const maxFiles = Number(form.getAttribute('data-ovc-max-files')) || 10;
        const maxBytes = (Number(form.getAttribute('data-ovc-max-mb')) || 25) * 1048576;
        const files = [];
        let quiet = '';
        const wasRequired = !!text.required;   // a box that was not required stays so (the Dock's Vibe box)

        // The message line under the box: say(text, tone) shows it for a while, then the quiet line comes back. A tone
        // (info, error, ok, busy; thread.css) styles it; an error stays longer and is announced at once (role alert).
        const say = (s, tone = 'info') => {
            if (!note) return;
            if (!say.t) quiet = note.textContent;
            note.textContent = s;
            if (tone && tone !== 'info') note.dataset.tone = tone; else delete note.dataset.tone;
            note.setAttribute('role', tone === 'error' ? 'alert' : 'status');
            clearTimeout(say.t);
            say.t = setTimeout(() => { say.t = null; note.textContent = quiet; quiet = ''; delete note.dataset.tone; note.setAttribute('role', 'status'); }, tone === 'error' ? 9000 : 5000);
        };
        const fire = () => text.dispatchEvent(new Event('input', { bubbles: true }));
        // A file as the page knows it: the one it added, or the smaller copy that took its place (data-ovc-resize).
        const byFile = (file) => files.find((x) => x.file === file || x.was === file);
        const ctx = {
            form, text,
            get value() { return text.value; },
            set(v) { text.value = v; fire(); },
            insert(s) { const a = text.selectionStart, b = text.selectionEnd; text.setRangeText(s, a, b, 'end'); fire(); text.focus(); },
            files: () => files.map((f) => f.file),
            alt: (file) => { const f = byFile(file); return f ? f.alt || '' : ''; },
            altSource: (file, written) => { const f = byFile(file); return altSource(written, f ? f.aiAlts : []); },
            caption: (file) => { const f = byFile(file); return f ? caption(f) : Promise.resolve(); },
            add: (list) => add(list),
            note: say,
            send: () => { if (form.requestSubmit) form.requestSubmit(send || undefined); else form.submit(); },
        };

        // Files: a strip of chips above the box.
        const strip = el('div', 'ovc-files');
        strip.hidden = true;
        strip.setAttribute('aria-label', 'Attached files');
        const firstLabel = form.querySelector(`label[for="${text.id}"]`);
        const anchor = firstLabel && firstLabel.parentNode === text.parentNode ? firstLabel : text;
        anchor.parentNode.insertBefore(strip, anchor);
        const accepts = (file) => {
            const list = inputs().map((i) => i.getAttribute('accept') || '');
            if (!list.length || list.some((a) => !a)) return true;
            const acc = list.join(',');
            const name = (file.name || '').toLowerCase(), type = (file.type || '').toLowerCase();
            return acc.split(',').map((x) => x.trim().toLowerCase()).some((a) => !a || (a.startsWith('.') ? name.endsWith(a) : a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a));
        };
        function syncInputs() {
            if (noFiles) return;
            if (uploader()) { inputs().forEach((i) => { i.value = ''; }); return; }
            const [first, ...rest] = inputs();
            if (!first || typeof DataTransfer === 'undefined') return;
            const dt = new DataTransfer();
            files.forEach((f) => dt.items.add(f.file));
            first.files = dt.files;
            rest.forEach((i) => { i.value = ''; });
        }
        function paintFile(f) {
            const kind = (f.file.type || '').split('/')[0];
            const chip = f.chip || el('div', 'ovc-file');
            f.chip = chip;
            chip.classList.toggle('is-bad', !!f.error);
            chip.classList.toggle('is-up', f.progress != null && f.progress < 1 && !f.error);
            chip.style.setProperty('--p', String(f.progress == null ? 1 : f.progress));
            const ext = ((f.file.name || '').split('.').pop() || 'file').slice(0, 4).toUpperCase();
            // What a page put in the chip (the Feed's description field) stays through a repaint (plan 115: ✨ redrew
            // the chip and the field went with it, so AI's description went out unseen and could not be changed). It is
            // never taken out: only the composer's own parts are redrawn, so a field the person is typing in keeps its
            // focus and caret when ✨ answers or a smaller copy takes the picture's place.
            [...chip.childNodes].forEach((n) => { if (n.nodeType !== 1 || n.matches('.ovc-file-th, .ovc-file-t, [data-ovc-back], [data-ovc-retry], [data-ovc-caption], [data-ovc-x]')) n.remove(); });
            const thumb = f.url && kind === 'image' ? `<img class="ovc-file-th" src="${f.url}" alt="">` : f.url && kind === 'video' ? `<video class="ovc-file-th" src="${f.url}#t=0.1" muted playsinline preload="metadata"></video>` : `<span class="ovc-file-th ovc-file-ic">${f.pasted ? svg(IC.file) : ext}</span>`;
            const own = document.createElement('template');
            own.innerHTML = `${thumb}<span class="ovc-file-t"><span class="ovc-file-n"></span><span class="ovc-file-s"></span></span>`
                + (f.pasted ? `<button type="button" class="ovc-file-b" data-ovc-back aria-label="Put the text back in the box" title="Put it back in the box">${svg(IC.back)}</button>` : '')
                + (f.error && uploader() ? `<button type="button" class="ovc-file-r" data-ovc-retry aria-label="Try the upload again" title="Try again">${svg(IC.retry)}<span class="ovc-file-r-t">Try again</span></button>` : '')
                + (kind === 'image' && !f.pasted && !f.error && captionOn() ? `<button type="button" class="ovc-file-ai${f.captioning ? ' is-busy' : ''}" data-ovc-caption aria-label="${f.captioning ? 'Writing a caption…' : 'Caption it with AI'}" title="${f.captioning ? 'Writing a caption…' : 'Caption it with AI'}"${f.captioning ? ' aria-busy="true"' : ''}>${svg(IC.spark)}</button>` : '')
                + `<button type="button" class="ovc-file-x" data-ovc-x aria-label="Remove">${svg(IC.x)}</button>`;
            chip.prepend(own.content);
            chip.querySelector('.ovc-file-n').textContent = f.pasted ? 'Pasted text' : f.file.name || 'File';
            // 4.311.0 (the owner's phone, 11-18: a broken picture in the chip): a page whose policy refuses blob: pictures gets
            // the same thumbnail read from the file as a data: address.
            { const th = chip.querySelector('img.ovc-file-th');
                if (th && !f.dataThumb) th.addEventListener('error', () => {
                    if (f.dataThumb || !f.file || f.file.size > 25 * 1024 * 1024) return;
                    const r = new FileReader(); r.onload = () => { f.dataThumb = String(r.result || ''); if (th.isConnected) th.src = f.dataThumb; }; r.readAsDataURL(f.file);
                }, { once: true });
                else if (th && f.dataThumb) th.src = f.dataThumb; }
            // 4.247.0 (§Z.9): a video says its length beside its size once the browser has read it.
            const length = f.duration > 0 ? `${Math.floor(f.duration / 60)}:${String(Math.round(f.duration % 60)).padStart(2, '0')} · ` : '';
            chip.querySelector('.ovc-file-s').textContent = f.error || (f.pasted ? `${f.lines} lines · ${size(f.file.size)}` : f.progress != null && f.progress < 1 ? `${Math.round(f.progress * 100)}%` : length + size(f.file.size));
            const vid = !f.duration && chip.querySelector('video.ovc-file-th');
            if (vid) vid.addEventListener('loadedmetadata', () => { if (Number.isFinite(vid.duration) && vid.duration > 0 && files.includes(f)) { f.duration = vid.duration; paintFile(f); } }, { once: true });
            chip.querySelector('[data-ovc-x]').setAttribute('aria-label', `Remove ${f.pasted ? 'the pasted text' : f.file.name || 'the file'}`);
            if (!chip.isConnected) strip.appendChild(chip);
        }
        // 4.228.0, Caption it (the owner, 11-12: "auto caption using OpenVibe.Exchange, using the AI features … like some
        // Instagram"): the picture, made small (768 px, JPEG), goes to the Frame's /api/frame/caption on the person's own
        // allowance; the caption fills an empty box (theirs to change) and ovc:caption carries the alt text for a page that
        // keeps one with the picture (the Feed's post). A tap, never on its own: each one is a model call they pay for.
        function captionOn() { return form.getAttribute('data-ovc-caption') !== 'off'; }
        async function smallJpeg(file, max) {
            if (typeof createImageBitmap !== 'function') return null;
            let bmp = null;
            try { bmp = await createImageBitmap(file); } catch { return null; }
            const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
            canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
            if (bmp.close) bmp.close();
            try { return canvas.toDataURL('image/jpeg', 0.82); } catch { return null; }
        }
        async function caption(f) {
            if (f.captioning) return;
            f.captioning = true; paintFile(f);
            try {
                const dataUrl = await smallJpeg(f.file, 768);
                if (!dataUrl) throw new Error('This picture cannot be read here.');
                const base = String(form.getAttribute('data-ovc-frame') || 'https://openvibe.network').replace(/\/+$/, '');
                // The person's token when the bar has one (any site); else the Network's own cookie (on the Network).
                // 4.310.0 (the owner's phone, 11-18: "Failed to fetch" and a 502 from a token the bar had let run out): one
                // renewal of the bar's token and one more try; a connection that drops says so in words.
                const send = (t) => ovFetch(`${base}/api/frame/caption`, { method: 'POST', credentials: t ? 'omit' : 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ image: { data_url: dataUrl } }) });
                const renew = async () => { try { const n = root.OpenVibeNavbar; return n && typeof n.renewToken === 'function' ? await n.renewToken() : null; } catch { return null; } };
                let r;
                try { r = await send(token()); }
                catch { const fresh = await renew(); try { r = await send(fresh || token()); } catch { throw new Error('OpenVibe could not be reached to describe it: check the connection and try again.'); } }
                if ((r.status === 401 || r.status === 502) && token()) { const fresh = await renew(); if (fresh) { try { r = await send(fresh); } catch { /* the first answer stands */ } } }
                const j = await r.json().catch(() => ({}));
                if (r.status === 401) throw new Error('Sign in to caption a picture with AI.');
                if (!r.ok) throw new Error(j.error || 'The AI could not caption it just now.');
                if (!files.includes(f)) return;
                f.alt = String(j.alt || ''); f.caption = String(j.caption || '');
                if (f.alt) (f.aiAlts || (f.aiAlts = [])).push(f.alt);
                form.dispatchEvent(new CustomEvent('ovc:caption', { detail: { file: f.file, chip: f.chip, alt: f.alt, caption: f.caption, tags: Array.isArray(j.tags) ? j.tags : [] } }));
                if (f.caption && !text.value.trim()) { ctx.set(f.caption); text.focus(); say('Caption written by AI: change it as you like.'); }
                else if (f.alt) say('Described by AI.');
            } catch (e) { say((e && e.message) || 'The AI could not caption it just now.'); }
            finally { f.captioning = false; if (files.includes(f)) paintFile(f); }
        }
        function remove(f) {
            const i = files.indexOf(f); if (i < 0) return;
            files.splice(i, 1);
            if (f.abort && f.progress != null && f.progress < 1) f.abort.abort();
            if (f.url) URL.revokeObjectURL(f.url);
            if (f.hidden) f.hidden.remove();
            form.dispatchEvent(new CustomEvent('ovc:file-removed', { detail: { file: f.file, chip: f.chip } }));
            f.chip.remove();
            strip.hidden = !files.length;
            syncInputs();
            syncSend();
        }
        function add(list, pasted) {
            const up = uploader();
            for (const file of [...(list || [])]) {
                if (files.length >= maxFiles) { say(`Up to ${maxFiles} files at a time.`, 'error'); break; }
                if (!accepts(file)) { say(`${file.name || 'That file'}: this box does not take that kind of file.`, 'error'); continue; }
                if (media()) {
                    const k = mediaKind(file), cap = MEDIA_MB[k] * 1048576;
                    if (file.size > cap) { say(`${file.name || 'That file'} is ${size(file.size)}. ${MEDIA_WORD[k]} can be up to ${MEDIA_MB[k]} MB.`, 'error'); continue; }
                } else if (file.size > maxBytes) { say(`${file.name || 'That file'} is ${size(file.size)}: the limit is ${size(maxBytes)}.`, 'error'); continue; }
                const kind = (file.type || '').split('/')[0];
                const f = { file, url: kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null, pasted: !!pasted, lines: pasted ? pasted.lines : 0, text: pasted ? pasted.text : null };
                files.push(f);
                paintFile(f);
                form.dispatchEvent(new CustomEvent('ovc:file-added', { detail: { file, chip: f.chip } }));
                const resize = Number(form.getAttribute('data-ovc-resize')) || 0;
                if (up || resize) {
                    if (up) { f.progress = 0; paintFile(f); }
                    shrink(file, resize).then((small) => {
                        if (!files.includes(f)) return;
                        // ovc:file-changed: a page that keeps something by the file (the Feed's description) follows the
                        // smaller copy (plan 115: a phone photo, over 2560 px, posted without its description).
                        if (small !== f.file) {
                            f.was = f.file; f.file = small; syncInputs(); paintFile(f);
                            form.dispatchEvent(new CustomEvent('ovc:file-changed', { detail: { file: small, was: f.was, chip: f.chip } }));
                        }
                        if (up) sendUp(f);
                    });
                }
            }
            strip.hidden = !files.length;
            syncInputs();
            syncSend();
        }
        function sendUp(f) {
            const up = uploader(); if (!up) return;
            f.error = null; f.progress = 0; paintFile(f); syncSend();
            f.abort = typeof AbortController === 'function' ? new AbortController() : null;
            Promise.resolve(up(f.file, (p) => { f.progress = Math.max(0, Math.min(0.99, Number(p) || 0)); paintFile(f); syncSend(); }, f.abort ? f.abort.signal : undefined))
                .then((r) => {
                    if (!files.includes(f)) return;
                    f.progress = 1; f.id = r && r.id;
                    if (f.id) { f.hidden = el('input'); f.hidden.type = 'hidden'; f.hidden.name = form.getAttribute('data-ovc-ids') || 'attachments'; f.hidden.value = f.id; form.appendChild(f.hidden); }
                    paintFile(f); syncSend();
                }, (e) => { if (!files.includes(f) || (e && e.cancelled)) return; f.error = (e && e.message) || 'Did not upload'; paintFile(f); syncSend(); });
        }
        strip.addEventListener('click', (e) => {
            const chip = e.target.closest && e.target.closest('.ovc-file'); if (!chip) return;
            const f = files.find((x) => x.chip === chip); if (!f) return;
            if (e.target.closest('[data-ovc-x]')) { remove(f); text.focus(); }
            else if (e.target.closest('[data-ovc-back]')) { const t = f.text; remove(f); ctx.insert(t); }
            else if (e.target.closest('[data-ovc-retry]')) sendUp(f);
            else if (e.target.closest('[data-ovc-caption]')) caption(f);
        });
        form.addEventListener('change', (e) => {
            const i = e.target; if (noFiles || !i || i.type !== 'file' || i.__ovcSync) return;
            const picked = [...(i.files || [])];
            i.__ovcSync = true; i.value = ''; i.__ovcSync = false;
            add(picked);
        });
        text.addEventListener('paste', (e) => {
            const cd = e.clipboardData; if (!cd || !canFile()) return;
            const got = [...(cd.files || [])];
            if (got.length) { e.preventDefault(); add(got); return; }
            const t = cd.getData('text/plain') || '';
            const lines = t.split('\n').length;
            if (t.length > 6000 || lines > 120) {
                // Only where the box takes a text file (or a mod uploads): a box for pictures keeps the paste as text.
                const asFile = new File([t], 'pasted-text.txt', { type: 'text/plain' });
                if (!uploader() && !accepts(asFile)) return;
                e.preventDefault();
                add([asFile], { lines, text: t });
                say('The long paste went in as a file: its Put back button returns it to the box.');
            }
        });
        const zone = form.closest('[data-ovt]') || form;
        let depth = 0;
        const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
        zone.addEventListener('dragenter', (e) => { if (!hasFiles(e) || !canFile()) return; depth++; form.classList.add('ovc-dropping'); });
        zone.addEventListener('dragleave', () => { if (depth && --depth === 0) form.classList.remove('ovc-dropping'); });
        zone.addEventListener('dragover', (e) => { if (hasFiles(e) && canFile()) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
        zone.addEventListener('drop', (e) => { if (!hasFiles(e) || !canFile()) return; e.preventDefault(); depth = 0; form.classList.remove('ovc-dropping'); add(e.dataTransfer.files); text.focus(); });

        // Send waits for words or a file, and for uploads to finish.
        const busy = () => files.some((f) => f.progress != null && f.progress < 1 && !f.error);
        function syncSend() {
            if (!send) return;
            if (form.classList.contains('is-running')) { send.disabled = false; return; }
            if (form.classList.contains('is-busy')) return;
            send.disabled = busy() || (!text.value.trim() && !files.length);
            if (wasRequired && text.required && files.length) text.required = false;
            else if (wasRequired && !files.length && !text.required && !form.classList.contains('is-busy')) text.required = true;
        }
        text.addEventListener('input', syncSend);
        if (form.classList.contains('ovc-v2')) {
            // Empty, the box is its rows (4.260.0: a long placeholder wrapped in a one-line box made it four lines tall).
            // 4.344.0: setting the height to auto lays the whole page out again, on every key (a phone's live channel page on
            // Live: ~25 ms per key at 4x CPU). While the words still fit and nothing was taken away, nothing is measured.
            let grown = 0, lineH = 0;
            const grow = () => {
                const len = text.value.length, before = grown;
                grown = len;
                if (!text.value) { text.style.height = ''; form.classList.remove('is-tall'); return; }
                if (len >= before && text.style.height && text.scrollHeight <= text.clientHeight) return;
                text.style.height = 'auto';
                text.style.height = `${Math.min(text.scrollHeight + 2, Math.round((root.innerHeight || 800) * 0.4))}px`;
                // 4.415.0: more than one line of words (a new line, a paste): the box rounds less (CSS .is-tall).
                if (!lineH) lineH = parseFloat(getComputedStyle(text).lineHeight) || 23;
                form.classList.toggle('is-tall', text.clientHeight > 1.6 * lineH + 18);
            };
            text.addEventListener('input', grow);
            requestAnimationFrame(grow);
        }

        // The slash list and the mention list: one popover above the box.
        const pop = el('div', 'ovc-pop');
        pop.setAttribute('role', 'listbox');
        pop.id = `ovc-pop-${Math.random().toString(36).slice(2, 8)}`;
        pop.hidden = true;
        form.appendChild(pop);
        text.setAttribute('aria-controls', pop.id);
        let items = [], at = 0, trig = null, seq = 0, lookT = 0, pending = false, composing = false, selectable = false;
        function siteCommands() {
            let list = [];
            try { list = JSON.parse(form.getAttribute('data-ovt-commands') || '[]'); } catch { /* none */ }
            return list.filter((c) => c && /^[\w-]{1,30}$/.test(c.name || ''));
        }
        function commands() {
            const own = (prefs.snippets || []).map((s) => ({ name: s.trigger, hint: s.label || s.text.slice(0, 60), insert: s.text, mine: true }));
            const fromMods = mine().flatMap((m) => m.commands || []);
            return [...siteCommands(), ...fromMods, ...own, { name: 'tool', hint: 'Run any OpenVibe tool on what you wrote', run: (c) => openToolRun(c, c.text, form) },
                { name: 'settings', hint: 'Your composer: what sends, voice, your own commands', run: () => openSettings() }];
        }
        function caretWord() {
            const upto = text.value.slice(0, text.selectionStart);
            let m = upto.match(/(?:^|\n)\/([\w-]{0,30})$/);
            if (m) return { kind: 'slash', q: m[1], from: upto.length - m[1].length - 1 };
            m = upto.match(/(?:^|[\s(])@([\w.-]{0,30})$/);
            if (m && mine().some((x) => x.mentions && typeof x.mentions.search === 'function')) return { kind: 'at', q: m[1], from: upto.length - m[1].length - 1 };
            return null;
        }
        // 4.463.0 (the owner, 12-17: "these composer autocompletes do not transition smoothly and often flicker or
        // disappear"): one list element for the box's life, its rows diffed by key and reused while typing — never
        // rebuilt per keystroke — the arrowed selection kept (clamped) across updates, a search in flight leaves
        // the current list standing, and it closes only on Escape, choosing, blur, or the trigger going away.
        let popRows = [], lastAt = -1, lastTrig = '', lastQ = null, closeT = 0;
        // Two mods (or the site's commands and a mod) may use the same name.
        function keyItems(list, keyOf) {
            const occurrences = new Map();
            return list.map((item) => {
                const key = JSON.stringify(keyOf(item));
                const n = occurrences.get(key) || 0;
                occurrences.set(key, n + 1);
                return { ...item, popKey: `${key}:${n}` };
            });
        }
        function popDur() {
            if ((document.documentElement.getAttribute('data-ov-motion') || '') === 'off') return 0;
            return Math.max(...getComputedStyle(pop).transitionDuration.split(',').map((d) => (parseFloat(d) || 0) * (d.trim().endsWith('ms') ? 1 : 1000)));
        }
        function cancelLook() {
            clearTimeout(lookT); lookT = 0; seq++; pending = false;
            // Keep the last layout while searching, without exposing a stale choice to pointer or keyboard.
            if (!selectable) return;
            selectable = false;
            pop.setAttribute('aria-busy', 'true');
            text.removeAttribute('aria-activedescendant');
            for (const row of popRows) row.btn.setAttribute('aria-disabled', 'true');
        }
        function closePop() {
            cancelLook();
            items = []; trig = null; lastTrig = ''; lastQ = null; lastAt = -1;
            pop.removeAttribute('aria-busy');
            text.removeAttribute('aria-activedescendant'); text.setAttribute('aria-expanded', 'false');
            if (pop.hidden || pop.classList.contains('is-out')) return;
            pop.inert = true;
            pop.classList.remove('is-in');
            const done = () => { pop.hidden = true; pop.classList.remove('is-out', 'is-in'); };
            const d = popDur();
            if (!d) { done(); return; }
            pop.classList.add('is-out');
            clearTimeout(closeT); closeT = setTimeout(done, d);
        }
        const close = closePop;
        function buildRow(it) {
            const b = el('button', 'ovc-pop-i');
            b.type = 'button';
            b.setAttribute('role', 'option');
            const lead = el('span', 'ovc-pop-ic', svg(trig && trig.kind === 'at' ? IC.at : it.name === 'settings' ? IC.gear : IC.slash));
            const t = el('span', 'ovc-pop-t');
            const n = el('b'), h = el('span');
            t.append(n, h);
            b.append(lead, t);
            b.addEventListener('mousedown', (e) => e.preventDefault());
            b.addEventListener('pointerdown', (e) => e.preventDefault());
            const row = { btn: b, lead, name: n, sub: h, tag: null, key: it.popKey };
            b.addEventListener('click', () => choose(popRows.indexOf(row)));
            return row;
        }
        function paintRow(row, it) {
            const wantImg = !!it.avatar, isImg = row.lead.tagName === 'IMG';
            if (wantImg !== isImg) {
                const lead = wantImg ? el('img', 'ovc-pop-av') : el('span', 'ovc-pop-ic', svg(trig && trig.kind === 'at' ? IC.at : it.name === 'settings' ? IC.gear : IC.slash));
                if (wantImg) { lead.src = it.avatar; lead.alt = ''; }
                row.btn.replaceChild(lead, row.lead);
                row.lead = lead;
            } else if (wantImg) { if (row.lead.getAttribute('src') !== it.avatar) row.lead.src = it.avatar; }
            else {
                const glyph = svg(trig && trig.kind === 'at' ? IC.at : it.name === 'settings' ? IC.gear : IC.slash);
                if (row.lead.innerHTML !== glyph) row.lead.innerHTML = glyph;
            }
            row.name.textContent = trig && trig.kind === 'at' ? it.label : `/${it.name}`;
            row.sub.textContent = trig && trig.kind === 'at' ? (it.sub || (it.handle ? `@${it.handle}` : '')) : it.hint || '';
            if (it.mine && !row.tag) { row.tag = el('span', 'ovc-pop-tag', 'Yours'); row.btn.appendChild(row.tag); }
            if (!it.mine && row.tag) { row.tag.remove(); row.tag = null; }
        }
        function paintPop() {
            if (!items.length) { closePop(); return; }
            clearTimeout(closeT);
            at = Math.max(0, Math.min(at, items.length - 1));
            const wasHidden = pop.hidden;
            const byKey = new Map(popRows.map((r) => [r.key, r]));
            const next = items.map((it, i) => {
                const row = byKey.get(it.popKey) || buildRow(it);
                paintRow(row, it);
                row.btn.id = `${pop.id}-${i}`;
                if (pop.children[i] !== row.btn) pop.insertBefore(row.btn, pop.children[i] || null);
                return row;
            });
            for (const r of popRows) if (!next.includes(r)) r.btn.remove();
            popRows = next;
            pop.inert = false;
            selectable = true;
            pop.removeAttribute('aria-busy');
            popRows.forEach((r, i) => {
                r.btn.removeAttribute('aria-disabled');
                r.btn.setAttribute('aria-selected', i === at ? 'true' : 'false');
            });
            if (wasHidden) { pop.hidden = false; pop.classList.remove('is-out'); pop.classList.add('is-in'); }
            else if (pop.classList.contains('is-out')) pop.classList.remove('is-out');
            text.setAttribute('aria-expanded', 'true');
            text.setAttribute('aria-activedescendant', `${pop.id}-${at}`);
            if (at !== lastAt) {
                lastAt = at;
                const cur = popRows[at] && popRows[at].btn;
                if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
            }
        }
        async function look() {
            const w = caretWord();
            if (!w || composing || document.activeElement !== text) { closePop(); return; }
            const key = `${w.kind}:${w.from}`;
            const fresh = pop.hidden || !items.length || key !== lastTrig;
            lastTrig = key; lastQ = w.q; const mineSeq = ++seq;
            if (w.kind === 'slash') {
                const q = w.q.toLowerCase();
                items = keyItems(commands().filter((c) => c && typeof c.name === 'string'), (c) => ['slash', c.name, c.hint, c.insert, !!c.mine])
                    .filter((c) => !q || c.name.toLowerCase().startsWith(q) || String(c.hint || '').toLowerCase().includes(q)).slice(0, 12);
                trig = w;
                if (fresh) at = 0;
                paintPop(); return;
            }
            const srcs = mine().filter((m) => m.mentions && typeof m.mentions.search === 'function');
            pending = true;
            const lists = await Promise.all(srcs.map((m) => Promise.resolve().then(() => m.mentions.search(w.q)).catch(() => [])));
            if (mineSeq !== seq) return;
            pending = false;
            const now = caretWord();
            if (composing || document.activeElement !== text || !now || now.kind !== w.kind || now.from !== w.from || now.q !== w.q) { closePop(); return; }
            items = keyItems(lists.flat().filter((x) => x && x.label).slice(0, 8), (m) => ['at', m.handle, m.label, m.insert]);
            trig = w;
            if (fresh) at = 0;
            paintPop();
        }
        function choicesMatchCaret() {
            if (!selectable || !trig || composing || document.activeElement !== text || text.selectionStart !== text.selectionEnd) return false;
            const w = caretWord();
            return !!w && w.kind === trig.kind && w.from === trig.from && w.q === trig.q;
        }
        function choose(i) {
            const it = items[i]; if (!it || !choicesMatchCaret()) return;
            const end = text.selectionStart;
            const from = trig.from, kind = trig.kind;
            close();
            if (kind === 'at') { text.setRangeText(it.insert || `@${it.handle || it.label} `, from, end, 'end'); fire(); text.focus(); return; }
            text.setRangeText('', from, end, 'end');
            if (typeof it.run === 'function') { fire(); try { it.run(ctx); } catch (e) { console.error(e); } return; }
            text.setRangeText(String(it.insert || ''), from, from, 'end'); fire(); text.focus();
        }
        const scheduleLook = () => {
            cancelLook();
            const word = caretWord();
            if (!word) { closePop(); return; }
            lookT = setTimeout(() => { lookT = 0; look(); }, word.kind === 'at' && items.length ? 140 : 0);
        };
        text.addEventListener('input', (e) => { if (!e.isComposing && !composing) scheduleLook(); else cancelLook(); });
        text.addEventListener('compositionstart', () => { composing = true; cancelLook(); });
        text.addEventListener('compositionend', () => { composing = false; scheduleLook(); });
        text.addEventListener('blur', () => { cancelLook(); setTimeout(() => { if (document.activeElement !== text) closePop(); }, 120); });
        // 12-22 (review of 4.463.0): a caret moved without typing (Ctrl+Home, a click, an arrow, a selected range) left
        // the list standing for a word the caret had left, and every Enter after it went to that list and was dropped.
        // A move off the word, or a range, closes the list; a move within the word asks again for what is now before
        // the caret (cancelLook first, so the old rows cannot insert while the new answer is on its way).
        function caretMoved() {
            if (composing || document.activeElement !== text || (!items.length && !pending && !lookT)) return;
            const w = caretWord();
            if (!w || text.selectionStart !== text.selectionEnd) { closePop(); return; }
            if (lookT) return;   // a look is already due, and it reads the caret when it runs
            if (`${w.kind}:${w.from}` !== lastTrig) { closePop(); return; }
            if (w.q !== lastQ) scheduleLook();
        }
        document.addEventListener('selectionchange', caretMoved);
        text.addEventListener('selectionchange', caretMoved);
        text.setAttribute('aria-autocomplete', 'list');

        // Keys, before the thread's own: the list's arrows and Enter, what sends, and the marks.
        form.addEventListener('keydown', (e) => {
            if (e.target !== text || e.isComposing || composing) return;
            if (e.key === 'Escape' && (items.length || pending || lookT)) { e.preventDefault(); e.stopPropagation(); close(); return; }
            // Enter right after the last letter: the slash list is read now, so "/settings" + Enter picks it.
            if (e.key === 'Enter' && lookT && caretWord()?.kind === 'slash') { clearTimeout(lookT); lookT = 0; look(); }
            // A key before the caret's selectionchange has run: the list on screen is for a word the caret has left.
            // That Enter only closes it, as a list's Enter always has; it neither inserts the old choice nor sends.
            if (!pop.hidden && items.length && selectable && !choicesMatchCaret()) {
                caretMoved();
                if (!items.length && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); return; }
            }
            if (!pop.hidden && items.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault(); e.stopPropagation();
                    if (choicesMatchCaret()) {
                        at = (at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
                        paintPop();
                    }
                    return;
                }
                if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                    // Enter cannot submit a draft while its mention is pending; Tab can still leave the field.
                    if (e.key === 'Tab' && !choicesMatchCaret()) return;
                    e.preventDefault(); e.stopPropagation(); choose(at); return;
                }
            }
            const mod = mac ? e.metaKey : e.ctrlKey;
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                if (mod) { e.preventDefault(); e.stopPropagation(); if (!send || !send.disabled) ctx.send(); return; }
                if (prefs.send_key === 'mod-enter') { e.stopPropagation(); return; }
                if (busy()) { e.preventDefault(); e.stopPropagation(); say('A file is still uploading.', 'busy'); return; }
                if (!text.value.trim() && files.length && (root.matchMedia ? root.matchMedia('(pointer: fine)').matches : true)) { e.preventDefault(); e.stopPropagation(); ctx.send(); return; }
            }
            const wrap = { b: '**', i: '_', e: '`' }[mod && !e.altKey && !e.shiftKey ? e.key.toLowerCase() : ''];
            if (wrap) {
                e.preventDefault(); e.stopPropagation();
                const a = text.selectionStart, z = text.selectionEnd, sel = text.value.slice(a, z);
                text.setRangeText(wrap + sel + wrap, a, z, 'select');
                if (!sel) text.setSelectionRange(a + wrap.length, a + wrap.length);
                else text.setSelectionRange(a + wrap.length, z + wrap.length);
                fire();
            }
        }, true);

        // The send: the mods may hold it; files still uploading hold it; the draft goes.
        // A draft is the signed-in person's (12-27): kept under their account, none when nobody is signed in, and words
        // that were one person's leave the box when another (or nobody) signs in.
        const noDraft = form.hasAttribute('data-ovc-no-draft');
        let boxWho = draftWho(), dt = 0;
        const draftKey = () => { const who = draftWho(); return noDraft || !who || who !== boxWho ? null : `${DRAFT}${who}:${location.pathname}#${form.id || form.getAttribute('action') || ''}`; };
        const keepDraft = () => { const k = draftKey(); if (k) store.set(k, text.value.trim() ? { t: text.value, at: Date.now() } : null); };
        const loadDraft = () => { const k = draftKey(), d = k && store.get(k); if (d && d.t && !text.value && Date.now() - (d.at || 0) < 7 * 864e5) { text.value = d.t; fire(); } };
        const redraft = () => {
            const who = draftWho();
            if (noDraft || who === boxWho) return;
            clearTimeout(dt);
            const had = boxWho; boxWho = who;
            if (had && text.value) { text.value = ''; fire(); }
            loadDraft();
        };
        form.addEventListener('submit', (e) => {
            if (busy()) { e.preventDefault(); e.stopImmediatePropagation(); say('A file is still uploading.', 'busy'); return; }
            for (const m of mine()) {
                if (typeof m.beforeSend !== 'function') continue;
                let ok; try { ok = m.beforeSend(ctx); } catch (err) { console.error(err); }
                if (ok === false) { e.preventDefault(); e.stopImmediatePropagation(); return; }
            }
            { const k = draftKey(); if (k) store.set(k, null); }
            close();
        }, true);
        if (!noDraft) {
            loadDraft();
            text.addEventListener('input', () => { clearTimeout(dt); dt = setTimeout(keepDraft, 400); });
        }

        // The count, near the box's limit.
        let count = null;
        if (text.maxLength > 0 && row) {
            count = el('span', 'ovc-count'); count.setAttribute('aria-live', 'polite');
            row.insertBefore(count, send && send.parentNode === row ? send : null);
            // The count shows only near the limit: the last 15% of a box, at most 200 and at least 20 characters (a 120-character
            // search box said "120 left" while empty, 2026-11-11).
            const paintCount = () => { const left = text.maxLength - text.value.length; count.hidden = left > Math.min(200, Math.max(20, Math.round(text.maxLength * 0.15))); count.textContent = `${left} left`; count.classList.toggle('is-low', left < 20); };
            text.addEventListener('input', paintCount); paintCount();
        }

        // Voice: the browser listens, the words go in at the caret as they come.
        let mic = null, rec = null;
        // 4.241.0, the +: what you can add, in one sheet (see the header). Big tiles, then rows; a sheet from the bottom on
        // a phone (the top layer, so no panel clips it), a panel under the row on a wide screen.
        let more = null, sheet = null;
        const motionOff = () => document.documentElement.getAttribute('data-ov-motion') === 'off';
        const env = () => ({
            files: canFile(), anyFile: !noFiles && (!!uploader() || inputs().some((i) => !i.getAttribute('accept'))),
            touch: !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches),
            camera: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
            screen: !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia),
            share: typeof navigator.share === 'function', clip: !!(navigator.clipboard && navigator.clipboard.read),
        });
        function plusSpec() {
            let own = null; try { own = JSON.parse(form.dataset.ovcPlus || 'null'); } catch { own = null; }
            return Object.assign({}, PLUS_DEFAULT, CONFIG.plus || {}, own && typeof own === 'object' ? cleanPlus(own) : {});
        }
        const iconOf = (t) => (t.glyph && GL[t.glyph] ? gsvg(GL[t.glyph]) : svg(PATH_OK.test(t.path || '') ? t.path : IC.slash));
        function closeSheet(now) {
            if (!sheet) return;
            const s0 = sheet; sheet = null;
            if (more) more.setAttribute('aria-expanded', 'false');
            // A tool that runs closes it at once (a modal sheet keeps the page inert while it slides away); dismissed, it
            // slides down first.
            if (s0.tagName === 'DIALOG') { if (now === true || motionOff()) { try { s0.close(); } catch { /* */ } s0.remove(); } else { s0.classList.add('is-out'); setTimeout(() => { try { s0.close(); } catch { /* */ } s0.remove(); }, 200); } }
            else s0.remove();
        }
        /** A file tool: the browser's picker for its kinds; what is picked joins the box. */
        function pick(t) {
            const i = document.createElement('input'); i.type = 'file'; i.multiple = true;
            if (t.accept) i.accept = t.accept;
            if (t.capture) i.setAttribute('capture', t.capture);
            i.tabIndex = -1; i.setAttribute('aria-hidden', 'true');
            i.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
            i.addEventListener('change', () => { const list = [...(i.files || [])]; i.remove(); if (list.length) ctx.add(list); }, { once: true });
            document.body.appendChild(i);
            i.click();
            setTimeout(() => { if (i.isConnected) i.remove(); }, 300000);
        }
        function runTool(t) { closeSheet(true); try { if (typeof t.run === 'function') t.run(ctx, more, homeForm(more, form)); else pick(t); } catch (err) { console.error(err); } }
        function openSheet(ev) {
            if (sheet) { closeSheet(); return; }
            const folded = form.classList.contains('ovc-folded');
            const e = env(), spec = plusSpec();
            const ok = (id) => { const t = TOOL[id]; return !!t && !t.builtin && !form.hasAttribute(`data-ovc-no-${id}`) && (typeof t.when !== 'function' || !!t.when(e)) && (typeof t.run === 'function' || t.accept !== undefined); };
            const body = el('div', 'ovc-add-b');
            const tileIds = spec.tiles.filter(ok).slice(0, 4);
            if (tileIds.length) {
                const g = el('div', 'ovc-add-tiles'); g.style.setProperty('--n', String(tileIds.length));
                tileIds.forEach((id, k) => {
                    const t = TOOL[id];
                    const b = el('button', 'ovc-add-tile', `<span class="ovc-add-ic">${iconOf(t)}</span><span class="ovc-add-t"></span>`);
                    b.type = 'button'; b.dataset.tool = id; b.style.setProperty('--k', String(k));
                    b.querySelector('.ovc-add-t').textContent = t.tile || t.label;
                    b.setAttribute('aria-label', t.sub ? `${t.tile || t.label}: ${t.sub}` : (t.tile || t.label));
                    b.addEventListener('click', () => runTool(t));
                    g.appendChild(b);
                });
                body.appendChild(g);
            }
            const list = el('div', 'ovc-add-rows');
            const seen = new Set(tileIds.map((id) => TOOL[id].label));
            const row = (key, label, sub, icon, act) => {
                if (!label || seen.has(label)) return; seen.add(label);
                const b = el('button', 'ovc-add-row', `<span class="ovc-add-ic">${icon}</span><span class="ovc-add-rt"><b></b><small></small></span>${gsvg(GL.chevron).replace('<svg ', '<svg class="ovc-add-go" ')}`);
                b.type = 'button'; b.dataset.tool = key; b.style.setProperty('--k', String(list.children.length + tileIds.length));
                b.querySelector('b').textContent = label;
                const sm = b.querySelector('small'); if (sub) sm.textContent = sub; else sm.remove();
                b.addEventListener('click', act);
                list.appendChild(b);
            };
            spec.rows.filter(ok).forEach((id) => { const t = TOOL[id]; row(id, t.label, t.sub, iconOf(t), () => runTool(t)); });
            // What this box's row hides on a narrow screen, and the mods' tools, follow.
            [...tools.children].forEach((t) => {
                if (t === mic || t === more || !t.matches('.ovt-btn, button, label') || t.matches('[type="submit"], [data-ovt-send], .ovc-mic, .ovdk-mic, .ovdk-go, [hidden]')) return;
                const label = t.getAttribute('aria-label') || t.title || '';
                if (!label || (getComputedStyle(t).display !== 'none' && t.getClientRects().length)) return;
                const input = t.querySelector('input[type=file]');
                const drawn = t.querySelector('svg');
                row(`row-${label}`, label, '', drawn ? drawn.outerHTML : svg(IC.slash), () => { closeSheet(true); if (input) input.click(); else t.click(); });
            });
            if (!spec.only) Object.keys(TOOL).forEach((id) => { const t = TOOL[id]; if (t && t.extra && !spec.rows.includes(id) && ok(id)) row(id, t.label, t.sub, iconOf(t), () => runTool(t)); });
            if (list.children.length) body.appendChild(list);
            if (!body.children.length) return;
            const narrow = (root.innerWidth || 1024) <= 600 || (e.touch && (root.innerWidth || 1024) < 760);
            if (narrow && typeof HTMLDialogElement === 'function') {
                const dlg = el('dialog', 'ovc-sheet ovc-add');
                dlg.setAttribute('aria-label', 'Add to this');
                dlg.innerHTML = `<div class="ovc-add-grip" aria-hidden="true"></div><div class="ovc-add-h"><b>Add</b><button type="button" class="ovc-add-x" aria-label="Close">${svg(IC.x)}</button></div>`;
                dlg.appendChild(body);
                dlg.querySelector('.ovc-add-x').addEventListener('click', () => { closeSheet(); if (more) more.focus(); });
                dlg.addEventListener('click', (e2) => { if (e2.target === dlg) closeSheet(); });
                dlg.addEventListener('cancel', (e2) => { e2.preventDefault(); closeSheet(); });
                // Swipe it down to close (the grip and the header).
                let y0 = null, dy = 0;
                const head = dlg.querySelector('.ovc-add-h'), grip = dlg.querySelector('.ovc-add-grip');
                const down = (p) => { y0 = p.clientY; dy = 0; dlg.style.transition = 'none'; };
                const moveY = (p) => { if (y0 == null) return; dy = Math.max(0, p.clientY - y0); dlg.style.transform = `translateY(${dy}px)`; };
                const up = () => { if (y0 == null) return; y0 = null; dlg.style.transition = ''; if (dy > 80) closeSheet(); else dlg.style.transform = ''; };
                [head, grip].forEach((h0) => { h0.addEventListener('pointerdown', down); });
                dlg.addEventListener('pointermove', moveY); dlg.addEventListener('pointerup', up); dlg.addEventListener('pointercancel', up);
                document.body.appendChild(dlg);
                if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
                sheet = dlg;
            } else {
                sheet = el('div', 'ovc-tray ovc-add-inline'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Add to this');
                sheet.appendChild(body);
                homeForm(more, form).appendChild(sheet);   // inside the box, under its row: nothing can clip it
                sheet.addEventListener('keydown', (e2) => { if (e2.key === 'Escape') { closeSheet(); more.focus(); } });
                // 4.387.0 (UI notes #369 #370, Codex 12-09 at 1280 in Chat and Community): Tab past the tray's last entry
                // left it open with focus on the page body or the site's brand, and Escape no longer reached it. Tab past
                // the last entry closes it and goes on to what follows the +; Shift+Tab before the first closes it onto
                // the +; focus leaving it any other way closes it.
                const live = (root2) => [...root2.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')]
                    .filter((x) => !x.disabled && x.getClientRects().length);
                sheet.addEventListener('keydown', (e2) => {
                    if (e2.key !== 'Tab' || !sheet) return;
                    const f = live(sheet);
                    if (!f.length) return;
                    if (!e2.shiftKey && document.activeElement === f[f.length - 1]) {
                        e2.preventDefault();
                        const tray = sheet;
                        const order = live(form).filter((x) => !tray.contains(x));
                        closeSheet();
                        (order[order.indexOf(more) + 1] || more).focus();
                    } else if (e2.shiftKey && document.activeElement === f[0]) {
                        e2.preventDefault();
                        closeSheet();
                        more.focus();
                    }
                });
                sheet.addEventListener('focusout', (e2) => {
                    const to = e2.relatedTarget;
                    if (!to || !sheet || sheet.contains(to) || to === more) return;
                    closeSheet();
                });
            }
            more.setAttribute('aria-expanded', 'true');
            // The compact + does not take pointer focus. Hand it to the tray once it exists, so Escape and Tab
            // work even on the first tap. An already open composer still keeps its normal touch focus.
            if (folded || (ev && ev.detail === 0)) sheet.querySelector('.ovc-add-tile, .ovc-add-row')?.focus({ preventScroll: true });
        }
        if (tools && !form.hasAttribute('data-ovc-no-more')) {
            more = el('button', 'ovt-btn ovc-more', PLUS_MARK);
            more.type = 'button'; more.setAttribute('aria-label', 'Add: camera, photos, files and more'); more.title = 'Add';
            more.setAttribute('aria-haspopup', 'dialog'); more.setAttribute('aria-expanded', 'false');
            more.addEventListener('click', openSheet);
            // 4.260.0 (the owner, 11-15: the + "sometimes doesn't open on mobile, especially with the keyboard open … it
            // stays looking pressed"): a tap took the focus from the text, the keyboard folded, the box moved under the
            // finger and the click landed nowhere. A touch on the + keeps the focus where it is, so nothing moves.
            more.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') e.preventDefault(); });
            const lead = tools.querySelector(':scope > .ovdk-mic');   // a page's own mic stays first
            tools.insertBefore(more, lead ? lead.nextSibling : tools.firstChild);
            document.addEventListener('pointerdown', (e) => { if (sheet && !sheet.contains(e.target) && !more.contains(e.target)) closeSheet(); });
        }
        // What people do with this box, in turn while it is empty and you are elsewhere (Calm: slower; Off: the first stays).
        {
            let ex = null; try { ex = JSON.parse(form.dataset.ovcExamples || 'null'); } catch { ex = null; }
            if (Array.isArray(ex) && ex.length > 1 && typeof setInterval === 'function') {
                let k = 0;
                const motion = () => (document.documentElement.getAttribute('data-ov-motion') || '');
                const tick = setInterval(() => {
                    if (!form.isConnected) { clearInterval(tick); return; }
                    if (motion() === 'off' || text.value || document.activeElement === text) return;
                    // 4.286.0: one turn of words at a time: while the shared suggestion line owns the box, it turns, not these.
                    if (text.hasAttribute('data-ovt-on')) return;
                    k = (k + 1) % ex.length;
                    text.classList.add('ovc-ph-swap');
                    setTimeout(() => {
                        text.classList.remove('ovc-ph-swap');
                        // The turn was decided a beat ago: if the person arrived meanwhile, their box is theirs.
                        if (motion() === 'off' || text.value || document.activeElement === text || !form.isConnected) return;
                        text.placeholder = String(ex[k]).slice(0, 80);
                        text.classList.add('ovc-ph-in'); setTimeout(() => text.classList.remove('ovc-ph-in'), 420);
                    }, motion() === 'reduced' ? 120 : 260);
                }, motion() === 'reduced' ? 8000 : 4200);
            }
        }
        function micButton() {
            if (!Speech || !tools) return;
            if (!prefs.voice || form.hasAttribute('data-ovc-no-voice')) { if (mic) { mic.remove(); mic = null; } return; }
            if (mic) return;
            mic = el('button', 'ovt-btn ovc-mic', svg(IC.mic));
            mic.type = 'button'; mic.setAttribute('aria-label', 'Speak'); mic.title = 'Speak'; mic.setAttribute('aria-pressed', 'false');
            mic.addEventListener('click', () => {
                // A compact pointer press waits for click before it can move focus or resize the row.
                if (form.classList.contains('ovc-folded')) mic.focus({ preventScroll: true });
                if (rec) { rec.stop(); return; }
                rec = new Speech();
                rec.lang = document.documentElement.lang || navigator.language || 'en-US';
                rec.interimResults = true; rec.continuous = true;
                const a = text.selectionStart, z = text.selectionEnd, head = text.value.slice(0, a), tail = text.value.slice(z);
                const pad = head && !/\s$/.test(head) ? ' ' : '';
                rec.onresult = (ev) => { let s = ''; for (let i = 0; i < ev.results.length; i++) s += ev.results[i][0].transcript; text.value = head + pad + s + tail; text.setSelectionRange((head + pad + s).length, (head + pad + s).length); fire(); };
                rec.onend = () => { rec = null; mic.setAttribute('aria-pressed', 'false'); mic.title = 'Speak'; text.focus(); };
                rec.onerror = (ev) => {
                    if (ev.error !== 'not-allowed' && ev.error !== 'service-not-allowed') return;
                    say('The microphone is blocked for this site: allow it from the lock or tune icon beside the address, then try again.', 'error');
                    mic.classList.remove('is-denied'); void mic.offsetWidth; mic.classList.add('is-denied'); mic.title = 'The microphone is blocked for this site';
                    setTimeout(() => { if (mic) mic.classList.remove('is-denied'); }, 2400);
                };
                try { rec.start(); mic.setAttribute('aria-pressed', 'true'); mic.title = 'Stop listening'; } catch { rec = null; }
            });
            tools.insertBefore(mic, tools.firstChild);
            if (more && more.parentNode === tools) tools.insertBefore(more, mic.nextSibling);
        }

        // The mods' tools: buttons in the row, in the order the mods came.
        let modTools = [];
        function paintTools() {
            modTools.forEach((b) => b.remove()); modTools = [];
            if (!tools) return;
            for (const t of mine().flatMap((m) => m.tools || [])) {
                if (!t || !t.label || typeof t.run !== 'function') continue;
                const b = el('button', 'ovt-btn ovc-tool', svg(PATH_OK.test(t.path || '') ? t.path : IC.slash));
                b.type = 'button'; b.setAttribute('aria-label', t.label); b.title = t.label;
                b.addEventListener('click', () => { try { t.run(ctx); } catch (e) { console.error(e); } });
                tools.appendChild(b);
                modTools.push(b);
            }
        }

        const api = {
            form, ctx,
            refresh() { form.classList.toggle('ovc-compact', prefs.density === 'compact'); micButton(); paintTools(); syncSend(); },
            add, files: () => files.map((f) => f.file), clearFiles: () => { [...files].forEach(remove); },
            uploads: () => files.map((f) => f.id).filter(Boolean),
            clear(sent) {
                // A completed send owns its original files and unchanged words; typing and new files remain a draft.
                // A picture the send took as it was added, and that a smaller copy replaced while it went (data-ovc-resize), was
                // sent too: it goes, or a second Post sends it again.
                (sent ? files.filter((f) => sent.files.includes(f.file) || (f.was && sent.files.includes(f.was))) : files.slice()).forEach(remove);
                if (!sent || (sent.text !== null && text.value === sent.text)) text.value = '';
                keepDraft();
                fire();
            },
            redraft,
            destroy() { live.delete(api); document.removeEventListener('selectionchange', caretMoved); pop.remove(); strip.remove(); if (mic) mic.remove(); if (more) more.remove(); closeSheet(); modTools.forEach((b) => b.remove()); form.__ovc = null; },
        };
        form.__ovc = api;
        form.addEventListener('reset', () => setTimeout(() => api.clear(), 0));
        live.add(api);
        form.classList.add('ovc');
        api.refresh();
        return api;
    }


    // ── 4.215.0: a whole composer, mounted (composer v2). ─────────────────────────────────────────────────────────────
    // A site no longer draws its own box: OpenVibeComposer.mount(host, options) draws one of the presets, and everything
    // enhance() gives (files, paste, drop, uploads, commands, mentions, voice, drafts, keys, the count) comes with it.
    //   options: { preset: 'post' | 'chat' | 'agent' | 'comment', id, name ('text'), placeholder, label, maxLength,
    //     user: { username, display_name?, avatar_url }, tools: ['photo', 'file', 'attach', 'emoji', 'voice'] (the
    //     preset's own when absent), accept, maxFiles, maxMb, required (true), noDraft,
    //     media (4.247.0: true sends each file to Media's composer attachments as it is picked, at Media's limits per kind,
    //     and the form carries the ids in `attachments`, or idsName; a page without a viewer token keeps the plain upload),
    //     audience / mode: { name, label, options: [[value, label]], value } (a chip each); chips: [{ name, label, icon
    //     ('globe' | 'spark' | 'cpu' | 'gauge'), options, value, onChange }] for any more (an agent's Model and Reasoning,
    //     as the agents portal's box has),
    //     submitLabel, upload(file, onProgress), mentions, commands, beforeSend,
    //     onSubmit({ text, files, uploads, audience, mode }, api) → a promise; false keeps the box as it is }
    //   → the enhance api plus { form, text, send, note, setBusy(bool), setRunning(bool, onStop) (the send becomes Stop
    //     while a run works, as in the agents portal), values() (every chip's value by name),
    //     edit({ text, onSave(text) → false keeps editing, onCancel, label }) (the box takes your message's words under an
    //     "Editing your message" bar; Enter saves, Esc or × puts back what was in the box; the send is a check),
    //     reply({ name, text, data, onClear }) (a "Replying to …" bar; onSubmit's value carries reply: data),
    //     bar({ icon, title, detail, kind, onClose }) (4.236.0: any context above the words, inside the box, with a rail of
    //     the accent: a quote, a file being answered; one bar at a time), clearBar(), editing() }.
    // 4.218.0, Post · Ask · Do (research-2026-11-12/composer-post-ask-do.md): verbs: ['post', 'ask', 'do'] (a site
    //   opts in; the first is where the box starts) draws one switch at the start of the row. Ask and Do add three chips:
    //   Model (a sheet over the Frame's /choices?task=: Auto, then OpenVibe from Exchange's directory with prices, your
    //   keys, your computers, your plans), Sources (web, OpenVibe, mine, this page) and Depth (quick, balanced, deep).
    //   ask: { task, context: { site, url, title, kind, id } }, frameBase (default https://openvibe.network/api/frame),
    //   onAsk(value, api) / onDo(value, api) to answer it yourself; without them the box asks the Frame (/ask, /do) and
    //   streams the run into an answer card under the box (api.answer() gives the card to a site that answers itself).
    //   value = { verb, text, files, uploads, model, sources, depth, context, chips }.
    // A tool is a module: OpenVibeComposer.tool(id, { label, path, accept? | run(ctx, button, form) }) adds or replaces
    // one for every box; a preset or a site names the ones it shows. Mods (mod()) still add their own buttons.
    const EXAMPLES = {
        agent: ['Ask for anything', 'Find a live stream about cooking', 'Start a 10-minute timer', 'Summarize today’s Rundown', 'Write a title for my stream', 'What did people post today?', 'Find me a deal on a 4090', 'Make a goal bar for my stream', 'Remind me to stretch every 2 hours'],
        chat: ['Write a message', 'Say hi 👋', 'Share a link or a picture', 'Ask the room something', '@vibe can answer here too'],
        comment: ['Write a reply…', 'Add to the conversation', 'Ask a question', 'Share what you think'],
        post: ["What's new?", 'Share a photo from today', 'Ask your followers a question', 'Post a clip you made'],
    };
    const PRESET = {
        post: { tools: ['photo', 'camera', 'file', 'gif', 'emoji', 'voice'], send: '', word: 'Post', sendIcon: 'send', avatar: true, rows: 2, max: 2000, ring: true, resize: 2560 },
        chat: { tools: ['attach', 'gif', 'emoji', 'voice'], send: '', avatar: false, rows: 1, max: 4000, ring: false, resize: 2560 },
        agent: { tools: ['attach', 'camera', 'voice'], send: '', avatar: false, rows: 1, max: 16000, ring: false, resize: 1568 },
        comment: { tools: ['photo', 'gif', 'emoji'], send: '', word: 'Reply', sendIcon: 'send', avatar: true, rows: 1, max: 2000, ring: true, resize: 2560 },
    };
    // BEGIN REGISTRY EMOJI — generated by scripts/build-control-glyphs.js
    function emojiCanvas(doc, value, size = 26) {
        const memo = emojiCanvas.memo || (emojiCanvas.memo = new Map());
        const key = size + ' ' + value, scale = 2;
        const make = () => {
            const canvas = doc.createElement('canvas');
            canvas.width = canvas.height = size * scale;
            canvas.style.width = canvas.style.height = size + 'px';
            canvas.setAttribute('data-icon', 'emoji'); canvas.setAttribute('aria-hidden', 'true');
            return canvas;
        };
        let drawn = memo.get(key);
        if (!drawn) {
            const source = doc.createElement('canvas');
            source.width = source.height = 128;
            const ctx = source.getContext('2d', { willReadFrequently: true });
            if (!ctx) return doc.createTextNode(value);
            ctx.font = '64px system-ui';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(value, 64, 64);
            const pixels = ctx.getImageData(0, 0, 128, 128).data;
            let left = 128, top = 128, right = -1, bottom = -1;
            for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
                if (pixels[(y * 128 + x) * 4 + 3] < 16) continue;
                left = Math.min(left, x); right = Math.max(right, x);
                top = Math.min(top, y); bottom = Math.max(bottom, y);
            }
            if (right < left) return doc.createTextNode(value);
            drawn = make();
            const w = right - left + 1, h = bottom - top + 1;
            const factor = (size - 2) * scale / Math.max(w, h);
            drawn.getContext('2d').drawImage(source, left, top, w, h,
                (drawn.width - w * factor) / 2, (drawn.height - h * factor) / 2, w * factor, h * factor);
            memo.set(key, drawn);
        }
        // The kept drawing stays out of the page; each button gets its own copy.
        const canvas = make();
        canvas.getContext('2d').drawImage(drawn, 0, 0);
        return canvas;
    }
    // END REGISTRY EMOJI
    const EMOJI = '😀 😂 🥹 😊 😍 🥰 😘 😎 🤩 🥳 😇 🙂 😉 😌 🤔 🤨 😐 🙄 😏 😬 😮 😱 😭 😤 😡 🤯 🥶 🥵 😴 🤤 🤗 🫡 🤝 👍 👎 👏 🙌 🙏 💪 👀 🫶 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ✨ 🔥 💯 🎉 🎊 🏆 🎮 🎧 🎵 📸 🎬 🍕 🍔 🍿 ☕ 🍻 🌈 🌙 ⭐ ⚡ 💥 💀 🤖 👻 🐐 🦆 🐸 🚀 ✅ ❌ ⚠️ ❓ 👋 🫠'.split(' ');
    const TOOL = {
        photo: { label: 'Photos and video', tile: 'Photos', sub: 'Pictures and videos', glyph: 'image', path: IC.photo, accept: 'image/*,video/*', when: (e) => e.files },
        // 4.223.0: in every box's + (extra: never in a row of its own). Your timers are Vibe's: one list on every site.
        timer: {
            label: 'Timer', sub: 'Counts down on every OpenVibe site', path: IC.timer, extra: true,
            run(ctx, button) {
                const D = root.OpenVibeDock;
                if (D && typeof D.timer === 'function') { try { D.timer(button); return; } catch (e) { console.error(e); } }
                const N = root.OpenVibeNavbar;
                if (N && typeof N.openMenuOn === 'function') { try { N.openMenuOn('vibe'); ctx.note('Say “a timer for 10 minutes” to Vibe.'); return; } catch { /* below */ } }
                ctx.note('Sign in to set timers: they ring on every OpenVibe site.');
            },
        },
        file: { label: 'Files', sub: 'Any file from this device', glyph: 'file', path: IC.file, accept: '', when: (e) => e.files && e.anyFile },
        attach: { label: 'Attach', path: IC.clip, accept: '' },
        // 4.241.0: the +'s rows. The phone's own camera app (its chooser on Android), what you copied, a picture of a
        // screen, and what you wrote sent to another app.
        camapp: { label: 'Camera app', sub: 'Your phone\u2019s own camera, or its chooser', glyph: 'video', path: IC.camera, accept: 'image/*,video/*', capture: 'environment', extra: true, when: (e) => e.files && e.touch },
        paste: {
            label: 'Paste', sub: 'A picture or words you copied', glyph: 'clipboard', path: IC.file, extra: true, when: (e) => e.clip,
            async run(ctx) {
                let items = [];
                try { items = await navigator.clipboard.read(); } catch { ctx.note('This browser did not share what you copied. Press and hold in the box, then Paste.'); return; }
                const found = [];
                for (const it of items) {
                    const pic = it.types.find((t) => /^image\//.test(t));
                    if (pic) { const b = await it.getType(pic); found.push(new File([b], `pasted.${pic.split('/')[1].replace('jpeg', 'jpg')}`, { type: pic })); continue; }
                    if (it.types.includes('text/plain')) { const t = await (await it.getType('text/plain')).text(); if (t) ctx.insert(t); }
                }
                if (found.length) ctx.add(found); else if (!items.length) ctx.note('Nothing is copied right now.');
            },
        },
        screenshot: {
            label: 'Screenshot', sub: 'A picture of a screen, a window or a tab', glyph: 'computer', path: IC.photo, extra: true, when: (e) => e.files && e.screen && !e.touch,
            async run(ctx) {
                let stream = null;
                try {
                    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
                    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
                    await v.play(); await new Promise((r) => setTimeout(r, 250));
                    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
                    c.getContext('2d').drawImage(v, 0, 0);
                    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
                    if (blob) ctx.add([new File([blob], `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`, { type: 'image/png' })]);
                } catch (err) { if (err && err.name !== 'NotAllowedError') ctx.note('The screenshot did not work in this browser.'); }
                finally { if (stream) stream.getTracks().forEach((t) => t.stop()); }
            },
        },
        share: {
            label: 'Share to an app', sub: 'Send what you wrote somewhere else', glyph: 'share', path: IC.ext, extra: true, when: (e) => e.share,
            async run(ctx) {
                const text = String(ctx.value || '').trim(), files = ctx.files();
                if (!text && !files.length) { ctx.note('Write something or add a file first, then share it.'); return; }
                const data = text ? { text } : {};
                if (files.length && navigator.canShare && navigator.canShare({ files })) data.files = files;
                try { await navigator.share(data); } catch { /* the person closed it */ }
            },
        },
        emoji: {
            label: 'Emoji', path: IC.smile,
            run(ctx, button, form) {
                let panel = form.querySelector('.ovc-emoji');
                if (panel) { panel.hidden = !panel.hidden; if (!panel.hidden) { if (panel._ovRefreshEmotes) panel._ovRefreshEmotes(); fitPanel(panel, button, form); panel.querySelector('button').focus(); } return; }
                panel = el('div', 'ovc-emoji'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Emoji');
                // OpenVibe's emotes first (plan 2.4): the code goes in as a word, as in chat, and every site that marks
                // people's words with data-ov-emotes draws it as its picture.
                const own = el('div', 'ovc-emotes'); own.setAttribute('role', 'group'); own.setAttribute('aria-label', 'OpenVibe emotes');
                const emoteBtn = (e) => {
                    const b = el('button'); b.type = 'button'; b.title = e.code; b.setAttribute('aria-label', e.title || e.code);
                    const img = el('img'); img.src = e.url; img.alt = ''; img.width = 26; img.height = 26; img.decoding = 'async'; img.loading = 'lazy';
                    b.appendChild(img);
                    b.addEventListener('click', () => {
                        const before = ctx.text ? ctx.text.value.slice(0, ctx.text.selectionStart) : '';
                        ctx.insert(`${before && !/\s$/.test(before) ? ' ' : ''}${e.code} `); panel.hidden = true;
                    });
                    return b;
                };
                // 4.455.0: OpenVibe's own, then 7TV, BTTV and FFZ, each under its name (the same emotes on every site).
                // Every (re)open refetches: rows clear first (signed-out, empty and failed reads leave nothing
                // stale), a generation guard drops a pending read from an earlier open (account switch), and
                // the private mine read renders on its own so a stalled one never hides the public sets.
                const SET_NAMES = { mine: 'My emotes', '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' };
                const SET_ORDER = Object.keys(SET_NAMES);
                const clearSet = (n) => panel.querySelectorAll(`[data-ov-set="${n}"]`).forEach((x) => x.remove());
                const insertGroup = (head, box, n) => {
                    const later = SET_ORDER.slice(SET_ORDER.indexOf(n) + 1);
                    const laterSel = later.map((x) => `[data-ov-set="${x}"]`).join(',');
                    const before = (laterSel ? panel.querySelector(laterSel) : null)
                        || panel.querySelector('.ovc-emoji-btn');
                    if (before) panel.insertBefore(head, before); else panel.appendChild(head);
                    panel.insertBefore(box, head.nextSibling);
                };
                const renderSet = (n, list) => {
                    clearSet(n);
                    if (!list || !list.length) return;
                    const head = el('p', 'ovc-emote-set', SET_NAMES[n]); head.dataset.ovSet = n;
                    const box = el('div', 'ovc-emotes'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', `${SET_NAMES[n]} emotes`); box.dataset.ovSet = n;
                    list.forEach((e) => box.appendChild(emoteBtn(e)));
                    insertGroup(head, box, n);
                };
                // OpenVibe's own row is in the panel only while it has emotes (an empty one took the panel's width as 0 px).
                const renderBase = (base) => {
                    own.textContent = '';
                    ((base && base.openvibe) || []).forEach((e) => own.appendChild(emoteBtn(e)));
                    if (!own.childElementCount) own.remove();
                    else if (!own.isConnected) panel.prepend(own);
                    ['7tv', 'bttv', 'ffz'].forEach((n) => renderSet(n, (base && base[n]) || []));
                };
                // A read lands only in the open it was asked for: a closed panel (the menu's account switch closes
                // it, being outside) or a later open drops it, so one account's emotes never show for another. A
                // private read also needs the session generation it was sent in (an identity change meanwhile drops it).
                const openNow = (gen) => panel._ovGen === gen && panel.isConnected && !panel.hidden;
                const readMine = (E, gen) => {
                    const sgen = mineSession.gen;
                    const mineAlive = () => openNow(gen) && mineSession.gen === sgen;
                    E.mine().then((list) => { if (mineAlive()) renderSet('mine', list || []); }).catch(() => { if (mineAlive()) renderSet('mine', []); });
                };
                const refreshEmotes = () => {
                    const gen = (panel._ovGen = (panel._ovGen || 0) + 1);
                    const alive = () => openNow(gen);
                    own.textContent = ''; own.remove();
                    SET_ORDER.forEach(clearSet);
                    needEmotes().then((E) => {
                        if (!alive()) return;
                        panel._ovEmotes = E;
                        if (E && E.setsBase && E.mine) {
                            E.setsBase().then((base) => { if (alive()) renderBase(base); }).catch(() => { if (alive()) renderBase({}); });
                            readMine(E, gen);
                        } else if (E && E.sets) {
                            const sgen = mineSession.gen;
                            E.sets().then((all) => { if (!alive()) return; renderBase(all || {}); if (mineSession.gen === sgen) renderSet('mine', (all && all.mine) || []); }).catch(() => { if (alive()) { renderBase({}); renderSet('mine', []); } });
                        } else if (E) {
                            E.list().then((l) => { if (alive()) renderBase({ openvibe: l }); }).catch(() => { if (alive()) renderBase({}); });
                        } else renderBase({});
                    }).catch(() => { if (alive()) { renderBase({}); renderSet('mine', []); } });
                };
                panel._ovRefreshEmotes = refreshEmotes;
                // Another person, or none: their rows go now; an open panel asks again for the person now signed in.
                panel._ovMineReset = (signedIn) => {
                    clearSet('mine');
                    const E = panel._ovEmotes;
                    if (signedIn && !panel.hidden && panel.isConnected && E && E.setsBase && E.mine) readMine(E, panel._ovGen);
                };
                emotePanels.add(panel);
                watchIdentity();
                EMOJI.forEach((e) => {
                    const b = el('button', 'ovc-emoji-btn'); b.type = 'button'; b.appendChild(emojiCanvas(document, e)); b.setAttribute('aria-label', e);
                    b.addEventListener('click', () => { ctx.insert(e); panel.hidden = true; });
                    panel.appendChild(b);
                });
                panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { panel.hidden = true; button.focus(); } });
                document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) panel.hidden = true; });
                form.appendChild(panel);
                refreshEmotes();
                fitPanel(panel, button, form);
                panel.querySelector('button').focus();
            },
        },
        // 4.364.0: GIFs (the owner, 12-05: "you can't even put GIFs and emotes"), KLIPY through OpenVibe.Chat's GIF search.
        gif: { label: 'GIF', path: IC.gif, run: (ctx, button, form) => openGifs(ctx, button, form) },
        // 4.225.0: a repository from GitHub, found through OpenVibe Exchange's code search (the Frame's
        // /api/frame/code/search): its address goes into the box, where every site draws it as a card.
        github: { label: 'GitHub', sub: 'A repository, as a card', path: IC.repo, extra: true, run: (ctx, button, form) => openRepoSearch(ctx, button, form) },
        // 4.280.0: any OpenVibe tool (word count, DNS, QR, JSON, hashes… 180 of them) run on what you wrote, its answer
        // into the box: one tool system on every site (the owner, 11-15: "interconnected with all relevant open vibe sites").
        tools: { label: 'Tools', sub: 'Run any OpenVibe tool on what you wrote', path: IC.tools, extra: true, run: (ctx, button, form) => openToolRun(ctx, button, form) },
        voice: { label: 'Speak', builtin: true },   // enhance() draws the microphone where the browser can listen
        camera: { label: 'Camera', sub: 'A photo or a clip, here', glyph: 'camera', path: IC.camera, run: (ctx, button) => openCamera(ctx, button), when: (e) => e.files && e.camera },
    };
    // GIFs (4.364.0): trending when it opens, a search as you type (OpenVibe.Chat's /api/chat/gif/*, KLIPY behind it,
    // no credentials sent); a pick goes with the message as a picture (a box that takes no files gets its address).
    const GIF_API = 'https://openvibe.chat/api/chat/gif';
    function openGifs(ctx, button, form) {
        styles();
        let panel = form.querySelector('.ovc-gif');
        if (panel) { panel.hidden = !panel.hidden; if (!panel.hidden) { fitPanel(panel, button, form); panel.querySelector('input').focus(); } return; }
        panel = el('div', 'ovc-gif'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'GIFs');
        const box = el('input'); box.type = 'search'; box.placeholder = 'Search GIFs'; box.setAttribute('aria-label', 'Search GIFs'); box.setAttribute('enterkeyhint', 'search');
        const grid = el('div', 'ovc-gif-grid');
        const note = el('p', 'ovc-gif-note'); note.setAttribute('role', 'status');
        const by = el('span', 'ovc-gif-by'); by.textContent = 'Powered by KLIPY';
        panel.append(box, note, grid, by);
        let seq = 0, timer = 0;
        const takesFiles = !form.hasAttribute('data-ovc-no-files');
        async function load(q) {
            const mine = ++seq;
            note.textContent = q ? 'Searching…' : '';
            try {
                const url = q ? `${GIF_API}/search?q=${encodeURIComponent(q)}` : `${GIF_API}/trending`;
                const res = await ovFetch(url, { credentials: 'omit', headers: { Accept: 'application/json' } });
                const data = await res.json().catch(() => ({}));
                if (mine !== seq) return;
                if (!res.ok) { note.textContent = res.status === 503 ? 'GIFs are not set up yet.' : 'GIFs could not load right now.'; grid.replaceChildren(); return; }
                const items = Array.isArray(data.results) ? data.results.filter((g) => /^https:\/\//.test(g.preview_url || '') && /^https:\/\//.test(g.full_url || '')) : [];
                note.textContent = items.length ? '' : (q ? `No GIFs for “${q}”.` : '');
                grid.replaceChildren(...items.map((g) => {
                    const b = el('button'); b.type = 'button'; b.setAttribute('aria-label', g.title || 'GIF');
                    const img = el('img'); img.src = g.preview_url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
                    if (g.width && g.height) { img.width = g.width; img.height = g.height; }
                    b.appendChild(img);
                    b.addEventListener('click', () => pick(g));
                    return b;
                }));
            } catch { if (mine === seq) note.textContent = 'GIFs could not load right now.'; }
        }
        async function pick(g) {
            panel.hidden = true;
            if (!takesFiles) { ctx.insert(`${g.full_url} `); return; }
            try {
                const res = await ovFetch(g.full_url, { credentials: 'omit' });
                const blob = await res.blob();
                const name = `${String(g.title || 'gif').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'gif'}.gif`;
                ctx.add([new File([blob], name, { type: blob.type || 'image/gif' })]);
            } catch { ctx.insert(`${g.full_url} `); }
            ctx.text && ctx.text.focus && ctx.text.focus();
        }
        box.addEventListener('input', () => { clearTimeout(timer); const q = box.value.trim(); timer = setTimeout(() => load(q.length >= 2 ? q : ''), 320); });
        panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { panel.hidden = true; button.focus(); } });
        document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) panel.hidden = true; });
        form.appendChild(panel);
        fitPanel(panel, button, form);
        box.focus();
        load('');
    }
    // The camera (4.217.0): a photo or a clip straight into the box, through the shared capture core. A sheet over the
    // page (the whole screen on a phone): the picture, Photo or Video, the shutter, flip and close. Nothing is kept or
    // sent until the person sends the message.
    async function openCamera(ctx, button) {
        const C = await needCapture();
        if (!C) { ctx.note('The camera could not start here.'); return; }
        styles();
        const dlg = el('dialog', 'ovc-cam'); dlg.setAttribute('aria-label', 'Camera');
        dlg.innerHTML = `<div class="ovc-cam-stage"><video class="ovc-cam-v" playsinline muted autoplay></video><p class="ovc-cam-msg" hidden></p><span class="ovc-cam-t" hidden>0:00</span></div>
<div class="ovc-cam-modes" role="group" aria-label="Photo or video"><button type="button" data-m="photo" aria-pressed="true">Photo</button><button type="button" data-m="video" aria-pressed="false">Video</button></div>
<div class="ovc-cam-bar"><button type="button" class="ovc-cam-b" data-a="close" aria-label="Close the camera">${svg(IC.x)}</button><button type="button" class="ovc-cam-shutter" data-a="shoot" aria-label="Take a photo"></button><button type="button" class="ovc-cam-b" data-a="flip" aria-label="Switch camera">${svg(IC.flip)}</button></div>`;
        document.body.appendChild(dlg);
        const video = dlg.querySelector('video'), msg = dlg.querySelector('.ovc-cam-msg'), timer = dlg.querySelector('.ovc-cam-t'), shoot = dlg.querySelector('[data-a="shoot"]');
        let stream = null, facing = (C.settings.load().facing) || 'user', mode = 'photo', rec = null, tick = 0;
        const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const stop = () => { if (rec) { rec.cancel(); rec = null; } clearInterval(tick); C.stop(stream); stream = null; };
        const close = () => { stop(); try { dlg.close(); } catch { /* closed */ } dlg.remove(); if (button) button.focus(); };
        async function start() {
            C.stop(stream); stream = null; msg.hidden = true;
            try {
                stream = await C.open({ mode: mode === 'video' ? 'camera' : 'camera_only', facing });
                video.srcObject = stream; dlg.classList.toggle('is-mirror', facing === 'user');
            } catch (err) {
                const fix = C.explain(err, mode === 'video' ? 'camera' : 'camera_only');
                msg.textContent = `${fix.title}. ${fix.steps.join(' ')}`; msg.hidden = false;
            }
        }
        dlg.addEventListener('click', async (e) => {
            const b = e.target.closest && e.target.closest('button'); if (!b) return;
            if (b.dataset.m && !rec) {
                mode = b.dataset.m;
                dlg.querySelectorAll('[data-m]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
                dlg.classList.toggle('is-video', mode === 'video');
                shoot.setAttribute('aria-label', mode === 'video' ? 'Record' : 'Take a photo');
                start();
            } else if (b.dataset.a === 'close') close();
            else if (b.dataset.a === 'flip' && !rec) { facing = facing === 'user' ? 'environment' : 'user'; C.settings.save({ facing }); start(); }
            else if (b.dataset.a === 'shoot' && stream) {
                if (mode === 'photo') {
                    try {
                        const blob = await C.photo(stream, { mirror: facing === 'user' });
                        ctx.add([new File([blob], `photo-${stamp()}.jpg`, { type: blob.type || 'image/jpeg' })]);
                        close();
                    } catch (err) { msg.textContent = 'The photo did not take. Try again.'; msg.hidden = false; }
                } else if (!rec) {
                    rec = C.record(stream, { maxSeconds: 60 });
                    dlg.classList.add('is-recording'); shoot.setAttribute('aria-label', 'Stop recording');
                    timer.hidden = false;
                    tick = setInterval(() => { const t = Math.floor(rec ? rec.seconds() : 0); timer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }, 250);
                } else {
                    const r = rec; rec = null; clearInterval(tick);
                    dlg.classList.remove('is-recording');
                    const blob = await r.stop();
                    if (blob) {
                        const ext = /mp4/.test(blob.type) ? 'mp4' : /webm/.test(blob.type) ? 'webm' : 'video';
                        ctx.add([new File([blob], `clip-${stamp()}.${ext}`, { type: blob.type || 'video/webm' })]);
                    }
                    close();
                }
            }
        });
        dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
        if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
        start();
    }
    /** Repository searches already answered on this page, by their words, for ten minutes (60 at most). */
    const REPO_CACHE = new Map();
    const REPO_CACHE_MS = 10 * 60 * 1000;

    /** The GitHub tool's panel: a field, the repositories as you type (a third of a second after the last key), one press
     * puts the address in the box. Everything is text, and each row's mark is its owner's initial (no picture is fetched). */
    function openRepoSearch(ctx, button, form) {
        let panel = form.querySelector('.ovc-repo');
        if (panel) { panel.hidden = !panel.hidden; if (!panel.hidden) panel.querySelector('input').focus(); return; }
        styles();
        panel = el('div', 'ovc-repo'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'A repository from GitHub');
        const field = el('input', 'ovc-repo-q'); field.type = 'search'; field.placeholder = 'Search GitHub'; field.setAttribute('aria-label', 'Search GitHub repositories'); field.autocomplete = 'off'; field.spellcheck = false;
        const list = el('div', 'ovc-repo-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Repositories');
        const note = el('p', 'ovc-repo-note'); note.textContent = 'Type what the project does: “goal bar overlay”, “markdown editor”.';
        panel.append(field, list, note);
        const frame = String(form.getAttribute('data-ovc-frame') || 'https://openvibe.network').replace(/\/+$/, '');
        let t = 0, gen = 0, ctl = null;
        const close = () => { panel.hidden = true; button.focus(); };
        const pick = (r) => { ctx.insert(`${r.url} `); panel.hidden = true; };
        const draw = (items) => {
            list.textContent = '';
            items.forEach((r) => {
                const b = el('button', 'ovc-repo-row'); b.type = 'button'; b.setAttribute('role', 'option');
                // 4.234.0: the owner's initial on a colour of its name, drawn here. GitHub's pictures were blocked by most
                // sites' image policy (a broken picture on every row) and asked GitHub once per row.
                const owner = String(r.full_name || '').split('/')[0] || '?';
                const av = el('span', 'ovc-repo-av ovc-repo-mono'); av.setAttribute('aria-hidden', 'true');
                let h = 0; for (const ch of owner) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
                av.style.setProperty('--ovc-mono-h', String(h % 360));
                av.textContent = owner.slice(0, 1).toUpperCase();
                const t1 = el('span', 'ovc-repo-t');
                const name = el('b'); name.textContent = String(r.full_name || '');
                const sub = el('small'); sub.textContent = String(r.description || '');
                const meta = el('i'); meta.textContent = [r.language, Number.isFinite(r.stars) ? `★ ${r.stars >= 1000 ? `${(r.stars / 1000).toFixed(1)}k` : r.stars}` : '', r.license].filter(Boolean).join(' · ');
                t1.append(name, sub, meta);
                b.append(av, t1);
                b.addEventListener('click', () => pick(r));
                list.appendChild(b);
            });
        };
        const search = async () => {
            const q = field.value.trim().replace(/\s+/g, ' ');
            const my = ++gen;
            if (ctl) { try { ctl.abort(); } catch { /* */ } ctl = null; }
            if (q.length < 2) { list.textContent = ''; note.hidden = false; note.textContent = 'Type what the project does: “goal bar overlay”, “markdown editor”.'; return; }
            const key = q.toLowerCase();
            const hit = REPO_CACHE.get(key);
            if (hit && Date.now() - hit.at < REPO_CACHE_MS) { draw(hit.items); note.hidden = hit.items.length > 0; note.textContent = hit.items.length ? '' : 'Nothing found. Try other words.'; return; }
            // The list stays while a new one is asked for; only an empty panel says it is searching.
            if (!list.children.length) { note.hidden = false; note.textContent = 'Searching…'; }
            try {
                ctl = typeof AbortController === 'function' ? new AbortController() : null;
                const r = await ovFetch(`${frame}/api/frame/code/search?q=${encodeURIComponent(q)}&limit=8`, { credentials: 'omit', headers: { accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
                const j = await r.json().catch(() => ({}));
                if (my !== gen) return;
                if (!r.ok) throw new Error(j.error || 'Search is unavailable right now');
                const items = Array.isArray(j.items) ? j.items : [];
                REPO_CACHE.set(key, { at: Date.now(), items });
                if (REPO_CACHE.size > 60) REPO_CACHE.delete(REPO_CACHE.keys().next().value);
                draw(items);
                note.hidden = items.length > 0;
                note.textContent = items.length ? '' : 'Nothing found. Try other words.';
            } catch (err) { if (my === gen && !(err && err.name === 'AbortError')) { list.textContent = ''; note.hidden = false; note.textContent = (err && err.message) || 'Search is unavailable right now'; } }
        };
        // A third of a second after the last key, and never the same words twice in ten minutes (REPO_CACHE).
        field.addEventListener('input', () => { clearTimeout(t); t = setTimeout(search, 350); });
        field.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('.ovc-repo-row'); if (first) first.click(); else { clearTimeout(t); search(); } }
            else if (e.key === 'ArrowDown') { const first = list.querySelector('.ovc-repo-row'); if (first) { e.preventDefault(); first.focus(); } }
        });
        list.addEventListener('keydown', (e) => {
            const rows = [...list.querySelectorAll('.ovc-repo-row')]; const k = rows.indexOf(document.activeElement);
            if (e.key === 'ArrowDown' && k < rows.length - 1) { e.preventDefault(); rows[k + 1].focus(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); (k > 0 ? rows[k - 1] : field).focus(); }
            else if (e.key === 'Escape') { e.preventDefault(); close(); }
        });
        document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) panel.hidden = true; });
        form.appendChild(panel);
        field.focus();
    }
    // ── Tools (4.280.0): find any OpenVibe tool, fill its input (what you wrote goes into its first text field), run it
    // on openvibe.tools and put its answer into the box. Tools that run for anyone, with no file: no sign-in, no cookie
    // (credentials omitted); the registry and the run API answer every site's page. data-ovc-tools (or OV_TOOLS_URL)
    // points elsewhere.
    const TOOLS_CACHE = new Map();
    const human = (k) => String(k).replace(/([a-z])([A-Z])/g, (m, a, b) => `${a} ${b.toLowerCase()}`).replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
    function toolAnswer(r) {
        if (!r) return '';
        if (r.text != null) return String(r.text);
        const d = r.data !== undefined ? r.data : r;
        if (d && typeof d === 'object' && !Array.isArray(d)) {
            const keys = Object.keys(d);
            const flat = keys.length <= 14 && keys.every((k) => d[k] == null || typeof d[k] !== 'object' || (Array.isArray(d[k]) && d[k].length <= 20 && d[k].every((x) => x == null || typeof x !== 'object')));
            if (flat) return keys.filter((k) => d[k] != null && d[k] !== '').map((k) => `${human(k)}: ${Array.isArray(d[k]) ? d[k].join(', ') : d[k]}`).join('\n');
        }
        if (typeof d === 'string') return d;
        return '```json\n' + JSON.stringify(d, null, 2).slice(0, 6000) + '\n```';
    }
    function openToolRun(ctx, button, form) {
        let panel = form.querySelector('.ovc-tools');
        if (panel) { panel.hidden = !panel.hidden; if (!panel.hidden) { const f = panel.querySelector('input,textarea'); if (f) f.focus(); } return; }
        styles();
        // 4.284.0 (11-16, "Failed to fetch" on openvibe.live): through the Frame by default, which every site's CSP
        // allows (openvibe.network/api/frame/tools/… → the Tools gateway); a page that names Tools itself asks it direct.
        const own = form.getAttribute('data-ovc-tools') || root.OV_TOOLS_URL;
        const base = own ? `${String(own).replace(/\/+$/, '')}/api/v1` : FRAME;
        panel = el('div', 'ovc-repo ovc-tools'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Run an OpenVibe tool');
        const head = el('div', 'ovc-tools-head');
        const back = el('button', 'ovc-tools-back'); back.type = 'button'; back.setAttribute('aria-label', 'Back to the tools'); back.innerHTML = svg('M15 5l-7 7 7 7'); back.hidden = true;
        const title = el('b', 'ovc-tools-title'); title.textContent = 'Tools';
        head.append(back, title);
        const body = el('div', 'ovc-tools-body');
        const note = el('p', 'ovc-repo-note');
        panel.append(head, body, note);
        const say2 = (t) => { note.hidden = !t; note.textContent = t || ''; };
        const close = () => { panel.hidden = true; if (button && button.focus) button.focus(); };
        let gen = 0, timer = 0;
        // Plan 217 (config-agent-1205: the timestamp converter and the UUID validator lost the chosen mode after a run):
        // what you last set in each tool (its mode chips, switches and fields) is kept while this box is open, and comes
        // back on "Change the input" and when you go Back and pick the same tool again. In memory only, never stored.
        const kept = new Map();
        let keep = null;
        // Review of 88593923: each view (the finder, a tool's form, its answer) has its own number. Anything that answers
        // after the person moved on (a tool's details, a run's success, error or "still working", a search) finds a newer
        // number and changes nothing: no second form, no answer or note on another tool. Leaving a form keeps what is in
        // it, edits made while a run was out included.
        let view = 0;
        const leave = () => { if (keep) keep(); keep = null; return ++view; };
        const get = async (path) => {
            const r = await ovFetch(base + path, { credentials: 'omit', headers: { accept: 'application/json' } });
            const j = await r.json().catch(() => null);
            if (!r.ok) throw new Error((j && (j.detail || j.title)) || 'OpenVibe Tools did not answer');
            return j;
        };
        // Plan 355: the tools people make (/api/v1/made-tools) beside the catalogue: your own (every visibility) and the
        // public ones, run as you (your token, never a cookie) and paid from your own allowance, and "Make a tool" from
        // your words, saved private. Off unless the page turns it on (data-ovc-made-tools or OV_MADE_TOOLS = true) and
        // names Tools itself: the Frame passes no person on to Tools.
        const made = !!own && (form.hasAttribute('data-ovc-made-tools') || root.OV_MADE_TOOLS === true);
        const site = own ? String(own).replace(/\/+$/, '') : '';
        let mine = null, making = false;
        const running = new Map();   // `${person} ${tool}` → its run out ({ sig, who, waits }): a second press never pays twice
        const late = new Map();      // an answer that came after the person moved on, shown when they open that tool again
        // One key for one run (the owner, audit 12-24), as ov-run.js and ov-session.js send a start. When a run's answer is
        // lost (a dropped connection, a 502 on the way back) and the same person presses Run again on the same tool with
        // the same input, the same key goes along, so Tools answers with the run it already did (Idempotent-Replayed)
        // instead of running, and charging, a second one. An answer that comes back (any state), a plain refusal (4xx), or
        // another input, tool or account makes a new key. Kept in memory for this box only. A catalogue run goes out with
        // no person (no token, no cookie), so its slot names the person signed in when Run is pressed: after a switch of
        // account in the navbar the same text is another run, and A's lost answer is never B's replay. A made tool's run
        // sends the key as Idempotency-Key, but Tools does not replay made runs yet: there only "one at a time" holds.
        const sent = new Map();      // slot → { sig, key }
        const keyFor = (slot, value) => {
            const sig = JSON.stringify(value);
            let s = sent.get(slot);
            if (!s || s.sig !== sig) {
                s = { sig, key: `ovt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}` };
                sent.delete(slot); sent.set(slot, s); if (sent.size > 20) sent.delete(sent.keys().next().value);
            }
            return s;
        };
        const settled = (slot, s, status, j) => {
            if (sent.get(slot) !== s) return;
            if ((j && typeof j.state === 'string') || (status >= 400 && status < 500 && ![408, 425, 429].includes(status))) sent.delete(slot);
        };
        // Review of 6adc285d: Run pressed again on a catalogue tool (Back, the same tool) while its run is out sends nothing,
        // and that form waits for the run's answer (a made tool's goes to `late`, for the next opening). It is shown there
        // only if the form is still open (the same view, so the same tool), the person signed in is still the one who ran
        // it, and its input is still the one that ran; otherwise the form stays as it is.
        const STILL = /^It is still running/;
        const start = (slot, value, who) => { const r = { sig: JSON.stringify(value), who, waits: [] }; running.set(slot, r); return r; };
        const hold = (slot, at, read) => {
            const r = running.get(slot); r.waits.push({ at, read });
            say2(JSON.stringify(read()) === r.sig ? 'It is still running: its answer comes here.' : 'It is still running. Try again in a moment.');
        };
        /** Whether this run's answer may be shown now: on the form that ran it, or on one waiting for it (else its stale note goes). */
        const shows = (r, at) => {
            if ((personOf(token()) || '') !== r.who) { if (at === view) say2('You switched accounts: open the tool again.'); return false; }
            if (at === view) return true;
            const w = r.waits.find((x) => x.at === view);
            if (!w) return false;
            if (JSON.stringify(w.read()) === r.sig) return true;
            if (STILL.test(note.textContent)) say2('');
            return false;
        };
        /** A request as the person signed in now; `as` (a subject) refuses it before it is sent when the account changed. */
        const asMe = async (path, init = {}, as = null) => {
            const t = token(), sub = personOf(t);
            if (!t || !sub) throw new Error('Sign in to use the tools people make.');
            if (as && sub !== as) throw new Error('You switched accounts: open the tool again.');
            const r = await ovFetch(base + path, { ...init, credentials: 'omit', headers: { accept: 'application/json', authorization: `Bearer ${t}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) } });
            const j = await r.json().catch(() => null);
            return { r, j, sub, said: String((j && ((j.error && (j.error.detail || j.error.title)) || j.detail || j.title)) || `It did not work (${r.status})`).slice(0, 300) };
        };
        /** Your own tools (kept a minute for the account that read them), or none when nobody is signed in. */
        async function loadMine() {
            const sub = personOf(token());
            if (!sub) return [];
            if (mine && mine.sub === sub && Date.now() - mine.at < 60000) return mine.items;
            const m = await asMe('/made-tools?mine=1', {}, sub);
            if (!m.r.ok) throw new Error(`Your tools did not load: ${m.said}`);
            if (personOf(token()) !== sub) throw new Error('You switched accounts: open Tools again.');
            mine = { sub, at: Date.now(), items: (m.j && Array.isArray(m.j.tools) ? m.j.tools : []).map((x) => ({ ...x, made: 'mine' })) };
            return mine.items;
        }
        /** Made tools for these words (all of yours with none): { items, note }; what did not answer is said, never "none". */
        async function madeFor(q) {
            const notes = [];
            let yours = [], others = [];
            const words = q.toLowerCase().split(' ').filter(Boolean);
            try { yours = (await loadMine()).filter((x) => words.every((w) => `${x.name} ${x.summary} ${x.slug}`.toLowerCase().includes(w))); }
            catch (err) { notes.push(err.message); }
            if (words.length) {
                try {
                    const j = await get(`/made-tools?q=${encodeURIComponent(q)}&limit=12`);
                    const known = new Set((mine && mine.items || []).map((x) => x.id)), me = personOf(token());
                    others = (j.tools || []).filter((x) => x && x.id && !known.has(x.id)).map((x) => ({ ...x, made: me && x.owner && x.owner.subject === me ? 'mine' : 'public' }));
                } catch { notes.push('Tools people made did not answer.'); }
            }
            return { items: [...yours.slice(0, 6), ...others], note: notes.join(' ') };
        }
        const row = (t, onPick) => {
            const b = el('button', 'ovc-repo-row'); b.type = 'button'; b.setAttribute('role', 'option');
            const av = el('span', 'ovc-repo-av'); av.innerHTML = svg(IC.tools); av.setAttribute('aria-hidden', 'true');
            const t1 = el('span', 'ovc-repo-t');
            const name = el('b'); name.textContent = String(t.name || t.id);
            const who = t.made === 'mine' ? (t.visibility === 'private' ? 'Yours, only you see it. ' : 'Yours. ') : t.made ? 'Made by someone. ' : '';
            const sub2 = el('small'); sub2.textContent = who + String(t.summary || t.description || '');
            t1.append(name, sub2);
            b.append(av, t1);
            b.addEventListener('click', () => onPick(t));
            return b;
        };
        // 1. Find a tool.
        function finder() {
            const at = leave();
            back.hidden = true; title.textContent = 'Tools';
            body.textContent = '';
            const field = el('input', 'ovc-repo-q'); field.type = 'search'; field.placeholder = 'Find a tool: word count, dns, qr code, json…'; field.setAttribute('aria-label', 'Find a tool'); field.autocomplete = 'off';
            const list = el('div', 'ovc-repo-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Tools');
            body.append(field, list);
            if (made) {
                const mk = row({ name: 'Make a tool', summary: 'Say what it should do; AI writes it for you' }, maker);
                mk.classList.add('ovc-tools-make'); mk.removeAttribute('role'); mk.querySelector('.ovc-repo-av').innerHTML = svg(IC.plus);
                body.appendChild(mk);
            }
            const draw = (tools, note = '') => { list.textContent = ''; tools.slice(0, 12).forEach((t) => list.appendChild(row(t, form2))); say2(note || (tools.length ? '' : 'No tool fits that. Try other words.')); };
            const popular = async () => {
                const extra = made ? madeFor('') : null;
                let tools = [], note = '';
                try {
                    const hit = TOOLS_CACHE.get('');
                    tools = hit && Date.now() - hit.at < 600000 ? hit.items : ((await get('/tools/popular')).tools || []);
                    TOOLS_CACHE.set('', { at: Date.now(), items: tools });
                    note = tools.length ? 'Most used this week. What you wrote goes into the tool; its answer comes back here.' : '';
                } catch { note = 'What you wrote goes into the tool; its answer comes back here.'; }
                const yours = extra ? await extra : { items: [], note: '' };
                if (at === view && !field.value.trim()) draw([...yours.items, ...tools], yours.note || note);
            };
            const search = async () => {
                if (at !== view) return;
                const q = field.value.trim().replace(/\s+/g, ' ');
                const my = ++gen;
                if (q.length < 2) { popular(); return; }
                const key = q.toLowerCase();
                const hit = TOOLS_CACHE.get(key);
                const extra = made ? madeFor(q) : null;
                const withMade = async (items, note = '') => { const m = extra ? await extra : { items: [], note: '' }; if (my === gen && at === view) draw([...m.items, ...items], [note, m.note].filter(Boolean).join(' ')); };
                if (hit && Date.now() - hit.at < 600000) { await withMade(hit.items); return; }
                if (!list.children.length) say2('Searching…');
                try {
                    const j = await get(`/tools?api=true&q=${encodeURIComponent(q)}`);
                    if (my !== gen || at !== view) return;
                    const items = (j.tools || []).filter((t) => t.status !== 'unavailable' && !t.files && t.auth && t.auth.anonymous);
                    TOOLS_CACHE.set(key, { at: Date.now(), items });
                    if (TOOLS_CACHE.size > 60) TOOLS_CACHE.delete(TOOLS_CACHE.keys().next().value);
                    await withMade(items);
                } catch (err) {
                    if (my !== gen || at !== view) return;
                    if (extra) { await withMade([], (err && err.message) || 'OpenVibe Tools did not answer'); return; }
                    list.textContent = ''; say2((err && err.message) || 'OpenVibe Tools did not answer');
                }
            };
            field.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 300); });
            field.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') { e.preventDefault(); close(); }
                else if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('.ovc-repo-row'); if (first) first.click(); }
                else if (e.key === 'ArrowDown') { const first = list.querySelector('.ovc-repo-row'); if (first) { e.preventDefault(); first.focus(); } }
            });
            list.addEventListener('keydown', (e) => {
                const rows = [...list.querySelectorAll('.ovc-repo-row')]; const k = rows.indexOf(document.activeElement);
                if (e.key === 'ArrowDown' && k < rows.length - 1) { e.preventDefault(); rows[k + 1].focus(); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); (k > 0 ? rows[k - 1] : field).focus(); }
                else if (e.key === 'Escape') { e.preventDefault(); close(); }
            });
            popular();
            field.focus();
        }
        // 2. Its input, with what you wrote in its first text field.
        async function form2(t) {
            const at = leave();
            back.hidden = false; title.textContent = String(t.name || t.id);
            body.textContent = ''; say2('Loading…');
            let d, schema;
            try {
                if (t.made) {
                    // A made tool as the person signed in now (a private one is its owner's alone); its input is its own.
                    const g = await asMe(`/made-tools/${encodeURIComponent(t.id)}`);
                    if (!g.r.ok || !g.j) throw new Error(g.r.status === 404 ? 'That tool is gone, or not yours to see.' : g.said);
                    d = { ...g.j, made: t.made, as: g.sub };
                    schema = { $defs: { input: d.input && typeof d.input === 'object' ? d.input : { properties: {} } } };
                } else [d, schema] = await Promise.all([get(`/tools/${encodeURIComponent(t.id)}`), get(`/tools/${encodeURIComponent(t.id)}/schema`)]);
            } catch (err) { if (at === view) say2((err && err.message) || 'That tool did not load'); return; }
            if (at !== view) return;
            if (!d.made && (!d.api || d.files || !(d.auth && d.auth.anonymous))) { say2(d.files ? 'This tool takes a file: open it on its page.' : 'This tool needs a sign-in: open it on its page.'); body.appendChild(pageLink(d)); return; }
            const slot = `${d.as || ''} ${d.id || t.id}`;
            if (d.made && late.has(slot)) { const text = late.get(slot); late.delete(slot); answer(d, text); say2('The answer of your last run, which came after you left it.'); return; }
            const input = (schema && schema.$defs && schema.$defs.input) || { properties: {} };
            const props = input.properties || {};
            const req = new Set(Array.isArray(input.required) ? input.required : []);
            const keys = Object.keys(props).sort((a, b) => Number(req.has(b)) - Number(req.has(a))).slice(0, 6);
            const was = kept.get(String(d.id || t.id)) || null;
            const had = (k) => !!was && Object.prototype.hasOwnProperty.call(was, k);
            const typed = was ? '' : String(ctx.value || '').trim();
            let filled = false;
            const reads = [], raws = [];
            const f = el('form', 'ovc-tools-form'); f.noValidate = true;
            keys.forEach((k) => {
                const p = props[k] || {};
                const lab = el('label', 'ovc-tools-field');
                const cap = el('span'); cap.textContent = (p.title || human(k)) + (req.has(k) ? '' : ' (optional)');
                lab.appendChild(cap);
                if (Array.isArray(p.enum) && p.enum.length && p.enum.length <= 8) {
                    const chips = el('span', 'ovc-tools-chips'); let v = p.default !== undefined ? p.default : req.has(k) ? p.enum[0] : undefined;
                    if (had(k) && (was[k] === undefined ? !req.has(k) : p.enum.includes(was[k]))) v = was[k];
                    raws.push(() => [k, v]);
                    p.enum.forEach((x) => { const c = el('button', 'ovc-tools-chip'); c.type = 'button'; c.textContent = String(x); c.setAttribute('aria-pressed', String(x === v)); c.addEventListener('click', () => { v = v === x && !req.has(k) ? undefined : x; chips.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(p.enum[i] === v))); }); chips.appendChild(c); });
                    lab.appendChild(chips); reads.push(() => [k, v]); f.appendChild(lab); return;
                }
                if (p.type === 'boolean') {
                    const sw = el('button', 'ovc-tools-switch'); sw.type = 'button'; sw.setAttribute('role', 'switch'); let on = had(k) ? was[k] === true : p.default === true; sw.setAttribute('aria-checked', String(on));
                    raws.push(() => [k, on]);
                    sw.addEventListener('click', () => { on = !on; sw.setAttribute('aria-checked', String(on)); });
                    lab.appendChild(sw); reads.push(() => [k, on]); f.appendChild(lab); return;
                }
                const long = p.type === 'string' && !(p.maxLength && p.maxLength <= 300) && !p.format;
                const c = long ? el('textarea', 'ovc-repo-q ovc-tools-in') : el('input', 'ovc-repo-q ovc-tools-in');
                if (long) c.rows = 3;
                if (p.type === 'number' || p.type === 'integer') { c.type = 'number'; c.inputMode = 'decimal'; if (p.minimum !== undefined) c.min = p.minimum; if (p.maximum !== undefined) c.max = p.maximum; }
                if (p.default !== undefined && typeof p.default !== 'object') c.placeholder = String(p.default);
                else if (p.description) c.placeholder = String(p.description).slice(0, 80);
                if (had(k) && typeof was[k] === 'string') c.value = was[k];
                else if (!filled && p.type === 'string' && typed) { c.value = typed.slice(0, Number(p.maxLength) || 20000); filled = true; }
                raws.push(() => [k, c.value]);
                lab.appendChild(c);
                reads.push(() => {
                    const raw = c.value.trim();
                    if (!raw) return [k, undefined];
                    if (p.type === 'number' || p.type === 'integer') return [k, Number(raw)];
                    if (p.type === 'array') return [k, raw.split(/[\s,]+/).filter(Boolean)];
                    return [k, c.value];
                });
                f.appendChild(lab);
            });
            const bar = el('p', 'ovc-tools-bar');
            const go = el('button', 'ovt-btn ovc-tools-go'); go.type = 'submit'; go.textContent = 'Run';
            bar.append(go, pageLink(d));
            f.appendChild(bar);
            const id = String(d.id || t.id);
            const remember = () => { const all = {}; raws.forEach((r) => { const [k, v] = r(); all[k] = v; }); kept.delete(id); kept.set(id, all); if (kept.size > 20) kept.delete(kept.keys().next().value); };
            keep = remember;
            const valueOf = () => { const v = {}; for (const r of reads) { const [k, x] = r(); if (x !== undefined && x !== '') v[k] = x; } return v; };
            f.addEventListener('submit', async (e) => {
                e.preventDefault();
                remember();
                const value = valueOf();
                const missing = [...req].filter((k) => keys.includes(k) && value[k] === undefined);
                if (missing.length) { say2(`Fill in ${missing.map((k) => (props[k] && props[k].title) || human(k)).join(', ')}.`); return; }
                if (d.made) { runMade(d, value, at, go, slot); return; }
                // The key rides in the body (tools.run-request@1 idempotency_key): the Frame lets only Content-Type and
                // Accept through, and passes the body on as it is. The request stays anonymous; its slot (key and "one at a
                // time") is the person signed in now. A run of this tool still out: no second one beside it.
                const who = personOf(token()) || '', here = `${who} ${id}`;
                if (running.has(here)) { hold(here, at, valueOf); return; }
                const once = keyFor(here, value), out = start(here, value, who);
                go.disabled = true; go.textContent = 'Running…'; say2('');
                let r = null, j = null;
                try {
                    try {
                        r = await ovFetch(`${base}/tools/${encodeURIComponent(d.id)}/run`, { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ input: value, wait_ms: 20000, idempotency_key: once.key }) });
                        j = await r.json().catch(() => null);
                        settled(here, once, r.status, j);
                    } finally { running.delete(here); }
                } catch { r = null; }
                go.disabled = false; go.textContent = 'Run';
                if (!shows(out, at)) return;
                if (!r) { say2('OpenVibe Tools did not answer. Try again.'); return; }
                if (j && j.state === 'succeeded') { answer(d, toolAnswer(j.result)); return; }
                if (j && (j.state === 'queued' || j.state === 'running')) { say2('Still working: its page shows the answer when it is done.'); return; }
                const er = (j && (j.error || j)) || {};
                say2(String(er.detail || er.title || `It did not run (${r.status})`).slice(0, 300));
            });
            body.appendChild(f);
            say2([was ? 'Your last input is back.' : filled ? 'What you wrote is in. Run it, then put the answer in your message.' : '', d.made ? 'It runs as you, paid from your allowance.' : ''].filter(Boolean).join(' '));
            const first = f.querySelector('input,textarea,button'); if (first) first.focus();
        }
        /** One run of a made tool as the person who opened it: one at a time, and an answer that comes late is kept. */
        async function runMade(d, value, at, go, slot) {
            if (running.has(slot)) { say2('It is still running: its answer comes here.'); return; }
            const once = keyFor(slot, value);
            start(slot, value, d.as); go.disabled = true; go.textContent = 'Running…'; say2('');
            try {
                const m = await asMe(`/made-tools/${encodeURIComponent(d.id)}/run`, { method: 'POST', headers: { 'idempotency-key': once.key }, body: JSON.stringify({ input: value }) }, d.as);
                settled(slot, once, m.r.status, m.j);
                const ok = m.j && m.j.state === 'succeeded';
                if (ok && at !== view) { late.set(slot, toolAnswer(m.j.result)); if (late.size > 20) late.delete(late.keys().next().value); }
                if (at !== view) return;
                if (ok) answer(d, toolAnswer(m.j.result));
                else say2(m.r.status === 401 ? 'Sign in again to run it.' : m.said);
            } catch (err) { if (at === view) say2((err && err.message) || 'OpenVibe Tools did not answer. Try again.'); }
            finally { running.delete(slot); go.disabled = false; go.textContent = 'Run'; }
        }
        // 4. Make a tool from your words: AI writes it (as you, paid from your allowance), saved private, then its form.
        function maker() {
            const at = leave();
            back.hidden = false; title.textContent = 'Make a tool';
            body.textContent = '';
            const f = el('form', 'ovc-tools-form'); f.noValidate = true;
            const lab = el('label', 'ovc-tools-field');
            const cap = el('span'); cap.textContent = 'What should it do?';
            const c = el('textarea', 'ovc-repo-q ovc-tools-in'); c.rows = 3; c.maxLength = 2000; c.value = String(ctx.value || '').trim().slice(0, 2000);
            lab.append(cap, c);
            const bar = el('p', 'ovc-tools-bar');
            const go = el('button', 'ovt-btn ovc-tools-go'); go.type = 'submit'; go.textContent = 'Make it';
            const a = el('a', 'ovc-tools-page'); a.textContent = 'More ways'; a.target = '_blank'; a.rel = 'noopener'; a.href = `${site}/make`;
            bar.append(go, a); f.append(lab, bar); body.appendChild(f);
            say2('AI writes it from your words, paid from your allowance. It is saved private: only you see it.');
            f.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (making) { say2('Still making the last one.'); return; }
                const words = c.value.trim();
                if (words.length < 8) { say2('Say in a sentence what the tool should do.'); return; }
                making = true; go.disabled = true; go.textContent = 'Making…'; say2('');
                try {
                    const dr = await asMe('/made-tools/draft', { method: 'POST', body: JSON.stringify({ description: words }) });
                    if (!dr.r.ok || !dr.j || !dr.j.body || typeof dr.j.body !== 'object') throw new Error(dr.said);
                    // Left, or another account now: nothing is saved (asMe refuses a changed account before it sends).
                    if (at !== view) return;
                    const mk = await asMe('/made-tools', { method: 'POST', body: JSON.stringify({ ...dr.j.body, visibility: 'private' }) }, dr.sub);
                    if (mk.r.status !== 201 || !mk.j || !mk.j.id) throw new Error(mk.said);
                    mine = null;
                    if (at === view) form2({ id: mk.j.id, name: mk.j.name, made: 'mine' });
                } catch (err) { if (at === view) say2((err && err.message) || 'OpenVibe Tools did not answer. Try again.'); }
                finally { making = false; go.disabled = false; go.textContent = 'Make it'; }
            });
            c.focus();
        }
        function pageLink(d) {
            const a = el('a', 'ovc-tools-page'); a.textContent = 'Its page'; a.target = '_blank'; a.rel = 'noopener';
            a.href = d.made ? `${site}/make#${encodeURIComponent(d.id)}` : Array.isArray(d.hosts) && d.hosts[0] ? `https://${d.hosts[0]}/` : `${base}/`;
            return a;
        }
        // 3. Its answer, into the box.
        function answer(d, text) {
            leave();
            body.textContent = '';
            const out = el('pre', 'ovc-tools-out'); out.tabIndex = 0; out.textContent = text.length > 4000 ? `${text.slice(0, 4000)}…` : text || '(no answer)';
            const bar = el('p', 'ovc-tools-bar');
            const put = el('button', 'ovt-btn ovc-tools-go'); put.type = 'button'; put.textContent = 'Put it in';
            put.addEventListener('click', () => { const v = String(ctx.value || ''); ctx.insert(`${v && !/\s$/.test(v) ? '\n' : ''}${text}`); panel.hidden = true; });
            const again = el('button', 'ovc-tools-again'); again.type = 'button'; again.textContent = 'Change the input';
            again.addEventListener('click', () => form2(d));
            bar.append(put, again);
            body.append(out, bar);
            say2(`${d.name}, on OpenVibe Tools.`);
            put.focus();
        }
        back.addEventListener('click', finder);
        panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
        document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !(button && button.contains && button.contains(e.target))) panel.hidden = true; });
        form.appendChild(panel);
        finder();
    }
    /** The person a Network token names (its subject_id), read from the token itself; null for none. */
    function personOf(t) {
        try { const c = JSON.parse(atob(String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return /^usr_[0-9A-Z]{26}$/.test(c.subject_id) ? c.subject_id : null; } catch { return null; }
    }
    function tool(id, spec) {
        if (!/^[\w-]{1,30}$/.test(id || '') || !spec) return;
        TOOL[id] = Object.assign({}, TOOL[id] || {}, spec);
    }
    const initial = (u) => String((u && (ovAccountLabel(u))) || '?').trim().charAt(0).toUpperCase() || '?';
    const FRAME = 'https://openvibe.network/api/frame';
    const VERBS = { post: { icon: 'send', hint: 'to people' }, ask: { icon: 'spark', word: 'Ask', hint: 'AI answers you' }, do: { icon: 'bolt', word: 'Do', hint: 'Actor does it for you' } };
    const SOURCES = [['web', 'Web', 'globe'], ['openvibe', 'OpenVibe', 'layers'], ['mine', 'Mine', 'file'], ['page', 'This page', 'photo']];
    const choicesCache = new Map();
    // The Frame's model list for a task, in one shape whatever answered (the Frame's groups, or AI's own options).
    // 4.261.0 (the owner, 11-15, on "Loading the models…": "massively optimized, cached … local cache and server cache"):
    // the list is kept on this device for a day and shown at once; the network's answer replaces it when it comes.
    const CHOICES_LOCAL_MS = 24 * 60 * 60 * 1000;
    const localKey = (frame, task) => `ov:composer:choices:${task}:${String(frame).replace(/^https?:\/\//, '').slice(0, 60)}`;
    function localChoices(frame, task) {
        try { const v = JSON.parse(localStorage.getItem(localKey(frame, task)) || 'null'); return v && Date.now() - v.at < CHOICES_LOCAL_MS && v.data && Array.isArray(v.data.groups) ? v.data : null; } catch { return null; }
    }
    async function loadChoices(frame, task, { fresh = false } = {}) {
        const key = `${frame}|${task}`;
        if (!fresh && choicesCache.has(key)) return choicesCache.get(key);
        const job = ovFetch(`${frame}/choices?task=${encodeURIComponent(task)}`, { credentials: 'include', headers: { Accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Models are unavailable right now.'))))
            .then((d) => {
                const data = Array.isArray(d.groups) ? d : (() => { const o = d.options || {}; return { recommended: d.recommended, groups: [['openvibe', 'OpenVibe'], ['keys', 'Your keys'], ['machines', 'Your computers']].map(([id, title]) => ({ id, title, rows: o[id] || [] })) }; })();
                try { localStorage.setItem(localKey(frame, task), JSON.stringify({ at: Date.now(), data })); } catch { /* full or private: memory only */ }
                return data;
            });
        choicesCache.set(key, job);
        job.catch(() => choicesCache.delete(key));
        return job;
    }
    /** Ahead of time, when the page is idle: the sheet then opens on a list already here. */
    function warmChoices(frame, task) {
        const go = () => { if (!localChoices(frame, task)) loadChoices(frame, task).catch(() => {}); else loadChoices(frame, task).catch(() => {}); };
        try { if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 1500); } catch { /* no timers: nothing ahead */ }
    }
    const money = (row) => {
        if (row.free || (row.price && row.price.in === 0) || row.price_estimate_usd === 0) return 'Free';
        if (row.price && row.price.in != null) return `$${Number(row.price.in).toFixed(row.price.in < 1 ? 2 : 1)} / M`;
        if (row.price_estimate_usd != null) return `about $${Number(row.price_estimate_usd).toFixed(3)}`;
        return '';
    };
    function mount(host, o = {}) {
        if (!host) return null;
        styles();
        const name = PRESET[o.preset] ? o.preset : 'post';
        const p = PRESET[name];
        let foldSheet = null;   // this box's own model/source sheet, not a dialog elsewhere on the page
        const form = el('form', 'ovt-composer ovc-v2');
        form.dataset.preset = name;
        if (o.skin && /^[a-z]{2,16}$/.test(String(o.skin))) form.dataset.ovcSkin = String(o.skin);
        if (o.id) form.id = o.id;
        form.setAttribute('data-ovc', '');
        form.setAttribute('data-ovc-max-files', String(o.maxFiles || 10));
        form.setAttribute('data-ovc-max-mb', String(o.maxMb || (o.media ? 300 : 100)));
        if (o.media) { form.setAttribute('data-ovc-media', '1'); form.setAttribute('data-ovc-ids', o.idsName || 'attachments'); }
        if (o.noDraft) form.setAttribute('data-ovc-no-draft', '');
        if (o.noPlus) form.setAttribute('data-ovc-no-more', '');
        if (o.plus && typeof o.plus === 'object') form.dataset.ovcPlus = JSON.stringify(cleanPlus(o.plus));
        const resize = o.resize != null ? Number(o.resize) || 0 : p.resize || 0;
        if (resize) form.setAttribute('data-ovc-resize', String(resize));
        const want = (o.tools || p.tools).filter((t) => TOOL[t]);
        // 4.241.0: what the + shows as a tile is not also a button in the row (the owner, 11-13: "why twice"); a file
        // tool keeps its input in the form, hidden, so the files still go with it.
        const plusTiles = o.noPlus ? [] : (Object.assign({}, PLUS_DEFAULT, CONFIG.plus || {}, o.plus && typeof o.plus === 'object' ? cleanPlus(o.plus) : {}).tiles || []);
        const inPlus = (id) => plusTiles.includes(id) || (id === 'attach' && (plusTiles.includes('file') || plusTiles.includes('photo')));
        if (!want.includes('voice')) form.setAttribute('data-ovc-no-voice', '');
        // A post or a reply opens with one line: the person's picture (or first letter), their name and who sees it.
        const body = el('div', 'ovc-body');
        const head = el('div', 'ovc-head');
        if (p.avatar && o.user) {
            const src = o.user.avatar_url || o.user.avatar;
            const av = src ? el('img', 'ovc-av') : el('span', 'ovc-av');
            if (src) { av.src = src; av.alt = ''; av.loading = 'lazy'; } else av.textContent = initial(o.user);
            // Item 124: no picture, the drawing of their name where the page has faces 'names' (navbar.js OV.face); a
            // picture that breaks gets it from the navbar's rescue, which reads __ovWho.
            av.__ovWho = o.user;
            if (!src && root.OV && typeof root.OV.face === 'function') root.OV.face(av, o.user, 0, false);
            av.setAttribute('aria-hidden', 'true');
            // §Z.3: the name wears its effect, hat and badge (the account's subject, when it carries one).
            const nm = setSubject(el('span', 'ovc-head-n'), o.user); nm.textContent = String(ovAccountLabel(o.user) || '');
            head.append(av, nm);
            wearNames(head);
        }
        const ta = el('textarea');
        ta.name = o.name || 'text'; ta.rows = p.rows; ta.maxLength = o.maxLength || p.max;
        ta.placeholder = o.placeholder || (name === 'post' ? "What's new?" : name === 'agent' ? 'Ask for anything' : name === 'comment' ? 'Write a reply' : 'Write a message');
        ta.setAttribute('aria-label', o.label || ta.placeholder);
        // 4.249.0 (the owner, 11-14: "scroll through different examples people type … more animated"): a box with its own
        // first line keeps it first, then turns through the preset's examples.
        { const base = Array.isArray(o.examples) ? o.examples : EXAMPLES[name]; const ex = base ? (o.placeholder && !Array.isArray(o.examples) ? [o.placeholder, ...base.slice(1)] : base) : null; if (ex && ex.length > 1) form.dataset.ovcExamples = JSON.stringify(ex.slice(0, 8)); }
        ta.setAttribute('data-ovt-text', '');
        if (o.required !== false) ta.required = true;
        const row = el('div', 'ovt-c-row'), tools = el('div', 'ovt-c-tools'), chips = el('div', 'ovc-chips');
        const ctxOf = () => (form.__ovc && form.__ovc.ctx) || null;
        for (const id of want) {
            const t = TOOL[id];
            if (t.builtin) continue;
            if (id === 'camera' && !(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')) continue;
            if (typeof t.run !== 'function' && t.accept === undefined) continue;
            const b = el(typeof t.run === 'function' ? 'button' : 'label', `ovt-btn ovc-t-${id}`, svg(t.path || IC.slash));
            b.title = t.label; b.setAttribute('aria-label', t.label);
            if (typeof t.run === 'function') { b.type = 'button'; b.addEventListener('click', () => { const c = ctxOf(); if (c) t.run(c, b, homeForm(b, form)); }); }
            else {
                const input = el('input'); input.type = 'file'; input.multiple = true; input.tabIndex = -1;
                const acc = o.accept != null && id !== 'photo' ? o.accept : t.accept;
                if (acc) input.accept = acc;
                input.setAttribute('aria-label', t.label);
                b.tabIndex = 0;
                b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
                b.appendChild(input);
            }
            if (inPlus(id)) { b.hidden = true; b.tabIndex = -1; }
            tools.appendChild(b);
        }
        // Option chips: who sees it (a post), how the agent works (agent). A select under a pill: the browser's own list.
        const chip = (spec, path) => {
            if (!spec || !Array.isArray(spec.options) || !spec.options.length) return null;
            const c = el('label', 'ovc-chip', svg(path));
            const v = el('span', 'ovc-chip-v');
            const sel = el('select'); sel.name = spec.name || 'option'; sel.setAttribute('aria-label', spec.label || 'Option');
            spec.options.forEach(([value, label]) => { const op = el('option'); op.value = value; op.textContent = label; sel.appendChild(op); });
            if (spec.value != null) sel.value = spec.value;
            const paint = () => { v.textContent = (sel.selectedOptions[0] && sel.selectedOptions[0].textContent) || ''; };
            sel.addEventListener('change', () => { paint(); if (typeof spec.onChange === 'function') spec.onChange(sel.value); });
            paint();
            c.append(v, sel);
            // 4.264.0: the pill opens OpenVibePicker (search past eight, sheet on a phone, popover by the pill); the select
            // stays for the form and screen readers, and is the list until the picker has loaded.
            const pick = () => {
                const P = root.OpenVibePicker;
                if (!P) return false;
                P.open({
                    anchor: c, title: spec.label || 'Choose', search: 'auto', value: sel.value,
                    rows: [...sel.options].map((op) => ({ id: op.value, name: op.textContent, line: op.dataset.line || '', disabled: op.disabled })),
                    onPick: (row) => { sel.value = row.id; sel.dispatchEvent(new Event('change', { bubbles: true })); },
                });
                return true;
            };
            needPicker().then((P) => { if (P) c.classList.add('ovc-chip--picker'); });
            c.addEventListener('click', (e) => { if (root.OpenVibePicker && pick()) e.preventDefault(); });
            sel.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown'].includes(e.key) && pick()) e.preventDefault(); });
            return c;
        };
        const aud = chip(o.audience, IC.globe), md = chip(o.mode, IC.spark);
        if (aud) chips.appendChild(aud);
        if (md) chips.appendChild(md);
        (Array.isArray(o.chips) ? o.chips : []).forEach((spec) => { const c = chip(spec, IC[spec && spec.icon] || IC.spark); if (c) chips.appendChild(c); });
        // The ring: how much of the limit is used; amber near it, red over it (the words stay; the send waits).
        let ring = null, ringN = null;
        if (p.ring) {
            ring = el('span', 'ovc-ring');
            ring.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26" aria-hidden="true"><circle class="ovc-ring-bg" cx="13" cy="13" r="10"/><circle class="ovc-ring-fg" cx="13" cy="13" r="10" stroke-dasharray="62.83" stroke-dashoffset="62.83" transform="rotate(-90 13 13)"/></svg>';
            ringN = el('span', 'ovc-ring-n'); ringN.setAttribute('aria-hidden', 'true'); ring.appendChild(ringN);
            ring.hidden = true;
        }
        const sendWord = o.submitLabel || p.word || p.send || 'Send';
        const send = el('button', p.send ? 'ovt-send' : 'ovt-send ovt-send--round', p.send ? '' : svg(IC[p.sendIcon || 'up'] || IC.up));
        if (p.send) send.textContent = sendWord;
        send.type = 'submit'; send.disabled = true; send.setAttribute('data-ovt-send', '');
        send.setAttribute('aria-label', sendWord);
        if (!p.send) send.title = sendWord;
        // A post or a reply says who sees it above the box (a phone's row keeps room for the tools); a chat or an agent's
        // box keeps its chip beside the send.
        const above = name === 'post' || name === 'comment';
        // Post · Ask · Do: one switch at the start of the row (a site opts in with verbs).
        const verbs = (Array.isArray(o.verbs) ? o.verbs : []).filter((v) => VERBS[v]);
        let verb = verbs.length ? (verbs.includes(o.verb) ? o.verb : verbs[0]) : 'post';
        const frame = o.frameBase || FRAME;
        const askTask = (o.ask && o.ask.task) || (name === 'agent' ? 'agent' : 'chat');
        let model = null;
        try { model = JSON.parse(localStorage.getItem(`ov:composer:model:${askTask}`) || 'null'); } catch { model = null; }
        model = model || { model: 'openvibe/auto', source: 'openvibe', name: 'Auto' };
        const sources = new Set((o.ask && o.ask.sources) || ['web', 'openvibe']);
        let switcher = null;
        if (verbs.length > 1) {
            switcher = el('div', 'ovc-verbs'); switcher.setAttribute('role', 'group'); switcher.setAttribute('aria-label', 'What this box does');
            verbs.forEach((v) => {
                const word = v === 'post' ? (o.submitLabel || p.word || p.send || 'Send') : VERBS[v].word;
                const b = el('button', 'ovc-verb', svg(IC[v === 'post' ? (p.send ? 'send' : 'send') : VERBS[v].icon]) + `<span>${word}</span>`);
                b.type = 'button'; b.dataset.verb = v; b.title = `${word}: ${VERBS[v].hint}`; b.setAttribute('aria-label', `${word}: ${VERBS[v].hint}`);
                b.addEventListener('click', () => setVerb(v));
                switcher.appendChild(b);
            });
            if (above && head) { switcher.classList.add('ovc-verbs--head'); head.appendChild(switcher); } else row.appendChild(switcher);
        }
        const askChips = el('div', 'ovc-ask-chips'); askChips.setAttribute('role', 'group'); askChips.setAttribute('aria-label', 'How it is answered');
        const modelChip = el('button', 'ovc-chip ovc-chip--btn', `${svg(IC.model)}<span class="ovc-chip-v"></span>`);
        modelChip.type = 'button'; modelChip.setAttribute('aria-haspopup', 'dialog');
        const paintModel = () => { modelChip.querySelector('.ovc-chip-v').textContent = model.name || model.model; modelChip.setAttribute('aria-label', `Model: ${model.name || model.model}. Change it`); };
        const srcChip = el('button', 'ovc-chip ovc-chip--btn', `${svg(IC.globe)}<span class="ovc-chip-v"></span>`);
        srcChip.type = 'button'; srcChip.setAttribute('aria-haspopup', 'dialog');
        const paintSources = () => {
            const on = SOURCES.filter(([id]) => sources.has(id) && (id !== 'page' || (o.ask && o.ask.context)));
            srcChip.querySelector('.ovc-chip-v').textContent = on.length ? on.map(([, w]) => w).join(' · ') : 'No sources';
            srcChip.classList.toggle('is-on', sources.has('web'));
            srcChip.setAttribute('aria-label', `Sources: ${srcChip.textContent}. Change them`);
        };
        const depthChip = chip({ name: 'depth', label: 'Depth', options: [['quick', 'Quick'], ['balanced', 'Balanced'], ['deep', 'Deep research']], value: (o.ask && o.ask.depth) || 'balanced' }, IC.gauge);
        askChips.append(modelChip, srcChip, depthChip);
        paintModel(); paintSources();
        modelChip.addEventListener('click', () => openModels());
        // 4.261.0: the list is asked for ahead of time, so the sheet opens on it (kept on the device too).
        warmChoices(frame, askTask);
        srcChip.addEventListener('click', () => openSources());
        // 4.260.0, how it runs (the owner, 11-15: "you need to be able to choose your harness … configure your model … it's
        // able to interact with link, and you can choose a node … the shared node or your own"): an agent's box says who
        // does it (your Actor, Codes, a coding harness), on what model, and where (OpenVibe, your computer through Link,
        // a computer shared with you, a Codes runner). The lists are the Frame's (GET /api/frame/run-options and
        // /choices), the same on every site; a page may hand its own (o.runOptions) or turn the line off (run: false).
        // The choice is kept on this device and goes with the run (agents.run-start@1 agent, model, where).
        const runOn = name === 'agent' && o.run !== false;
        let runPick = { agent: 'auto', where: 'auto' };
        try { runPick = Object.assign(runPick, JSON.parse(localStorage.getItem('ov:composer:run') || '{}')); } catch { /* private mode */ }
        const runChips = el('div', 'ovc-run'); runChips.setAttribute('role', 'group'); runChips.setAttribute('aria-label', 'How it runs');
        const runChip = (path, label) => { const b = el('button', 'ovc-chip ovc-chip--btn ovc-run-c', `${svg(path)}<span class="ovc-chip-v"></span>`); b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog'); b.dataset.what = label; return b; };
        // 4.284.0: "Harness" (what powers your agent), not "Agent".
        const agentChip = runChip(IC.agent || IC.spark, 'Harness'), runModelChip = runChip(IC.model, 'Model'), whereChip = runChip(IC.computer || IC.globe, 'Runs on');
        let runOpts = null;
        const fallbackRun = () => ({ agents: [{ id: 'auto', name: 'Auto', line: 'The right one for what you ask' }, { id: 'actor', name: 'Actor', line: 'Your agent' }, { id: 'codes', name: 'Codes', line: 'Writes and changes code' }], places: [{ kind: 'auto', name: 'Auto', line: 'Wherever it fits best' }, { kind: 'openvibe', name: 'OpenVibe', line: "OpenVibe's computers" }] });
        const placeKey = (pl) => (pl.kind === 'auto' ? 'auto' : pl.id ? `${pl.kind}:${pl.id}` : pl.kind);
        const paintRun = () => {
            const opts = runOpts || o.runOptions || fallbackRun();
            const a = (opts.agents || []).find((x) => x.id === runPick.agent) || { name: runPick.agent === 'auto' ? 'Auto' : runPick.agent };
            const w = (opts.places || []).find((x) => placeKey(x) === runPick.where) || { name: runPick.where === 'auto' ? 'Auto' : 'OpenVibe' };
            // Unpicked, each says what it is (three bare "Auto" chips said nothing).
            const auto = (v, word) => (v === 'Auto' ? word : v);
            const m = model.name || model.model;
            agentChip.querySelector('.ovc-chip-v').textContent = auto(a.name, 'Any agent'); agentChip.setAttribute('aria-label', `Harness: ${a.name}. Change it`);
            runModelChip.querySelector('.ovc-chip-v').textContent = auto(m, 'Auto model'); runModelChip.setAttribute('aria-label', `Model: ${m}. Change it`);
            whereChip.querySelector('.ovc-chip-v').textContent = auto(w.name, 'Anywhere'); whereChip.setAttribute('aria-label', `Runs on: ${w.name}. Change it`);
            agentChip.classList.toggle('is-on', runPick.agent !== 'auto'); whereChip.classList.toggle('is-on', runPick.where !== 'auto');
        };
        const saveRun = () => { try { localStorage.setItem('ov:composer:run', JSON.stringify(runPick)); } catch { /* private mode */ } paintRun(); };
        const loadRun = async () => {
            if (o.runOptions) return o.runOptions;
            if (runOpts) return runOpts;
            const tok = viewerToken();
            try {
                const r = await ovFetch(`${frame}/run-options`, { credentials: tok ? 'omit' : 'include', headers: { Accept: 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) } });
                if (r.ok) { const d = await r.json(); if (d && Array.isArray(d.agents) && Array.isArray(d.places)) runOpts = d; }
            } catch { /* the short list stands */ }
            return runOpts || fallbackRun();
        };
        // 4.264.0: OpenVibePicker when it has loaded (the same rows, a search past eight, a popover by its chip on a
        // computer); the box's own sheet otherwise.
        let pickAnchor = null;   // the chip that opened the choice: the picker's popover sits by it
        const pickSheet = (title, rows, isOn, onPick, anchor = null) => (root.OpenVibePicker ? root.OpenVibePicker.open({
            anchor: anchor || pickAnchor, title, search: 'auto',
            rows: rows.map((row, i) => ({ id: String(row.id ?? row.value ?? i), name: row.name, line: row.line || '', disabled: !!row.disabled, icon: row.glyph || row.icon || '' })),
            value: (() => { const on = rows.find((row) => isOn(row)); return on ? String(on.id ?? on.value ?? rows.indexOf(on)) : null; })(),
            onPick: (picked) => { const row = rows.find((r, i) => String(r.id ?? r.value ?? i) === String(picked.id)); if (row) { onPick(row); ta.focus(); } },
        }) : sheet(title, (b, close) => {
            const list = el('div', 'ovc-models');
            rows.forEach((row) => {
                const r = el('div', 'ovc-model');
                const btn = el('button', 'ovc-model-b'); btn.type = 'button'; btn.setAttribute('aria-pressed', String(isOn(row)));
                if (row.disabled) btn.disabled = true;
                const mark = el('span', 'ovc-model-m'); mark.textContent = String(row.name || '?').trim().charAt(0).toUpperCase();
                const t = el('span', 'ovc-model-t'); const nm = el('b'); nm.textContent = row.name; const ln = el('small'); ln.textContent = row.line || '';
                t.append(nm, ln); btn.append(mark, t);
                btn.addEventListener('click', () => { onPick(row); close(); ta.focus(); });
                r.append(btn); list.append(r);
            });
            b.append(list);
        }));
        // Your own setup at the end of Agent and Runs on (the owner, 11-16: "a place where it brings you to set up your
        // different harnesses and API keys … even if you choose Actor … the shared node, their own computer"): the places
        // that already do each part (ov-session.js keeps the same list); the Frame's options may send their own.
        const SETUP = [
            // Match the session's setup destinations. The Frame's machines id still means managing computers.
            { id: 'keys', name: 'Your own AI key', line: 'Anthropic, OpenAI, OpenRouter, Gemini and more: sealed in OpenVibe.AI, used instead of the free allowance', url: 'https://openvibe.actor/chat/model' },
            { id: 'machines', name: 'Your computers', line: 'Add one with OpenVibe Link, then choose what runs there and who else may use it', url: 'https://openvibe.link/machines' },
            { id: 'harnesses', name: 'Your harnesses', line: 'Claude Code, Codex, OpenCode and the rest: installed and signed in where they run', url: 'https://openvibe.codes/setup' },
            { id: 'signins', name: 'Your Locker', line: 'Sign-ins, keys and email for your agents, sealed: an agent asks you before it uses one', url: 'https://openvibe.locker/passwords' },
        ];
        // add-computer answers 400 without the page to come back to.
        const setupUrl = (x) => { if (!x || !x.url) return null; if (!x.back) return x.url; try { const u = new URL(x.url); u.searchParams.set('return_to', window.location.href); return u.href; } catch { return x.url; } };
        const setupOf = (opts) => { const own = opts && Array.isArray(opts.setup) ? opts.setup.filter((x) => x && x.id && x.name && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(String(x.url || ''))) : []; return own.length ? own.slice(0, 12) : SETUP; };
        const SETUP_ROW = { id: '__setup', name: 'Use your own…', line: 'Your computers, harnesses, keys and Locker, instead of OpenVibe\'s' };
        const openSetup = (opts, anchor) => setTimeout(() => pickSheet('Your own setup', setupOf(opts), () => false, (x) => { const url = setupUrl(x); if (!url) return; try { window.open(url, '_blank', 'noopener'); } catch { /* a blocked window */ } }, anchor), 230);
        agentChip.addEventListener('click', async () => { pickAnchor = agentChip; const opts = await loadRun(); pickSheet('Harness', [...(opts.agents || []), SETUP_ROW], (x) => x.id === runPick.agent, (x) => { if (x.id === SETUP_ROW.id) return openSetup(opts, agentChip); runPick.agent = x.id; if (runPick.where === 'openvibe' && coding(opts)) runPick.where = 'auto'; saveRun(); }); });
        // Coding (Codes or a coding harness) never runs on OpenVibe's own server (the owner, 11-15): its sheet leaves
        // OpenVibe out, and Auto means a shared node or your computer.
        const coding = (opts) => { const a = (opts.agents || []).find((x) => x.id === runPick.agent); return runPick.agent === 'codes' || !!(a && (a.kind === 'harness' || a.kind === 'codes')); };
        const placesFor = (opts) => (coding(opts) ? (opts.places || []).filter((x) => x.kind !== 'openvibe').map((x) => (x.kind === 'auto' ? { ...x, line: 'A shared node or your own computer' } : x)) : (opts.places || []));
        whereChip.addEventListener('click', async () => { pickAnchor = whereChip; const opts = await loadRun(); pickSheet('Runs on', [...placesFor(opts), SETUP_ROW], (x) => x.id !== SETUP_ROW.id && placeKey(x) === runPick.where, (x) => { if (x.id === SETUP_ROW.id) return openSetup(opts, whereChip); runPick.where = placeKey(x); saveRun(); }); });
        runModelChip.addEventListener('click', () => openModels());
        warmChoices(frame, askTask);
        // A page's own choices lead the line (4.260.0; Codes' "Works on"): { id, icon, label, value, options: [{ value,
        // name, line, disabled }], onPick(value) }, each a chip that opens the same sheet as the others.
        // options may be a list or a function (read when the sheet opens: a page's list can grow after the box mounts).
        const optionsOf = (spec) => { try { const v = typeof spec.options === 'function' ? spec.options() : spec.options; return Array.isArray(v) ? v : []; } catch { return []; } };
        const extraChips = (Array.isArray(o.runChips) ? o.runChips : []).filter((c) => c && optionsOf(c).length).map((spec) => {
            let value = spec.value;
            const c = runChip(IC[spec.icon] || IC.repo || IC.spark, spec.label || 'Option');
            const paint = () => { const list = optionsOf(spec); const it = list.find((x) => String(x.value) === String(value)) || list[0]; c.querySelector('.ovc-chip-v').textContent = it ? it.name : ''; c.setAttribute('aria-label', `${spec.label || 'Option'}: ${it ? it.name : ''}. Change it`); };
            c.addEventListener('click', () => (pickAnchor = c) && pickSheet(spec.label || 'Option', optionsOf(spec).map((x) => ({ ...x, name: x.name, line: x.line })), (x) => String(x.value) === String(value), (x) => { value = x.value; paint(); if (typeof spec.onPick === 'function') spec.onPick(x.value); }));
            paint();
            return c;
        });
        if (runOn) { runChips.append(...extraChips, agentChip, runModelChip, whereChip); paintRun(); loadRun().then(paintRun); needPicker(); }
        const runValue = () => {
            if (!runOn) return null;
            const opts = runOpts || o.runOptions || fallbackRun();
            const where = runPick.where === 'auto' ? null : (opts.places || []).find((x) => placeKey(x) === runPick.where) || null;
            const m = model && model.model && model.model !== 'openvibe/auto' ? { id: model.model, source: model.source || 'openvibe', ...(model.machine ? { machine: model.machine } : {}), ...(model.name ? { name: model.name } : {}) } : null;
            return { agent: runPick.agent || 'auto', ...(m ? { model: m } : {}), ...(where && where.kind !== 'auto' ? { where: { kind: where.kind, ...(where.id ? { id: where.id } : {}), ...(where.name ? { name: where.name } : {}) } } : {}) };
        };
        row.appendChild(tools);
        if (!above) row.appendChild(chips);
        if (ring) row.appendChild(ring);
        row.appendChild(send);
        if (above && chips.children.length) head.appendChild(chips);
        if (head.children.length) body.appendChild(head);
        // Ask and Do's chips: a line of their own above the words (scrolls sideways on a narrow screen, never wider).
        if (verbs.includes('ask') || verbs.includes('do')) body.appendChild(askChips);
        if (runOn) body.appendChild(runChips);
        body.append(ta, row);
        const note = el('p', 'ovc-note'); note.setAttribute('data-ovt-note', ''); note.setAttribute('role', 'status');
        form.append(body, note);
        host.appendChild(form);
        if (o.upload || o.mentions || o.commands || o.beforeSend) {
            mod({ id: `mount-${o.id || Math.random().toString(36).slice(2, 8)}`, match: (f) => f === form, upload: o.upload, mentions: o.mentions, commands: o.commands, beforeSend: o.beforeSend });
        }
        const api = enhance(form);
        // A post's or a reply's pictures and files go under its words, as a feed shows them; a chat or an agent's box keeps
        // them above the line it types in.
        if (above) { const strip = body.querySelector('.ovc-files'); if (strip) ta.after(strip); }
        if (ring) {
            const C = 62.83, fg = ring.querySelector('.ovc-ring-fg');
            const paint = () => {
                const used = ta.value.length / ta.maxLength;
                const remaining = Math.max(0, ta.maxLength - ta.value.length);
                // 4.463.0 (design review, 12-17: "the ring reads as a loading spinner"): it appears only near
                // the limit, small, with how much is left written inside it.
                ring.hidden = !(ta.value.length && remaining <= 100);
                ringN.textContent = remaining <= 100 ? String(remaining) : '';
                fg.setAttribute('stroke-dashoffset', String(C * (1 - Math.min(1, used))));
                ring.classList.toggle('is-near', remaining <= 100 && remaining > 0);
                ring.classList.toggle('is-over', remaining <= 0 && ta.value.length >= ta.maxLength);
            };
            ta.addEventListener('input', paint); paint();
        }
        const setBusy = (on) => {
            form.classList.toggle('is-busy', !!on);
            send.disabled = !form.classList.contains('is-running') && (!!on || (!ta.value.trim() && !api.files().length));
            paintFold();
        };
        const values = () => Object.fromEntries([...chips.querySelectorAll('select')].map((sel) => [sel.name, sel.value]));
        // While a run works the send is Stop (the agents portal's box): a click calls onStop, nothing is sent.
        let stopFn = null;
        const sendFace = send.innerHTML, sendLabel = send.getAttribute('aria-label');
        send.addEventListener('click', (e) => { if (!stopFn) return; e.preventDefault(); e.stopImmediatePropagation(); const f = stopFn; try { f(); } catch (err) { console.error(err); } }, true);
        const setRunning = (on, onStop) => {
            stopFn = on ? (typeof onStop === 'function' ? onStop : () => {}) : null;
            form.classList.toggle('is-running', !!on);
            if (on) { send.innerHTML = svg(IC.stop); send.classList.add('ovt-send--round'); send.setAttribute('aria-label', 'Stop'); send.title = 'Stop'; send.disabled = false; }
            else {
                send.innerHTML = sendFace; send.classList.toggle('ovt-send--round', !p.send); send.setAttribute('aria-label', sendLabel); send.title = '';
                if (form.classList.contains('is-busy')) send.disabled = true;
                api.refresh();
            }
            paintFold();
        };
        // One bar above the box at a time: "Editing your message" or "Replying to …" (openvibe.design rule 138: a
        // message's actions are a cluster at its corner, and what they start is said here, in the box).
        let bar = null, barClose = null, editing = null, replying = null;
        const clearBar = () => {
            const f = barClose; barClose = null;
            if (bar) { bar.remove(); bar = null; }
            form.classList.remove('is-editing', 'is-replying');
            if (f) f();
            paintFold();
        };
        const showBar = (icon, title, detail, onClose, kind) => {
            clearBar();
            bar = el('div', 'ovc-bar', svg(icon));
            if (kind) bar.dataset.kind = kind;
            const t = el('b'); t.textContent = title;
            const d = el('span'); d.textContent = detail || '';
            const x = el('button', 'ovc-bar-x', svg(IC.x)); x.type = 'button'; x.title = 'Cancel'; x.setAttribute('aria-label', `Cancel: ${title}`);
            x.addEventListener('click', () => { clearBar(); ta.focus(); });
            bar.append(t, d, x);
            body.insertBefore(bar, head.parentNode === body ? head.nextSibling : body.firstChild);
            barClose = onClose;
            paintFold();
        };
        const sendFaceOf = () => { send.innerHTML = sendFace; send.classList.toggle('ovt-send--round', !p.send); send.setAttribute('aria-label', sendLabel); send.title = ''; };
        const edit = (spec = {}) => {
            const draft = editing ? editing.draft : ta.value;
            if (replying) clearBar();
            showBar(IC.pen, spec.label || 'Editing your message', 'Enter saves · Esc cancels', () => {
                const was = editing; editing = null;
                sendFaceOf();
                if (was && !was.saved) { ta.value = was.draft; ta.dispatchEvent(new Event('input', { bubbles: true })); if (typeof was.onCancel === 'function') was.onCancel(); }
                api.refresh();
            }, 'edit');
            editing = { draft, onSave: spec.onSave, onCancel: spec.onCancel, saved: false };
            form.classList.add('is-editing');
            ta.value = String(spec.text || '');
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            send.innerHTML = svg(IC.check); send.classList.add('ovt-send--round'); send.setAttribute('aria-label', 'Save'); send.title = 'Save';
            api.refresh();
            ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length;
        };
        const reply = (spec = {}) => {
            if (editing) clearBar();
            const who = String(spec.name || 'someone');
            showBar(IC.reply, `Replying to ${who}`, String(spec.text || '').slice(0, 140), () => { const was = replying; replying = null; if (was && typeof was.onClear === 'function') was.onClear(); }, 'reply');
            replying = { data: spec.data !== undefined ? spec.data : { name: who, text: spec.text }, onClear: spec.onClear };
            form.classList.add('is-replying');
            ta.focus();
        };
        // 4.236.0: any context above the words, inside the box (a quote, a file being answered, a poll being set up):
        // bar({ icon: an SVG path, title, detail, kind, onClose }). One bar at a time, as edit and reply.
        const contextBar = (spec = {}) => {
            if (editing || replying) clearBar();
            showBar(PATH_OK.test(spec.icon || '') ? spec.icon : IC.reply, String(spec.title || ''), String(spec.detail || '').slice(0, 140), typeof spec.onClose === 'function' ? spec.onClose : null, String(spec.kind || 'context').slice(0, 20));
        };
        ta.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar) { e.preventDefault(); e.stopPropagation(); clearBar(); } });
        // ── Post · Ask · Do ──
        const postFace = send.innerHTML, postLabel = send.getAttribute('aria-label'), postRound = send.classList.contains('ovt-send--round');
        function setVerb(v) {
            if (!VERBS[v] || (verbs.length && !verbs.includes(v))) return;
            verb = v;
            form.dataset.verb = v;
            form.classList.toggle('is-asking', v !== 'post');
            if (switcher) switcher.querySelectorAll('.ovc-verb').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.verb === v)));
            if (v === 'post') { send.innerHTML = postFace; send.classList.toggle('ovt-send--round', postRound); send.setAttribute('aria-label', postLabel); }
            else { send.innerHTML = svg(IC[VERBS[v].icon]); send.classList.add('ovt-send--round'); send.setAttribute('aria-label', VERBS[v].word); }
            ta.placeholder = v === 'ask' ? 'Ask anything' : v === 'do' ? 'Tell Actor what to do' : (o.placeholder || ta.dataset.ovcPlaceholder || ta.placeholder);
            api.refresh();
        }
        ta.dataset.ovcPlaceholder = ta.placeholder;
        // A sheet (the whole width on a phone) for the model list and the sources.
        function sheet(title, build) {
            const dlg = el('dialog', 'ovc-sheet'); dlg.setAttribute('aria-label', title);
            dlg.innerHTML = `<div class="ovc-sheet-h"><b></b><button type="button" class="ovc-bar-x" aria-label="Close">${svg(IC.x)}</button></div><div class="ovc-sheet-b"></div>`;
            dlg.querySelector('b').textContent = title;
            foldSheet = dlg;
            const endFold = () => { if (foldSheet === dlg) { foldSheet = null; paintFold(); } };
            const close = () => { try { dlg.close(); } catch { /* closed */ } dlg.remove(); endFold(); };
            dlg.addEventListener('close', endFold);
            dlg.querySelector('.ovc-bar-x').addEventListener('click', close);
            dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
            dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
            document.body.appendChild(dlg);
            build(dlg.querySelector('.ovc-sheet-b'), close);
            if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
            paintFold();
            return dlg;
        }
        function openModels() {
            sheet('Model', async (b, close) => {
                // 4.261.0 (the owner, 11-15: "better organization and more features … different and better"): search; filters
                // (free, fast, vision, tools, your keys, your computers); sort (best, cheapest, fastest); Recommended and your
                // recent picks first, then every lab in its own group with its count; each row says what the model can do.
                const find = el('input', 'ovc-sheet-find'); find.type = 'search'; find.placeholder = 'Find a model, a lab or a feature'; find.setAttribute('aria-label', 'Find a model');
                const chips = el('div', 'ovc-mfilters'); chips.setAttribute('role', 'toolbar'); chips.setAttribute('aria-label', 'Show');
                const sorts = el('div', 'ovc-msort'); sorts.setAttribute('role', 'radiogroup'); sorts.setAttribute('aria-label', 'Sort by');
                const list = el('div', 'ovc-models');
                b.append(find, chips, sorts, list);
                const recentKey = `ov:composer:recent:${askTask}`;
                const recent = (() => { try { return JSON.parse(localStorage.getItem(recentKey) || '[]').filter((x) => x && x.model).slice(0, 4); } catch { return []; } })();
                const pick = (row) => {
                    model = { model: row.model, source: row.source || 'openvibe', ...(row.machine ? { machine: row.machine } : {}), name: row.name || row.model };
                    try {
                        localStorage.setItem(`ov:composer:model:${askTask}`, JSON.stringify(model));
                        const next = [{ model: model.model, source: model.source, machine: model.machine || null }, ...recent.filter((x) => !(x.model === model.model && (x.source || 'openvibe') === model.source))].slice(0, 4);
                        localStorage.setItem(recentKey, JSON.stringify(next));
                    } catch { /* private mode */ }
                    paintModel(); if (runOn) paintRun(); close(); ta.focus();
                };
                const hue = (t) => { let x = 7; for (const c of String(t || 'ov')) x = (x * 31 + c.codePointAt(0)) % 360; return x; };
                // The lab that made a model (its id: openrouter/<lab>/<model> or <lab>/<model>), never the host it runs on.
                const LABS = { anthropic: 'Anthropic', google: 'Google', openai: 'OpenAI', 'meta-llama': 'Meta', meta: 'Meta', qwen: 'Qwen', deepseek: 'DeepSeek', mistralai: 'Mistral', mistral: 'Mistral',
                    nvidia: 'NVIDIA', cohere: 'Cohere', 'x-ai': 'xAI', xai: 'xAI', moonshotai: 'Moonshot', kimi: 'Moonshot', 'z-ai': 'Z.ai', glm: 'Z.ai', liquid: 'Liquid', minimax: 'MiniMax', microsoft: 'Microsoft',
                    amazon: 'Amazon', ibm: 'IBM', 'ibm-granite': 'IBM', baidu: 'Baidu', tencent: 'Tencent', bytedance: 'ByteDance', perplexity: 'Perplexity', inception: 'Inception', 'dots-studio': 'Dots Studio' };
                const HOSTS = new Set(['openrouter', 'together', 'fireworks', 'groq', 'deepinfra', 'novita', 'nebius', 'hyperbolic', 'baseten', 'siliconflow', 'chutes', 'parasail', 'featherless', 'cerebras', 'sambanova', 'venice', 'nanogpt', 'iteracompute', 'shared', 'local']);
                const labOf = (row) => {
                    const parts = String(row.model || '').split('/');
                    const id = (parts.length > 2 || (parts.length > 1 && HOSTS.has(parts[0]))) ? parts[1] : parts[0];
                    const key = String(id || '').toLowerCase().replace(/:.*$/, '');
                    if (row.source === 'machines') return String(row.maker || 'Your computer');
                    return LABS[key] || (key ? key.replace(/(^|[-_])([a-z])/g, (m, a, c) => (a ? ' ' : '') + c.toUpperCase()) : String(row.maker || 'Other'));
                };
                const hostOf = (row) => { const parts = String(row.model || '').split('/'); return parts.length > 2 || (parts.length > 1 && HOSTS.has(parts[0])) ? String(row.maker || parts[0]).replace(/\s*\([^)]*\)\s*$/, '') : ''; };
                // "Google: Gemma 4 26B (free)" reads "Gemma 4 26B" under Google, its Free tag beside it.
                const shortName = (row) => String(row.name || row.model).replace(/^[^:]{2,40}:\s+/, '').replace(/\s*\(free\)\s*$/i, '');
                const kb = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
                const fast = (row) => Number.isFinite(Number(row.speed)) && Number(row.speed) <= 1200;
                const cheap = (row) => (row.free ? -1 : row.price && row.price.out != null ? Number(row.price.out) : row.price && row.price.in != null ? Number(row.price.in) : Infinity);
                const priceWords = (row) => {
                    if (row.free || (row.price && row.price.in === 0 && (row.price.out === 0 || row.price.out == null))) return '';
                    const p = row.price || {};
                    const f = (v) => `$${Number(v) < 1 ? Number(v).toFixed(2) : Number(v).toFixed(Number(v) < 10 ? 1 : 0)}`;
                    if (p.in != null && p.out != null) return `${f(p.in)} in · ${f(p.out)} out`;
                    return money(row);
                };
                const rowEl = (row, rec) => {
                    const r = el('div', 'ovc-model');
                    const btn = el('button', 'ovc-model-b'); btn.type = 'button';
                    btn.setAttribute('aria-pressed', String(row.model === model.model && (row.source || 'openvibe') === (model.source || 'openvibe')));
                    const maker = row.model === 'openvibe/auto' ? 'OpenVibe' : labOf(row);
                    const mark = el('span', 'ovc-model-m'); mark.textContent = maker.charAt(0).toUpperCase(); mark.style.setProperty('--ovc-h', String(hue(maker)));
                    const t = el('span', 'ovc-model-t'); const line = el('span', 'ovc-model-n'); const n = el('b'); n.textContent = row.model === 'openvibe/auto' ? 'Auto' : shortName(row); n.title = row.name || row.model; line.appendChild(n);
                    if (rec) { const badge = el('em', 'ovc-model-rec'); badge.textContent = 'Recommended'; line.appendChild(badge); }
                    const tags = el('span', 'ovc-model-tags');
                    const tag = (cls, words, title) => { const g = el('i', `ovc-mtag ${cls}`); g.textContent = words; if (title) g.title = title; tags.appendChild(g); };
                    if (row.free) tag('is-free', 'Free');
                    if (fast(row)) tag('is-fast', 'Fast', `Answers in about ${Math.round(Number(row.speed))} ms`);
                    if (row.vision) tag('is-vision', 'Vision', 'Reads pictures');
                    if (row.tools) tag('is-tools', 'Tools', 'Can use tools');
                    if (row.context) tag('is-ctx', kb(Number(row.context)), `Reads up to ${Number(row.context).toLocaleString('en-US')} tokens`);
                    const d = el('small'); d.textContent = [priceWords(row), row.detail && !row.price ? row.detail : '', row.source === 'keys' ? 'your key' : row.source === 'machines' ? 'your computer' : hostOf(row) ? `via ${hostOf(row)}` : ''].filter(Boolean).join(' · ');
                    t.append(line, tags, d); btn.append(mark, t);
                    btn.addEventListener('click', () => pick(row));
                    r.appendChild(btn);
                    if (row.url) { const a = el('a', 'ovc-model-x', svg(IC.ext)); a.href = row.url; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Compare on OpenVibe.Exchange'; a.setAttribute('aria-label', `${row.name || row.model} on OpenVibe.Exchange`); r.appendChild(a); }
                    r.dataset.find = `${row.name || ''} ${row.model || ''} ${maker} ${row.maker || ''} ${row.free ? 'free' : ''} ${row.vision ? 'vision' : ''} ${row.tools ? 'tools' : ''}`.toLowerCase();
                    return r;
                };
                const auto = { model: 'openvibe/auto', source: 'openvibe', name: 'Auto', detail: 'OpenVibe picks the best model for each question', maker: 'OpenVibe' };
                let data = localChoices(frame, askTask);
                let filter = 'all', sort = 'best';
                const FILTERS = [['all', 'All'], ['free', 'Free'], ['fast', 'Fast'], ['vision', 'Vision'], ['tools', 'Tools'], ['keys', 'Your keys'], ['machines', 'Your computers']];
                const SORTS = [['best', 'Best'], ['cheap', 'Cheapest'], ['fast', 'Fastest']];
                const rowsOf = (d) => (d && Array.isArray(d.groups) ? d.groups.flatMap((g) => (g.rows || []).map((r) => ({ ...r, source: g.id === 'keys' || g.id === 'machines' ? g.id : (r.source || g.id) }))) : []);
                const passes = (r) => filter === 'all' || (filter === 'free' && r.free) || (filter === 'fast' && fast(r)) || (filter === 'vision' && r.vision) || (filter === 'tools' && r.tools) || (filter === r.source);
                const order = (a, c) => (sort === 'cheap' ? cheap(a) - cheap(c) : sort === 'fast' ? (Number(a.speed) || 9e9) - (Number(c.speed) || 9e9) : (Number(c.score) || 0) - (Number(a.score) || 0)) || String(a.name).localeCompare(String(c.name));
                function paint() {
                    const rows = rowsOf(data);
                    const has = (id) => id === 'all' || rows.some((r) => (id === 'keys' || id === 'machines' ? r.source === id : id === 'free' ? r.free : id === 'fast' ? fast(r) : r[id]));
                    chips.textContent = '';
                    FILTERS.filter(([id]) => has(id)).forEach(([id, word]) => { const c = el('button', 'ovc-mchip'); c.type = 'button'; c.textContent = word; c.setAttribute('aria-pressed', String(filter === id)); c.addEventListener('click', () => { filter = id; paint(); }); chips.appendChild(c); });
                    sorts.textContent = '';
                    SORTS.forEach(([id, word]) => { const c = el('button', 'ovc-msort-b'); c.type = 'button'; c.setAttribute('role', 'radio'); c.textContent = word; c.setAttribute('aria-checked', String(sort === id)); c.addEventListener('click', () => { sort = id; paint(); }); sorts.appendChild(c); });
                    list.textContent = '';
                    const q = find.value.trim().toLowerCase();
                    const rec = data && data.recommended;
                    const isRec = (r) => rec && rec.model === r.model && (rec.source || 'openvibe') === (r.source || 'openvibe');
                    if (!q && filter === 'all') list.appendChild(rowEl(auto));
                    if (!data) { const wait = el('p', 'ovc-sheet-note'); wait.textContent = 'Loading the models…'; list.appendChild(wait); return; }
                    const shown = rows.filter(passes).filter((r) => !q || `${r.name || ''} ${r.model || ''} ${r.maker || ''} ${labOf(r)} ${r.free ? 'free' : ''} ${r.vision ? 'vision' : ''} ${r.tools ? 'tools' : ''}`.toLowerCase().includes(q));
                    const section = (title, items, count) => {
                        if (!items.length) return;
                        const h = el('h3'); h.textContent = title; if (count) { const c = el('span', 'ovc-mcount'); c.textContent = String(count); h.appendChild(c); } list.appendChild(h);
                        items.forEach((r, i) => { const x = rowEl(r, isRec(r)); x.style.setProperty('--i', String(Math.min(i, 8))); list.appendChild(x); });
                    };
                    if (q || filter !== 'all' || sort !== 'best') { section(q ? 'Found' : 'Models', shown.sort(order), shown.length); }
                    else {
                        const top = shown.filter(isRec);
                        const mine = recent.map((x) => shown.find((r) => r.model === x.model && (r.source || 'openvibe') === (x.source || 'openvibe'))).filter((r) => r && !isRec(r));
                        section('Recommended', top);
                        section('Recent', mine);
                        section('Your keys', shown.filter((r) => r.source === 'keys').sort(order), 0);
                        section('Your computers', shown.filter((r) => r.source === 'machines').sort(order), 0);
                        const labs = new Map();
                        // Each model once: the recommended one is not listed again under its lab.
                        shown.filter((r) => (r.source || 'openvibe') === 'openvibe' && !isRec(r)).forEach((r) => { const k = labOf(r); if (!labs.has(k)) labs.set(k, []); labs.get(k).push(r); });
                        [...labs.entries()].sort((a, c) => c[1].length - a[1].length || a[0].localeCompare(c[0])).forEach(([lab, items]) => section(lab, items.sort(order), items.length));
                    }
                    if (!shown.length) { const none = el('p', 'ovc-sheet-note'); none.textContent = q ? `Nothing matches “${find.value.trim()}”.` : 'No model here yet.'; list.appendChild(none); }
                    const more = el('a', 'ovc-sheet-more', `Every model, compared, on OpenVibe.Exchange ${svg(IC.ext)}`); more.href = 'https://openvibe.exchange/models'; more.target = '_blank'; more.rel = 'noopener';
                    list.appendChild(more);
                }
                paint();
                find.addEventListener('input', paint);
                // The kept list is shown at once; the network's answer repaints it when it differs.
                const keptJson = data ? JSON.stringify(data) : '';
                loadChoices(frame, askTask, { fresh: !!data }).then((d) => { if (JSON.stringify(d) !== keptJson && b.isConnected) { data = d; paint(); } })
                    .catch((err) => { if (!data && b.isConnected) { list.textContent = ''; const e = el('p', 'ovc-sheet-note'); e.textContent = (err && err.message) || 'Models are unavailable right now.'; list.appendChild(e); } });
                find.focus();
            });
        }
        function openSources() {
            sheet('What the answer may read', (b) => {
                SOURCES.forEach(([id, word, icon]) => {
                    if (id === 'page' && !(o.ask && o.ask.context)) return;
                    const lab = el('label', 'ovc-src', `${svg(IC[icon])}<span><b></b><small></small></span>`);
                    lab.querySelector('b').textContent = word;
                    lab.querySelector('small').textContent = id === 'web' ? 'Search the web (OpenVibe Search, then other engines)' : id === 'openvibe' ? 'Posts, streams, videos, wiki and pastes on OpenVibe' : id === 'mine' ? 'Your own posts, files and chats' : `This ${(o.ask.context && o.ask.context.kind) || 'page'}`;
                    const box = el('input'); box.type = 'checkbox'; box.checked = sources.has(id); box.setAttribute('role', 'switch');
                    box.addEventListener('change', () => { if (box.checked) sources.add(id); else sources.delete(id); paintSources(); });
                    lab.appendChild(box);
                    b.appendChild(lab);
                });
            });
        }
        // The answer (or the run) under the box: streamed text, its sources, the model and three ways on.
        let card = null;
        function answer(question) {
            if (card) card.remove();
            card = el('section', 'ovc-answer'); card.setAttribute('aria-live', 'polite');
            card.innerHTML = `<header>${svg(IC[verb === 'do' ? 'bolt' : 'spark'])}<b></b><small></small><button type="button" class="ovc-bar-x" aria-label="Close the answer">${svg(IC.x)}</button></header><div class="ovc-answer-t"></div><ol class="ovc-cites" hidden></ol><footer hidden></footer>`;
            card.querySelector('b').textContent = verb === 'do' ? 'Actor' : 'Answer';
            card.querySelector('small').textContent = model.name || '';
            const body = card.querySelector('.ovc-answer-t'), cites = card.querySelector('.ovc-cites'), foot = card.querySelector('footer');
            body.textContent = verb === 'do' ? 'Planning…' : 'Thinking…'; body.classList.add('is-waiting');
            card.querySelector('.ovc-bar-x').addEventListener('click', () => { card.remove(); card = null; });
            form.after(card);
            let started = false;
            const ctl = {
                el: card,
                append(delta) { if (!started) { body.textContent = ''; body.classList.remove('is-waiting'); started = true; } body.textContent += String(delta || ''); },
                set(t) { started = true; body.classList.remove('is-waiting'); body.textContent = String(t || ''); },
                cite(list) {
                    cites.replaceChildren();
                    (list || []).forEach((c, i) => {
                        const li = el('li'); const a = el('a'); a.href = c.url; a.target = '_blank'; a.rel = 'noopener nofollow';
                        a.textContent = `${c.n || i + 1}. ${c.title || c.site || c.url}`; if (c.site) a.title = c.site;
                        li.appendChild(a); cites.appendChild(li);
                    });
                    cites.hidden = !cites.children.length;
                },
                done(meta = {}) {
                    if (meta.answer != null) ctl.set(meta.answer);
                    if (meta.citations) ctl.cite(meta.citations);
                    if (meta.cost != null) card.querySelector('small').textContent = `${model.name || ''} · $${Number(meta.cost).toFixed(3)}`;
                    // 4.330.0, Auto's receipt (AI #665 through the Frame): which model answered and why, in one line.
                    card.querySelector('.ovc-receipt')?.remove();
                    if (meta.receipt && typeof meta.receipt.why === 'string' && meta.receipt.why) {
                        const rc = el('p', 'ovc-receipt');
                        if (meta.receipt.chose) { const b = el('b'); b.textContent = String(meta.receipt.chose).slice(0, 80); rc.append(b, document.createTextNode(': ')); }
                        rc.append(document.createTextNode(String(meta.receipt.why).slice(0, 300)));
                        foot.before(rc);
                    }
                    foot.replaceChildren();
                    const act = (label, fn) => { const b = el('button', 'ovc-answer-a'); b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); foot.appendChild(b); };
                    if (verbs.includes('post')) act(name === 'chat' ? 'Send it' : name === 'comment' ? 'Reply with it' : 'Post it', () => { setVerb('post'); ta.value = body.textContent; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); });
                    act('Continue in Vibe', () => { form.dispatchEvent(new CustomEvent('ovc:continue', { bubbles: true, detail: { run: meta.run, question } })); if (root.OVDock && typeof root.OVDock.open === 'function') root.OVDock.open('vibe', { run: meta.run, text: question }); });
                    if (verb === 'ask' && verbs.includes('do')) act('Do this', () => { setVerb('do'); ta.value = question; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); });
                    foot.hidden = false;
                },
                fail(msg) { started = true; body.classList.remove('is-waiting'); body.classList.add('is-bad'); body.textContent = String(msg || 'That did not work. Try again.'); },
            };
            return ctl;
        }
        // Ask or Do through the Frame: start the run, then follow its events (AG-UI) into the card.
        async function viaFrame(value, ctl) {
            const r = await ovFetch(`${frame}/${value.verb}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(value) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.run) throw new Error(d.detail || d.error || (r.status === 401 ? 'Sign in to ask.' : 'Could not ask right now.'));
            const events = d.events || `${frame.replace(/\/api\/frame\/?$/, '')}/api/v1/runs/${encodeURIComponent(d.run)}/events`;
            const eventsUrl = ovNetworkUrl(events);
            if (typeof EventSource !== 'function' || eventsUrl === null) return;
            await new Promise((resolve) => {
                const es = new EventSource(eventsUrl, { withCredentials: true });
                const end = () => { es.close(); resolve(); };
                es.onmessage = (m) => {
                    let ev = null; try { ev = JSON.parse(m.data); } catch { return; }
                    if (ev.type === 'TEXT_MESSAGE_CONTENT') ctl.append(ev.delta);
                    else if (ev.type === 'CUSTOM' && ev.name === 'citations') ctl.cite(ev.value);
                    else if (ev.type === 'RUN_FINISHED') { ctl.done({ run: d.run, ...(ev.result || {}) }); end(); }
                    else if (ev.type === 'RUN_ERROR') { ctl.fail(ev.message); end(); }
                };
                es.onerror = () => { if (es.readyState === 2) { ctl.fail('The answer stopped. Try again.'); end(); } };
            });
        }
        const submittedDraft = () => {
            const sent = { text: ta.value, files: api.files() }, reply = replying;
            const changed = () => { sent.text = null; };
            ta.addEventListener('input', changed);
            return (clear) => {
                ta.removeEventListener('input', changed);
                if (!clear) return;
                api.clear(sent);
                if (reply && replying === reply) clearBar();
            };
        };
        form.addEventListener('submit', async (e) => {
            if (verb === 'post' || editing) return;
            e.preventDefault(); e.stopImmediatePropagation();
            if (form.classList.contains('is-busy')) return;
            const text = ta.value.trim();
            if (!text && !api.files().length) return;
            const value = { verb, text, files: api.files(), uploads: api.uploads(), model, sources: [...sources], depth: depthChip ? depthChip.querySelector('select').value : 'balanced', context: (o.ask && o.ask.context) || null, chips: values() };
            const ctl = answer(text);
            const finishDraft = submittedDraft();
            setBusy(true);
            let keep = false;
            try {
                const own = verb === 'ask' ? o.onAsk : o.onDo;
                if (typeof own === 'function') keep = (await own(value, Object.assign(api, { card: ctl }))) === false;
                else await viaFrame({ ...value, files: undefined }, ctl);
            } catch (err) { keep = true; ctl.fail((err && err.message) || String(err)); }
            finishDraft(!keep);
            setBusy(false);
            api.refresh();
        }, true);
        if (verbs.length) setVerb(verb);

        // Saving an edit is not a send: it runs first and nothing else hears the submit.
        form.addEventListener('submit', async (e) => {
            if (!editing) return;
            e.preventDefault(); e.stopImmediatePropagation();
            if (form.classList.contains('is-busy')) return;
            const text = ta.value.trim(), ed = editing;
            if (!text) { api.ctx.note('A message can\'t be empty.'); return; }
            setBusy(true);
            let keep = false;
            try { keep = typeof ed.onSave === 'function' ? (await ed.onSave(text)) === false : false; }
            catch (err) { keep = true; api.ctx.note(String((err && err.message) || err)); }
            setBusy(false);
            if (!keep && editing === ed) { ed.saved = true; ta.value = ed.draft; ta.dispatchEvent(new Event('input', { bubbles: true })); clearBar(); }
            api.refresh();
        }, true);
        if (typeof o.onSubmit === 'function') {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (form.classList.contains('is-busy')) return;
                const value = { run: runValue(), text: ta.value.trim(), files: api.files(), uploads: api.uploads(), audience: aud ? aud.querySelector('select').value : null, mode: md ? md.querySelector('select').value : null, chips: values(), reply: replying ? replying.data : null };
                const finishDraft = submittedDraft();
                setBusy(true);
                let keep = false;
                try { keep = (await o.onSubmit(value, api)) === false; }
                catch (err) { keep = true; api.ctx.note(String((err && err.message) || err)); }
                setBusy(false);
                finishDraft(!keep);
                api.refresh();
                if (!keep) setTimeout(() => paintFold(true), 0);
            });
        }
        // The empty post folds when left alone. Only this box's open trays, picker anchors or listening mic
        // hold it open; a separate dialog elsewhere must not. A folded Mic/Add keeps pointer focus from moving
        // its target before click, including on browsers that synthesize the click after a later touch task.
        function paintFold(force) {
            if (name !== 'post') return;
            const empty = !ta.value.trim() && !api.files().length;
            const held = !!(bar || editing || replying || foldSheet?.isConnected) || form.classList.contains('is-running') || form.classList.contains('is-busy')
                || !!form.querySelector('.ovc-mic[aria-pressed="true"], .ovc-more[aria-expanded="true"], .ovc-chip[aria-expanded="true"]');
            const inside = form.contains(document.activeElement);
            const folded = empty && !held && (force || !inside);
            form.classList.toggle('ovc-folded', folded);
            const want = folded ? 1 : (p.rows || 1);
            if (ta.rows !== want) ta.rows = want;
        }
        if (name === 'post') {
            form.addEventListener('pointerdown', (e) => {
                if (e.button === 0 && form.classList.contains('ovc-folded') && e.target.closest?.('.ovc-mic, .ovc-more')) e.preventDefault();
            }, true);
            form.addEventListener('focusin', () => paintFold());
            form.addEventListener('focusout', () => setTimeout(() => paintFold(), 0));
            form.addEventListener('input', () => paintFold());
            form.addEventListener('ovc:file-added', () => paintFold());
            form.addEventListener('ovc:file-removed', () => paintFold());
            form.addEventListener('reset', () => setTimeout(() => paintFold(), 0));
            // Enhance's tools and OpenVibePicker publish their state on the owning button/chip. Observe it after
            // activation rather than guessing from focus (a touch can open a tray without focusing its trigger).
            const toolsState = typeof MutationObserver === 'function' ? new MutationObserver(() => paintFold()) : null;
            if (toolsState) {
                toolsState.observe(form, { subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-pressed'] });
                const destroy = api.destroy;
                api.destroy = () => { toolsState.disconnect(); destroy(); };
            }
            paintFold();
        }
        return Object.assign(api, { form, text: ta, send, note, setBusy, setRunning, values, edit, reply, bar: contextBar, clearBar, editing: () => !!editing,
            verb: () => verb, setVerb, model: () => model, sources: () => [...sources], answer });
    }

    // ── Your settings, in a sheet: what sends, voice, compact, your own commands.
    let sheet = null;
    function openSettings(from) {
        const opener = from || document.activeElement;
        needWindow().then((W) => settingsIn(W, opener));
    }
    function settingsIn(W, opener) {
        let win = null;
        if (!W && !sheet) {
            sheet = el('dialog', 'ovc-set');
            sheet.setAttribute('aria-label', 'Your composer');
            sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
            document.body.appendChild(sheet);
        }
        const k = mac ? '⌘' : 'Ctrl';
        const host = W ? el('div', 'ovc-set ovc-set-in') : sheet;
        host.innerHTML = `<form method="dialog" class="ovc-set-f">${W ? '' : `<header class="ovc-set-h"><b>Your composer</b><button class="ovt-btn" value="done" aria-label="Done">${svg(IC.x)}</button></header>`}
<fieldset class="ovc-set-g"><legend>Send with</legend><label><input type="radio" name="send_key" value="enter"> Enter <small>(Shift+Enter for a new line)</small></label><label><input type="radio" name="send_key" value="mod-enter"> ${k}+Enter <small>(Enter for a new line)</small></label></fieldset>
<label class="ovc-set-c"><input type="checkbox" name="voice"> A microphone button${Speech ? '' : ' <small>(this browser cannot listen)</small>'}</label>
<label class="ovc-set-c"><input type="checkbox" name="compact"> A compact box</label>
<fieldset class="ovc-set-g"><legend>Your commands</legend><p class="ovc-set-p">Type / and the word, and its text goes in. Up to 50.</p><ul class="ovc-set-l"></ul>
<div class="ovc-set-add"><input name="trigger" placeholder="word" maxlength="30" pattern="[A-Za-z0-9_-]+" aria-label="The word after /"><textarea name="snippet" rows="2" maxlength="4000" placeholder="The text it puts in" aria-label="The text it puts in"></textarea><button type="button" class="ovc-set-btn" data-ovc-add>Add</button></div></fieldset>
<p class="ovc-set-p">${synced ? 'Saved to your account: the same on every OpenVibe site.' : 'Saved in this browser.'}</p></form>`;
        const f = host.querySelector('form');
        f.send_key.value = prefs.send_key;
        f.voice.checked = !!prefs.voice; f.voice.disabled = !Speech;
        f.compact.checked = prefs.density === 'compact';
        const list = host.querySelector('.ovc-set-l');
        const paintList = () => {
            list.innerHTML = '';
            (prefs.snippets || []).forEach((s, i) => {
                const li = el('li');
                const w = el('b'); w.textContent = `/${s.trigger}`;
                const t = el('span'); t.textContent = s.text.slice(0, 80);
                const x = el('button', 'ovt-btn', svg(IC.x)); x.type = 'button'; x.setAttribute('aria-label', `Remove /${s.trigger}`);
                x.addEventListener('click', () => { const next = prefs.snippets.slice(); next.splice(i, 1); setPrefs({ snippets: next }); paintList(); });
                li.append(w, t, x); list.appendChild(li);
            });
        };
        paintList();
        f.addEventListener('change', (e) => {
            if (e.target.name === 'send_key') setPrefs({ send_key: f.send_key.value });
            else if (e.target.name === 'voice') setPrefs({ voice: f.voice.checked });
            else if (e.target.name === 'compact') setPrefs({ density: f.compact.checked ? 'compact' : 'comfy' });
        });
        host.querySelector('[data-ovc-add]').addEventListener('click', () => {
            const w = f.trigger.value.trim().replace(/^\//, ''), t = f.snippet.value;
            if (!/^[\w-]{1,30}$/.test(w)) { f.trigger.focus(); return; }
            if (!t.trim()) { f.snippet.focus(); return; }
            setPrefs({ snippets: (prefs.snippets || []).filter((s) => s.trigger !== w).concat([{ trigger: w, text: t }]) });
            f.trigger.value = ''; f.snippet.value = '';
            paintList(); f.trigger.focus();
        });
        f.addEventListener('submit', (e) => e.preventDefault());
        if (W) win = W.open({ id: 'ov-composer-settings', title: 'Your composer', body: host, kind: 'dialog', size: 'sm', from: opener, focus: 'input[name=send_key]:checked' });
        else { if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', ''); const first = f.querySelector('input[name=send_key]:checked'); if (first) first.focus(); }
        return win;
    }

    function mod(m) {
        if (!m || !m.id) return;
        const i = mods.findIndex((x) => x.id === m.id);
        if (i >= 0) mods[i] = m; else mods.push(m);
        live.forEach((c) => c.refresh());
    }
    function scan(scope) { (scope || document).querySelectorAll('[data-ovt-composer], [data-ovc]').forEach((f) => enhance(f)); }

    // Who wrote a picture's description (plan 115: an AI description that was wrong read as the poster's own words):
    // 'ai' when it is what Caption it gave for that picture (any of its taps), 'person' when it is other words (theirs,
    // or AI's that they changed), '' when there is none. Compared as a post sends it: one line, at most 300 characters.
    const saidAlt = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 300);
    function altSource(written, ai) {
        const w = saidAlt(written);
        if (!w) return '';
        return [].concat(ai || []).some((a) => saidAlt(a) === w) ? 'ai' : 'person';
    }

    // 4.267.0: a file to Media's composer attachments as the signed-in person (the menu's DMs send their files this way):
    // uploadToMedia(file, onProgress, signal) → { id: 'att_…', attachment }.
    root.OpenVibeComposer = { uploadToMedia: (file, onProgress, signal) => mediaUpload(file, onProgress, signal), enhance, mount, tool, mod, scan, configure, presets: () => Object.keys(PRESET), tools: () => Object.keys(TOOL), settings: openSettings, altSource, get prefs() { return Object.assign({}, prefs); }, setPrefs };
    if (typeof module === 'object' && module.exports) module.exports = { enhance, mount, tool, mod, scan, configure, altSource };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan(), { once: true }); else scan();
    document.addEventListener('ov:boost:load', () => { live.forEach((c) => { if (!c.form.isConnected) c.destroy(); }); scan(); });
    pull();
})(typeof window !== 'undefined' ? window : globalThis);
