'use strict';
// ov-termcard.js (plan-link-graph-1218 piece 1): the hover/focus card for the shared linker's term links — the name,
// its one line, the site chip, Read more and Ask Vibe about this. Text only; links are https or this site; a normal
// tap is the link, a long press is the card; Escape closes. Served lazily by the navbar where a.ov-term is present.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const files = require('../files');
const pkg = require('../package.json');

const source = fs.readFileSync(path.join(__dirname, '..', 'ov-termcard.js'), 'utf8');
assert.ok(files.isBrowserFile('ov-termcard.js'), 'the card script is served by sites');
assert.ok(files.isBrowserFile('ov-termcard.css'), 'its stylesheet is served by sites');
assert.strictEqual(pkg.exports['./ov-termcard'], './ov-termcard.js', 'the package exports the module');
assert.ok(/root\.OVTermcard = \{/.test(source), 'it exposes OVTermcard');
assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML/.test(source), 'it never writes markup: textContent only');
assert.ok(/sel: 'a\.ov-term'/.test(fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8')), 'navbar loads it lazily for a term link');

const { document } = parseHTML('<!doctype html><html><head></head><body><main id="main"></main></body></html>');
global.window = globalThis;
global.document = document;
global.location = { href: 'https://openvibe.live/blog/post', origin: 'https://openvibe.live' };
const cut = require('../ov-termcard');

// The linker's anchor: the tooltip words move onto the card's own attributes so ov-tip never races this card.
const link = document.createElement('a');
link.className = 'ov-term';
link.setAttribute('href', '/docs/whip');
link.setAttribute('data-ov-term', 'whip');
link.setAttribute('data-ov-tip', 'WHIP ingest');
link.setAttribute('data-ov-tip-sub', 'Publish a stream to OpenVibe.Live with WHIP');
link.textContent = 'WHIP';
document.getElementById('main').append(link);
assert.strictEqual(cut.scan(document), 1, 'one term link enhanced');
assert.strictEqual(link.getAttribute('data-ov-tip'), null, 'the plain tooltip words are moved');
assert.strictEqual(link.getAttribute('data-ov-tip-sub'), null);
assert.strictEqual(link.getAttribute('data-ov-term-name'), 'WHIP ingest');
assert.strictEqual(link.getAttribute('data-ov-term-line'), 'Publish a stream to OpenVibe.Live with WHIP');
assert.strictEqual(link.getAttribute('aria-haspopup'), 'dialog');
assert.strictEqual(link.getAttribute('aria-expanded'), 'false');
assert.strictEqual(cut.scan(document), 0, 'scan is idempotent');
assert.deepStrictEqual(JSON.parse(JSON.stringify(cut.termOf(link))), {
    id: 'whip', label: 'WHIP ingest', summary: 'Publish a stream to OpenVibe.Live with WHIP',
    url: 'https://openvibe.live/docs/whip', site: 'OpenVibe.Live',
}, 'the card reads the resolved https address, name, line, id and site');

// The card: name, one line, site chip, Read more, Ask Vibe about this.
const card = cut.show(link);
assert.ok(card && document.getElementById('ov-termcard'), 'the one card is in the body');
assert.strictEqual(card.hidden, false);
assert.ok(card.classList.contains('is-on'));
assert.strictEqual(link.getAttribute('aria-expanded'), 'true');
assert.strictEqual(card.getAttribute('role'), 'dialog');
assert.strictEqual(card.getAttribute('aria-label'), 'About WHIP ingest');
assert.strictEqual(card.querySelector('.ovtc-name').textContent, 'WHIP ingest');
assert.strictEqual(card.querySelector('.ovtc-site').textContent, 'OpenVibe.Live');
assert.strictEqual(card.querySelector('.ovtc-site').hidden, false);
assert.strictEqual(card.querySelector('.ovtc-line').textContent, 'Publish a stream to OpenVibe.Live with WHIP');
assert.strictEqual(card.querySelector('.ovtc-more').textContent, 'Read more');
assert.strictEqual(card.querySelector('.ovtc-more').getAttribute('href'), 'https://openvibe.live/docs/whip');
assert.strictEqual(card.querySelector('.ovtc-ask').textContent, 'Ask Vibe about this');
assert.strictEqual(card.querySelector('.ovtc-ask').getAttribute('href').replace(/%20/g, ' '), 'https://openvibe.chat/vibe?ask=WHIP ingest on OpenVibe');
assert.ok(document.getElementById('ov-termcard-css'), 'its stylesheet is linked beside it');
assert.strictEqual(document.querySelectorAll('.ovtc').length, 1, 'one card, reused');
cut.hide();
assert.strictEqual(card.hidden, true);
assert.strictEqual(link.getAttribute('aria-expanded'), 'false');

// A term with no summary says no line; its label falls back to the anchor's words; hostile words stay text.
const plain = document.createElement('a');
plain.className = 'ov-term';
plain.setAttribute('href', 'https://openvibe.wiki/glossary/tailscale-funnel');
plain.setAttribute('data-ov-tip', 'Tailscale Funnel');
plain.setAttribute('data-ov-tip-sub', '<img src=x onerror=alert(1)>');
plain.textContent = 'Tailscale Funnel';
document.getElementById('main').append(plain);
cut.scan(document);
const shown = cut.show(plain);
assert.strictEqual(shown.querySelector('.ovtc-site').textContent, 'OpenVibe.Wiki');
assert.strictEqual(shown.querySelector('.ovtc-line').textContent, '<img src=x onerror=alert(1)>', 'the line is text, never markup');
assert.strictEqual(shown.querySelectorAll('img, script').length, 0, 'nothing from a term can make an element');
assert.strictEqual(shown.querySelector('.ovtc-name').textContent, 'Tailscale Funnel');
cut.hide();

// An unsafe address never becomes a card; an off-site http address is refused; a same-site http test page is fine.
const bad = document.createElement('a');
bad.className = 'ov-term'; bad.setAttribute('href', 'javascript:alert(1)');
bad.setAttribute('data-ov-tip', 'Bad'); bad.textContent = 'Bad';
document.getElementById('main').append(bad);
assert.strictEqual(cut.termOf(bad), null, 'javascript: links are refused');
assert.strictEqual(cut.show(bad), null, 'and get no card');
const remote = document.createElement('a');
remote.className = 'ov-term'; remote.setAttribute('href', 'http://example.test/x'); remote.textContent = 'Remote';
assert.strictEqual(cut.termOf(remote), null, 'another site over http is refused');
assert.strictEqual(cut.siteOf('https://connect.openvibe.link/'), 'OpenVibe.Link');
assert.strictEqual(cut.vibeUrl('Cloudflare Tunnel'), 'https://openvibe.chat/vibe?ask=Cloudflare%20Tunnel%20on%20OpenVibe');

console.log('termcard: the linker link becomes a text-only name/line/site card with Read more and Ask Vibe, safe links, lazily served');
