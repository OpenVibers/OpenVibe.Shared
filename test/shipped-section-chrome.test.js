'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('shipped-section-chrome: skipped (no Chrome)');
    process.exit(0);
}

const root = path.join(__dirname, '..');
const posts = [
    { title: 'A better way to follow a live stream', summary: 'The video stays with you, and timeline moments are easier to find.', url: 'https://openvibe.blog/@openvibe/a-better-way-to-follow-a-live-stream', published_at: '2026-12-19T07:10:39.000Z' },
    { title: 'How we make small changes across the network', summary: 'The tools we use to ship an improvement without making everyone start over.', url: 'https://openvibe.blog/@openvibe/how-we-make-small-changes', published_at: '2026-12-18T23:59:00.000Z' },
];
const stamp = '2026-12-19T08:50:21.000Z';
const blogBody = { total: 175, posts };
const fixture = {
    entries: [
        { service: 'live', kind: 'new', areas: ['go-live'], plain: 'Find earlier highlights without losing the live stream', deployed_at: stamp, pr: 1544, pr_url: 'https://github.com/OpenVibers/OpenVibe.Live/pull/1544' },
        { service: 'media', kind: 'fixed', areas: ['video', 'privacy'], plain: 'Keep recording details tied to the right part', deployed_at: stamp, short: 'a148feb', url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Media/commit/a148feb' },
        { service: 'live', kind: 'better', areas: ['phone'], plain: 'Give the player controls more room on phones', deployed_at: stamp },
    ],
    sites: [{ service: 'live' }, { service: 'media' }, { service: 'chat' }], // unrelated registry site must not get a chip
    vocabulary: { areas: [{ id: 'go-live', label: 'Go live' }, { id: 'video', label: 'Video' }, { id: 'privacy', label: 'Privacy' }, { id: 'phone', label: 'Phone' }] },
    latest_devblog: { title: 'Not the latest official post', url: 'https://openvibe.blog/@openvibe/not-current' },
};

const mount = '<script>(function () { function shipped() { if (window.OpenVibeShipped && document.getElementById("ov-shipped")) OpenVibeShipped.mount("#ov-shipped", { limit: 8, title: "Recently shipped across OpenVibe", more: "/updates" }); } document.addEventListener("DOMContentLoaded", shipped); document.addEventListener("ov:boost:load", shipped); })();</script>';
const palette = {
    dark: '--bg-primary:#0b1220;--bg-secondary:#111827;--bg-card:#101827;--bg-tertiary:#1e293b;--text-primary:#edf2ff;--text-secondary:#bcc6da;--border:#354258;--accent:#76a8ff;--accent-strong:#2659b8;--on-accent-strong:#fff',
    light: '--bg-primary:#f4f7fb;--bg-secondary:#fff;--bg-card:#fff;--bg-tertiary:#eaf0fa;--text-primary:#142034;--text-secondary:#46576d;--border:#c9d5e6;--accent:#3064b4;--accent-strong:#234f9c;--on-accent-strong:#fff',
};
// Optional screenshots replay the actual Network home HTML template with its own shipped mount and section styling.
// Only shipped.js is loaded; other page features and live data are intentionally outside this fixture.
const networkTemplate = process.env.OV_SHIPPED_NETWORK_TEMPLATE && fs.readFileSync(process.env.OV_SHIPPED_NETWORK_TEMPLATE, 'utf8');
function pageHtml(theme) {
    const css = '<style>:root{' + palette[theme] + '}body{margin:0;padding:20px 0;font-family:system-ui,sans-serif;background:var(--bg-primary);color:var(--text-primary)}.shipped-strip{max-width:900px;margin:0 auto;padding:0 16px}.shipped-inner{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:18px 20px}</style>';
    if (networkTemplate) {
        return networkTemplate
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (tag) => tag.includes('/shared/shipped.js') || tag.includes('OpenVibeShipped.mount') ? tag : '')
            .replace(/<link\b[^>]*>/gi, '')
            .replace(/<img\b[^>]*>/gi, '')
            .replace('</head>', css + '</head>');
    }
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Network updates fixture</title>' + css +
        '</head><body><main><section class="shipped-strip" aria-label="Recently shipped across OpenVibe"><div id="ov-shipped" class="shipped-inner" hidden></div></section></main><script src="/shared/shipped.js" defer></script>' + mount + '</body></html>';
}
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/shared/shipped.js') {
        res.setHeader('content-type', 'application/javascript');
        return res.end(fs.readFileSync(path.join(root, 'shipped.js')));
    }
    if (u.pathname !== '/') { res.statusCode = 204; return res.end(); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://openvibe.blog https://openvibe.network");
    res.end(pageHtml(u.searchParams.get('theme') === 'light' ? 'light' : 'dark'));
});

