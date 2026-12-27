'use strict';
// Plan 148 (ring rules, shared-chrome): on 2026-10-10 the owner's phone showed the Tools section's ring icons unpainted
// while scrolling. Software-rastered headless Chrome never showed it; the parts that failed were CSS transforms on the
// SVG's own children (transform-box/transform-origin on the glyph, rotated comet and progress circles, a scaled pulse),
// set off by a thumb's sticky :hover. This walks the same path in a real Chrome with a touch screen: a page of ring
// icons inside links (drawn on the server like a showcase section, and filled later by ov-icons.js), a tap that leaves
// the link hovered, then a finger scroll. While it scrolls and after it, nothing inside a ring carries a CSS transform,
// transform origin or transform animation (only the glyph group's own SVG transform attribute, which places it), the
// hovered icon is not lifted on a coarse pointer, and every ring in view still paints its glyph, in dark and light.
// A mouse at 1280 px still lifts the whole <svg> on hover, so the rule is checked, not just a missing effect.
// Headless paint cannot prove a phone's GPU: after a change to ring icons, still ask the owner to look on the phone.
const serveCss = require('./helpers/serve-css');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const showcase = require('../showcase');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-icons-touch-scroll-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const NAMES = ['tools', 'live', 'media', 'games', 'chat', 'codes', 'community', 'blog', 'network', 'bot'];
const rows = [];
for (let i = 0; i < 36; i++) {
    const name = NAMES[i % NAMES.length];
    // Half drawn on the server (showcase.icon, as Network's Tools section), half filled by ov-icons.js; one busy, one in progress.
    const extra = i === 3 ? ' data-state="busy"' : i === 4 ? ' data-progress=".6"' : '';
    const ring = i % 2 ? `<span class="ov-icon" data-icon="${name}" data-size="40"${extra}></span>` : showcase.icon(`ov:${name}`, 40);
    rows.push(`<a class="row" href="/go/${name}">${ring}<span>${name} ${i + 1}</span></a>`);
}
const PAGE = `<!doctype html><html data-theme-mode="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/shared/showcase.css">
<style>
:root{--bg-primary:#0b1220;--text-primary:#e6edf7;--accent:#3b82f6}
:root[data-theme-mode="light"]{--bg-primary:#f8fafc;--text-primary:#0f172a;--accent:#2563eb}
body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px/1.3 system-ui,sans-serif}
.row{display:flex;align-items:center;gap:12px;min-height:56px;padding:4px 16px;color:inherit;text-decoration:none}
</style>
<body><main id="list">${rows.join('')}</main>
<script src="/shared/ov-icons.js"></script>
<script>document.addEventListener('click', (e) => { if (e.target.closest('a.row')) { e.preventDefault(); window.__taps = (window.__taps || 0) + 1; } });</script>`;

// Network's Tools section as Network draws it (server/home/render.js, tools-families): showcase.features cards, each ring
// in the card's .sc-ic tile. A sticky :hover on a phone must not lift the card or scale the tile that holds the ring.
const TOOLS_PAGE = PAGE.replace(/<main id="list">[\s\S]*?<\/main>/, () => showcase.features({ id: 'tools-families', title: 'Tools that just open',
    items: NAMES.concat(NAMES.slice(0, 2)).map((n, i) => ({ icon: `ov:${n}`, title: `${n} ${i + 1}`, text: `${i + 1} tools`, href: `/go/${n}` })) })).replace("closest('a.row')", "closest('a.row, a.sc-card')");

