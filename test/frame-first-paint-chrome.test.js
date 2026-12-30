'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

const root = process.env.OV_FIRST_PAINT_ROOT || path.join(__dirname, '..');
// navbar.js and frame.js as a release writes them. The hashes they load and preload navbar.css and ov-mark.css by
// (navbar.js's SIBLING_REV, frame.js's FRAME_CSS_REV) are written by the release (node scripts/sibling-revs.js), never by
// a pull request (#1056), so between two releases both name the last tag's sheets while serve.url names the current
// ones. Only a tag is ever served: here both files carry the lines that tag would, so the preload and the loader are
// checked against the sheets under test.
const siblingRevs = require(path.join(root, 'scripts', 'sibling-revs'));
function released(file) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (file === 'navbar.js') {
        const want = siblingRevs.line(siblingRevs.revs());
        const out = src.replace(/^ {4}const SIBLING_REV = \{[^\n]*\};$/m, want);
        assert.ok(out.includes(want), 'navbar.js has the SIBLING_REV line a release rewrites');
        return out;
    }
    const own = siblingRevs.OWN[file];
    if (!own) return src;
    const want = siblingRevs.table(own.name, own.files).trimStart();
    const out = src.replace(new RegExp(`^( *)const ${own.name} = \\{[^\\n]*\\};$`, 'm'), (m, indent) => indent + want);
    assert.ok(out.includes(want), `${file} has the ${own.name} line a release rewrites`);
    return out;
}
const frame = (() => {
    const Module = require('node:module');
    const file = path.join(root, 'frame.js');
    const m = new Module(file, module);
    m.filename = file; m.paths = Module._nodeModulePaths(root);
    m._compile(released('frame.js'), file);
    return m.exports;
})();
const appIcon = require(path.join(root, 'app-icon'));
const serve = require(path.join(root, 'serve'));
const cssNames = ['navbar.css', 'ov-mark.css', 'ov-glyphs.css', 'bottom.css', 'appbar.css'];
const links = [
    { label: 'Get started', href: '/start', icon: 'fa-house' },
    { label: 'Run locally', href: '/local', icon: 'fa-terminal' },
    { label: 'Agents', href: '/agents', icon: 'fa-robot' },
    { label: 'Skills', href: '/skills' },
    { label: 'a'.repeat(64), href: '/references' },
];
const chatLinks = [
    { label: 'Vibe', href: '/vibe' },
    { label: 'Global chat', href: '/' },
    { label: 'Rooms', href: '/rooms' },
    { label: 'Messages', href: '/messages' },
    { label: 'Inbox', href: '/inbox' },
    { label: 'Servers', href: '/servers' },
    { label: 'Settings', href: '/settings' },
];
const destinationPages = new Map([
    ['/start', 'Get started locally'], ['/messages', 'Messages'], ['/settings', 'Settings'], ['/references', 'References'],
]);

