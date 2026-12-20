/* openvibe-shared/ov-view-switch.js — a view switcher remembered per place (connected content,
 * R1220-0803-1): one thread of content, shown as a channel, a forum, a media grid or a feed
 * (the renderers are ov-thread.js's views, #912). This is only the switch: which view is chosen
 * for this place, remembered across visits.
 *
 *   <div data-ov-view-switch data-ov-place="media:forum:42" data-ov-views="channel,forum,media,feed"></div>
 *
 *   OpenVibeViewSwitch.attach(el, { place, views, value, labels, onChange })
 *       renders a radiogroup of buttons into el (buttons the page already put there with
 *       data-ov-view-value are adopted, not duplicated), picks the remembered view for the
 *       place when there is one, and keeps el.dataset.view = the current view. Returns a
 *       handle { el, place, get value(), select(view), detach() }.
 *   OpenVibeViewSwitch.remembered(place, fallback)   the stored view for a place, or fallback.
 *   OpenVibeViewSwitch.scan(root)                    attach every [data-ov-view-switch] under root.
 *
 * Choosing fires 'ov-view-change' on el ({ detail: { place, view } }, bubbles) and calls
 * onChange(view, place). Arrow keys move and choose (radiogroup pattern); the element works
 * with a mouse, touch and keyboard, and a place whose storage is refused (private mode) keeps
 * its choice for the visit only. Elements attach on load, when added later, and after an
 * in-place page swap (ov:boost:load). Nothing attaches without data-ov-view-switch (or an
 * explicit attach call); detach() puts the element back as it was. The look is
 * ov-view-switch.css, injected like every shared script's sheet.
 */
