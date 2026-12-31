'use strict';
// ov-find.js (plan-find-1221 step 7) in real Chrome: the one find box and result card, with three profiles (a shoe
// release, a deal, an AI model) drawn by one card that has no code for any of them, at 390 px (touch) and 1280 px, in
// the dark and the light theme. Against a stub of a site's own endpoint:
//   - waiting shows the OpenVibe mark at work, and a second press sends nothing more;
//   - pages that differ keep both values (150 confirmed, 30 reported), each with its pages;
//   - Stop, then another find: the first answer arrives late and is not shown over the second;
//   - another account while a find is out: its answer never shows, and the box is emptied;
//   - an endpoint that fails, or answers what is no answer, says so, never "Nothing recognised";
//   - a photo goes as a data URL to the site's own path, and a photo of nothing says "Nothing recognised."
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-find-chrome: skipped (browser part; no Chrome)'); process.exit(0); }

const SOURCES = [
    { n: 1, url: 'https://www.timberland.co.jp/sonic', title: 'Timberland Japan' },
    { n: 2, url: 'https://hypebeast.com/sonic-timberland', title: 'Hypebeast' },
    { n: 3, url: 'https://www.soleretriever.com/sonic', title: 'Sole Retriever' },
];
const ANSWERS = {
    shoe_release: { things: [{ name: 'Sonic x Timberland 6-inch boot', kind: 'shoe', maker: 'Timberland', confidence: 'high', facts: [
        { field: 'price', value: { amount: 39600, currency: 'JPY' }, status: 'confirmed', sources: [1, 2], official: true },
        { field: 'pairs', value: 150, status: 'confirmed', sources: [1, 2], official: true, others: [{ value: 30, status: 'reported', sources: [3] }] },
        { field: 'raffle_opens', value: '2026-12-21T10:00:00+09:00', status: 'confirmed', sources: [1] },
        { field: 'style_code', value: 'TB0A6SNC', status: 'reported', sources: [2] },
        { field: 'stores', value: 'Timberland Shibuya', status: 'reported', sources: [2] },
        { field: 'stores', value: 'Timberland online', status: 'confirmed', sources: [1] },
    ], matches: [{ site: 'open.shoes', title: 'Sonic x Timberland price history', url: 'https://open.shoes/d/sonic-timberland' }] }],
    sources: SOURCES, gaps: [], receipt: { engine: 'find' } },
    deal: { things: [{ name: 'RTX 5070 at Micro Center', kind: 'deal', confidence: 'medium', facts: [
        { field: 'price', value: { amount: 449, currency: 'USD' }, status: 'confirmed', sources: [1] },
        { field: 'was', value: { amount: 599, currency: 'USD' }, status: 'reported', sources: [2] },
        { field: 'code', value: 'GPU449', status: 'reported', sources: [2] },
        { field: 'ends', value: '2026-12-31', status: 'disputed', sources: [1], others: [{ value: '2026-12-28', status: 'reported', sources: [2] }] },
    ] }], fields: [{ name: 'ends', label: 'Offer ends', type: 'date' }, { name: 'code', label: 'Coupon', type: 'code' }],
    sources: SOURCES.slice(0, 2), gaps: [] },
    ai_model: { things: [{ name: 'Open Model 2', kind: 'ai_model', maker: 'A Lab', confidence: 'low', facts: [
        { field: 'context', value: 1000000, status: 'confirmed', sources: [1, 2] },
        { field: 'open_weights', value: 'yes', status: 'reported', sources: [1] },
        { field: 'price_in', value: { amount: 0.125, currency: 'USD' }, status: 'reported', sources: [2] },
        { field: 'official_page', value: 'https://lab.example/model-2', status: 'confirmed', sources: [1] },
    ] }], sources: SOURCES.slice(0, 2), gaps: [] },
};
const NOTHING = { things: [], sources: [], gaps: ['Nothing in the photo could be named: a plain wall.'] };

