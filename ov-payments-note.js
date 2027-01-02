/*!
 * openvibe-shared/ov-payments-note: what a page shows in place of a price while OpenVibe.Billing takes no payments.
 *
 *   const p = OVPayments.closed(answer);        // Billing's `payments` ({ open, title, message, note }), or an answer holding it
 *   if (p) box.replaceChildren(OVPayments.note(p));
 *
 * closed() is null only when Billing says payments are open: no answer is not a yes. The words are Billing's own; without
 * them the note says that nobody could check. Its look is ov-payments-note.css, loaded from beside this file. No dependencies.
 */
(function (root) {
    'use strict';
    const UNKNOWN = { unknown: true, title: 'We can’t check payments right now', message: 'Nothing can be bought until we can, so nobody is charged. Try again in a few minutes.' };
    const NOTE_REV = { 'ov-payments-note.css': '735a61b34df9' };
    const selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const icon = (name) => { const i = el('i'); i.dataset.ovIcon = name; i.setAttribute('aria-hidden', 'true'); return i; };

    function closed(answer) {
        const p = answer && typeof answer === 'object' ? ('payments' in answer ? answer.payments : answer) : null;
        if (p && p.open === true) return null;
        return p && p.open === false && p.title ? p : UNKNOWN;
    }

    function style() {
        const m = /^(.*\/)ov-payments-note(?:\.[0-9a-f]{6,})?\.js(?:[?#]|$)/.exec(selfSrc);
        if (!m || document.querySelector('link[data-ov-payments-note]')) return;
        const l = el('link'); l.rel = 'stylesheet'; l.dataset.ovPaymentsNote = '';
        l.href = m[1] + 'ov-payments-note.css' + (NOTE_REV['ov-payments-note.css'] ? '?v=' + NOTE_REV['ov-payments-note.css'] : '');
        document.head.append(l);
    }

    /** The note itself. `heading` is the level that fits the page around it (default h3). */
    function note(p, { heading = 'h3' } = {}) {
        style();
        const about = p || UNKNOWN, box = el('section', 'ov-paynote');
        const badge = el('span', 'ov-paynote-badge'); badge.append(icon(about.unknown ? 'clock' : 'hammer'));
        box.append(badge, el(heading, 'ov-paynote-title', about.title), el('p', '', about.message));
        if (about.unknown) return box;
        const off = el('ul', 'ov-paynote-off'); off.setAttribute('aria-label', 'Switched off');
        for (const [name, label] of [['card', 'Cards'], ['wallet', 'PayPal'], ['coin', 'Crypto']]) {
            const li = el('li'); li.append(icon(name), el('s', '', label)); off.append(li);
        }
        const go = el('div', 'ov-paynote-go');
        for (const [name, label, href] of [['code', 'Read the code', 'https://github.com/OpenVibers'], ['bug', 'Report a bug', 'https://openvibe.help']]) {
            const a = el('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.append(icon(name), el('span', '', label)); go.append(a);
        }
        box.append(off, go);
        if (about.note) box.append(el('small', '', about.note));
        return box;
    }

    root.OVPayments = { closed, note };
    if (typeof module === 'object' && module.exports) module.exports = { closed, UNKNOWN };
})(typeof window !== 'undefined' ? window : globalThis);
