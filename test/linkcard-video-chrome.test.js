'use strict';
const serveCss = require('./helpers/serve-css');
// 12-28 (the owner on YouTube links in chat: "why isnt there previews / rich embed / view count / description / comments"):
// a video card is a 16:9 picture with its length, the title, the channel and one line of numbers. At 280, 390 and 640 px,
// dark and light, with full data, half of it and none: the words fit, the closed card stays short, nothing spills sideways.
// One press on the picture plays it in the card (the frame is made only then, one at a time; a page that refuses the
// frame opens YouTube instead); More asks the page once for description and comments, shows them as text with links,
// and closing gives the height back while the chat stays at its end. Real headless Chrome; set OV_SHOTS=<dir> for pictures.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('linkcard-video-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const page = (mode, csp) => `<!doctype html><html lang="en" data-theme-mode="${mode}"><head><meta charset="utf-8"><title>Video cards</title>
${csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : ''}
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body style="margin:0;padding:16px;background:${mode === 'light' ? '#f4f6fb;color:#0f172a' : '#0b0f19;color:#e6edf7'};font:14px system-ui">
<ul id="chat" style="list-style:none;margin:0;padding:0;height:560px;overflow:auto">${Array.from({ length: 30 }, (_, i) => `<li><b>bo</b> line ${i}</li>`).join('')}
<li id="m1"><b>ana</b> watch</li><li id="m2"><b>bo</b> and</li><li id="m3"><b>cy</b> old one</li></ul>
<div id="side"></div>
<script src="/ov-linkcard.js"></script>
<script src="/pin.js"></script></body></html>`;
// The page keeps its chat at the end when a card grows or shrinks, as Chat and Live do.
const PIN = "document.getElementById('chat').addEventListener('ov-linkcard-size', (e) => { window.__sizes = (window.__sizes || []).concat(e.detail.change); const c = document.getElementById('chat'); c.scrollTop = c.scrollHeight; });";
const PIC = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><circle cx="160" cy="120" r="60" fill="#fde68a"/></svg>').toString('base64');

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('mode') || 'dark', u.searchParams.get('csp'))); }
    if (u.pathname === '/pin.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(PIN); }
    if (u.pathname === '/ov-linkcard.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-linkcard.js'))); }
    res.writeHead(404); return res.end();
});

const YEARS3 = new Date(Date.now() - 3.2 * 365 * 86400e3).toISOString();
const FULL = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Music Video) remastered in 4K for everyone', site_name: 'YouTube',
    by: 'Rick Astley', by_url: 'https://www.youtube.com/@RickAstleyYT', kind: 'video', image: 'https://openvibe.media/i/rick.png', duration: 213, published_at: YEARS3,
    stats: { views: 1234567, likes: 48000, comments: 2100 }, details: true, description: 'Video by Rick Astley' };
const HALF = { url: 'https://youtu.be/abcdefghijk', title: 'Half a card', kind: 'video', image: 'https://openvibe.media/i/half.png', by: 'Ana', stats: { views: 950 }, description: 'Video by Ana' };
const NONE = { url: 'https://www.youtube.com/watch?v=zzzzzzzzzzz', title: 'An old card', site_name: 'YouTube', kind: 'video', image: 'https://openvibe.media/i/old.png', description: 'Video by Cy' };
const DETAILS = { about: 'Line one <b>not bold</b>\nMore at https://example.com/rick). Thanks', comments: [{ by: 'mo', text: 'still a banger https://example.com/c', likes: 1200, published_at: YEARS3 }, { by: 'li', text: '<img src=x onerror=alert(1)>', likes: 1 }] };

async function open(browser, base, width, query) {
    const p = await h.openPage(browser, await browser.newContext(), { width, height: 900, block: ['*youtube-nocookie.com*', '*youtube.com*'] });
    // Pictures named on OpenVibe.Media are answered here, never fetched.
    await p.send('Fetch.enable', { patterns: [{ urlPattern: '*openvibe.media*' }] });
    p.on('Fetch.requestPaused', (e) => { p.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }], body: PIC }).catch(() => {}); });
    await p.goto(`${base}/?${query || ''}`, { maxMs: 6000 });
    await p.evaluate(`(() => {
        window.__asked = 0; window.__opened = [];
        window.open = (u) => { window.__opened.push(u); return null; };
        const opts = { play: true, details: (url) => { window.__asked++; return new Promise((ok) => setTimeout(() => ok(${JSON.stringify(DETAILS)}), 60)); } };
        const M = window.OVLinkCard;
        M.render(document.getElementById('m1'), [${JSON.stringify(FULL)}], opts);
        M.render(document.getElementById('m2'), [${JSON.stringify(HALF)}], opts);
        M.render(document.getElementById('m3'), [${JSON.stringify(NONE)}], opts);
        M.render(document.getElementById('side'), [${JSON.stringify(FULL)}], { compact: true, play: true, details: opts.details });
        const c = document.getElementById('chat'); c.scrollTop = c.scrollHeight;
        return 1;
    })()`);
    await h.eventually(async () => assert.strictEqual(await p.evaluate("[...document.querySelectorAll('.ovlc img')].every((i) => i.complete && i.naturalWidth > 0)"), true, 'the pictures load'), { timeout: 6000 });
    return p;
}
async function press(p, sel, key) {
    const r = await p.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    if (key) {
        await p.evaluate(`document.querySelector(${JSON.stringify(sel)}).focus(), 1`);
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
        return;
    }
    for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
}
const LOOK = `(() => {
    const cards = ['m1', 'm2', 'm3'].map((id) => document.querySelector('#' + id + ' .ovlc'));
    const shape = (c) => { const pic = c.querySelector('.ovlc-pic').getBoundingClientRect(), body = c.querySelector('.ovlc-body').getBoundingClientRect(), t = c.querySelector('.ovlc-title');
        return { h: Math.round(c.getBoundingClientRect().height), above: pic.bottom <= body.top + 1, ratio: +(pic.width / pic.height).toFixed(2), right: Math.round(c.getBoundingClientRect().right),
            nums: (c.querySelector('.ovlc-stats') || {}).textContent || '', whole: [...c.querySelectorAll('.ovlc-stats > span')].every((x) => { const a = x.getBoundingClientRect(), b = x.parentNode.getBoundingClientRect(); return a.top >= b.bottom - 1 || a.right <= b.right + 1; }),
            shown: [...c.querySelectorAll('.ovlc-stats > span')].filter((x) => x.getBoundingClientRect().top < x.parentNode.getBoundingClientRect().bottom - 1).length,
            order: [...c.querySelector('.ovlc-body').children].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.className.replace('ovlc-', '')).join(' '), more: !!c.querySelector('.ovlc-more'), line: (c.querySelector('.ovlc-line') || {}).textContent || '',
            site: c.querySelector('.ovlc-site').textContent, len: (c.querySelector('.ovlc-len') || {}).textContent || '', button: c.querySelector('.ovlc-pic').tagName === 'BUTTON',
            titleLines: Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)), color: getComputedStyle(c).color, bg: getComputedStyle(c).backgroundColor }; };
    const side = document.querySelector('#side .ovlc'), sp = side.querySelector('.ovlc-pic').getBoundingClientRect();
    return { cards: cards.map(shape), doc: document.documentElement.scrollWidth,
        compact: { h: Math.round(side.getBoundingClientRect().height), pic: [Math.round(sp.width), Math.round(sp.height)], site: side.querySelector('.ovlc-site').textContent,
            more: !!side.querySelector('.ovlc-more'), button: side.querySelector('.ovlc-pic').tagName === 'BUTTON', nums: !!side.querySelector('.ovlc-nums') },
        frames: document.querySelectorAll('iframe').length, asked: window.__asked };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-linkcard-video-'));
    const shots = process.env.OV_SHOTS || '';
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [280, 390, 640]) {
            for (const mode of ['dark', 'light']) {
                const p = await open(browser, base, width, `mode=${mode}`);
                const r = await p.evaluate(LOOK);
                const [full, half, none] = r.cards, at = `${width} px ${mode}`;
                assert.strictEqual(r.doc, width, `${at}: nothing spills sideways`);
                assert.ok(r.cards.every((c) => c.right <= width - 16 + 1), `${at}: cards end inside the gutter`);
                assert.deepStrictEqual([full.nums, half.nums, none.nums], ['1.2M views · 3 years ago · 48K likes · 2.1K comments', '950 views', ''], `${at}: the numbers, what is missing left out`);
                assert.deepStrictEqual([full.line, half.line, none.line], ['', '', 'Video by Cy'], `${at}: an old card keeps its words`);
                assert.deepStrictEqual([full.more, half.more, none.more], [true, false, false], `${at}: More only where there are details`);
                assert.deepStrictEqual([full.len, full.button, none.button], ['3:33', true, true], `${at}: the length on the picture; a YouTube picture plays`);
                assert.strictEqual(full.site, 'YouTube · by Rick Astley');
                assert.deepStrictEqual(r.cards.map((c) => c.order), ['title site nums', 'title site nums', 'title site line'], `${at}: title, channel, then the numbers`);
                assert.ok(full.whole && full.shown >= (width < 390 ? 2 : 1), `${at}: numbers that do not fit are left out whole, never cut (${full.shown} shown)`);
                for (const c of r.cards) {
                    assert.ok(Math.abs(c.ratio - 16 / 9) < 0.05, `${at}: the picture is 16:9 (${c.ratio})`);
                    assert.ok(c.titleLines <= 2, `${at}: two lines of title at most`);
                    assert.strictEqual(c.above, width < 390, `${at}: the picture ${width < 390 ? 'above' : 'beside'} the words`);
                    assert.ok(c.h <= (c.above ? 240 : 96), `${at}: the closed card is short (${c.h} px)`);
                }
                assert.ok(mode === 'light' ? /255, 255, 255/.test(full.bg) : !/255, 255, 255/.test(full.bg), `${at}: the card follows the theme (${full.bg})`);
                assert.deepStrictEqual([r.compact.pic, r.compact.site, r.compact.more, r.compact.button, r.compact.nums], [[64, 36], 'Rick Astley · 1.2M views', false, false, false], `${at}: compact is one row`);
                assert.ok(r.compact.h <= 48, `${at}: compact is one row (${r.compact.h} px)`);
                assert.deepStrictEqual([r.frames, r.asked], [0, 0], `${at}: nothing asked, no frame, before a press`);
                assert.ok(!p.state.urls.some((u) => /youtube/.test(u)), `${at}: no request to YouTube before a press`);
                if (shots) {
                    fs.mkdirSync(shots, { recursive: true });
                    const { data } = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
                    fs.writeFileSync(path.join(shots, `video-${width}-${mode}.png`), Buffer.from(data, 'base64'));
                }
                if (width !== 390) { await p.close(); continue; }

                // One press plays it in the card; the next one stops the first.
                await press(p, '#m1 .ovlc-pic');
                const one = await p.evaluate("(() => { const f = document.querySelector('#m1 iframe'); return f && { src: f.src, title: f.title, focus: document.activeElement === f, h: Math.round(document.querySelector('#m1 .ovlc').getBoundingClientRect().height), w: Math.round(f.getBoundingClientRect().width) }; })()");
                assert.ok(one && one.src.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1'), `the press made the frame: ${JSON.stringify(one)}`);
                assert.ok(one.focus && one.title === FULL.title && one.w > 300, `the frame is wide, named and focused: ${JSON.stringify(one)}`);
                await press(p, '#m2 .ovlc-pic', true);
                const two = await p.evaluate("({ frames: [...document.querySelectorAll('iframe')].map((f) => f.src), back: document.querySelector('#m1 .ovlc-pic').tagName, opened: window.__opened.length })");
                assert.deepStrictEqual([two.frames.length, two.back, two.opened], [1, 'BUTTON', 0], `one plays at a time: ${JSON.stringify(two)}`);
                assert.ok(two.frames[0].includes('/embed/abcdefghijk'), 'Enter on the second picture plays it');

                // More: asked once, text only, links; closing gives the height back; the chat stays at its end.
                const shut = await p.evaluate(`(() => { const b = document.querySelector('#m1 .ovlc-more'), r = b.getBoundingClientRect();
                    return { h: Math.round(document.querySelector('#m1 .ovlc').getBoundingClientRect().height), coarse: matchMedia('(pointer: coarse)').matches,
                        hit: [-20, 20].every((dy) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy) === b) }; })()`);
                assert.ok(shut.coarse && shut.hit, `on touch More answers 44 px around it: ${JSON.stringify(shut)}`);
                const before = shut.h;
                await press(p, '#m1 .ovlc-more');
                await h.eventually(async () => assert.strictEqual(await p.evaluate("!!document.querySelector('#m1 .ovlc-about li')"), true, 'the comments arrive'), { timeout: 4000 });
                // 12-30 (main red at a509b63e): the card tells the page it grew from its ResizeObserver, which runs in the next
                // frame before it is painted, so a person never sees the chat off its end. A read in the same moment the
                // comments land comes before that frame (on a busy machine the poll can land there): read after one frame.
                await p.evaluate('new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(1), 0)))');
                const opened = await p.evaluate(`(() => { const c = document.querySelector('#m1 .ovlc'), a = c.querySelector('.ovlc-about'), b = c.querySelector('.ovlc-more'), chat = document.getElementById('chat');
                    return { asked: window.__asked, expanded: b.getAttribute('aria-expanded'), label: b.getAttribute('aria-label'), controls: b.getAttribute('aria-controls') === a.id,
                        text: a.querySelector('p').textContent, links: [...a.querySelectorAll('a')].map((x) => x.href), markup: !!a.querySelector('b, img'), comments: a.querySelectorAll('li').length,
                        by: a.querySelector('li small').textContent, h: Math.round(c.getBoundingClientRect().height), end: Math.abs(chat.scrollHeight - chat.clientHeight - chat.scrollTop) <= 2,
                        sizes: window.__sizes || [] }; })()`);
                assert.deepStrictEqual([opened.asked, opened.expanded, opened.controls, opened.comments, opened.markup], [1, 'true', true, 2, false], JSON.stringify(opened));
                assert.ok(opened.label.startsWith('Less about Rick Astley'), opened.label);
                assert.ok(opened.text.includes('<b>not bold</b>') && opened.text.includes('\n'), 'the description is text, with its lines');
                assert.deepStrictEqual(opened.links, ['https://example.com/rick', 'https://example.com/c'], 'addresses are links, without the punctuation after them');
                assert.ok(/^mo · 1.2K likes · 3 years ago$/.test(opened.by), opened.by);
                assert.ok(opened.h > before && opened.end, `the card grew and the chat is still at its end: ${JSON.stringify(opened)}`);
                assert.ok(opened.sizes.some((x) => x > 0), 'ov-linkcard-size told the page');
                if (shots) fs.writeFileSync(path.join(shots, `video-390-${mode}-open.png`), Buffer.from((await p.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
                await press(p, '#m1 .ovlc-more', true);
                await press(p, '#m1 .ovlc-more', true);
                await press(p, '#m1 .ovlc-more', true);
                // Closing is told the same way, one frame later (12-31: red on #1448 and once of two runs here).
                await p.evaluate('new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(1), 0)))');
                const closed = await p.evaluate("({ h: Math.round(document.querySelector('#m1 .ovlc').getBoundingClientRect().height), about: !!document.querySelector('#m1 .ovlc-about'), expanded: document.querySelector('#m1 .ovlc-more').getAttribute('aria-expanded'), asked: window.__asked, sizes: window.__sizes })");
                assert.deepStrictEqual([closed.h, closed.about, closed.expanded, closed.asked], [before, false, 'false', 1], `closing gives the height back, asked once: ${JSON.stringify(closed)}`);
                assert.ok(closed.sizes.some((x) => x < 0), 'the page heard it shrink');
                // Without play the picture is part of the link, as before; html() writes the same numbers.
                const plain = await p.evaluate(`(() => { const c = window.OVLinkCard.make(${JSON.stringify(FULL)}); const s = window.OVLinkCard.html(${JSON.stringify(FULL)});
                    return { tag: c.querySelector('.ovlc-pic').tagName, more: !!c.querySelector('.ovlc-more'), html: s.includes('<p class="ovlc-nums"><span class="ovlc-stats"><span>1.2M views</span><span> · 3 years ago</span><span> · 48K likes</span><span> · 2.1K comments</span></span></p>') && s.includes('ovlc-vid') }; })()`);
                assert.deepStrictEqual(plain, { tag: 'SPAN', more: false, html: true }, 'no play, no details: a link card as before');
                await p.close();
            }
        }
        // A page whose policy refuses the frame opens YouTube in a new tab and keeps the picture.
        const c = await open(browser, base, 390, `csp=${encodeURIComponent("frame-src 'none'")}`);
        await press(c, '#m1 .ovlc-pic');
        await h.eventually(async () => assert.deepStrictEqual(await c.evaluate("({ opened: window.__opened, frames: document.querySelectorAll('iframe').length, back: document.querySelector('#m1 .ovlc-pic').tagName })"),
            { opened: [FULL.url], frames: 0, back: 'BUTTON' }, 'a refused frame opens YouTube instead'), { timeout: 4000 });
        await c.close();
        console.log('linkcard-video-chrome: 280/390/640 px, dark and light, full, half and no data; one press plays (one at a time), More asked once and gives the height back, compact is one row, a refused frame opens YouTube');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