// Every other showcase link that holds a ring, as a home page draws them: the hero's orbit (the ring is the node's
// first child), the related sites (.sc-net, an app icon holding a ring) and the next steps (.sc-next-main). A sticky
// :hover on a phone must not move the link or anything between it and the ring, as for the Tools card.
const SECTIONS_PAGE = PAGE.replace(/<main id="list">[\s\S]*?<\/main>/, () => [
    showcase.hero({ title: 'Rings', lede: 'Every link that holds a ring', orbit: { label: 'Places', center: { title: 'OpenVibe' },
        inner: ['live', 'chat', 'media'].map((n) => ({ icon: `ov:${n}`, label: n, href: `/go/${n}` })) } }),
    showcase.network({ service: 'live', items: [{ to: 'media', href: '/go/media', what: 'Watch' }, { to: 'chat', href: '/go/chat', what: 'Talk' }] }),
    showcase.nextSteps({ items: [{ to: 'chat', what: 'Say hi', href: '/go/chat' }, { to: 'games', what: 'Play', href: '/go/games' }] }),
].join('\n')).replace("closest('a.row')", "closest('a')");
const RING_LINKS = "[...document.querySelectorAll('a')].filter((a) => a.querySelector('.ov-icon > svg'))";
// From a ring up to its link: each element's transform, scale, translate and rotate.
const CHAIN = `((i) => { const a = ${RING_LINKS}[i], out = [];
    for (let e = a.querySelector('.ov-icon'); e; e = e.parentElement) { const c = getComputedStyle(e); out.push([e.tagName + '.' + String(e.className).split(' ')[0], c.transform, c.scale, c.translate, c.rotate].join(' ')); if (e === a) break; }
    return out; })`;
// The middle of link i's ring, brought into view; `hit` is whether a tap there lands on that link.
const RING_AT = `((i) => { const a = ${RING_LINKS}[i], ring = a.querySelector('.ov-icon'); ring.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = ring.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2), e = document.elementFromPoint(x, y);
    return { x, y, hit: !!e && a.contains(e), kind: a.className.split(' ')[0] || a.parentElement.parentElement.className }; })`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/shared/ov-icons.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-icons.js'))); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(u === '/tools' ? TOOLS_PAGE : u === '/sections' ? SECTIONS_PAGE : PAGE);
});
// A hover's transitions run to their end, so what is read is where the hover leaves things (no waiting on a clock).
const SETTLE = 'document.getAnimations().filter((a) => a instanceof CSSTransition).forEach((a) => a.finish()), true';
// The second card, its tile and its ring, and the first card's ring at rest beside it.
const CARD = `(() => { const c = document.querySelectorAll('a.sc-card'), cs = (e) => getComputedStyle(e);
    return { hovered: c[1].matches(':hover'), card: cs(c[1]).transform, tile: cs(c[1].querySelector('.sc-ic')).scale, lit: [cs(c[1]).filter, cs(c[1].querySelector('.sc-ic')).filter], ring: cs(c[1].querySelector('.ov-icon > svg')).transform, rest: cs(c[0].querySelector('.ov-icon > svg')).transform }; })()`;

// Everything inside every ring: a CSS transform, a moved origin or a transform animation is a fault. The glyph group's
// own transform="translate() scale()" attribute is how ov-icons.svg() places the glyph, so the computed transform of an
// element may only be what its attribute says.
const INSIDE = `(() => {
    const bad = [];
    const near = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
    const nums = (t) => (t === 'none' ? [1, 0, 0, 1, 0, 0] : (t.match(/-?[\\d.]+(e-?\\d+)?/g) || []).map(Number));
    const rings = [...document.querySelectorAll('.ov-icon > svg')];
    for (const svg of rings) {
        const name = svg.parentElement.getAttribute('data-icon');
        for (const el of svg.querySelectorAll('*')) {
            const cs = getComputedStyle(el);
            const list = el.transform && el.transform.baseVal;
            const m = list && list.numberOfItems ? list.consolidate().matrix : null;
            const want = m ? [m.a, m.b, m.c, m.d, m.e, m.f] : [1, 0, 0, 1, 0, 0];
            const tag = name + ' ' + el.tagName + (el.getAttribute('class') ? '.' + el.getAttribute('class').replace(/ /g, '.') : '');
            if (!near(nums(cs.transform), want)) bad.push(tag + ' transform ' + cs.transform);
            if (cs.rotate !== 'none' || cs.scale !== 'none' || cs.translate !== 'none') bad.push(tag + ' ' + [cs.rotate, cs.scale, cs.translate].join('/'));
            if (cs.transformOrigin !== '0px 0px') bad.push(tag + ' transform-origin ' + cs.transformOrigin);
        }
    }
    for (const a of document.getAnimations()) {
        const t = a.effect && a.effect.target;
        if (!t || !t.closest || !t.closest('.ov-icon svg') || t.tagName.toLowerCase() === 'svg') continue;
        const props = a.effect.getKeyframes().flatMap((k) => Object.keys(k));
        if (props.some((p) => /^(transform|rotate|scale|translate|transformOrigin|transformBox)$/.test(p))) bad.push(t.tagName + ' animates ' + props.join(','));
    }
    return { rings: rings.length, busy: document.querySelectorAll('.ov-icon[data-state=busy] .ovi-comet').length, bad };
})()`;