const page = `<!doctype html><html data-theme-mode="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>
:root { --text-primary:#e6edf7; --text-secondary:#a6b3c8; --text-muted:#8291a8; --bg-card:#131c2e; --bg-secondary:#1b2538; --bg-input:#0e1524;
  --border:#2a3650; --accent:#5b8cff; --on-accent:#081226; --success:#22c55e; --success-text:#4ade80; --warning:#f59e0b; --warning-text:#fbbf24; --danger:#ef4444; --danger-text:#f87171; }
html[data-theme-mode="light"] { --text-primary:#0f172a; --text-secondary:#475569; --text-muted:#64748b; --bg-card:#ffffff; --bg-secondary:#eef2f7; --bg-input:#ffffff;
  --border:#cbd5e1; --accent:#2457d6; --on-accent:#ffffff; --success:#15803d; --success-text:#166534; --warning:#b45309; --warning-text:#92400e; --danger:#b91c1c; --danger-text:#991b1b; }
body { margin: 0; padding: 16px; background: var(--bg-secondary); font: 16px/1.4 system-ui, sans-serif; }
</style>
<div id="shoe" data-ov-find data-endpoint="/api/find" data-profile="shoe_release"></div>
<div id="deal" data-ov-find data-endpoint="/api/find" data-profile="deal"></div>
<div id="model" data-ov-find data-endpoint="/api/find" data-profile="ai_model"></div>
<div id="quick"></div><div id="away"></div>
<script src="/ov-find.js"></script>
<script>window.__quick = OVFind.mount(document.getElementById('quick'), { endpoint: '/api/find', profile: 'deal', timeoutMs: 5000 });
window.__away = OVFind.mount(document.getElementById('away'), { endpoint: 'https://elsewhere.example/find' });</script>`;

