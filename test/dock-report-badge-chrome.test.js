'use strict';
// DESK-04: with the menu closed, your one unread session report is a badge on the bar's menu button (dockReportBadge,
// off unless the site turns it on), read from Network's frame relay (/api/frame/session-reports/unread, Report's own
// answer passed through). In a real headless Chrome with the real navbar and Dock, against a local stand-in for the
// relay, at 390 and 1280 px, dark and light:
//   • off by default: a site that did not turn it on never asks and never shows it;
//   • on: the number in the theme's accent, said in words; the person's token goes and no cookie; no sideways scroll;
//   • a tap on the button opens the menu on Agents, where the report's row is; following the row clears the badge, and
//     closing and opening the menu (a read that still names it) does not bring it back;
//   • a failed read keeps the badge (never "nothing unread"); a refusal clears it;
//   • two reads at once: the older answer, arriving last, does not bring back what the newer one cleared;
//   • two reads at once, the newer one fails (on the button or in the open menu's row): the badge keeps its number, and
//     the older answer, arriving after it, does not change it either;
//   • another account: the last one's badge goes at the switch, and its late answer is thrown away, though the next
//     account's own read failed;
//   • a 404 (Network without the route) is not asked again for an hour (the page's clock moved on).
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-report-badge-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = (badge) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tasks</title><link rel="icon" href="data:,">
<style>body{margin:0;font:15px system-ui}main{padding:16px}@media(prefers-color-scheme:light){:root{--bg:#fff;--bg-primary:#fff;--bg-elevated:#fff;--bg-secondary:#f4f6fa;--text-primary:#18202f;--text-secondary:#5d6779;--border:#dce0e8;--accent:#2365dc;--on-accent:#fff}}</style>
<script>window.__skew=0;const n0=Date.now.bind(Date);Date.now=()=>n0()+window.__skew;document.cookie='ov_session=a-cookie';window.__went=[];
window.__unreadDone=0;const f0=window.fetch;window.fetch=(...a)=>{const q=f0(...a);if(String(a[0]&&(a[0].url||a[0])).includes('/session-reports/unread')){const d=()=>setTimeout(()=>window.__unreadDone++,0);q.then(d,d);}return q;};
addEventListener('click',(e)=>{const a=e.target.closest&&e.target.closest('a.ovdk-report-row');if(a){e.preventDefault();window.__went.push(a.href);}},true);</script></head>
<body><div id="navbar-mount"></div><main><p>Your tasks.</p></main>
<script src="/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'codes', brandName: 'OpenVibe.Codes', notifications: false, dockApiBase: location.origin, dockChatBase: location.origin, dockAgentBase: location.origin,
  ${badge ? 'dockReportBadge: true,' : ''} token: 'tok_user', user: { id: 7, subject: 'usr_ada', username: 'ada', display_name: 'Ada', avatar_url: null },
  links: [{ label: 'Tasks', href: '/', icon: 'fa-list' }] });</script></body></html>`;

const report = (id, extra = {}) => ({ id, url: `https://openvibe.report/s/${id}`, title: `Session ${id}`, source: 'codes', outcome: 'done', ...extra });
let answer, queue = [], sent = 0;
const asked = [], held = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(u.searchParams.get('badge') === '1')); }
    if (u.pathname === '/api/frame/session-reports/unread') {
        asked.push({ auth: req.headers.authorization || null, cookie: req.headers.cookie || null });
        // The other account's read fails (Report away): nothing newer stands between it and the last account's late answer.
        const a = queue.length ? queue.shift() : req.headers.authorization === 'Bearer tok_other' ? { status: 502, body: { error: 'bad_gateway' } } : answer;
        // hold: the answer waits until the test lets it go (held.shift()()).
        const go = () => { json(a.status, a.body); sent++; };
        return a.hold ? held.push(go) : setTimeout(go, a.delay || 0);
    }
    if (u.pathname === '/api/v1/me/dock') return json(200, { state: { tab: 'vibe' }, counts: { running: 0, waiting: 0 } });
    if (u.pathname === '/api/v1/me/actions') return json(200, { counts: { running: 0, waiting: 0 }, buckets: { waiting: [], running: [], scheduled: [], done: [], failed: [] } });
    if (u.pathname === '/api/v1/me/actions/skills') return json(200, { listings: [] });
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    return json(404, {});
});

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, what, ms = 15000) {
    const end = Date.now() + ms;
    for (;;) {
        const v = await p.evaluate(expr);
        if (v) return v;
        if (Date.now() > end) throw new Error(`timed out: ${what}`);
        await pause(60);
    }
}
async function asks(n, ms = 8000) {
    const end = Date.now() + ms;
    while (asked.length <= n) { if (Date.now() > end) throw new Error(`timed out: read ${n + 1} never came`); await pause(30); }
}
const BUTTON = "[...document.querySelectorAll('#openvibe-search-btn, #openvibe-burger.ovnav-orb')].find((x) => x.getBoundingClientRect().width > 0)";
const STATUS = `(() => { const b = ${BUTTON}; if (!b || !b.getAttribute('data-ov-status')) return null; const c = b.querySelector('.ovnav-st');
    return { tone: b.getAttribute('data-ov-status'), label: b.getAttribute('data-ov-tip'), aria: b.getAttribute('aria-label'), text: c ? c.textContent : '' }; })()`;
