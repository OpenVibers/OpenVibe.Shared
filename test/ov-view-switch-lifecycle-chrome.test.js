'use strict';
// A long-lived Boost document must not keep the switches from pages it replaced.
// Run the published switch and Boost scripts against ordinary local HTML, not a mock lifecycle.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-view-switch-lifecycle-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const root = path.join(__dirname, '..');
function page(which, theme) {
    const vars = BUILTIN_THEMES.find((t) => t.id === theme).variables;
    const style = Object.entries(vars).map(([key, value]) => key + ':' + value).join(';');
    const view = which === 'empty' ? '' : '<div id="sw-page" data-ov-view-switch data-ov-views="channel,forum" data-ov-place="boost:' + which + '"></div>';
    return '<!doctype html><html data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta name="ov-boost" content="view-fixture@1"><link rel="icon" href="data:,"><title>View fixture</title></head>'
        + '<body><main style="' + style + '">' + view + '<div id="left"></div><div id="right"></div></main>'
        + '<script src="/ov-view-switch.js"></script><script src="/boost.js"></script>'
        + '<script>window.fixtureBoost = OVBoost.start({main:"main",fx:false,prefetch:false});</script></body></html>';
}
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const url = new URL(req.url, 'http://fixture');
    if (['/ov-view-switch.js', '/boost.js'].includes(url.pathname)) {
        res.setHeader('Content-Type', 'application/javascript');
        return res.end(fs.readFileSync(path.join(root, url.pathname.slice(1))));
    }
    if (!/^\/fixture\/(?:empty|first|second)$/.test(url.pathname)) {
        res.statusCode = 404;
        return res.end();
    }
    res.setHeader('Content-Type', 'text/html');
    res.end(page(url.pathname.split('/').pop(), url.searchParams.get('theme') === 'vibe' ? 'vibe' : 'paper'));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-view-lifecycle-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: tmp });
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const label = width + 'px ' + theme;
            const href = (which) => '/fixture/' + which + '?theme=' + theme;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await p.goto(base + href('empty'), { maxMs: 6000 });
            const { result } = await p.send('Runtime.evaluate', { expression: 'document' });
            const captureFocusListeners = async () => {
                const { listeners } = await p.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
                return listeners.filter((listener) => listener.type === 'focusin' && listener.useCapture).length;
            };
            const baseline = await captureFocusListeners();
            assert.strictEqual(await p.evaluate('innerWidth'), width);
            const go = (which) => p.evaluate('fixtureBoost.go(' + JSON.stringify(href(which)) + ')');
            await go('first');
            await p.evaluate('window.departed = OpenVibeViewSwitch.attach(document.getElementById("sw-page")); departed.select("forum")');
            for (let i = 1; i < 12; i++) await go(i % 2 ? 'second' : 'first');
            await go('empty');
            assert.deepStrictEqual(await p.evaluate('[fixtureBoost.stats().moves, fixtureBoost.stats().fallbacks, !!document.getElementById("sw-page")]'),
                [13, 0, false], label + ': all 13 are real in-place Boost swaps');
            assert.strictEqual(await captureFocusListeners(), baseline, label + ': no document focus listeners accumulate after Boost visits');
            assert.deepStrictEqual(await p.evaluate('[departed.select("channel"), departed.el.hasAttribute("data-view"), departed.el.childElementCount]'),
                [false, false, 0], label + ': Boost detaches and restores the previous DOM');
            await go('first');
            assert.strictEqual(await p.evaluate('document.getElementById("sw-page").dataset.view'), 'forum', label + ': the choice survives a new visit');

            const setup = await p.evaluate('(() => {'
                + 'const wrap = document.createElement("section"), el = document.createElement("div");'
                + 'el.setAttribute("data-ov-view-switch", ""); el.setAttribute("data-ov-views", "channel,forum");'
                + 'el.setAttribute("data-ov-place", "ordinary"); el.setAttribute("data-ov-view", "channel");'
                + 'el.innerHTML = "<button type=button data-ov-view-value=channel>Channel</button><button type=button data-ov-view-value=forum>Forum</button>";'
                + 'const authored = el.outerHTML; wrap.append(el); document.getElementById("left").append(wrap);'
                + 'const handle = OpenVibeViewSwitch.attach(el); handle.select("forum");'
                + 'window.ordinary = { wrap, el, handle, authored };'
                + 'document.getElementById("right").append(wrap);'
                + 'return [handle.value, wrap.firstElementChild === el];'
                + '})()');
            assert.deepStrictEqual(setup, ['forum', true]);
            assert.deepStrictEqual(await p.evaluate('[OpenVibeViewSwitch.attach(ordinary.el) === ordinary.handle, ordinary.el.dataset.view]'),
                [true, 'forum'], label + ': a same-turn subtree move keeps its handle and value');

            await p.evaluate('ordinary.wrap.remove()');
            await h.eventually(async () => assert.strictEqual(await p.evaluate('ordinary.el.outerHTML === ordinary.authored'),
                true, label + ': removing a subtree restores authored DOM'));
            assert.strictEqual(await p.evaluate('ordinary.handle.select("channel")'),
                false, label + ': the removed handle is invalid');
            await p.evaluate('document.getElementById("left").append(ordinary.wrap)');
            await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(
                '[ordinary.el.dataset.view, ordinary.el.querySelectorAll("[role=radio]").length, OpenVibeViewSwitch.attach(ordinary.el) !== ordinary.handle]'),
            ['forum', 2, true], label + ': a later reinsertion attaches once and restores the remembered choice'));

            await p.evaluate('(() => {'
                + 'const el = document.createElement("div"); document.getElementById("right").append(el);'
                + 'const handle = OpenVibeViewSwitch.attach(el, {place:"explicit",views:["channel","forum"]});'
                + 'handle.select("forum");window.explicit = {el, handle}; el.remove();'
                + '})()');
            await h.eventually(async () => assert.strictEqual(await p.evaluate('explicit.el.childElementCount'),
                0, label + ': a removed manually attached switch also tears down'));
            assert.strictEqual(await p.evaluate('explicit.handle.select("channel")'), false);
            assert.deepStrictEqual(await p.evaluate('(() => {'
                + 'document.getElementById("right").append(explicit.el);'
                + 'const h = OpenVibeViewSwitch.attach(explicit.el, { place:"explicit", views:["channel","forum"] });'
                + 'h.detach();h.detach();return [h !== explicit.handle, h.value, explicit.el.childElementCount];'
                + '})()'), [true, 'forum', 0], label + ': idempotent manual detach and attach after removal');
            console.log('ov-view-switch lifecycle: ' + label + ', Boost, move, removal, reinsertion and explicit teardown passed');
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
