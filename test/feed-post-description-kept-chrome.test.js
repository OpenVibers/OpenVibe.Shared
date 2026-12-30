'use strict';
const serveCss = require('./helpers/serve-css');
// A picture's description on the Feed's post stays the poster's to finish and goes out once (plan 115). In a real
// headless Chrome, the real ov-composer.js and OpenVibeHome.wallTop's composer, with a stub Frame whose answers the
// test lets go one at a time:
//   - ✨ answers while the poster types in the picture's description: the field keeps its focus and what they typed;
//   - a picture added while a post is sending keeps its description field for the next post, which sends what they
//     wrote as theirs (alt_source 'person'), not an empty description;
//   - Post pressed before the composer made a big picture smaller: the post sends it once, and its chip goes, so a
//     second Post does not send the same picture again.
//   node test/feed-post-description-kept-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-post-description-kept-chrome: skipped'); process.exit(0); }
const root = path.join(__dirname, '..');

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="top"></div><script>
    window.__calls = []; window.__hold = {};
    const J = (b, status = 200) => ({ ok: status < 400, status, json: async () => b });
    const held = (k, v) => new Promise((ok) => { window.__hold[k] = () => ok(v); });
    window.fetch = async (u, o) => {
        const s = String(u); window.__calls.push({ u: s, body: o && o.body });
        if (s === 'https://openvibe.network/api/frame/caption') return window.__holdCaption ? held('caption', J({ alt: 'A red box' })) : J({ alt: 'A red box' });
        if (s === 'https://openvibe.network/api/frame/attachments') { if (window.__attWait) await window.__attWait; return J({ attachment: { media_id: 'med_' + window.__calls.length } }, 201); }
        if (s === 'https://openvibe.network/api/frame/posts') return window.__holdPosts ? held('posts', J({ id: 7 }, 201)) : J({ id: 7 }, 201);
        return J({}, 404);
    };
    window.pic = async (name, w) => {
        const c = document.createElement('canvas'); c.width = w || 40; c.height = 30; const x = c.getContext('2d');
        if (w) { const d = x.createImageData(w, 30); for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : (Math.random() * 256) | 0; x.putImageData(d, 0, 0); }
        else x.fillRect(0, 0, 40, 30);
        return new File([await new Promise((ok) => c.toBlob(ok, 'image/png'))], name, { type: 'image/png' });
    };
    window.addPics = (list) => {
        const dt = new DataTransfer(); list.forEach((f) => dt.items.add(f));
        const input = document.querySelector('#ovh-feed-composer input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    window.posts = () => window.__calls.filter((c) => c.u === 'https://openvibe.network/api/frame/posts').map((c) => JSON.parse(c.body));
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
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-desc-kept-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        const until = async (expr, tries = 160) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
        const fresh = async () => {
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            assert.ok(await until(`!!document.querySelector('#ovh-feed-composer textarea')`), 'the Feed\'s composer');
        };
        const FIELDS = `document.querySelectorAll('#ovh-feed-composer .ovc-image input')`;
        const SEND = `document.querySelector('#ovh-feed-composer .ovt-send')`;
        const idle = `!document.getElementById('ovh-feed-composer').classList.contains('is-busy')`;

        // 1. ✨ answers while the poster types in the picture's description.
        await fresh();
        await p.evaluate(`(async () => { window.__holdCaption = true; addPics([await pic('cat.png')]); return true; })()`);
        assert.ok(await until(`${FIELDS}.length === 1`), 'the picture and its description');
        await p.evaluate(`document.querySelector('#ovh-feed-composer [data-ovc-caption]').click(), true`);
        assert.ok(await until(`!!window.__hold.caption`), 'Caption it asks the Frame');
        await p.evaluate(`(() => { const a = ${FIELDS}[0]; a.focus(); a.value = 'My c'; a.setSelectionRange(4, 4); return true; })()`);
        await p.evaluate(`new Promise((ok) => { document.getElementById('ovh-feed-composer').addEventListener('ovc:caption', () => setTimeout(ok, 0), { once: true }); window.__hold.caption(); })`);
        assert.ok(await until(`!document.querySelector('#ovh-feed-composer [data-ovc-caption].is-busy')`), 'the chip is drawn again once AI answered');
        assert.deepStrictEqual(await p.evaluate(`(() => { const a = ${FIELDS}[0]; return { focused: document.activeElement === a, value: a.value, caret: a.selectionStart }; })()`),
            { focused: true, value: 'My c', caret: 4 }, 'the field being typed in keeps its focus, words and caret through the redraw');

        // 2. A picture added while a post is sending keeps its description for the next post.
        await fresh();
        await p.evaluate(`(async () => { window.__holdPosts = true; addPics([await pic('first.png')]); return true; })()`);
        assert.ok(await until(`${FIELDS}.length === 1`), 'the first picture');
        await p.evaluate(`(() => { ${FIELDS}[0].value = 'The first one'; ${SEND}.click(); return true; })()`);
        assert.ok(await until(`!!window.__hold.posts`), 'the first post is sending');
        await p.evaluate(`(async () => { addPics([await pic('dog.png')]); return true; })()`);
        assert.ok(await until(`${FIELDS}.length === 2`), 'a second picture added while it sends');
        await p.evaluate(`(() => { window.__holdPosts = false; const go = window.__hold.posts; window.__hold = {}; go(); return true; })()`);
        assert.ok(await until(`${idle} && ${FIELDS}.length === 1`), 'the sent picture went, the new one stayed');
        await p.evaluate(`(() => { ${FIELDS}[0].value = 'My dog'; ${SEND}.click(); return true; })()`);
        assert.ok(await until(`posts().length === 2`), 'the second post');
        assert.deepStrictEqual(await p.evaluate(`posts().map((b) => b.pictures.map((x) => ({ alt: x.alt, alt_source: x.alt_source })))`), [
            [{ alt: 'The first one', alt_source: 'person' }],
            [{ alt: 'My dog', alt_source: 'person' }],
        ], 'the picture added during the first post goes with the words the poster wrote for it');

        // 3. Post before the composer made a big picture smaller: it is sent once and its chip goes.
        await fresh();
        await p.evaluate(`(async () => {
            const big = await pic('big.png', 2600); const form = document.getElementById('ovh-feed-composer');
            window.__attWait = new Promise((ok) => form.addEventListener('ovc:file-changed', ok, { once: true }));
            addPics([big]);
            ${FIELDS}[0].value = 'My dog on the beach'; ${SEND}.click();
            return true;
        })()`);
        assert.ok(await until(`posts().length === 1 && ${idle}`, 400), 'it posts');
        assert.deepStrictEqual(await p.evaluate(`posts()[0].pictures.map((x) => ({ alt: x.alt, alt_source: x.alt_source }))`), [{ alt: 'My dog on the beach', alt_source: 'person' }]);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#ovh-feed-composer .ovc-file').length`), 0, 'the sent picture leaves the box though a smaller copy took its place while it went');
        assert.strictEqual(await p.evaluate(`document.getElementById('ovh-feed-composer').__ovc.files().length`), 0, 'nothing left to send twice');
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'no sideways scroll');
        await p.close();
        console.log('feed-post-description-kept-chrome: the description keeps focus through ✨, a picture added mid-post keeps its words, a shrunk picture is sent once');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
