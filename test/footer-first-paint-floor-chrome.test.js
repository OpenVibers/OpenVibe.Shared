'use strict';
// A server-printed short-page footer belongs at the window's end from its first
// frame, not after footer.js measures it. Use the real printed markup, stylesheet
// and deferred footer initialization, on an offline document with no external requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const footer = require('../footer-server');
const frame = require('../frame');
const shell = require('../shell');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('required Chrome missing');
    console.log('footer-first-paint-floor-chrome: skipped (no Chrome)');
    process.exit(0);
}

const CFG = { service: 'tools', variant: 'compact', pulse: false, shipped: false, structuredData: false };
const CSS = fs.readFileSync(path.join(__dirname, '../footer.css'), 'utf8');
const JS = fs.readFileSync(path.join(__dirname, '../footer.js'), 'utf8');
const BOTTOM = fs.readFileSync(path.join(__dirname, '../bottom.js'), 'utf8');
const BAR_CSS = fs.readFileSync(path.join(__dirname, '../appbar.css'), 'utf8');
const BOTTOM_CSS = fs.readFileSync(path.join(__dirname, '../bottom.css'), 'utf8');
const THEMES = {
    light: 'background:#fafafa;color:#202020;--bg-secondary:#eee;--text-primary:#202020;--text-secondary:#343434;--text-muted:#505050',
    dark: 'background:#10131b;color:#eee;--bg-secondary:#171a22;--text-primary:#eee;--text-secondary:#bcc8de;--text-muted:#a7b0c2'
};
function html(theme, height, withBar, entry) {
    const head = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\' data:; script-src \'unsafe-inline\'; img-src data:">'
        + '<style>*{box-sizing:border-box}body{margin:0;font:16px system-ui;' + THEMES[theme] + '}'
        + 'main{padding:16px}h1,p{margin:0}</style><style id="ovb-styles">' + BOTTOM_CSS + BAR_CSS + '</style>';
    const body = '<main><h1>A page</h1><p>One paragraph.</p><div id="grow" style="height:' + height + 'px"></div></main>';
    const bar = withBar ? '<nav id="bar" class="ovnav-appbar" aria-label="Fixture bar"></nav>' : '';
    let printed;
    if (entry === 'shell') {
        // Render the real shell, but do not boot its network-capable features in
        // this fixture. Only the local footer and bottom layout scripts run.
        printed = shell.page({ name: 'OpenVibe.Tools', service: 'tools', head, body, footer: CFG, fold: false, firstPaint: true, footerFloor: true })
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    } else {
        printed = frame.finishDocument('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            + head + '</head><body><div id="navbar-mount"></div>' + body + footer.ssr(CFG) + '</body></html>', { name: 'OpenVibe.Tools', service: 'tools', links: [], footerFloor: true });
    }
    return offline(printed)
        .replace(/<html\b[^>]*>/i, '<html data-ov-motion="off" data-theme-mode="' + theme + '"' + (withBar ? ' class="ov-has-appbar"' : '') + '>')
        .replace('</head>', '<script>window.OV_LOCAL_QUIET=true;window.fetch=()=>{throw Error("Unexpected request in offline fixture")};window.shifts=[];'
            + 'new PerformanceObserver(list=>list.getEntries().forEach(e=>{if(!e.hadRecentInput)shifts.push(e.value)})).observe({type:"layout-shift",buffered:true});</script></head>')
        .replace('</body>', bar + '</body>');
}
function offline(printed) {
    return printed.replace(/href="[^"]+footer\.css\?v=[^"]+"/, 'href="data:text/css;base64,' + Buffer.from(CSS).toString('base64') + '"');
}
// A site that owns its body's layout, asking for the floor: Exchange's chat (a 100dvh column, the chat pane flex:1,
// the footer hidden), and a row body (a 200 px side column beside the footer). Each is drawn with and without it.
const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\' data:; script-src \'unsafe-inline\'; img-src data:">';
function owned(kind, floor) {
    if (kind === 'app') {
        const head = CSP + '<style>body{margin:0}body.app{display:flex;flex-direction:column;height:100dvh;overflow:hidden}'
            + 'body.app #navbar-mount{display:none}body.app>main{flex:1;min-height:0;display:flex}body.app .ovf{display:none}</style>';
        return offline(shell.page({ name: 'OpenVibe.Exchange', service: 'exchange', head, bodyClass: 'app', body: '<main><p>Chat</p></main>', footer: CFG, fold: false, firstPaint: true, footerFloor: floor })
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''));
    }
    return offline(frame.finishDocument('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + CSP
        + '<style>body{margin:0;display:flex;flex-direction:row}#navbar-mount{display:none}aside{flex:none;width:200px}</style></head>'
        + '<body><div id="navbar-mount"></div><aside>Side</aside>' + footer.ssr(CFG) + '</body></html>', { name: 'OpenVibe.Tools', service: 'tools', links: [], footerFloor: floor }));
}
const ownedState = `(() => {
    const m=document.querySelector('main'), f=document.getElementById('ov-footer'), r=m&&m.getBoundingClientRect(), fr=f.getBoundingClientRect();
    return {marked:document.body.hasAttribute('data-ovf-floor'), mainTop:r&&r.top, mainHeight:r&&r.height, footerX:fr.x, footerWidth:fr.width,
        bodyHeight:document.body.getBoundingClientRect().height, scroll:document.documentElement.scrollHeight-innerHeight, inner:innerHeight};
})()`;
const frames = 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,70))))';
const state = `(() => {
    const f=document.getElementById('ov-footer'), m=document.querySelector('main'), r=f.getBoundingClientRect(), main=m.getBoundingClientRect();
    const b=document.getElementById('bar'), end=b?b.getBoundingClientRect().top:innerHeight;
    return {top:r.top+scrollY,bottom:r.bottom+scrollY, height:r.height, mainTop:main.top+scrollY, mainBottom:main.bottom+scrollY, mainWidth:main.width,
        gap:r.top-main.bottom, end, scroll:document.documentElement.scrollHeight-innerHeight, overflow:document.documentElement.scrollWidth>innerWidth,
        shift:shifts.reduce((a,b)=>a+b,0), margin:f.style.marginTop};
})()`;
const failures = [];
function same(ok, msg) { if (!ok) failures.push(msg); }
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovf-first-floor-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND'] });
    let cells = 0;
    try {
        for (const entry of ['finish','shell']) for (const width of [390,1280]) for (const theme of ['light','dark']) {
            for (const withBar of width === 390 ? [false,true] : [false]) for (const size of ['short','long']) {
                const label = [entry,width,theme,size,withBar?'bar':'no bar'].join(' ');
                const ctx=await browser.newContext(), page=await h.openPage(browser,ctx,{width,height:900});
                try {
                    if(width===390) await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
                    await page.goto('data:text/html,'+encodeURIComponent(html(theme,size==='short'?0:1100,withBar,entry)),{maxMs:8000});
                    await h.eventually(async()=>assert.ok(await page.evaluate('!!document.getElementById("ovf-css").sheet')));
                    await page.evaluate(frames);
                    const first=await page.evaluate(state);
                    await page.evaluate('shifts=[]');
                    await page.evaluate(`(() => { const add=text=>{const s=document.createElement('script');s.textContent=text;document.head.append(s)};add(${JSON.stringify(JS)});OpenVibeFooter.init(${JSON.stringify(CFG)});add(${JSON.stringify(BOTTOM)}); })()`);
                    await page.evaluate('new Promise(r=>setTimeout(r,450))');
                    await page.evaluate(frames);
                    const after=await page.evaluate(state);
                    same(!first.overflow&&!after.overflow,label+': no sideways scroll');
                    same(Math.abs(first.mainTop-after.mainTop)<=1&&Math.abs(first.mainWidth-after.mainWidth)<=1&&Math.abs(first.mainBottom-after.mainBottom)<=1,label+': main is unchanged');
                    if(size==='short') {
                        same(Math.abs(first.bottom-first.end)<=1&&first.scroll<=1,label+': first paint at the end '+JSON.stringify(first));
                        same(Math.abs(after.bottom-after.end)<=1&&after.scroll<=1,label+': remains at the end '+JSON.stringify(after));
                    } else {
                        const gap=width===390?24:32;
                        same(first.scroll>0&&after.scroll>0,label+': long page scrolls');
                        same(Math.abs(first.gap-gap)<=1&&Math.abs(after.gap-gap)<=1,label+': long page has only its usual gap '+JSON.stringify({first,after}));
                    }
                    same(Math.abs(first.top-after.top)<=1&&Math.abs(first.bottom-after.bottom)<=1&&after.shift<.02,label+': no hydration jump '+JSON.stringify({first,after}));
                    console.log(label+': bottom '+first.bottom+' → '+after.bottom+' (end '+after.end+'), gap '+first.gap+' → '+after.gap+', CLS '+after.shift.toFixed(4));
                    if (size==='short') {
                        // The footer's own natural height is unchanged: a grow/shrink
                        // crosses the exact free-height threshold, in each direction.
                        const limit = Math.round(after.end - after.mainBottom - after.height - (width===390?24:32));
                        for (const delta of [-1,0,1,-1]) {
                            await page.evaluate('document.getElementById("grow").style.height="'+(limit+delta)+'px"');
                            await page.evaluate(frames);
                            const v=await page.evaluate(state);
                            same(delta<=0 ? Math.abs(v.bottom-v.end)<=1&&v.scroll<=1 : Math.abs(v.bottom-v.end-1)<=1&&v.scroll>=1,
                                label+': adjacent height '+delta+' '+JSON.stringify(v));
                        }
                        await page.evaluate('document.getElementById("grow").style.height="0px"');
                        await page.evaluate(frames);
                        const rest=await page.evaluate(state);
                        same(Math.abs(rest.bottom-rest.end)<=1,label+': shrinks to its floor');
                        // A native summary remains a usable keyboard/touch target.
                        const summary='.ovf-expand > summary';
                        const b=await page.evaluate(`(() => {const e=document.querySelector('${summary}');e.focus();const r=e.getBoundingClientRect();return {w:r.width,h:r.height,x:r.x+r.width/2,y:r.y+r.height/2}})()`);
                        same(b.w>=44&&b.h>=44,label+': 44px summary target '+JSON.stringify(b));
                        await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
                        await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
                        await page.evaluate(frames);
                        same(await page.evaluate('document.querySelector(".ovf-expand").open'),label+': keyboard opens footer');
                        await page.evaluate('document.querySelector(".ovf-expand").open=false;document.querySelector(".ovf-expand > summary").blur();window.scrollTo(0,0)');
                        await page.evaluate(frames);
                        if(width===390) {
                            const pt=await page.evaluate(`(() => {const r=document.querySelector('${summary}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
                            await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
                            await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                            await page.evaluate(frames);
                            same(await page.evaluate('document.querySelector(".ovf-expand").open'),label+': touch opens footer');
                        }
                    }
                    await page.evaluate('document.body.hidden=true');
                    same(await page.evaluate('getComputedStyle(document.body).display==="none"'),label+': hidden body stays hidden');
                    cells++;
                } finally { await page.close(); await ctx.dispose(); }
            }
        }
    } finally { await browser.close(); fs.rmSync(tmpDir,{recursive:true,force:true}); }
    // The site's own layout is unchanged by asking for the floor: the chat pane keeps the whole window (not about half
    // of it above an empty band) and the page does not outgrow it; the row body's footer keeps its place and width.
    const ownedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovf-owned-'));
    const browser2 = await h.launch({ tmpDir: ownedDir, args: ['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND'] });
    try {
        for (const [kind, width] of [['app',390],['app',1280],['row',1280]]) {
            const seen = {};
            for (const floor of [false, true]) {
                const ctx=await browser2.newContext(), page=await h.openPage(browser2,ctx,{width,height:844});
                try {
                    await page.goto('data:text/html,'+encodeURIComponent(owned(kind, floor)),{maxMs:8000});
                    await h.eventually(async()=>assert.ok(await page.evaluate('!!document.getElementById("ovf-css").sheet')));
                    await page.evaluate(frames);
                    seen[floor] = await page.evaluate(ownedState);
                } finally { await page.close(); await ctx.dispose(); }
            }
            const [off, on] = [seen[false], seen[true]], label = kind + ' ' + width + ': ';
            same(!off.marked && on.marked, label + 'marked only when asked ' + JSON.stringify({off, on}));
            if (kind === 'app') {
                same(Math.abs(on.mainTop) <= 1 && Math.abs(on.mainHeight - on.inner) <= 1, label + 'the chat pane fills the window ' + JSON.stringify(on));
                same(Math.abs(on.bodyHeight - on.inner) <= 1 && on.scroll <= 0, label + 'the 100dvh body is not outgrown ' + JSON.stringify(on));
            } else {
                same(Math.abs(off.footerX - 200) <= 1 && Math.abs(on.footerX - off.footerX) <= 1 && Math.abs(on.footerWidth - off.footerWidth) <= 1,
                    label + 'the footer keeps its place beside the side column ' + JSON.stringify({off, on}));
            }
            console.log(label + JSON.stringify({off, on}));
        }
    } finally { await browser2.close(); fs.rmSync(ownedDir,{recursive:true,force:true}); }
    assert.equal(cells,24);
    if(failures.length) console.error(failures.join('\n'));
    assert.equal(failures.length,0,'every first-paint and settled check');
    console.log('footer-first-paint-floor-chrome: '+cells+' cases passed');
})().catch(e=>{console.error(e);process.exitCode=1});
