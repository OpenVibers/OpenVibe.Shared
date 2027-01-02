'use strict';
// 01-01: the profiles a person proved with a code are the "Checked" badges /@name shows, drawn from one source
// (proof-badges.js) on both person cards: the one card (ov-user.js) and the classic card (user-card.js). The copies in
// both cards and both stylesheets are what scripts/build-proof-badges.js writes, a badge says "Checked", and only what
// the card read carried becomes a badge. The glyphs gain a smartphone (Network's /my drew its own).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseHTML } = require('linkedom');
const { ovProofsOf, ovProofsRow, CSS } = require('../proof-badges');
const glyphs = require('../glyphs');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// One source: each card and each stylesheet holds the copy the build writes, and each card draws with it.
const check = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-proof-badges.js'), '--check'], { encoding: 'utf8' });
assert.strictEqual(check.status, 0, 'the copies are current: run node scripts/build-proof-badges.js\n' + check.stderr);
for (const f of ['ov-user.js', 'user-card.js']) {
    const src = read(f);
    assert.ok(src.includes(ovProofsRow.toString().split('\n')[0]), `${f} holds the badges`);
    assert.strictEqual((src.match(/function ovProofsOf\(/g) || []).length, 1, `${f} has one copy, no second table of marks`);
    assert.ok(!/PROOF_PLACES/.test(src), `${f} keeps no table of its own`);
}
assert.match(read('user-card.js'), /const proofs = ovProofsRow\(document, user\);\n\s*if \(proofs\) card\.querySelector\('\.openvibe-usercard-body'\)\.insertBefore\(proofs,/, 'the classic card draws them in its body');
for (const f of ['ov-user.css', 'user-card.css']) assert.ok(read(f).includes(CSS), `${f} has the one look`);
assert.match(CSS, /@media \(pointer: coarse\) \{ \.ovu-proofs a \{ min-height: 44px; min-width: 44px; \} \}/, 'a finger\'s 44 px on touch');
for (const m of CSS.matchAll(/#[0-9a-f]{3,6}\b|rgba?\(/gi)) assert.match(CSS.slice(0, m.index), /var\(--[a-z-]+, (var\(--[a-z-]+, )?$/, 'a colour is a theme token, a literal only as its fallback');
assert.match(CSS, /\.ovu-proof-ok \{[^}]*color: var\(--success-text/, '"Checked" wears the theme\'s success text');

// The card list's shape (GET /api/users/:id/card user.linked_services), as the classic card reads it.
const { document } = parseHTML('<html><body></body></html>');
const user = { username: 'Example', linked_services: [
    { service: 'twitch', service_username: 'signin-only' },
    { service: 'code:gitlab', service_username: 'alex', proof: 'code', url: 'https://gitlab.com/alex' },
    { service: 'code:peertube', service_username: 'alex', proof: 'code', url: 'https://tube.example/a/alex' },
    { service: 'code:nostr', service_username: 'alex@nostr.example', proof: 'code', url: 'https://nostr.example/.well-known/nostr.json?name=alex' },
    { service: 'code:lichess', service_username: 'x', proof: 'code', url: 'https://user:pw@lichess.org/@/x' },
] };
const nav = ovProofsRow(document, user);
assert.strictEqual(nav.getAttribute('aria-label'), '@Example elsewhere');
const links = [...nav.querySelectorAll('a')];
assert.deepStrictEqual(links.map((a) => a.textContent), ['GitLab @alex Checked', 'PeerTube @alex@tube.example Checked', 'Nostr alex@nostr.example Checked'],
    'each badge: the place, the handle and Checked; a sign-in link and an address with a password are not badges');
assert.deepStrictEqual(links.map((a) => a.querySelector('.ovu-proof-ok').textContent), ['Checked', 'Checked', 'Checked']);
for (const a of links) {
    assert.strictEqual(a.getAttribute('rel'), 'ugc nofollow noopener noreferrer', 'not rel="me" on someone else\'s page');
    assert.strictEqual(a.getAttribute('title'), 'Linked with a code put on this profile');
}
// Network's card (GET /api/v1/people/:name/card code_links, shown() of code-links.js) with the new marks.
assert.deepStrictEqual(ovProofsOf({ username: 'x', code_links: [
    { place: 'huggingface', label: 'Hugging Face', handle: '@alex', url: 'https://huggingface.co/alex', mark: { icon: 'robot' }, proof: 'code' },
    { place: 'lemmy', label: 'Lemmy', handle: '@alex@lemmy.world', url: 'https://lemmy.world/u/alex', mark: { icon: 'group' }, proof: 'code' },
] }).map((p) => p.mark.join(':')), ['icon:robot', 'icon:group']);
// Nothing proved, a private profile's card ([] or none) and a bad read draw no row at all.
for (const p of [{ username: 'x' }, { username: 'x', code_links: [], linked_services: [] }, { username: 'x', code_links: 'no', linked_services: null },
    { username: 'x', linked_services: [{ service: 'github', service_username: 'x' }] }]) assert.strictEqual(ovProofsRow(document, p), null);
// At most twelve, one a place.
const many = Array.from({ length: 20 }, (_, i) => ({ place: 'place' + String.fromCharCode(97 + i), label: 'P' + i, handle: '', url: `https://p${i}.example/`, proof: 'code' }));
assert.strictEqual(ovProofsOf({ username: 'x', code_links: many }).length, 12);

// The smartphone glyph: its own drawing (the handset stays `phone`), Font Awesome's mobile names and 📱 draw it, the
// page drop-in carries it and the fonts give it a code point.
assert.ok(glyphs.NAMES.includes('smartphone') && glyphs.path('smartphone'), 'a smartphone glyph');
assert.notStrictEqual(glyphs.path('smartphone'), glyphs.path('phone'));
for (const fa of ['mobile-screen', 'mobile-screen-button', 'mobile', 'mobile-alt']) assert.strictEqual(glyphs.fromFa(fa), 'smartphone', fa);
assert.strictEqual(glyphs.fromFa('phone'), 'phone', 'the handset is still the handset');
assert.strictEqual(glyphs.fromEmoji('📱'), 'smartphone');
assert.ok(/"smartphone":"</.test(read('ov-glyphs.js')), 'ov-glyphs.js draws <i data-ov-icon="smartphone">');
assert.ok(/^[0-9A-F]{4}$/.test(JSON.parse(read('glyph-codepoints.json')).glyphs.smartphone), 'the fonts have it');
console.log('proof badges: one source on both cards, "Checked" badges from what the read carried, a smartphone glyph: ok');
