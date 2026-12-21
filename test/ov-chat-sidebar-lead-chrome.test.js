'use strict';
const serveCss = require('./helpers/serve-css');
// OpenVibeChatEmbed: when the framed Chat page has its own sidebar (the panel icon left of Global chat), the host's
// shared navbar shows it as its page-level leading button, left of the site mark, only while that embedded Chat page
// is actually visible on the current route and the shared navbar's lead slot really works. In real Chrome, with a
// stand-in Chat on another origin and the real Shared navbar + nav-slots + ov-chat-embed.js:
//   - the host button is 44x44 at 390 and 1280, first in the brand left of the mark, and the bar does not overflow;
//   - home route hides/removes it and acks inactive, Back restores it; direct non-chat entry and hidden/zero-rect/
//     visibility-hidden frames show no slot; a plain page and a host without chat leave no slot;
//   - the host button's aria-controls points to a local host iframe id, never #oc-global-nav in the Chat document;
//   - keyboard opens, Escape/close/backdrop inside the frame close, aria-expanded follows and focus returns to the host
//     button;
//   - only a real working shared navbar gets active:true, after the button exists; old/navbar-less hosts, failed lead
//     insertion, removed navbars and a legacy Chat embed keep their own opener and never get hidden by the host.
// Skipped without Chrome.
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
const chatOrigin = () => `http://127.0.0.1:${chatPort}`;
const FILES = new Set(['navbar.js', 'nav-slots.js', 'ov-chat-embed.js']);

const chatDoc = (legacy, host) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#10151f;color:#e8edf6;font:14px system-ui}
#oc-global-nav-toggle{position:fixed;left:8px;top:8px;width:120px;height:32px;z-index:20}
#oc-global-nav{position:fixed;inset:0;z-index:10}
#drawer-backdrop{position:absolute;inset:0;background:rgba(0,0,0,.45)}
#drawer-panel{position:absolute;left:0;top:0;bottom:0;width:160px;background:#1c2433;padding:8px;box-sizing:border-box}
#drawer-close{width:120px;height:32px}
</style></head><body>
<button id="oc-global-nav-toggle" type="button" aria-controls="oc-global-nav" aria-expanded="false">Chat navigation</button>
<nav id="oc-global-nav" hidden aria-label="Chat navigation">
    <div id="drawer-backdrop"></div>
    <div id="drawer-panel"><button id="drawer-close" type="button">Close</button><p>Global</p></div>
