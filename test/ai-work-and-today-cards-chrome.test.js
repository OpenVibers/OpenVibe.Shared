'use strict';
// The actual menu widgets, fixed public aggregate fixtures; no real requests, accounts or results.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ai-work-and-today-cards: skipped (no Chrome)'); process.exit(0); }

const kinds = [{ key: 'stream', label: 'Stream work', count: 1100 }, { key: 'search', label: 'Pages read', count: 620 }, { key: 'writing', label: 'Writing and ideas', count: 300 }];
const latest = { site: 'live', title: 'A public moment ' + 'with a longer title '.repeat(10), url: 'https://openvibe.video/c/7', published_at: '2026-12-27T22:00:00Z' };
const snapshot = { total: 2020, previous_total: 2327, as_of: '2026-12-28T00:00:00Z', kinds, latest };
const variants = {
    down: snapshot,
    up: { ...snapshot, previous_total: 1010, latest: { ...latest, image: 'https://openvibe.media/fixture.jpg' } },
    noBaseline: { ...snapshot, previous_total: 0, latest: null },
    withheld: { ...snapshot, latest: { ...latest, visibility: 'private' } },
    badTotal: { ...snapshot, total: -1 },
    same: { ...snapshot, previous_total: 2020 },
    zero: { ...snapshot, total: 0, previous_total: 0, kinds: kinds.map(k => ({ ...k, count: 0 })), latest: null },
    null: { ...snapshot, kinds: null, latest: null },
    absent: { ...snapshot, kinds: undefined, previous_total: null, latest: null },
    mismatch: { ...snapshot, kinds: kinds.map(k => ({ ...k, count: 1 })), latest: { ...latest, url: 'https://foreign.example/hidden' } },
    malformed: { ...snapshot, previous_total: -1, kinds: [kinds[0], kinds[0], { ...kinds[2], count: -1 }], latest: null },
};
// The ids OpenVibe.Network's frame/today.js and today-counts.js send, in their order; then one without news and one it could not read.
const keys = ['now', 'streams', 'recordings', 'clips', 'posts', 'videos', 'stories', 'deals', 'jobs', 'zero', 'unknown'];
const fourteen = Array.from({ length: 14 }, (_, i) => i + 1);
const stats = keys.map((id, i) => ({ id, label: id === 'now' ? 'Here now' : id === 'videos' ? 'New videos' : id[0].toUpperCase() + id.slice(1),
    value: id === 'zero' ? 0 : id === 'unknown' ? null : i + 1,
    series: i === 0 ? Array(14).fill(null) : i === 2 ? fourteen.slice(1) : i === 3 ? [...fourteen.slice(0, 13), null] : fourteen,
    href: 'https://openvibe.network/' }));
const today = { title: 'OpenVibe in the last 24 hours', day: '2026-12-28', updated_at: '2026-12-28T00:05:00Z', stats };
const sparse = { ...today, stats: [stats[9], stats[10], stats[1]] };

