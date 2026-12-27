'use strict';
const serveCss = require('./helpers/serve-css');
// Names everywhere (4.457.0; the owner, 12-16: "users are still missing their hats/equips/name effects and other shit they
// have setup in their network inventory account … that needs to applies to user's names everywhere across all sites using
// a shared vesatile reusable system"). In real Chrome, with navbar.js and no call from the page:
//   - a name on the page at load wears its effect (as before);
//   - a name a script adds later (a chat line, a feed page) wears it too;
//   - a name known only by its username (data-ov-user) is looked up once and dressed;
//   - a name that gets its subject after it was drawn is dressed;
//   - an unknown username stays plain and is not asked again at once.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('names-everywhere-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const A = 'usr_01KKT9AC60KM7CRTB3WN1Z8P56';
const B = 'usr_01KKT9AC60KM7CRTB3WN1Z8P57';
const C = 'usr_01KKT9AC60KM7CRTB3WN1Z8P58';
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Names</title><link rel="icon" href="data:,">
<script>
    window.__asked = [];
    const J = (d) => Promise.resolve({ ok: true, status: 200, json: async () => d });
    window.fetch = (url) => { const u = String(url); window.__asked.push(u);
        if (u.includes('/api/frame/items/equipped?')) {
            const subs = decodeURIComponent(new URL(u).searchParams.get('subjects') || '').split(',');
            const fx = { '${A}': 'name-fx-rainbow', '${B}': 'name-fx-fire', '${C}': 'name-fx-ice' };
            return J({ equipped: subs.map((s) => ({ subject: s, username: s === '${B}' ? 'alex' : null, display_name: s === '${B}' ? 'Alex' : null, slots: fx[s] ? { 'live.name_effect:name_effect': { instance_id: 'inv_' + s.slice(-2), definition_id: 'itd_1', token: fx[s] } } : {} })) });
        }
        if (u.includes('/api/frame/people/subjects?')) {
            const names = decodeURIComponent(new URL(u).searchParams.get('usernames') || '').split(',');
            return J({ subjects: Object.fromEntries(names.filter((n) => n === 'alex').map((n) => [n, '${B}'])) });
        }
        return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    };
</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div>
<p><b id="n1" data-ov-subject="${A}">Ana</b></p><ul id="chat"></ul>
<script>OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-names-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1000, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const wait = async (expr, tries = 80) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
        const fx = (id, cls) => `(() => { const e = document.getElementById('${id}'); return !!e && e.classList.contains('ov-fx') && e.classList.contains('${cls}'); })()`;

        assert.ok(await wait(fx('n1', 'name-fx-rainbow')), 'a name on the page at load wears its effect');
        await p.evaluate(`(() => { const li = document.createElement('li'); li.innerHTML = '<b id="n2" data-ov-subject="${C}">Cy</b> hi'; document.getElementById('chat').append(li); return true; })()`);
        assert.ok(await wait(fx('n2', 'name-fx-ice')), 'a name a script adds later wears it too, with no call from the page');
        await p.evaluate(`(() => { const li = document.createElement('li'); li.innerHTML = '<b id="n3" data-ov-user="alex">@alex</b> yo'; document.getElementById('chat').append(li); return true; })()`);
        assert.ok(await wait(fx('n3', 'name-fx-fire')), 'a name known only by its username is looked up and dressed');
        assert.strictEqual(await p.evaluate(`document.getElementById('n3').dataset.ovSubject`), B, 'it carries its subject now');
        assert.strictEqual(await p.evaluate(`document.getElementById('n3').textContent`), '@Alex', 'the same equipment answer restores display spelling');
        await p.evaluate(`(() => { const b = document.createElement('b'); b.id = 'n4'; b.textContent = 'Late'; document.getElementById('chat').append(b); return true; })()`);
        await new Promise((ok) => setTimeout(ok, 150));
        await p.evaluate(`document.getElementById('n4').setAttribute('data-ov-subject', '${A}'), true`);
        assert.ok(await wait(fx('n4', 'name-fx-rainbow')), 'a name that gets its subject after it was drawn is dressed');
        await p.evaluate(`(() => { const li = document.createElement('li'); li.innerHTML = '<b id="n5" data-ov-user="nobody_here">nobody</b> <b id="n6" data-ov-user="nobody_here">again</b>'; document.getElementById('chat').append(li); return true; })()`);
        await new Promise((ok) => setTimeout(ok, 500));
        const plain = await p.evaluate(`!document.getElementById('n5').classList.contains('ov-fx') && !document.getElementById('n5').dataset.ovSubject`);
        assert.ok(plain, 'an unknown username stays plain');
        const asks = await p.evaluate(`window.__asked.filter((u) => u.includes('people/subjects') && u.includes('nobody_here')).length`);
        assert.strictEqual(asks, 1, 'two names, one look-up');
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('names-everywhere-chrome: names on the page, added later, by username and marked later all wear their items');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