// Painted: each ring in view, shot with its glyph and again with every glyph hidden, must differ where the glyph is.
// With `must`, the ring under that point (the hovered one) has to be among them.
async function painted(p, label, must, min = 8) {
    const boxes = await p.evaluate(`[...document.querySelectorAll('.ov-icon > svg')].map((s) => s.getBoundingClientRect()).filter((b) => b.top >= 0 && b.bottom <= innerHeight).map((b) => [b.left, b.top, b.width, b.height].map(Math.round))`);
    assert.ok(boxes.length >= min, `${label}: rings in view (${boxes.length})`);
    if (must) assert.ok(boxes.some(([l, t, w, hh]) => must.x >= l && must.x <= l + w && must.y >= t && must.y <= t + hh), `${label}: the hovered ring is in view`);
    const shot = async () => (await p.send('Page.captureScreenshot', { format: 'png' })).data;
    // Two still pictures: the busy comet held where it is, so only the glyph differs between them.
    await p.evaluate('document.getAnimations().forEach((a) => a.pause()), true');
    const withGlyph = await shot();
    await p.evaluate("document.querySelectorAll('.ov-icon .ovi-glyph').forEach((g) => g.style.setProperty('visibility', 'hidden')), true");
    const without = await shot();
    await p.evaluate("document.querySelectorAll('.ov-icon .ovi-glyph').forEach((g) => g.style.removeProperty('visibility')), document.getAnimations().forEach((a) => a.play()), true");
    const ink = await p.evaluate(`(async () => {
        const load = async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return x; };
        const a = await load(${JSON.stringify(withGlyph)}), b = await load(${JSON.stringify(without)});
        return ${JSON.stringify(boxes)}.map(([l, t, w, hh]) => { const pa = a.getImageData(l, t, w, hh).data, pb = b.getImageData(l, t, w, hh).data; let n = 0;
            for (let k = 0; k < pa.length; k += 4) if (Math.abs(pa[k] - pb[k]) + Math.abs(pa[k + 1] - pb[k + 1]) + Math.abs(pa[k + 2] - pb[k + 2]) > 60) n++;
            return n; });
    })()`);
    if (process.env.OV_ICON_INK) console.log(label, ink.join(','));
    assert.deepEqual(ink.map((n, i) => [i, n]).filter(([, n]) => n < 40), [], `${label}: every ring in view paints its glyph (pixels per ring: ${ink.join(',')})`);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-icons-touch-'));
    // Headless Chrome has no hovering pointer of its own: give it a desktop's mouse, so the phone below is coarse and
    // unable to hover only because its touch screen says so (as a real phone), and the desktop can hover.
    const browser = await h.launch({ tmpDir, args: ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] });
    // No guessed sleeps (test/fixed-waits.test.js): the page's own frames pace the finger, and each step waits for what it needs.
    const frame = (p) => p.evaluate('new Promise((r) => requestAnimationFrame(() => r(true)))');
    // The tap's highlight has faded (it is not the icon) once two pictures of the tapped row, a frame apart, are the same.
    const still = async (p, label) => {
        const clip = await p.evaluate("(() => { const r = document.querySelectorAll('a.row')[2].getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, scale: 1 }; })()");
        const shot = async () => (await p.send('Page.captureScreenshot', { format: 'png', clip })).data;
        let last = await shot();
        await h.eventually(async () => { await frame(p); const now = await shot(); const same = now === last; last = now; assert.ok(same, `${label}: the tapped row is still`); }, { timeout: 5000 });
    };
    // The finger's fling has ended once the page holds still for a few frames, well down the list.
    const scrolled = (p, label) => h.eventually(async () => {
        const [y0, y1] = await p.evaluate('(async () => { const y = scrollY; for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r)); return [y, scrollY]; })()');
        assert.ok(y1 > 300 && y1 === y0, `${label}: the finger scrolled the page and it came to rest (${y0} then ${y1})`);
    }, { timeout: 5000 });
    try {
        // A phone: openPage turns on touch emulation below 700 px, so the only pointer is a coarse one that cannot hover.
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.deepEqual(await p.evaluate("[matchMedia('(pointer: coarse)').matches, matchMedia('(hover: hover)').matches]"), [true, false], 'a touch screen that cannot hover'));
        await h.eventually(async () => assert.equal(await p.evaluate("document.querySelectorAll('.ov-icon > svg .ovi-glyph').length"), 36, 'every ring has its glyph (server drawn and filled later)'));
        const at = await p.evaluate("(() => { const r = document.querySelectorAll('a.row')[2].getBoundingClientRect(); return { x: Math.round(r.left + 36), y: Math.round(r.top + r.height / 2) }; })()");

        for (const mode of ['dark', 'light']) {
            await p.evaluate(`document.documentElement.setAttribute('data-theme-mode', '${mode}'), scrollTo(0, 0), true`);
            await h.eventually(async () => { await frame(p); assert.deepEqual(await p.evaluate("[scrollY, document.documentElement.getAttribute('data-theme-mode')]"), [0, mode], `${mode}: back at the top`); });
            // A thumb taps a link: Chrome leaves it :hover after the tap, as a phone does (the sticky hover). Each pass counts
            // its own tap: the light pass's link is still hovered from the dark one, so only the count shows its tap landed.
            const taps = await p.evaluate('window.__taps || 0');
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await h.eventually(async () => assert.equal(await p.evaluate("!!document.querySelectorAll('a.row')[2].matches(':hover')"), true, `${mode}: the tapped link stays hovered`));
            await h.eventually(async () => assert.ok(await p.evaluate(`(window.__taps || 0) > ${taps}`), `${mode}: the tap reached the link`));
            const lift = await p.evaluate("getComputedStyle(document.querySelectorAll('a.row')[2].querySelector('.ov-icon > svg')).transform");
            assert.equal(lift, 'none', `${mode}: a sticky hover does not lift the icon on a coarse pointer`);
            let r = await p.evaluate(INSIDE);
            assert.equal(r.rings, 36);
            assert.ok(r.busy >= 1, 'a busy ring shows its comet');
            assert.deepEqual(r.bad, [], `${mode}, after the tap: nothing inside a ring is transformed`);
            await still(p, mode);
            await h.eventually(async () => assert.equal(await p.evaluate("document.querySelectorAll('a.row')[2].matches(':hover')"), true, `${mode}: still hovered`));
            await painted(p, `${mode}, the tapped ring under its sticky hover`, at);
            // A finger scrolls the list from on top of a ring, checked part way and at its end.
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: 700 }] });
            for (let i = 1; i <= 16; i++) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: Math.round(700 - 560 * i / 16) }] });
                await frame(p);
                if (i === 8) assert.deepEqual((await p.evaluate(INSIDE)).bad, [], `${mode}, while scrolling: nothing inside a ring is transformed`);
            }
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await scrolled(p, mode);
            r = await p.evaluate(INSIDE);
            assert.deepEqual(r.bad, [], `${mode}, after scrolling: nothing inside a ring is transformed`);
            await painted(p, `${mode}, after the sticky hover and the scroll`);
        }

        // Network's Tools section on the phone: a thumb taps a card, which stays :hover; the card, its tile and its ring
        // stay where they are at rest, nothing inside the ring moves, and every ring in view still paints its glyph.
        await p.goto(`${base}/tools`, { maxMs: 6000 });
        await h.eventually(async () => assert.equal(await p.evaluate("document.querySelectorAll('a.sc-card .sc-ic .ov-icon > svg .ovi-glyph').length"), 12, 'every Tools card has its ring'));
        const card = await p.evaluate("(() => { const r = document.querySelectorAll('a.sc-card')[1].querySelector('.sc-ic').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
        const tapsBefore = await p.evaluate('window.__taps || 0');
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [card] });
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await h.eventually(async () => assert.equal(await p.evaluate("document.querySelectorAll('a.sc-card')[1].matches(':hover')"), true, 'Tools: the tapped card stays hovered'));
        await h.eventually(async () => assert.ok(await p.evaluate(`(window.__taps || 0) > ${tapsBefore}`), 'Tools: the tap reached the card'));
        await p.evaluate(SETTLE);
        const look = await p.evaluate(CARD);
        assert.deepEqual([look.hovered, look.card, look.tile, look.ring], [true, 'none', 'none', look.rest], 'Tools: a sticky hover neither lifts the card nor scales its tile or ring on a coarse pointer');
        assert.deepEqual((await p.evaluate(INSIDE)).bad, [], 'Tools, after the tap: nothing inside a ring is transformed');
        await painted(p, 'Tools, the tapped card under its sticky hover', card, 4);

        // Every other showcase link that holds a ring: tap each where its ring is; under the sticky hover nothing from
        // the link down to the ring has moved from where it rests (the orbit held still, so only the hover can differ).
        await p.goto(`${base}/sections`, { maxMs: 6000 });
        await h.eventually(async () => assert.equal(await p.evaluate(`${RING_LINKS}.every((a) => a.querySelector('.ovi-glyph'))`), true, 'sections: every ring drawn'));
        await p.evaluate('document.getAnimations().forEach((a) => a.pause()), true');
        const tappedKinds = [];
        for (let i = 0, n = await p.evaluate(`${RING_LINKS}.length`); i < n; i++) {
            const pt = await p.evaluate(`${RING_AT}(${i})`);
            if (!pt.hit) continue;
            await p.evaluate(SETTLE);
            const rest = await p.evaluate(`${CHAIN}(${i})`);
            const before = await p.evaluate('window.__taps || 0');
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await h.eventually(async () => assert.equal(await p.evaluate(`${RING_LINKS}[${i}].matches(':hover') && (window.__taps || 0) > ${before}`), true, `${pt.kind}: the tap landed and the link stays hovered`));
            await p.evaluate(SETTLE);
            assert.deepEqual(await p.evaluate(`${CHAIN}(${i})`), rest, `${pt.kind}: a sticky hover on a coarse pointer moves neither the link nor its ring`);
            tappedKinds.push(pt.kind);
        }
        assert.deepEqual([...new Set(tappedKinds)].sort(), ['sc-net', 'sc-next-main', 'sc-orb-node'], 'sections: the orbit, the related sites and the next steps were each tapped');
        assert.deepEqual((await p.evaluate(INSIDE)).bad, [], 'sections, after the taps: nothing inside a ring is transformed');
        await p.close();

        // A mouse on a desktop still lifts the whole <svg> on hover, and still nothing inside it moves.
        const d = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await d.goto(`${base}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.equal(await d.evaluate("matchMedia('(hover: hover)').matches && document.querySelectorAll('.ov-icon > svg .ovi-glyph').length === 36"), true, 'a desktop with a mouse, every ring drawn'));
        const m = await d.evaluate("(() => { const r = document.querySelectorAll('a.row')[2].querySelector('.ov-icon').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: m.x, y: m.y });
        await h.eventually(async () => assert.match(await d.evaluate("getComputedStyle(document.querySelectorAll('a.row')[2].querySelector('.ov-icon > svg')).transform"), /^matrix\(1\.0[1-6]/, 'a mouse hover lifts the whole icon'), { timeout: 3000 });
        assert.deepEqual((await d.evaluate(INSIDE)).bad, [], 'a mouse hover moves nothing inside the ring');
        // The Tools section with a mouse: hover lights the card and its tile (PR #1253: no hover moves or scales a control
        // or the drawing in it), so the phone check above is real: a hover shows, and nothing moves.
        await d.goto(`${base}/tools`, { maxMs: 6000 });
        await h.eventually(async () => assert.equal(await d.evaluate("document.querySelectorAll('a.sc-card .sc-ic .ov-icon > svg .ovi-glyph').length"), 12, 'desktop Tools: every card has its ring'));
        const dc = await d.evaluate("(() => { const r = document.querySelectorAll('a.sc-card')[1].querySelector('.sc-ic').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dc.x, y: dc.y });
        await h.eventually(async () => assert.equal(await d.evaluate("document.querySelectorAll('a.sc-card')[1].matches(':hover')"), true, 'desktop Tools: the card is hovered'));
        await d.evaluate(SETTLE);
        const dl = await d.evaluate(CARD);
        assert.deepEqual([dl.card, dl.tile, dl.lit], ['none', 'none', ['brightness(1.08)', 'brightness(1.08)']], 'desktop Tools: a mouse hover lights the card and its tile and moves neither');
        assert.deepEqual((await d.evaluate(INSIDE)).bad, [], 'desktop Tools: a mouse hover moves nothing inside the ring');
        // The other ring links with a mouse: hover lights them (PR #1253: it no longer moves or scales them), so the phone's
        // taps above check a real effect: a hover shows, and nothing moves.
        await d.goto(`${base}/sections`, { maxMs: 6000 });
        await h.eventually(async () => assert.equal(await d.evaluate(`${RING_LINKS}.every((a) => a.querySelector('.ovi-glyph'))`), true, 'desktop sections: every ring drawn'));
        await d.evaluate('document.getAnimations().forEach((a) => a.pause()), true');
        const moved = {};
        for (let i = 0, n = await d.evaluate(`${RING_LINKS}.length`); i < n; i++) {
            const pt = await d.evaluate(`${RING_AT}(${i})`);
            if (!pt.hit || moved[pt.kind]) continue;
            await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
            await h.eventually(async () => assert.equal(await d.evaluate(`${RING_LINKS}[${i}].matches(':hover')`), true, `desktop ${pt.kind}: hovered`));
            await d.evaluate(SETTLE);
            const chain = await d.evaluate(`${CHAIN}(${i})`);
            const lit = await d.evaluate(`((i) => { const a = ${RING_LINKS}[i]; return getComputedStyle(a.classList.contains('sc-orb-node') ? a.querySelector('.sc-orb-face > *') : a).filter; })(${i})`);
            moved[pt.kind] = [pt.kind === 'sc-orb-node' ? chain[0].split(' ').slice(1, 7).join(' ') : chain[chain.length - 1].split(' ').slice(1, 7).join(' '), lit];
        }
        const lightOnly = ['none none none none', 'brightness(1.08)'];
        assert.deepEqual(moved, { 'sc-orb-node': lightOnly, 'sc-net': lightOnly, 'sc-next-main': lightOnly },
            'desktop: a mouse hover lights the orbit ring, the related site and the next step, and moves none of them');
        assert.deepEqual((await d.evaluate(INSIDE)).bad, [], 'desktop sections: a mouse hover moves nothing inside the ring');
        await d.close();
        console.log('ov-icons-touch-scroll-chrome: a coarse pointer, sticky hover and a finger scroll leave no transform inside a ring and every ring painted, dark and light; a tapped Tools card, orbit node, related site or next step does not move; a mouse still lifts the whole icon and lights those links');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
