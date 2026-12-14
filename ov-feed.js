/* openvibe-shared/ov-feed.js: one live feed for every site (plan 5.1, 2026-12-09; the owner, 12-05: Live's robot activity
 * and the vibe-coding feed are "the same system": items animate in, repeats merge with a ×N that counts up, the list
 * stays smooth).
 *
 *   const feed = OVFeed.mount(listEl, { empty: 'Nothing yet.', decorate(entry, extra, row) {…}, max: 50 });
 *   feed.set(entries, { now })   the whole list, newest first: rows are kept by key (entry.id), new ones slide in,
 *                                a changed count bumps, gone ones leave; nothing already there is redrawn
 *   feed.add(entry)              one more at the top (a repeat of the top row's who+what merges into its count)
 *   feed.tick(now)               the times move on ("now", "5s", "2m", "3h", then the date)
 *   feed.destroy()
 * An entry: { id, at (ISO time), who, what, count?, icon? (a data-ov-icon name), tone? ('good' | 'bad' | 'muted') }.
 * decorate(entry, extra, row) fills the row's own extra slot (a role chip, a button) on create and on every change.
 * Motion follows <html data-ov-motion>: Calm shortens the moves, Off draws without them. Text only: never HTML.
 */
(function (root) {
    'use strict';
    if (root.OVFeed) return;
    const CSS = `.ovfeed { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.ovfeed-item { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: baseline; gap: 4px 8px; padding: 6px 8px; border-radius: 10px; }
.ovfeed-item.is-new { animation: ovfeed-in calc(.32s * var(--ovfeed-pace, 1)) cubic-bezier(.2, .8, .2, 1) both; }
.ovfeed-item.is-leaving { animation: ovfeed-out calc(.22s * var(--ovfeed-pace, 1)) ease-in both; }
.ovfeed-when { color: var(--text-muted, #8b98ad); font-size: .8em; font-variant-numeric: tabular-nums; min-width: 2.6em; }
.ovfeed-who { font-weight: 700; color: var(--text-primary, #e6edf7); }
.ovfeed-what { min-width: 0; overflow-wrap: anywhere; color: var(--text-secondary, #a8b3c4); }
.ovfeed-what i[data-ov-icon] { margin-right: 4px; }
.ovfeed-count { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 999px; font-size: .8em; font-weight: 700; color: var(--accent, #3b82f6); background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); }
.ovfeed-count.is-bump { animation: ovfeed-bump calc(.36s * var(--ovfeed-pace, 1)) cubic-bezier(.3, 1.6, .5, 1); }
.ovfeed-extra { display: inline-flex; gap: 6px; align-items: center; justify-self: end; }
.ovfeed-extra:empty { display: none; }
.ovfeed-item[data-tone="good"] .ovfeed-what { color: var(--success-text, var(--success, #22c55e)); }
.ovfeed-item[data-tone="bad"] .ovfeed-what { color: var(--danger-text, var(--danger, #ef4444)); }
.ovfeed-item[data-tone="muted"] { opacity: .6; }
.ovfeed-empty { padding: 10px 8px; color: var(--text-muted, #8b98ad); }
@keyframes ovfeed-in { from { opacity: 0; transform: translateY(calc(-8px * var(--ov-move, 1))); } to { opacity: 1; transform: none; } }
@keyframes ovfeed-out { to { opacity: 0; transform: translateX(calc(8px * var(--ov-move, 1))); } }
@keyframes ovfeed-bump { 40% { transform: scale(1.25); } }
html[data-ov-motion="reduced"] .ovfeed { --ovfeed-pace: .6; }
html[data-ov-motion="off"] .ovfeed-item, html[data-ov-motion="off"] .ovfeed-count { animation: none !important; }`;

    // 4.384.0: the look is ov-feed.css beside this file (Codex 12-09: Bot's pages send default-src 'self' with no
    // 'unsafe-inline', so the injected <style> was refused and nothing slid in or bumped). A page that loaded this file
    // from somewhere we cannot tell gets the inline <style>, as before.
    const FEED_REV = { 'ov-feed.css': '08bd433042b0' };
    const selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function styles() {
        if (typeof document === 'undefined' || document.getElementById('ovfeed-css')) return;
        const at = /^(https?:\/\/[^?#]*\/)ov-feed(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
        if (at) {
            const l = document.createElement('link');
            l.id = 'ovfeed-css';
            l.rel = 'stylesheet';
            l.href = at[1] + 'ov-feed.css' + (FEED_REV['ov-feed.css'] ? '?v=' + FEED_REV['ov-feed.css'] : '');
            (document.head || document.documentElement).appendChild(l);
            return;
        }
        const s = document.createElement('style');
        s.id = 'ovfeed-css';
        s.textContent = CSS;
        (document.head || document.documentElement).appendChild(s);
    }
    const motionOff = () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-ov-motion') === 'off';

    /** "now", "5s", "2m", "3h", then "Dec 9": how long ago `at` was, at `now`. */
    function ago(at, now) {
        const t = Date.parse(at);
        const n = typeof now === 'number' ? now : (Date.parse(now) || Date.now());
        if (!Number.isFinite(t)) return '';
        const s = Math.max(0, Math.round((n - t) / 1000));
        if (s < 5) return 'now';
        if (s < 60) return `${s}s`;
        if (s < 3600) return `${Math.floor(s / 60)}m`;
        if (s < 86400) return `${Math.floor(s / 3600)}h`;
        try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; }
    }

    function mount(list, opts = {}) {
        if (!list) throw new Error('OVFeed.mount needs a list element');
        styles();
        list.classList.add('ovfeed');
        const rows = new Map();   // key → { row, entry }
        const max = Number(opts.max) > 0 ? Number(opts.max) : 50;
        let now = Date.now();
        let empty = null;

        const keyOf = (e) => String(e.id != null ? e.id : `${e.who}|${e.what}|${e.at}`);
        function paint(row, e, old) {
            row.querySelector('.ovfeed-when').textContent = ago(e.at, now);
            row.querySelector('.ovfeed-when').dateTime = e.at || '';
            row.querySelector('.ovfeed-who').textContent = e.who || 'Someone';
            const what = row.querySelector('.ovfeed-what');
            const words = what.querySelector('.ovfeed-words');
            if (words.textContent !== String(e.what || '')) words.textContent = String(e.what || '');
            const icon = what.querySelector('i[data-ov-icon]');
            if (e.icon && !icon) { const i = document.createElement('i'); i.setAttribute('data-ov-icon', String(e.icon)); i.setAttribute('aria-hidden', 'true'); what.insertBefore(i, words); }
            else if (icon && !e.icon) icon.remove();
            else if (icon && e.icon) icon.setAttribute('data-ov-icon', String(e.icon));
            const n = Number(e.count) || 1;
            let count = what.querySelector('.ovfeed-count');
            if (n > 1) {
                if (!count) { count = document.createElement('span'); count.className = 'ovfeed-count'; what.appendChild(count); }
                count.textContent = `×${n}`;
                if (old && (Number(old.count) || 1) < n && !motionOff()) { count.classList.remove('is-bump'); void count.offsetWidth; count.classList.add('is-bump'); }
            } else if (count) count.remove();
            if (e.tone) row.dataset.tone = String(e.tone); else delete row.dataset.tone;
            if (typeof opts.decorate === 'function') opts.decorate(e, row.querySelector('.ovfeed-extra'), row);
        }
        function make(e, fresh) {
            const row = document.createElement('li');
            row.className = 'ovfeed-item';
            row.dataset.key = keyOf(e);
            row.innerHTML = '<time class="ovfeed-when"></time><b class="ovfeed-who"></b><span class="ovfeed-what"><span class="ovfeed-words"></span></span><span class="ovfeed-extra"></span>';
            if (fresh && !motionOff()) { row.classList.add('is-new'); row.addEventListener('animationend', () => row.classList.remove('is-new'), { once: true }); }
            paint(row, e, null);
            return row;
        }
        function leave(key) {
            const it = rows.get(key);
            rows.delete(key);
            if (!it) return;
            if (motionOff() || !it.row.isConnected) { it.row.remove(); return; }
            it.row.classList.add('is-leaving');
            it.row.addEventListener('animationend', () => it.row.remove(), { once: true });
            setTimeout(() => it.row.remove(), 400);
        }
        function showEmpty(on) {
            if (on && !empty && opts.empty) { empty = document.createElement('li'); empty.className = 'ovfeed-empty'; empty.textContent = String(opts.empty); list.appendChild(empty); }
            if (!on && empty) { empty.remove(); empty = null; }
        }

        const api = {
            /** The whole list, newest first. */
            set(entries, { now: at } = {}) {
                if (at != null) now = typeof at === 'number' ? at : (Date.parse(at) || Date.now());
                const list2 = (Array.isArray(entries) ? entries : []).slice(0, max);
                const first = rows.size === 0;   // the first paint does not animate: the list was already there
                const keep = new Set(list2.map(keyOf));
                for (const key of [...rows.keys()]) if (!keep.has(key)) leave(key);
                // One walk down the list: a row already in its place stays (no redraw), any other moves in before the cursor.
                let ref = firstRow();
                for (const e of list2) {
                    const key = keyOf(e);
                    const it = rows.get(key);
                    let row;
                    if (it) { paint(it.row, e, it.entry); it.entry = e; row = it.row; }
                    else { row = make(e, !first); rows.set(key, { row, entry: e }); }
                    if (row === ref) ref = nextLive(ref);
                    else list.insertBefore(row, ref);
                }
                showEmpty(list2.length === 0);
                return api;
            },
            /** One more at the top; a repeat of the top row (same who and what) merges into its count. */
            add(e) {
                const top = [...rows.values()].find((it) => it.row.parentNode === list && !it.row.classList.contains('is-leaving') && it.row === firstRow());
                if (top && top.entry.who === e.who && top.entry.what === e.what) {
                    const merged = { ...top.entry, at: e.at || top.entry.at, count: (Number(top.entry.count) || 1) + (Number(e.count) || 1) };
                    paint(top.row, merged, top.entry); top.entry = merged;
                    return api;
                }
                const key = keyOf(e);
                if (rows.has(key)) leave(key);
                const row = make(e, true);
                rows.set(key, { row, entry: e });
                showEmpty(false);
                list.insertBefore(row, list.firstChild);
                const order = [...list.children].filter(live);
                if (order.length > max) order.slice(max).forEach((r) => leave(r.dataset.key));
                return api;
            },
            /** The times move on. */
            tick(at) {
                now = at == null ? Date.now() : (typeof at === 'number' ? at : (Date.parse(at) || Date.now()));
                for (const { row, entry } of rows.values()) row.querySelector('.ovfeed-when').textContent = ago(entry.at, now);
                return api;
            },
            size: () => rows.size,
            destroy() { rows.clear(); list.textContent = ''; list.classList.remove('ovfeed'); },
        };
        const live = (r) => !(r === empty || (r.classList && r.classList.contains('is-leaving')));
        function nextLive(r) { let n = r ? r.nextSibling : null; while (n && !live(n)) n = n.nextSibling; return n; }
        function firstRow() { let r = list.firstChild; while (r && !live(r)) r = r.nextSibling; return r; }
        return api;
    }

    root.OVFeed = { mount, ago, CSS };
}(typeof window !== 'undefined' ? window : globalThis));
