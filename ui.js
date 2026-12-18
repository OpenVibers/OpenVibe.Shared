/**
 * openvibe-shared/ui.js — one toast / confirm / alert implementation for every OpenVibe site.
 *
 *   OpenVibeUI.toast('Saved', { type: 'success' })
 *   OpenVibeUI.toast('Upload failed', { type: 'error', title: 'Images', action: { label: 'Retry', onClick } })
 *   if (await OpenVibeUI.confirm({ title: 'Delete paste?', message: 'This cannot be undone.', danger: true })) …
 *   await OpenVibeUI.alert({ title: 'Heads up', message: '…' })
 *   OpenVibeUI.notice({ id: 'yt-upstream', type: 'warning', title: '…', message: '…', links: [{ label, href }], dismissible: true })
 *       a page-level notice that always sits directly BELOW the site's navbar (never above it), one
 *       design for service status, maintenance, read-only mode and similar. Returns { close, update }.
 *
 * Themed from the site's CSS variables, stacked bottom-right (bottom-centre on phones), announced
 * to assistive tech (role=status, role=alert for errors), pause-on-hover, Escape closes dialogs,
 * focus is trapped in dialogs and restored afterwards. Text is always set with textContent.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ui.css': '9bbc12641457' };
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

    if (root.OpenVibeUI) return;
    if (typeof document === 'undefined') { const noop = { toast() { return { close() {} }; }, notice() { return { close() {}, update() {} }; }, confirm: async () => false, alert: async () => {} }; if (typeof module !== 'undefined') module.exports = noop; return; }


    function css() { cssLink('ovui-css', 'ui.css', CSS_REV['ui.css']); }
    function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
    function safeHref(h) { try { const u = new URL(h, location.href); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } }

    let stack = null;
    const MAX = 4;

    function toast(message, opts) {
        const o = opts || {};
        css();
        if (!stack || !stack.isConnected) { stack = el('div', 'ovui-toasts'); stack.setAttribute('aria-live', 'polite'); document.body.appendChild(stack); }
        const type = ['info', 'success', 'error', 'warning'].includes(o.type) ? o.type : 'info';
        const t = el('div', 'ovui-toast'); t.dataset.type = type; t.setAttribute('role', type === 'error' ? 'alert' : 'status');
        t.appendChild(el('span', 'ovui-dot'));
        const body = el('div');
        if (o.title) body.appendChild(el('div', 'ovui-title', o.title));
        body.appendChild(el('div', 'ovui-msg', message));
        if (o.action && o.action.label) {
            const href = o.action.href && safeHref(o.action.href);
            const a = el(href ? 'a' : 'button', 'ovui-act', o.action.label);
            if (href) a.href = href; else a.type = 'button';
            a.addEventListener('click', (ev) => { try { o.action.onClick && o.action.onClick(ev); } finally { close(); } });
            body.appendChild(a);
        }
        t.appendChild(body);
        const x = el('button', 'ovui-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.addEventListener('click', () => close()); t.appendChild(x);
        stack.appendChild(t);
        while (stack.children.length > MAX) stack.firstChild.remove();

        const ttl = o.ttl === 0 ? 0 : (o.ttl || (type === 'error' ? 8000 : 4500));
        let timer = null, closed = false;
        const arm = () => { if (ttl) timer = setTimeout(close, ttl); };
        function close() { if (closed) return; closed = true; clearTimeout(timer); t.classList.add('is-out'); setTimeout(() => t.remove(), 220); }
        t.addEventListener('mouseenter', () => clearTimeout(timer)); t.addEventListener('mouseleave', arm);
        arm();
        return { close, el: t };
    }

    function dialog(o, withCancel) {
        css();
        return new Promise((resolve) => {
            const prev = document.activeElement;
            const back = el('div', 'ovui-back');
            const d = el('div', 'ovui-dialog'); d.setAttribute('role', withCancel ? 'alertdialog' : 'dialog'); d.setAttribute('aria-modal', 'true');
            const h = el('h2', null, o.title || (withCancel ? 'Are you sure?' : 'Notice')); h.id = 'ovui-h-' + Date.now(); d.setAttribute('aria-labelledby', h.id); d.appendChild(h);
            if (o.message) d.appendChild(el('p', null, o.message));
            const btns = el('div', 'ovui-btns');
            let cancel = null;
            if (withCancel) { cancel = el('button', 'ovui-btn', o.cancelLabel || 'Cancel'); cancel.type = 'button'; btns.appendChild(cancel); }
            const ok = el('button', 'ovui-btn ' + (o.danger ? 'is-danger' : 'is-primary'), o.confirmLabel || (withCancel ? 'Confirm' : 'OK')); ok.type = 'button'; btns.appendChild(ok);
            d.appendChild(btns); back.appendChild(d); document.body.appendChild(back);
            function done(v) { document.removeEventListener('keydown', onKey, true); back.remove(); try { prev && prev.focus && prev.focus(); } catch { /* */ } resolve(v); }
            function onKey(e) {
                if (e.key === 'Escape') { e.preventDefault(); done(false); }
                else if (e.key === 'Tab') { const f = [cancel, ok].filter(Boolean); const i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
            }
            document.addEventListener('keydown', onKey, true);
            back.addEventListener('mousedown', (e) => { if (e.target === back) done(false); });
            ok.addEventListener('click', () => done(true));
            if (cancel) cancel.addEventListener('click', () => done(false));
            (o.danger && cancel ? cancel : ok).focus();
        });
    }

    // ── Page notices ─────────────────────────────────────────
    const notices = new Map();
    let noticeHost = null;
    function placeNoticeHost() {
        if (!noticeHost) { noticeHost = el('div', 'ovui-notices'); noticeHost.setAttribute('aria-live', 'polite'); }
        // Directly after the navbar, whichever flavour the site uses; otherwise at the top of the content.
        const nav = document.querySelector('nav.openvibe-navbar, #navbar-mount, .navbar, header[role="banner"]');
        const anchor = nav ? (nav.id === 'navbar-mount' || nav.parentNode === document.body ? nav : nav) : null;
        if (anchor && anchor.parentNode) { if (anchor.nextSibling !== noticeHost) anchor.parentNode.insertBefore(noticeHost, anchor.nextSibling); return true; }
        const main = document.querySelector('main') || document.body.firstElementChild;
        if (!noticeHost.isConnected && main && main.parentNode) main.parentNode.insertBefore(noticeHost, main);
        return false;
    }
    function notice(o) {
        o = o || {}; css();
        const id = String(o.id || 'n' + Date.now());
        try { if (o.dismissible !== false && sessionStorage.getItem('ovui_notice_' + id) === '1') return { close() {}, update() {} }; } catch { /* */ }
        if (notices.has(id)) notices.get(id).close(true);
        const type = ['info', 'success', 'error', 'warning'].includes(o.type) ? o.type : 'info';
        const n = el('div', 'ovui-notice'); n.dataset.type = type; n.setAttribute('role', type === 'error' ? 'alert' : 'status');
        n.appendChild(el('span', 'ovui-notice-ic', type === 'success' ? '✓' : type === 'info' ? 'i' : '!'));
        const body = el('div');
        const fill = (p) => {
            body.replaceChildren();
            const line = el('div'); if (p.title) { line.appendChild(el('b', null, p.title)); line.appendChild(document.createTextNode(' ')); }
            if (p.message) line.appendChild(el('span', 'ovui-notice-msg', p.message)); body.appendChild(line);
            const links = (p.links || []).map((l) => { const h = l && l.label && safeHref(l.href); if (!h) return null; const a = el('a', null, l.label); a.href = h; return a; }).filter(Boolean);
            if (links.length) { const row = el('div', 'ovui-notice-links'); links.forEach((a) => row.appendChild(a)); body.appendChild(row); }
        };
        fill(o); n.appendChild(body);
        const close = (silent) => { n.remove(); notices.delete(id); if (!silent && o.dismissible !== false) { try { sessionStorage.setItem('ovui_notice_' + id, '1'); } catch { /* */ } } };
        if (o.dismissible !== false) { const x = el('button', 'ovui-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.addEventListener('click', () => close(false)); n.appendChild(x); }
        // The navbar may mount after us: keep trying briefly until the notice sits under it.
        let tries = 0; const settle = () => { const ok = placeNoticeHost(); if (!ok && ++tries < 40) setTimeout(settle, 150); }; settle();
        noticeHost.appendChild(n);
        const handle = { close: () => close(true), update: (p) => fill(Object.assign({}, o, p)), el: n };
        notices.set(id, handle);
        return handle;
    }

    const api = {
        toast, notice,
        success: (m, o) => toast(m, Object.assign({}, o, { type: 'success' })),
        error: (m, o) => toast(m, Object.assign({}, o, { type: 'error' })),
        warning: (m, o) => toast(m, Object.assign({}, o, { type: 'warning' })),
        confirm: (o) => dialog(typeof o === 'string' ? { message: o } : (o || {}), true),
        alert: (o) => dialog(typeof o === 'string' ? { message: o } : (o || {}), false).then(() => undefined),
    };
    root.OpenVibeUI = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
