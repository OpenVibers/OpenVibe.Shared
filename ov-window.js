/**
 * ov-window.js (openvibe-shared 4.202.0): one window for every little interface. Asks 304 and 318, the owner: "a system
 * that's used for all the windows [in] harmony … people can make their own or … custom … everything … feels connected".
 * One frame (a head with the title and ×, a body, a foot) in three kinds, the same motion, the same keys:
 *   dialog: centred on a computer; a sheet from the bottom on a phone
 *   sheet:  a sheet from the bottom on every screen
 *   panel:  floats beside what opened it on a computer, draggable by its head (where you leave it is kept per id);
 *           a sheet on a phone
 * It grows out of the button that opened it (the navbar's pop motion), closes with ×, Escape, a press outside (a dialog
 * or a sheet; a panel stays until closed, and the page under it stays usable) or a swipe down on a phone, keeps the focus inside while open, and gives it back to that button. Windows stack: Escape closes the
 * top one. The look follows the person's theme and their window style, <html data-ov-window="glass|solid|outline">
 * (OVWindow.setStyle), on every window at once.
 *
 *   const w = OVWindow.open({ id, title, body: node | text, foot: node, kind: 'dialog', size: 'md', from: button,
 *                             label, onClose, bare, width });   bare: the content draws its own head (the title is still
 *                             read); width: px, for content that wants its own
 *   w.el, w.body, w.foot, w.setTitle(text), w.close()
 * A panel can be resizable (4.204.0, the owner: a robot's controls "can be popped out … and resized"): { resizable: true,
 * minWidth, minHeight, onResize({ width, height }) } adds a grip at its corner that a mouse, a finger or a pen drags and
 * the arrow keys move (Shift for bigger steps, Enter for the first size); the size is kept with its place per id.
 * A site's content goes in as nodes (or text, set as text): the window never parses markup it is given.
 */
