'use strict';
const serveCss = require('./helpers/serve-css');
// OpenVibeChatEmbed: when the framed Chat page has its own sidebar (the panel icon left of Global chat), the host's
// shared navbar shows it as its page-level leading button, left of the site mark, only while that chat page is open.
// A click asks the frame to toggle the same sidebar; the frame's open state keeps the slot's aria-expanded true.
// In real Chrome, with a stand-in Chat on another origin and the real Shared navbar + ov-chat-embed.js:
//   - a plain page (no sidebar) has no slot; a chat page adds #ovnav-lead first in the brand, left of the mark;
//   - 390 px and 1280 px both show it; clicking posts ov-chat-sidebar-toggle and follows the frame's open state;
//   - navigating back to a plain page, destroy(), and a host page without chat leave no slot.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
assert.ok(require('../files').isBrowserFile('ov-chat-embed.js'), 'sites serve it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-chat-sidebar-lead-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0, chatPort = 0;
const hostOrigin = () => `http://127.0.0.1:${hostPort}`;
const FILES = new Set(['navbar.js', 'nav-slots.js', 'ov-chat-embed.js']);

const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (u.pathname === '/embed/app') {
        const raw = u.searchParams.get('path') || '/';
        const target = /^\/(?!\/)[\w\-./?=&]*$/.test(raw) ? raw : '/';
        return res.end(`<!doctype html><script>location.replace(${JSON.stringify(target)});</script>`);
    }
    const host = hostOrigin();
    if (u.pathname === '/chat') {
        return res.end(`<!doctype html><body><p id="page">chat page</p><script>
var host = ${JSON.stringify(host)};
var open = false;
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, host);
parent.postMessage({ type: 'ov-chat-sidebar', available: true, label: 'Chat navigation', open: false }, host);
window.addEventListener('message', function (e) {
    if (e.origin !== host || e.source !== window.parent || !e.data) return;
    if (e.data.type !== 'ov-chat-sidebar-toggle') return;
    open = !open;
    parent.postMessage({ type: 'ov-chat-sidebar', available: true, label: 'Chat navigation', open: open }, host);
});
</script>`);
    }
    return res.end(`<!doctype html><body><p id="page">plain</p><script>
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, ${JSON.stringify(host)});
</script>`);
});

const hostPage = (mount) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="nav"></div><div id="box" style="width:400px;height:300px"></div>
<script>window.__sidebar = []; window.addEventListener('message', function (e) { if (e.data && e.data.type === 'ov-chat-sidebar') window.__sidebar.push({ available: e.data.available, label: e.data.label, open: e.data.open }); });</script>
<script src="/navbar.js"></script><script src="/ov-chat-embed.js"></script>
<script>
OpenVibeNavbar.init({ mount: '#nav', site: 'chat', siteName: 'Chat', dock: false, messages: false, links: [] });
${mount ? `window.__handle = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: 'http://127.0.0.1:${chatPort}', path: '/plain', token: async () => null });` : ''}
</script></body></html>`;

const host = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (FILES.has(p.slice(1))) {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(ROOT, p.slice(1))));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(hostPage(p !== '/nochat'));
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (p, expr, ms = 6000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await p.evaluate(expr)) return; await pause(50); }
    throw new Error('Timed out: ' + expr);
};
const shape = `(() => {
    const lead = document.getElementById('ovnav-lead');
    const brand = document.querySelector('.openvibe-navbar-brand');
    const mark = brand && brand.querySelector('#openvibe-brand-btn, .flame, .name');
    const lr = lead && lead.getBoundingClientRect(), mr = mark && mark.getBoundingClientRect();
    return {
        inNav: !!(lead && lead.closest('.openvibe-navbar')), first: !!(brand && lead && brand.firstElementChild === lead),
        label: lead && lead.getAttribute('aria-label'), title: lead && lead.getAttribute('title'),
        controls: lead && lead.getAttribute('aria-controls'), expanded: lead && lead.getAttribute('aria-expanded'),
        sidebarIcon: !!(lead && lead.querySelector('.ovnav-sb-pane')),
        visible: !!(lead && lead.getClientRects().length && getComputedStyle(lead).display !== 'none'),
        leftOfMark: !!(lr && mr && lr.width > 20 && lr.height > 20 && lr.right <= mr.left + 1),
        wide: document.documentElement.scrollWidth <= innerWidth,
    };
})()`;

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-sidebar-lead-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        assert.strictEqual(await p.goto(`${hostOrigin()}/`, { maxMs: 8000 }), true, 'host page opens');
        await until(p, "!!document.getElementById('openvibe-brand-btn')");
        await pause(400);
        assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'no slot before a chat page with a sidebar is open');
        await p.evaluate("window.__handle.open('/chat')");
        await until(p, "!!document.getElementById('ovnav-lead')");
        for (const width of [390, 1280]) {
            if (width !== 390) {
                await p.send('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 800, deviceScaleFactor: 1, mobile: false });
                await pause(120);
            }
            const s = await p.evaluate(shape);
            assert.deepStrictEqual(s, {
                inNav: true, first: true, label: 'Chat navigation', title: 'Chat navigation',
                controls: 'oc-global-nav', expanded: 'false', sidebarIcon: true, visible: true, leftOfMark: true, wide: true,
            }, width + ' px: the chat sidebar is the navbar lead slot, left of the site mark');
        }
        await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
        await pause(80);
        await p.evaluate("document.getElementById('ovnav-lead').click()");
        await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'true'");
        const opened = await p.evaluate("JSON.stringify(window.__sidebar)");
        assert.deepStrictEqual(JSON.parse(opened).slice(-1)[0], { available: true, label: 'Chat navigation', open: true }, 'clicking the slot asks the frame to open its sidebar');
        await p.evaluate("document.getElementById('ovnav-lead').click()");
        await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'false'");
        const closed = await p.evaluate("JSON.stringify(window.__sidebar)");
        assert.deepStrictEqual(JSON.parse(closed).slice(-1)[0], { available: true, label: 'Chat navigation', open: false }, 'and closes it again');
        await p.evaluate("window.__handle.open('/plain')");
        await until(p, "!document.getElementById('ovnav-lead')");
        await pause(300);
        assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'a plain page leaves no slot');
        await p.evaluate("window.__handle.open('/chat')");
        await until(p, "!!document.getElementById('ovnav-lead')");
        await p.evaluate("window.__handle.destroy()");
        assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead') || document.querySelectorAll('.ov-chat-embed').length"), 0, 'destroy removes the slot and the frame');
        assert.strictEqual(await p.goto(`${hostOrigin()}/nochat`, { maxMs: 6000 }), true);
        await until(p, "!!document.getElementById('openvibe-brand-btn')");
        await pause(500);
        assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'a host page without chat has no slot');
        assert.deepStrictEqual(errors, []);
        console.log('ov-chat-sidebar-lead-chrome: the host navbar leads with Chat\'s sidebar only on a chat page, left of the mark, and toggles the frame');
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
