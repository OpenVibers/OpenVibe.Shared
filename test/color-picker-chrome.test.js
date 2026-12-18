'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('color-picker-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Colour</title><link rel="stylesheet" href="/ov-color-picker.css"><style>body{margin:0;padding:16px;background:#0b0f17;color:#e6edf7;font:16px/1.4 system-ui}:root{--accent:#3b82f6;--ok:#22c55e;--warn:#eab308;--bad:#ef4444;--text-primary:#e6edf7;--bg-card:#111827;--border:#334155}</style></head><body><form id="f"><label for="c">Accent colour</label><input id="c" name="color" type="color" value="#8b5cf6"><label for="locked">Locked colour</label><input id="locked" name="locked" type="color" value="#808080" disabled><fieldset id="outer" disabled><legend>Disabled group</legend><fieldset id="inner"><label for="grouped">Grouped colour</label><input id="grouped" name="grouped" type="color" value="#123456"></fieldset></fieldset></form><script src="/ov-color-picker.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const file = u.pathname === '/ov-color-picker.js' ? 'ov-color-picker.js' : u.pathname === '/ov-color-picker.css' ? 'ov-color-picker.css' : null;
    if (file) { res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, file))); }
    res.writeHead(404); res.end();
});
(async () => {
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovcp-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(base + '/', { maxMs: 6000 });
        const start = JSON.parse(await p.evaluate(`JSON.stringify({native:!!document.querySelector('input[type=color].ovcp-native'), swatches:document.querySelectorAll('.ovcp-swatches .ovcp-dot').length, preview:!!document.querySelector('.ovcp-preview'), area:!!document.querySelector('.ovcp-area'), hue:!!document.querySelector('.ovcp-hue'), hex:!!document.querySelector('.ovcp-hex'), value:document.getElementById('c').value, over:document.documentElement.scrollWidth-innerWidth})`));
        assert.ok(start.native && start.preview && start.area && start.hue && start.hex, 'native input and all custom parts exist');
        assert.ok(start.swatches >= 6, 'theme swatches are present');
        assert.strictEqual(start.value, '#8b5cf6', 'native value kept');
        assert.strictEqual(start.over, 0, 'no sideways scroll at 390');
        const locked = JSON.parse(await p.evaluate(`(() => { const n=document.getElementById('locked'), w=n.closest('.ovcp'); return JSON.stringify({disabled:n.disabled,name:n.name,label:n.labels && n.labels[0] && n.labels[0].textContent,controls:[...w.querySelectorAll('button,input')].filter(x=>x!==n).every(x=>x.disabled),value:n.value}); })()`));
        assert.strictEqual(locked.disabled, true, 'the disabled native field stays disabled');
        assert.strictEqual(locked.name, 'locked', 'its form name is kept');
        assert.match(locked.label || '', /Locked colour/, 'its label is kept');
        assert.strictEqual(locked.controls, true, 'the custom controls are disabled too');
        const grouped = JSON.parse(await p.evaluate(`(() => { const n=document.getElementById('grouped'), w=n.closest('.ovcp'); return JSON.stringify({disabled:n.matches(':disabled'),value:n.value,controls:[...w.querySelectorAll('button,input')].filter(x=>x!==n).every(x=>x.disabled)}); })()`));
        assert.strictEqual(grouped.disabled, true, 'a fieldset-disabled native field is effectively disabled');
        assert.strictEqual(grouped.controls, true, 'a fieldset-disabled picker disables its custom controls');
        // Toggle the fieldset after attach: the picker must disable and enable without a reload.
        const toggled = JSON.parse(await p.evaluate(`(async () => { const fs=document.getElementById('outer'); const n=document.getElementById('grouped'), w=n.closest('.ovcp'), before=n.value;
            const tick=()=>new Promise(r=>setTimeout(r,50));
            fs.disabled=false; await tick(); const enabled={native:n.matches(':disabled'),controls:[...w.querySelectorAll('button,input')].filter(x=>x!==n).every(x=>x.disabled),tab:w.querySelector('.ovcp-area').tabIndex};
            const sw=w.querySelector('.ovcp-swatches .ovcp-dot'); sw.click(); const changed=n.value;
            fs.disabled=true; await tick(); const disabled={native:n.matches(':disabled'),controls:[...w.querySelectorAll('button,input')].filter(x=>x!==n).every(x=>x.disabled),tab:w.querySelector('.ovcp-area').tabIndex};
            const held=n.value; w.querySelector('.ovcp-area').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
            return JSON.stringify({before,enabled,changed,disabled,held,after:n.value}); })()`));
        assert.strictEqual(toggled.enabled.native, false, 'fieldset enable reaches the native field: '+JSON.stringify(toggled));
        assert.strictEqual(toggled.enabled.controls, false, 'custom controls re-enable');
        assert.strictEqual(toggled.enabled.tab, 0, 'the area returns to the tab order');
        assert.notStrictEqual(toggled.changed, toggled.before, 'an enabled picker can edit');
        assert.strictEqual(toggled.disabled.native, true, 'fieldset disable reaches the native field');
        assert.strictEqual(toggled.disabled.controls, true, 'custom controls disable');
        assert.strictEqual(toggled.disabled.tab, -1, 'the area leaves the tab order');
        assert.strictEqual(toggled.after, toggled.held, 'no edit gets through while disabled');
        const chosen = await p.evaluate("document.querySelectorAll('.ovcp-swatches .ovcp-dot')[0].click(), document.getElementById('c').value");
        assert.match(chosen, /^#[0-9a-f]{6}$/);
        assert.strictEqual(await p.evaluate("document.querySelector('.ovcp-hex').value"), chosen, 'hex follows the swatch');
        assert.ok(await p.evaluate("document.querySelector('.ovcp-recent .ovcp-dot') !== null"), 'the chosen colour is remembered');
        await p.evaluate("const a=document.querySelector('.ovcp-area'); a.focus(); a.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));");
        const afterKey = await p.evaluate("document.getElementById('c').value");
        assert.notStrictEqual(afterKey, chosen, 'the saturation area answers arrow keys');
        const typed = await p.evaluate("const w=document.getElementById('c').closest('.ovcp'); const x=w.querySelector('.ovcp-hex'); x.value='#00ff00'; x.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('c').value");
        assert.strictEqual(typed, '#00ff00', 'hex entry writes the native input');
        assert.strictEqual(await p.evaluate("new FormData(document.getElementById('f')).get('color')"), '#00ff00', 'the form still posts the colour');
        // Grey and black keep the hue the person chose instead of jumping to red.
        const grey = await p.evaluate(`(() => { const w=document.getElementById('c').closest('.ovcp'), h=w.querySelector('.ovcp-hex'), hue=w.querySelector('.ovcp-hue'), area=w.querySelector('.ovcp-area');
            h.value='#808080'; h.dispatchEvent(new Event('change',{bubbles:true})); hue.value='220'; hue.dispatchEvent(new Event('input',{bubbles:true})); area.focus(); for(let i=0;i<12;i++) area.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true})); for(let i=0;i<12;i++) area.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); return document.getElementById('c').value; })()`);
        const black = await p.evaluate(`(() => { const w=document.getElementById('c').closest('.ovcp'), h=w.querySelector('.ovcp-hex'), hue=w.querySelector('.ovcp-hue'), area=w.querySelector('.ovcp-area');
            h.value='#000000'; h.dispatchEvent(new Event('change',{bubbles:true})); hue.value='120'; hue.dispatchEvent(new Event('input',{bubbles:true})); area.focus(); for(let i=0;i<12;i++) area.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true})); for(let i=0;i<12;i++) area.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); return document.getElementById('c').value; })()`);
        const rgb = c => [1,3,5].map(i => parseInt(c.slice(i,i+2),16));
        assert.ok(rgb(grey)[2] > rgb(grey)[0], 'grey keeps the chosen blue hue: '+grey);
        assert.ok(rgb(black)[1] > rgb(black)[0], 'black keeps the chosen green hue: '+black);
        console.log('color-picker-chrome: native input kept, theme swatches, HSV area, hue, hex and recents at 390 px');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exit(1); });
