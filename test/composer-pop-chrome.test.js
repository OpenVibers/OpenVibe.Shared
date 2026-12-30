'use strict';
// The suggestion list and the floating row (4.463.0; the owner, 12-17: "these composer autocompletes do not
// transition smoothly and often flicker or disappear", "make these buttons fixed/floating on top of this
// container … make post into an icon button", the placeholder "buggy"). Real Chrome at 390 px with touch:
// typing in the / list reuses its rows (counted), the arrowed selection survives a keystroke, Escape closes
// and the same list element reopens, Enter chooses, the floating buttons are 44 px and the words reserve
// their height, Post is a round icon labelled "Post", and a long placeholder is cut to fit — never swapped
// for a generic short form.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-pop-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="a"></div><div id="narrow" style="width:320px"></div><div id="live" style="width:320px"></div><div id="feed"></div>
<script src="/ov-composer.js"></script><script src="/ov-home.js"></script>
<script>
OpenVibeComposer.mod({ id: 'pop-test', commands: [
    { name: 'search', hint: 'Find things', insert: '[search] ' },
    { name: 'save', hint: 'Keep it', insert: '[save] ' },
    { name: 'send', hint: 'Go', insert: '[send] ' },
] });
window.box = OpenVibeComposer.mount(document.getElementById('a'), {
    preset: 'post', id: 'p1', user: { username: 'Alex' },
    placeholder: "What's new, Alex? Share a photo from today with everyone",
    onSubmit: async () => { window.popSubmits = (window.popSubmits || 0) + 1; return true; },
    mentions: { search: (q) => q === 'alpha' && !window.deferAlpha ? [{ label: 'First Person', handle: 'alpha' }] :
        new Promise((resolve) => { window.releaseMention = (handle = q) => resolve([{ label: 'Late Person', handle }]); }) },
});
window.box.form.setAttribute('data-ovt-commands', JSON.stringify([
    { name: 'dupe', hint: 'First command', insert: 'first insert' },
    { name: 'spare', hint: 'Other command', insert: 'spare' },
]));
OpenVibeComposer.mod({ id: 'local-command', match: (f) => f === window.box.form, commands: [
    { name: 'dupe', hint: 'Second command', insert: 'second insert' },
] });
OpenVibeComposer.tool('emote', { label: 'Emotes and emoji', run: (_ctx, _button, form) => { window.emotesFrom = form.querySelector('textarea').id; } });
window.liveBox = OpenVibeComposer.mount(document.querySelector('#live'), { preset: 'chat', tools: ['emote'] });
window.liveBox.text.id = 'fixture-live-chat';
window.narrowBox = OpenVibeComposer.mount(document.querySelector('#narrow'), {
    preset: 'agent', run: false, noPlus: true, tools: ['camera', 'file', 'gif', 'emoji'], placeholder: 'Fixture words must return after resize', examples: [],
});
OpenVibeHome.wallTop(document.querySelector('#feed'), { user: { username: 'Fixture' }, token: 'fixture-only',
    apiBase: location.origin, frameBase: location.origin + '/fixture', pulseReady: Promise.resolve({ viewer: { can_post: true } }) });
