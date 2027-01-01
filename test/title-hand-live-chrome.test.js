'use strict';
// A title made by hand comes alive on its post's own page (title-hand.js live, devblog.css), in a real headless Chrome
// with devblog.css alone, for every scene:
//   • full motion: the pen strokes start unwritten and the cut-outs unlanded; only transform, opacity and
//     stroke-dashoffset move; nothing moves under (or carrying) a displacement or chalk filter; all of it ends by 1.6 s;
//     the red pen starts only after everything else is done;
//   • once it has ended nothing moves, and what is left is exactly the still picture a card or a banner shows (same DOM);
//   • Calm and a device asking for less motion play it too (it ends; only Off stops motion: motion-setting.test.js);
//     Off moves nothing and draws the title finished;
//   • a card never comes alive; nothing scrolls sideways at 390 or 1280 px, dark or light.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('title-hand-live-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const H = require('../title-hand');
const D = require('../devblog');
const ROOT = path.join(__dirname, '..');

const LINE = 'Clips stay in order: 4 of 4, “really”';
const posts = Object.entries(H.SCENES).map(([scene, sc]) => ({ title: `${scene}: ${LINE}`, url: `/p/${scene}`, image: sc.picture ? '/pic.svg' : '',
    art: { scene, words: Object.fromEntries(Object.entries(sc.slots).map(([k, v]) => [k, k === 'doodle' ? 'chart' : k === 'items' ? 'Clips=GONE|Faster replays' : LINE.slice(0, v.max)])) } }));
// The gold plate that stays, crown on (#1122): no red pen across it, and it ends as its still picture too.
{ const r = posts.find((p) => p.art.scene === 'ransom'), { struck, ...words } = r.art.words; posts.push({ ...r, title: `ransom gold: ${LINE}`, url: '/p/ransom-gold', art: { scene: 'ransom', words: { ...words, gold: 'Supreme being' } } }); }
const tpl = (id, html) => `<template id="${id}">${html}</template>`;
const doc = (mode, motion) => `<!doctype html><html lang="en" data-theme-mode="${mode}"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/devblog.css"></head>
<body style="margin:0;background:${mode === 'light' ? '#f6f6f8' : '#0b0c10'};font:16px system-ui"><main id="mount"></main>
${posts.map((p, i) => tpl(`live${i}`, D.postHead(p)) + tpl(`still${i}`, H.art({ scene: p.art.scene, words: p.art.words, title: p.title, image: p.image, label: p.title, decorative: true })) + tpl(`card${i}`, `<ul class="ovdb-grid">${D.card(p)}</ul>`)).join('\n')}
</body></html>`;
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="#203040"/></svg>';