async function open(browser, width, theme, { content = blogBody, waitForBlog = false, noCode = false } = {}) {
    const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
    let release, codeRequests = 0, blogRequests = 0;
    const gate = waitForBlog ? new Promise((ok) => { release = ok; }) : Promise.resolve();
    const problems = [];
    p.on('Fetch.requestPaused', ({ requestId, request }) => {
        (async () => {
            const u = new URL(request.url);
            const blog = u.origin === 'https://openvibe.blog';
            if (blog) {
                blogRequests++;
                assert.strictEqual(u.pathname + u.search, '/api/v1/blogs/openvibe/posts?limit=2');
                await gate;
            } else {
                codeRequests++;
                assert.strictEqual(u.pathname + u.search, '/api/v1/changelog?limit=24');
            }
            const json = blog ? content : (noCode ? null : fixture);
            await p.send('Fetch.fulfillRequest', {
                requestId, responseCode: json === null ? 503 : 200,
                responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'access-control-allow-origin', value: '*' }],
                body: Buffer.from(JSON.stringify(json || {})).toString('base64'),
            });
        })().catch((err) => problems.push(err.message));
    });
    await p.send('Fetch.enable', { patterns: [{ urlPattern: 'https://openvibe.blog/api/*' }, { urlPattern: 'https://openvibe.network/api/*' }] });
    await p.goto('http://127.0.0.1:' + server.address().port + '/?theme=' + theme, { quietMs: 150, maxMs: 5000 });
    return { p, resume: () => { if (release) release(); }, counts: () => ({ codeRequests, blogRequests }), problems };
}
async function waitFor(p, query) {
    await h.eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(' + JSON.stringify(query) + ')'), 'waiting for ' + query));
}
async function enter(p) {
    await p.send('Page.bringToFront');
    await p.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', unmodifiedText: '\r', ...key });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}
async function shot(p, dir, file) {
    if (!dir) return;
    const clip = await p.evaluate("(() => {const b=document.getElementById('ov-shipped').getBoundingClientRect();return {x:Math.max(0,Math.floor(b.x+scrollX)-6),y:Math.max(0,Math.floor(b.y+scrollY)-6),width: Math.ceil(b.width)+12,height: Math.ceil(b.height)+12,scale:1}})()");
    const image = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 78, captureBeyondViewport: true, clip });
    fs.writeFileSync(path.join(dir, file), Buffer.from(image.data, 'base64'));
}
(async () => {
    const shots = process.env.OV_SHIPPED_SCREENSHOTS_DIR;
    if (shots) fs.mkdirSync(shots, { recursive: true });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shipped-section-chrome-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir });
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const { p, resume, counts, problems } = await open(browser, width, theme, { waitForBlog: true });
            await waitFor(p, '.ov-shipped-code-row');
            assert.strictEqual(await p.evaluate("document.querySelector('.ov-shipped-blog p').textContent"), 'Loading posts…', 'code renders while Blog is still loading');
            resume();
            await waitFor(p, '.ov-shipped-blog-card');
            const before = await p.evaluate("(() => {const n=document.querySelector('#ov-shipped'),blog=n.querySelector('.ov-shipped-blog'),lead=blog.querySelector('.ov-shipped-blog-card'),code=n.querySelector('.ov-shipped-code');return { headings:[...n.querySelectorAll('h3')].map(h=>h.textContent), href:lead.href, chip:lead.querySelector('.ov-shipped-site').textContent, next:blog.querySelector('.ov-shipped-blog-next strong').textContent, total:blog.querySelector('.ov-shipped-split-more').textContent, archive:blog.querySelector('.ov-shipped-split-more').href, buttons:[...n.querySelectorAll('button')].map(b=>b.textContent), rows: [...code.querySelectorAll('li:not([hidden])')].map(li=>li.dataset.service), tags:[...code.querySelectorAll('li:first-child .ov-shipped-areas span')].map(s=>s.textContent), times:[...code.querySelectorAll('time')].map(t=>t.dateTime), links:[...code.querySelectorAll('.ov-shipped-code-link')].map(a=>a.href), panelOverflow:Math.max(n.scrollWidth-n.clientWidth,blog.scrollWidth-blog.clientWidth,code.scrollWidth-code.clientWidth), splitColumns:getComputedStyle(n.querySelector('.ov-shipped-split-grid')).gridTemplateColumns.split(' ').length, faded:getComputedStyle(blog.querySelector('.ov-shipped-blog-next')).backgroundImage.includes('linear-gradient')};})()");
            assert.deepStrictEqual(before.headings, ['From the blog', 'Code updates']);
            assert.strictEqual(before.href, posts[0].url);
            assert.strictEqual(before.chip, 'OpenVibe.Blog');
            assert.strictEqual(before.next, posts[1].title);
            assert.strictEqual(before.total, 'See all 175 posts', 'uses the API total, not the 2 displayed posts');
            assert.strictEqual(before.archive, 'https://openvibe.blog/#posts');
            assert.ok(before.faded && before.panelOverflow <= 1);
            assert.strictEqual(before.splitColumns, width === 390 ? 1 : 2, 'panels stack on phone only');
            assert.deepStrictEqual(before.buttons, ['All', 'Live', 'Media'], 'only sites with rendered entries');
            assert.deepStrictEqual(before.rows, ['live', 'media', 'live']);
            assert.deepStrictEqual(before.tags, ['Go live']);
            assert.deepStrictEqual(before.times, [stamp, stamp, stamp]);
            assert.deepStrictEqual(before.links, [fixture.entries[0].pr_url, fixture.entries[1].url], 'links to PR or commit only when provided');
            await shot(p, shots, 'shipped-section-' + width + '-' + theme + '.jpg');
            await p.evaluate("document.querySelectorAll('#ov-shipped button')[1].focus()");
            assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'Live');
            await enter(p);
            await h.eventually(async () => assert.deepStrictEqual(await p.evaluate("[...document.querySelectorAll('.ov-shipped-code-row:not([hidden])')].map(li=>li.dataset.service)"), ['live', 'live']));
            assert.strictEqual(await p.evaluate("document.activeElement.getAttribute('aria-pressed')"), 'true');
            assert.strictEqual(await p.evaluate("document.querySelector('.ov-shipped-split-status').textContent"), '2 updates for Live');
            assert.strictEqual(await p.evaluate("document.querySelector('.ov-shipped-blog-card').href"), posts[0].url, 'site filters do not change the blog panel');
            assert.strictEqual(await p.evaluate("document.querySelector('.ov-shipped-blog .ov-shipped-split-more').textContent"), before.total);
            await p.evaluate("document.querySelector('#ov-shipped button').focus()");
            await enter(p);
            await h.eventually(async () => assert.strictEqual(await p.evaluate("document.querySelectorAll('.ov-shipped-code-row:not([hidden])').length"), 3));
            await p.evaluate("document.dispatchEvent(new Event('ov:boost:load'))");
            assert.deepStrictEqual(counts(), { codeRequests: 1, blogRequests: 1 }, 'site filters and duplicate mount events do not refetch');
            assert.deepStrictEqual(problems, []);
            await p.close();
        }
        const unavailable = await open(browser, 390, 'light', { content: null });
        await waitFor(unavailable.p, '.ov-shipped-blog .ov-shipped-split-more');
        assert.match(await unavailable.p.evaluate("document.querySelector('.ov-shipped-blog').textContent"), /unavailable.*Visit OpenVibe.Blog/);
        assert.strictEqual(await unavailable.p.evaluate("document.querySelectorAll('.ov-shipped-code-row').length"), 3);
        await unavailable.p.close();

        const empty = await open(browser, 390, 'light', { content: { total: 0, posts: [] } });
        await waitFor(empty.p, '.ov-shipped-blog .ov-shipped-split-more');
        assert.match(await empty.p.evaluate("document.querySelector('.ov-shipped-blog').textContent"), /No posts.*See all 0 posts/);
        assert.strictEqual(await empty.p.evaluate("document.querySelectorAll('.ov-shipped-blog-card').length"), 0);
        await empty.p.close();

        const codeUnavailable = await open(browser, 1280, 'dark', { noCode: true, content: { posts, total: 'not a count' } });
        await waitFor(codeUnavailable.p, '.ov-shipped-blog-card');
        assert.match(await codeUnavailable.p.evaluate("document.querySelector('.ov-shipped-code').textContent"), /Code updates are unavailable/);
        assert.strictEqual(await codeUnavailable.p.evaluate("document.querySelector('.ov-shipped-blog .ov-shipped-split-more').textContent"), 'Visit OpenVibe.Blog');
        assert.strictEqual(await codeUnavailable.p.evaluate("document.querySelector('.ov-shipped-blog-card').href"), posts[0].url);
        await codeUnavailable.p.close();
        console.log('shipped-section-chrome: Network mount, real API routes and total, keyboard-filtered code, independent outages, mobile and desktop in light and dark passed');
    } finally {
        if (browser) await browser.close();
        await new Promise((ok) => server.close(ok));
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