(function (root) {
    'use strict';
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

    if (typeof document === 'undefined' || root.OVWindow) return;
    const HERE = document.currentScript && document.currentScript.src;
    const WINDOW_REV = { 'ov-float.js': 'd485c749e443', 'ov-window.css': '29cf757b4358' };

    const STYLES = ['glass', 'solid', 'outline'];

    const stack = [];
    let uid = 0;
    function styles() { cssLink('ovw-styles', 'ov-window.css', WINDOW_REV['ov-window.css']); }

    // The panel's move, tuck and place are OVFloat's (ov-float.js, loaded from beside this file the first time a panel
    // opens). A page that already loaded it uses that.
    let floatLoading = null;
    const floatWait = [];
    function withFloat(cb) {
        if (root.OVFloat) { cb(root.OVFloat); return; }
        if (!HERE || floatLoading === false) return;
        if (floatLoading) { floatWait.push(cb); return; }
        floatWait.push(cb);
        const s = document.createElement('script');
        const rev = WINDOW_REV['ov-float.js'];
        s.src = HERE.replace(/ov-window\.js(?:\?.*)?$/, 'ov-float.js') + (rev ? `?v=${rev}` : '');
        s.onload = () => {
            floatLoading = null;
            for (const fn of floatWait.splice(0)) { try { fn(root.OVFloat); } catch (e) { console.error(e); } }
        };
        s.onerror = () => { floatLoading = false; floatWait.length = 0; };
        floatLoading = s;
        (document.head || document.documentElement).appendChild(s);
    }
    const phone = () => !!(root.matchMedia && root.matchMedia('(max-width: 640px)').matches);
    const focusables = (el) => [...el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null || x === document.activeElement);
    const place = { get(id) { try { return JSON.parse(root.localStorage.getItem(`ov:window:${id}`) || 'null'); } catch { return null; } }, set(id, v) { try { root.localStorage.setItem(`ov:window:${id}`, JSON.stringify(v)); } catch { /* private mode */ } } };
    function put(parent, v) { if (v == null) return; if (typeof v === 'string') parent.textContent = v; else parent.appendChild(v); }

    function open(o = {}) {
        styles();
        const kind0 = ['dialog', 'sheet', 'panel'].includes(o.kind) ? o.kind : 'dialog';
        const kind = phone() ? 'sheet' : kind0;
        const id = o.id || `ovw-${++uid}`;
        const opener = o.from || document.activeElement;
        const modal = o.modal !== false && kind !== 'panel';
        const z = 10040 + stack.length * 2;
        const scrim = document.createElement('div');
        scrim.className = `ovw-scrim${modal ? '' : ' is-clear'}`;
        scrim.style.setProperty('--ovw-z', String(z));
        const el = document.createElement('section');
        el.className = `ovw is-${kind} is-${['sm', 'md', 'lg', 'full'].includes(o.size) ? o.size : 'md'}${o.bare ? ' is-bare' : ''}`;
        el.style.setProperty('--ovw-z', String(z + 1));
        if (Number(o.width) > 0) el.style.setProperty('--ovw-w', `${Math.round(Number(o.width))}px`);
        el.setAttribute('role', 'dialog');
        if (modal) el.setAttribute('aria-modal', 'true');
        el.dataset.ovWindow = id;
        const head = document.createElement('header'); head.className = 'ovw-h';
        const title = document.createElement('h2'); title.className = 'ovw-t'; title.id = `${id}-t`; title.textContent = o.title || '';
        const x = document.createElement('button'); x.type = 'button'; x.className = 'ovw-x'; x.setAttribute('aria-label', 'Close');
        x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        head.append(title, x);
        const body = document.createElement('div'); body.className = 'ovw-b'; put(body, o.body);
        const foot = document.createElement('footer'); foot.className = 'ovw-f'; put(foot, o.foot);
        el.append(head, body, foot);
        if (o.title) el.setAttribute('aria-labelledby', title.id); else el.setAttribute('aria-label', o.label || 'Window');
        // 12-21: what a screen reader reads with the window's name (an element id inside its body; the Wallet's note)
        if (o.describedBy) el.setAttribute('aria-describedby', String(o.describedBy));
        if (modal) document.body.append(scrim, el); else document.body.append(el);
        if (modal) document.documentElement.classList.add('ovw-locked');
        // Review 13 of #904: anything that throws after the window is mounted (placing it, the float, the first focus)
        // takes down what was mounted (the window, its scrim, the scroll lock) before the error leaves, so a caller that
        // falls back never adds a second card next to a half-open one.
        let w = null, closed = false;
        try {

        // Where it opens: a panel beside its opener (or where it was left), a dialog centred, a sheet at the bottom.
        let panelLeft = 0, panelTop = 0;
        if (kind === 'panel') {
            const saved = o.id ? place.get(o.id) : null;
            const cs = document.documentElement;
            const r = el.getBoundingClientRect(), vw = cs.clientWidth || root.innerWidth, vh = cs.clientHeight || root.innerHeight;
            let left, top;
            if (saved) { left = saved.x; top = saved.y; }
            else if (opener && opener.getBoundingClientRect) { const f = opener.getBoundingClientRect(); left = f.left; top = f.bottom + 8; if (top + r.height > vh - 12) top = Math.max(12, f.top - r.height - 8); }
            else { left = vw - r.width - 24; top = 72; }
            left = Math.max(8, Math.min(left, vw - r.width - 8));
            top = Math.max(8, Math.min(top, vh - 60));
            panelLeft = left; panelTop = top;
            el.style.left = `${left}px`;
            el.style.top = `${top}px`;
        }
        if (opener && opener.getBoundingClientRect && kind !== 'sheet') {
            const r = el.getBoundingClientRect(), f = opener.getBoundingClientRect();
            el.style.setProperty('--ov-pop-x', `${Math.round(f.left + f.width / 2 - r.left)}px`);
            el.style.setProperty('--ov-pop-y', `${Math.round(f.top + f.height / 2 - r.top)}px`);
        }

        w = {
            id, el, body, foot,
            setTitle(t) { title.textContent = t || ''; },
            close(why) {
                if (closed) return; closed = true;
                if (w.float) { try { w.float.destroy(); } catch { /* */ } w.float = null; }
                const i = stack.indexOf(w); if (i >= 0) stack.splice(i, 1);
                if (!stack.some((s) => s.modal)) document.documentElement.classList.remove('ovw-locked');
                const gone = () => { el.remove(); scrim.remove(); };
                if (document.documentElement.getAttribute('data-ov-motion') === 'off') gone();
                else { el.classList.add('is-out'); scrim.style.opacity = '0'; scrim.style.transition = 'opacity .16s'; let done = false; const end = () => { if (!done) { done = true; gone(); } }; el.addEventListener('animationend', end, { once: true }); setTimeout(end, 260); }
                if (opener && opener.focus && document.contains(opener)) { try { opener.focus({ preventScroll: true }); } catch { /* */ } }
                if (typeof o.onClose === 'function') { try { o.onClose(why || 'close'); } catch (e) { console.error(e); } }
            },
            modal,
            float: null,
        };
        stack.push(w);
        if (kind === 'panel') {
            const panelId = o.id ? String(o.id) : '';
            withFloat((OVFloat) => {
                if (closed) return;
                w.float = OVFloat.attach(el, {
                    frame: null, key: panelId ? `ov:window:float:${panelId}` : undefined,
                    defaults: {
                        x: Math.max(0, Math.min(1, panelLeft / Math.max(1, (document.documentElement.clientWidth || root.innerWidth)))),
                        y: Math.max(0, Math.min(1, panelTop / Math.max(1, (document.documentElement.clientHeight || root.innerHeight)))),
                        mode: 'float',
                    },
                    aspect: null, size: false, resize: false, doubleTap: false, activeBar: false,
                    viewport: 'client', handle: head, store: null, hintClass: 'ovw-dock-hint',
                    onChange(geom) {
                        if (!panelId) return;
                        // The fractions convert back to the same pixels without reading a rect mid-landing. (The old
                        // key stays as the absolute place older releases wrote, and for the size the grip keeps there.)
                        const vw = document.documentElement.clientWidth || root.innerWidth;
                        const vh = document.documentElement.clientHeight || root.innerHeight;
                        place.set(panelId, Object.assign(place.get(panelId) || {}, { x: Math.round(geom.x * vw), y: Math.round(geom.y * vh) }));
                    },
                });
            });
        }
        x.addEventListener('click', () => w.close('x'));
        if (modal) scrim.addEventListener('pointerdown', () => w.close('outside'));
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') {
                const f = focusables(el); if (!f.length) return;
                const first = f[0], last = f[f.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
        });

        // A sheet goes down when swiped down on a phone; a panel's head is OVFloat's handle (with its tuck and place).
        if (kind === 'sheet') {
            head.addEventListener('pointerdown', (e) => {
                if (e.target.closest('.ovw-x') || (e.button !== undefined && e.button !== 0)) return;
                const r = el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
                let moved = false;
                el.classList.add('is-dragging');
                try { head.setPointerCapture(e.pointerId); } catch { /* */ }
                const move = (ev) => {
                    const dx = ev.clientX - sx, dy = ev.clientY - sy;
                    if (!moved && Math.hypot(dx, dy) < 4) return;
                    moved = true;
                    if (kind === 'panel') {
                        el.style.left = `${Math.max(8, Math.min(r.left + dx, root.innerWidth - r.width - 8))}px`;
                        el.style.top = `${Math.max(8, Math.min(r.top + dy, root.innerHeight - 56))}px`;
                    } else el.style.transform = `translateY(${Math.max(0, dy)}px)`;
                };
                const up = (ev) => {
                    head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up);
                    el.classList.remove('is-dragging');
                    if (kind === 'panel') { if (moved && o.id) { const b = el.getBoundingClientRect(); place.set(o.id, Object.assign(place.get(o.id) || {}, { x: Math.round(b.left), y: Math.round(b.top) })); } return; }
                    const dy = ev.clientY - sy;
                    if (moved && dy > Math.min(140, r.height * 0.28)) w.close('swipe');
                    else { el.style.transition = 'transform .2s cubic-bezier(.2, 1, .3, 1)'; el.style.transform = ''; setTimeout(() => { el.style.transition = ''; }, 220); }
                };
                head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
            });
        }

        if (kind === 'panel' && o.resizable) resizable(el, o);

        const first = o.focus ? body.querySelector(o.focus) : focusables(body)[0];
        (first || x).focus({ preventScroll: true });
        } catch (err) {
            closed = true;   // review 15 of #904: first, so a float still on its way (withFloat) sees it and never re-attaches
            // review 14 of #904: a teardown, not a Close: no onClose callback (the caller's own failure handling decides,
            // following the link or falling back), no focus moves; just nothing of this window is left
            if (w) {
                if (w.float) { try { w.float.destroy(); } catch { /* */ } w.float = null; }
                const i = stack.indexOf(w); if (i >= 0) stack.splice(i, 1);
            }
            el.remove(); scrim.remove();
            if (!stack.some((s) => s.modal)) document.documentElement.classList.remove('ovw-locked');
            throw err;
        }
        return w;
    }

    /** A panel's corner grip: pointer drag (mouse, finger, pen) and the arrow keys; the size is kept with its place. */
    function resizable(el, o) {
        el.classList.add('is-resizable');
        const minW = Math.max(200, Number(o.minWidth) || 260), minH = Math.max(120, Number(o.minHeight) || 160);
        const grip = document.createElement('button');
        grip.type = 'button'; grip.className = 'ovw-grip';
        grip.setAttribute('aria-label', 'Resize: drag, or use the arrow keys');
        el.append(grip);
        const first = { w: el.offsetWidth, h: el.offsetHeight };
        const set = (w, h, save) => {
            const r = el.getBoundingClientRect();
            const W = Math.round(Math.max(minW, Math.min(w, root.innerWidth - r.left - 8)));
            const H = Math.round(Math.max(minH, Math.min(h, root.innerHeight - r.top - 8)));
            el.style.width = `${W}px`; el.style.height = `${H}px`;
            if (save && o.id) place.set(o.id, Object.assign(place.get(o.id) || {}, { x: Math.round(r.left), y: Math.round(r.top), w: W, h: H }));
            if (typeof o.onResize === 'function') { try { o.onResize({ width: W, height: H }); } catch { /* the page's own */ } }
        };
        const saved = o.id ? place.get(o.id) : null;
        if (saved && saved.w && saved.h) set(saved.w, saved.h, false);
        grip.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            const sx = e.clientX, sy = e.clientY, w0 = el.offsetWidth, h0 = el.offsetHeight;
            el.classList.add('is-resizing');
            try { grip.setPointerCapture(e.pointerId); } catch { /* */ }
            const move = (ev) => set(w0 + ev.clientX - sx, h0 + ev.clientY - sy, false);
            const up = () => {
                grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
                el.classList.remove('is-resizing');
                set(el.offsetWidth, el.offsetHeight, true);
            };
            grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
        });
        grip.addEventListener('keydown', (e) => {
            const step = e.shiftKey ? 80 : 24;
            const d = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[e.key];
            if (e.key === 'Enter' || e.key === 'Home') { e.preventDefault(); set(first.w, first.h, true); return; }
            if (!d) return;
            e.preventDefault();
            set(el.offsetWidth + d[0], el.offsetHeight + d[1], true);
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !stack.length || e.defaultPrevented) return;
        e.preventDefault();
        stack[stack.length - 1].close('escape');
    });

    // The style is the person's display setting (theme-loader: saved, synced to their account, painted at boot as
    // <html data-ov-window>); setStyle saves through it, or straight onto the page where the theme loader is absent.
    function setStyle(name) {
        const v = STYLES.includes(name) ? name : 'glass';
        const T = root.OpenVibeThemeLoader;
        if (T && T.display && typeof T.display.set === 'function') { try { T.display.set({ window: v }); } catch { /* */ } }
        if (v === 'glass') document.documentElement.removeAttribute('data-ov-window'); else document.documentElement.setAttribute('data-ov-window', v);
        return v;
    }

    root.OVWindow = { open, setStyle, styles: STYLES.slice(), top: () => stack[stack.length - 1] || null, closeAll: () => [...stack].reverse().forEach((w) => w.close('all')) };
})(typeof window !== 'undefined' ? window : globalThis);
