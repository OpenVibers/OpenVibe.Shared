'use strict';
// DESK-04: the Dock shows your one unread session report, read from Network's frame relay
// (/api/frame/session-reports/unread, which passes OpenVibe.Report's answer through), and drops it once you follow
// its link. Against a local stand-in for the relay, at 390 and 1280 px: the row and its count, the person's token and
// no cookie, a 44 px target, no sideways scroll, the accent token; following the link drops it, also while Report still
// names it and after the panel is closed and opened again; a link off openvibe.report is never shown; a failed read
// keeps what is there and a refusal clears it; an answer that comes after the account changed, or after a newer read,
// is thrown away; and the menu's Vibe (the lent live part) shows it too.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-report-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const page = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    html,body{margin:0;height:100%;font:14px system-ui;background:#161820;color:#eee}
    #host{width:100%;height:600px;overflow:hidden}main{height:60px}
    </style><script src="/dock.js"></script></head><body><main>Local Dock report test</main><div id="host"></div>
    <script>window.__tok='local-token';window.__went=[];
    window.__reads=0;const f0=window.fetch;window.fetch=function(u){const q=f0.apply(this,arguments);if(!String(u).includes('/session-reports/unread'))return q;
        return q.then((r)=>{const j=r.json.bind(r);let used=false;r.json=()=>{used=true;return j().finally(()=>setTimeout(()=>window.__reads++,0));};setTimeout(()=>{if(!used)window.__reads++;},0);return r;});};
    document.cookie='ov_session=a-cookie';
    addEventListener('click',(e)=>{const a=e.target.closest&&e.target.closest('a.ovdk-report-row');if(a){e.preventDefault();window.__went.push(a.href);}},true);
    OpenVibeDock.mount({token:()=>window.__tok,apiBase:location.origin,chatBase:location.origin,actorBase:location.origin,agentBase:location.origin,sibling:(name)=>'/'+name,status:()=>{},openMenu:()=>{},closeMenu:()=>{}});</script></body></html>`;

const report = (id, extra = {}) => ({ id, url: `https://openvibe.report/s/${id}`, title: `Session ${id}`, source: 'codes', task_ref: 'tsk_1', outcome: 'done', ...extra });
let answer = { status: 200, body: { unread: 0, report: null } };
let queue = [];
const asked = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://local');
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const file = /^\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
    if (u.pathname === '/api/frame/session-reports/unread') {
        asked.push({ auth: req.headers.authorization || null, cookie: req.headers.cookie || null });
        // Report answers for the token it is given: another account has its own report.
        const a = queue.length ? queue.shift() : req.headers.authorization === 'Bearer someone-else' ? { status: 200, body: { unread: 1, report: report('rps_theirs') } } : answer;
        return setTimeout(() => json(a.status, a.body), a.delay || 0);
    }
    if (u.pathname === '/api/v1/me/dock') return json(200, { state: { tab: 'agent' }, counts: { running: 0, waiting: 0 } });
    if (u.pathname === '/api/v1/me/actions') return json(200, { counts: { running: 0, waiting: 0 }, buckets: { waiting: [], running: [], scheduled: [], done: [], failed: [] } });
    if (u.pathname === '/api/v1/me/actions/skills') return json(200, { listings: [] });
    return json(404, {});
});

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expression, ms = 6000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await p.evaluate(expression)) return; await pause(50); }
    throw new Error(`Timed out: ${expression}`);
}
async function asks(n, ms = 6000) {
    const end = Date.now() + ms;
    while (asked.length <= n) { if (Date.now() > end) throw new Error(`Timed out: read ${n + 1} never came`); await pause(30); }
}
const ROW = '#host .ovdk-report:not([hidden]) a.ovdk-report-row';

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dock-report-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) {
            answer = { status: 200, body: { unread: 2, report: report('rps_a') } }; queue = []; asked.length = 0;
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 800 });
            await p.goto(base, { maxMs: 5000 });
            await until(p, '!!window.OpenVibeDock');
            await p.evaluate('window.mount = OpenVibeDock.mountInto(document.getElementById("host"), {tab:"agent"})');
            await until(p, `!!document.querySelector('${ROW}')`);
            const shown = await p.evaluate(`(() => { const a = document.querySelector('${ROW}'); const r = a.getBoundingClientRect(); const host = document.getElementById('host');
                return { href: a.href, title: a.querySelector('b').textContent, note: a.querySelector('.ovdk-row-p').textContent, count: (a.querySelector('.ovdk-unread') || {}).textContent || '',
                    label: a.getAttribute('aria-label'), height: r.height, overflow: host.scrollWidth - host.clientWidth, docOverflow: document.documentElement.scrollWidth - innerWidth }; })()`);
            assert.strictEqual(shown.href, 'https://openvibe.report/s/rps_a', `${width}px: the row links the report`);
            assert.strictEqual(shown.title, 'Session rps_a', `${width}px: with its title`);
            assert.strictEqual(shown.note, 'New report · Done', `${width}px: and what it is, in words`);
            assert.strictEqual(shown.count, '2', `${width}px: two unread show their count`);
            assert.strictEqual(shown.label, 'New report: Session rps_a, 2 unread');
            assert.ok(shown.height >= 44, `${width}px: a 44 px target (${shown.height})`);
            assert.ok(shown.overflow <= 1 && shown.docOverflow <= 1, `${width}px: no sideways scroll ${JSON.stringify(shown)}`);
            assert.deepStrictEqual(asked[0], { auth: 'Bearer local-token', cookie: null }, `${width}px: the person's token goes, the cookie does not`);
            assert.strictEqual(await p.evaluate(`(() => { document.documentElement.style.setProperty('--accent', 'rgb(1, 2, 3)'); return getComputedStyle(document.querySelector('${ROW} .ovdk-report-i')).color; })()`), 'rgb(1, 2, 3)', `${width}px: the icon takes the theme's accent`);
            await p.evaluate("document.documentElement.style.removeProperty('--accent')");

            // Following the link (a real tap on the row) drops it, though Report still says it is unread.
            const at = await p.evaluate(`(() => { const r = document.querySelector('${ROW}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
            for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
            await until(p, 'window.__went.length === 1');
            assert.deepStrictEqual(await p.evaluate('window.__went'), ['https://openvibe.report/s/rps_a'], `${width}px: the tap follows the report's link`);
            assert.strictEqual(await p.evaluate("document.querySelector('#host .ovdk-report').hidden"), true, `${width}px: and the row goes at once`);
            let n = asked.length;
            await p.evaluate('mount.show("agent")');
            await asks(n); await pause(150);
            assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), false, `${width}px: a read that still names it keeps it dropped`);
            n = asked.length;
            await p.evaluate('mount.show("chats")'); await p.evaluate('mount.show("agent")');
            await asks(n); await pause(150);
            assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), false, `${width}px: closing and opening the panel does not bring it back`);

            // The next one shows; one alone has no count.
            answer = { status: 200, body: { unread: 1, report: report('rps_b', { outcome: 'stopped' }) } };
            await p.evaluate('mount.show("agent")');
            await until(p, `(document.querySelector('${ROW}') || {}).href === 'https://openvibe.report/s/rps_b'`);
            assert.strictEqual(await p.evaluate(`document.querySelector('${ROW} .ovdk-unread')`), null, `${width}px: one unread, no count`);
            assert.strictEqual(await p.evaluate(`document.querySelector('${ROW} .ovdk-row-p').textContent`), 'New report · Stopped');

            // A failed read keeps what is there; a refusal clears it.
            n = asked.length; answer = { status: 502, body: { error: 'bad_gateway' } };
            await p.evaluate('mount.show("agent")'); await asks(n); await pause(150);
            assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), true, `${width}px: Report away is not "nothing unread"`);
            // A 200 that is not Report's answer (no count) is a failed read too, not "nothing unread".
            for (const body of [{ error: 'something else' }, [], { unread: '1' }]) {
                // Waits for the Dock to have handled the answer (a page-side count of finished reads), not for a time.
                const k = await p.evaluate('window.__reads'); answer = { status: 200, body };
                await p.evaluate('mount.show("agent")'); await until(p, `window.__reads > ${k}`);
                assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), true, `${width}px: ${JSON.stringify(body)} is not "nothing unread"`);
            }
            answer = { status: 401, body: { error: 'unauthorized' } };
            await p.evaluate('mount.show("agent")');
            await until(p, `!document.querySelector('${ROW}')`);

            // A link that is not on openvibe.report never shows.
            for (const url of ['https://evil.example/s/rps_x', 'http://openvibe.report/s/rps_x', 'javascript:alert(1)', 'https://openvibe.report.evil.example/s/x']) {
                n = asked.length; answer = { status: 200, body: { unread: 1, report: report('rps_x', { url }) } };
                await p.evaluate('mount.show("agent")'); await asks(n); await pause(150);
                assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), false, `${width}px: ${url} is not shown`);
            }

            // Every report the row ever paints, to prove a thrown-away answer never reaches the screen, even for a moment.
            await p.evaluate(`window.__painted = []; new MutationObserver(() => { const a = document.querySelector('${ROW}'); if (a && window.__painted[window.__painted.length - 1] !== a.href) window.__painted.push(a.href); }).observe(document.getElementById('host'), { subtree: true, childList: true, attributes: true })`);

            // The token renewed for the same person while the read waits (navbar.js renewToken, the extension's refresh a
            // minute before expiry): the answer to the old token is not painted, the report is read again with the new one
            // and shows.
            n = asked.length; queue = [{ status: 200, body: { unread: 1, report: report('rps_r') }, delay: 600 }]; answer = { status: 200, body: { unread: 1, report: report('rps_r') } };
            await p.evaluate('mount.show("agent")'); await asks(n);
            await p.evaluate("window.__tok = 'local-token-renewed'");
            await until(p, `(document.querySelector('${ROW}') || {}).href === 'https://openvibe.report/s/rps_r'`);
            assert.deepStrictEqual(asked.slice(n).map((x) => x.auth), ['Bearer local-token', 'Bearer local-token-renewed'], `${width}px: read again once, with the renewed token`);
            await p.evaluate("window.__tok = 'local-token'");

            // An answer that comes after the account changed is thrown away: the next account sees its own report, never
            // the last account's.
            n = asked.length; answer = { status: 200, body: { unread: 1, report: report('rps_c'), }, delay: 600 };
            await p.evaluate('window.__painted = []; mount.show("agent")'); await asks(n);
            await p.evaluate("window.__tok = 'someone-else'");
            await until(p, `(document.querySelector('${ROW}') || {}).href === 'https://openvibe.report/s/rps_theirs'`);
            assert.ok(!(await p.evaluate('window.__painted')).includes('https://openvibe.report/s/rps_c'), `${width}px: the last account's report never shows on the next`);
            await p.evaluate("window.__tok = 'local-token'");

            // Two reads at once: the older answer, arriving last, does not replace the newer one.
            n = asked.length;
            queue = [{ status: 200, body: { unread: 1, report: report('rps_old') }, delay: 600 }, { status: 200, body: { unread: 1, report: report('rps_new') } }];
            await p.evaluate('mount.show("agent")'); await asks(n);
            await p.evaluate('mount.show("agent")'); await asks(n + 1);
            await pause(900);
            assert.strictEqual(await p.evaluate(`(document.querySelector('${ROW}') || {}).href || ''`), 'https://openvibe.report/s/rps_new', `${width}px: the newer read wins`);

            // The menu's Vibe lends the live part of Agents: the row is there too.
            await p.evaluate('mount.destroy()');
            answer = { status: 200, body: { unread: 1, report: report('rps_d') } };
            await p.evaluate('window.mount = OpenVibeDock.mountInto(document.getElementById("host"), {tab:"agent", part:"live"})');
            await until(p, `(document.querySelector('${ROW}') || {}).href === 'https://openvibe.report/s/rps_d'`);
            await p.evaluate('mount.destroy()');
            await context.dispose();
        }
        console.log('dock-report-chrome: the one unread report shows, goes once followed, stays gone, and late, stale or off-site answers never show it, at 390 and 1280 px');
    } finally { await browser.close().catch(() => {}); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