function html(mode, gated, chat, longLabel) {
    const codesLinks = longLabel ? links : links.map((link) => link.href === '/references' ? { ...link, label: 'References' } : link);
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenVibe first paint</title><link rel="icon" href="data:,">
${appIcon.CRITICAL}
${mode === 'no-preload' ? '' : frame.preloadTags?.() || ''}
${mode === 'warm' ? `<link id="ov-mark-css" rel="stylesheet" href="${serve.url('ov-mark.css')}">` : ''}
${mode === 'no-script' || mode === 'no-boot' || mode === 'css-disabled' ? `<link rel="stylesheet" href="${serve.url('navbar.css')}"${mode === 'css-disabled' ? ' id="openvibe-navbar-styles" disabled' : ''}>` : ''}
<style>
body{margin:0;background:var(--bg-primary,#0a0f1c);color:var(--text-primary,#e6edf7);font:16px/1.5 system-ui}
main{max-width:45rem;margin:2rem auto;padding-inline:1.25rem}
h1{margin:.75rem 0;font-size:2rem;line-height:1.15}
.icons{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:1.5rem}
.icons span{padding:.35rem .65rem;border:1px solid var(--border,#33415d);border-radius:.5rem}
</style>
<script src="/shared/theme-loader.js"></script>
<script src="/shared/ov-mark.js" defer></script>
<script src="/shared/ov-glyphs.js" defer></script>
<script src="/shared/navbar.js" defer></script>
</head><body>
${frame.serverNav(chat ? { name: 'OpenVibe.Chat', service: 'chat', links: chatLinks } : { name: 'OpenVibe.Codes', service: 'codes', links: codesLinks })}
<main id="main">
<div id="hero-mark" class="ov-mark" data-size="56" aria-hidden="true"></div>
<h1>Build with OpenVibe</h1>
<p>Get started locally, browse skills, or bring your own agent.</p>
<div class="icons">
<span><i id="glyph" data-ov-icon="play" aria-hidden="true"></i> Demos</span>
<span><i id="brand" data-ov-brand="github" aria-hidden="true"></i> Source</span>
<span><i id="large-glyph" data-ov-icon="eye" class="ovg-2x" aria-hidden="true"></i> Preview</span>
</div>
</main>
<script>
window.startFixtureNavbar = () => OpenVibeNavbar.init({
    service: 'codes', user: null, links: ${JSON.stringify(codesLinks)}, countViews: false,
    notifications: false, wallet: false, messages: false, networkLinks: false, appBar: true,
    auth: 'external', speculate: false
});
${gated ? '' : `document.addEventListener('DOMContentLoaded', ${mode === 'film' ? '() => setTimeout(window.startFixtureNavbar, 450)' : 'window.startFixtureNavbar'});`}
</script></body></html>`;
}

function serverForFixture(delay) {
    const requests = [];
    const compressed = new Map();
    // Scripts as a release serves them (released(), above); everything else as it is on disk.
    const body = (file) => (/\.js$/.test(file) ? Buffer.from(released(file)) : fs.readFileSync(path.join(root, file)));
    let cssGate = null;
    const resourceGates = new Map();
    const server = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://localhost');
        if (destinationPages.has(u.pathname)) {
            res.setHeader('content-type', 'text/html; charset=utf-8');
            return res.end(`<!doctype html><h1>${destinationPages.get(u.pathname)}</h1>`);
        }
        if (['/', '/warm', '/film', '/broken', '/no-script', '/no-boot', '/no-preload', '/no-js', '/css-disabled'].includes(u.pathname)) {
            res.setHeader('content-type', 'text/html; charset=utf-8');
            const inline = u.pathname === '/no-boot' ? '' : " 'unsafe-inline'";
            res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'" + inline + "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'");
            // A cold host may send no Referer for its assets; the test-owned gate must still hold the stylesheet.
            if (u.pathname === '/no-preload') res.setHeader('referrer-policy', 'no-referrer');
            return res.end(html(u.pathname.slice(1), u.searchParams.has('gate'), u.searchParams.has('chat'), u.searchParams.has('long')));
        }
        const m = /^\/shared\/([a-z0-9.-]+\.(css|js|woff2))$/.exec(u.pathname);
        if (!m || !fs.existsSync(path.join(root, m[1]))) {
            res.writeHead(404).end();
            return;
        }
        const [, file, ext] = m;
        const pathname = new URL(req.headers.referer || 'http://localhost').pathname;
        if ((file === 'navbar.css' && pathname === '/broken') || (file === 'navbar.js' && pathname === '/no-script')) {
            return res.writeHead(503).end();
        }
        const send = () => {
            res.setHeader('content-type', { css: 'text/css', js: 'text/javascript', woff2: 'font/woff2' }[ext]);
            res.setHeader('cache-control', 'public, max-age=3600');
            if (ext !== 'woff2' && req.headers['accept-encoding']?.includes('gzip')) {
                if (!compressed.has(file)) compressed.set(file, gzipSync(body(file)));
                res.setHeader('content-encoding', 'gzip');
                return res.end(compressed.get(file));
            }
            res.end(body(file));
        };
        requests.push({ file, search: u.search });
        const style = cssNames.includes(file);
        // There is only one active fixture page per hold. The server-owned gate survives no Referer
        // and uncached navigation. The second focus test releases navbar CSS before the other styles.
        const pause = resourceGates.get(file)?.promise || (style && cssGate?.promise);
        const cold = /^(390|1280)-(paper|vibe)$/.test(cssGate?.id || '') || pathname === '/film';
        if (style && cold) setTimeout(() => Promise.resolve(pause).then(send), delay);
        else if (pause) pause.then(send);
        else send();
    });
    const hold = (id) => {
        const file = id.includes(':') ? id.split(':', 1)[0] : null;
        assert.equal(file ? resourceGates.has(file) : !!cssGate, false, 'a different hold is still active');
        let release;
        const gate = { id, promise: new Promise((resolve) => { release = resolve; }) };
        if (file) resourceGates.set(file, gate);
        else cssGate = gate;
        return () => {
            if (file && resourceGates.get(file) === gate) resourceGates.delete(file);
            else if (!file && cssGate === gate) cssGate = null;
            release();
        };
    };
    return { server, requests, hold };
}

const dimensions = `(() => {
    const rect = el => el.getBoundingClientRect();
    const nav = document.querySelector('[data-ov-server-nav]');
    const navLinks = [...nav.querySelectorAll('[data-ov-nav-link]')];
    const anchor = getComputedStyle(navLinks[0]);
    const visible = [...nav.querySelectorAll('a')].filter(a => rect(a).width > 0);
    const mark = document.querySelector('#hero-mark');
    const ring = mark.querySelector('.o');
    const strokes = [...mark.querySelectorAll('.va, .vb')].map(e => getComputedStyle(e));
    const svg = [...document.querySelectorAll('svg')];
    return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        widestSvg: Math.max(...svg.map(s => rect(s).width)),
        navHeight: rect(nav).height,
        mountHeight: rect(nav.parentElement).height,
        oneRow: visible.every(a => Math.abs(rect(a).y - rect(visible[0]).y) < 1),
        targetSize: Math.min(...visible.map(a => Math.min(rect(a).width, rect(a).height))),
        desktopLinkVisible: anchor.display !== 'none',
        linkDecoration: anchor.textDecorationLine,
        linkColor: anchor.color,
        navColor: getComputedStyle(nav).color,
        markBox: [rect(mark).width, rect(mark).height],
        markSvg: [rect(mark.firstElementChild).width, rect(mark.firstElementChild).height],
        finished: getComputedStyle(ring).fill === 'none' && getComputedStyle(ring).strokeDasharray === 'none'
            && strokes.length === 2 && strokes.every(ink => ink.strokeLinecap === 'round' && Number(ink.opacity) === 1)
            && !mark.hasAttribute('data-ovm-intro'),
        markStyles: Boolean(document.querySelector('#ov-mark-css').sheet),
        glyphStyles: Boolean(document.querySelector('#ov-glyphs-css').sheet),
        theme: document.documentElement.getAttribute('data-theme')
    };
})()`;

async function until(page, expression) {
    await h.eventually(async () => assert.ok(await page.evaluate(expression), expression), { timeout: 12000, every: 25 });
}

async function startNavbar(page) {
    // The inline launcher is parsed before the deferred navbar.js, and earlier deferred
    // mark/glyph scripts can finish first. Wait for the actual API, not for the CSS under test.
    await until(page, 'typeof window.startFixtureNavbar === "function" && typeof window.OpenVibeNavbar?.init === "function"');
    await page.evaluate('window.startFixtureNavbar(); true');
}

function contrast(foreground, background) {
    const luminance = (color) => color.match(/\d+/g).slice(0, 3).map((v) => {
        const channel = Number(v) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
    const [low, high] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
}

async function checkFallback(browser, base, hold, mode, { id, variables }, chat = true, width = 390, motionOff = false) {
    const label = `${width}px ${id} ${mode}${chat ? ' Chat' : ' Codes'}${motionOff ? ' Motion Off' : ''}`;
    const gate = mode === 'no-preload' ? mode + '-' + id + (chat ? '-chat' : '-codes') : '';
    const release = gate ? hold(gate) : () => {};
    const context = await browser.newContext();
    const page = await h.openPage(browser, context, { width, height: 844, js: mode !== 'no-js' });
    try {
        if (motionOff) {
            await page.send('Page.addScriptToEvaluateOnNewDocument', {
                source: `localStorage.setItem('ov_display', JSON.stringify({ motion: 'off' }))`,
            });
        }
        if (gate) await page.send('Network.setCacheDisabled', { cacheDisabled: true });
        await page.send('Page.navigate', { url: `${base}/${mode}?ov-try=${id}${chat ? '&chat=1' : '&long=1'}${gate ? '&gate=' + gate : ''}` });
        if (gate) await startNavbar(page);
        await until(page, gate ? 'document.querySelector("#openvibe-navbar-styles")' : 'document.readyState === "complete"');
        if (motionOff) {
            await until(page, `document.documentElement.dataset.ovMotion === 'off' && document.querySelector('#ov-display-css')?.sheet`);
        }
        const pending = await page.evaluate(`(() => ({
            server: !!document.querySelector('[data-ov-server-nav]'),
            clientCss: !!document.querySelector('#openvibe-navbar-styles')?.sheet
        }))()`);
        assert.equal(pending.server, true, label + ': the server scroller is mounted');
        if (gate) assert.equal(pending.clientCss, false, label + ': the client CSS is actually held');
        await page.evaluate(`(() => {
            for (const [name, value] of Object.entries(${JSON.stringify(variables)})) {
                document.documentElement.style.setProperty(name, value);
            }
        })()`);
        assert.ok(await page.evaluate(`(() => {
            const nav = document.querySelector('[data-ov-server-nav]');
            return nav.scrollWidth > nav.clientWidth;
        })()`), label + ': links overflow the phone bar');
        await page.evaluate(`(() => {
            const nav = document.querySelector('[data-ov-server-nav]');
            const brand = nav.querySelector('a');
            const messages = nav.querySelector('[href="/messages"]');
            // Match the partial clipping even when the runner has different fonts.
            if (messages && innerWidth === 390) brand.style.marginInlineEnd = (nav.getBoundingClientRect().right + 15 - messages.getBoundingClientRect().right) + 'px';
            brand.focus();
        })()`);
        const tab = async (href, backwards = false) => {
            const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: backwards ? 8 : 0 };
            await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
            await h.eventually(async () => {
                const link = await page.evaluate(`(() => {
                    const nav = document.querySelector('[data-ov-server-nav]');
                    const focused = document.activeElement;
                    if (!nav) return null;
                    const area = nav.getBoundingClientRect();
                    const rect = focused.getBoundingClientRect();
                    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
                    for (const element of [document.body, nav, focused]) {
                        context.fillStyle = getComputedStyle(element).backgroundColor;
                        context.fillRect(0, 0, 1, 1);
                    }
                    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
                    return { href: focused.getAttribute('href'), width: rect.width, height: rect.height,
                        scrollLeft: nav.scrollLeft, maxScroll: nav.scrollWidth - nav.clientWidth,
                        focusVisible: focused.matches(':focus-visible'), snap: getComputedStyle(nav).scrollSnapType,
                        align: getComputedStyle(focused).scrollSnapAlign,
                        revealSeconds: parseFloat(getComputedStyle(focused).animationDuration),
                        revealDelay: getComputedStyle(focused).animationDelay,
                        labelOverflow: Math.max(focused.scrollWidth - focused.clientWidth, focused.scrollHeight - focused.clientHeight),
                        visible: Math.min(rect.right, area.left + nav.clientWidth, innerWidth) - Math.max(rect.left, area.left),
                        color: getComputedStyle(focused).color, background: 'rgb(' + [r, g, b].join(',') + ')' };
                })()`);
                assert.ok(link, label + ': the fallback remains mounted during Tab');
                assert.equal(link.href, href, label + ': Tab reaches ' + href);
                if (motionOff) {
                    assert.ok(link.revealSeconds <= 0.000001, label + ': focus reveal uses Motion Off timing');
                    // The fix itself: Motion Off holds the initial snap point for 120ms with backwards fill.
                    assert.equal(link.revealDelay, '0.12s', label + ': Motion Off holds the focus reveal snap point');
                }
                assert.equal(link.labelOverflow, 0, label + ': ' + href + ' shows its complete label');
                assert.ok(link.width >= 44 && link.height >= 44 && link.visible >= link.width - 1,
                    label + ': focused ' + href + ' is fully visible ' + JSON.stringify(link));
                assert.ok(contrast(link.color, link.background) >= 4.5, label + ': focused ' + href + ' is readable ' + JSON.stringify(link));
            });
        };
        const fixtureLinks = chat ? chatLinks : links;
        for (const { href } of fixtureLinks) {
            await tab(href);
        }
        for (const { href } of fixtureLinks.slice(0, -1).reverse()) {
            await tab(href, true);
        }
        for (const { href } of fixtureLinks.slice(1)) {
            await tab(href);
        }
        await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        const y = await page.evaluate(`document.querySelector('[data-ov-server-nav]').getBoundingClientRect().top + 24`);
        const swipeTo = async (start) => {
            const [first, ...moves] = start ? [48, 80, 135, 190, 245, 325, 365] : [365, 325, 245, 190, 135, 80, 48];
            const distance = async () => {
                const at = await page.evaluate(`(() => {
                    const nav = document.querySelector('[data-ov-server-nav]');
                    return { path: location.pathname, remaining: nav && (${start} ? nav.scrollLeft : nav.scrollWidth - nav.clientWidth - nav.scrollLeft) };
                })()`);
                assert.equal(at.path, '/' + mode, label + ': swiping does not open the focused link');
                assert.notEqual(at.remaining, null, label + ': the fallback remains mounted during the swipe');
                return at.remaining;
            };
            for (let swipe = 0; swipe < 3; swipe++) {
                await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: first, y }] });
                for (const x of moves) {
                    await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
                }
                await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                // Let momentum and scroll snapping finish before deciding whether another swipe is needed.
                let previous;
                await h.eventually(async () => {
                    const remaining = await distance();
                    const stopped = remaining === previous;
                    previous = remaining;
                    assert.ok(remaining < 2 || stopped, label + ': scroll is still moving');
                });
                assert.equal(await page.evaluate('location.pathname'), '/' + mode, label + ': swiping does not open the focused link');
                if (await distance() < 2) break;
            }
            const remaining = await distance();
            assert.ok(remaining < 2, `${label}: swipe reaches the ${start ? 'start' : 'end'} (${remaining}px remaining)`);
            assert.equal(await page.evaluate('document.activeElement.getAttribute("href")'), fixtureLinks.at(-1).href, label + ': swipe does not blur the link');
        };
        await swipeTo(true);
        if (width === 540) {
            await swipeTo(false);
            await swipeTo(true);
        }
        const target = chat ? '/messages' : '/start';
        const x = await page.evaluate(`(() => {
            const rect = document.querySelector('[data-ov-server-nav] [href="${target}"]').getBoundingClientRect();
            return (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
        })()`);
        assert.equal(await page.evaluate(`document.elementFromPoint(${x}, ${y})?.closest('a')?.getAttribute('href')`),
            target, label + ': the focused link does not cover the tap target');
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const heading = destinationPages.get(target);
        await until(page, `location.pathname === ${JSON.stringify(target)} &&
            document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`);
    } catch (error) {
        throw new Error(label + ': ' + error.message, { cause: error });
    } finally {
        release();
        await page.close();
        await context.dispose();
    }
}

async function run({ motionOff = false, fallbackTheme = null, fallbackScripts = false } = {}) {
    const testName = motionOff ? 'frame-motion-off-chrome'
        : fallbackTheme ? 'frame-fallback-' + fallbackTheme + (fallbackScripts ? '-scripts' : '') + '-chrome'
            : 'frame-first-paint-chrome';
    if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
        console.log(testName + ': skipped (no Chrome; set CHROME_BIN)');
        return;
    }
    const { server, requests, hold } = serverForFixture(3000);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-frame-first-paint-'));
    const browser = await h.launch({ tmpDir });
    try {
        const themes = BUILTIN_THEMES.filter(({ id }) => ['paper', 'vibe'].includes(id));
        if (motionOff) {
            for (const theme of themes) await checkFallback(browser, base, hold, 'broken', theme, true, 540, true);
            console.log('frame-motion-off-chrome: keyboard focus and touch scrolling at 540px in Paper and Vibe');
            return;
        }
        if (fallbackTheme) {
            const theme = themes.find(({ id }) => id === fallbackTheme);
            if (fallbackScripts) {
                for (const mode of ['no-script', 'no-boot', 'broken', 'css-disabled']) {
                    await checkFallback(browser, base, hold, mode, theme);
                }
                console.log(testName + ': Chat fallback navigation at 390px with incomplete scripts or CSS');
                return;
            }
            for (const mode of ['no-preload', 'no-js']) {
                await checkFallback(browser, base, hold, mode, theme);
                await checkFallback(browser, base, hold, mode, theme, true, 540);
            }
            for (const mode of ['broken', 'no-preload', 'no-js']) await checkFallback(browser, base, hold, mode, theme, false);
            console.log(testName + ': Chat and Codes fallback navigation at 390px and 540px');
            return;
        }

        for (const width of [390, 1280]) {
            for (const theme of ['paper', 'vibe']) {
                const label = `${width}px ${theme}`;
                const id = `${width}-${theme}`;
                const releaseStyles = hold(id);
                const page = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
                const firstRequest = requests.length;
                await page.send('Page.navigate', { url: `${base}/?cold=1&ov-try=${theme}&gate=${id}` });
                await until(page, 'document.querySelector("#brand svg") && document.querySelector("#hero-mark svg")');
                await until(page, 'performance.now() >= 300');
                const before = await page.evaluate(dimensions);
                const screenshot = await page.send('Page.captureScreenshot', { format: 'png' });
                assert.ok(screenshot.data.length > 0, `${label}: first-paint screenshot`);
                if (process.env.OV_FIRST_PAINT_SHOTS) {
                    fs.writeFileSync(path.join(process.env.OV_FIRST_PAINT_SHOTS, `${width}-${theme}-300ms.png`), screenshot.data, 'base64');
                }
                assert.ok(before.widestSvg <= 64, `${label}: before CSS the widest SVG was ${before.widestSvg}px`);
                assert.equal(before.overflow, 0, `${label}: no early horizontal overflow`);
                assert.equal(before.markStyles || before.glyphStyles, false, `${label}: captured before CSS`);
                // 12-29: as tall as navbar.js's bar, 52 px and its 1 px line, so nothing below moves when it takes over.
                assert.equal(before.navHeight, 53, `${label}: server nav height`);
                assert.equal(before.mountHeight, 53, `${label}: reserved mount height`);
                assert.equal(before.oneRow, true, `${label}: server nav links stay inside a single row`);
                assert.ok(before.targetSize >= 44, `${label}: server nav targets are at least 44px`);
                assert.equal(before.desktopLinkVisible, true, `${label}: phone links are reachable during first paint`);
                assert.equal(before.linkDecoration, 'none');
                assert.equal(before.linkColor, before.navColor);
                assert.deepEqual(before.markBox, [56, 56]);
                assert.deepEqual(before.markSvg, [56, 56]);
                assert.equal(before.finished, true, `${label}: the ring and both V strokes are finished before CSS`);
                assert.equal(before.theme, theme);
                const background = await page.evaluate('getComputedStyle(document.body).backgroundColor');
                assert.ok(contrast(before.navColor, background) >= 4.5, `${label}: links have 4.5:1 contrast`);

                const preloadUrls = await page.evaluate(`[...document.querySelectorAll('link[rel=preload][as=style]')].map(l => new URL(l.href).pathname + new URL(l.href).search)`);
                assert.deepEqual(preloadUrls, cssNames.map((name) => serve.url(name)));
                await startNavbar(page);
                await until(page, 'document.querySelector("#openvibe-navbar-styles")');
                assert.equal(await page.evaluate(`Boolean(document.querySelector('[data-ov-server-nav]') &&
                    !document.querySelector('#openvibe-navbar-styles').sheet)`), true,
                    `${label}: initializing the navbar keeps the SSR bar in place until its CSS arrives`);
                await page.evaluate(width === 1280
                    ? 'document.querySelector("[data-ov-nav-link]").focus(); true'
                    : 'document.querySelector("main").tabIndex = -1; document.querySelector("main").focus(); true');
                releaseStyles();
                await until(page, `!document.querySelector('[data-ov-server-nav]') && [...document.querySelectorAll('link[rel=stylesheet]')].some(l => l.href.includes('navbar.css?') && l.sheet) &&
                    document.querySelector('#ov-mark-css').sheet && document.querySelector('#ov-glyphs-css').sheet`);
                if (width === 1280) {
                    assert.equal(await page.evaluate('document.activeElement.getAttribute("href") === "/start" || document.activeElement.id === "openvibe-burger"'), true,
                        `${label}: focus transfers to the replacement link or menu`);
                } else {
                    assert.equal(await page.evaluate('document.activeElement.id'), 'main', `${label}: keep focus outside the navbar`);
                }
                assert.deepEqual(requests.slice(firstRequest).filter((r) => cssNames.includes(r.file)).map((r) => `/shared/${r.file}${r.search}`).sort(),
                    preloadUrls.slice().sort(), `${label}: styles use the same URL and reuse the preload`);
                const after = await page.evaluate(`(() => {
                    const width = s => document.querySelector(s).getBoundingClientRect().width;
                    const mark = document.querySelector('#hero-mark');
                    const newer = document.createElement('div');
                    newer.className = 'ov-mark';
                    newer.id = 'later-mark';
                    document.querySelector('main').appendChild(newer);
                    OVMark.mount();
                    OVMark.intro(mark);
                    return { markBox: width('#hero-mark'), markSvg: width('#hero-mark svg'),
                        intro: mark.hasAttribute('data-ovm-intro'),
                        glyph: width('#glyph svg'), brand: width('#brand svg'), large: width('#large-glyph svg') };
                })()`);
                assert.deepEqual([after.markBox, after.markSvg], before.markBox, `${label}: mark stays the same size`);
                assert.equal(after.intro, false, `${label}: CSS arrival does not replay the intro`);
                assert.equal(await page.evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
                    resolve(document.querySelector('#later-mark').hasAttribute('data-ovm-intro')))))`), false,
                    `${label}: the intro stays off for marks mounted later on the same page`);
                const normalGlyphWidth = 16 * 1.15;
                for (const value of [after.glyph, after.brand, after.large / 2]) {
                    assert.ok(Math.abs(value - normalGlyphWidth) < 0.04, `${label}: full CSS still sets normal and 2x sizes (${value}px)`);
                }
                await page.close();

                // Start on the other focus target in a cold document too: phone can hand off an
                // SSR link, and desktop must not take focus from content.
                const otherId = id + '-other-focus';
                const releaseOther = hold(otherId);
                const releaseScript = hold('navbar.js:' + otherId);
                const releaseNavbarCss = hold('navbar.css:' + otherId);
                const other = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
                try {
                    await other.send('Page.navigate', { url: base + '/?ov-try=' + theme + '&gate=' + otherId });
                    await until(other, 'document.querySelector("[data-ov-server-nav]") && window.startFixtureNavbar');
                    assert.equal(await other.evaluate('typeof window.OpenVibeNavbar'), 'undefined',
                        label + ': the parser has installed the inline launcher while the deferred navbar script is held');
                    releaseScript();
                    await startNavbar(other);
                    await until(other, 'document.querySelector("#openvibe-navbar-styles")');
                    assert.equal(await other.evaluate('!!document.querySelector("[data-ov-server-nav]") && !document.querySelector("#openvibe-navbar-styles").sheet'), true);
                    const focus = width === 390 ? 'document.querySelector("[data-ov-nav-link][href=\\"/start\\"]")'
                        : 'document.querySelector("main")';
                    await other.evaluate('(() => { const e = ' + focus + '; e.tabIndex = 0; e.focus(); return true; })()');
                    releaseNavbarCss();
                    await until(other, '!document.querySelector("[data-ov-server-nav]") && document.querySelector("#openvibe-navbar-styles").sheet');
                    assert.equal(await other.evaluate('Boolean(document.querySelector("#ov-mark-css").sheet || document.querySelector("#ov-glyphs-css").sheet)'), false,
                        label + ': navbar CSS alone completes the handoff');
                    const focused = await other.evaluate('({ id: document.activeElement.id, href: document.activeElement.getAttribute("href") })');
                    assert.ok(width === 390 ? focused.href === '/start' || focused.id === 'openvibe-burger' : focused.id === 'main',
                        label + ': cold handoff on the other focus target');
                } finally { releaseScript(); releaseNavbarCss(); releaseOther(); await other.close(); }
            }
        }

        const warm = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await warm.send('Page.navigate', { url: base + '/warm' });
        await until(warm, 'document.querySelector("#hero-mark[data-ovm-intro]")');
        await warm.close();

        // Keep server links usable on mobile when no script can ever replace them.
        const noJs = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, js: false });
        await noJs.goto(base + '/?long=1', { maxMs: 12000 });
        const fallback = await noJs.evaluate(`(() => {
            const a = document.querySelector('[data-ov-nav-link][href="/start"]');
            const long = document.querySelector('[data-ov-nav-link][href="/references"]');
            const nav = document.querySelector('[data-ov-server-nav]');
            nav.scrollLeft = nav.scrollWidth;
            return { height: a.getBoundingClientRect().height, width: a.getBoundingClientRect().width,
                overflow: document.documentElement.scrollWidth - innerWidth, href: a.href,
                longLabelOverflow: long.scrollWidth - long.clientWidth,
                longLabelEnd: long.getBoundingClientRect().right,
                scrollerEnd: nav.getBoundingClientRect().right };
        })()`);
        assert.ok(fallback.width >= 44 && fallback.height >= 44, 'no-JS phone: SSR navigation stays usable');
        assert.equal(fallback.overflow, 0);
        assert.equal(fallback.longLabelOverflow, 0, 'an unbroken 64-character label does not truncate');
        assert.ok(fallback.longLabelEnd <= fallback.scrollerEnd, 'scrolling reaches the end of the long label');
        await noJs.goto(fallback.href);
        assert.equal(await noJs.evaluate('document.querySelector("h1").textContent'), 'Get started locally');
        await noJs.close();
        console.log('frame-first-paint-chrome: 390/1280 in Paper and Vibe at 300ms with 3s delayed CSS, no-JS links, warm intro and preload reuse');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

module.exports = { run };

if (require.main === module && process.argv.includes('--serve')) {
    const { server } = serverForFixture(Number(process.env.OV_FIRST_PAINT_DELAY) || 1700);
    server.listen(Number(process.env.OV_FIRST_PAINT_PORT) || 0, '127.0.0.1', () => {
        console.log(`http://127.0.0.1:${server.address().port}/film`);
    });
} else if (require.main === module) {
    run().catch((error) => { console.error(error); process.exitCode = 1; });
}
