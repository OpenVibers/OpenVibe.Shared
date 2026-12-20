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
 * in-place page swap (ov:boost:load). A removed switch tears down, but a same-turn move keeps
 * its handle. Nothing attaches without data-ov-view-switch (or an explicit attach call);
 * detach() puts the element back as it was. The look is
 * ov-view-switch.css, injected like every shared script's sheet.
 */
(function (root) {
    'use strict';
    if (root.OpenVibeViewSwitch) return;
    const doc = root.document;
    const CSS_REV = { 'ov-view-switch.css': '09a890ef3464' };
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
    const MOUNTED = 'data-ov-vs-mounted';
    // Root observers see fieldset toggles and moves, including a change of first legend. A
    // detached tree can be inserted into an unobserved parent without notifying its old
    // observer, so only detached mounts also get a shared weak discovery pass.
    const resyncers = new Set();
    const resyncStates = new WeakMap();
    const resyncObsByRoot = new WeakMap();
    const weak = (node) => typeof WeakRef === 'function' ? new WeakRef(node) : { deref: () => node };
    let discoveryTimer = 0;
    function runResyncs(records, discover = false) {
        let detached = false;
        for (const entry of resyncers) {
            const node = entry.deref();
            const st = node && resyncStates.get(node);
            if (!st) { resyncers.delete(entry); continue; }
            if (st.wasInRoot && !node.isConnected) { st.detach(); continue; }
            const tree = node.getRootNode();
            const changedRoot = tree !== st.tree.deref();
            if (changedRoot) {
                st.tree = weak(tree);
                watchRoot(tree);
            }
            const settled = changedRoot || st.wasInRoot !== node.isConnected;
            st.wasInRoot = node.isConnected;
            detached ||= !st.wasInRoot;
            if (!discover || settled) st.run(records);
        }
        if (detached && !discoveryTimer) {
            discoveryTimer = setTimeout(() => { discoveryTimer = 0; runResyncs([], true); }, 32);
        } else if (!detached && discoveryTimer) {
            clearTimeout(discoveryTimer); discoveryTimer = 0;
        }
    }

    // Focus is retargeted at shadow boundaries (and sometimes never reaches the document).
    // Count each focus or pointer event once, keeping no strong reference to its target.
    const recordedInput = new WeakSet();
    let focusSerial = 0, pointerSerial = 0, pointerTarget = null;
    function recordFocus(e) {
        if (!recordedInput.has(e) && e.target !== doc.body && e.target !== doc.documentElement) focusSerial++;
        recordedInput.add(e);
    }
    function recordPointer(e) {
        if (!recordedInput.has(e)) { pointerSerial++; recordedInput.add(e); }
        pointerTarget = weak(e.composedPath()[0] || e.target);
    }
    function watchRoot(tree) {
        if (!tree || typeof MutationObserver !== 'function' || resyncObsByRoot.has(tree)) return;
        const obs = new MutationObserver((records) => runResyncs(records));
        obs.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
        tree.addEventListener('focusin', recordFocus, true);
        tree.addEventListener('pointerdown', recordPointer, true);
        resyncObsByRoot.set(tree, obs);
    }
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

            // Adopt only our own buttons and leave them where the page put them. Moving a
            // button also moves its label, form and fieldset context, including native disabled state.
            const owns = (b) => {
                const nearest = b.closest('[data-ov-view-switch]');
                return !nearest || nearest === el || !el.contains(nearest);
            };
            const viewOf = (b) => b.getAttribute('data-ov-view-value');
            const disabled = (b) => b.matches(':disabled') || b.getAttribute('aria-disabled') === 'true';
            let buttons = [...el.querySelectorAll('button[data-ov-view-value]')]
                .filter((b) => owns(b) && views.includes(viewOf(b)));
            const adoptedSnap = buttons.map((b) => ({
                b, cls: b.getAttribute('class'),
                role: b.getAttribute('role'), tab: b.getAttribute('tabindex'), checked: b.getAttribute('aria-checked'),
            }));
            const elViewSnap = el.getAttribute('data-view');
            const mountedSnap = el.getAttribute(MOUNTED);
            let group = buttons.length ? buttons[0].closest('[data-ov-vs-group]') :
                [...el.querySelectorAll('[data-ov-vs-group]')].find(owns);
            if (group && ((group !== el && !el.contains(group)) || buttons.some((b) => !group.contains(b)))) group = null;
            if (!group && buttons.length) group = el;   // mixed/nested markup keeps its authored layout
            const madeGroup = !group;
            if (madeGroup) {
                group = doc.createElement('span');
                group.setAttribute('data-ov-vs-group', '');
                el.insertBefore(group, el.firstChild);
            }
            const groupSnap = madeGroup ? null : {
                role: group.getAttribute('role'), aria: group.getAttribute('aria-label'), cls: group.getAttribute('class'),
            };
            const groupLabel = opts.label || el.getAttribute('data-ov-view-label') || 'View';
            if (!group.hasAttribute('role')) group.setAttribute('role', 'radiogroup');
            if (!group.hasAttribute('aria-label')) group.setAttribute('aria-label', groupLabel);
            const generated = [];
            if (!buttons.length) {
                for (const v of views) {
                    const b = doc.createElement('button');
                    b.type = 'button';
                    b.setAttribute('data-ov-view-value', v);
                    b.textContent = labelOf(v);
                    group.appendChild(b);
                    generated.push(b);
                }
                buttons = generated;
            }
            const managed = new Set(buttons);
            group.classList.add('ov-vs-group');
            // A dedicated group gets the pill layout. In mixed markup, don't restyle its other children.
            if ([...group.children].every((child) => managed.has(child))) group.classList.add('ov-vs-pill');
            for (const b of buttons) {
                if (!b.hasAttribute('role')) b.setAttribute('role', 'radio');
                b.classList.add('ov-vs-btn');
            }
            const btnOf = (v) => buttons.find((b) => viewOf(b) === String(v) && !disabled(b)) || null;
            const enabledBtns = () => buttons.filter((b) => !disabled(b));
            const firstValue = () => { const first = enabledBtns()[0]; return first ? viewOf(first) : null; };
            // Restore in order — remembered, option, authored — then the first usable choice.
            let value = null;
            for (const cand of [remembered(place), opts.value, el.getAttribute('data-ov-view')]) {
                const b = cand ? btnOf(cand) : null;
                if (b) { value = viewOf(b); break; }
            }
            if (!value) value = firstValue();

            const restore = (node, name, v) => { if (v == null) node.removeAttribute(name); else node.setAttribute(name, v); };
            const ac = new AbortController();
            let gone = false;
            function render() {
                const selected = value == null ? null : btnOf(value);
                for (const b of buttons) {
                    b.setAttribute('aria-checked', String(b === selected));
                    b.tabIndex = b === selected ? 0 : -1;
                }
                if (value != null) el.dataset.view = value; else delete el.dataset.view;
            }
            function select(v, focus) {
                if (gone) return false;
                const b = btnOf(v);
                if (!b) return false;
                value = viewOf(b);
                render();
                persist(place, value);
                if (focus) b.focus();
                el.dispatchEvent(new CustomEvent('ov-view-change', { bubbles: true, detail: { place, view: value } }));
                if (typeof opts.onChange === 'function') opts.onChange(value, place);
                return true;
            }
            for (const b of buttons) {
                b.addEventListener('click', () => { if (!disabled(b)) select(viewOf(b), false); }, { signal: ac.signal });
            }
            // Arrows listen on el, not group: a radio moved out of its authored group (but
            // still in the switch) keeps arrow navigation (round on #943).
            el.addEventListener('keydown', (e) => {
                const from = e.target.closest && e.target.closest('button');
                if (e.defaultPrevented || !managed.has(from) || disabled(from)) return;
                const enabled = enabledBtns();
                const cur = enabled.indexOf(from);
                let target = null;
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = enabled[(cur + 1 + enabled.length) % enabled.length] || enabled[0];
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = enabled[(cur - 1 + enabled.length * 2) % enabled.length] || enabled[enabled.length - 1];
                else if (e.key === 'Home') target = enabled[0];
                else if (e.key === 'End') target = enabled[enabled.length - 1];
                else return;
                e.preventDefault();
                select(viewOf(target), true);
            }, { signal: ac.signal });

            // A blank-space click really gives up focus, unlike the blur emitted while a
            // focused button is moving. A blur record is useful only in that mutation turn.
            let lastFocused = null, pendingFocus = null, blurTimer = 0;
            const activeIn = (b) => b.getRootNode().activeElement === b;
            const focusMark = (btn) => ({ btn, at: focusSerial, press: pointerSerial });
            const outsidePress = (m) => m.press !== pointerSerial && !m.btn.contains(pointerTarget?.deref());
            const focusedOnAttach = buttons.find(activeIn);
            if (focusedOnAttach) lastFocused = focusMark(focusedOnAttach);
            for (const b of buttons) {
                b.addEventListener('focusin', () => {
                    pendingFocus = null;
                    lastFocused = focusMark(b);
                }, { signal: ac.signal });
                // Use the actual radio, not its former group: these events can be
                // dispatched during removal, before the new ancestry is in place.
                b.addEventListener('focusout', (e) => {
                    const m = lastFocused?.btn === b ? lastFocused : null;
                    lastFocused = null;
                    pendingFocus = m && !e.relatedTarget && !outsidePress(m)
                        ? { ...m, involuntary: disabled(b) || !b.isConnected } : null;
                    clearTimeout(blurTimer);
                    if (pendingFocus) blurTimer = setTimeout(() => { pendingFocus = null; }, 0);
                }, { signal: ac.signal });
            }
            const movedInBatch = (btn, recs) => Array.isArray(recs) && recs.some((r) =>
                r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].some((n) => n === btn || n.contains?.(btn)));
            const lostFocus = (m, recs) => {
                if (!m || m.at !== focusSerial || outsidePress(m) || !disabled(m.btn)) return false;
                const active = doc.activeElement;
                const tree = m.btn.getRootNode();
                // In a shadow tree the host can still be active after its focused radio
                // lost focus; an actual focused control within that tree is not neutral.
                const neutral = !active || active === doc.body || active === doc.documentElement
                    || (tree.host === active && !tree.activeElement);
                return neutral && (m.involuntary || movedInBatch(m.btn, recs));
            };
            const onDisabledChange = (recs) => {
                if (gone) return;
                const handOff = buttons.some((b) => activeIn(b) && disabled(b))
                    || lostFocus(pendingFocus, recs) || lostFocus(lastFocused, recs);
                if (value == null || !btnOf(value)) value = firstValue();
                render();
                if (handOff) {
                    pendingFocus = lastFocused = null;
                    if (value != null) btnOf(value)?.focus();
                }
            };
            const resyncEntry = weak(el);
            const tree = el.getRootNode();
            resyncers.add(resyncEntry);
            resyncStates.set(el, { run: onDisabledChange, detach: () => handle.detach(), wasInRoot: el.isConnected, tree: weak(tree) });
            watchRoot(tree);
            if (!el.isConnected) queueMicrotask(() => runResyncs([], true));

            render();
            const handle = {
                el, place,
                get value() { return value; },
                select: (v) => select(v, false),
                detach() {
                    if (gone) return;
                    gone = true;
                    ac.abort();
                    clearTimeout(blurTimer);
                    resyncers.delete(resyncEntry);
                    resyncStates.delete(el);
                    handles.delete(el);
                    for (const b of generated) b.remove();
                    // The nodes and their positions are the author's. Restore only our attributes.
                    for (const s of adoptedSnap) {
                        restore(s.b, 'role', s.role);
                        restore(s.b, 'tabindex', s.tab);
                        restore(s.b, 'aria-checked', s.checked);
                        restore(s.b, 'class', s.cls);
                    }
                    if (madeGroup) group.remove();
                    else {
                        restore(group, 'role', groupSnap.role);
                        restore(group, 'aria-label', groupSnap.aria);
                        restore(group, 'class', groupSnap.cls);
                    }
                    restore(el, 'data-view', elViewSnap);
                    restore(el, MOUNTED, mountedSnap);
                },
            };
            handles.set(el, handle);
            el.setAttribute(MOUNTED, '');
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
        watchRoot(doc); // Document mutations include attaching/removing a shadow host.
        const mountedSelector = '[' + MOUNTED + ']';
        const inPage = (el) => el.isConnected && el.ownerDocument === doc;
        const boot = () => {
            scan(doc);
            if (typeof MutationObserver !== 'undefined') {
                new MutationObserver((recs) => {
                    // Process the settled DOM, not transient removals during a move.
                    // The marker is also on explicit mounts without data-ov-view-switch.
                    for (const r of recs) for (const n of r.removedNodes) {
                        if (n.nodeType !== 1 || inPage(n)) continue;
                        const removed = n.querySelectorAll(mountedSelector);
                        handles.get(n)?.detach();
                        for (const el of removed) if (!inPage(el)) handles.get(el)?.detach();
                    }
                    for (const r of recs) for (const n of r.addedNodes) {
                        if (n.nodeType === 1 && inPage(n)) scan(n);
                    }
                }).observe(doc, { childList: true, subtree: true });
            }
            doc.addEventListener('ov:boost:load', () => scan(doc));
        };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
        else boot();
    }
})(typeof window !== 'undefined' ? window : globalThis);