</nav>
<p id="page">chat page</p>
<script>
var HOST = ${JSON.stringify(host)};
var LEGACY = ${legacy ? 'true' : 'false'};
var open = false, hostActive = false, hostOpen = false, toggles = 0, acks = [];
var toggle = document.getElementById('oc-global-nav-toggle');
var drawer = document.getElementById('oc-global-nav');
var closeBtn = document.getElementById('drawer-close');
var backdrop = document.getElementById('drawer-backdrop');
function sendSidebar() { parent.postMessage({ type: 'ov-chat-sidebar', available: true, label: 'Chat navigation', open: open }, HOST); }
function setOpen(v) {
    if (open === v) return;
    open = v;
    drawer.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) { try { closeBtn.focus(); } catch (e) {} }
    sendSidebar();
}
toggle.addEventListener('click', function () { setOpen(!open); });
closeBtn.addEventListener('click', function () { setOpen(false); });
backdrop.addEventListener('click', function () { setOpen(false); });
document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); }
});
window.addEventListener('message', function (e) {
    if (e.origin !== HOST || e.source !== parent || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'ov-chat-sidebar-toggle') { toggles++; setOpen(!open); }
    else if (e.data.type === 'ov-chat-sidebar-host') {
        hostActive = e.data.active === true;
        hostOpen = e.data.open === true;
        acks.push({ active: hostActive, open: hostOpen });
        if (!LEGACY) toggle.hidden = hostActive;
        parent.postMessage({ type: 'test-host-ack-seen', active: hostActive, open: hostOpen }, HOST);
    } else if (e.data.type === 'test-report') {
        var tr = toggle.getBoundingClientRect();
        parent.postMessage({
            type: 'test-report', path: location.pathname, open: open, drawerHidden: drawer.hidden,
            activeElement: document.activeElement && (document.activeElement.id || document.activeElement.tagName),
            hostActive: hostActive, hostOpen: hostOpen, toggles: toggles, acks: acks.slice(),
            openerPresent: !!toggle, openerHiddenAttr: toggle.hidden,
            openerVisible: !toggle.hidden && getComputedStyle(toggle).display !== 'none' && toggle.getClientRects().length > 0 && tr.width > 0,
            innerHasGlobalNav: !!document.getElementById('oc-global-nav'),
            toggleControls: toggle.getAttribute('aria-controls'),
        }, HOST);
    }
});
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, HOST);
sendSidebar();
</script></body></html>`;

const plainDoc = (host) => `<!doctype html><body><p id="page">plain</p><script>
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, ${JSON.stringify(host)});
</script></body></html>`;

const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (u.pathname === '/embed/app') {
        const raw = u.searchParams.get('path') || '/';
        const target = /^\/(?!\/)[\w\-./?=&]*$/.test(raw) ? raw : '/';
        return res.end(`<!doctype html><script>location.replace(${JSON.stringify(target)});</script>`);
    }
    if (u.pathname === '/plain') return res.end(plainDoc(hostOrigin()));
    return res.end(chatDoc(u.pathname === '/legacy', hostOrigin()));
});

const hostDoc = (cfg) => {
    const chatBase = chatOrigin();
    const nav = cfg.nav || 'real';
    const navScripts = nav === 'real' ? '<script src="/navbar.js"></script>'
        : nav === 'old' ? '<script>window.OpenVibeNavbar = { init: function () {}, getElement: function () { return null; } };</script>'
            : nav === 'fail' ? `<script>
window.__leadCalls = 0; window.__leadRemoved = 0;
window.OpenVibeNavbar = {
    getElement: function () { return document.getElementById('fake-nav'); },
    lead: function (spec) {
        window.__leadCalls++;
        var b = document.createElement('button');
        b.type = 'button'; b.id = 'ovnav-lead'; b.className = 'ovnav-slot ovnav-lead'; b.hidden = true;
        b.setAttribute('aria-label', spec.label || '');
        if (spec.controls) b.setAttribute('aria-controls', spec.controls);
        b.setAttribute('aria-expanded', spec.expanded ? 'true' : 'false');
        var brand = document.getElementById('fake-brand');
        if (brand) brand.appendChild(b);
        return { set: function () {}, remove: function () { window.__leadRemoved++; if (b.parentNode) b.parentNode.removeChild(b); } };
    }
};
</script>`
                : nav === 'throw' ? `<script>
window.__leadCalls = 0;
window.OpenVibeNavbar = {
    getElement: function () { return document.getElementById('fake-nav'); },
    lead: function () { window.__leadCalls++; throw new Error('lead slot failed'); }
};
</script>` : '';
    const navMarkup = '<div id="nav"></div>';
    const navInit = nav === 'real' ? `<script>
OpenVibeNavbar.init({ mount: '#nav', site: 'live', siteName: 'Live', dock: false, messages: false, links: [] });
</script>` : '';
    const fakeSetup = nav === 'fail' || nav === 'throw'
        ? `<script>document.getElementById('nav').innerHTML = '<div id="fake-nav" class="openvibe-navbar"><div class="openvibe-navbar-brand" id="fake-brand"></div></div>';</script>`
        : '';
    const mount = cfg.mountPath ? `<script>
