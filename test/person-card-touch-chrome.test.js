'use strict';
// The person card as it is mounted (ov-user.js in the one window, or the fallback dialog) in a real headless Chrome, the
// #904 recheck: on a touch screen every target on it is a finger's 44 px both ways (a one-letter site action too), the
// window's × (it was 36) and the fallback dialog's Close included; a mouse
// keeps the sizes it had. A site item closes the card before it runs, so an item that moves the focus (a Mention into the
// composer) keeps it: the window gave the focus back to the name after the item ran, so what was typed next went nowhere.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('person-card-touch-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const S = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';
const page = (dir) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#111;color:#eee">
<button id="who" data-ov-user="Example" data-ov-subject="${S}">Example</button><textarea id="composer"></textarea>
<script src="/${dir}/ov-user.js"></script><script>
const person = { username: 'Example', display_name: 'Example', subject: '${S}', identity_version: 1, profile_url: 'https://openvibe.network/@example',
  channel_url: 'https://openvibe.live/example', active_sites: [{ name: 'Chat', url: 'https://openvibe.chat' }],
  actions: [{ id: 'follow', label: 'Follow', method: 'POST', path: '/api/v1/people/${S}/follow' }] };
window.ran = [];
OVUser.register({ id: 'mention', label: 'Mention', onSelect: (p) => { window.ran.push(p.username); const c = document.getElementById('composer'); c.value += '@' + p.username + ' '; c.focus(); } });
OVUser.register({ id: 'one-letter', label: 'A', onSelect: () => {} });   // a one-letter site action is a finger wide too
OVUser.bind(document, { token: 't', fetchImpl: async () => ({ ok: true, json: async () => person }) });
</script>`;
const server = http.createServer((req, res) => {
    // each script links its stylesheet from beside itself (/win/ov-user.css): served from the package root
    if (serveCss({ url: req.url.replace(/^\/(win|nowin)\//, '/') }, res)) return;
    const m = /^\/(win|nowin)\/([a-z-]+\.js)/.exec(req.url);
    // /nowin/: ov-window.js cannot load, so the card opens in the fallback dialog
    if (m && !(m[1] === 'nowin' && m[2] === 'ov-window.js') && fs.existsSync(path.join(root, m[2]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, m[2]))); }
    if (m) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(req.url.includes('nowin') ? 'nowin' : 'win'));
});
const SIZES = `[...document.querySelectorAll('.ovw-x, dialog > .ovu-close, .ovu-here button, .ovu-more a, .ovu-more button, .ovu-sites a, .ovu-acts a')].map((e) => [e.classList.contains('ovw-x') ? 'x' : e.textContent.trim(), e.offsetWidth, e.offsetHeight])`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-card-touch-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const [width, url] of [[390, base], [1280, base], [390, base + '?nowin'], [1280, base + '?nowin']]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await p.goto(url, { maxMs: 5000 });
            await p.evaluate(`document.getElementById('who').focus(); document.getElementById('who').click()`);
            await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ovu-here button') && !!document.querySelector('.ovu-sites a')`), 'the card is mounted'));
            const where = `${width} px${url.includes('nowin') ? ', the fallback dialog' : ''}`;
            const coarse = await p.evaluate(`matchMedia('(pointer: coarse)').matches`);
            assert.equal(coarse, width < 700, 'the phone is a touch screen, the computer a mouse');
            // measured once the window's and the card's stylesheets have loaded (eventually retries until then)
            await h.eventually(async () => {
                const sizes = Object.fromEntries((await p.evaluate(SIZES)).map(([k, w, hh]) => [k, [w, hh]]));
                assert.deepEqual(Object.keys(sizes).sort(), (url.includes('nowin') ? ['Close'] : ['x']).concat(['A', 'Chat', 'Channel', 'Follow', 'Mention', 'Profile']).sort(), `every target is there (${where})`);
                if (coarse) {
                    for (const [k, [w, hh]] of Object.entries(sizes)) assert.ok(hh >= 44 && w >= 44, `${k} is a finger's 44 px on a touch screen (${w}×${hh}, ${where})`);
                } else {
                    // a mouse keeps the sizes it had
                    assert.deepEqual([sizes.Mention[1], sizes.Follow[1], sizes.Profile[1], sizes.Chat[1]], [40, 40, 42, 34], `a mouse keeps its sizes (${where})`);
                    if (sizes.x) assert.deepEqual(sizes.x, [36, 36], `and the × its 36 px (${where})`);
                }
            });
            await p.evaluate(`document.querySelector('.ovu-here button').click()`);
            await h.eventually(async () => assert.deepEqual(await p.evaluate(`({ ran: window.ran, open: document.querySelectorAll('.ovw:not(.is-out), dialog').length, card: !!document.querySelector('[data-ov-user-card]') })`),
                { ran: ['Example'], open: 0, card: false }, `the item ran once and the card closed (${where})`));
            assert.deepEqual(await p.evaluate(`({ focus: document.activeElement.id, text: document.getElementById('composer').value })`), { focus: 'composer', text: '@Example ' },
                `the focus stays where the item put it, not back on the name (${where})`);
        }
        console.log('person-card-touch-chrome: 44 px targets on a touch screen, a mouse unchanged; a site item keeps the focus it moved (window and dialog): passed');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
