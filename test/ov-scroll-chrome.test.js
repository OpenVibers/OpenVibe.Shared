'use strict';
const serveCss = require('./helpers/serve-css');
// OpenVibe's scrollbars (4.454.0; the owner, 12-16: "custom shared … scrollbars with anims and effects and cross
// platform/browser support that float on top and dont disturb shit … built in nav scroll buttons for horizontal or
// vertical scrolls or mobile device support … sdk/api enabled"). In real Chrome, at 390/1280 in Paper and Vibe:
//   - a strip (data-ov-scroll="strip"): ‹ › float over its ends without moving its items; › at the start, both in the
//     middle, ‹ at the end; a press pages by most of a screen; 'ovscroll:end' when it reaches its end; adding items
//     shows › and shrinking to fit hides it, still one pair of buttons;
//   - an overlay list (data-ov-scroll="overlay end"): no native bar taking width, a thumb sized to the view that moves
//     with the scroll and drags it, the first row where it was, "Jump to the end" while away from the end;
//   - replacing, clearing, prepending and appending rows keeps one rail first and one Jump last; prepended history
//     does not push the rail down; moving Jump after an append keeps keyboard focus on it; Enter jumps and Page Up
//     scrolls the list; a focused Jump keeps working;
//   - an overlay without Jump reattaches only the rail and never adds a Jump button;
//   - Jump's tabindex=-1 is removed at detach unless the page gave its own tabindex (which stays);
//   - detach cancels queued updates and a pending document scan does not reattach controls;
//   - thin / hidden (chat-overhaul section 4): the native bar themed thin, or none; no child inserted, the first row
//     unmoved; attach(el, { mode }) takes them and detach puts the element back; an unknown API mode returns null;
//   - exact-mode-tokens: data-ov-scroll is read as whole words, so a typo ("thni", "hiden", "strpi") or a word that
//     only contains a mode ("not-thin", "not-overlay") attaches nothing: no handle, no class, no buttons, rail or Jump,
//     the native bar as it was;
//   - nothing attaches without data-ov-scroll; the navbar themes every scrollbar and loads ov-scroll.js where asked.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

