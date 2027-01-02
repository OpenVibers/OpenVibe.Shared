'use strict';
// Compare the actual printed Frame to the real navbar stylesheet at takeover, with no external resources or app JS.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { finishedNav } = require('../frame');
const { BUILTIN_THEMES } = require('../builtin-themes');
const h = require('../browser-harness');
const css = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
const printed = finishedNav({ name: 'OpenVibe.Wiki', service: 'wiki', url: 'https://openvibe.wiki/', links: [{ label: 'Home', href: '/' }] });
const rgb = (hex) => `rgb(${[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')})`;
const READ = `(() => { const n = document.querySelector('.openvibe-navbar'); const s = c => {const el=n.querySelector(c);const x=getComputedStyle(el);return [x.color,x.opacity]}; return {dot:s('.b-dot'),core:s('.b-core'), overflow:document.documentElement.scrollWidth>innerWidth}; })()`;

(async () => {
    if (process.env.OV_SKIP_BROWSER==='1' || !h.findChrome()) {
        if (process.env.OV_REQUIRE_BROWSER==='1') throw new Error('Chrome required');
        console.log('navbar-brand-dot-first-paint-chrome: skipped (no Chrome)');return;
    }
    const browser = await h.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    let passed=0, failed=0;
    try {
        for (const width of [390,1280]) for (const name of ['paper','vibe','no-tokens']) {
            const theme = BUILTIN_THEMES.find(t=>t.id===name);
            const variables = theme ? Object.entries(theme.variables).map(([k,v])=>`${k}:${v}`).join(';') : '';
            const expected = [rgb(theme ? theme.variables['--accent'] : '#3b82f6'), '0.5'];
            const ctx = await browser.newContext();
            try {
                const page=await h.openPage(browser,ctx,{width,height:800,block:['http://*/*','https://*/*']});
                if(width===390) await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                const html=`<!doctype html><html data-ov-motion="off" style="${variables}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'"><style>body{margin:0}</style></head><body>${printed}<main id="main">A local page</main></body></html>`;
                await page.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'),{maxMs:6000});
                const before=await page.evaluate(READ);
                await page.evaluate(`(() => {const s=document.createElement('style');s.textContent=${JSON.stringify(css)};document.head.append(s);document.querySelector('.openvibe-navbar').removeAttribute('data-ov-hydrate');document.querySelector('[data-ov-first-nav]').remove();})()`);
                await page.evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))');
                const after=await page.evaluate(READ);
                try {
                    assert.deepEqual(after.dot,expected,`${width} ${name} client accent and opacity`);
                    assert.deepEqual(before.dot,after.dot,`${width} ${name} first-paint dot must not change at takeover`);
                    assert.notEqual(before.core[0],before.dot[0],`${width} ${name} the dot is not inherited core ink`);
                    assert.deepEqual([before.overflow,after.overflow],[false,false]);
                    // The existing brand button remains reachable; only its inert native activation is observed.
                    await page.evaluate(`(() => {const a=document.querySelector('.ovnav-brand');window.brandPresses=0;a.addEventListener('click',e=>{e.preventDefault();window.brandPresses++});})()`);
                    if (width===390) {
                        const r=await page.evaluate(`(() => {const r=document.querySelector('.ovnav-brand').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()`);
                        assert.ok(r.w>=44 && r.h>=44,'brand target is at least 44px');
                        await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x,y:r.y}]});
                        await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                    } else {
                        for(let i=0;i<12 && !(await page.evaluate("document.activeElement.matches('.ovnav-brand')"));i++) {
                            await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                            await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
                        }
                        assert.equal(await page.evaluate("document.activeElement.matches('.ovnav-brand')"),true,'keyboard reaches the existing button');
                        await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
                        await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                    }
                    await h.eventually(async()=>assert.equal(await page.evaluate('brandPresses'),1,'the existing button activates once'));
                    console.log(`${width} ${name}: ${before.dot} => ${after.dot}`);passed++;
                } catch(err) {console.error('FAIL',err.message,JSON.stringify({before,after}));failed++;}
            } finally {await ctx.dispose();}
        }
    } finally {await browser.close();}
    console.log(`${passed}/6 layouts passed`);if(failed)process.exitCode=1;
})().catch(err=>{console.error(err);process.exitCode=1;});
