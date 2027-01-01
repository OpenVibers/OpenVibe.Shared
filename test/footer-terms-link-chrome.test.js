'use strict';
// The actual printed footer and CSS; every click is captured locally, never followed to a real site.
const assert = require('node:assert/strict');
const h = require('../browser-harness');
const footer = require('../footer-server');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('Chrome required');
    console.log('footer-terms-link-chrome: skipped (no Chrome)'); process.exit(0);
}
const html = (variant, theme) => {
    const vars = Object.entries(BUILTIN_THEMES.find(t => t.id === theme).variables).map(([k,v]) => `${k}:${v}`).join(';');
    return `<!doctype html><html data-theme="${theme}" data-ov-motion="off" style="${vars};color-scheme:${theme === 'paper' ? 'light' : 'dark'}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';connect-src 'none';form-action 'none'"><style>body{margin:0;font:16px sans-serif}*{box-sizing:border-box}${footer.CSS}</style></head><body>${footer.ssr({service:'live',variant,shipped:false,showAccount:false})}<script>window.clicked=[];document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();clicked.push(a.getAttribute('href'));}})</script></body></html>`;
};
(async () => {
    const browser = await h.launch({args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    try {
        for (const width of [390,1280]) for (const theme of ['paper','vibe']) for (const variant of ['full','compact']) {
            const context = await browser.newContext(), p = await h.openPage(browser,context,{width,height:844,block:['http://*','https://*']});
            const label=`${width} ${theme} ${variant}`;
            try {
                if (width===390) await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                await p.goto('data:text/html;base64,'+Buffer.from(html(variant,theme)).toString('base64'));
                const selector = '.ovf-legal-inline a';
                const box = await p.evaluate(`(() => {const a=[...document.querySelectorAll('${selector}')].find(e=>e.textContent==='Terms'); if(!a) throw Error('Terms missing'); window.terms=a; for(let n=a.parentElement;n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;a.scrollIntoView({block:'center'});const r=a.getBoundingClientRect();return {href:a.getAttribute('href'),x:(r.left+r.right)/2,y:(r.top+r.bottom)/2,w:r.width,h:r.height,inside:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,overflow:document.documentElement.scrollWidth>innerWidth}})()`);
                assert.equal(box.href,'https://openvibe.live/terms',label);
                assert.ok(box.inside&&!box.overflow&&box.w>=44&&box.h>0,label+' visible target without overflow '+JSON.stringify(box));
                await p.evaluate('window.terms.previousElementSibling.focus()');
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                assert.equal(await p.evaluate('document.activeElement===window.terms'),true,label+' Tab reaches Terms');
                await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                assert.deepEqual(await p.evaluate('window.clicked'),['https://openvibe.live/terms'],label+' keyboard destination');
                if(width===390){
                    const tap=await p.evaluate(`(()=>{window.terms.scrollIntoView({block:'center'});const r=window.terms.getBoundingClientRect();return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}})()`);
                    await p.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[tap]});
                    await p.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                    await h.eventually(async()=>assert.deepEqual(await p.evaluate('window.clicked'),['https://openvibe.live/terms','https://openvibe.live/terms'],label+' touch destination'));
                }
                console.log(label+' '+box.w+'×'+box.h+' Terms destination captured locally');
            } finally {await p.close();await context.dispose();}
        }
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
