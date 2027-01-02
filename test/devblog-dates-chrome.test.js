'use strict';
// A card's date is the reader's day (the owner, 2027-01-02: a post of January 1, 7:05 PM said January 2, the day in UTC). In Chrome in
// three time zones: the small and the long date of a devblog card and hero name the moment's day there, the hover says the whole of it,
// the clock glyph beside the long one stays, and a day without a time ("2026-12-24") is that day everywhere.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('devblog-dates-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const D = require('../devblog');
const AT = Date.parse('2027-01-02T03:05:00Z');
const post = { title: 'One moment', url: '/p', summary: 'Words.', site: 'blog', category: { name: 'News', url: '/c' } };
const html = `<!doctype html><html><head><meta charset="utf-8"><script src="/theme-loader.js"></script></head><body><div id="long">${D.hero({ ...post, date: AT })}</div><div id="short">${D.card({ ...post, date: AT })}</div><div id="day">${D.card({ ...post, date: '2027-01-02' })}</div></body></html>`;
const server = http.createServer((q, r) => { const js = q.url.startsWith('/theme-loader.js'); r.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html; charset=utf-8' }); r.end(js ? fs.readFileSync(path.join(__dirname, '..', 'theme-loader.js')) : html); });
(async () => {
    assert.match(html, /datetime="2027-01-02T03:05:00\.000Z" data-ov-time="longdate">/); assert.match(html, /datetime="2027-01-02">Jan 2, 2027</);
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dates-')), browser = await h.launch({ tmpDir });
    try {
        for (const [zone, long, short] of [['America/Los_Angeles', 'Friday, January 1, 2027', 'Jan 1, 2027'], ['UTC', 'Saturday, January 2, 2027', 'Jan 2, 2027'], ['Pacific/Kiritimati', 'Saturday, January 2, 2027', 'Jan 2, 2027']]) {
            const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
            await p.send('Emulation.setTimezoneOverride', { timezoneId: zone }); await p.send('Emulation.setLocaleOverride', { locale: 'en-US' });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await h.eventually(async () => assert.deepEqual(JSON.parse(await p.evaluate(`JSON.stringify(['long', 'short', 'day'].map((i) => document.querySelector('#' + i + ' time').textContent))`)), [long, short, 'Jan 2, 2027'], zone));
            assert.equal(await p.evaluate(`!!document.querySelector('#long time svg')`), true, 'the glyph stays');
            assert.match(await p.evaluate(`document.querySelector('#short time').title`), zone === 'America/Los_Angeles' ? /^Friday, January 1, 2027 at 7:05.PM/ : /2027/);
            await p.close();
        }
        console.log('devblog-dates-chrome: a card and a hero say the reader\'s own day in three zones, the glyph stays, a day alone stays that day');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
