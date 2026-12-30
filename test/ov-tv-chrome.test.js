'use strict';
// ov-tv.js (plan 178) in real Chrome: what keeps an arrow and where an arrow goes, with the browser's own focus,
// selection, top layer and shadow roots, which stubs can't show. Each case is a fault found in review:
//   - a textarea that begins with an empty line, caret at the start: Up kept by the field, so the remote was stuck;
//   - an editable with several lines (Chrome's editing makes a <div> per line): Up and Down left it from any line;
//   - two modal dialogs, the top one earlier in the page: the arrows were sent to the inert one under it;
//   - a field inside a shadow root: the page only saw its host, so Down left a textarea from its first line;
//   - a field Back let go of: its own Enter handler still sent, and its own Up handler still kept the arrow;
//   - Back with a modal dialog or sheet open: it went back a page, dialog and all, where Escape would have closed it.
// And the ones OpenVibe.Live found on a TV-sized screen (Live#1849), so it can use this file for its own:
//   - a tile its focus look lifts a pixel: its own row counted as "below" it, and Down went sideways for ever;
//   - a player's box that takes focus: no arrow reached the play button inside it;
//   - a <span role="button">: Enter pressed nothing (the browser presses only native buttons), and an aria-disabled one
//     must stay unpressed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-tv-chrome: skipped (browser part; no Chrome)'); process.exit(0); }

