'use strict';
const serveCss = require('./helpers/serve-css');
// Who wrote a picture's description (plan 115: Community showed an AI description that was wrong as the poster's own
// words). In a real headless Chrome, the Feed's post (OpenVibeHome.wallTop's composer, the real ov-composer.js) sends
// alt_source with each picture to the Frame's /posts, which hands the body on to Community as it is:
//   - words the poster wrote: 'person';
//   - a picture left empty that AI describes as it posts: 'ai';
//   - AI's description (✨) that the poster then changed: 'person';
//   - no description at all (AI refused): no alt_source.
// OpenVibeComposer.altSource is the rule, read as a post sends it (one line, at most 300 characters).
//   node test/feed-post-alt-source-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-post-alt-source-chrome: skipped'); process.exit(0); }
const root = path.join(__dirname, '..');

// Caption it's answers in turn: the ✨ tap on the third picture, then the second and fourth as the post goes.
const CAPTIONS = [{ alt: 'A red box' }, { alt: 'A blue   square on white' }, null];
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="top"></div><script>
    window.__calls = []; let captions = 0;
    const CAPTIONS = ${JSON.stringify(CAPTIONS)};
    const J = (b, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => b });
    window.fetch = (u, o) => {
        const s = String(u); window.__calls.push({ u: s, body: o && o.body });
        if (s === 'https://openvibe.network/api/frame/caption') { const c = CAPTIONS[captions++]; return c ? J(c) : J({ error: 'Your free AI allowance for today is used up' }, 402); }
        if (s === 'https://openvibe.network/api/frame/attachments') return J({ attachment: { media_id: 'med_01ABCDEFGHJKMNPQRSTVWXYZ' + window.__calls.filter((c) => c.u === s).length } }, 201);
        if (s === 'https://openvibe.network/api/frame/posts') return J({ id: 7 }, 201);
        return J({}, 404);
    };
    </script><script src="/ov-composer.js"></script><script src="/ov-home.js"></script><script>
    OpenVibeHome.wallTop(document.getElementById('top'), { user: { username: 'ada', display_name: 'Ada' }, token: 'tok', pulseReady: Promise.resolve({}) });
    </script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-home.js' || u === '/ov-composer.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(u === '/' ? 200 : 404, { 'Content-Type': 'text/html' });
    res.end(u === '/' ? page : '');
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-alt-source-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        const until = async (expr, tries = 160) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await until(`!!document.querySelector('#ovh-feed-composer textarea')`), 'the Feed\'s composer');
        // The rule on its own (OpenVibeComposer.altSource).
        const rule = (w, ai) => p.evaluate(`OpenVibeComposer.altSource(${JSON.stringify(w)}, ${JSON.stringify(ai)})`);
        assert.strictEqual(await rule('A red box', ['A red box']), 'ai');
        assert.strictEqual(await rule(' A  red box ', 'A red box'), 'ai', 'spaces do not make it the person\'s');
        assert.strictEqual(await rule('A red box, my cat', ['A red box']), 'person', 'changed is theirs');
        assert.strictEqual(await rule('My cat', []), 'person');
        assert.strictEqual(await rule('A dog', ['A cat', 'A dog']), 'ai', 'any of the picture\'s taps');
        assert.strictEqual(await rule('x'.repeat(300), ['x'.repeat(320)]), 'ai', 'cut to 300 as it is sent');
        assert.strictEqual(await rule('  ', ['A red box']), '', 'no description, no source');
        await p.evaluate(`(async () => {
            const dt = new DataTransfer();
            for (const name of ['mine.png', 'empty.png', 'changed.png', 'refused.png']) {
                const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30);
                dt.items.add(new File([await new Promise((ok) => c.toBlob(ok, 'image/png'))], name, { type: 'image/png' }));
            }
            const input = document.querySelector('#ovh-feed-composer input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
        })(), true`);
        assert.ok(await until(`document.querySelectorAll('#ovh-feed-composer .ovc-image input').length === 4`), 'four pictures, each with its description');
        const field = (i) => `document.querySelectorAll('#ovh-feed-composer .ovc-image input')[${i}]`;
        const type = (i, v) => p.evaluate(`(() => { const a = ${field(i)}; a.value = ${JSON.stringify(v)}; a.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        await type(0, 'My cat asleep');
        // ✨ on the third: AI's words fill its field, and the poster changes them.
        await p.evaluate(`document.querySelectorAll('#ovh-feed-composer .ovc-image [data-ovc-caption]')[2].click(), true`);
        assert.ok(await until(`${field(2)}.value === 'A red box' && ${field(2)}.isConnected`), 'Caption it fills the empty field, which stays in the chip to be changed');
        await type(2, 'A red box with my cat in it');
        await p.evaluate(`document.querySelector('#ovh-feed-composer .ovt-send').click(), true`);
        assert.ok(await until(`window.__calls.some((c) => c.u === 'https://openvibe.network/api/frame/posts')`), `it posts: ${await p.evaluate(`document.querySelector('#ovh-feed-composer .ovc-note').textContent`)}`);
        const body = JSON.parse(await p.evaluate(`window.__calls.find((c) => c.u === 'https://openvibe.network/api/frame/posts').body`));
        assert.deepStrictEqual(body.pictures.map((x) => ({ alt: x.alt, alt_source: x.alt_source })), [
            { alt: 'My cat asleep', alt_source: 'person' },
            { alt: 'A blue   square on white', alt_source: 'ai' },
            { alt: 'A red box with my cat in it', alt_source: 'person' },
            { alt: '', alt_source: undefined },
        ], 'each picture says who wrote its description');
        assert.ok(!('alt_source' in body.pictures[3]), 'no description: no source at all');
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'no sideways scroll');
        // A phone photo, longer than 2560 px: the composer swaps in a smaller copy (the post preset's resize) before the
        // post, and the Feed's description must follow the picture: the one the poster wrote, and the one ✨ wrote.
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await until(`!!document.querySelector('#ovh-feed-composer textarea')`), 'the Feed\'s composer, again');
        await p.evaluate(`(async () => {
            const dt = new DataTransfer(); window.__orig = [];
            for (const name of ['big-mine.png', 'big-tapped.png']) {
                const c = document.createElement('canvas'); c.width = 2600; c.height = 60; const x = c.getContext('2d');
                const d = x.createImageData(2600, 60); for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 256) | 0;
                x.putImageData(d, 0, 0);
                const f = new File([await new Promise((ok) => c.toBlob(ok, 'image/png'))], name, { type: 'image/png' });
                window.__orig.push(f); dt.items.add(f);
            }
            const input = document.querySelector('#ovh-feed-composer input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
        })(), true`);
        assert.ok(await until(`(() => { const l = document.getElementById('ovh-feed-composer').__ovc.files(); return l.length === 2 && l.every((f, i) => f !== window.__orig[i]); })()`), 'the composer made both pictures smaller');
        assert.ok(await until(`document.querySelectorAll('#ovh-feed-composer .ovc-image input').length === 2`), 'two pictures, each with its description');
        await type(0, 'My dog on the beach');
        await p.evaluate(`document.querySelectorAll('#ovh-feed-composer .ovc-image [data-ovc-caption]')[1].click(), true`);
        assert.ok(await until(`${field(1)}.value === 'A red box'`), `Caption it fills the shrunk picture's field: ${await p.evaluate(`${field(1)}.value`)}`);
        await p.evaluate(`document.querySelector('#ovh-feed-composer .ovt-send').click(), true`);
        assert.ok(await until(`window.__calls.some((c) => c.u === 'https://openvibe.network/api/frame/posts')`), `the big pictures post: ${await p.evaluate(`document.querySelector('#ovh-feed-composer .ovc-note').textContent`)}`);
        const big = JSON.parse(await p.evaluate(`window.__calls.find((c) => c.u === 'https://openvibe.network/api/frame/posts').body`));
        assert.deepStrictEqual(big.pictures.map((x) => ({ alt: x.alt, alt_source: x.alt_source })), [
            { alt: 'My dog on the beach', alt_source: 'person' },
            { alt: 'A red box', alt_source: 'ai' },
        ], 'a picture the composer made smaller keeps its description and who wrote it');
        await p.close();
        console.log('feed-post-alt-source-chrome: the Feed\'s post says person, ai, person (changed) and nothing, picture by picture');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
