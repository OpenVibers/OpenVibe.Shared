/* openvibe-shared/ov-thread.js — the conversation UI's behaviour (plan L55 C4), for markup from openvibe-shared/thread
 * drawn with thread.css. The page works without it; with it:
 *   - the chats open as a drawer on a phone (Esc or the scrim closes it), and the search box filters them;
 *   - the composer grows as you type, Enter sends on a keyboard (Shift+Enter is a new line), Send waits for words;
 *   - a starter fills the composer; Copy on each answer and on each code block;
 *   - the thread opens at its bottom and stays there while you are there;
 *   - the sticky head and the chats column sit under the navbar, and follow it when it steps away.
 * A site that streams turns uses window.OVThread:
 *   OVThread.add(html)            append a turn (string or element) to the page's thread
 *   OVThread.replace(id, html)    swap the turn data-turn="id" (its answer fades in)
 *   OVThread.live(id, text)       the working turn's live line ("Reading the page")
 *   OVThread.work(id, html)       append a row to the turn's work list
 *   OVThread.enhance(el)          Copy buttons for answers and code under el (add/replace call it)
 *   OVThread.reveal(answerEl)     type an answer in, word by word (replace does it when a working turn finishes)
 *   OVThread.tool(id, { name, input, icon, key })   a running tool row in the turn's work list (built here, text only)
 *   OVThread.toolDone(id, ok, key)  that tool's row finished (the row with key, else the last running one); ok false: it
 *                                   failed, null: it ended with no result (no mark)
 * Booted on load and after an in-place page swap (openvibe-shared/boost's ov:boost:load).
 */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    // END network origin policy
    if (root.OVThread) return;
    var fine = root.matchMedia && root.matchMedia('(hover: hover) and (pointer: fine)').matches;
    // Motion off (html[data-ov-motion=off], theme-loader.js) is the only setting that skips an effect; Calm plays it.
    var reduce = document.documentElement.getAttribute('data-ov-motion') === 'off';
    var canCopy = !!(root.navigator && navigator.clipboard && navigator.clipboard.writeText);
    const THREAD_REV = { 'ov-composer.js': '938a8284eb84', 'ov-combo.js': 'c983a76246a7', 'player.js': 'a63dd31b3bff', 'player.css': '6706796701c5' };
    var selfSrc = (document.currentScript && document.currentScript.src) || '';
    // 4.202.0: the one dropdown for a field (ov-combo.js: a repository, a person), wherever a page asks for it.
    function loadCombo() {
        if (root.OVCombo) { root.OVCombo.scan(); return; }
        if (loadCombo.on || !document.querySelector('input[data-ov-combo]')) return;
        loadCombo.on = true;
        var m = /^(https?:\/\/[^?#]*\/)ov-thread(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
        var s = document.createElement('script');
        s.async = true;
        s.src = (m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/')) + 'ov-combo.js' + (THREAD_REV['ov-combo.js'] ? '?v=' + THREAD_REV['ov-combo.js'] : '');
        document.head.appendChild(s);
    }
    // 4.247.0 (§Z.9): a video in a comment plays in the network's one player (player.js on video[data-ov-player]).
    function loadPlayer() {
        if (root.OpenVibePlayer) { qa(document, 'video[data-ov-player]').forEach(function (v) { try { root.OpenVibePlayer.enhance(v); } catch (e) { /* the browser's own controls stay */ } }); return; }
        if (loadPlayer.on || !document.querySelector('[data-ovc-thread] video[data-ov-player]')) return;
        loadPlayer.on = true;
        var m = /^(https?:\/\/[^?#]*\/)ov-thread(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
        var base = m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/');
        if (!document.querySelector('link[rel="stylesheet"][href*="player.css"]')) {
            var l = document.createElement('link');
            l.rel = 'stylesheet';
            l.href = base + 'player.css' + (THREAD_REV['player.css'] ? '?v=' + THREAD_REV['player.css'] : '');
            document.head.appendChild(l);
        }
        var s = document.createElement('script');
        s.async = true;
        s.src = base + 'player.js' + (THREAD_REV['player.js'] ? '?v=' + THREAD_REV['player.js'] : '');
        document.head.appendChild(s);
    }
    function loadComposer(after) {
        if (root.OpenVibeComposer) { if (after) after(); else root.OpenVibeComposer.scan(); return; }
        if (after) loadComposer.waiting.push(after);
        if (loadComposer.on) return;
        loadComposer.on = true;
        var m = /^(https?:\/\/[^?#]*\/)ov-thread(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
        var s = document.createElement('script');
        s.async = true;
        s.src = (m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/')) + 'ov-composer.js' + (THREAD_REV['ov-composer.js'] ? '?v=' + THREAD_REV['ov-composer.js'] : '');
        s.addEventListener('load', function () { var list = loadComposer.waiting; loadComposer.waiting = []; list.forEach(function (fn) { try { fn(); } catch (e) { /* one box's failure never holds the page */ } }); }, { once: true });
        document.head.appendChild(s);
    }
    loadComposer.waiting = [];

    function q(el, sel) { return el ? el.querySelector(sel) : null; }
    function qa(el, sel) { return el ? Array.prototype.slice.call(el.querySelectorAll(sel)) : []; }
    function frag(html) {
        if (typeof html !== 'string') return html;
        var t = document.createElement('template');
        t.innerHTML = html.trim();
        return t.content.firstElementChild;
    }
    function nearBottom() { return (root.innerHeight || 0) + (root.scrollY || 0) >= (document.documentElement.scrollHeight || 0) - 220; }
    function toBottom(smooth) { if (typeof root.scrollTo === 'function') root.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth && !reduce ? 'smooth' : 'auto' }); }
    // Arriving, a conversation opens at its end and stays there while the page settles (4.388.0; UI note #423, Codex's
    // phone walk of 12-09: an Actor task opened at its top, Try again and Details under the fixed composer, because the
    // composer, its chips and the space kept under it grew the page after the one scroll). For 3 s, until the person
    // scrolls, touches or presses a key, each growth of the page goes back to the end.
    function settleAtEnd() {
        toBottom(false);
        var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        var kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'], done = false, last = document.documentElement.scrollHeight, until = Date.now() + 3000;
        function stop() { done = true; kinds.forEach(function (k) { root.removeEventListener(k, stop, true); }); }
        kinds.forEach(function (k) { root.addEventListener(k, stop, { capture: true, passive: true }); });
        (function tick() {
            if (done) return;
            var h = document.documentElement.scrollHeight;
            if (h !== last) { last = h; toBottom(false); }
            if (Date.now() < until) raf(tick); else stop();
        })();
    }

    function copyText(text, btn) {
        if (!canCopy) return;   // compat: canCopy checks the Clipboard API
        navigator.clipboard.writeText(text).then(function () {
            var label = btn.querySelector('span') || btn;
            var was = label.textContent;
            label.textContent = 'Copied';
            // An icon button shows a tick for a moment (its word is only for screen readers and the tooltip).
            var path = btn.querySelector('svg path'); var d = path && path.getAttribute('d');
            if (path) path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
            btn.classList.add('is-done'); if (btn.title) btn.title = 'Copied';
            setTimeout(function () { label.textContent = was; if (path) path.setAttribute('d', d); btn.classList.remove('is-done'); if (btn.title) btn.title = was; }, 1400);
        }).catch(function () { /* a refused clipboard changes nothing */ });
    }

    /**
     * What a reader means by an answer's text: without the Copy buttons and anything marked data-ovt-nocopy (a citation's
     * number: "visits 12" was "visits 1 2"); the space before a removed mark goes when punctuation follows it. innerText
     * keeps line breaks only for laid-out nodes, so the copy is read while it sits, invisible, in the page (Actor's, 11-01).
     */
    function plainText(el) {
        var c = el.cloneNode(true);
        qa(c, '[data-ovt-nocopy], .ovt-code-copy').forEach(function (x) {
            var before = x.previousSibling, after = x.nextSibling;
            if (before && before.nodeType === 3 && (!after || (after.nodeType === 3 && /^[\s,.;:!?)]/.test(after.nodeValue)))) before.nodeValue = before.nodeValue.replace(/\s+$/, '');
            x.remove();
        });
        if (c.style) c.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + (el.clientWidth || 600) + 'px;opacity:0;pointer-events:none';
        c.setAttribute('aria-hidden', 'true');
        document.body.appendChild(c);
        var t = String(c.innerText || c.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
        c.remove();
        return t;
    }

    /** Copy on answers and code blocks under el (once each). */
    function enhance(el) {
        if (!el) return el;
        qa(el, '[data-ovt-copy]').forEach(function (b) {
            if (b.dataset.ovtReady) return;
            b.dataset.ovtReady = '1';
            if (!canCopy) return;
            b.hidden = false;
            b.addEventListener('click', function () {
                var turn = b.closest('.ovt-turn');
                var ans = q(turn, '[data-ovt-answer]');
                if (!ans) return;
                // What a reader means to copy: not the Copy buttons, nor anything the site marked data-ovt-nocopy (a citation's number).
                copyText(plainText(ans), b);
            });
        });
        if (canCopy) qa(el, '.ovt-answer pre').forEach(function (pre) {
            if (pre.querySelector('.ovt-code-copy')) return;
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'ovt-code-copy';
            b.textContent = 'Copy';
            b.addEventListener('click', function () { var code = pre.querySelector('code') || pre; copyText(code.innerText.replace(/\nCopy$/, ''), b); });
            pre.appendChild(b);
        });
        return el;
    }

    /**
     * The answer types in (the owner, 2026-11-01: "text streams in, with nice effects"). An answer that arrives whole
     * is revealed word by word, fast (about 45 frames, whatever its length); code, tables, pictures and anything marked
     * data-ovt-whole come in whole as the words reach them. Only opacity changes, so a screen reader reads it all at once,
     * and reduced motion shows it at once.
     */
    function reveal(ans) {
        if (!ans || reduce || !document.createTreeWalker) return;
        var WHOLE = 'pre, table, img, figure, [data-ovt-whole]';
        var words = [];
        var walker = document.createTreeWalker(ans, 4, { acceptNode: function (n) { return n.parentNode.closest(WHOLE) ? 2 : (/\S/.test(n.nodeValue) ? 1 : 2); } });
        var nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (n) {
            var f = document.createDocumentFragment();
            n.nodeValue.split(/(\s+)/).forEach(function (part) {
                if (!part) return;
                if (/^\s+$/.test(part)) { f.appendChild(document.createTextNode(part)); return; }
                var w = document.createElement('span'); w.className = 'ovt-sw'; w.textContent = part; f.appendChild(w); words.push(w);
            });
            n.parentNode.replaceChild(f, n);
        });
        var blocks = qa(ans, WHOLE).filter(function (b) { return !b.parentNode.closest(WHOLE); });
        blocks.forEach(function (b) { b.classList.add('ovt-sw'); });
        var all = words.concat(blocks);
        if (!all.length) return;
        ans.classList.add('is-revealing');
        var per = Math.max(2, Math.ceil(words.length / 45)), i = 0;
        var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        (function step() {
            for (var k = 0; k < per && i < words.length; k++, i++) words[i].classList.add('on');
            var last = words[Math.max(0, i - 1)];
            blocks.forEach(function (b) { if (!b.classList.contains('on') && last && (b.compareDocumentPosition(last) & 4)) b.classList.add('on'); });
            if (i < words.length) raf(step);
            else { all.forEach(function (w) { w.classList.add('on'); }); setTimeout(function () { ans.classList.remove('is-revealing'); }, 300); }
        })();
    }

    // The icons a streamed tool row can carry (thread.js draws the same ones on the server).
    var ICONS = {
        tool: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
        read: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
        find: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
        edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
        run: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
        web: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
        sub: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18',
        ok: 'M5 12l5 5 9-10',
        bad: 'M6 6l12 12M18 6L6 18',
    };
    function svgIcon(name) {
        var ns = 'http://www.w3.org/2000/svg';
        var s = document.createElementNS(ns, 'svg');
        s.setAttribute('class', 'ovt-ic'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
        var p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICONS[name] || ICONS.tool);
        s.appendChild(p);
        return s;
    }

    function threadEl() { return document.querySelector('[data-ovt] [data-ovt-thread]'); }
    function turnEl(id) { return document.querySelector('[data-ovt] [data-turn="' + String(id).replace(/"/g, '') + '"]'); }

    var api = {
        enhance: enhance,
        reveal: reveal,
        add: function (html) {
            var list = threadEl();
            var el = frag(html);
            if (!list || !el) return null;
            var stay = nearBottom();
            el.classList.add('is-new');
            list.appendChild(el);
            var empty = q(list.closest('[data-ovt]'), '.ovt-empty-state');
            if (empty) empty.hidden = true;
            enhance(el);
            if (stay) toBottom(true);
            return el;
        },
        replace: function (id, html) {
            var old = turnEl(id);
            var el = frag(html);
            if (!old || !el) return null;
            var stay = nearBottom();
            var finished = !el.hasAttribute('data-open') && old.hasAttribute('data-open');
            old.replaceWith(el);
            enhance(el);
            // A turn that just finished: its answer types in (or, where motion is reduced or words cannot be split, fades).
            if (finished) { var ans = q(el, '[data-ovt-answer]'); if (ans && !reduce && document.createTreeWalker) reveal(ans); else el.classList.add('is-fresh'); }
            if (stay) toBottom(false);
            return el;
        },
        live: function (id, text) {
            var line = q(turnEl(id), '[data-ovt-live]');
            if (line) line.textContent = String(text) + '…';
        },
        tool: function (id, t) {
            t = t || {};
            var li = document.createElement('li');
            li.className = 'ovt-w-tool is-run';
            if (t.key != null) li.setAttribute('data-key', String(t.key));
            var row = document.createElement('div');
            row.className = 'ovt-w-row';
            var b = document.createElement('b'); b.textContent = String(t.name || 'Tool');
            row.appendChild(svgIcon(t.icon)); row.appendChild(b);
            if (t.input) { var inp = document.createElement('span'); inp.className = 'ovt-w-in'; inp.textContent = String(t.input).slice(0, 200); row.appendChild(inp); }
            var st = document.createElement('span'); st.className = 'ovt-w-st';
            var dot = document.createElement('span'); dot.className = 'ovt-dot'; dot.setAttribute('aria-hidden', 'true');
            st.appendChild(dot); row.appendChild(st); li.appendChild(row);
            return api.work(id, li);
        },
        toolDone: function (id, ok, key) {
            var rows = qa(turnEl(id), '[data-ovt-work] > .ovt-w-tool.is-run');
            var li = key != null ? rows.filter(function (r) { return r.getAttribute('data-key') === String(key); })[0] : rows[rows.length - 1];
            if (!li) return null;
            li.classList.remove('is-run'); li.classList.add(ok === null ? 'is-done' : ok === false ? 'is-bad' : 'is-ok');
            var st = q(li, '.ovt-w-st');
            if (st) { st.textContent = ''; if (ok !== null) st.appendChild(svgIcon(ok === false ? 'bad' : 'ok')); }
            return li;
        },
        work: function (id, html) {
            var list = q(turnEl(id), '[data-ovt-work]');
            var el = frag(html);
            if (!list || !el) return null;
            var stay = nearBottom();
            list.appendChild(el);
            if (stay) toBottom(false);
            return el;
        },
    };
    root.OVThread = api;

    // Content thread views (plan-connected-content-1219 pieces 3 and 5): the server renders one thread four ways
    // with a radio switcher that works without script (thread.css :has); here a choice is restored from, and saved
    // to, localStorage per place so a person keeps the view they like.
    var CONTENT_VIEWS = ['channel', 'forum', 'media-grid', 'feed'];
    var CONTENT_VIEW_STORAGE = 'ov.contentView:';
    function normalizeContentView(view) { return view === 'media' ? 'media-grid' : String(view == null ? '' : view); }
    function selectContentView(box, view, remember) {
        view = normalizeContentView(view);
        if (!box || CONTENT_VIEWS.indexOf(view) < 0) return false;
        var radios = qa(box, '.ovcv-radio');
        var radio = radios.filter(function (r) { return r.value === view; })[0];
        if (!radio) return false;
        radios.forEach(function (r) { r.checked = r === radio; });
        box.setAttribute('data-ovcv-current', view);
        if (remember) {
            try {
                var place = box.getAttribute('data-ovcv-place');
                if (place) root.localStorage.setItem(CONTENT_VIEW_STORAGE + place, view);
            } catch (e) { /* storage may be disabled; the switch still works */ }
        }
        return true;
    }
    function applyStoredContentViews(scope) {
        var hashId = '';
        try {
            var rawHash = String((typeof location !== 'undefined' && location && location.hash) || (root.location && root.location.hash) || '');
            if (rawHash.charAt(0) === '#') {
                try { hashId = decodeURIComponent(rawHash.slice(1)); } catch (e) { hashId = rawHash.slice(1); }
            }
        } catch (e) { /* location can be unavailable; no hash target */ }
        qa(scope || document, '[data-ovcv]').forEach(function (box) {
            if (!box.__ovcvBound) {
                box.__ovcvBound = true;
                qa(box, '.ovcv-radio').forEach(function (radio) {
                    radio.addEventListener('change', function () { if (radio.checked) selectContentView(box, radio.value, true); });
                });
            }
            var place = box.getAttribute('data-ovcv-place');
            if (place) {
                try {
                    var saved = root.localStorage.getItem(CONTENT_VIEW_STORAGE + place);
                    if (saved && CONTENT_VIEWS.indexOf(normalizeContentView(saved)) >= 0) selectContentView(box, saved, false);
                } catch (e) { /* storage may be disabled; the server's initial view stays */ }
            }
            if (hashId) {
                var target = null;
                try { target = document.getElementById ? document.getElementById(hashId) : null; } catch (e) { target = null; }
                if (target && box.contains && box.contains(target)) {
                    var panel = target;
                    while (panel && panel !== box && !(panel.getAttribute && panel.getAttribute('data-ovcv-panel'))) {
                        panel = panel.parentElement || panel.parentNode;
                    }
                    if (panel && panel !== box) {
                        var panelView = normalizeContentView(panel.getAttribute('data-ovcv-panel'));
                        if (CONTENT_VIEWS.indexOf(panelView) >= 0) selectContentView(box, panelView, false);
                    }
                }
            }
        });
    }
    api.contentViews = {
        select: selectContentView,
        apply: applyStoredContentViews,
        VIEWS: CONTENT_VIEWS,
        STORAGE_PREFIX: CONTENT_VIEW_STORAGE,
    };

    // §Z.3: every person's name under the scope wears its effect, hat and badge (items.js; items.css). Never throws.
    function wearNames(scope) {
        try { if (root.OV && typeof root.OV.names === 'function') root.OV.names(scope || document); } catch (e) { /* names stay plain */ }
    }
    function start() {
        loadCombo();
        loadPlayer();
        applyStoredContentViews(document);
        qa(document, '[data-ovt], [data-ovc-thread]').forEach(function (box) {
            if (box.dataset.ovtReady) return;
            box.dataset.ovtReady = '1';
            var head = q(box, '[data-ovt-head]');

            // Under the navbar: the sticky head and the chats column follow its bottom edge. The bar is found on each
            // measure (navbar.js may draw it after this runs), and measured again once its slide ends: on a phone it
            // slides away while reading down (.32 s), and the head then moves up to the top instead of leaving a gap.
            var topWas = -1, ticking = false, trail = 0;
            function measure() {
                ticking = false;
                var nav = document.querySelector('.openvibe-navbar') || document.getElementById('navbar-mount');
                var b = nav && nav.getBoundingClientRect ? Math.max(0, Math.round(nav.getBoundingClientRect().bottom || 0)) : 0;
                if (b !== topWas) { topWas = b; box.style.setProperty('--ovt-top', b + 'px'); }
                if (head) head.classList.toggle('is-stuck', root.scrollY > 8);
            }
            function onScroll() {
                if (!ticking) { ticking = true; (root.requestAnimationFrame || setTimeout)(measure); }
                clearTimeout(trail); trail = setTimeout(measure, 380);
            }
            measure();
            root.addEventListener('scroll', onScroll, { passive: true });
            root.addEventListener('resize', onScroll);
            setTimeout(measure, 400);

            // The panel (thread.panel): a drawer from the right below 1180 px, opened from the head's button; its scrim, its
            // close button and Escape close it, and the focus goes in and comes back.
            var pan = q(box, '[data-ovt-panel]');
            var panOpen = q(box, '[data-ovt-panel-open]');
            var panScrim = q(box, '[data-ovt-panel-scrim]');
            function panel(on) {
                if (!pan) return;
                box.classList.toggle('is-panel', on);
                if (panScrim) panScrim.hidden = !on;
                if (panOpen) panOpen.setAttribute('aria-expanded', on ? 'true' : 'false');
                if (on) { var c = q(pan, '[data-ovt-panel-close]'); if (c) c.focus(); }
                else if (panOpen && document.activeElement && pan.contains(document.activeElement)) panOpen.focus();
            }
            if (pan) {
                if (panOpen) panOpen.addEventListener('click', function () { panel(!box.classList.contains('is-panel')); });
                qa(box, '[data-ovt-panel-close], [data-ovt-panel-scrim]').forEach(function (el) { el.addEventListener('click', function () { panel(false); }); });
                document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && box.classList.contains('is-panel')) panel(false); });
            }

            // Find a chat, in the network's sidebar (kit.sidebar): it filters as you type. Enter keeps you here when the
            // form is filter-only (thread.sidebar's default); otherwise it runs the site's own search (every message).
            var kfind = q(box, '.ovk-sidebar-find input');
            if (kfind) {
                var kform = kfind.closest('form');
                if (kform && kform.hasAttribute('data-ovt-filter-only')) kform.addEventListener('submit', function (e) { e.preventDefault(); });
                kfind.addEventListener('input', function () {
                    var term = kfind.value.trim().toLowerCase();
                    qa(box, '.ovk-sidebar-secs .ovk-sidebar-item').forEach(function (a) { var tt = q(a, '.ovk-sidebar-t'); a.hidden = !!term && (!tt || tt.textContent.toLowerCase().indexOf(term) === -1); });
                    qa(box, '.ovk-sidebar-secs .ovk-sidebar-sec').forEach(function (sec) { sec.hidden = !!term && !sec.querySelector('.ovk-sidebar-item:not([hidden])'); });
                });
            }

            // The composer. An inline Community thread (thread.renderThread) draws the comment preset: the same
            // picture, box, tools, count and Reply as every site's comments, replacing the server-drawn form in place
            // (without script that form still posts).
            var form = null, text = null, send = null;
            function bootComposer(box) {
                var f = q(box, '[data-ovt-composer]');
                if (!f) return;
                if (!f.closest('[data-ovc-thread]')) {
                    if (!root.OpenVibeComposer) loadComposer();
                    else if (root.OpenVibeComposer.enhance) root.OpenVibeComposer.enhance(f);
                    wireComposer(f);
                    return;
                }
                if (!root.OpenVibeComposer) { loadComposer(function () { bootComposer(box); }); return; }
                if (root.OpenVibeComposer.mount) {
                    var upgraded = upgradeComposer(f);
                    if (upgraded) { wireComposer(upgraded); return; }
                }
                if (root.OpenVibeComposer.enhance) root.OpenVibeComposer.enhance(f);
                wireComposer(f);
            }
            // The form's own submit stays: mount() draws the box and the server's action, method and hidden fields
            // (a reply's parent_id) go back on it, so the page still posts without a site script.
            function upgradeComposer(f) {
                if (!f || f.__ovtUpgraded || !root.OpenVibeComposer || !root.OpenVibeComposer.mount) return null;
                var oldText = f.querySelector('[data-ovt-text]') || f.querySelector('textarea');
                if (!oldText) return null;
                var action = f.getAttribute('action') || '';
                var method = f.getAttribute('method') || 'post';
                var hidden = qa(f, 'input[type=hidden]').map(function (i) { return [i.name, i.value]; });
                var file = f.querySelector('input[type=file]');
                var note = q(f, '[data-ovt-note]');
                var sendBtn = q(f, '[data-ovt-send]');
                var label = (sendBtn && (sendBtn.getAttribute('aria-label') || sendBtn.textContent.trim())) || 'Reply';
                var preset = f.getAttribute('data-ovt-preset') || 'comment';
                var media = f.hasAttribute('data-ovc-media');
                var host = document.createElement('div');
                f.replaceWith(host);
                var c = null;
                try {
                    c = root.OpenVibeComposer.mount(host, {
                        preset: preset, name: oldText.name || 'message', placeholder: oldText.placeholder || '',
                        maxLength: Number(oldText.getAttribute('maxlength')) || 2000, submitLabel: label,
                        tools: file ? (media ? ['photo', 'file', 'emoji'] : ['photo', 'emoji']) : ['emoji'], maxFiles: Number(f.getAttribute('data-ovc-max-files')) || 10,
                        media: media, maxMb: media ? 300 : undefined,
                    });
                } catch (e) { c = null; }
                if (!c) { host.replaceWith(f); return null; }
                c.form.action = action; c.form.method = method;
                if (file) {
                    c.form.enctype = 'multipart/form-data';
                    var field = file.name || 'files';
                    qa(c.form, 'input[type=file]').forEach(function (i) { i.name = field; if (file.accept) i.accept = file.accept; });
                }
                hidden.forEach(function (h) { var i = document.createElement('input'); i.type = 'hidden'; i.name = h[0]; i.value = h[1]; c.form.appendChild(i); });
                // 4.247.0 (§Z.9): mount({ media }) sends the box's files to Media as they are picked; the form carries their ids.
                if (oldText.value) c.text.value = oldText.value;
                if (note && note.textContent) c.note.textContent = note.textContent;
                c.form.__ovtUpgraded = true;
                return c.form;
            }
            function wireComposer(f) {
                if (!f || f.__ovtWired) return;
                form = f;
                text = q(f, '[data-ovt-text]') || q(f, 'textarea');
                send = q(f, '[data-ovt-send]');
                function grow() { if (!text) return; text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, root.innerHeight * 0.4) + 'px'; }
                function syncSend() { if (send && text) send.disabled = !text.value.trim(); }
                if (text && !text.__ovtKeys) {
                    text.__ovtKeys = true;
                    text.addEventListener('input', function () { grow(); syncSend(); });
                    text.addEventListener('keydown', function (e) {
                        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && fine && text.value.trim()) {
                            e.preventDefault();
                            if (form.requestSubmit) form.requestSubmit(send || undefined); else form.submit();
                        }
                    });
                    grow();
                    syncSend();
                }
                qa(box, '[data-ovt-starter]').forEach(function (b) {
                    if (b.__ovtStarter) return; b.__ovtStarter = true;
                    b.addEventListener('click', function () { if (!text) return; text.value = b.getAttribute('data-ovt-starter'); if (form.__ovc && form.__ovc.ctx) form.__ovc.ctx.set(text.value); grow(); syncSend(); text.focus(); });
                });
                // The examples: while the box is empty and not being typed in, its placeholder walks through them (a fade).
                if (text && text.getAttribute('data-ovt-examples') && !text.__ovtEx) {
                    text.__ovtEx = true;
                    var exI = 0;
                    var exTimer = setInterval(function () {
                        if (!text.isConnected) { clearInterval(exTimer); return; }
                        var list; try { list = JSON.parse(text.getAttribute('data-ovt-examples') || '[]'); } catch (e) { list = []; }
                        if (!list.length || text.value || document.activeElement === text || document.hidden) return;
                        exI = (exI + 1) % list.length;
                        text.classList.add('is-ph-out');
                        setTimeout(function () { text.placeholder = list[exI]; text.classList.remove('is-ph-out'); }, 220);
                    }, 3600);
                }
                f.__ovtWired = true;
            }
            bootComposer(box);

            // Options: one button, the pickers behind it (a <details>, so it opens without script too). A tap outside,
            // Escape or Done closes it; on a phone it is a sheet and the page behind stays put; a changed picker shows as
            // a chip beside the button, and its × puts the default back.
            qa(box, '[data-ovt-opts]').forEach(function (d) {
                if (d.__ovt) return; d.__ovt = true;
                var chips = d.parentNode ? q(d.parentNode, '[data-ovt-opts-chips]') : null;
                var dot = q(d, '.ovt-opts-dot');
                function phone() { return root.matchMedia && root.matchMedia('(max-width: 640px)').matches; }
                function lock(on) { document.documentElement.classList.toggle('ovt-sheet-open', !!on && phone()); }
                function close() { if (d.open) { d.open = false; } }
                d.addEventListener('toggle', function () {
                    lock(d.open);
                    // On a computer the panel grows out of its button (the navbar's shared motion); a phone's sheet rises.
                    if (d.open && !phone() && root.OpenVibeNavbar && root.OpenVibeNavbar.pop) { var pnl = q(d, '.ovt-opts-panel'); if (pnl) root.OpenVibeNavbar.pop(pnl, q(d, 'summary')); }
                    if (d.open) { var f = q(d, '.ovt-opts-body select, .ovt-opts-body input, .ovt-opts-body button'); if (f && !phone()) f.focus({ preventScroll: true }); }
                });
                document.addEventListener('pointerdown', function (e) { if (d.open && !d.contains(e.target)) close(); }, true);
                d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && d.open) { e.stopPropagation(); close(); var s = q(d, 'summary'); if (s) s.focus(); } });
                var x = q(d, '[data-ovt-opts-close]'); if (x) x.addEventListener('click', function (e) { e.preventDefault(); close(); });
                function label(el) {
                    if (el.tagName === 'SELECT') { var o = el.options[el.selectedIndex]; return o ? o.textContent.trim() : el.value; }
                    var l = el.closest('label'); return l ? l.textContent.trim() : el.value;
                }
                function paint() {
                    if (!chips) return;
                    chips.textContent = '';
                    var any = false;
                    qa(d, '[data-ovt-default]').forEach(function (el) {
                        if (el.closest('[hidden]') || (el.offsetParent === null && !d.open && getComputedStyle(el.closest('label, .ovt-opt') || el).display === 'none')) return;
                        var def = el.getAttribute('data-ovt-default');
                        var cur = el.tagName === 'SELECT' ? el : q(el, 'input:checked');
                        var val = cur ? cur.value : def;
                        if (val === def) return;
                        any = true;
                        var chip = document.createElement('span'); chip.className = 'ovt-opt-chip';
                        var t = document.createElement('span'); t.textContent = label(cur).slice(0, 40); chip.appendChild(t);
                        var b = document.createElement('button'); b.type = 'button'; b.className = 'ovt-opt-chip-x'; b.setAttribute('aria-label', 'Back to the default: ' + t.textContent); b.textContent = '×';
                        b.addEventListener('click', function () {
                            if (el.tagName === 'SELECT') el.value = def; else { var r = q(el, 'input[value="' + (root.CSS && CSS.escape ? CSS.escape(def) : def) + '"]'); if (r) r.checked = true; }
                            (el.tagName === 'SELECT' ? el : q(el, 'input:checked') || el).dispatchEvent(new Event('change', { bubbles: true }));
                        });
                        chip.appendChild(b);
                        chip.addEventListener('click', function (e) { if (e.target === b) return; d.open = true; });
                        chips.appendChild(chip);
                    });
                    if (dot) dot.hidden = !any;
                }
                d.addEventListener('change', paint);
                if (form) form.addEventListener('ovt:options', paint);
                paint();
            });

            // Attach's menu: a tap outside or a chosen file closes it.
            qa(box, '[data-ovt-attach]').forEach(function (d) {
                if (d.__ovt) return; d.__ovt = true;
                document.addEventListener('pointerdown', function (e) { if (d.open && !d.contains(e.target)) d.open = false; }, true);
                d.addEventListener('change', function () { d.open = false; });
                d.addEventListener('toggle', function () { if (d.open && root.OpenVibeNavbar && root.OpenVibeNavbar.pop) { var pp = q(d, '.ovt-attach-pop'); if (pp) root.OpenVibeNavbar.pop(pp, q(d, 'summary')); } });
                d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && d.open) { e.stopPropagation(); d.open = false; var s = q(d, 'summary'); if (s) s.focus(); } });
            });

            // A kit sidebar's button goes into the navbar, before the brand, on a phone (11-09, the owner: the button on a
            // row of its own under the bar wasted the space): the bar's lead slot opens the same drawer.
            var sbBtn = q(box, '.ovt-head [data-ovk-sidebar-open]');
            if (sbBtn) navLead(box, sbBtn, 0);

            enhance(box);
            // §Z.3 (11-13): the names the server drew (the comment authors) wear their effect, hat and badge.
            wearNames(box);
            if (!location.hash && q(box, '[data-ovt-thread] > li')) settleAtEnd();
        });
    }

    // The navbar may draw after this script: try for a few seconds. The slot goes when a page without a thread loads.
    var leadOn = false;
    function navLead(box, btn, n) {
        var nav = root.OpenVibeNavbar;
        if (!nav || typeof nav.lead !== 'function' || !nav.getElement || !nav.getElement()) { if (n < 40) setTimeout(function () { navLead(box, btn, n + 1); }, 125); return; }
        nav.lead({ icon: 'sidebar', label: btn.getAttribute('aria-label') || 'Your conversations', sidebar: btn.getAttribute('aria-controls') || '', phoneOnly: true });
        leadOn = true;
        box.classList.add('has-nav-lead');
    }
    document.addEventListener('ov:boost:load', function () {
        if (leadOn && !document.querySelector('[data-ovt] .ovt-head [data-ovk-sidebar-open]') && root.OpenVibeNavbar && root.OpenVibeNavbar.lead) { root.OpenVibeNavbar.lead(null); leadOn = false; }
    });

    // Quote (4.364.0, the forum layout): the site's own reply handler moves the composer under the post; then the quoted
    // words go into it as "> " lines with who said them, and the cursor waits below.
    if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
        const q = e.target && e.target.closest && e.target.closest('[data-ovc-quote]');
        if (!q) return;
        const said = String(q.getAttribute('data-ovc-quote') || '').trim();
        if (!said) return;
        const who = String(q.getAttribute('data-ovc-quote-name') || '').trim();
        setTimeout(() => {
            const thread = q.closest('[data-ovc-thread]') || document;
            const box = thread.querySelector('[data-ovc-composer-slot] textarea, [data-ovt-composer] textarea');
            if (!box) return;
            const lines = said.split(/\n/).map((l) => `> ${l}`).join('\n');
            box.value = `${who ? `> ${who} wrote:\n` : ''}${lines}\n\n${box.value}`;
            box.dispatchEvent(new Event('input', { bubbles: true }));
            box.focus();
            try { box.setSelectionRange(box.value.length, box.value.length); } catch { /* not a text box */ }
        }, 0);
    });

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
    document.addEventListener('ov:boost:load', start);
})(typeof window !== 'undefined' ? window : globalThis);