const page = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<style>body{margin:0;padding:20px} .b{display:block;margin:10px 0;width:300px}</style>
<button id="top" class="b">Top</button>
<textarea id="ta" class="b" rows="4"></textarea>
<div id="ce" class="b" contenteditable="true"><div>line one</div><div>line two</div><div><br></div><div>line four</div></div>
<div id="host" class="b"></div>
<button id="bottom" class="b">Bottom</button>
<dialog id="upper"><button id="upper-a" class="b">Upper A</button><button id="upper-b" class="b">Upper B</button></dialog>
<dialog id="base"><button id="base-a" class="b">Base A</button><button id="base-b" class="b">Base B</button></dialog>
<textarea id="chat" class="b">hello</textarea>
<button id="open" class="b">Open</button>
<dialog id="dlg"><button id="in" class="b">Inside</button></dialog>
<dialog id="stay"><button id="stay-in" class="b">Will not close</button></dialog>
<div id="sheet" role="dialog" aria-modal="true" hidden><button id="sheet-in">In the sheet</button></div>
<div style="display:flex;gap:2px"><button id="tile-a">Clips</button><button id="tile-b" style="transform:translateY(-1px)">Hours</button></div>
<button id="under" class="b" style="margin-top:60px">Under the tiles</button>
<div id="player" tabindex="0" style="position:relative;width:300px;height:160px"><button id="play" style="position:absolute;left:8px;bottom:8px">Play</button></div>
<span id="pen" role="button" tabindex="0">Edit</span> <span id="pen-off" role="button" tabindex="0" aria-disabled="true">Edit (off)</span>
<script>window.__pens = []; for (const id of ['pen', 'pen-off']) document.getElementById(id).addEventListener('click', () => window.__pens.push(id));
window.__sent = 0; window.__recall = 0; const chat = document.getElementById('chat');
chat.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); window.__sent++; } if (e.key === 'ArrowUp' && chat.selectionStart === 0) { e.preventDefault(); window.__recall++; } });
document.getElementById('stay').addEventListener('cancel', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => { const s = document.getElementById('sheet'); if (e.key === 'Escape' && !s.hidden) s.hidden = true; });</script>
<script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<textarea id="inner" rows="3">one\\ntwo</textarea>';</script>
<script src="/ov-tv.js"></script>`;

const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/ov-tv.js' || url === '/ov-tv.css') {
        res.writeHead(200, { 'content-type': url.endsWith('.js') ? 'application/javascript' : 'text/css' });
        return res.end(fs.readFileSync(path.join(ROOT, url.slice(1))));
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, GoBack: 461 };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-tv-chrome-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 900 });
        const base = `http://127.0.0.1:${server.address().port}`;
        await p.goto(base + '/before', { maxMs: 6000 });   // a page behind, for Back
        await p.goto(base + '/?tv=1', { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`document.documentElement.classList.contains('ov-tv')`), '?tv=1 turns TV mode on'), { timeout: 4000, every: 50 });
        const press = async (k) => {
            const ev = { key: k, code: k === 'GoBack' ? '' : k, windowsVirtualKeyCode: VK[k] };
            await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...ev });
            if (k === 'Enter') await p.send('Input.dispatchKeyEvent', { type: 'char', text: '\r', ...ev });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
        };
        // The focused element's id, inside a shadow root too, and where its caret is.
        const where = () => p.evaluate(`(() => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
            const sel = getSelection(), n = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
            return { id: a && a.id, caret: typeof a.selectionStart === 'number' ? a.selectionStart : null,
                line: n && a.isContentEditable ? (n.nodeType === 3 ? n.parentNode : n).textContent : null }; })()`);

        // A textarea that begins with an empty line, the caret at its very start: it is on the first line, so Up leaves.
        await p.evaluate(`(() => { const t = document.getElementById('ta'); t.value = '\\nabc'; t.focus(); t.setSelectionRange(0, 0); })()`);
        await press('ArrowUp');
        assert.strictEqual((await where()).id, 'top', 'Up from the start of a textarea that begins with an empty line moves to the control above');
        // Still a field's own lines elsewhere: on the second line Up moves the caret, not focus.
        await p.evaluate(`(() => { const t = document.getElementById('ta'); t.focus(); t.setSelectionRange(2, 2); })()`);
        await press('ArrowUp');
        assert.deepStrictEqual(await where(), { id: 'ta', caret: 0, line: null }, 'Up on the second line moves the caret to the first');

        // An editable with four lines (<div> per line, an empty one as <div><br></div>): Up and Down move the caret
        // between its lines and leave only from the first and the last.
        const caretIn = (n, at) => p.evaluate(`(() => { const c = document.getElementById('ce'); c.focus(); const line = c.children[${n}];
            const r = document.createRange(); r.setStart(line.firstChild.nodeType === 3 ? line.firstChild : line, ${at}); r.collapse(true);
            const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
        await caretIn(1, 4);
        await press('ArrowUp');
        assert.deepStrictEqual(await where(), { id: 'ce', caret: null, line: 'line one' }, 'Up on an editable\'s second line moves to its first');
        await caretIn(1, 4);
        await press('ArrowDown');
        assert.strictEqual((await where()).id, 'ce', 'Down on the second line stays in the editable');
        await caretIn(3, 2);
        await press('ArrowUp');
        assert.strictEqual((await where()).id, 'ce', 'Up from the last line goes to the empty line above it');
        await caretIn(0, 3);
        await press('ArrowUp');
        assert.strictEqual((await where()).id, 'ta', 'Up on the first line leaves the editable');
        await caretIn(3, 4);
        await press('ArrowDown');
        assert.notStrictEqual((await where()).id, 'ce', 'Down on the last line leaves the editable');

        // A textarea inside a shadow root keeps its own lines: Down on the first moves the caret, Down on the last leaves.
        await p.evaluate(`(() => { const t = document.getElementById('host').shadowRoot.getElementById('inner'); t.focus(); t.setSelectionRange(1, 1); })()`);
        await press('ArrowDown');
        const inShadow = await where();
        assert.strictEqual(inShadow.id, 'inner', 'Down on the first line of a textarea in a shadow root stays in it');
        assert.ok(inShadow.caret > 3, 'and moves its caret to the second line: ' + inShadow.caret);
        await press('ArrowDown');
        assert.strictEqual((await where()).id, 'bottom', 'Down on its last line moves on');

        // Two modal dialogs: the base opened first, the upper one (earlier in the page) on top of it. The arrows stay
        // in the upper one, which holds focus; the base under it is inert.
        await p.evaluate(`(() => { document.getElementById('base').showModal(); document.getElementById('upper').showModal(); document.getElementById('upper-a').focus(); })()`);
        await press('ArrowDown');
        assert.strictEqual((await where()).id, 'upper-b', 'Down moves within the top dialog');
        await press('ArrowUp');
        assert.strictEqual((await where()).id, 'upper-a', 'Up moves back within it');
        await p.evaluate(`document.getElementById('upper').close()`);
        await p.evaluate(`document.getElementById('base-a').focus()`);
        await press('ArrowDown');
        assert.strictEqual((await where()).id, 'base-b', 'once the top one closes, the base dialog holds the remote');
        await p.evaluate(`document.getElementById('base').close()`);

        // A field Back let go of: Enter goes back into it and sends nothing, though the field sends on its own Enter.
        await p.evaluate(`(() => { const t = document.getElementById('chat'); t.focus(); t.setSelectionRange(0, 0); })()`);
        await press('GoBack');
        await press('Enter');
        assert.strictEqual(await p.evaluate('window.__sent'), 0, 'Enter after Back sends nothing');
        assert.strictEqual((await where()).id, 'chat', 'and focus stays in the field');
        await press('Enter');
        assert.strictEqual(await p.evaluate('window.__sent'), 1, 'the next Enter is the field\'s own again');
        // Its arrows move focus, though the field keeps Up for itself (it recalls the last message there).
        await p.evaluate(`(() => { const t = document.getElementById('chat'); t.setSelectionRange(0, 0); })()`);
        await press('GoBack');
        await press('ArrowUp');
        assert.strictEqual(await p.evaluate('window.__recall'), 0, 'Up after Back is not the field\'s');
        assert.notStrictEqual((await where()).id, 'chat', 'it moves focus out of the field');

        // A tile lifted a pixel (its focus look on a home page): Down goes to the button under the row, not the tile beside it.
        await p.evaluate(`document.getElementById('tile-b').focus()`);
        await press('ArrowDown');
        assert.strictEqual((await where()).id, 'under', 'Down from a lifted tile goes under its row');
        // A player's box that takes focus: Right goes into it, to its play button.
        await p.evaluate(`document.getElementById('player').focus()`);
        await press('ArrowRight');
        assert.strictEqual((await where()).id, 'play', 'Right from the player\'s box reaches its play button');
        // Enter presses a span role="button", and never an aria-disabled one.
        await p.evaluate(`document.getElementById('pen').focus()`);
        await press('Enter');
        await p.evaluate(`document.getElementById('pen-off').focus()`);
        await press('Enter');
        assert.deepStrictEqual(await p.evaluate('window.__pens'), ['pen'], 'Enter pressed the custom button, not the disabled one');

        // Back with a modal dialog open closes it, focus goes back to what opened it, and the page stays.
        await p.evaluate(`(() => { document.getElementById('open').focus(); document.getElementById('dlg').showModal(); })()`);
        await press('GoBack');
        await h.eventually(async () => assert.strictEqual(await p.evaluate('document.getElementById("dlg").open'), false, 'Back closes the dialog'), { timeout: 2000, every: 50 });
        assert.strictEqual(await p.evaluate('location.pathname'), '/', 'and stays on the page');
        assert.strictEqual((await where()).id, 'open', 'focus goes back to the button that opened it');
        // A sheet that is not a <dialog> closes on the Escape its own script listens for.
        await p.evaluate(`(() => { document.getElementById('open').focus(); document.getElementById('sheet').hidden = false; document.getElementById('sheet-in').focus(); })()`);
        await press('GoBack');
        assert.strictEqual(await p.evaluate('document.getElementById("sheet").hidden'), true, 'Back closes an aria-modal sheet');
        assert.strictEqual((await where()).id, 'open', 'and focus goes back to its opener');
        // A dialog that refuses to close (its cancel is prevented) does not hold the remote: Back again leaves.
        await p.evaluate(`(() => { document.getElementById('open').focus(); document.getElementById('stay').showModal(); })()`);
        await press('GoBack');
        assert.strictEqual(await p.evaluate('document.getElementById("stay").open && location.pathname'), '/', 'the first Back asks it to close; it stays, so does the page');
        await press('GoBack');
        await h.eventually(async () => assert.strictEqual(await p.evaluate('location.pathname'), '/before', 'Back again goes back a page'), { timeout: 4000, every: 50 });
    } finally {
        await browser.close();
        server.close();
    }
    console.log('ov-tv-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
