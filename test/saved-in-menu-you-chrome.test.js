'use strict';
const serveCss = require('./helpers/serve-css');
// Saved in the menu's own You (plan 83). ov-home's You has Saved (test/saved-in-you-chrome.test.js); when ov-home is not
// there (a page that gives the menu no sibling, or before it loads), search.js draws You itself, and its "Your
// workspace" had no Saved. In a real headless Chrome, menu open on You with no ov-home, at a phone's width and a desktop's:
//   - Your workspace has one Saved link to openvibe.network/saved, right after Files, drawn, on screen, 44 px tall;
//   - the page never scrolls sideways;
//   - a frame whose own You list already has Saved shows it once;
//   - an anonymous visitor has no Saved: nothing of theirs is kept;
//   - Saved's ring icon is a star (ov-icons.js), not the fallback "V" that Vibe's tile wears.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
// The tile asks ov-icons.js for 'star'; a name it does not have draws the OV mark "V", the same as Vibe's.
assert.strictEqual(require('../ov-icons').resolve('star'), 'star', "ov-icons draws a star, not the fallback mark");
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('saved-in-menu-you-chrome: skipped'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css))$/.exec(req.url);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': m[1].endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    const anon = req.url.includes('anon'), framed = req.url.includes('framed');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body><script>
    try { sessionStorage.clear(); localStorage.clear(); } catch (e) {}
    const user = ${anon ? "{ id: 9, username: 'anon-9', is_anon: true, anon_number: 9 }" : "{ id: 7, username: 'ada', display_name: 'Ada' }"};
    window.OpenVibeNavbar = { session: { user, token: 'tok' }, refreshAuth: async () => user };
    const J = (b, status = 200) => Promise.resolve({ ok: status < 300, status, json: async () => b });
    window.fetch = (u) => {
      const s = String(u);
      if (s.startsWith('https://openvibe.network/api/history?')) return J({ items: [], services: [] });
      return J({}, 404);
    };
    </script><script src="/shared/ov-icons.js"></script><script src="/shared/search.js"></script><script>
    const frame = ${framed ? "{ you: [{ name: 'Files', url: 'https://openvibe.download/files', icon: 'drive' }, { name: 'Saved', url: 'https://openvibe.network/saved/', icon: 'star' }] }" : 'null'};
    OpenVibeSearch.open(Object.assign({ service: 'site', tab: 'you', token: 'tok', user, apiBase: 'https://openvibe.network', me: { own: [] }, icons: (scope) => OpenVibeIcons.mount(scope) }, frame ? { frame } : {}));
    </script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-saved-menu-you-')) });
    const SAVED = `[...document.querySelectorAll('.ovs a[href^="https://openvibe.network/saved"]')]`;
    const text = `(document.querySelector('.ovs') || document.body).textContent`;
    try {
        for (const [width, height] of [[390, 844], [1280, 900]]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height });
            const wait = async (expr, tries = 160) => { for (let n = 0; n < tries; n++) { if (await page.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
            await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            assert.ok(await wait(`${text}.includes('Your workspace')`), `${width}: You drew its own list (${(await page.evaluate(text)).slice(0, 200)})`);
            assert.strictEqual(await page.evaluate('!!window.OpenVibeHome'), false, `${width}: ov-home is not there`);
            const got = await page.evaluate(`(() => { const all = ${SAVED}; if (all.length !== 1) return { n: all.length }; const a = all[0]; const r = a.getBoundingClientRect(); const prev = a.previousElementSibling; const ic = a.querySelector('.ov-icon');
                return { n: 1, ovi: ic ? ic.getAttribute('data-ovi') : null, w: r.width, h: r.height, top: r.top, left: r.left, right: r.right, name: a.textContent.trim(), prev: prev ? prev.textContent.trim() : '', inWork: !!a.closest('.ovs-apps') }; })()`);
            assert.strictEqual(got.n, 1, `${width}: one Saved link (${JSON.stringify(got)})`);
            assert.strictEqual(got.name, 'Saved', `${width}: named Saved`);
            assert.ok(got.inWork, `${width}: in Your workspace`);
            assert.strictEqual(got.prev, 'Files', `${width}: right after Files`);
            assert.strictEqual(got.ovi, 'star', `${width}: Saved wears the star, not the fallback mark (${JSON.stringify(got)})`);
            assert.ok(got.w > 0 && got.h >= 44 && got.top >= 0 && got.top < height && got.left >= 0 && got.right <= width, `${width}: drawn, tappable and on screen (${JSON.stringify(got)})`);
            assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${width}: no sideways scroll`);
            await page.close();
        }
        const framed = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await framed.goto(`http://127.0.0.1:${server.address().port}/?framed`, { maxMs: 6000 });
        for (let n = 0; n < 160 && !(await framed.evaluate(`${text}.includes('Your workspace')`)); n++) await new Promise((ok) => setTimeout(ok, 50));
        assert.strictEqual(await framed.evaluate(`${SAVED}.length`), 1, "the frame's own Saved shows once");
        await framed.close();
        const anon = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await anon.goto(`http://127.0.0.1:${server.address().port}/?anon`, { maxMs: 6000 });
        for (let n = 0; n < 160 && !(await anon.evaluate(`${text}.includes('Yours when you sign in')`)); n++) await new Promise((ok) => setTimeout(ok, 50));
        assert.ok(await anon.evaluate(`${text}.includes('Yours when you sign in')`), 'the guest You drew');
        assert.strictEqual(await anon.evaluate(`${SAVED}.length`), 0, 'an anonymous visitor gets no Saved');
        await anon.close();
        console.log('saved-in-menu-you-chrome: the menu\'s own You has Saved after Files, once, at 390 and 1280; never for an anonymous visitor');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