function doc(theme, variant, sparseOnly) {
    const vars = BUILTIN_THEMES.find(t => t.id === theme).variables;
    const css = Object.entries({ ...vars, ...deriveTokens(vars) }).map(([k, v]) => k + ':' + v).join(';');
    return `<!doctype html><html data-theme-mode="${theme === 'paper' ? 'light' : 'dark'}" data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>:root{${css};color-scheme:${theme === 'paper' ? 'light' : 'dark'}}body{margin:0;padding:8px;background:var(--bg-primary);color:var(--text-primary);font:15px/1.5 system-ui}#feed,#today{width:100%;max-width:100%;box-sizing:border-box}</style>
<script>
const reply = b => ({ok:true,json:async()=>b});
window.__asked=[];
window.fetch = url => {
 const p=new URL(url, location.href).pathname; window.__asked.push(p);
 if(p==='/api/v1/ai/work')return new Promise(resolve=>window.releaseAi=()=>resolve(reply(${JSON.stringify(variants[variant])})));
 if(p==='/api/v1/frame/today')return Promise.resolve(reply(${JSON.stringify(sparseOnly ? sparse : today)}));
 if(p.endsWith('/feed'))return Promise.resolve(reply({items:[],next_cursor:null}));
 if(p.endsWith('/examples'))return Promise.resolve(reply({examples:[]}));
 return Promise.resolve({ok:false,json:async()=>({})});
};
Date.now=()=>Date.parse('2026-12-28T00:05:00Z');
</script><script src="/shared/ov-home.js"></script></head><body><div id="feed"></div><div id="today"></div>
<script>
OpenVibeHome.feed(document.getElementById('feed'), {frameBase:'/api/v1',siteLines:false,views:false});
OpenVibeHome.wallTop(document.getElementById('today'), {apiBase:location.origin,pulseReady:Promise.resolve({viewer:{can_post:false}})});
</script></body></html>`;
}
const server = http.createServer((req,res)=>{
    const u=new URL(req.url,'http://localhost');
    if(u.pathname==='/') {res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(doc(u.searchParams.get('theme')||'paper',u.searchParams.get('variant')||'down',u.searchParams.has('sparse')));}
    const a=/^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if(a&&fs.existsSync(path.join(__dirname,'..',a[1]))){res.writeHead(200,{'content-type':a[2]==='css'?'text/css':a[2]==='js'?'application/javascript':'font/woff2'});return res.end(fs.readFileSync(path.join(__dirname,'..',a[1])));}
    res.writeHead(404);res.end();
});
function measure(){
    const box=document.querySelector('#feed .ovfd-aiwork'), card=box.querySelector('.ovfd-card');
    const b=box.getBoundingClientRect();
    const result=box.querySelector('.ovfd-aiwork-result'), more=box.querySelector('.ovfd-aiwork-more');
    const hit=a=>{if(!a)return null;const r=a.getBoundingClientRect(), at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);a.focus();return {height:r.height,width:r.width,hit:a.contains(at),focus:document.activeElement===a,outline:getComputedStyle(a).outlineStyle};};
    const grid=document.querySelector('.ovh-today'), tiles=[...grid.querySelectorAll('.ovh-stat')], first=tiles[0]?.getBoundingClientRect();
    return { height:b.height, overflow:document.documentElement.scrollWidth-innerWidth, aiText:box.textContent, title:box.querySelector('.ovfd-aiwork-title,.ovfd-title')?.textContent,
        kinds:[...box.querySelectorAll('.ovfd-aiwork-kind')].map(e=>[e.querySelector('b').textContent,e.querySelector('small').textContent]),
        titleFits:(()=>{const t=box.querySelector('.ovfd-aiwork-title,.ovfd-title');return t.scrollHeight<=t.clientHeight+1;})(),
        trend:box.querySelector('.ovfd-aiwork-up')?.textContent||'', resultHref:result?.href||null, resultInside:!!result&&card.contains(result),
        chip:result?.querySelector('.ovfd-aiwork-site')?.textContent||'', resultHit:hit(result), moreHref:more?.href||null, moreHit:hit(more),
        nested:!!box.querySelector('a a'), columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        firstRow:tiles.filter(e=>Math.abs(e.getBoundingClientRect().top-first.top)<1).length, heights:tiles.map(e=>e.getBoundingClientRect().height),
        values:tiles.map(e=>e.querySelector('b').textContent), labels:tiles.map(e=>e.querySelector('small').textContent),
        glyphs:tiles.map(e=>e.querySelector('.ovh-stat-glyph')?.innerHTML||''), trends:tiles.map(e=>!!e.querySelector('.ovh-stat-trend')),
        heading:document.querySelector('#today .ovh-sec')?.textContent, theme:getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim() };
}

