'use strict';
const serveCss = require('./helpers/serve-css');
// Saved in every site's You (4.379.0; Codex's recheck 12-09: "the Saved link exists in markup but was not visible in
// the signed-in You panel/menu"). In a real headless Chrome with the menu (search.js and ov-home.js) open on
// You → History, at a phone's width and a desktop's:
//   - History leads with a Saved row to openvibe.network/saved, drawn and on screen;
//   - the account menu (your picture at the menu's top, then the arrow by your name) has Saved under Your profile;
//   - an anonymous visitor has neither: nothing of theirs is kept.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('saved-in-you-chrome: skipped'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const NOW = new Date().toISOString();
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css))$/.exec(req.url);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': m[1].endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    const anon = req.url.includes('anon');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body><script>
    try { sessionStorage.clear(); } catch (e) {}
    const user = ${anon ? "{ id: 9, username: 'anon-9', is_anon: true, anon_number: 9 }" : "{ id: 7, username: 'ada', display_name: 'Ada' }"};
    window.OpenVibeNavbar = { session: { user, token: 'tok' }, refreshAuth: async () => user };
    const J = (b, status = 200) => Promise.resolve({ ok: status < 300, status, json: async () => b });
    window.fetch = (u) => {
      const s = String(u);
      if (s.startsWith('https://openvibe.network/api/history?')) {
        if (s.includes('type=search')) return J({ items: [] });
        return J({ items: [{ id: 1, type: 'stream', title: 'A stream', url: 'https://openvibe.live/ada', service: 'live', service_label: 'Live', updated_at: '${NOW}' }], services: [] });
      }
      return J({}, 404);
    };
    </script><script src="/shared/search.js"></script><script>
    OpenVibeSearch.open({ service: 'site', tab: 'you', section: 'recent', token: 'tok', user, apiBase: 'https://openvibe.network', sibling: (n) => '/shared/' + n, me: { own: [] } });
    </script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-saved-you-')) });
    const text = `(document.querySelector('.ovs') || document.body).textContent`;
    const SAVED_ROW = `document.querySelector('.ovh-saved a.ovh-srow[href="https://openvibe.network/saved"]')`;
    try {
        for (const [width, height] of [[390, 844], [1280, 900]]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height });
            const wait = async (expr, tries = 160) => { for (let n = 0; n < tries; n++) { if (await page.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
            await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            assert.ok(await wait(`${text}.includes('A stream')`), `${width}: History drew (${(await page.evaluate(text)).slice(0, 160)})`);
            const box = await page.evaluate(`(() => { const a = ${SAVED_ROW}; if (!a) return null; const r = a.getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, text: a.textContent }; })()`);
            assert.ok(box, `${width}: History has a Saved row`);
            assert.ok(box.w > 200 && box.h >= 44 && box.top >= 0 && box.top < height, `${width}: drawn, tappable and on screen (${JSON.stringify(box)})`);
            assert.match(box.text, /^Saved/);
            assert.ok(await page.evaluate(`(() => { const a = ${SAVED_ROW}, s = document.querySelector('.ovh-hist-list[aria-label="Where you were"]'); return !!(a && s && (a.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)); })()`), `${width}: Saved leads, the places follow`);
            // Your row (Display, your account's menu) opens from your picture at the top of the menu (search.js toggleYou).
            // 4.411.0: your row is your card at the top of You (it opened from your picture in the pill).
            assert.ok(await wait(`!!document.querySelector('.ovh-youcard .ovh-acct')`), `${width}: your row shows`);
            const menu = await page.evaluate(`(() => { const b = document.querySelector('.ovh-youcard .ovh-acct'); if (!b) return null; b.click(); return [...document.querySelectorAll('.ovh-acct-menu .ovh-acct-i')].map((i) => i.textContent.trim() + ' ' + (i.getAttribute('href') || '')); })()`);
            assert.ok(menu, `${width}: the account menu opens`);
            assert.ok(menu.includes('Saved https://openvibe.network/saved'), `${width}: Saved is in the account menu (${menu.join(' | ')})`);
            assert.ok(menu.indexOf('Saved https://openvibe.network/saved') === 1, `${width}: right under Your profile`);
            await page.close();
        }
        const anon = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await anon.goto(`http://127.0.0.1:${server.address().port}/?anon`, { maxMs: 6000 });
        await new Promise((ok) => setTimeout(ok, 800));
        assert.strictEqual(await anon.evaluate(`!!${SAVED_ROW}`), false, 'an anonymous visitor gets no Saved row');
        await anon.close();
        console.log('saved-in-you-chrome: History leads with Saved and the account menu has it, at 390 and 1280; never for an anonymous visitor');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
