'use strict';
/**
 * openvibe-shared/messages-server — Chat's room line drawn on a server, for pages read without script (OpenVibe.Chat's
 * /logs, search engines, readers). It is messages.js's own roomRow() run on linkedom, so the line is the same HTML the
 * browser draws: the same classes, styles and escaping; OVMessages.adopt() then takes it over without drawing it again.
 *
 *   rowHtml(message, opts) → '<li class="ovm-room" …>…</li>'
 *   listHtml(messages, { label, emotes, locale, timeZone }) → '<ol class="ovm-messages" data-view="room">…</ol>'
 *     emotes: OVEmotes' list ([{ code, url, title }]); locale and timeZone: the time's words (en-GB, UTC by default).
 * Link cards are ov-linkcard.js's html(); a source's badge is brands.js's drawing. See docs/message-row.md.
 */
const { parseHTML } = require('linkedom');
const brands = require('./brands');
const linkcard = require('./ov-linkcard');
const { roomRow } = require('./messages');

let page = null;
const doc = () => (page || (page = parseHTML('<!doctype html><html><body></body></html>').document));
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// A locale or zone left empty (null, undefined: Chat's tzOf() without ?tz=) is en-GB and UTC, never the server's own.
const opts = (o = {}) => ({ ...o, locale: o.locale || 'en-GB', timeZone: o.timeZone || 'UTC', doc: doc(), brands, card: (e) => linkcard.html(e) });

function rowHtml(message, o) { return roomRow(message, opts(o)).outerHTML; }

function listHtml(messages, o = {}) {
    const { label, emotes, ...rest } = o;
    const shared = { ...rest, emotes: roomRow.emoteMap(emotes) };
    const rows = (Array.isArray(messages) ? messages : []).map((m) => rowHtml(m, shared)).join('');
    return `<ol class="ovm-messages" data-view="room"${label ? ` aria-label="${esc(label)}"` : ''}>${rows}</ol>`;
}

module.exports = { rowHtml, listHtml };
