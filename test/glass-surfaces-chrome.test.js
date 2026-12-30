'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { BUILTIN_THEMES } = require('../builtin-themes');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('glass-surfaces-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const root = path.join(__dirname, '..');
const theme = BUILTIN_THEMES.find((t) => t.id === 'vibe');
const light = BUILTIN_THEMES.find((t) => t.id === theme.pair && t.mode === 'light') || BUILTIN_THEMES.find((t) => t.mode === 'light');
const css = ['theme-loader.css', 'kit.css', 'ov-drop.css', 'ov-picker.css', 'ov-forms.css', 'ov-color-picker.css', 'ov-icon-picker.css'];
const scripts = ['ov-drop.js', 'ov-picker.js'];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const f = u.pathname.slice(1);
    if (css.includes(f) || scripts.includes(f)) {
        let src = fs.readFileSync(path.join(root, f), 'utf8');
        // Exercise the real progressive fallback in Chrome by making only this
        // feature query false; the remaining cascade and theme stay identical.
        if (f === 'theme-loader.css' && u.searchParams.has('fallback')) {
            src = src.replace('((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))', '(ov-unsupported-fixture: true)');
        }
        res.writeHead(200, { 'content-type': css.includes(f) ? 'text/css' : 'text/javascript' });
        return res.end(src);
    }
    if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
    const t = u.searchParams.get('mode') === 'light' ? light : theme;
    const tokens = Object.entries(t.variables).map(([key, value]) => key + ':' + value).join(';');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html data-theme-mode="' + t.mode + '"><head><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<style>html{' + tokens + ';color-scheme:' + t.mode + '}body{margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:16px system-ui}</style>'
        + css.map((name) => '<link rel="stylesheet" href="/' + name + (u.searchParams.has('fallback') ? '?fallback=1' : '') + '">').join('')
        + scripts.map((name) => '<script src="/' + name + '"></script>').join('') + '</head><body>'
        + '<button type="button" id="drop">Menu</button> <button type="button" id="pick">Choose</button>'
        + '<details class="ovk-fold" id="fold"><summary><span>Every kind of tool</span><svg class="ovk-i" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3l8 7-8 7" fill="none" stroke="currentColor"/></svg></summary><div class="ovk-fold-body">Contents</div></details>'
        + '<details class="home-fold"><summary>Every kind of tool <span>8 families</span></summary><p>Contents</p></details>'
        + '<form class="ovk-form"><label>Search <input id="field" type="search" placeholder="Find a tool"></label><input id="disabled" disabled type="text"></form>'
        + '<label class="ovk-sidebar-find"><svg class="ovk-i" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor"/><path d="M12 12l5 5" fill="none" stroke="currentColor"/></svg><input type="search" aria-label="Filter tools"></label>'
        + '<input id="bare" type="text"><input id="native" data-ov-native type="text"><input id="custom" class="custom" type="text">'
        + '<form class="intent-bar" style="border-width:1px;border-style:solid"><input type="search" placeholder="What do you want to do?"></form>'
        + '<script>OVDrop.attach(document.querySelector("#drop"),[{label:"Browse tools",line:"Find an app",onClick:()=>{}}],{label:"Tools"});'
        + 'document.querySelector("#pick").onclick=(e)=>OpenVibePicker.open({anchor:e.currentTarget,title:"Choose a tool",search:true,rows:[{id:"one",name:"One"},{id:"two",name:"Two"}],onPick:()=>{}});</script></body></html>');
});

