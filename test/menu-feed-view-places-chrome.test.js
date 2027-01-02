'use strict';
// The Feed in the actual menu: names and known public counts from Network, not another count request.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-feed-view-places-chrome: skipped (no Chrome)'); process.exit(0);
}
const item = (id, kind, views, i) => ({
    id, kind, url: 'https://openvibe.example/sample/' + i, title: 'Sample ' + i,
    at: new Date(Date.now() - i * 60000).toISOString(), site: 'community', site_name: 'Community',
    actor: { name: 'Sample ' + i }, counts: views == null ? {} : { views },
});
const items = [
    item('f:live:recording:sample-one', 'video', 7, 1),
    item('f:live:clip:sample-two', 'clip', 0, 2),
    item('f:pics:picture:sample-three', 'pic', 13, 3),
    item('f:community:post:sample-four', 'post', null, 4),
    { ...item('g:sample-group', 'work', 3, 5), group: { count: 2, items: [
        { ...item('f:work:job:sample-five', 'work', null, 6), views: 8 }, { ...item('f:work:job:sample-six', 'work', null, 7), views: 2 },
    ] } },
];
const filter = item('f:community:post:current', 'post', 41, 8);
const late = item('f:live:clip:late', 'clip', 72, 9);
const frame = { nav: [{ id: 'live', name: 'Live', url: 'https://openvibe.live/', group: 'play' }], groups: [{ id: 'play', name: 'Play' }], footer: {} };
const page = (theme) => {
    const t = BUILTIN_THEMES.find(x => x.mode === theme);
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return `<!doctype html><html lang="en" data-theme="${t.slug}" data-theme-mode="${theme}" data-ov-motion="off" style="color-scheme:${theme};${vars}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><script>
window.countReads = []; window.beacons = [];
navigator.sendBeacon = (u,b) => { window.beacons.push(String(u)); return true; };
const localFetch = window.fetch.bind(window), J = (v, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } }));
window.fetch = (u,o) => {
    const url = new URL(String(u),location.href);
    if (url.origin === location.origin) return localFetch(u,o);
    if (url.pathname.includes('/views/counts')) { window.countReads.push(url.pathname); return J({}); }
    if (url.pathname === '/api/frame') return J(${JSON.stringify(frame)});
    if (url.pathname === '/api/frame/feed') {
        const k = url.searchParams.get('kind');
        // The held reply marks when the Feed has read it and the page has had a frame and a task to act on it.
        if (k === 'clip') return new Promise(r => { window.releaseClip = () => {
            const res = new Response(JSON.stringify({ items: [${JSON.stringify(late)}], next_cursor: null }), { headers: { 'content-type': 'application/json' } });
            const read = res.json.bind(res);
            res.json = () => read().then(v => { requestAnimationFrame(() => setTimeout(() => { window.clipSettled = true; })); return v; });
            r(res);
        }; });
        if (k === 'post') return J({ items: [${JSON.stringify(filter)}], next_cursor: null });
        return J({ items: ${JSON.stringify(items)}, next_cursor: null });
    }
    return J({}, 404);
};
</script><script src="/navbar.js"></script><script>
OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false });
</script></body></html>`;
};
const server = http.createServer((req,res) => {
    if (serveCss(req,res)) return;
    const pathname = new URL(req.url,'http://127.0.0.1').pathname;
    const f = pathname.slice(1);
    if (/^[a-z0-9-]+\.(js|woff2)$/.test(f) && fs.existsSync(path.join(ROOT,f))) {
        res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'application/javascript' : 'font/woff2' });
        return res.end(fs.readFileSync(path.join(ROOT,f)));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(pathname === '/light' ? 'light' : 'dark'));
});
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(p, expr) {
    for (let i=0;i<150;i++) { const v = await p.evaluate(expr); if (v) return v; await wait(40); }
    return null;
}
async function key(p,k) {
    const code = k === 'Enter' ? 13 : 9;
    const b = { key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...b, ...(k === 'Enter' ? { text:'\r' } : {}) });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...b });
}
async function tap(p,sel) {
    const pos = await until(p, `(() => { const e=${sel}; if(!e)return null; const r=e.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2; return r.width && e.contains(document.elementFromPoint(x,y)) ? {x,y} : null; })()`);
    assert.ok(pos,'touch target is visible');
    await p.send('Input.dispatchTouchEvent', { type:'touchStart',touchPoints:[pos] });
    await p.send('Input.dispatchTouchEvent', { type:'touchEnd',touchPoints:[] });
}
const places = `[...document.querySelectorAll('.ovs.is-open .ovfd-list > [data-ovfd-id]')].map(c => {
    const b=c.querySelector(':scope > .ovfd-acts .ovfd-views'), m=b?.querySelector('[data-ov-view-count]');
    return { id:c.dataset.ovfdId, ref:m?.dataset.ovViewCount || null, number:m?.dataset.ovViews || null,
        n:b?.dataset.n || null, text:m?.querySelector('.ov-view-num')?.textContent || null,
        eyes:m?.querySelectorAll('svg').length || 0, nested:m?.matches('button,[role=button],[tabindex]')||false,
        label:b?.getAttribute('aria-label') || null, hidden:b?.hidden ?? null };
})`;
(async () => {
    await new Promise(ok => server.listen(0,'127.0.0.1',ok));
    const browser = await h.launch({ tmpDir:fs.mkdtempSync(path.join(os.tmpdir(),'ov-feed-view-places-')),
        args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] });
    try {
        for (const theme of ['dark','light']) for (const width of [390,1280]) {
            const p = await h.openPage(browser,await browser.newContext(),{width,height:900,block:['https://*/*']});
            try {
                if(width===390) await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
                await p.goto(`http://127.0.0.1:${server.address().port}/${theme}`,{maxMs:6000});
                const opener = 'document.getElementById("openvibe-burger")';
                assert.ok(await until(p,`!!${opener}`));
                if(width===390) await tap(p,opener);
                else { await p.evaluate(`${opener}.focus(),true`); await key(p,'Enter'); }
                const tab = 'document.querySelector(\'.ovs.is-open [data-tab="feed"]\')';
                assert.ok(await until(p,`!!${tab}`));
                if(width===390) await tap(p,tab);
                else { await p.evaluate(`${tab}.focus(),true`); await key(p,'Enter'); }
                assert.ok(await until(p,`${places}.length === 5`),'actual menu feed has five sample cards');
                let rows = await p.evaluate(places);
                assert.deepEqual(rows.map(r=>r.ref),['media:vod:sample-one','media:clip:sample-two','media:object:sample-three',null,'feed:group:sample-group'],'known counts use the Network item ref, not a child or unknown count');
                assert.ok(await until(p,`!!window.OpenVibeViews && ${places}.filter(r=>r.text!==null).length===4`),'the shared count helper paints all known places');
                // One look for every card's count (2027-01-01, the owner: "this view count style doesn't match"): the eye and the number in
                // the row's own quiet colour. ov-small-actions.css puts a plate on .ov-view-count, and only some cards had it.
                await p.evaluate(`new Promise(ok=>{const l=document.createElement('link');l.rel='stylesheet';l.href='/ov-small-actions.css';l.onload=()=>ok(true);l.onerror=()=>ok(false);document.head.append(l);})`);
                const looks = await p.evaluate(`[...document.querySelectorAll('.ovs.is-open .ovfd-list .ovfd-view-place')].map(n=>{const g=getComputedStyle(n),q=getComputedStyle(n.parentElement);return [g.borderTopWidth,g.backgroundColor,g.paddingLeft,g.color===q.color,g.fontSize===q.fontSize].join(' ')})`);
                assert.ok(looks.length >= 4); assert.deepEqual([...new Set(looks)],['0px rgba(0, 0, 0, 0) 0px true true'],'no plate, no line, the colour of its row');
                // The existing Feed impression updates the known number (never a second tracker).
                await p.evaluate(`document.querySelector('[data-ovfd-id="f:live:clip:sample-two"]').scrollIntoView({block:'center'}),true`);
                assert.ok(await until(p,`${places}[1].n==='1' && ${places}[1].number==='1' && ${places}[1].text==='1'`),'known zero becomes one in the same count place');
                rows = await p.evaluate(places);
                rows.filter(r=>r.ref).forEach(r => {
                    assert.equal(r.number,r.n); assert.equal(r.text,r.n); assert.equal(r.eyes,1);
                    assert.equal(r.nested,false); assert.equal(r.label,r.n + (r.n==='1'?' view':' views'));
                });
                assert.equal(rows[3].n,null,'unknown stays absent');
                assert.ok(['7','8'].includes(rows[0].number),'recording retains its own count (or one impression)');
                assert.ok(['13','14'].includes(rows[2].number),'picture retains its own count (or one impression)');
                assert.ok(['3','4'].includes(rows[4].number),'group retains its own count, not either child');
                assert.equal(await p.evaluate("document.querySelectorAll('.ovfd-list [data-ov-view]').length"),0,'count places do not enable a second view tracker');
                assert.deepEqual(await p.evaluate('window.countReads'),[],'known places are not fetched again');
                const metric = await p.evaluate(`(() => { const b=document.querySelector('[data-ovfd-id="f:live:clip:sample-two"] .ovfd-views'); b.focus(); const r=b.getBoundingClientRect(); const row=b.parentElement, outer=row.getBoundingClientRect();
                    const cells=[...row.querySelectorAll('.ovfd-act-b:not([hidden])')].map(el=>{const box=el.getBoundingClientRect();return {w:box.width,h:box.height,inside:box.left>=outer.left-1&&box.right<=outer.right+1,aligned:Math.abs(box.top-r.top)<=1};});
                    return {w:r.width,h:r.height,cells,focus:document.activeElement===b,overflow:document.documentElement.scrollWidth-innerWidth}; })()`);
                assert.ok(metric.cells.every(c=>c.w>=44&&c.h>=44&&c.inside&&c.aligned) && metric.focus && metric.overflow<=1,JSON.stringify(metric));
                if(width===1280) await key(p,'Enter');
                else await tap(p,'document.querySelector(\'[data-ovfd-id="f:live:clip:sample-two"] .ovfd-views\')');
                assert.ok(await p.evaluate(`document.querySelector('[data-ovfd-id="f:live:clip:sample-two"] .ovfd-views').classList.contains('is-showing')`),'existing metric tooltip is reachable');
                // Held filter response must not repaint the newer filter.
                await p.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find(b=>b.textContent==='Clips').click(),true`);
                assert.ok(await until(p,'typeof window.releaseClip==="function"'),'clips response held');
                await p.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find(b=>b.textContent==='Posts').click(),true`);
                assert.ok(await until(p,`${places}[0]?.ref==='community:post:current'`),'newer filter paints');
                await p.evaluate('window.releaseClip(),true');
                assert.ok(await until(p,'window.clipSettled===true'),'held clips reply was read and settled');
                assert.deepEqual((await p.evaluate(places)).map(r=>r.ref),['community:post:current'],'late reply cannot add a stale count place');
                assert.deepEqual(await p.evaluate('window.countReads'),[]);
                console.log(`${theme} ${width}: ${JSON.stringify(rows)} targets ${metric.w} × ${metric.h}, stale held reply discarded`);
            } finally { await p.close(); }
        }
    } finally { await browser.close(); server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
