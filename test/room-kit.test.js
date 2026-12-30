'use strict';
// The room kit (4.28.0, plan 2026-10-28 §3.3-§3.5): rooms.js (accents that pass AA in both modes), kit.card, kit.rail,
// sc.room and motion.js's markup contract.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rooms = require('../rooms');
const kit = require('../kit');
const sc = require('../showcase');

// ── rooms.js: fourteen rooms, accents 25° of hue apart, each AA in its mode ──
{
    assert.strictEqual(rooms.IDS.length, 14);
    const lum = (hex) => {
        const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const hues = new Set();
    for (const id of rooms.IDS) {
        const r = rooms.get(id);
        assert.ok(ratio(r.dark, '#0B0D12') >= 4.5, `${id}: dark accent ${r.dark} on #0B0D12 is ${ratio(r.dark, '#0B0D12').toFixed(2)}`);
        assert.ok(ratio(r.light, '#FFFFFF') >= 4.5, `${id}: light accent ${r.light} on white is ${ratio(r.light, '#FFFFFF').toFixed(2)}`);
        assert.ok(r.line.split(/\s+/).length <= 8, `${id}: the hero line is eight words at most`);
        assert.ok(kit.ICONS.includes(r.icon), `${id}: its icon ${r.icon} is in the kit`);
        assert.ok(rooms.HOODS[r.hood], `${id}: ${r.hood} is a neighbourhood`);
        hues.add(r.hue);
    }
    assert.strictEqual(hues.size, 14, 'every room has its own hue');
    assert.strictEqual(rooms.get('www.open.shoes').id, 'shoes', 'a room by its host');
    assert.strictEqual(rooms.get('openvibe.live'), null, 'a site that is not a room');
    assert.strictEqual(rooms.style('surf'), '--room-dark:#00BEF6;--room-light:#0072AB');
    assert.strictEqual(rooms.style('nope'), '');
}

// ── kit.card: one anatomy, escaped, honest counts ──
{
    const c = kit.card({ href: '/runs/1', title: '<b>Run</b>', type: 'run', who: 'goose"ly', count: [1832, 'views'], corner: '1:02.4', badge: 'WR', save: { href: '/save/1' }, when: '2026-10-28T09:00:00Z' });
    assert.ok(c.includes('&lt;b&gt;Run&lt;/b&gt;') && !c.includes('<b>Run'), 'the title is escaped');
    assert.ok(c.includes('style="--ovk-ar:16/9"'), 'a run is 16:9');
    assert.ok(c.includes('<span>1.8k views</span>'), 'counts are short');
    assert.ok(c.includes('class="ovk-card-badge">WR<') && c.includes('class="ovk-card-corner">1:02.4<'));
    assert.ok(c.includes('class="ovk-card-link" href="/runs/1"'), 'the title is the link');
    assert.ok(c.includes('data-ovk-share="&lt;b&gt;Run&lt;/b&gt;"'), 'Share is always offered');
    assert.ok(c.includes('href="/save/1"') && c.includes('Save'), 'Save when given');
    assert.ok(!c.includes('Remind me'), 'no Remind unless given');
    assert.ok(c.includes('class="ovk-card-noimg"'), 'no picture: the type\'s icon');
    // No picture but a person: their face over a soft blur of it (2026-11-01), at the avatar width, never a script URL.
    const who = kit.card({ title: 'x', type: 'stream', who: 'Ann', avatar: 'https://openvibe.media/o/med_01ABCDEF' });
    assert.ok(who.includes('class="ovk-card-noimg ovk-card-noimg--who" aria-hidden="true"'), 'no picture, a person: their face');
    assert.ok(who.includes('<img class="ovk-card-noimg-face" src="https://openvibe.media/o/med_01ABCDEF?w=160"'), 'the face at 160 px');
    assert.ok(kit.card({ title: 'x', avatar: 'javascript:x' }).includes('class="ovk-card-noimg"><'), 'a bad avatar URL falls back to the icon');
    assert.ok(!kit.card({ title: 'x', count: [0, 'views'] }).includes('0 views'), 'a count of 0 is left out');
    assert.ok(!kit.card({ title: 'x', count: null }).includes('ovk-card-meta'), 'nothing to say: no meta line');
    assert.ok(kit.card({ title: 'x', type: 'shoe' }).includes('--ovk-ar:1/1'), 'a shoe is square');
    assert.ok(kit.card({ title: 'x', type: 'domain' }).includes('--ovk-ar:2/1'), 'a domain is 2:1');
    assert.ok(kit.card({ title: 'x', ratio: '9/16' }).includes('--ovk-ar:9/16'), 'ratio overrides');
    assert.ok(kit.card({ title: 'x', ratio: '1;color:red' }).includes('--ovk-ar:16/9'), 'a bad ratio is ignored');
    assert.ok(kit.card({ title: 'x', href: 'javascript:alert(1)' }).includes('href="#"'), 'a script URL never lands');
    assert.ok(kit.card({ title: 'x', image: 'javascript:x' }).includes('ovk-card-noimg'), 'a bad picture URL is not used');
    assert.ok(kit.card({ title: 'x', live: true }).includes('ovk-card-badge is-live">LIVE'), 'live says LIVE');
    assert.ok(kit.card({ title: 'x', video: '/v.mp4' }).includes('data-ov-preview="/v.mp4"') && kit.card({ title: 'x', video: '/v.mp4' }).includes('class="ovk-card-media" data-ov-preview-box') && !kit.card({ title: 'x', video: '/v.mp4' }).includes('<video'), 'the preview is the shared one, and nothing loads before it plays');
    assert.ok(kit.card({ title: 'x', level: 2 }).includes('<h2 class="ovk-card-title">'));
    // 4.39.0: a plain sub-line, a text preview in place of the icon, a decorated name.
    const s = kit.card({ title: 'Loft', sub: 'Lisbon · <2 rooms>', who: 'ann' });
    assert.ok(s.includes('<p class="ovk-card-sub">Lisbon · &lt;2 rooms&gt;</p>') && s.indexOf('ovk-card-sub') < s.indexOf('ovk-card-meta'), 'sub: one escaped line between the title and the meta');
    assert.ok(!kit.card({ title: 'x' }).includes('ovk-card-sub'), 'no sub, no line');
    const p = kit.card({ title: 'paste', type: 'post', preview: Array.from({ length: 20 }, (_, i) => `line ${i} <x>`).join('\n') });
    assert.ok(p.includes('<pre class="ovk-card-pre" aria-hidden="true">line 0 &lt;x&gt;') && !p.includes('line 9 ') && !p.includes('ovk-card-noimg'), 'preview: the first nine lines, escaped, instead of the icon');
    assert.ok(kit.card({ title: 'x', image: '/a.jpg', preview: 'code' }).includes('<img src="/a.jpg"') && !kit.card({ title: 'x', image: '/a.jpg', preview: 'code' }).includes('ovk-card-pre'), 'a picture wins over a preview');
    const w = kit.card({ title: 'x', who: 'ann', whoHtml: '<span class="deco">ann</span>' });
    assert.ok(w.includes('<span class="ovk-card-who"><span class="deco">ann</span></span>') && w.includes('ovk-mark'), 'whoHtml shows the decorated name; who still gives the letters');
}
// ── kit.row: rel ──
{
    assert.ok(kit.row({ href: 'https://x.example/', title: 't', rel: 'nofollow ugc' }).includes('href="https://x.example/" rel="nofollow ugc"'));
    assert.ok(!kit.row({ href: '/a', title: 't' }).includes(' rel='), 'no rel unless asked');
}

// ── kit.rail ──
{
    assert.strictEqual(kit.rail({ title: 'Empty', items: [] }), '', 'an empty rail is left out');
    const r = kit.rail({ id: 'now', title: 'Right now', more: { href: '/live', label: 'All' }, items: ['<i>a</i>', '<i>b</i>'], size: 's' });
    assert.ok(r.includes('class="ovk-rail ovk-rail--s" id="now" aria-labelledby="now-h"') && r.includes('<h2 id="now-h">Right now</h2>'));
    assert.strictEqual((r.match(/<li>/g) || []).length, 2);
    assert.ok(r.includes('ovk-rail-prev') && r.includes('ovk-rail-next') && r.includes(' hidden>'), 'arrows start hidden (kit-web shows them)');
    assert.ok(kit.rail({ items: ['x'], size: 'huge' }).includes('ovk-rail--m'), 'an unknown size is medium');
    assert.ok(kit.rail({ items: ['x'], wrap: true }).includes('class="ovk-rail ovk-rail--m ovk-rail--wrap"'), 'wrap: a grid from 760 px');
    assert.ok(!kit.rail({ items: ['x'] }).includes('ovk-rail--wrap'), 'rails swipe unless told to wrap');
    const room = fs.readFileSync(path.join(__dirname, '..', 'room.css'), 'utf8');
    assert.match(room, /@media \(min-width: 760px\) \{\s*\.ovk-rail--wrap \.ovk-rail-track \{ grid-auto-flow: row;/, 'room.css wraps the rail from 760 px');
    assert.match(room, /@media \(pointer: coarse\), \(max-width: 759px\) \{ \.ovk-rail-more \{ min-height: 44px; \} \}/, 'See all is 44 px to the touch');
    const kitCss = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
    assert.match(kitCss, /\.ovk-tabs a, \.ovk-list-head a \{ min-height: 44px; \}/, 'tab pills and list links are 44 px to the touch');
    assert.match(kitCss, /@media \(min-width: 600px\) and \(max-width: 1024px\) \{\s*\.ovk-tabs \{ flex-wrap: wrap; row-gap: 4px; overflow: visible; \}/, 'a long tab row wraps at tablet widths instead of being cut off');
    assert.match(kitCss, /\.ovk-stats dt a \{ color: inherit; text-decoration: none; \}/, 'a stats label that is a link is not underlined');
    // 4.39.1: room.css stands alone (Media's front page loads it without kit.css): the same tokens and numbers strip.
    const tok = (css) => { const at = css.search(/^(:root|:where\(:root\)) \{/m); return at < 0 ? '' : css.slice(css.indexOf('{', at), css.indexOf('}', at) + 1); };
    assert.ok(tok(kitCss).length > 500 && tok(room) === tok(kitCss) && /^:where\(:root\) \{/m.test(room), 'room.css carries kit.css\'s tokens, identical, at zero specificity');
    const strip = (css) => css.split('\n').filter((l) => /^\.ovk-stats?[\s:>-]|^\.ovk-stat--link|^ {4}\.ovk-stats \{ display: grid;/.test(l)).join('\n');
    assert.ok(strip(kitCss).length > 400 && strip(room) === strip(kitCss), 'and the same numbers strip');
}

// ── sc.room: the front door's order, the accent, nothing invented ──
{
    const html = sc.room({
        room: 'surf',
        hero: { title: 'Ride maps', lede: 'L', search: { action: '/search', placeholder: 'Find', hints: ['a', 'b'] }, chips: [1, 2, 3, 4, 5, 6].map((n) => ({ label: `c${n}`, href: `/c${n}` })) },
        proof: [{ value: 1204, label: 'runs', live: true }, { value: 0, label: 'zero' }, { value: 12, label: 'maps', asOf: 'Oct 28' }],
        rails: [{ id: 'now', title: 'Right now', items: [kit.card({ title: 'x' })] }],
        scenes: [{ title: 'Race', text: 't', html: '<div id="stage"></div>' }],
        explore: { title: 'Explore', items: [{ title: 'Ride', href: '/ride' }] },
        dev: { title: 'For developers', samples: [{ label: 'SDK', code: 'x()' }], links: [{ label: 'OpenAPI', href: '/openapi.json' }] },
        faq: { items: [['Q?', 'A.']] },
    });
    assert.ok(html.startsWith('<div class="ov-room sc-room" data-room="surf" style="--room-dark:#00BEF6;--room-light:#0072AB">'), 'the room wears its accent');
    const order = ['sc-room-hero', 'ovk-rail', 'sc-room-scenes', 'Explore', 'For developers', 'Q?'].map((k) => html.indexOf(k));
    assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), `the parts come in order: ${order}`);
    assert.strictEqual((html.match(/<nav class="sc-room-chips"[\s\S]*?<\/nav>/)[0].match(/<a /g) || []).length, 5, 'five chips at most');
    assert.ok(html.includes('data-ov-ticker="1204">1,204</b>'), 'the real number is written; motion.js only counts up to it');
    assert.ok(!html.includes('zero'), 'a 0 is left out');
    assert.ok(html.includes('<em class="sc-room-live">live</em>') && html.includes('<em>Oct 28</em>'), 'every number is live or dated');
    assert.ok(html.includes('data-ov-typed="a|b"'), 'the box types its hints');
    // 12-23 (the owner: a search box is never blank without a word): the first hint stands in the HTML, the site's own
    // words name the box; without hints its placeholder, and without that "Search".
    assert.ok(/<input id="sc-room-q"[^>]* placeholder="a"/.test(html) && html.includes('<label class="sc-sr" for="sc-room-q">Find</label>'), 'the first hint is the placeholder');
    const one = (search) => /<input id="sc-room-q"[^>]* placeholder="([^"]*)"/.exec(sc.room({ room: 'surf', hero: { title: 'x', search } }))[1];
    assert.strictEqual(one({ action: '/s', placeholder: 'Find', hints: [' ', 'b'] }), 'b', 'an empty hint is skipped');
    assert.strictEqual(one({ action: '/s', placeholder: 'Find' }), 'Find');
    assert.strictEqual(one({ action: '/s' }), 'Search');
    assert.ok(kit.find({ action: '/s', label: 'Search pastes' }).includes('placeholder="Search pastes"'), 'kit.find without a placeholder shows its label');
    assert.ok(kit.find({ action: '/s' }).includes('placeholder="Search"'), 'and a search without either says Search');
    assert.ok(kit.find({ action: '/s', placeholder: 'Find a paste', label: 'L' }).includes('placeholder="Find a paste"'), 'its own placeholder wins');
    assert.ok(html.includes('data-ov-reveal'), 'scenes reveal');
    assert.ok(/<p class="sc-room-devlinks">.*OpenAPI.*<\/p><\/section>/.test(html), 'the developer links sit in their section');
    assert.ok(!sc.room({ room: 'nope', hero: { title: 'x' } }).includes('style='), 'an unknown room keeps the theme\'s accent');
    assert.ok(sc.room({ room: 'surf', hero: { title: 'x', start: { href: '/go', label: 'Start surfing' } } }).includes('sc-room-start'), 'one Start when there is no box');
    assert.ok(sc.room({ room: 'surf', hero: { title: 'x' } }).includes('sc-room-motif'), 'the default motif');
    assert.ok(sc.room({ room: 'surf', hero: { title: 'x', motif: '<canvas id="m"></canvas>' } }).includes('<canvas id="m">'), 'a room brings its own motif');
}

// ── The CSS is served and carries the room accent rules; motion.js keeps the server's end state ──
{
    const rcss = fs.readFileSync(path.join(__dirname, '..', 'room.css'), 'utf8');
    const kcss = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
    assert.ok(rcss.includes(':root[data-theme-mode="light"] .ov-room[style*="--room-light"]'), 'light themes take the light accent');
    assert.ok(rcss.includes('.ovk-rail-btn { display: none; }'), 'phones swipe rails');
    assert.ok(!/ovk-card|ovk-rail|ov-room/.test(kcss), 'kit.css stays the controls only: cards, rails and accents are room.css (4.29.1)');
    const dcss = fs.readFileSync(path.join(__dirname, '..', 'kit-data.css'), 'utf8');
    const kweb = fs.readFileSync(path.join(__dirname, '..', 'kit-web.js'), 'utf8');
    assert.ok(!/ovk-chart|ovk-table|ovk-steps|ovk-rank|ovk-drop|ovk-receipt|ovk-meter/.test(kcss), 'kit.css stays the controls: Kit 2 is kit-data.css (4.37.0)');
    assert.ok(['.ovk-chart', '.ovk-table', '.ovk-steps', '.ovk-rank', '.ovk-drop', '.ovk-receipt', '.ovk-meter'].every((c) => dcss.includes(c)), 'kit-data.css carries every Kit 2 piece');
    assert.ok(!/data-ovk-chart|data-ovk-drop/.test(kweb), 'kit-web.js carries no Kit 2 behaviour (kit-data-web.js does)');
    const files = require('../files');
    for (const f of ['kit-data.css', 'kit-data-web.js']) assert.ok(files.isBrowserFile(f), `${f} is served at /shared/`);
    for (const f of ['motion.js', 'rooms.js', 'room.css']) assert.ok(files.isBrowserFile(f), `${f} is served at /shared/`);
    const scss = fs.readFileSync(path.join(__dirname, '..', 'showcase.css'), 'utf8');
    assert.ok(rcss.includes('.sc-room-hero{') && rcss.includes('html.ov-motion [data-ov-reveal]'), 'sc.room()\'s look is in room.css (4.29.2)');
    assert.ok(!scss.includes('.sc-room-hero{'), 'showcase.css, which every product home loads, does not carry the room front door');
    const motion = fs.readFileSync(path.join(__dirname, '..', 'motion.js'), 'utf8');
    assert.ok(/el\.textContent = k < 1 \? .* : text;/.test(motion), 'the ticker ends on the server\'s text');
    assert.ok(motion.includes("m === 'off' ? 'off'") && motion.includes("const still = () => motion() === 'off';"), 'only motion off keeps it still; Calm plays it');
}

console.log('room kit: rooms, card, rail, sc.room and motion ok');
