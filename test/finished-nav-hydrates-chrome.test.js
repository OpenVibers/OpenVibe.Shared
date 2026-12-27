'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const h = require('../browser-harness');
const frame = require('../frame');

const root = path.join(__dirname, '..');
const links = [
    { id: 'videos', label: 'Videos', href: '/', icon: 'fa-play' },
    { id: 'search', label: 'Search', href: '/search', icon: 'fa-magnifying-glass' },
    { id: 'upload', label: 'Upload', href: '/upload', icon: 'fa-upload' },
];
const user = { id: 'usr_firstpaint', username: 'firstpaint', role: 'member' };
const parts = `(() => {
    const nav = document.querySelector('#navbar-mount > nav');
    const rect = nav.getBoundingClientRect();
    const links = [...nav.querySelectorAll('.openvibe-navbar-links a')].map(a =>
        [a.textContent.trim(), a.getAttribute('href'), a.classList.contains('active'), !!a.querySelector('svg')]);
    const right = nav.querySelector('.openvibe-navbar-right');
    const account = right.querySelector('.openvibe-navbar-avatar,.openvibe-navbar-login');
    const accountRect = account.getBoundingClientRect();
    return { node: nav, text: nav.querySelector('.name').textContent.trim(), links,
        mark: !!nav.querySelector('.openvibe-navbar-brand .ov-mark svg'),
        menu: !!nav.querySelector('#openvibe-burger svg'),
        account: account.className, accountSize: [accountRect.width,accountRect.height],
        box: [rect.x,rect.y,rect.width,rect.height],
        empty: nav.querySelectorAll('i[data-ov-icon]:not(:has(svg)),i[data-ov-brand]:not(:has(svg))').length };
})()`;

async function until(page, condition) {
    for (let i = 0; i < 100; i++) {
        if (await page.evaluate(condition)) return;
        await new Promise(r => setTimeout(r, 30));
    }
    throw new Error('fixture did not become ready: ' + condition);
}

async function main() {
    let base;
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, base || 'http://127.0.0.1');
        if (url.pathname === '/search') {
            const signedIn = url.searchParams.has('signed-in');
            const person = signedIn ? user : null;
            const nav = frame.finishedNav({ name: 'OpenVibe.Video', service: 'video', url: base + '/search',
                navbar: { service: 'video', brandName: 'OpenVibe.Video', links, user: person,
                    auth: 'external', networkLinks: false, notifications: false, wallet: false, messages: false } });
            res.setHeader('content-type', 'text/html; charset=utf-8');
            return res.end(`<!doctype html><html data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style><script src="/shared/navbar.js" defer></script></head><body>${nav}<main>Page content</main></body></html>`);
        }
        const match = /^\/shared\/([a-z0-9.-]+\.(?:js|css|woff2))$/.exec(url.pathname);
        if (!match || !fs.existsSync(path.join(root, match[1]))) return res.writeHead(404).end();
        const file = match[1];
        res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript');
        return res.end(fs.readFileSync(path.join(root, file)));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-finished-nav-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) for (const signedIn of [false, true]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await page.goto(base + '/search' + (signedIn ? '?signed-in' : ''), { maxMs: 12000 });
            await until(page, '!!window.OpenVibeNavbar && !!document.querySelector("[data-ov-hydrate]")');
            const before = await page.evaluate(parts.replace('return { node: nav,', 'window.firstNav = nav; return { node: true,'));
            assert.equal(before.empty, 0, `${width}px ${signedIn}: no empty icons in response`);
            assert.equal(before.mark, true, `${width}px ${signedIn}: mark is inline`);
            assert.equal(before.menu, true, `${width}px ${signedIn}: menu drawing is inline`);
            await page.evaluate(`OpenVibeNavbar.init(${JSON.stringify({ service: 'video', brandName: 'OpenVibe.Video', links,
                user: signedIn ? user : null, auth: 'external', networkLinks: false, notifications: false,
                wallet: false, messages: false, countViews: false, appBar: false, releaseWatch: false,
                speculate: false })})`);
            const after = await page.evaluate(parts.replace('return { node: nav,', 'return { node: nav === window.firstNav,'));
            assert.equal(after.node, true, `${width}px ${signedIn}: hydration retains server nav`);
            for (const key of ['text', 'links', 'mark', 'menu', 'account', 'empty'])
                assert.deepEqual(after[key], before[key], `${width}px ${signedIn}: ${key} unchanged`);
            assert.deepEqual(after.accountSize, before.accountSize, `${width}px ${signedIn}: account slot does not resize`);
            assert.deepEqual(after.box, before.box, `${width}px ${signedIn}: navbar does not shift`);
            await until(page, '!!document.getElementById("openvibe-navbar-styles")?.sheet');
            const styled = await page.evaluate(parts.replace('return { node: nav,', 'return { node: nav === window.firstNav,'));
            assert.deepEqual(styled.box, before.box, `${width}px ${signedIn}: full stylesheet keeps navbar geometry`);
            assert.deepEqual(styled.accountSize, before.accountSize, `${width}px ${signedIn}: full stylesheet keeps account slot`);
            await page.close();
        }
        const response = frame.finishedNav({ name: 'OpenVibe.Video', service: 'video', url: base + '/search',
            navbar: { service: 'video', brandName: 'OpenVibe.Video', links } });
        assert.ok(gzipSync(response).length < 6144, 'finished nav adds less than 6 KB compressed');
        console.log('finished-nav-hydrates-chrome: printed and hydrated parts match at 390 and 1280px, signed out and in');
    } finally {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