const ROOT = path.join(__dirname, '..');
const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
const navbarCss = fs.readFileSync(path.join(ROOT, 'navbar.css'), 'utf8');
assert.ok(navbarCss.includes('* { scrollbar-width: thin; }') && /html \{ scrollbar-color: color-mix\(in srgb, var\(--text-primary/.test(navbarCss), 'every scrollbar thin, in the theme');
assert.ok(/::-webkit-scrollbar-thumb:hover \{ background: color-mix\(in srgb, var\(--accent/.test(navbarCss), 'the thumb takes the accent under the pointer (Safari)');
assert.ok(/sc\.src = siblingV\('ov-scroll\.js'\)/.test(navbar) && /document\.querySelector\('\[data-ov-scroll\]:not\(\[data-ov-scroll="off"\]\)'\)/.test(navbar), 'loaded where a page asks (opt-outs excluded)');
assert.ok(require('../files').isBrowserFile('ov-scroll.js'), 'sites serve it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-scroll-chrome: source checks passed; browser part skipped (no Chrome)'); process.exit(0); }

const chips = (n = 24, start = 1) => Array.from({ length: n }, (_, i) => `<span class="chip">Chip ${i + start}</span>`).join('');
const rows = (n = 30, start = 1) => Array.from({ length: n }, (_, i) => `<div class="row">Row ${i + start}</div>`).join('');
const page = (mode) => {
    const t = BUILTIN_THEMES.find((x) => x.slug === (mode === 'dark' ? 'vibe' : 'paper'));
    const vars = Object.entries(t.variables).map(([name, value]) => `${name}:${value}`).join(';');
    return `<!doctype html><html lang="en" data-theme="${t.slug}" data-theme-mode="${mode}" data-ov-motion="off" style="color-scheme:${mode};${vars}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Scroll</title><link rel="icon" href="data:,">
<style>html,body{margin:0;background:var(--bg-primary,#0b1220);color:var(--text-primary,#f0f2f6);font:15px system-ui}
#strip,#grow,#plain,#typostrip{display:flex;gap:8px;width:min(340px,calc(100vw - 40px));overflow-x:auto;padding:6px 0}.chip{flex:none;padding:8px 14px;border-radius:999px;background:var(--bg-card,#1e293b);white-space:nowrap}
#list,#bare,#list3,#thinlist,#hiddenlist,#apiplain,#typothin,#notthin,#typohidden,#notoverlay{display:flex;flex-direction:column;gap:6px;width:min(320px,calc(100vw - 40px));height:220px;overflow:auto;margin-top:12px}.row{flex:none;padding:8px;background:var(--bg-card,#111827)}
#spacer{height:1800px}</style></head><body>
<div id="strip" data-ov-scroll="strip">${chips()}</div>
<div id="plain" class="ov-scroll-x">${chips()}</div>
<div id="grow" data-ov-scroll="strip"><span class="chip">One</span></div>
<div id="list" data-ov-scroll="overlay end">${rows()}</div>
<div id="bare" data-ov-scroll="overlay">${rows(30, 300)}</div>
<div id="list3" data-ov-scroll="overlay end">${rows(10, 600)}</div>
<div id="thinlist" data-ov-scroll="thin">${rows(30, 700)}</div>
<div id="hiddenlist" data-ov-scroll="hidden">${rows(30, 800)}</div>
<div id="apiplain">${rows(30, 900)}</div>
<div id="typothin" data-ov-scroll="thni">${rows(30, 1000)}</div>
<div id="notthin" data-ov-scroll="not-thin">${rows(30, 1100)}</div>
<div id="typohidden" data-ov-scroll="hiden">${rows(30, 1200)}</div>
<div id="notoverlay" data-ov-scroll="not-overlay end">${rows(30, 1300)}</div>
<div id="typostrip" class="ov-scroll-x" data-ov-scroll="strpi">${chips()}</div>
<div id="spacer"></div>
<script>window.__ev = []; document.getElementById('strip').addEventListener('ovscroll:end', () => window.__ev.push('end'));
window.__before = { chip: document.querySelector('#strip .chip').getBoundingClientRect().left, row: document.querySelector('#list .row').getBoundingClientRect().top - document.getElementById('list').getBoundingClientRect().top,
    rows: Object.fromEntries(['thinlist', 'hiddenlist', 'typothin', 'notthin', 'typohidden', 'notoverlay'].map((id) => { const el = document.getElementById(id); return [id, el.querySelector('.row').getBoundingClientRect().top - el.getBoundingClientRect().top]; })),
    kids: Object.fromEntries(['typothin', 'notthin', 'typohidden', 'notoverlay', 'typostrip'].map((id) => [id, document.getElementById(id).children.length])) };</script>
<script src="/ov-scroll.js"></script></body></html>`;
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/ov-scroll.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-scroll.js'))); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.get('mode') === 'dark' ? 'dark' : 'light')); }
    res.writeHead(404); res.end();
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function verify(browser, base, width, mode) {
    const ctx = await browser.newContext();
    const p = await h.openPage(browser, ctx, { width, height: 700 });
    const label = `${width}px ${mode === 'dark' ? 'Vibe' : 'Paper'}`;
    try {
        await p.goto(`${base}/?mode=${mode}`, { quietMs: 200, minMs: 200, maxMs: 5000 });
        await h.eventually(async () => {
            assert.strictEqual(await p.evaluate(`(() => { const g = (id) => !!OpenVibeScroll.handleOf(document.getElementById(id)); return g('strip') && g('grow') && g('list') && g('bare') && g('list3') && g('thinlist') && g('hiddenlist'); })()`), true, `${label}: handles attached`);
        });

        // Strip and overlay basics, no duplicate controls, nothing moved.
        const init = await p.evaluate(`(() => {
            const s = document.getElementById('strip'), l = document.getElementById('list'), g = document.getElementById('grow'), b = document.getElementById('bare');
            const op = (root, sel) => getComputedStyle(root.querySelector(sel)).opacity;
            return { canPrev: s.classList.contains('ovs-can-prev'), canNext: s.classList.contains('ovs-can-next'), touch: s.classList.contains('ovs-touch'),
                prev: op(s, '.ovs-prev'), next: op(s, '.ovs-next'), chipShift: Math.round(s.querySelector('.chip').getBoundingClientRect().left - window.__before.chip),
                plain: !!document.querySelector('#plain .ovs-btn'), growCanNext: g.classList.contains('ovs-can-next'), growBtns: g.querySelectorAll('.ovs-btn').length,
                rail: l.querySelectorAll('.ovs-rail').length, end: l.querySelectorAll('.ovs-end').length,
                firstRail: !!l.firstElementChild && l.firstElementChild.classList.contains('ovs-rail'), lastEnd: !!l.lastElementChild && l.lastElementChild.classList.contains('ovs-end'),
                bareRail: b.querySelectorAll('.ovs-rail').length, bareEnd: b.querySelectorAll('.ovs-end').length,
                rowShift: Math.round(l.querySelector('.row').getBoundingClientRect().top - l.getBoundingClientRect().top - window.__before.row),
                gutter: l.offsetWidth - l.clientWidth, thumb: Math.round(l.querySelector('.ovs-thumb').getBoundingClientRect().height),
                track: Math.round(l.querySelector('.ovs-track').getBoundingClientRect().height), away: l.classList.contains('ovs-away') }; })()`);
        assert.deepStrictEqual([init.canPrev, init.canNext, init.chipShift, init.plain, init.growCanNext, init.growBtns], [false, true, 0, false, false, 2], `${label}: strip at start: ${JSON.stringify(init)}`);
        if (!init.touch) assert.deepStrictEqual([init.prev, init.next], ['0', '1'], `${label}: ‹ hidden, › shown at start`);
        assert.deepStrictEqual([init.rail, init.end, init.firstRail, init.lastEnd, init.gutter, init.away], [1, 1, true, true, 0, true], `${label}: overlay with Jump: ${JSON.stringify(init)}`);
        assert.deepStrictEqual([init.bareRail, init.bareEnd], [1, 0], `${label}: overlay without Jump has no end button`);
        assert.strictEqual(init.rowShift, 0, `${label}: the first row is where it was`);
        assert.ok(init.thumb >= 28 && init.thumb < init.track, `${label}: thumb sized to the view (${init.thumb} of ${init.track})`);

        // thin / hidden: styled only, no child inserted, the first row where it was; attach by mode, detach puts it back.
        const modes = await p.evaluate(`(() => {
            const info = (id) => { const el = document.getElementById(id), hh = OpenVibeScroll.handleOf(el);
                return { mode: hh ? hh.mode : null, cls: el.className, kids: el.querySelectorAll('.ovs-btn, .ovs-rail, .ovs-end').length, bar: getComputedStyle(el).scrollbarWidth,
                    rowShift: Math.round(el.querySelector('.row').getBoundingClientRect().top - el.getBoundingClientRect().top - window.__before.rows[id]) }; };
            return { thin: info('thinlist'), hidden: info('hiddenlist') }; })()`);
        assert.deepStrictEqual(modes, { thin: { mode: 'thin', cls: 'ovs-thin', kids: 0, bar: 'thin', rowShift: 0 }, hidden: { mode: 'hidden', cls: 'ovs-hidden', kids: 0, bar: 'none', rowShift: 0 } },
            `${label}: thin and hidden keep the list plain, styled only: ${JSON.stringify(modes)}`);
        const api = await p.evaluate(`(() => { const el = document.getElementById('apiplain');
            const hh = OpenVibeScroll.attach(el, { mode: 'hidden' }); const mode = hh ? hh.mode : null, cls = el.className; if (hh) hh.detach();
            const bad = OpenVibeScroll.attach(el, { mode: 'banana' });
            const t = document.getElementById('thinlist'); OpenVibeScroll.detach(t);
            return { mode, cls, afterDetach: el.className, bad: bad === null, badCls: el.className, thinAfter: t.className, thinHandle: !!OpenVibeScroll.handleOf(t) }; })()`);
        assert.deepStrictEqual(api, { mode: 'hidden', cls: 'ovs-hidden', afterDetach: '', bad: true, badCls: '', thinAfter: '', thinHandle: false },
            `${label}: attach by mode, detach puts it back, an unknown API mode stays a plain scroller: ${JSON.stringify(api)}`);

        // exact-mode-tokens: an unknown word is not read as the mode it contains or resembles; the element stays native.
        const typos = await p.evaluate(`(() => {
            const ids = ['typothin', 'notthin', 'typohidden', 'notoverlay', 'typostrip'];
            const info = (id) => { const el = document.getElementById(id), row = el.querySelector('.row');
                return { handle: !!OpenVibeScroll.handleOf(el), ovs: [...el.classList].filter((c) => c.startsWith('ovs-')), controls: el.querySelectorAll('.ovs-btn, .ovs-rail, .ovs-end').length,
                    kids: el.children.length - window.__before.kids[id], bar: getComputedStyle(el).scrollbarWidth,
                    rowShift: row ? Math.round(row.getBoundingClientRect().top - el.getBoundingClientRect().top - window.__before.rows[id]) : 0 }; };
            const out = Object.fromEntries(ids.map((id) => [id, info(id)]));
            out.attach = ids.map((id) => OpenVibeScroll.attach(document.getElementById(id)) === null);
            out.scan = OpenVibeScroll.scan(document);
            out.after = ids.map((id) => [...document.getElementById(id).classList].filter((c) => c.startsWith('ovs-')).length + document.getElementById(id).querySelectorAll('.ovs-btn, .ovs-rail, .ovs-end').length);
            return out; })()`);
        const plainScroller = { handle: false, ovs: [], controls: 0, kids: 0, bar: 'auto', rowShift: 0 };
        assert.deepStrictEqual(typos, { typothin: plainScroller, notthin: plainScroller, typohidden: plainScroller, notoverlay: plainScroller, typostrip: plainScroller,
            attach: [true, true, true, true, true], scan: 0, after: [0, 0, 0, 0, 0] }, `${label}: exact-mode-tokens: unknown words attach nothing: ${JSON.stringify(typos)}`);

        // Strip paging and its end event.
        await p.evaluate(`document.querySelector('#strip .ovs-next').click()`);
        await h.eventually(async () => assert.ok(await p.evaluate(`document.getElementById('strip').scrollLeft >= document.getElementById('strip').clientWidth * 0.6`), `${label}: a press pages by most of a screen`));
        await p.evaluate(`(() => { const s = document.getElementById('strip'); s.scrollLeft = s.scrollWidth; return 1; })()`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`({ canPrev: document.getElementById('strip').classList.contains('ovs-can-prev'), canNext: document.getElementById('strip').classList.contains('ovs-can-next'), ev: window.__ev.slice() })`), { canPrev: true, canNext: false, ev: ['end'] }, `${label}: strip end state`));

        // Strip growth shows next; shrinking to fit hides it, still one pair of buttons.
        await p.evaluate(`(() => { document.getElementById('grow').insertAdjacentHTML('beforeend', ${JSON.stringify(chips(20, 2))}); return 1; })()`);
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`document.getElementById('grow').classList.contains('ovs-can-next')`), true, `${label}: growing strip shows ›`));
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#grow .ovs-btn').length`), 2, `${label}: strip keeps one button pair after growth`);
        await p.evaluate(`(() => { const g = document.getElementById('grow'), all = [...g.querySelectorAll('.chip')]; all.slice(1).forEach((c) => c.remove()); return 1; })()`);
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`document.getElementById('grow').classList.contains('ovs-can-next')`), false, `${label}: shrinking strip hides ›`));

        // Focused Jump survives an append; Enter jumps and Page Up scrolls the focused list.
        assert.strictEqual(await p.evaluate(`(() => { const l = document.getElementById('list'), end = l.querySelector('.ovs-end'); end.focus();
            l.appendChild(Object.assign(document.createElement('div'), { className: 'row', textContent: 'Appended row' })); return document.activeElement === end; })()`), true, `${label}: Jump focused before append`);
        await h.eventually(async () => {
            const s = await p.evaluate(`(() => { const l = document.getElementById('list'), end = l.querySelector('.ovs-end');
                return { focused: document.activeElement === end, last: l.lastElementChild === end, rails: l.querySelectorAll('.ovs-rail').length, ends: l.querySelectorAll('.ovs-end').length }; })()`);
            assert.deepStrictEqual(s, { focused: true, last: true, rails: 1, ends: 1 }, `${label}: append keeps focus on Jump and Jump last`);
        });
        const press = async (key, vk, text) => {
            const k = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(text ? { text } : {}) });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        await press('Enter', 13, '\r');
        await h.eventually(async () => {
            const s = await p.evaluate(`(() => { const l = document.getElementById('list'); return { atEnd: l.scrollTop >= l.scrollHeight - l.clientHeight - 2, focused: document.activeElement === l, tabindex: l.getAttribute('tabindex') }; })()`);
            assert.deepStrictEqual(s, { atEnd: true, focused: true, tabindex: '-1' }, `${label}: Enter on Jump goes to the end and focuses the list`);
        });
        const jumpState = () => p.evaluate(`(() => {
            const l = document.getElementById('list'), end = l.querySelector('.ovs-end');
            return { away: l.classList.contains('ovs-away'), tab: end?.tabIndex, disabled: end?.disabled,
                hidden: end?.getAttribute('aria-hidden') === 'true',
                focused: document.activeElement === end ? 'jump' : document.activeElement?.id };
        })()`);
        const jumpIs = (away, focused, why) => h.eventually(async () => {
            const got = await jumpState();
            assert.deepStrictEqual(got, { away, tab: away ? 0 : -1, disabled: !away, hidden: !away, focused }, `${label}: ${why}`);
        });
        await jumpIs(false, 'list', 'after Enter, an invisible Jump is not focusable');
        const endTop = await p.evaluate(`document.getElementById('list').scrollTop`);
        await press('PageUp', 33);
        await h.eventually(async () => assert.ok(await p.evaluate(`document.getElementById('list').scrollTop`) < endTop - 5, `${label}: Page Up then scrolls the list`));
        await jumpIs(true, 'list', 'paging far enough shows Jump without moving focus from the list');
        await pause(350); // Finish the browser's native Page Up animation before resizing.
        await p.evaluate(`(() => {
            const l = document.getElementById('list');
            const marker = (id) => Object.assign(document.createElement('button'), { id, textContent: id });
            l.before(marker('before-jump')); l.after(marker('after-jump'));
            l.style.height = '120px'; l.focus({ preventScroll: true }); l.scrollTop = l.scrollHeight;
        })()`);
        await jumpIs(false, 'list', 'bottom of the short viewport has no accessible Jump');
        const shortEnd = await p.evaluate(`(() => { const l = document.getElementById('list'); return l.scrollHeight - l.clientHeight; })()`);
        await h.eventually(async () => assert.ok(await p.evaluate(`document.getElementById('list').scrollTop`) >= shortEnd - 2, `${label}: short viewport settles at bottom`));
        await press('PageUp', 33);
        await h.eventually(async () => assert.ok(await p.evaluate(`document.getElementById('list').scrollTop`) < shortEnd - 5, `${label}: Page Up works in a short viewport`));
        await jumpIs(false, 'list', 'one Page Up in a short viewport is still too near bottom for Jump');
        await p.evaluate(`document.getElementById('before-jump').focus()`);
        await press('Tab', 9);
        await jumpIs(false, 'after-jump', 'native Tab skips invisible Jump after Page Up');
        await p.evaluate(`(() => {
            const l = document.getElementById('list'); l.style.height = ''; l.scrollTop = 0;
            document.getElementById('before-jump').focus();
        })()`);
        await jumpIs(true, 'before-jump', 'moving far from bottom restores Jump to Tab order');
        await press('Tab', 9);
        await jumpIs(true, 'jump', 'native Tab reaches visible Jump');

        // Prepended history keeps the rail first and at the top, not under the new rows.
        await p.evaluate(`(() => { const l = document.getElementById('list'); l.scrollTop = 0;
            const row = document.createElement('div'); row.className = 'row'; row.textContent = 'Older history row'; l.insertBefore(row, l.firstChild); return 1; })()`);
        await h.eventually(async () => {
            const s = await p.evaluate(`(() => { const l = document.getElementById('list'), rail = l.querySelector('.ovs-rail');
                return { firstRail: l.firstElementChild === rail, railTop: Math.round(rail.getBoundingClientRect().top - l.getBoundingClientRect().top),
                    thumbTop: Math.round(l.querySelector('.ovs-thumb').getBoundingClientRect().top - l.getBoundingClientRect().top), lastEnd: l.lastElementChild === l.querySelector('.ovs-end'),
                    rails: l.querySelectorAll('.ovs-rail').length, ends: l.querySelectorAll('.ovs-end').length }; })()`);
            assert.deepStrictEqual(s, { firstRail: true, railTop: 0, thumbTop: 2, lastEnd: true, rails: 1, ends: 1 }, `${label}: prepend keeps the rail at the top`);
        });

        // Clear, replace and append rows with Jump: one rail first and one Jump last each time.
        await jumpIs(true, 'jump', 'prepending history preserves focus on Jump');
        await p.evaluate(`document.getElementById('list').innerHTML = ${JSON.stringify(rows(30, 51))}`);
        await jumpIs(true, 'jump', 'full replacement restores focus on the reattached Jump');
        await p.evaluate(`document.getElementById('list').replaceChildren()`);
        await jumpIs(false, 'list', 'clearing a focused Jump moves focus to the list');
        await p.evaluate(`document.getElementById('before-jump').focus()`);
        await press('Tab', 9);
        await jumpIs(false, 'after-jump', 'native Tab skips the invisible Jump on an empty list');
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const l = document.getElementById('list');
            return [l.querySelectorAll('.ovs-rail').length, l.querySelectorAll('.ovs-end').length, l.firstElementChild && l.firstElementChild.className, l.lastElementChild && l.lastElementChild.className]; })()`), [1, 1, 'ovs-rail', 'ovs-end'], `${label}: clear reattaches rail and Jump`));
        await p.evaluate(`document.getElementById('list').insertAdjacentHTML('beforeend', ${JSON.stringify(rows(10, 101))})`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const l = document.getElementById('list');
            return [l.querySelectorAll('.ovs-rail').length, l.querySelectorAll('.ovs-end').length, l.firstElementChild === l.querySelector('.ovs-rail'), l.lastElementChild === l.querySelector('.ovs-end'), l.querySelectorAll('.row').length]; })()`), [1, 1, true, true, 10], `${label}: append after clear keeps rail first and Jump last`));
        await p.evaluate(`document.getElementById('list').innerHTML = ${JSON.stringify(rows(12, 201))}`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const l = document.getElementById('list');
            return [l.querySelectorAll('.ovs-rail').length, l.querySelectorAll('.ovs-end').length, l.firstElementChild === l.querySelector('.ovs-rail'), l.lastElementChild === l.querySelector('.ovs-end'), l.querySelectorAll('.row').length]; })()`), [1, 1, true, true, 12], `${label}: replacing rows keeps one rail and one Jump`));

        await jumpIs(true, 'after-jump', 'growing/replacing rows never takes focus from an outside control');
        await p.evaluate(`(() => {
            const l = document.getElementById('list'); l.querySelector('.ovs-end').focus();
            l.innerHTML = ${JSON.stringify(rows(20, 210))}; document.getElementById('before-jump').focus();
        })()`);
        await jumpIs(true, 'before-jump', 'explicit focus elsewhere in the replacement turn wins');

        // The same without Jump: only the rail returns, never an end button.
        await p.evaluate(`document.getElementById('bare').replaceChildren()`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const b = document.getElementById('bare');
            return [b.querySelectorAll('.ovs-rail').length, b.querySelectorAll('.ovs-end').length, !!b.firstElementChild && b.firstElementChild.classList.contains('ovs-rail')]; })()`), [1, 0, true], `${label}: clear without Jump reattaches only the rail`));
        await p.evaluate(`document.getElementById('bare').innerHTML = ${JSON.stringify(rows(9, 401))}`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const b = document.getElementById('bare');
            return [b.querySelectorAll('.ovs-rail').length, b.querySelectorAll('.ovs-end').length, !!b.firstElementChild && b.firstElementChild.classList.contains('ovs-rail'), b.querySelectorAll('.row').length]; })()`), [1, 0, true, 9], `${label}: replacing rows without Jump keeps only the rail`));
        await p.evaluate(`document.getElementById('bare').append(Object.assign(document.createElement('div'), { className: 'row', textContent: 'Later row' }))`);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const b = document.getElementById('bare');
            return [b.querySelectorAll('.ovs-rail').length, b.querySelectorAll('.ovs-end').length, b.firstElementChild === b.querySelector('.ovs-rail'), b.querySelectorAll('.row').length]; })()`), [1, 0, true, 10], `${label}: append without Jump keeps only the rail`));

        // Detach removes an injected tabindex, but keeps one the page authored later.
        await p.evaluate(`document.getElementById('list').setAttribute('tabindex', '0')`);
        await p.evaluate(`(() => { const l = document.getElementById('list3'); l.querySelector('.ovs-end').click(); return l.getAttribute('tabindex'); })()`).then((t) => assert.strictEqual(t, '-1', `${label}: Jump adds tabindex=-1`));
        await p.evaluate(`OpenVibeScroll.detach(document.getElementById('list3'))`);
        assert.strictEqual(await p.evaluate(`document.getElementById('list3').hasAttribute('tabindex')`), false, `${label}: detach removes its own tabindex`);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#list3 .ovs-rail, #list3 .ovs-end').length`), 0, `${label}: detach removes controls`);

        // Detach cancels a queued update and a pending document scan does not reattach either list.
        await p.evaluate(`(() => { const l = document.getElementById('list'); document.body.appendChild(document.createElement('div'));
            const hh = OpenVibeScroll.handleOf(l); if (hh) hh.update(); OpenVibeScroll.detach(l); return 1; })()`);
        await pause(400);
        assert.deepStrictEqual(await p.evaluate(`(() => { const l = document.getElementById('list');
            return { parts: l.querySelectorAll('.ovs-rail, .ovs-end').length, handle: !!OpenVibeScroll.handleOf(l),
                cls: ['ovs-host', 'ovs-overlay', 'ovs-fits', 'ovs-away', 'ovs-moving', 'ovs-dragging'].filter((c) => l.classList.contains(c)), tabindex: l.getAttribute('tabindex') }; })()`),
            { parts: 0, handle: false, cls: [], tabindex: '0' }, `${label}: detach keeps the page's tabindex and no scan/update restores controls`);
        await p.evaluate(`(() => { const b = document.getElementById('bare'); document.body.appendChild(document.createElement('div'));
            const hh = OpenVibeScroll.handleOf(b); if (hh) hh.update(); OpenVibeScroll.detach(b); return 1; })()`);
        await pause(400);
        assert.deepStrictEqual(await p.evaluate(`(() => { const b = document.getElementById('bare');
            return { parts: b.querySelectorAll('.ovs-rail, .ovs-end').length, handle: !!OpenVibeScroll.handleOf(b),
                cls: ['ovs-host', 'ovs-overlay', 'ovs-fits', 'ovs-away', 'ovs-moving', 'ovs-dragging'].filter((c) => b.classList.contains(c)), tabindex: b.getAttribute('tabindex') }; })()`),
            { parts: 0, handle: false, cls: [], tabindex: null }, `${label}: detach without Jump also stays detached`);
        assert.deepStrictEqual(p.state.errors, [], `${label}: no page errors`);
        console.log(`${label}: thin/hidden styled only, unknown mode words attach nothing, strip growth/paging, overlay reattach/prepend/focus/keyboard, tabindex and settled detach passed`);
    } finally {
        await p.close();
        await ctx.dispose();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-scroll-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir });
        for (const width of [390, 1280]) for (const mode of ['light', 'dark']) await verify(browser, base, width, mode);
        console.log('ov-scroll-chrome: strips page and grow/shrink, lists reattach one rail/Jump through clear/replace/prepend/append at 390/1280 Paper/Vibe; focus, keyboard, tabindex and detach hold');
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