window.__handle = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: ${JSON.stringify(chatBase)}, path: ${JSON.stringify(cfg.mountPath)}, token: async () => null });
</script>` : '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>
html,body{margin:0;height:100%;font:14px system-ui;background:#0b0f1a;color:#e8edf6}
#main{height:calc(100vh - 53px)}
#chat-page,#home-page{height:100%}
#chat-page[hidden],#home-page[hidden]{display:none}
#box{width:100%;height:100%}
#home-page{padding:16px}
#route-links a{color:#8ab4ff}
</style></head><body>${navMarkup}
<div id="main">
    <section id="home-page"><h1>Home</h1><div id="route-links"><a id="to-home" href="/">Home</a> <a id="to-chat" href="/chat">Chat</a></div></section>
    <section id="chat-page"><div id="box"></div></section>
</div>
<script>
window.__hostAcks = []; window.__sidebar = []; window.__reports = [];
window.fetch = async function () { return new Response('{}', { status: 404 }); };
function __leadSnap() {
    var lead = document.getElementById('ovnav-lead');
    var r = lead && lead.getBoundingClientRect();
    return {
        hasLead: !!lead,
        visible: !!(lead && getComputedStyle(lead).display !== 'none' && lead.getClientRects().length && r && r.width > 0 && r.height > 0),
        controls: lead && lead.getAttribute('aria-controls'), expanded: lead && lead.getAttribute('aria-expanded'),
        inNav: !!(lead && lead.closest('.openvibe-navbar')),
    };
}
window.addEventListener('message', function (e) {
    if (!e.data || typeof e.data !== 'object') return;
    if (e.origin !== ${JSON.stringify(chatBase)}) return;
    if (e.data.type === 'test-host-ack-seen') {
        var snap = __leadSnap();
        snap.active = e.data.active === true; snap.open = e.data.open === true; snap.path = location.pathname;
        window.__hostAcks.push(snap);
    } else if (e.data.type === 'ov-chat-sidebar') {
        window.__sidebar.push({ available: e.data.available, label: e.data.label, open: e.data.open, path: location.pathname });
    } else if (e.data.type === 'test-report') {
        window.__reports.push(e.data);
    }
});
</script>
${navScripts}
<script src="/ov-chat-embed.js"></script>
${fakeSetup}
${navInit}
<script>
var chatPath = ${JSON.stringify(cfg.chatPath)};
function route() {
    var chat = location.pathname === chatPath;
    var home = document.getElementById('home-page'), cp = document.getElementById('chat-page');
    if (home) home.hidden = chat;
    if (cp) cp.hidden = !chat;
}
window.__route = route;
['to-home', 'to-chat'].forEach(function (id) {
    var a = document.getElementById(id);
    if (!a) return;
    a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        history.pushState({}, '', a.getAttribute('href'));
        route();
    });
});
window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);
route();
</script>
${mount}
</body></html>`;
};

const hostPages = {
    '/': { chatPath: '/chat', mountPath: '/chat', nav: 'real' },
    '/chat': { chatPath: '/chat', mountPath: '/chat', nav: 'real' },
    '/nochat': { chatPath: '/chat', mountPath: null, nav: 'real' },
    '/oldnav': { chatPath: '/oldnav', mountPath: '/chat', nav: 'old' },
    '/faillead': { chatPath: '/faillead', mountPath: '/chat', nav: 'fail' },
    '/throwlead': { chatPath: '/throwlead', mountPath: '/chat', nav: 'throw' },
    '/legacyhost': { chatPath: '/legacyhost', mountPath: '/legacy', nav: 'real' },
    '/slowhost': { chatPath: '/slowhost', mountPath: '/chat', nav: 'real' },
};

const host = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (FILES.has(p.slice(1))) {
        const serve = () => {
            res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
            res.end(fs.readFileSync(path.join(ROOT, p.slice(1))));
        };
        if (p === '/nav-slots.js' && /\/slowhost$/.test(new URL(req.headers.referer || 'http://x').pathname)) return void setTimeout(serve, 500);
        return serve();
    }
    if (/^\/[a-z0-9-]+\.js$/.test(p)) {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        return res.end('/* optional shared helper not under test */');
    }
    if (/^\/[a-z0-9-]+\.woff2$/.test(p)) {
        res.writeHead(200, { 'content-type': 'font/woff2' });
        return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(hostDoc(hostPages[p] || hostPages['/']));
});

