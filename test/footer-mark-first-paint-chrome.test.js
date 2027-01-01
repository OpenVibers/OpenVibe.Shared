'use strict';
// The actual server-printed footer, with the Frame's mark CSS, before and after
// loading the mark drawer. No account, footer networking, or navigation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
const footer = require('../footer-server');
const { BUILTIN_THEMES } = require('../builtin-themes');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('Chrome required');
    console.log('footer-mark-first-paint-chrome: skipped (no Chrome)');
    process.exit(0);
}
const markCss = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.css'), 'utf8');
const markJs = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.js'), 'utf8');
const pageHtml = (variant, theme) => {
    const vars = Object.entries(BUILTIN_THEMES.find(t => t.id === theme).variables).map(([k,v]) => `${k}:${v}`).join(';');
    const printed = footer.ssr({ service: 'games', variant, pulse: false, shipped: false, structuredData: false, showAccount: false, fold: false });
    return `<!doctype html><html data-theme="${theme}" data-ov-motion="off" style="${vars};color-scheme:${theme === 'paper' ? 'light' : 'dark'}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';connect-src 'none';form-action 'none'"><style>body{margin:0;font:16px sans-serif}*{box-sizing:border-box}${markCss}${footer.CSS}</style></head><body>${printed}<script>document.addEventListener('click', e=>{if(e.target.closest('a'))e.preventDefault()})</script></body></html>`;
};
const geometry = `(() => {
    const mark = document.querySelector('.ovf-brand .ov-mark'), brand = mark.parentElement, text = mark.nextElementSibling;
    const box = el => { const r=el.getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height }; };
    return { size:Number(mark.dataset.size), inline:mark.style.width, mark:box(mark), brand:box(brand), text:box(text),
        footer:box(document.querySelector('footer')), overflow:document.documentElement.scrollWidth-innerWidth,
        drawn:!!mark.querySelector('svg') };
})()`;

(async () => {
    const browser = await h.launch({ args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] });
    const failures = [];
    try {
        for (const width of [390,1280]) for (const theme of ['paper','vibe']) for (const variant of ['full','compact']) {
            const context=await browser.newContext(), p=await h.openPage(browser,context,{width,height:844,block:['http://*','https://*']});
            const label=`${width} ${theme} ${variant}`;
            try {
                if (width===390) await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                await p.goto('data:text/html;base64,'+Buffer.from(pageHtml(variant,theme)).toString('base64'));
                await p.evaluate(`for(let n=document.querySelector('.ovf-brand .ov-mark');n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;
                    document.querySelector('.ovf-brand .ov-mark').scrollIntoView({block:'center'});document.fonts.ready.then(()=>true)`);
                const before=await p.evaluate(geometry);
                assert.ok(!before.drawn && before.mark.h>0 && before.text.w>0, label+': the undrawn mark and name are in view');
                await p.evaluate(markJs);
                await h.eventually(async()=>assert.ok(await p.evaluate("!!document.querySelector('.ovf-brand .ov-mark svg')"),label+': mark drawer ran'));
                const after=await p.evaluate(geometry);
                const same=['mark','brand','text','footer'].every(k=>Object.keys(before[k]).every(q=>Math.abs(before[k][q]-after[k][q])<.5));
                console.log(label,JSON.stringify({before:before.mark,after:after.mark,textDx:after.text.x-before.text.x,footerDh:after.footer.h-before.footer.h,overflow:after.overflow}));
                if (before.inline!==before.size+'px' || Math.abs(before.mark.w-before.size)>.01 || !same || before.overflow!==0 || after.overflow!==0) failures.push(label);
                assert.equal(after.mark.w,after.size,label+': the drawer uses data-size');
                assert.equal(await p.evaluate("document.querySelector('.ovf-brand .ov-mark').getAttribute('aria-hidden')"),'true',label+': the mark remains decorative');
            } finally { await p.close(); await context.dispose(); }
        }
        assert.deepEqual(failures,[],'the printed mark reserves its data-size width and drawing it moves nothing');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