const got = [];
const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (/^\/(ov-find|ov-find-core|ov-mark)\.(js|css)$/.test(url)) {
        res.writeHead(200, { 'content-type': url.endsWith('.js') ? 'application/javascript' : 'text/css' });
        return res.end(fs.readFileSync(path.join(ROOT, url.slice(1))));
    }
    if (url === '/api/find' && req.method === 'POST') {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => {
            const body = JSON.parse(raw);
            got.push(body);
            const json = (code, v, ms = 0) => setTimeout(() => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof v === 'string' ? v : JSON.stringify(v)); }, ms);
            if (body.image) return json(200, NOTHING);
            if (body.q === 'boom') return json(500, { error: { message: 'upstream down' } });
            if (body.q === 'junk') return json(200, { result: 'a paragraph' });
            if (body.q === 'hang') return json(200, ANSWERS.deal, 7000);
            json(200, ANSWERS[body.profile] || NOTHING, /slow/.test(body.q || '') ? 1500 : 50);
        });
        return;
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-find-chrome-')) });
    try {
        const ctx = await browser.newContext();
        const phone = await h.openPage(browser, ctx, { width: 390, height: 844 });
        await phone.goto(base + '/', { maxMs: 6000 });
        const ask = (p, id, text) => p.evaluate(`(() => { const q = document.querySelector('#${id} .ovfn-q'); q.value = ${JSON.stringify(text)};
            document.querySelector('#${id} .ovfn-go').click(); return true; })()`);
        const text = (p, id) => p.evaluate(`document.querySelector('#${id} .ovfn-out').textContent`);
        assert.strictEqual(await phone.evaluate('window.__away'), null, 'an endpoint on another site is refused: nothing mounts');
        assert.strictEqual(await phone.evaluate('document.getElementById("away").children.length'), 0);

        // Waiting shows the mark at work; a second press and Enter send nothing more.
        await ask(phone, 'shoe', 'slow sonic timberland');
        await h.eventually(async () => assert.ok(await phone.evaluate(`!!document.querySelector('#shoe .ovfn-wait .ov-mark[data-state="busy"] svg')`), 'the mark, mounted, at work'), { timeout: 4000, every: 50 });
        await phone.evaluate(`(() => { document.querySelector('#shoe .ovfn-go').click(); document.querySelector('#shoe form').requestSubmit(); return true; })()`);
        await h.eventually(async () => assert.ok((await text(phone, 'shoe')).includes('150'), 'the card arrives'), { timeout: 5000, every: 50 });
        assert.strictEqual(got.length, 1, 'one request for three presses');
        assert.deepStrictEqual(got[0], { q: 'slow sonic timberland', profile: 'shoe_release' });
        const shoe = await phone.evaluate(`(() => { const rows = [...document.querySelectorAll('#shoe .ovfn-fact')].map((r) => [r.querySelector('dt').textContent,
            [...r.querySelectorAll(':scope > dd > .ovfn-val')].map((v) => v.querySelector('.ovfn-v').textContent + ' · ' + v.querySelector('.ovfn-st').textContent + ' · ' + [...v.querySelectorAll('.ovfn-page')].map((a) => a.textContent).join(' '))]);
            const alt = document.querySelector('#shoe .ovfn-alt'); return { rows, alt: alt && alt.textContent, ours: [...document.querySelectorAll('#shoe .ovfn-our')].map((a) => a.href) }; })()`);
        assert.deepStrictEqual(shoe.rows, [
            ['Price', ['JPY 39,600 · Confirmed · timberland.co.jp hypebeast.com']],
            ['Pairs', ['150 · Confirmed · timberland.co.jp hypebeast.com']],
            ['Raffle opens', ['Dec 21, 2026, 10:00 UTC+9 · Confirmed · timberland.co.jp']],
            ['Style code', ['TB0A6SNC · Reported · hypebeast.com']],
            ['Stores', ['Timberland Shibuya · Reported · hypebeast.com', 'Timberland online · Confirmed · timberland.co.jp']],
        ]);
        assert.strictEqual(shoe.alt, 'Other pages say30Reportedsoleretriever.com', 'the page that differs keeps its value and its page');
        assert.deepStrictEqual(shoe.ours, ['https://open.shoes/d/sonic-timberland'], 'our own page for it');

        // Two more profiles, the same card: labels and formats from the answer, else from the value.
        await ask(phone, 'deal', 'rtx 5070 deal'); await ask(phone, 'model', 'open model 2');
        await h.eventually(async () => assert.ok((await text(phone, 'deal')).includes('USD 449') && (await text(phone, 'model')).includes('1,000,000')), { timeout: 5000, every: 50 });
        const labels = (id) => phone.evaluate(`[...document.querySelectorAll('#${id} .ovfn-fact')].map((r) => r.querySelector('dt').textContent + ': ' + r.querySelector('dd').textContent)`);
        assert.deepStrictEqual(await labels('deal'), ['Price: USD 449Confirmedtimberland.co.jp', 'Was: USD 599Reportedhypebeast.com', 'Coupon: GPU449Reportedhypebeast.com',
            'Offer ends: Dec 31, 2026Pages differtimberland.co.jpOther pages sayDec 28, 2026Reportedhypebeast.com']);
        assert.ok(await phone.evaluate(`document.querySelector('#deal .ovfn-code').textContent === 'GPU449'`), 'a code is drawn as a code');
        assert.deepStrictEqual(await labels('model'), ['Context: 1,000,000Confirmedtimberland.co.jphypebeast.com', 'Open weights: yesReportedtimberland.co.jp',
            'Price in: USD 0.125Reportedhypebeast.com', 'Official page: lab.exampleConfirmedtimberland.co.jp']);
        assert.strictEqual(await phone.evaluate(`document.querySelector('#model a.ovfn-v').href`), 'https://lab.example/model-2', 'a link is a link');

        // 390 px, touch: no sideways scroll, every control and link at least 44 px, in both themes.
        for (const mode of ['dark', 'light']) {
            await phone.evaluate(`document.documentElement.setAttribute('data-theme-mode', '${mode}')`);
            const m = await phone.evaluate(`(() => { const small = [...document.querySelectorAll('.ovfn button:not([hidden]), .ovfn a')].filter((e) => e.offsetParent)
                .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((e) => e.className + ' ' + e.textContent);
                const s = getComputedStyle, n = document.querySelector('#shoe .ovfn-name'), c = document.querySelector('#shoe .ovfn-card');
                return { wide: document.documentElement.scrollWidth - innerWidth, small, ink: s(n).color, ground: s(c).backgroundColor,
                    ok: s(document.querySelector('#shoe .ovfn-val[data-status="confirmed"] .ovfn-st')).color }; })()`);
            assert.ok(m.wide <= 0, `${mode}: no sideways scroll at 390 px (${m.wide})`);
            assert.deepStrictEqual(m.small, [], `${mode}: every target is 44 px on touch`);
            assert.deepStrictEqual([m.ink, m.ground, m.ok], mode === 'dark' ? ['rgb(230, 237, 247)', 'rgb(19, 28, 46)', 'rgb(74, 222, 128)'] : ['rgb(15, 23, 42)', 'rgb(255, 255, 255)', 'rgb(22, 101, 52)'], `${mode}: theme tokens`);
        }

        // Stop, then another find: the first answer comes late and is not drawn over the second.
        const before = got.length;
        await ask(phone, 'deal', 'slow first');
        await h.eventually(async () => assert.ok(await phone.evaluate(`!!document.querySelector('#deal .ovfn-wait')`)), { timeout: 3000, every: 30 });
        await phone.evaluate(`[...document.querySelectorAll('#deal .ovfn-wait button')].find((b) => b.textContent === 'Stop').click()`);
        assert.strictEqual(await text(phone, 'deal'), '', 'Stop empties it');
        await ask(phone, 'deal', 'ok second');
        await h.eventually(async () => assert.ok((await text(phone, 'deal')).includes('USD 449')), { timeout: 3000, every: 30 });
        await phone.evaluate(`document.querySelector('#deal .ovfn-result').setAttribute('data-second', '1')`);
        await new Promise((ok) => setTimeout(ok, 1800));
        assert.ok(await phone.evaluate(`!!document.querySelector('#deal .ovfn-result[data-second]') && document.querySelectorAll('#deal .ovfn-result').length === 1`), 'the stopped answer came late and was dropped');

        // Another account while a find is out: its answer never shows, and the boxes are emptied.
        await ask(phone, 'model', 'slow model');
        await h.eventually(async () => assert.ok(await phone.evaluate(`!!document.querySelector('#model .ovfn-wait')`)), { timeout: 3000, every: 30 });
        await phone.evaluate(`document.dispatchEvent(new CustomEvent('openvibe-switch-account', { detail: { accountId: 'b' } }))`);
        await new Promise((ok) => setTimeout(ok, 2000));
        assert.strictEqual(got.length, before + 3, 'each find went once');
        assert.strictEqual(await text(phone, 'model'), '', 'the first account\'s answer does not land on the next');
        assert.strictEqual(await phone.evaluate(`document.querySelector('#model .ovfn-q').value`), '');
        assert.strictEqual(await text(phone, 'deal'), '', 'every box is emptied for the next account');

        // The navbar's word on who is signed in: the same person again keeps the answer, someone else empties it.
        const auth = (id) => phone.evaluate(`document.dispatchEvent(new CustomEvent('openvibe-navbar-auth', { detail: { user: ${id ? `{ id: '${id}' }` : 'null'} } }))`);
        await auth('a');
        await ask(phone, 'deal', 'again');
        await h.eventually(async () => assert.ok((await text(phone, 'deal')).includes('USD 449')), { timeout: 3000, every: 30 });
        await auth('a');
        assert.ok((await text(phone, 'deal')).includes('USD 449'), 'the same person: the answer stays');
        await auth(null);
        assert.strictEqual(await text(phone, 'deal'), '', 'signed out: the answer goes');

        // Fails and non-answers are said as such.
        await ask(phone, 'shoe', 'boom');
        await h.eventually(async () => assert.strictEqual(await text(phone, 'shoe'), 'Find did not answer. Try again.Try again'), { timeout: 3000, every: 30 });
        await ask(phone, 'shoe', 'junk');
        await h.eventually(async () => assert.ok((await text(phone, 'shoe')).startsWith('Find sent an answer this page cannot read.')), { timeout: 3000, every: 30 });
        await ask(phone, 'quick', 'hang');
        await h.eventually(async () => assert.ok((await text(phone, 'quick')).startsWith('It took too long.')), { timeout: 9000, every: 100 });
        await new Promise((ok) => setTimeout(ok, 2500));
        assert.ok((await text(phone, 'quick')).startsWith('It took too long.'), 'the answer after the timeout is not drawn');

        // A photo: read once, sent as a data URL to the site's own path; a photo of nothing names nothing.
        const png = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ov-find-photo-')), 'wall.png');
        fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
        await phone.send('DOM.enable');
        const { root } = await phone.send('DOM.getDocument');
        const { nodeId } = await phone.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#shoe input[type=file]' });
        await phone.send('DOM.setFileInputFiles', { nodeId, files: [png] });
        await h.eventually(async () => assert.strictEqual(await phone.evaluate(`document.querySelector('#shoe .ovfn-picked').hidden`), false), { timeout: 3000, every: 30 });
        await ask(phone, 'shoe', '');
        await h.eventually(async () => assert.strictEqual(await text(phone, 'shoe'), 'Nothing recognised.Nothing in the photo could be named: a plain wall.'), { timeout: 3000, every: 30 });
        const sent = got[got.length - 1];
        assert.deepStrictEqual(Object.keys(sent).sort(), ['image', 'profile']);
        assert.ok(/^data:image\/png;base64,/.test(sent.image.data_url), 'the photo as a data URL');

        // 1280 px: label beside value, no sideways scroll, both themes.
        const desk = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        await desk.goto(base + '/', { maxMs: 6000 });
        await ask(desk, 'shoe', 'sonic');
        await h.eventually(async () => assert.ok((await text(desk, 'shoe')).includes('150')), { timeout: 4000, every: 50 });
        for (const mode of ['dark', 'light']) {
            await desk.evaluate(`document.documentElement.setAttribute('data-theme-mode', '${mode}')`);
            const d = await desk.evaluate(`(() => { const r = document.querySelector('#shoe .ovfn-fact'), dt = r.children[0].getBoundingClientRect(), dd = r.children[1].getBoundingClientRect();
                return { wide: document.documentElement.scrollWidth - innerWidth, beside: Math.abs(dt.top - dd.top) < 4 && dd.left > dt.right }; })()`);
            assert.ok(d.wide <= 0 && d.beside, `${mode} at 1280 px: label beside its value, no sideways scroll`);
        }
        const errors = [...phone.state.errors, ...desk.state.errors].filter((e) => !(e.source === 'network' && /\/api\/find$/.test(e.url || '') && /status of 500/.test(e.text)));   // the 500 asked for above
        assert.deepStrictEqual(errors, [], 'no page errors');
    } finally {
        await browser.close();
        server.close();
    }
    console.log('ov-find-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