const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (p, expr, ms = 4000, what = expr) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (await p.evaluate(expr)) return;
        await pause(50);
    }
    throw new Error('Timed out: ' + what);
};
const key = async (p, k) => {
    const codes = { Enter: 13, Escape: 27 };
    const ev = { key: k, code: k, windowsVirtualKeyCode: codes[k], nativeVirtualKeyCode: codes[k] };
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...ev, ...(k === 'Enter' ? { text: '\r' } : {}) });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
};
const mouseClick = async (p, x, y) => {
    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
async function chatReport(p) {
    const n = await p.evaluate('window.__reports.length');
    await p.evaluate(`window.__handle.frame.contentWindow.postMessage({ type: 'test-report' }, ${JSON.stringify(chatOrigin())})`);
    await until(p, `window.__reports.length > ${n}`, 3000, 'a report from Chat inside the frame');
    return JSON.parse(await p.evaluate('JSON.stringify(window.__reports[window.__reports.length - 1])'));
}

const SHAPE = `(() => {
    const bar = document.querySelector('.openvibe-navbar');
    const lead = document.getElementById('ovnav-lead');
    const brand = bar && bar.querySelector('.openvibe-navbar-brand');
    const mark = brand && brand.querySelector('#openvibe-brand-btn, .flame, .name');
    const name = brand && brand.querySelector('.name');
    const right = bar && bar.querySelector('.openvibe-navbar-right');
    const r = lead && lead.getBoundingClientRect();
    const mr = mark && mark.getBoundingClientRect();
    const br = brand && brand.getBoundingClientRect();
    const rr = right && right.getBoundingClientRect();
    const barR = bar && bar.getBoundingClientRect();
    const rightRects = right ? [...right.children].map((el) => el.getBoundingClientRect()).filter((x) => x.width > 0) : [];
    const lastRight = rightRects.length ? Math.max(...rightRects.map((x) => x.right)) : (rr ? rr.right : 0);
    return {
        w: r ? r.width : 0, h: r ? r.height : 0,
        inNav: !!(lead && lead.closest('.openvibe-navbar')),
        first: !!(brand && lead && brand.firstElementChild === lead),
        leftOfMark: !!(r && mr && r.right <= mr.left + 1),
        wide: document.documentElement.scrollWidth <= innerWidth,
        scrollW: document.documentElement.scrollWidth,
        brandRight: br ? br.right : 0, rightLeft: rr ? rr.left : 0,
        lastRight: lastRight || 0, barRight: barR ? barR.right : 0,
        nameClipped: !!(name && name.scrollWidth > name.clientWidth + 1),
    };
})()`;

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-sidebar-lead-'));
    const browser = await h.launch({ tmpDir });
    let failed = 0;
    const check = async (name, fn) => {
        try { await fn(); console.log('  ok  ' + name); }
        catch (e) { failed++; console.log('  FAIL ' + name + '\n' + (e && e.stack || e)); }
    };
    const fresh = async (width = 390, height = 844) => {
        const p = await h.openPage(browser, await browser.newContext(), { width, height });
        const errors = [];
        p.on('Runtime.exceptionThrown', (ev) => {
            const d = (ev && ev.exceptionDetails) || {};
            errors.push(String((d.exception && d.exception.description) || d.text || 'exception'));
        });
        return { p, errors };
    };
    try {
        await check('target size: Chat opener is >=44x44 at 390 and 1280, first in the brand, no navbar overflow', async () => {
            const { p, errors } = await fresh(390, 844);
            try {
                assert.strictEqual(await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 }), true, 'host chat page opens');
                await until(p, "!!document.getElementById('ovnav-lead')", 5000, 'the chat sidebar is the navbar lead');
                for (const width of [390, 1280]) {
                    if (width !== 390) {
                        await p.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
                        await pause(150);
                    }
                    const s = await p.evaluate(SHAPE);
                    assert.ok(s.w >= 44 && s.h >= 44, `${width}px: Chat opener is ${s.w}x${s.h}, expected at least 44x44`);
                    assert.strictEqual(s.inNav, true, `${width}px: the opener is inside .openvibe-navbar`);
                    assert.strictEqual(s.first, true, `${width}px: the opener is first in the brand, left of the mark`);
                    assert.strictEqual(s.leftOfMark, true, `${width}px: the opener sits left of the site mark`);
                    assert.strictEqual(s.wide, true, `${width}px: the page has no sideways scroll (${s.scrollW} > ${width})`);
                    assert.ok(s.brandRight <= s.rightLeft + 1, `${width}px: brand does not collide with right group (${s.brandRight} > ${s.rightLeft})`);
                    assert.ok(s.lastRight <= s.barRight + 1, `${width}px: right group stays in the bar (${s.lastRight} > ${s.barRight})`);
                    assert.strictEqual(s.nameClipped, false, `${width}px: the site name is not clipped`);
                }
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('route exit to Home removes the slot and acks inactive; Back restores visible Chat', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead')", 5000, 'chat route shows the slot');
                let rep = await chatReport(p);
                const toggles = rep.toggles;
                await p.evaluate("document.getElementById('to-home').click(), 1");
                await until(p, "location.pathname === '/' && !document.getElementById('ovnav-lead')", 4000, 'Home removes the slot');
                await until(p, "window.__hostAcks.length && window.__hostAcks[window.__hostAcks.length - 1].active === false", 3000, 'route exit acks inactive');
                const exit = JSON.parse(await p.evaluate('JSON.stringify(window.__hostAcks[window.__hostAcks.length - 1])'));
                assert.strictEqual(exit.hasLead, false, 'the lead is gone before the inactive ack');
                rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.strictEqual(rep.openerHiddenAttr, false, 'route exit restores the in-frame opener state');
                assert.strictEqual(rep.toggles, toggles, 'route exit did not toggle the hidden Chat drawer');
                await p.evaluate('history.back(), 1');
                await until(p, "location.pathname === '/chat' && !!document.getElementById('ovnav-lead')", 4000, 'Back restores the slot');
                await until(p, "window.__hostAcks[window.__hostAcks.length - 1].active === true", 3000, 'Back acks active');
                rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, true);
                assert.strictEqual(rep.openerHiddenAttr, true);
                assert.strictEqual(rep.toggles, toggles, 'Back did not toggle the drawer');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('direct non-chat entry keeps no slot while hidden; showing the chat route adds it', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/`, { maxMs: 6000 });
                await until(p, "window.__sidebar.length > 0", 4000, 'Chat sends its sidebar message while hidden on a direct non-chat entry');
                await pause(400);
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'no Chat slot on a non-chat direct entry');
                await until(p, "window.__hostAcks.some((a) => a.active === false && !a.hasLead)", 4000, 'hidden direct entry acks inactive');
                assert.strictEqual(await p.evaluate("window.__hostAcks.some((a) => a.active === true)"), false, 'never acks active on the hidden route');
                let rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.strictEqual(rep.openerHiddenAttr, false);
                await p.evaluate("document.getElementById('to-chat').click(), 1");
                await until(p, "location.pathname === '/chat' && !!document.getElementById('ovnav-lead')", 4000, 'showing the chat route adds the slot');
                await until(p, "window.__hostAcks[window.__hostAcks.length - 1].active === true", 3000, 'shown route acks active');
                rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, true);
                assert.strictEqual(rep.openerHiddenAttr, true);
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('iframe hidden/zero-rect/visibility-hidden and route/visibility events hide and restore the slot', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead')", 5000);
                const zero = await p.evaluate(`(() => {
                    document.getElementById('box').style.display = 'none';
                    window.dispatchEvent(new HashChangeEvent('hashchange'));
                    return !document.getElementById('ovnav-lead');
                })()`);
                assert.strictEqual(zero, true, 'hashchange re-check sees a zero-rect iframe and removes the slot');
                await until(p, "window.__hostAcks[window.__hostAcks.length - 1].active === false", 3000);
                let rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.strictEqual(rep.openerHiddenAttr, false);
                await p.evaluate("document.getElementById('box').style.display = ''; window.dispatchEvent(new Event('resize')); 1");
                await until(p, "!!document.getElementById('ovnav-lead') && window.__hostAcks[window.__hostAcks.length - 1].active === true", 4000, 'resize re-check restores the slot');
                const hidden = await p.evaluate(`(() => {
                    document.getElementById('chat-page').style.visibility = 'hidden';
                    document.dispatchEvent(new Event('visibilitychange'));
                    return !document.getElementById('ovnav-lead');
                })()`);
                assert.strictEqual(hidden, true, 'visibilitychange re-check sees a visibility-hidden ancestor and removes the slot');
                await p.evaluate("document.getElementById('chat-page').style.visibility = ''; window.dispatchEvent(new PopStateEvent('popstate')); 1");
                await until(p, "!!document.getElementById('ovnav-lead') && window.__hostAcks[window.__hostAcks.length - 1].active === true", 4000, 'popstate re-check restores the slot');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('new host: active:true only after a local, visible, working lead exists; aria-controls is local', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/slowhost`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead')", 5000, 'the delayed shared navbar lead appears');
                const aria = await p.evaluate(`(() => {
                    const lead = document.getElementById('ovnav-lead');
                    const frame = window.__handle.frame;
                    const controls = lead.getAttribute('aria-controls');
                    return {
                        controls, frameId: frame.id,
                        targetIsFrame: !!controls && controls === frame.id && document.getElementById(controls) === frame,
                        innerIdInHost: !!document.getElementById('oc-global-nav'),
                        expanded: lead.getAttribute('aria-expanded'),
                        label: lead.getAttribute('aria-label'), tag: lead.tagName,
                    };
                })()`);
                assert.notStrictEqual(aria.controls, 'oc-global-nav', 'host aria-controls never points into the Chat document');
                assert.ok(aria.controls, 'host button has a local aria-controls target');
                assert.strictEqual(aria.frameId, aria.controls, 'host iframe carries the local target id');
                assert.strictEqual(aria.targetIsFrame, true, 'aria-controls resolves to the host iframe element in the host document');
                assert.strictEqual(aria.innerIdInHost, false);
                assert.strictEqual(aria.expanded, 'false');
                assert.strictEqual(aria.label, 'Chat navigation');
                assert.strictEqual(aria.tag, 'BUTTON');
                await until(p, "window.__hostAcks.some((a) => a.active === true)", 4000, 'active ack arrives after the delayed lead is inserted');
                const acks = JSON.parse(await p.evaluate('JSON.stringify(window.__hostAcks)'));
                const active = acks.filter((a) => a.active);
                assert.ok(active.length > 0, 'new host confirms active');
                for (const a of active) {
                    assert.strictEqual(a.hasLead, true, 'active:true is sent only after #ovnav-lead exists');
                    assert.strictEqual(a.visible, true, 'active:true is sent only after the host button is visible');
                    assert.strictEqual(a.inNav, true, 'active:true is sent only for a button in the shared navbar');
                    assert.ok(a.controls && a.controls !== 'oc-global-nav', 'active ack host button has a local aria-controls target');
                    assert.strictEqual(a.expanded, a.open ? 'true' : 'false', 'active ack carries the matching expanded state');
                }
                const rep = await chatReport(p);
                assert.strictEqual(rep.innerHasGlobalNav, true, 'the Chat document still has #oc-global-nav; host controls uses a local id');
                assert.strictEqual(rep.hostActive, true);
                assert.strictEqual(rep.openerHiddenAttr, true);
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('keyboard opens; Escape, Close and backdrop inside frame close and return focus to host button', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead')", 5000);
                await p.evaluate("document.getElementById('ovnav-lead').focus(); 1");
                assert.strictEqual(await p.evaluate("document.activeElement === document.getElementById('ovnav-lead')"), true, 'host trigger is focused');
                await key(p, 'Enter');
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'true'", 4000, 'Enter on host button opens Chat drawer');
                await until(p, "document.activeElement === window.__handle.frame", 3000, 'focus moves into the Chat frame when the drawer opens');
                let rep = await chatReport(p);
                assert.strictEqual(rep.open, true);
                assert.strictEqual(rep.activeElement, 'drawer-close', 'the Chat drawer focuses its own close control');

                await key(p, 'Escape');
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'false'", 4000, 'Escape inside frame closes the drawer');
                await until(p, "document.activeElement === document.getElementById('ovnav-lead')", 4000, 'Escape inside frame returns focus to host trigger');
                rep = await chatReport(p);
                assert.strictEqual(rep.open, false, 'Escape closed the drawer inside the frame');
                assert.strictEqual(rep.hostOpen, false, 'host heard the closed state');
                assert.strictEqual(rep.acks[rep.acks.length - 1].open, false, 'closed ack carries open:false');

                const clickLead = async () => {
                    const at = await p.evaluate("(() => { const r = document.getElementById('ovnav-lead').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
                    await mouseClick(p, at.x, at.y);
                };
                await clickLead();
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'true'", 4000, 'clicking host button reopens the drawer');
                await until(p, "document.activeElement === window.__handle.frame", 3000);
                rep = await chatReport(p);
                assert.strictEqual(rep.hostOpen, true, 'opening ack carries open:true');
                let fr = await p.evaluate("(() => { const r = window.__handle.frame.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()");
                await mouseClick(p, fr.left + 68, fr.top + 24);
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'false'", 4000, 'Close inside frame closes the drawer');
                await until(p, "document.activeElement === document.getElementById('ovnav-lead')", 4000, 'Close inside frame returns focus to host trigger');
                rep = await chatReport(p);
                assert.strictEqual(rep.open, false);

                await clickLead();
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'true'", 4000, 'clicking host button reopens for backdrop');
                await until(p, "document.activeElement === window.__handle.frame", 3000);
                fr = await p.evaluate("(() => { const r = window.__handle.frame.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()");
                await mouseClick(p, fr.left + fr.width - 20, fr.top + fr.height / 2);
                await until(p, "document.getElementById('ovnav-lead').getAttribute('aria-expanded') === 'false'", 4000, 'backdrop click inside frame closes the drawer');
                await until(p, "document.activeElement === document.getElementById('ovnav-lead')", 4000, 'backdrop click returns focus to host trigger');
                rep = await chatReport(p);
                assert.strictEqual(rep.open, false);
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('old/navbar-less host: no slot, no active ack, Chat keeps its in-frame opener visible', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/oldnav`, { maxMs: 6000 });
                await until(p, "window.__sidebar.length > 0", 4000, 'Chat sends its sidebar message to the old host');
                await pause(300);
                assert.strictEqual(await p.evaluate("!!document.querySelector('.openvibe-navbar')"), false);
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'navbar-less host has no lead slot');
                let rep = await chatReport(p);
                assert.strictEqual(rep.openerPresent, true);
                assert.strictEqual(rep.openerHiddenAttr, false);
                assert.strictEqual(rep.openerVisible, true, 'the Chat opener stays visible until a working host button is confirmed');
                await until(p, "window.__hostAcks.some((a) => a.active === false && !a.hasLead)", 4000, 'old host sends inactive confirmation');
                assert.strictEqual(await p.evaluate("window.__hostAcks.some((a) => a.active === true)"), false, 'old host never acks active');
                rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.ok(rep.acks.every((a) => !a.active), 'Chat only received inactive host acks');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('legacy Chat embed on a working host keeps its own inline opener', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/legacyhost`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead') && window.__hostAcks.some((a) => a.active === true)", 5000, 'legacy embed still gets the host lead');
                const rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, true);
                assert.strictEqual(rep.openerPresent, true);
                assert.strictEqual(rep.openerHiddenAttr, false, 'legacy embed ignores the handshake and keeps its own opener');
                assert.strictEqual(rep.openerVisible, true, 'the host did not hide or remove the Chat frame opener');
                assert.ok(rep.acks.some((a) => a.active), 'legacy embed received active ack but keeps its own control');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('failed lead insertion/throw: no active ack and cleanup; removed navbar: inactive ack and cleanup', async () => {
            let { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/faillead`, { maxMs: 6000 });
                await until(p, "(window.__leadCalls || 0) > 0", 4000, 'broken host tries to insert a lead');
                await until(p, "(window.__leadRemoved || 0) > 0", 5000, 'failed insertion removes the unusable lead handle');
                await pause(300);
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'failed insertion leaves no lead button');
                assert.strictEqual(await p.evaluate("window.__hostAcks.some((a) => a.active === true)"), false, 'failed insertion never acks active');
                assert.ok(await p.evaluate("window.__hostAcks.some((a) => a.active === false && !a.hasLead)"), 'failed insertion sends inactive confirmation');
                const rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.strictEqual(rep.openerHiddenAttr, false);
                assert.strictEqual(rep.openerVisible, true);
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }

            ({ p, errors } = await fresh());
            try {
                await p.goto(`${hostOrigin()}/throwlead`, { maxMs: 6000 });
                await until(p, "(window.__leadCalls || 0) > 0", 4000, 'throwing lead host tries to insert');
                await until(p, "window.__hostAcks.some((a) => a.active === false && !a.hasLead)", 4000, 'throwing lead host sends inactive confirmation');
                await pause(300);
                assert.strictEqual(await p.evaluate("window.__hostAcks.some((a) => a.active === true)"), false, 'throwing lead insertion never acks active');
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false);
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }

            ({ p, errors } = await fresh());
            try {
                await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead') && window.__hostAcks[window.__hostAcks.length - 1].active === true", 5000);
                await p.evaluate("document.querySelector('.openvibe-navbar').remove(); 1");
                await until(p, "!document.getElementById('ovnav-lead') && window.__hostAcks[window.__hostAcks.length - 1].active === false", 4000, 'removed navbar cleans up slot and acks inactive');
                assert.strictEqual(await p.evaluate("window.__hostAcks[window.__hostAcks.length - 1].hasLead"), false);
                const rep = await chatReport(p);
                assert.strictEqual(rep.hostActive, false);
                assert.strictEqual(rep.openerHiddenAttr, false, 'Chat restores its in-frame opener state after navbar removal');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });

        await check('open(plain)/destroy remove the slot; a host page without chat has no slot', async () => {
            const { p, errors } = await fresh();
            try {
                await p.goto(`${hostOrigin()}/chat`, { maxMs: 6000 });
                await until(p, "!!document.getElementById('ovnav-lead')", 5000);
                await p.evaluate("window.__handle.open('/plain'), 1");
                await until(p, "!document.getElementById('ovnav-lead')", 4000, 'opening a plain Chat page leaves no slot');
                await p.evaluate("window.__handle.open('/chat'), 1");
                await until(p, "!!document.getElementById('ovnav-lead')", 5000, 'opening a chat page restores the slot');
                await p.evaluate('window.__handle.destroy(), 1');
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead') || document.querySelectorAll('.ov-chat-embed').length"), 0, 'destroy removes the slot and the frame');
                assert.strictEqual(await p.goto(`${hostOrigin()}/nochat`, { maxMs: 6000 }), true);
                await until(p, "!!document.getElementById('openvibe-brand-btn')", 4000, 'host navbar without chat opens');
                await pause(500);
                assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead')"), false, 'a host page without chat has no slot');
                assert.deepStrictEqual(errors, []);
            } finally { await p.close(); }
        });
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
    if (failed) { console.log(`${failed} failed`); process.exit(1); }
    console.log('ov-chat-sidebar-lead-chrome: Chat sidebar lead is route-gated, 44px, locally controlled, focus-returning and only active on a working shared navbar');
})().catch((err) => { console.error(err); process.exit(1); });