const measure = String.raw`(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const pixel = (color) => { c.clearRect(0,0,1,1); c.fillStyle = color; c.fillRect(0,0,1,1); return [...c.getImageData(0,0,1,1).data]; };
    const composite = (front, back) => back.map((v,i) => i < 3 ? Math.round((front[i]*front[3] + v*(255-front[3]))/255) : 255);
    const lum = (rgb) => rgb.slice(0,3).map(v => { const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4; }).reduce((v,n,i)=>v+n*[.2126,.7152,.0722][i],0);
    const ratio = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
    const body = pixel(getComputedStyle(document.body).backgroundColor);
    const read = (selector, text = selector, pseudo = null) => {
        const el = document.querySelector(selector), s = getComputedStyle(el);
        const fg = pixel(getComputedStyle(document.querySelector(text),pseudo).color);
        const bg = pixel(s.backgroundColor);
        const mixed = composite(bg, body);
        // Check both the ordinary composite and the brightest point of the sheen.
        const brightest = composite([255,255,255,18], mixed);
        return { filter:s.backdropFilter, image:s.backgroundImage, alpha:bg[3],
            contrast:Math.min(ratio(fg,mixed),ratio(fg,brightest)), edge:ratio(pixel(s.borderColor),body), transition:s.transitionProperty };
    };
    const searchMark = (selector) => {
        const wrap = document.querySelector(selector);
        if (!wrap) return null;
        const icon = wrap.querySelector('svg'), input = wrap.querySelector('input');
        const a = icon.getBoundingClientRect(), b = input.getBoundingClientRect();
        const iconStyle = getComputedStyle(icon), fieldStyle = getComputedStyle(input);
        return { above: Number(iconStyle.zIndex) > (Number(fieldStyle.zIndex) || 0),
            overlay: a.left > b.left && a.right < b.right && a.top > b.top && a.bottom < b.bottom,
            passThrough: iconStyle.pointerEvents === 'none',
            contrast: read(selector + ' input', selector + ' svg').contrast };
    };
    return { sidebarMark:searchMark('.ovk-sidebar-find'), pickerMark:searchMark('.ovp.is-in .ovp-find'),
        bare:['#bare','#native','#custom'].map(s=>getComputedStyle(document.querySelector(s)).backdropFilter),
        fold:read('#fold','#fold summary'), home:read('.home-fold','.home-fold summary span'),
        field:read('#field','#field','::placeholder'), intent:read('.intent-bar','.intent-bar input','::placeholder'),
        dropdown:document.querySelector('.ovdrop.is-open')&&read('.ovdrop.is-open','.ovdrop-item'),
        picker:document.querySelector('.ovp.is-in')&&read('.ovp.is-in','.ovp-title'),
        icons:document.querySelectorAll('#fold summary svg').length,
        disabled:document.querySelector('#disabled').matches(':disabled') };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const pdir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-surfaces-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: pdir });
        for (const mode of ['light', 'dark']) {
            for (const width of [390, 1280]) {
                const ctx = await browser.newContext();
                const p = await h.openPage(browser, ctx, { width, height: 850 });
                try {
                    await p.goto('http://127.0.0.1:' + server.address().port + '/?mode=' + mode, { maxMs: 8000 });
                    await p.evaluate('document.querySelector("#drop").click()');
                    await h.eventually(async () => assert.ok((await p.evaluate(measure)).dropdown), { timeout: 4000 });
                    const visible = await p.evaluate(measure);
                    for (const key of ['fold', 'home', 'field', 'intent', 'dropdown']) {
                        const s = visible[key];
                        // A menu floats over content: the denser floating tier, its backdrop toned toward the panel (glass-float-chrome).
                        const float = key === 'dropdown';
                        assert.strictEqual(s.filter, float ? 'blur(14px) saturate(1.4) ' + (mode === 'light' ? 'contrast(0.18) brightness(1.7)' : 'brightness(0.3)') : 'blur(14px) saturate(1.4)', mode + '/' + width + ' ' + key);
                        assert.match(s.image, /linear-gradient/, key + ' has a sheen');
                        assert.equal(s.alpha, float ? 217 : 153, key + (float ? ' uses an 85% tint' : ' uses a 60% tint'));
                        assert.ok(s.contrast >= 4.5, key + ' has AA text contrast: ' + s.contrast);
                        assert.doesNotMatch(s.transition, /backdrop-filter/, key + ' never animates the backdrop filter');
                    }
                    assert.deepEqual(visible.bare, ['blur(14px) saturate(1.4)', 'none', 'none'], 'the default only styles bare fields, never a native opt-out or an authored control');
                    assert.ok(visible.sidebarMark.above && visible.sidebarMark.overlay && visible.sidebarMark.passThrough && visible.sidebarMark.contrast >= 3,
                        'the sidebar search icon stays visible and lets clicks reach the field');
                    assert.ok(visible.field.edge >= 3 && visible.intent.edge >= 3, 'text-entry edges distinguish the control');
                    assert.deepStrictEqual([visible.icons, visible.disabled], [1, true], 'fold icon and disabled state survive');
                    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
                    await h.eventually(async () => assert.equal(await p.evaluate('document.activeElement.id'), 'drop'), { timeout: 3000 });
                    await p.evaluate('document.querySelector("#fold summary").click(); document.querySelector("#pick").click()');
                    await h.eventually(async () => assert.ok((await p.evaluate(measure)).picker), { timeout: 4000 });
                    const picked = await p.evaluate(measure);
                    assert.ok(picked.picker.filter.includes('blur(14px)') && picked.picker.contrast >= 4.5);
                    assert.ok(picked.pickerMark.above && picked.pickerMark.overlay && picked.pickerMark.passThrough && picked.pickerMark.contrast >= 3,
                        'the picker search icon stays above the input glass without intercepting clicks');
                    assert.ok(await p.evaluate('document.querySelector("#fold").open'), 'fold still toggles');
                    console.log(mode + '/' + width + ' contrast: ' + ['fold','home','field','intent','dropdown','picker'].map(k => k + '=' + (visible[k] || picked[k]).contrast.toFixed(2)).join(' '));
                    if (width === 390) {
                        await p.goto('http://127.0.0.1:' + server.address().port + '/?mode=' + mode + '&fallback=1', { maxMs: 8000 });
                        const fallback = await p.evaluate(measure);
                        for (const key of ['fold', 'home', 'field', 'intent']) {
                            assert.strictEqual(fallback[key].filter, 'none', key + ' has no unsupported blur');
                            assert.strictEqual(fallback[key].alpha, 255, key + ' has a solid usable fallback');
                            assert.ok(fallback[key].contrast >= 4.5, key + ' fallback is readable');
                        }
                    }
                } finally { await p.close(); await ctx.dispose(); }
            }
        }
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(pdir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
