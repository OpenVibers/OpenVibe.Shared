'use strict';
const serveCss = require('./helpers/serve-css');
// The view switcher remembered per place (R1220-0803-2): one thread of content shown as channel,
// forum, media grid or feed (renderers: ov-thread views, #912); this is only the switch. In real Chrome:
//   - a [data-ov-view-switch] builds its radiogroup; the remembered view for its place wins on load;
//   - choosing writes the place's memory, sets data-view, fires ov-view-change and calls onChange;
//   - arrow keys move and choose; a pre-rendered set of buttons is adopted, not duplicated;
//   - another place remembers its own view; detach puts the element back; late-added switches attach.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
assert.ok(require('../files').isBrowserFile('ov-view-switch.js') && require('../files').isBrowserFile('ov-view-switch.css'), 'sites serve the switcher and its sheet');
assert.strictEqual(require('../package.json').exports['./ov-view-switch'], './ov-view-switch.js', 'the package exports it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-view-switch-chrome: source checks passed; browser part skipped (no Chrome)'); process.exit(0); }

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--text-secondary:#a7b3c9;--accent:#2dd4bf;--on-accent:#06251f;--bg-card:#151923;--border:#26314d}body{margin:0;padding:20px;background:#0b1220;color:#f0f2f6;font:15px system-ui}</style>
<div id="sw-a" data-ov-view-switch data-ov-place="media:forum:42"></div>
<div id="sw-b" data-ov-view-switch data-ov-place="live:channel:alex" data-ov-view="forum">
  <button type="button" data-ov-view-value="channel">Channel</button>
  <button type="button" data-ov-view-value="forum">Forum</button>
</div>
<div id="sw-c"></div>
<script>
localStorage.setItem('ov-view:media:forum:42', 'feed');
window.__ev = [];
document.addEventListener('ov-view-change', (e) => window.__ev.push({ place: e.detail.place, view: e.detail.view }));
window.__handleA = null;
</script>
<script src="/ov-view-switch.js"></script>
<script>
window.__handleA = OpenVibeViewSwitch.attach(document.getElementById('sw-c'), { place: 'media:forum:99', views: ['channel', 'feed'], value: 'feed' });
</script>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-view-switch.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-view-switch.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const state = (sel) => `(() => { const el = document.querySelector('${sel}'); if (!el) return null;
    const btns = [...el.querySelectorAll('[data-ov-view-value]')];
    return { n: btns.length, values: btns.map((b) => b.getAttribute('data-ov-view-value')),
        checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null,
        view: el.dataset.view || null, groupRole: el.querySelector('[role="radiogroup"]')?.getAttribute('role') || null,
        focused: document.activeElement?.getAttribute?.('data-ov-view-value') || null }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-view-switch-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await pause(400);

        // A: remembered feed wins over the default first view; four choices built.
        let a = await p.evaluate(state('#sw-a'));
        assert.deepStrictEqual(a.values, ['channel', 'forum', 'media', 'feed'], `A builds the four views (${JSON.stringify(a.values)})`);
        assert.strictEqual(a.checked, 'feed', 'A opens on the remembered view');
        assert.strictEqual(a.view, 'feed');
        assert.strictEqual(a.groupRole, 'radiogroup');

        // B: pre-rendered buttons adopted (still two), data-ov-view honoured.
        let b = await p.evaluate(state('#sw-b'));
        assert.strictEqual(b.n, 2, `B keeps its two buttons (${b.n})`);
        assert.strictEqual(b.checked, 'forum', 'B opens on its data-ov-view');

        // C: explicit attach with options.
        let c = await p.evaluate(state('#sw-c'));
        assert.deepStrictEqual(c.values, ['channel', 'feed']);
        assert.strictEqual(c.checked, 'feed', 'C honours the attach value');

        // Choose Forum on A by click: memory, dataset, event.
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').click()`);
        await pause(150);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'forum');
        assert.strictEqual(a.view, 'forum', 'data-view follows the choice');
        const stored = await p.evaluate(`localStorage.getItem('ov-view:media:forum:42')`);
        assert.strictEqual(stored, 'forum', 'the choice is remembered for the place');
        const evs = await p.evaluate(`window.__ev`);
        assert.deepStrictEqual(evs.filter((e) => e.place === 'media:forum:42'), [{ place: 'media:forum:42', view: 'forum' }], `ov-view-change fired once with the place (${JSON.stringify(evs)})`);

        // Arrow keys move and choose (radiogroup pattern), focus follows.
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').focus()`);
        await p.evaluate(`document.querySelector('#sw-a [role="radiogroup"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
        await pause(150);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'media', 'ArrowRight chooses the next view');
        assert.strictEqual(a.focused, 'media', 'focus moved with the choice');

        // Places remember independently.
        assert.strictEqual(await p.evaluate(`localStorage.getItem('ov-view:live:channel:alex')`), null, 'B untouched by A\'s choices');
        assert.strictEqual(await p.evaluate(`OpenVibeViewSwitch.remembered('media:forum:42')`), 'media', 'remembered() reads the place (the keyboard choice)');

        // Detach A: built buttons go, the element is back as it was; re-attach finds the memory again.
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-a')).detach()`);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.n, 0, 'detach removes the built group');
        assert.strictEqual(a.view, null, 'detach clears data-view');
        await p.evaluate(`OpenVibeViewSwitch.scan(document)`);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'media', 're-attach restores the remembered view');

        // A switch added later attaches itself (the observer), with its own memory.
        await p.evaluate(`localStorage.setItem('ov-view:late:1', 'feed');
            const d = document.createElement('div'); d.id = 'sw-d'; d.setAttribute('data-ov-view-switch', ''); d.setAttribute('data-ov-place', 'late:1');
            document.body.appendChild(d)`);
        await pause(500);
        const d = await p.evaluate(state('#sw-d'));
        assert.strictEqual(d.checked, 'feed', 'a late-added switch attaches on its remembered view');

        assert.deepStrictEqual(errors, [], `no page errors (${errors.join('; ')})`);
        console.log('ov-view-switch-chrome: remembered-per-place choices, adoption without duplication, keyboard radiogroup, detach/reattach, late attach: passed');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