(async()=>{
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-ai-today-'));
    let browser;
    try{
        await new Promise(r=>server.listen(0,'127.0.0.1',r));
        browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        const base='http://127.0.0.1:'+server.address().port;
        for(const [width,theme,mode,small] of [
            [390,'paper','down',false],[1280,'paper','down',false],[390,'vibe','down',false],[1280,'vibe','down',false],
            [390,'paper','up',false],[390,'paper','same',false],[390,'paper','zero',false],[390,'paper','null',false],
            [390,'paper','absent',false],[390,'paper','mismatch',false],[390,'paper','malformed',true],
            [390,'paper','noBaseline',false],[390,'paper','withheld',false],[390,'paper','badTotal',false]
        ]){
            const p=await h.openPage(browser,await browser.newContext(),{width,height:900,block:['https://*']});
            try{
                await p.goto(base+'/?theme='+theme+'&variant='+mode+(small?'&sparse':''),{maxMs:10000});
                await h.eventually(async()=>assert.ok(await p.evaluate('Boolean(window.releaseAi && document.querySelector(".ovh-today .ovh-stat") && document.getElementById("ovh-styles")?.sheet && !document.querySelector(".ovfd-aiwork").hidden)')));
                const before=await p.evaluate('('+measure.toString()+')()');
                await p.evaluate('window.releaseAi(); new Promise(r=>setTimeout(r,60))');
                const after=await p.evaluate('('+measure.toString()+')()');
                const where=width+' '+theme+' '+mode;
                const across=width>=1280?4:3;   // desktop-grid: four at desktop, three on a phone
                if(!small) assert.equal(after.firstRow,across,where+' actual first metric row');
                assert.equal(after.title, mode==='badTotal'?'Finished work across OpenVibe':'AI finished '+(mode==='zero'?'0':'2,020')+' tasks in 24 hours',where+' plain complete-window headline');
                assert.equal(after.height,before.height,where+' same height before and after');
                assert.ok(after.overflow<=1&&!after.nested&&after.titleFits,where+' no horizontal overflow or nested links');
                assert.ok(!/UTC|vs the day before|pieces of work finished/.test(after.aiText),where+' no stamp or absolute delta');
                assert.equal(after.moreHref,'https://openvibe.network/ai',where+' See all of it destination');
                assert.ok(after.moreHit.height>=44&&after.moreHit.hit&&after.moreHit.focus&&after.moreHit.outline!=='none',where+' See all real target');
                const known=['down','up','same','zero','noBaseline','withheld'].includes(mode);
                assert.deepEqual(after.kinds,known?kinds.map(k=>[mode==='zero'?'0':k.count.toLocaleString('en-US'),k.label]):kinds.map(k=>['—',k.label]),where+' known counts only from producer; unavailable not zero');
                assert.equal(after.trend,mode==='up'?'100%':'',where+' percentage only for a real increase');
                if(['down','up','same'].includes(mode)){
                    assert.equal(after.resultHref,latest.url,where+' exact public result');
                    assert.ok(after.resultInside&&after.chip&&after.resultHit.height>=44&&after.resultHit.hit&&after.resultHit.focus&&after.resultHit.outline!=='none',where+' result and its site chip inside card; real target');
                }else assert.equal(after.resultHref,null,where+' no result link without valid public URL');
                assert.equal(after.heading,today.title,where+' rolling-window label');
                if(small) {assert.deepEqual(after.values,['—','2'],where+' zero is omitted, unknown is not a count');assert.deepEqual(after.trends,[false,true],where+' unavailable metric is not a trend');}
                else{
                    assert.equal(after.columns,across,where+' desktop-grid: four columns at desktop, three on a phone');
                    assert.equal(after.firstRow,across,where+' actual first row');
                    assert.deepEqual(after.values,Array.from({length:9},(_,i)=>String(i+1)),where+' all nine ordered nonzero metrics');
                    assert.equal(new Set(after.heights).size,1,where+' equal metric heights');
                    assert.ok(after.heights.every(v=>v>=44)&&after.glyphs.every(Boolean)&&new Set(after.glyphs).size===9,where+' nine metrics, nine different glyphs, targets');
                    assert.deepEqual(after.trends,[false,true,false,false,true,true,true,true,true],where+' only exactly fourteen valid days');
                }
                assert.equal(after.theme,BUILTIN_THEMES.find(t=>t.id===theme).variables['--bg-primary']);
                console.log(where,'AI height',before.height,after.height,'today',after.columns,'×',after.heights[0]);
            } finally{await p.close();}
        }
    }finally{if(browser)await browser.close();if(server.listening)await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
