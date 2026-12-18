/**
 * openvibe-shared/dock-card.js: a known OpenVibe link's card under a message in the Dock (4.147.0).
 *
 * OpenVibe.Chat resolves the card when a message is sent (its server/chat/link-cards.js) and the DM API carries it on
 * the message as `card`: { kind, url, title, line, note?, image, action: { label, href } | null }, for a video on
 * OpenVibe.Video ("Watch together"), a party invite ("Join the party"), a shared voice or a skill on OpenVibe.Actor.
 * dock.js loads this file the first time an open conversation shows a message with a card, so the Dock that every
 * signed-in page carries stays small.
 *
 *   OpenVibeDockCard(card, h) → the card's node, or null when it is not a card this can draw
 *
 * Every field is data: set as text, cut to size, a link only when it is https, a picture only from openvibe.media.
 * The card is compact (a 72 px picture beside the words) because the Dock is narrow; the message stays the thing said.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'dock-card.css': 'a1c7d53b66ec' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockCard) return;


    const https = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);
    const cut = (v, n) => Array.from(String(v)).slice(0, n).join('');

    function styles() { cssLink('ovdk-card-styles', 'dock-card.css', CSS_REV['dock-card.css']); }

    function card(c, h) {
        if (!c || typeof c !== 'object' || typeof c.title !== 'string' || !c.title || typeof h !== 'function') return null;
        styles();
        const url = https(c.url);
        const box = h('div', 'ovdk-card');
        if (c.kind) box.dataset.kind = cut(c.kind, 20);
        const pic = typeof c.image === 'string' && /^https:\/\/openvibe\.media\/[^\s"'<>]+$/.test(c.image) ? c.image : null;
        if (pic) {
            const img = h('img', 'ovdk-card-pic');
            img.src = pic; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
            box.append(img);
        }
        const body = h('div', 'ovdk-card-body');
        const title = h(url ? 'a' : 'b', 'ovdk-card-t', cut(c.title, 120));
        if (url) { title.href = url; title.target = '_blank'; title.rel = 'noopener nofollow'; }
        body.append(title);
        if (typeof c.line === 'string' && c.line) body.append(h('span', 'ovdk-card-l', cut(c.line, 200)));
        if (typeof c.note === 'string' && c.note) body.append(h('span', 'ovdk-card-l', cut(c.note, 160)));
        const go = c.action && typeof c.action === 'object' && https(c.action.href) && typeof c.action.label === 'string' && c.action.label ? c.action : null;
        if (go) {
            const a = h('a', 'ovdk-card-go', cut(go.label, 40));
            a.href = https(go.href); a.target = '_blank'; a.rel = 'noopener nofollow';
            body.append(a);
        }
        box.append(body);
        return box;
    }

    root.OpenVibeDockCard = card;
})(typeof window !== 'undefined' ? window : globalThis);