(function (root) {
    'use strict';
    if (root.OpenVibeViewSwitch) return;
    const doc = root.document;
    const CSS_REV = { 'ov-view-switch.css': '8f7f7d09fcde' };
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';

    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link');
        l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }
    function styles() { cssLink('ov-view-switch-css', 'ov-view-switch.css', CSS_REV['ov-view-switch.css'], doc); }

    const DEFAULT_VIEWS = ['channel', 'forum', 'media', 'feed'];
    const LABELS = { channel: 'Channel', forum: 'Forum', media: 'Media grid', feed: 'Feed' };
    const KEY = (place) => 'ov-view:' + place;
    // The visit's own memory is authoritative once this page has chosen: storage can refuse
    // (private mode, quota) or read yesterday's value while writes fail, and in both cases the
    // latest choice made here — not the stale stored one — is what restore must see (round 2).
    const memory = new Map();
    const lsBroken = new Set();
    function lsGet(key) {
        if (lsBroken.has(key)) return null;
        try { return root.localStorage ? root.localStorage.getItem(key) : null; }
        catch { lsBroken.add(key); return null; }
    }
    function lsSet(key, view) {
        try {
            if (!root.localStorage) throw new Error('no storage');
            root.localStorage.setItem(key, view);
        } catch { lsBroken.add(key); }
    }
    function stored(place) {
        if (!place) return null;
        const key = KEY(place);
        if (lsBroken.has(key)) return memory.get(place) || null;
        const v = lsGet(key);
        if (v && !memory.has(place)) memory.set(place, v);
        return memory.has(place) ? memory.get(place) : v;
    }
    function persist(place, view) {
        if (!place) return;
        memory.set(place, view);
        lsSet(KEY(place), view);
    }
    function remembered(place, fallback) {
        const v = stored(place);
        return v || (fallback !== undefined ? fallback : null);
    }

    const handles = new WeakMap();
    function attach(el, opts) {
        opts = opts || {};
        if (!el || el.nodeType !== 1) return null;
        const have = handles.get(el);
        if (have) return have;
        try {
            styles();
            const place = String(opts.place || el.getAttribute('data-ov-place') || '');
            const fromAttr = String(el.getAttribute('data-ov-views') || '').split(',').map((s) => s.trim()).filter(Boolean);
            const views = (Array.isArray(opts.views) && opts.views.length ? opts.views : (fromAttr.length ? fromAttr : DEFAULT_VIEWS))
                .map(String).filter((v, i, a) => v && a.indexOf(v) === i);
            if (!views.length) return null;
            const labels = { ...LABELS, ...(opts.labels || {}) };
            const labelOf = (v) => labels[v] || (v.charAt(0).toUpperCase() + v.slice(1));

            // Adopt buttons the page already rendered; otherwise build the group ourselves.
            // Only buttons for configured views are adopted — an authored button for a view this
            // switch does not offer stays exactly where the page put it (round 3). Snapshot each
            // adopted button (and the group, and el's data-view) first, so detach can put
            // everything back exactly as found (parent, order, role, tabindex, class — round 2/3).
            let buttons = [...el.querySelectorAll('[data-ov-view-value]')]
                .filter((b) => views.includes(b.getAttribute('data-ov-view-value')));
            const adoptedSnap = buttons.map((b) => ({
                b, parent: b.parentNode, next: b.nextSibling, cls: b.className,
                role: b.getAttribute('role'), tab: b.getAttribute('tabindex'), checked: b.getAttribute('aria-checked'),
            }));
            const elViewSnap = el.getAttribute('data-view');
            let group = buttons.length ? buttons[0].closest('[data-ov-vs-group]') : el.querySelector('[data-ov-vs-group]');
            let madeGroup = false;
            const adopted = buttons.length > 0;
            if (!group) {
                group = doc.createElement('span');
                group.setAttribute('data-ov-vs-group', '');
                el.insertBefore(group, el.firstChild);
                madeGroup = true;
            }
            const groupSnap = madeGroup ? null : {
                role: group.getAttribute('role'), aria: group.getAttribute('aria-label'), cls: group.className,
            };
            const groupLabel = opts.label || el.getAttribute('data-ov-view-label') || 'View';
            if (!group.hasAttribute('role')) group.setAttribute('role', 'radiogroup');
            if (!group.hasAttribute('aria-label')) group.setAttribute('aria-label', groupLabel);
            group.classList.add('ov-vs-group');   // an authored group may carry only the attribute
            if (adopted) for (const b of buttons) group.appendChild(b);   // gather loose buttons into the group
            for (const b of buttons) {
                if (!b.hasAttribute('role')) b.setAttribute('role', 'radio');
                b.classList.add('ov-vs-btn');
            }
            const generated = [];
            if (!buttons.length) {
                for (const v of views) {
                    const b = doc.createElement('button');
                    b.type = 'button';
                    b.className = 'ov-vs-btn';
                    b.setAttribute('role', 'radio');
                    b.setAttribute('data-ov-view-value', v);
                    b.textContent = labelOf(v);
                    group.appendChild(b);
                    generated.push(b);
                }
                buttons = [...group.querySelectorAll('[data-ov-view-value]')];
            }
            const btnOf = (v) => buttons.find((b) => b.getAttribute('data-ov-view-value') === String(v)) || null;
            const enabledBtns = () => buttons.filter((b) => !b.disabled);
            // Restore in order — remembered, option, authored — but a disabled choice never lands:
            // it falls through to the first usable one, and if every choice is disabled there is
            // no checked view and no tab stop at all (round 2).
            let value = null;
            for (const cand of [remembered(place), opts.value, el.getAttribute('data-ov-view')]) {
                const b = cand ? btnOf(cand) : null;
                if (b && !b.disabled) { value = b.getAttribute('data-ov-view-value'); break; }
            }
            if (!value) { const first = enabledBtns()[0]; value = first ? first.getAttribute('data-ov-view-value') : null; }

            const ac = new AbortController();
            let gone = false;
            function render() {
                const enabled = enabledBtns();
                const focusable = (value && btnOf(value) && !btnOf(value).disabled) ? btnOf(value) : enabled[0] || null;
                for (const b of buttons) {
                    const on = value != null && b.getAttribute('data-ov-view-value') === value && !b.disabled;
                    b.setAttribute('aria-checked', String(on));
                    b.tabIndex = b === focusable ? 0 : -1;
                }
                if (value) el.dataset.view = value; else delete el.dataset.view;
            }
            function select(v, focus) {
                if (gone) return false;
                const b = btnOf(v);
                if (!b || b.disabled) return false;
                value = b.getAttribute('data-ov-view-value');
                render();
                persist(place, value);
                if (focus) b.focus();
                el.dispatchEvent(new CustomEvent('ov-view-change', { bubbles: true, detail: { place, view: value } }));
                if (typeof opts.onChange === 'function') opts.onChange(value, place);
                return true;
            }
            for (const b of buttons) {
                b.addEventListener('click', () => select(b.getAttribute('data-ov-view-value'), false), { signal: ac.signal });
            }
            group.addEventListener('keydown', (e) => {
                const enabled = enabledBtns();
                if (!enabled.length) return;
                const cur = enabled.indexOf(doc.activeElement);
                let target = null;
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = enabled[(cur + 1 + enabled.length) % enabled.length] || enabled[0];
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = enabled[(cur - 1 + enabled.length * 2) % enabled.length] || enabled[enabled.length - 1];
                else if (e.key === 'Home') target = enabled[0];
                else if (e.key === 'End') target = enabled[enabled.length - 1];
                else return;
                e.preventDefault();
                select(target.getAttribute('data-ov-view-value'), true);
            }, { signal: ac.signal });

            // A choice disabled after attach must not strand the group: selection, the tab stop
            // and focus move to an allowed usable choice (round 3). Re-enabling changes nothing —
            // the selection stays where it landed; no event fires for availability moves.
            let groupFocus = null;
            group.addEventListener('focusin', (e) => { if (buttons.includes(e.target)) groupFocus = e.target; }, { signal: ac.signal });
            const onDisabledChange = () => {
                if (gone) return;
                const cur = value ? btnOf(value) : null;
                if (cur && cur.disabled) {
                    const first = enabledBtns()[0];
                    value = first ? first.getAttribute('data-ov-view-value') : null;
                    render();
                    if (groupFocus && groupFocus.disabled) {
                        const f = (value && btnOf(value)) || enabledBtns()[0];
                        if (f) f.focus();
                    }
                } else render();
            };
            const disObs = typeof MutationObserver === 'function' ? new MutationObserver(onDisabledChange) : null;
            if (disObs) for (const b of buttons) disObs.observe(b, { attributes: true, attributeFilter: ['disabled'] });

            render();
            const handle = {
                el, place,
                get value() { return value; },
                select: (v) => select(v, false),
                detach() {
                    if (gone) return;
                    gone = true;
                    ac.abort();
                    if (disObs) disObs.disconnect();
                    handles.delete(el);
                    for (const b of generated) b.remove();
                    // Adopted buttons go home exactly as found: original parent, original order,
                    // original role/tabindex/aria-checked/class (removed again where there was
                    // none). Reverse order, so an adjacent button's original next-sibling is
                    // already home when its turn comes (round 3).
                    for (const s of [...adoptedSnap].reverse()) {
                        const restore = (name, v) => { if (v == null) s.b.removeAttribute(name); else s.b.setAttribute(name, v); };
                        restore('role', s.role); restore('tabindex', s.tab); restore('aria-checked', s.checked);
                        if (s.cls) s.b.className = s.cls; else s.b.removeAttribute('class');
                        const parent = s.parent && (s.parent === el || el.contains(s.parent)) ? s.parent : el;
                        if (s.next && s.next.parentNode === parent) parent.insertBefore(s.b, s.next);
                        else parent.appendChild(s.b);
                    }
                    if (madeGroup) { if (group.parentNode) group.remove(); }
                    else if (groupSnap) {
                        const restore = (name, v) => { if (v == null) group.removeAttribute(name); else group.setAttribute(name, v); };
                        restore('role', groupSnap.role); restore('aria-label', groupSnap.aria);
                        if (groupSnap.cls) group.className = groupSnap.cls; else group.removeAttribute('class');
                    }
                    if (elViewSnap == null) delete el.dataset.view; else el.dataset.view = elViewSnap;
                },
            };
            handles.set(el, handle);
            return handle;
        } catch {
            return null;   // a switcher that cannot build leaves the element as it was
        }
    }

    function scan(rootEl) {
        const scope = rootEl && rootEl.nodeType === 1 ? rootEl : doc;
        if (!scope || !scope.querySelectorAll) return;
        const els = scope.matches && scope.matches('[data-ov-view-switch]')
            ? [scope, ...scope.querySelectorAll('[data-ov-view-switch]')]
            : [...scope.querySelectorAll('[data-ov-view-switch]')];
        for (const el of els) { if (!handles.has(el)) attach(el); }
    }

    root.OpenVibeViewSwitch = { attach, scan, remembered, views: DEFAULT_VIEWS.slice() };

    if (doc) {
        const boot = () => {
            scan(doc);
            if (typeof MutationObserver !== 'undefined' && doc.body) {
                new MutationObserver((recs) => {
                    for (const r of recs) for (const n of r.addedNodes) {
                        if (n.nodeType !== 1) continue;
                        if (n.matches && n.matches('[data-ov-view-switch]') && !handles.has(n)) attach(n);
                        else if (n.querySelectorAll) scan(n);
                    }
                }).observe(doc.body, { childList: true, subtree: true });
            }
            doc.addEventListener('ov:boost:load', () => scan(doc));
        };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
        else boot();
    }
})(typeof window !== 'undefined' ? window : globalThis);