// Mount one post's head (its animations start now), read it at once, then, with `wait`, again once they have all ended.
const PROBE = (i, wait) => `(async () => {
    const mount = document.getElementById('mount'), cs = (el, p) => getComputedStyle(el)[p];
    mount.innerHTML = document.getElementById('live${i}').innerHTML;
    const svg = mount.querySelector('svg.ovth'), head = mount.querySelector('.ovdb-head-art');
    const moving = () => document.getAnimations().filter((a) => a.effect && a.effect.target && svg.contains(a.effect.target));
    const props = (a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k)).filter((x) => !['offset', 'computedOffset', 'easing', 'composite'].includes(x));
    const red = (el) => /^#(d3271b|b3170f|e8261a)$/i.test((el.closest('[stroke]') || el).getAttribute('stroke') || '');
    const heavy = (el) => /(mk|tn|ch)\\)$/.test(el.getAttribute('filter') || '');
    const all = moving(), shift = all.filter((a) => props(a).some((p) => p !== 'opacity'));
    const timing = (a) => a.effect.getComputedTiming();
    const start = {
        live: svg.classList.contains('ovth-live'), count: all.length, head: head.getAnimations().length, sw: svg.scrollWidth,
        props: [...new Set(all.flatMap(props))].sort(), end: Math.max(0, ...all.map((a) => timing(a).endTime)),
        writes: svg.querySelectorAll('.ovth-w').length, lands: svg.querySelectorAll('.ovth-in').length,
        unwritten: [...svg.querySelectorAll('.ovth-w')].filter((p) => parseFloat(cs(p, 'strokeDashoffset')) > 1).length,
        unlanded: [...svg.querySelectorAll('.ovth-in')].filter((g) => cs(g, 'opacity') === '0').length,
        heavy: shift.filter((a) => { let e = a.effect.target; for (; e && e !== svg; e = e.parentElement) if (heavy(e)) return true; return [...a.effect.target.querySelectorAll('[filter]')].some(heavy); }).length,
        redFirst: Math.min(Infinity, ...shift.filter((a) => red(a.effect.target)).map((a) => timing(a).delay)),
        restLast: Math.max(0, ...shift.filter((a) => !red(a.effect.target)).map((a) => timing(a).endTime)),
        stillShown: [...svg.querySelectorAll('.ovth-sw')].filter((e) => cs(e, 'opacity') !== '0').length,
        copyShown: [...svg.querySelectorAll('.ovth-mv')].filter((e) => cs(e, 'opacity') !== '0').length,
        swaps: svg.querySelectorAll('.ovth-sw').length,
    };
    if (!${wait}) return JSON.stringify({ start });
    // Its end is waited for, not a time on the clock: every animation it started has finished (in its own time, so a slow
    // machine's late first frame does not count; that it ends by 1.6 s is the 'end' above), then a frame is drawn.
    await Promise.race([Promise.all(all.map((a) => a.finished.catch(() => {}))), new Promise((ok) => setTimeout(ok, 20000))]);
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const plain = svg.cloneNode(true);
    plain.querySelectorAll('.ovth-mv').forEach((e) => e.remove());
    plain.querySelectorAll('.ovth-in').forEach((e) => e.replaceWith(...e.childNodes));
    plain.querySelectorAll('.ovth-sw').forEach((e) => { e.removeAttribute('class'); e.removeAttribute('style'); });
    plain.classList.remove('ovth-live');
    const still = document.createElement('div'); still.innerHTML = document.getElementById('still${i}').innerHTML;
    const done = {
        count: moving().length,
        stillHidden: [...svg.querySelectorAll('.ovth-sw')].filter((e) => cs(e, 'opacity') !== '1').length,
        copyShown: [...svg.querySelectorAll('.ovth-mv')].filter((e) => cs(e, 'opacity') !== '0').length,
        moved: [...svg.querySelectorAll('.ovth-in')].filter((g) => cs(g, 'transform') !== 'none' || cs(g, 'opacity') !== '1').length,
        same: plain.outerHTML === still.firstElementChild.outerHTML,
    };
    return JSON.stringify({ start, done });
})()`;
const CARD = (i) => `(() => { const m = document.getElementById('mount'); m.innerHTML = document.getElementById('card${i}').innerHTML;
    const svg = m.querySelector('svg'); return JSON.stringify({ live: !!m.querySelector('.ovth-live'), count: document.getAnimations().filter((a) => svg.contains(a.effect.target)).length }); })()`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/(dark|light)\/(full|reduced|off|auto)$/.exec(u.pathname);
    if (m) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(doc(m[1], m[2] === 'auto' ? '' : m[2])); }
    if (u.pathname === '/shared/devblog.css') { res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, 'devblog.css'))); }
    if (u.pathname === '/pic.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(PIC); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-title-live-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        const ctx = await browser.newContext();
        const open = async (width, mode, motion, reduce) => {
            const page = await h.openPage(browser, ctx, { width, height: 900 });
            if (reduce) await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await page.goto(`${base}/${mode}/${motion}`, { maxMs: 10000 });
            return page;
        };
        for (const [width, mode] of [[390, 'dark'], [1280, 'light']]) {
            const page = await open(width, mode, 'full');
            for (let i = 0; i < posts.length; i++) {
                const { start: s, done } = JSON.parse(await page.evaluate(PROBE(i, true), 30000));
                const at = `${posts[i].art.scene} at ${width}px (${mode})`;
                assert.ok(s.live && s.count > 20, `${at}: it comes alive (${s.count} moving)`);
                assert.deepEqual(s.props.filter((p) => !['opacity', 'transform', 'strokeDashoffset'].includes(p)), [], `${at}: only transform, opacity and stroke-dashoffset move (${s.props})`);
                assert.ok(s.end > 1200 && s.end <= 1601, `${at}: done within 1.6 s (${s.end} ms)`);
                assert.ok(s.writes > 10 && s.unwritten > s.writes * 0.9, `${at}: the pen starts with nothing written (${s.unwritten}/${s.writes})`);
                assert.equal(s.heavy, 0, `${at}: nothing moves under a displacement or chalk filter`);
                assert.equal(s.stillShown, 0, `${at}: the finished copy waits hidden (${s.stillShown}/${s.swaps})`);
                assert.equal(s.copyShown, s.swaps, `${at}: the moving copy draws meanwhile`);
                if (s.redFirst != null) assert.ok(s.redFirst >= s.restLast - 1, `${at}: the red pen comes last (${s.redFirst} ms after ${s.restLast} ms)`);
                if (['ransom', 'stickers'].includes(posts[i].art.scene)) assert.ok(s.lands > 4 && s.unlanded === s.lands, `${at}: the pieces have not landed yet (${s.unlanded}/${s.lands})`);
                assert.ok(s.sw <= width, `${at}: the title fits (${s.sw})`);
                assert.deepEqual(done, { count: 0, stillHidden: 0, copyShown: 0, moved: 0, same: true }, `${at}: once it has ended it stands still, as the still picture`);
                if (['homework', 'ransom'].includes(posts[i].art.scene)) assert.ok(s.redFirst != null, `${at}: it has a red pen`);
            }
            assert.ok(JSON.parse(await page.evaluate('JSON.stringify(document.documentElement.scrollWidth)')) <= width, `${width}px: nothing scrolls sideways`);
            for (let i = 0; i < posts.length; i++) assert.deepEqual(JSON.parse(await page.evaluate(CARD(i))), { live: false, count: 0 }, `${posts[i].art.scene}: a card never comes alive`);
            await page.close();
        }
        // Calm and a device asking for less: the same title comes alive (the end state is the one proven above, same CSS).
        for (const [motion, reduce] of [['reduced', false], ['auto', true]]) {
            const page = await open(390, 'dark', motion, reduce);
            for (let i = 0; i < posts.length; i++) {
                const { start: s } = JSON.parse(await page.evaluate(PROBE(i, false)));
                const at = `${posts[i].art.scene} with motion ${motion}${reduce ? ' (the device asks for less)' : ''}`;
                assert.ok(s.live && s.count > 20 && s.head === 1, `${at}: it still comes alive (${s.count} moving), the art fades in`);
                assert.ok(s.writes > 10 && s.unwritten > s.writes * 0.9 && s.stillShown === 0, `${at}: the pen starts with nothing written (${s.unwritten}/${s.writes})`);
                assert.ok(s.end > 1200 && s.end <= 1601, `${at}: done within 1.6 s (${s.end} ms)`);
            }
            await page.close();
        }
        {
            const page = await open(390, 'dark', 'off', false);
            for (let i = 0; i < posts.length; i++) {
                const { start: s } = JSON.parse(await page.evaluate(PROBE(i, false)));
                const at = `${posts[i].art.scene} with motion off`;
                assert.equal(s.count, 0, `${at}: nothing in the title moves`);
                assert.equal(s.head, 0, `${at}: the art stands still`);
                assert.deepEqual([s.stillShown, s.copyShown, s.unwritten, s.unlanded], [s.swaps, 0, 0, 0], `${at}: the title is drawn finished`);
            }
            await page.close();
        }
        console.log(`title-hand-live-chrome: ${posts.length} scenes come alive within 1.6 s and end as their still picture, under Calm and a calm device too; Off draws them finished; cards stay still`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