const TONE = `(((${STATUS}) || {}).tone || '')`;
const ROW = '.ovs.is-open .ovdk-report:not([hidden]) a.ovdk-report-row';
// The page's clock moves on (past the badge's 20 s between reads) and the tab is shown again: the badge reads again.
const AGAIN = (ms = 25000) => `(window.__skew += ${ms}, document.dispatchEvent(new Event('visibilitychange')), true)`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-dock-badge-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) for (const scheme of ['dark', 'light']) {
            const at = `${width}px ${scheme}`;
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 860 });
            await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });

            // Off by default: never asked, never shown.
            answer = { status: 200, body: { unread: 1, report: report('rps_a') } }; queue = []; asked.length = 0;
            await p.goto(`${base}/page`, { maxMs: 5000 });
            await until(p, '!!window.OpenVibeDock', 'the Dock');
            await pause(600);
            assert.strictEqual(asked.length, 0, `${at}: a site that did not turn it on never asks`);
            assert.strictEqual(await p.evaluate(TONE), '', `${at}: and shows nothing`);

            // On: the number, in words and in the accent.
            answer = { status: 200, body: { unread: 2, report: report('rps_a') } };
            await p.goto(`${base}/page?badge=1`, { maxMs: 5000 });
            await until(p, `${TONE} === 'report'`, 'the badge');
            const s = await p.evaluate(STATUS);
            assert.strictEqual(s.text, '2', `${at}: the badge carries the number`);
            assert.strictEqual(s.label, '2 new session reports: tap to see them', `${at}: and says it in words`);
            assert.ok(/: 2 new session reports: tap to see them$/.test(s.aria), `${at}: to a screen reader too (${s.aria})`);
            assert.deepStrictEqual(asked[0], { auth: 'Bearer tok_user', cookie: null }, `${at}: the person's token goes, the cookie does not`);
            const look = await p.evaluate(`(() => { const c = (${BUTTON}).querySelector('.ovnav-st'); const probe = document.createElement('i'); probe.style.background = 'var(--accent-strong, var(--accent, #3b82f6))'; document.body.append(probe);
                const want = getComputedStyle(probe).backgroundColor; probe.remove(); return { bg: getComputedStyle(c).backgroundColor, want, over: document.documentElement.scrollWidth - innerWidth }; })()`);
            assert.strictEqual(look.bg, look.want, `${at}: the badge takes the theme's accent`);
            assert.ok(look.over <= 0, `${at}: no sideways scroll (${look.over})`);

            // A failed read keeps it; a 200 that is not Report's answer is a failed read too.
            for (const a of [{ status: 502, body: { error: 'bad_gateway' } }, { status: 200, body: { error: 'other' } }]) {
                const n = asked.length; answer = a;
                await p.evaluate(AGAIN()); await asks(n); await pause(250);
                assert.strictEqual(await p.evaluate(TONE), 'report', `${at}: ${a.status} ${JSON.stringify(a.body)} is not "nothing unread"`);
            }

            // A tap on the button opens the menu on Agents, where the row is; following the row clears the badge.
            answer = { status: 200, body: { unread: 1, report: report('rps_a') } };
            await p.evaluate(`(${BUTTON}).click()`);
            await until(p, `!!document.querySelector('${ROW}')`, 'the report row in the open menu');
            assert.strictEqual(await p.evaluate(`document.querySelector('.ovs.is-open .ovdk [data-panel]:not([hidden])').dataset.panel`), 'agent', `${at}: the button opened Agents`);
            assert.strictEqual(Number(await p.evaluate('window.__ovNeedsYou')) || 0, 0, `${at}: a report is not an agent waiting for you`);
            await until(p, `(${STATUS} || {}).text === '1'`, 'the row and the badge keep one mark');
            await p.evaluate(`document.querySelector('${ROW}').click()`);
            assert.deepStrictEqual(await p.evaluate('window.__went'), ['https://openvibe.report/s/rps_a'], `${at}: the row follows the report`);
            await until(p, `${TONE} === ''`, 'the badge goes once the row is followed');
            // Closed and opened again while Report still names it: it stays gone, on the button and in the menu.
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await until(p, "!document.querySelector('.ovs.is-open')", 'the menu closes');
            let n = asked.length;
            await p.evaluate(AGAIN()); await asks(n); await pause(250);
            assert.strictEqual(await p.evaluate(TONE), '', `${at}: a read that still names it keeps the badge away`);
            n = asked.length;
            await p.evaluate("OpenVibeDock.open({ tab: 'agent' })"); await asks(n); await pause(300);
            assert.strictEqual(await p.evaluate(`!!document.querySelector('${ROW}')`), false, `${at}: and the row`);
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await until(p, "!document.querySelector('.ovs.is-open')", 'the menu closes');

            // The next one shows; a refusal clears it.
            answer = { status: 200, body: { unread: 1, report: report('rps_b') } };
            await p.evaluate(AGAIN());
            await until(p, `(${STATUS} || {}).label === 'A new session report: tap to see it'`, 'the next report');
            answer = { status: 401, body: { error: 'unauthorized' } };
            await p.evaluate(AGAIN());
            await until(p, `${TONE} === ''`, 'a refusal clears it');

            // Two reads at once: the older answer (one unread) arrives last and does not bring back what the newer cleared.
            answer = { status: 200, body: { unread: 1, report: report('rps_c') } };
            await p.evaluate(AGAIN()); await until(p, `${TONE} === 'report'`, 'rps_c');
            n = asked.length;
            queue = [{ status: 200, body: { unread: 1, report: report('rps_old') }, delay: 700 }, { status: 200, body: { unread: 0, report: null } }];
            await p.evaluate(AGAIN()); await asks(n);
            await p.evaluate(AGAIN()); await asks(n + 1);
            await until(p, `${TONE} === ''`, 'the newer read clears it');
            await pause(1000);
            assert.strictEqual(await p.evaluate(TONE), '', `${at}: the older answer, arriving last, is thrown away`);

            // Two reads at once and the newer one fails, as the badge's own read or as the open menu's row: the badge keeps
            // its number, and the older answer (one unread), let go only after the newer failure was taken in, does not
            // change it. A last good read shows whether the older answer ever painted.
            answer = { status: 200, body: { unread: 2, report: report('rps_e') } };
            await p.evaluate(AGAIN()); await until(p, `(${STATUS} || {}).text === '2'`, 'rps_e, two unread');
            for (const [newer, last] of [['badge', 3], ['row', 4]]) {
                const was = (await p.evaluate(STATUS)).text;
                n = asked.length; held.length = 0;
                queue = [{ status: 200, body: { unread: 1, report: report('rps_e') }, hold: true }];
                answer = { status: 502, body: { error: 'bad_gateway' } };
                await p.evaluate(AGAIN()); await asks(n);
                const done = await p.evaluate('window.__unreadDone');
                if (newer === 'badge') await p.evaluate(AGAIN());
                else await p.evaluate("OpenVibeDock.open({ tab: 'agent' })");
                await asks(n + 1);
                await until(p, `window.__unreadDone > ${done}`, `the newer ${newer} read failed`);
                if (newer === 'row') {
                    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await until(p, "!document.querySelector('.ovs.is-open')", 'the menu closes');
                }
                assert.strictEqual((await p.evaluate(STATUS) || {}).text, was, `${at}: a failed newer ${newer} read keeps the badge`);
                await p.evaluate(`window.__seen = []; window.__seenObs && window.__seenObs.disconnect(); window.__seenObs = new MutationObserver(() => { window.__seen.push((${STATUS} || {}).text || ''); });
                    window.__seenObs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-ov-status', 'aria-label'] })`);
                const out = sent; held.shift()();
                assert.strictEqual(sent, out + 1, 'the older answer went out');
                answer = { status: 200, body: { unread: last, report: report('rps_e') } };
                await p.evaluate(AGAIN()); await until(p, `(${STATUS} || {}).text === '${last}'`, `the last good read (${last})`);
                const seen = await p.evaluate('(window.__seenObs.disconnect(), window.__seen)');
                assert.ok(!seen.includes('1'), `${at}: after a failed newer ${newer} read, the older count never painted (${seen.join(',')})`);
            }

            // The account changes while the last account's badge is on the button and a read of theirs waits, and the
            // next account's own read fails: the badge goes at the switch, and the late answer never shows on the next.
            answer = { status: 200, body: { unread: 1, report: report('rps_ada') } };
            await p.evaluate(AGAIN()); await until(p, `${TONE} === 'report'`, 'rps_ada');
            n = asked.length;
            queue = [{ status: 200, body: { unread: 1, report: report('rps_ada_late') }, delay: 1500 }];
            await p.evaluate(AGAIN()); await asks(n);
            await p.evaluate("OpenVibeDock.mount({ token: () => 'tok_other', me: 'bea', meSubject: 'usr_bea' }); window.__tones = []; new MutationObserver(() => { const b = " + BUTTON + "; window.__tones.push(b && b.getAttribute('data-ov-status') || ''); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-ov-status'] })");
            assert.strictEqual(await p.evaluate(TONE), '', `${at}: the last account's badge goes at the switch`);
            await pause(2000);
            assert.ok(!(await p.evaluate('window.__tones')).includes('report'), `${at}: never shown to the next account`);
            assert.strictEqual(await p.evaluate(TONE), '', `${at}: nothing shows for the next account`);

            // A 404 (a Network without the route): not asked again for an hour.
            n = asked.length; answer = { status: 404, body: { error: 'not_found' } };
            await p.goto(`${base}/page?badge=1`, { maxMs: 5000 });
            await until(p, '!!window.OpenVibeDock', 'the Dock'); await asks(n); await pause(250);
            n = asked.length;
            answer = { status: 200, body: { unread: 1, report: report('rps_d') } };
            await p.evaluate(AGAIN(30 * 60000)); await pause(400);
            assert.strictEqual(asked.length, n, `${at}: half an hour after a 404, not asked again`);
            await p.evaluate(AGAIN(31 * 60000));
            await until(p, `${TONE} === 'report'`, 'asked again after an hour');
            await p.evaluate("localStorage.removeItem('ov-dock-report-off')");
            await context.dispose();
        }
        console.log('dock-report-badge-chrome: off by default; on, the unread report is a badge that opens Agents, goes once followed, and failed, late, stale or other-account answers never change it wrongly, at 390 and 1280 px, dark and light');
    } finally { await browser.close().catch(() => {}); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