window.__popNodes = new Set();
window.__popEl = null;
window.__popWatch = () => {
    const pop = document.querySelector('.ovc-pop');
    window.__popEl = pop;
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList && n.classList.contains('ovc-pop-i')) window.__popNodes.add(n); })
        .observe(pop, { childList: true });
};
</script>`;
let finishPost;
const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/api/v1/frame/today') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}'); }
    if (p === '/fixture/status' && req.method === 'POST') {
        req.resume();
        req.on('end', () => { finishPost = () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"fictional-post"}'); }; });
        return;
    }
    if (/^\/[a-z0-9-]+\.(?:js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const KEY = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, Home: 36 };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-pop-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const until = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await wait(40); } return false; };
        const press = async (key, modifiers = 0) => {
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, modifiers, windowsVirtualKeyCode: KEY[key], ...(key === 'Enter' ? { text: '\r' } : {}) });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, modifiers, windowsVirtualKeyCode: KEY[key] });
        };
        const type = async (text) => { await p.send('Input.insertText', { text }); await wait(60); };
        assert.ok(await until(`!!window.box && matchMedia('(pointer: coarse)').matches`), 'the composer mounts on a touch screen');
        await p.evaluate(`document.querySelector('#a textarea').focus(); window.__popWatch(); 1`);

        // Open the list, then type: rows are reused, never re-created per keystroke.
        await type('/');
        assert.ok(await until(`!document.querySelector('.ovc-pop').hidden`), 'the list opens');
        const first = await p.evaluate(`(() => {
            const pop = document.querySelector('.ovc-pop');
            return { added: window.__popNodes.size, rows: pop.querySelectorAll('.ovc-pop-i').length, names: [...pop.querySelectorAll('.ovc-pop-i b')].map((b) => b.textContent) };
        })()`);
        assert.ok(first.rows >= 4, `the list offers the commands (${first.names})`);
        await type('s');
        await wait(150);
        const afterS = await p.evaluate(`window.__popNodes.size`);
        assert.strictEqual(afterS, first.added, 'typing one more letter creates no new row nodes');
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovc-pop') === window.__popEl`), true, 'one list element for the box’s life');

        // Choosing inserts and closes.
        await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); t.value = '/sa'; t.setSelectionRange(3, 3); t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        assert.ok(await until(`[...document.querySelectorAll('.ovc-pop-i b')].some((b) => b.textContent === '/save')`), '/sa offers /save first');
        await press('Enter');
        const chosen = await p.evaluate(`document.querySelector('#a textarea').value`);
        assert.ok(chosen.includes('[save] '), `Enter chose the command (${chosen})`);
        assert.ok(await until(`document.querySelector('.ovc-pop').hidden`), 'choosing closes the list');

        // The arrowed selection survives typing.
        await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); t.value = '/'; t.setSelectionRange(1, 1); t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        assert.ok(await until(`!document.querySelector('.ovc-pop').hidden`), 'the list reopens');
        await press('ArrowDown'); await press('ArrowDown');
        await type('s');
        await wait(150);
        const sel = await p.evaluate(`(() => { const t = document.querySelector('#a textarea');
            return { desc: t.getAttribute('aria-activedescendant') || '', selected: [...document.querySelectorAll('.ovc-pop-i')].findIndex((b) => b.getAttribute('aria-selected') === 'true') }; })()`);
        assert.ok(/-2$/.test(sel.desc), `the selection stayed where the arrows put it (${sel.desc})`);
        assert.strictEqual(sel.selected, 2);

        // Escape closes; the same element reopens for a new trigger.
        await press('Escape');
        assert.ok(await until(`document.querySelector('.ovc-pop').hidden`), 'Escape closes');
        await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); t.value = '/se'; t.setSelectionRange(3, 3); t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        assert.ok(await until(`!document.querySelector('.ovc-pop').hidden`), 'a new trigger reopens');
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovc-pop') === window.__popEl`), true, 'still the one list element');

        // The floating row: 44 px targets, Post a round icon, words never under the buttons.
        const layout = await p.evaluate(`(() => {
            const f = document.querySelector('#a form'), t = f.querySelector('textarea'), row = f.querySelector('.ovt-c-row');
            const send = f.querySelector('[data-ovt-send]');
            const btns = [...f.querySelectorAll('.ovt-c-tools .ovt-btn')].filter((b) => b.getClientRects().length && !b.hidden);
            const texts = t.value;
            t.value = 'one line\\n' + 'words words words words words words '.repeat(14);
            t.dispatchEvent(new Event('input', { bubbles: true }));
            t.scrollTop = t.scrollHeight;
            const tr = t.getBoundingClientRect(), rr = row.getBoundingClientRect(), fr = f.getBoundingClientRect(), sr = send.getBoundingClientRect();
            return {
                padBottom: parseFloat(getComputedStyle(t).paddingBottom),
                rowH: rr.height, rowBottomGap: Math.round(fr.bottom - rr.bottom),
                rowInReserve: rr.top >= tr.bottom - parseFloat(getComputedStyle(t).paddingBottom) - 2,
                scrolledToEnd: t.scrollHeight - t.scrollTop - t.clientHeight <= 1,
                btnMin: Math.min(...btns.map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); })),
                send: { label: send.getAttribute('aria-label'), round: send.classList.contains('ovt-send--round'), text: send.textContent.trim(), w: sr.width, h: sr.height, hasGlyph: !!send.querySelector('svg') },
                sendDisabled: send.disabled, texts,
            };
        })()`);
        assert.strictEqual(layout.send.label, 'Post', 'the Post icon’s label names its action');
        assert.ok(layout.send.round && layout.send.hasGlyph && layout.send.text === '', 'Post is a round icon button');
        assert.ok(layout.send.w >= 44 && layout.send.h >= 44, `Post is a finger target (${layout.send.w}x${layout.send.h})`);
        assert.ok(layout.btnMin >= 44, `the floating tools are finger targets (smallest ${layout.btnMin}px)`);
        assert.ok(layout.padBottom >= layout.rowH, `the words reserve the row’s height (pad ${layout.padBottom} vs row ${layout.rowH})`);
        assert.ok(layout.rowInReserve, 'the row floats inside the reserved end of the text area');
        assert.ok(layout.scrolledToEnd, 'the last line scrolls fully into view, never under the buttons');

        // Floating tools at 390: mic, +, GIF and emoji all stand in the row; the ring stays away until the
        // limit is near, then shows the remaining count (4.463.0 design review).
        const tools390 = await p.evaluate(`(() => { const f = document.querySelector('#a form');
            const vis = (sel) => { const b = f.querySelector(sel); const r = b.getBoundingClientRect(); return getComputedStyle(b).display !== 'none' && r.width > 0; };
            return { gif: vis('.ovc-t-gif'), emoji: vis('.ovc-t-emoji'), mic: vis('.ovc-mic'), plus: vis('.ovc-more') }; })()`);
        assert.deepStrictEqual(tools390, { gif: true, emoji: true, mic: true, plus: true }, 'mic, +, GIF and emoji float at 390');
        const ring = await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); const r = document.querySelector('.ovc-ring');
            const atRest = { hidden: r.hidden };
            t.value = 'x'.repeat(t.maxLength - 50); t.dispatchEvent(new Event('input', { bubbles: true }));
            return { atRest, near: { hidden: r.hidden, n: document.querySelector('.ovc-ring-n').textContent } }; })()`);
        assert.strictEqual(ring.near.hidden, false, 'the ring appears near the limit');
        assert.strictEqual(ring.near.n, '50', '…with the remaining count inside it');
        assert.strictEqual(ring.atRest.hidden, true, 'with ordinary text far from the limit the ring stays away');
        await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovc-ring').hidden`), true, 'empty box: no spinner-like ring');

        // The placeholder: the box’s own words, cut to fit — never a generic short form swapped in.
        const ph = await p.evaluate(`(() => { const t = document.querySelector('#a textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); t.blur(); return t.placeholder; })()`);
        assert.ok(ph.startsWith("What's new, Alex?"), `the placeholder is the site’s own words (${ph})`);
        assert.ok(ph.endsWith('…') || ph.length < 57, 'a long placeholder is cut to fit the box');
        assert.notStrictEqual(ph, 'Message…', 'no generic short form jumps in');

        // Two commands with the same name both keep their own visible labels and callbacks as others drop out.
        const enterText = (value) => p.evaluate(`(() => { const t = window.box.text; t.focus(); t.value = ${JSON.stringify(value)};
            t.setSelectionRange(t.value.length, t.value.length); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await enterText('/');
        assert.ok(await until(`document.querySelectorAll('#a .ovc-pop-i b').length > 4`));
        await enterText('/du');
        assert.ok(await until(`document.querySelectorAll('#a .ovc-pop-i').length === 2`));
        await p.evaluate(`[...document.querySelectorAll('#a .ovc-pop-i')].find((b) => b.textContent.includes('Second command')).click()`);
        assert.equal(await p.evaluate(`window.box.text.value`), 'second insert');

        // Escape while an older row is displayed, and before the first answer, both cancel the async response.
        for (const prior of [true, false]) {
            if (prior) { await enterText('@alpha'); assert.ok(await until(`!document.querySelector('#a .ovc-pop').hidden`)); }
            await p.evaluate(`window.releaseMention = null`);
            await enterText(prior ? '@alphax' : '@nobody');
            assert.ok(await until(`typeof window.releaseMention === 'function'`));
            await press('Escape');
            await p.evaluate(`new Promise((done) => { window.releaseMention(); requestAnimationFrame(() => requestAnimationFrame(done)); })`);
            assert.equal(await p.evaluate(`window.box.text.getAttribute('aria-expanded')`), 'false');
            assert.ok(await until(`document.querySelector('#a .ovc-pop').hidden`));
        }

        // Widening restores the original (then an externally changed placeholder), and repeats after shrinking.
        const narrowInit = await p.evaluate(`window.narrowBox.text.placeholder`);
        assert.match(narrowInit, /…$/);
        await p.evaluate(`document.querySelector('#narrow').style.width = '100%'`);
        // Use an independently resizable reply card so its textarea can really fit the entire placeholder. (An empty post
        // box at rest is the folded row (polish F1), which keeps its words whole: feed-composer-fold-chrome.)
        await p.evaluate(`(() => { const a = document.createElement('div'); a.style.width = '150px'; document.body.append(a);
            window.resizeBox = OpenVibeComposer.mount(a, { preset: 'comment', tools: [], noPlus: true, examples: [], placeholder: 'Fixture words must return after resize' });
            window.resizeHost = a; })()`);
        assert.ok(await until(`window.resizeBox.text.placeholder.endsWith('…')`));
        await p.evaluate(`window.resizeHost.style.width = '100%'`);
        assert.ok(await until(`window.resizeBox.text.placeholder === 'Fixture words must return after resize'`), 'the full original returns');
        await p.evaluate(`window.resizeHost.style.width = '150px'; window.resizeBox.text.placeholder = 'The site changed its own invitation';`);
        assert.ok(await until(`window.resizeBox.text.placeholder.startsWith('The site') && window.resizeBox.text.placeholder.endsWith('…')`));
        await p.evaluate(`window.resizeHost.style.width = '100%'`);
        assert.ok(await until(`window.resizeBox.text.placeholder === 'The site changed its own invitation'`));

        await p.evaluate(`window.box.text.value = 'x'.repeat(window.box.text.maxLength - 100); window.box.text.dispatchEvent(new Event('input', { bubbles: true }));`);
        assert.equal(await p.evaluate(`window.box.form.querySelector('.ovc-ring-n').textContent`), '100');
        const available = await p.evaluate(`['camera','file','gif','emoji'].map((id) => window.narrowBox.form.querySelector('.ovc-t-' + id).getClientRects().length > 0)`);
        assert.deepEqual(available, [true, true, true, true], 'no + tray: camera and file are not hidden');
        await p.evaluate(`(() => { const b = window.liveBox.form.querySelector('.ovc-t-emote'); if (b.getClientRects().length) b.click(); })()`);
        assert.equal(await p.evaluate(`window.emotesFrom`), 'fixture-live-chat', 'the chat wrapper’s named tool stays in its own row');

        // The actual Shared Feed changes the accessible progress label, never the original SVG.
        assert.ok(await until(`!!document.querySelector('#feed [data-ovt-send] svg')`));
        await p.evaluate(`(() => { const form = document.querySelector('#feed form'), t = form.querySelector('textarea');
            t.value = 'Synthetic feed note'; t.dispatchEvent(new Event('input', { bubbles: true })); form.querySelector('[data-ovt-send]').click(); })()`);
        assert.ok(await until(`document.querySelector('#feed [data-ovt-send]').getAttribute('aria-label') === 'Posting'`));
        assert.equal(await p.evaluate(`!!document.querySelector('#feed [data-ovt-send] svg')`), true);
        const requestDeadline = Date.now() + 6000;
        while (!finishPost && Date.now() < requestDeadline) await wait(40);
        assert.equal(typeof finishPost, 'function', 'the real Feed sends to the fixture');
        finishPost();
        assert.ok(await until(`document.querySelector('#feed [data-ovt-send]').getAttribute('aria-label') === 'Post'`));
        assert.equal(await p.evaluate(`!!document.querySelector('#feed [data-ovt-send] svg')`), true);

        // While the new query is debouncing or waiting for its answer, every selection path must leave the word alone.
        // Make room above the composer for the actual tap, rather than tapping outside the viewport.
        await p.evaluate(`document.querySelector('#a').style.marginTop = '120px'`);
        const firstMention = `document.querySelector('#a .ovc-pop:not([hidden]) .ovc-pop-i b')?.textContent === 'First Person'`;
        const submitsBefore = await p.evaluate('window.popSubmits || 0');
        for (const sameQuery of [false, true]) {
            for (const action of ['Enter', 'Tab', 'Tap']) {
                await enterText('@alpha');
                assert.ok(await until(firstMention));
                const q = sameQuery ? '@alpha' : '@bravo';
                await p.evaluate(`(() => {
                    window.deferAlpha = ${sameQuery};
                    window.releaseMention = null;
                    const t = window.box.text;
                    t.value = ${JSON.stringify(q)}; t.setSelectionRange(t.value.length, t.value.length);
                    t.dispatchEvent(new Event('input', { bubbles: true }));
                    const action = ${JSON.stringify(action)};
                    if (action === 'Tap') document.querySelector('#a .ovc-pop-i').click();
                    else t.dispatchEvent(new KeyboardEvent('keydown', { key: action, bubbles: true, cancelable: true }));
                })()`);
                assert.equal(await p.evaluate('window.box.text.value'), q, action + ' ignores previous results during debounce');
                assert.ok(await until(`typeof window.releaseMention === 'function'`), 'the debounce still runs');
                assert.equal(await p.evaluate(`document.querySelector('#a .ovc-pop-i').getAttribute('aria-disabled')`), 'true');
                assert.equal(await p.evaluate(`window.box.text.hasAttribute('aria-activedescendant')`), false);
                await press('ArrowDown');
                if (action === 'Tap') {
                    const point = await p.evaluate(`(() => { const r = document.querySelector('#a .ovc-pop-i').getBoundingClientRect();
                        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
                    assert.ok(point.y > 0 && point.y < 900, 'the tap hits an on-screen option');
                    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
                    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                } else await press(action);
                assert.equal(await p.evaluate('window.box.text.value'), q, action + ' ignores previous results while waiting');
                assert.equal(await p.evaluate(`window.box.text.hasAttribute('aria-activedescendant')`), false);
                if (action === 'Tab') {
                    assert.equal(await p.evaluate('document.activeElement === window.box.text'), false, 'Tab still moves focus');
                    await p.evaluate(`window.releaseMention('late-blurred'); window.releaseMention = null`);
                    await enterText(q);
                    assert.ok(await until(`typeof window.releaseMention === 'function'`));
                }
                await p.evaluate(`window.releaseMention('latest'); window.deferAlpha = false`);
                assert.ok(await until(`document.querySelector('#a .ovc-pop-i b')?.textContent === 'Late Person'`));
                await press('Enter');
                assert.equal(await p.evaluate('window.box.text.value'), '@latest ', 'the current result becomes selectable');
            }
        }
        assert.equal(await p.evaluate('window.popSubmits || 0'), submitsBefore, 'pending Enter never submits the draft');
        // A selected range is not an active mention: the list closes, and Enter is the box's own (it replaces the range),
        // never the old choice.
        await enterText('@alpha');
        assert.ok(await until(`${firstMention} && window.box.text.getAttribute('aria-expanded') === 'true'`));
        await p.evaluate(`window.box.text.setSelectionRange(0, window.box.text.value.length)`);
        assert.ok(await until(`window.box.text.getAttribute('aria-expanded') === 'false'`), 'a selected range closes the list');
        await press('Enter');
        assert.ok(!(await p.evaluate('window.box.text.value')).includes('@alpha'), 'a selected range does not take the old choice');

        // The caret leaves the mention without typing (review of 4.463.0, 12-22: Ctrl+Home left the list standing and it
        // swallowed every Enter after it). A move off the word closes the list; a move within it asks again, and the old
        // rows never insert. At a phone's width and a desktop's.
        await p.evaluate(`window.__enters = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Enter') window.__enters++; }); 1`);
        const listOpen = `window.box.text.getAttribute('aria-expanded') === 'true' && !document.querySelector('#a .ovc-pop').hidden`;
        const listGone = `window.box.text.getAttribute('aria-expanded') === 'false' && !window.box.text.hasAttribute('aria-activedescendant')`;
        for (const width of [390, 1280]) {
            await p.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
            await enterText('Hi @alpha');
            assert.ok(await until(`${firstMention} && ${listOpen}`), `${width}: the mention list opens`);
            await press('Home', 2);
            assert.equal(await p.evaluate('window.box.text.selectionStart'), 0, `${width}: Ctrl+Home moved the caret to the start`);
            assert.ok(await until(listGone), `${width}: moving the caret off the mention closes the list`);
            assert.ok(await until(`document.querySelector('#a .ovc-pop').hidden`), `${width}: …and it leaves the screen`);
            const enters = await p.evaluate('window.__enters');
            await press('Enter');
            assert.equal(await p.evaluate('window.__enters'), enters + 1, `${width}: Enter after the move is the box's own again, not the old list's`);
            assert.ok(!(await p.evaluate('window.box.text.value')).includes('@alpha '), `${width}: the old choice was not inserted`);

            // The key comes before the caret's selectionchange: that one Enter closes the list and nothing else.
            await enterText('Hi @alpha');
            assert.ok(await until(`${firstMention} && ${listOpen}`));
            const early = await p.evaluate(`(() => { const t = window.box.text; t.setSelectionRange(0, 0);
                const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); t.dispatchEvent(e);
                return { prevented: e.defaultPrevented, expanded: t.getAttribute('aria-expanded'), value: t.value }; })()`);
            assert.deepEqual(early, { prevented: true, expanded: 'false', value: 'Hi @alpha' }, `${width}: an Enter ahead of the caret's event only closes the stale list`);
            await press('Enter');
            assert.equal(await p.evaluate('window.__enters'), enters + 2, `${width}: the next Enter is the box's own`);

            // A move within the word: the list asks again for what is before the caret; until it answers, the old rows
            // are disabled and Enter inserts nothing; the new answer is the one that inserts.
            await enterText('@alpha');
            assert.ok(await until(`${firstMention} && ${listOpen}`));
            await p.evaluate('window.releaseMention = null');
            await press('ArrowLeft');
            assert.ok(await until(`typeof window.releaseMention === 'function'`), `${width}: a caret moved within the mention searches again`);
            assert.equal(await p.evaluate(`document.querySelector('#a .ovc-pop-i').getAttribute('aria-disabled')`), 'true', `${width}: the old rows are disabled`);
            const submits = await p.evaluate('window.popSubmits || 0');
            await press('Enter');
            assert.equal(await p.evaluate('window.box.text.value'), '@alpha', `${width}: the old result does not insert`);
            assert.equal(await p.evaluate('window.popSubmits || 0'), submits, `${width}: nor does that Enter send`);
            await p.evaluate(`window.releaseMention('alph')`);
            assert.ok(await until(`document.querySelector('#a .ovc-pop-i b')?.textContent === 'Late Person' && ${listOpen}`));
            await press('Enter');
            assert.equal(await p.evaluate('window.box.text.value'), '@alph a', `${width}: the new answer inserts at the word before the caret`);
            await enterText('');
        }

        console.log('composer-pop-chrome: caret moves close or refresh the list; one diffed list, stale query and selected-range rejection, Escape/choose, floating 44px row, Post icon, fitted placeholder');
    } finally {
        await browser.close().catch(() => {});
        server.closeAllConnections();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
