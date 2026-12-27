'use strict';
// Real Chrome, synthetic loopback only. Each panel below a sticky header, legacy AI box alongside the new
// controller, typed inputs, one history step per edit, no-JS GET and persistent explicit views.
const assert = require('assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness'), find = require('../ov-find').OpenVibeFind;
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-find-filters-chrome: browser part skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), opts = { action: '/models', label: 'Search models', resultLabel: 'models', count: 42,
    params: { keep: 'yes' }, views: [{ label: 'Free', icon: 'coin', values: { price: { max: 0 } } }],
    fields: [
        { id: 'price', label: 'Price', kind: 'range', icon: 'coin', min: 0, max: 10, step: .25, unit: '$', group: 'Cost' },
        { id: 'maker', label: 'Maker', kind: 'many', icon: 'cpu', group: 'Model', options: ['Google','OpenAI','Anthropic','DeepSeek','Mistral','Cohere','Meta','Qwen','xAI','Other'].map((label, i) => ({ value: label.toLowerCase(), label, count: i })) },
        { id: 'vision', label: 'Can see pictures', kind: 'switch', icon: 'eye', group: 'Model' },
        { id: 'type', label: 'Type', kind: 'choice', options: [{ value: 'chat', label: 'Chat' }, { value: 'video', label: 'Video' }], group: 'Model' },
        { id: 'name', label: 'Name', kind: 'text', hint: 'Enter part of a name', group: 'Model' },
        { id: 'speed', label: 'Speed', kind: 'max', min: 0, max: 500, step: 10, unit: 'ms', group: 'Performance' },
        { id: 'rating', label: 'Rating', kind: 'min', min: 0, max: 5, step: .5, group: 'Performance' },
        { id: 'sort', label: 'Sort', kind: 'sort', options: ['new', 'old'], group: 'Order' },
        { id: 'date', label: 'Date', kind: 'date', group: 'Order' },
    ] };
const assets = new Set(['ov-find.js','ov-find.css','surfaces.js','surfaces.css','ov-mark.js','ov-glyphs.js','ov-glyphs.css','ov-glyphs-font.css','ov-glyphs.svg','ov-glyphs.woff2','ov-glyphs-light.woff2','ov-glyphs-thin.woff2','ov-glyphs-bold.woff2','ov-glyphs-solid.woff2']);
const got = [];
function page(url) {
    const mode = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
    const values = find.read(opts, url.searchParams);
    return `<!doctype html><html data-theme-mode="${mode}" data-ov-motion="off"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<link id="ov-find-css" rel="stylesheet" href="/ov-find.css"><style>
:root {--text-primary:#e6edf7;--text-secondary:#a6b3c8;--bg-card:#131c2e;--bg-secondary:#1b2538;--bg-input:#0e1524;--border:#59667c;--accent:#5b8cff;--on-accent:#081226;background:#161b25;color:var(--text-primary);font:16px/1.4 system-ui,sans-serif}
html[data-theme-mode="light"] {--text-primary:#111827;--text-secondary:#475569;--bg-card:#fff;--bg-secondary:#eef2f7;--bg-input:#fff;--border:#9aabc2;--accent:#2457d6;--on-accent:#fff;background:#fff}
body {margin:0;min-height:1800px} nav {position:sticky;top:0;height:64px;background:var(--bg-card);z-index:999;padding:12px;box-sizing:border-box} main {padding:12px;max-width:1100px;margin:auto} #legacy {margin-top:25px} #spacer {height:450px}
</style><nav data-ov-find-nav>Site bar</nav><main>
<div id="result">${opts.count-Object.keys(values).length} models</div><div id="filters">${find.form({ ...opts, values, count: opts.count-Object.keys(values).length })}</div>
<div id="legacy" data-ov-find data-endpoint="/legacy"></div><div id="spacer"></div><div id="side"></div></main>
${url.searchParams.has('lazy')?'':'<script src="/surfaces.js"></script>'}<script src="/ov-glyphs.js"></script><script src="/ov-find.js"></script>
<script>
window.changes=[]; window.suggestions=[]; window.pending=[];
const f=document.querySelector('#filters form');
if (!new URLSearchParams(location.search).has('plain')) window.filter=OpenVibeFind.mount(f,{ onChange(v){window.changes.push(v); return 42 - Object.keys(v).length;},
suggest(q){return new Promise(resolve=>window.suggestions.push({q,resolve}));} });
window.side=OpenVibeFind.mount(document.getElementById('side'),{fields:[{id:'name',kind:'text',label:'Second name'}],layout:'side',history:false,onChange(){}});
</script>`;
}
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local'), name = path.basename(url.pathname);
    if (assets.has(name)) { res.writeHead(200, {'content-type':name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.woff2')?'font/woff2':'image/svg+xml'}); return res.end(fs.readFileSync(path.join(ROOT,name))); }
    if (url.pathname === '/legacy' && req.method === 'POST') {
        let body='';req.on('data', c=>body+=c);req.on('end',()=>{got.push(JSON.parse(body));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({things:[{name:'Legacy result',facts:[]}]}));}); return;
    }
    if (url.pathname === '/models') { res.writeHead(200,{'content-type':'text/html'}); return res.end(page(url)); }
    res.writeHead(404); res.end();
});
const wait = (ms) => new Promise((r) => setTimeout(r,ms));
const key = (p, name, code) => p.send('Input.dispatchKeyEvent', { type:'keyDown',key:name,code:name,windowsVirtualKeyCode:code, ...(name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{}) }).then(()=>p.send('Input.dispatchKeyEvent',{type:'keyUp',key:name,code:name,windowsVirtualKeyCode:code}));
const root = '#filters .ov-find';
const get = (p, e) => p.evaluate(e);
const inspect = (p) => get(p, `(() => { const panel=document.querySelector('${root} .ov-find-panel'), b=panel.getBoundingClientRect(), nav=document.querySelector('nav').getBoundingClientRect(), bar=document.querySelector('${root} .ov-find-bar').getBoundingClientRect(), body=panel.querySelector('.ov-find-panel-body');
return { box:[b.left,b.top,b.right,b.bottom], nav:nav.bottom, w:document.documentElement.clientWidth,h:innerHeight,scroll:document.documentElement.scrollWidth,bar:bar.height,
side:panel.dataset.ovSide, topLayer:panel.matches(':popover-open'), focus:document.activeElement===panel.querySelector('.ov-find-done'), scrollPanel:body.scrollHeight>body.clientHeight };})()`);
async function open(p, selector, w) {
    await get(p, `(() => { const b=document.querySelector(${JSON.stringify(selector)});b.scrollIntoView({inline:'nearest',block:'nearest'});b.focus(); return true;})()`);
    await key(p,'Enter',13);
    try { await h.eventually(async()=>assert.ok((await inspect(p)).topLayer),{timeout:4000,every:50}); }
    catch (e) { console.error('panel state', selector, await get(p, `({active:document.activeElement.outerHTML.slice(0,220),manager:!!window.OVSurfaces,panel:document.querySelector('${root} .ov-find-panel').outerHTML.slice(0,350)})`), p.state.errors); throw e; }
    await wait(80);
    const a=await inspect(p);
    assert.ok(a.box[0]>=-1 && a.box[1]>=a.nav-1 && a.box[2]<=a.w+1 && a.box[3]<=a.h+1, JSON.stringify(a));
    assert.equal(a.scroll,a.w,'no sideways document scroll'); assert.equal(a.bar,48); assert.equal(a.focus,true);
    assert.equal(a.side==='sheet',w<560,'mobile sheet; desktop anchor');
    if (w<560) assert.ok(await get(p,`getComputedStyle(document.querySelector('${root} .ov-find-handle')).display!=='none'`));
    return a;
}
async function close(p, selector) {
    await key(p,'Escape',27);
    assert.equal(await get(p,`document.activeElement===document.querySelector(${JSON.stringify(selector)})`),true,'Escape returns to chip');
    assert.equal(await get(p,`document.querySelector('${root} .ov-find-panel').hidden`),true);
}
async function click(p, sel) { await get(p,`document.querySelector(${JSON.stringify(sel)}).click()`); }
async function input(p,sel,value) { await get(p,`(() => {const i=document.querySelector(${JSON.stringify(sel)});i.focus();i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); }
// Mount real bars on synthetic loopback pages. Keep old row handlers for deliberately
// stale actions; the other assertions wait for actual cross-tab storage notifications.
function installSavedFixture() {
    window.bar = key => {
        const host = document.body.appendChild(document.createElement('div'));
        const api = OpenVibeFind.mount(host,{fields:[],history:false,storageKey:key,onChange(){}});
        const sec = () => host.querySelector('.ov-find-saved');
        function open() { if (host.querySelector('.ov-find-panel').hidden) host.querySelector('.ov-find-toolbar > .ov-find-chip').click(); }
        const btn = (node,label) => [...node.querySelectorAll('button')].find(b=>b.textContent===label);
        return {
            labels: () => [...host.querySelectorAll('.ov-find-presets button')].map(b=>b.textContent),
            save(label) { api.set({q:label}); open(); sec().querySelector('input').value=label; return btn(sec(),'Save current filters').onclick(); },
            confirm() { return btn(sec(),'Replace oldest').onclick(); },
            offered() { return sec().querySelector('[role=status]').textContent; },
            capture(label,op,next) {
                open();
                const row = [...sec().querySelectorAll('.ov-find-saved-row')].find(r=>r.querySelector('input').value===label);
                const button = btn(row,op); return () => { if(next) row.querySelector('input').value=next; return button.onclick(); };
            }
        };
    };
}
async function savedViewRaces(browser,base) {
    async function fixture(ctx) {
        const p = await h.openPage(browser,ctx,{width:390,height:700,block:['https://*']});
        await p.goto(base+'/models',{maxMs:5000}); await get(p,'('+installSavedFixture.toString()+')()'); return p;
    }
    async function distinctBars() {
        const ctx=await browser.newContext(), p=await fixture(ctx);
        try {
            await get(p,"window.a=bar();window.b=bar();a.save('one')");
            await get(p,"b.save('two')");
            await p.goto(base+'/models',{maxMs:5000}); await get(p,'('+installSavedFixture.toString()+')()');
            assert.deepEqual(await get(p,'[bar().labels(),bar().labels()]'),[['one'],['two']],'same-route anonymous bars keep separate views after reload');
            await get(p,"window.c=bar('same');window.d=bar('same');c.save('shared')");
            assert.deepEqual(await get(p,'d.labels()'),['shared'],'explicit same key updates both bars in one document');
        } finally { await p.close(); }
    }
    async function tabs() {
        const ctx=await browser.newContext(), a=await fixture(ctx), b=await fixture(ctx);
        try {
            const key='ov-find.views:tabs';
            const records=p=>get(p,'JSON.parse(localStorage.getItem('+JSON.stringify(key)+')||"[]").map(v=>v.label)');
            const sync=(p,names)=>h.eventually(async()=>assert.deepEqual(await get(p,'v.labels()'),names),{timeout:3000,every:30});
            await get(a,"window.v=bar('tabs');void 0"); await get(b,"window.v=bar('tabs');void 0");
            for (const [p,q,first,second] of [[a,b,'A','B'],[b,a,'C','D']]) {
                await get(p,'v.save('+JSON.stringify(first)+')'); await get(q,'v.save('+JSON.stringify(second)+')');
            }
            assert.deepEqual(await records(a),['A','B','C','D'],'stale saves survive both tab orders');
            await sync(a,['A','B','C','D']); await sync(b,['A','B','C','D']);
            await get(b,"window.renameB=v.capture('B','Rename','renamed');window.deleteD=v.capture('D','Delete');window.lateA=v.capture('A','Rename','resurrected');void 0");
            await get(a,"v.capture('A','Delete')()"); await get(a,"v.capture('C','Rename','kept')()");
            await get(b,'renameB()'); await get(b,'deleteD()'); await get(b,'lateA()');
            assert.deepEqual(await records(b),['renamed','kept'],'a stale row renames/deletes by ID; missing A does not reappear');
            await sync(a,['renamed','kept']);
            // On secure contexts simultaneous tabs cannot each read 19 and both replace the list.
            await get(a,"(async()=>{ for(let i=2;i<19;i++) await v.save('V'+i); })()");
            await Promise.all([get(a,"v.save('cap-A')"),get(b,"v.save('cap-B')")]);
            const rows=await records(a), won=rows.includes('cap-A');
            assert.equal(rows.length,20); assert.equal(rows.includes('cap-B'),!won);
            const waiter=won?b:a, other=won?a:b;
            assert.match(await get(waiter,'v.offered()'),/renamed/);
            await get(other,"v.capture('renamed','Delete')()"); await get(other,"v.save('extra')");
            await get(waiter,'v.confirm()'); assert.match(await get(waiter,'v.offered()'),/kept/,'new oldest needs its own confirmation');
            assert.ok((await records(waiter)).includes('kept')); await get(waiter,'v.confirm()');
            const final=await records(a); assert.equal(final.length,20); assert.ok(final.includes('cap-A') && final.includes('cap-B') && final.includes('extra') && !final.includes('kept'));
            await sync(other,final);
        } finally { await a.close(); await b.close(); }
    }
    const errors=[];
    for(const check of [distinctBars,tabs]) { try { await check(); } catch(e) { errors.push(check.name+': '+e.message); } }
    assert.deepEqual(errors,[],'two independent saved-view fixtures');
}
// The late-mount and commit cases use separate loopback pages so an old native GET cannot mask another failure.
async function commitRaces(browser,base) {
    async function fixture(path='/models') {
        const ctx=await browser.newContext(), p=await h.openPage(browser,ctx,{width:390,height:700,block:['https://*']});
        await p.goto(base+path,{maxMs:5000}); return p;
    }
    async function lateAttach() {
        const p=await fixture('/models?plain=1');
        try {
            await h.eventually(async()=>assert.ok(await get(p,'document.querySelector("#filters form").__ovFilter')), {timeout:3000,every:30});
            const result=await get(p,`(() => {
                const f=document.querySelector('#filters form'), old=f.__ovFilter, start=location.href, calls=[];
                // No cancellation: a late mount's own history:false must suppress both native GET and pushState.
                const api=OpenVibeFind.mount(f,{history:false,onChange:v=>{calls.push(v);return 17;}});
                OpenVibeFind.boot(document); // repeat discovery must not undo the page's runtime options
                api.set({q:'other'});
                return {same:api===old, calls, unchanged:location.href===start, values:api.values};
            })()`);
            assert.deepEqual(result,{same:true,calls:[{q:'other'}],unchanged:true,values:{q:'other'}},'late attach updates the auto-mounted controller, with no address write');
        } finally { await p.close(); }
    }
    async function cancelledHistory() {
        // Cancellation controls native GET, not same-route history. Use fresh real pages to distinguish
        // a push from a reload and to prove history:false still keeps the whole address untouched.
        for (const historyMode of ['default','on','off']) for (const withCallback of [false,true]) {
            const p=await fixture('/models?plain=1&keep=yes#fixture');
            try {
                const result=await get(p,`(() => {
                    const host=document.body.appendChild(document.createElement('div')), calls=[], events=[], writes=[];
                    const before=location.href, length=history.length, push=history.pushState;
                    window.findHistoryFixture=true;
                    history.pushState=function(...args){writes.push(new URL(args[2],location.href).searchParams.get('q'));return push.apply(this,args);};
                    const api=OpenVibeFind.mount(host,{fields:[],
                        ...(${JSON.stringify(historyMode)}==='default'?{}:{history:${historyMode==='on'}}),
                        ...(${withCallback}?{onChange:v=>calls.push(v.q)}:{})});
                    host.addEventListener('ov-find-change',e=>{e.preventDefault();events.push([e.detail.values.q,e.defaultPrevented]);});
                    api.set({q:'local edit'}); api.set({q:'local edit'});
                    const dest=new URL(location.href), out={calls,events,writes,values:api.values,entries:history.length-length,
                        q:dest.searchParams.get('q'),keep:dest.searchParams.get('keep'),hash:dest.hash,same:location.href===before};
                    history.pushState=push;api.destroy();host.remove();return out;
                })()`);
                const enabled=historyMode!=='off';
                assert.deepEqual(result,{calls:withCallback?['local edit']:[],events:[['local edit',true]],
                    writes:enabled?['local edit']:[],values:{q:'local edit'},entries:enabled?1:0,
                    q:enabled?'local edit':null,keep:'yes',hash:'#fixture',same:!enabled},
                'canceled native GET with history '+historyMode+' and callback '+withCallback);
                await wait(80);
                assert.equal(await get(p,'window.findHistoryFixture===true'),true,'the canceled GET did not reload the page');
            } finally { await p.close(); }
        }
    }
    async function cancelledDebounce() {
        const p=await fixture();
        try {
            const display=()=>get(p,`(() => {const f=document.querySelector('#filters form');return {live:f.querySelector('.ov-find-live').textContent,done:f.querySelector('.ov-find-done').textContent,more:f.querySelector('.ov-find-toolbar > .ov-find-chip').textContent,values:filter.values,calls:changes.length};})()`);
            await get(p,`(() => {const q=document.querySelector('#filters .ov-find-query');for(const v of ['x','']){q.value=v;q.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
            await wait(260);
            assert.deepEqual(await display(),{live:'42 models',done:'Show 42 models',more:'More filters · 42',values:{},calls:0},'cancelled debounce keeps all committed counts');
            await get(p,"history.pushState(null,'','?unrelated=1');history.back()"); await wait(260);
            assert.equal((await display()).live,'42 models','Back across an unrelated flag preserves the count');
            await get(p,'filter.setCount(0)');
            await get(p,`(() => {const q=document.querySelector('#filters .ov-find-query');for(const v of ['x','']){q.value=v;q.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
            await wait(260); assert.equal((await display()).live,'0 models','real zero survives a cancelled edit');
            await input(p,'#filters .ov-find-query','x'); await wait(260);
            assert.deepEqual(await display(),{live:'41 models',done:'Show 41 models',more:'More filters · 41',values:{q:'x'},calls:1},'a committed change replaces the count');
        } finally { await p.close(); }
    }
    async function reentrantChange() {
        for (const cancel of [false,true]) {
            const p=await fixture();
            try {
                const result=await get(p,`(() => {
                    const host=document.body.appendChild(document.createElement('div')), calls=[], events=[], writes=[];
                    const push=history.pushState; history.pushState=function(...args){writes.push(new URL(args[2],location.href).searchParams.get('q'));return push.apply(this,args);};
                    const api=OpenVibeFind.mount(host,{fields:[],onChange:v=>{calls.push(v.q);return 17;}});
                    host.addEventListener('ov-find-change',e=>{if(${cancel})e.preventDefault();events.push(e.detail.values.q);if(e.detail.values.q==='old')api.set({q:'new'});});
                    api.set({q:'old'});
                    const out={calls,events,writes,values:api.values,q:new URLSearchParams(location.search).get('q')};
                    history.pushState=push; return out;
                })()`);
                assert.deepEqual(result,{calls:['new'],events:['old','new'],writes:['new'],values:{q:'new'},q:'new'},'a reentrant listener cannot commit the superseded address or notify twice, canceled='+cancel);
                await h.eventually(async()=>assert.equal(await get(p,"document.querySelectorAll('.ov-find-live')[2].textContent"),'17 results'),{timeout:3000,every:30});
            } finally { await p.close(); }
        }
    }
    const errors=[];
    for(const check of [lateAttach,cancelledHistory,cancelledDebounce,reentrantChange]) { try { await check(); console.log(check.name+': passed'); } catch(e) { errors.push(check.name+': '+e.message); } }
    assert.deepEqual(errors,[],'late attach, cancelled history/debounce and reentrant commit');
}
(async()=>{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+server.address().port, tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-find-filter-')), browser=await h.launch({tmpDir:tmp});
    try {
        await commitRaces(browser,base);
        await savedViewRaces(browser,base);
        const ctx=await browser.newContext();
        // All commits bubble, including callback-driven ones. Canceling the default GET must not
        // suppress onChange. history:false lets this fixture detect even a same-page URL write.
        const checks=await h.openPage(browser,ctx,{width:390,height:700,block:['https://*']});
        await checks.goto(base+'/models',{maxMs:5000});
        const actual=await get(checks,`(() => {
            const out = { callback: [], events: [], writes: [] }, start = location.href;
            for (const withCallback of [true,false]) {
                const host = document.body.appendChild(document.createElement('div'));
                host.addEventListener('ov-find-change', e => {
                    e.preventDefault(); out.events.push([e.detail.values.q, e.bubbles, e.defaultPrevented]);
                });
                const api = OpenVibeFind.mount(host,{ fields:[], history:false,
                    ...(withCallback && {onChange: v => out.callback.push(v.q)}) });
                api.set({q:withCallback?'with callback':'without callback'});
                out.writes.push(location.href !== start); api.destroy(); host.remove();
            }
            return out;
        })()`);
        const capped=await get(checks,`(async () => {
            const key='ov-find.views:test-cap', read=()=>JSON.parse(localStorage.getItem(key));
            localStorage.setItem(key,JSON.stringify(Array.from({length:20},(_,i)=>({label:'View '+i,values:{q:'old '+i}}))));
            const host=document.body.appendChild(document.createElement('div'));
            const api=OpenVibeFind.mount(host,{fields:[],history:false,storageKey:'test-cap',onChange(){}});
            api.set({q:'explicitly saved'}); host.querySelector('.ov-find-toolbar > .ov-find-chip').click();
            const sec=()=>host.querySelector('.ov-find-saved'), btn=t=>[...sec().querySelectorAll('button')].find(b=>b.textContent===t);
            sec().querySelector('input').value='New view'; await btn('Save current filters').onclick();
            const full=/full/i.test(sec().textContent), pending=read(), cancel=btn('Cancel'), replace=btn('Replace oldest');
            if(cancel) cancel.click(); const declined=read(); await btn('Save current filters').onclick();
            if(btn('Replace oldest')) await btn('Replace oldest').onclick(); const confirmed=read();
            api.destroy();host.remove();localStorage.removeItem(key);
            return {full,offer:!!replace,pending,declined,confirmed};
        })()`);
        const original=Array.from({length:20},(_,i)=>({label:'View '+i,values:{q:'old '+i}}));
        assert.deepEqual({events:actual.events,full:capped.full,offer:capped.offer},
            {events:[['with callback',true,true],['without callback',true,true]],full:true,offer:true},'both event paths and visible full-list offer');
        assert.deepEqual(actual.callback,['with callback']); assert.deepEqual(actual.writes,[false,false]);
        assert.deepEqual(capped.pending,original); assert.deepEqual(capped.declined,original,'offering or declining cannot remove a view');
        assert.deepEqual(capped.confirmed.map(({label,values})=>({label,values})),[...original.slice(1),{label:'New view',values:{q:'explicitly saved'}}],'explicit replacement removes oldest only');
        await checks.close();
        const first=root+' .ov-find-chip-set:nth-of-type(1) .ov-find-chip';
        const more=root+' .ov-find-toolbar > .ov-find-chip';
        for (const width of [320,390,768,1280,1900]) for(const theme of ['dark','light']) {
            const p=await h.openPage(browser,ctx,{width,height:700,block:['https://*']});
            await p.goto(base+'/models?keep=yes&theme='+theme,{maxMs:5000});
            assert.equal(await get(p,'!!window.filter && !!window.OVFind && !!document.querySelector("#legacy .ovfn-go")'),true);
            const sel = await get(p,`[...document.querySelectorAll('${root} .ov-find-chip-set .ov-find-chip')].map(x=>x.getAttribute('aria-label'))`);
            assert.equal(sel.length,4);
            assert.equal(await get(p,'getComputedStyle(document.querySelector("#side .ov-find-chips")).flexDirection'),width>=900?'column':'row');
            const sizes=await get(p,`[...document.querySelectorAll('${root} .ov-find-chip, ${root} .ov-find-query')].every(b=>b.getBoundingClientRect().height>=44)`);
            assert.ok(sizes,'44px targets');
            for(let k=1;k<=4;k++) { const s=root+' .ov-find-chip-set:nth-of-type('+k+') .ov-find-chip'; await open(p,s,width); await close(p,s); }
            const tall=await open(p,more,width); assert.ok(tall.scrollPanel,'long sheet has own scroller');
            const indexed = await get(p, `(() => { const panel=document.querySelector('${root} .ov-find-panel'), inputs=[...panel.querySelectorAll('input')], buttons=[...panel.querySelectorAll('button')]; return inputs.length>0 && buttons.length>0 && inputs.every(i=>i.classList.contains('ov-find-panel-input')) && buttons.every(b=>b.classList.contains('ov-find-btn')); })()`);
            assert.ok(indexed,'all panel controls have an indexable focus selector');
            await close(p,more);
            // Move the bar towards the bottom edge of the screen: the anchor flips or clamps, never covers nav.
            await get(p,`scrollTo(0,0);document.querySelector('#result').style.height='480px'`);
            const low=await open(p,more,width); await close(p,more);
            if(width>=560) assert.equal(low.side,'top','near bottom uses room above the chip');
            console.log(`ov-find-filters: ${width}x700 ${theme}, all 5 panels + lower edge, bar ${tall.bar}px, overflow ${tall.scroll-tall.w}, focus yes`);
            if(width===390 && theme==='dark') {
                await get(p,`document.querySelector('#result').style.height=''; scrollTo(0,0)`);
                // Arrow along chips; actual Enter opens, Escape returns. Two handles and their number fields work.
                await get(p,`document.querySelector(${JSON.stringify(first)}).focus()`); await key(p,'ArrowRight',39);
                assert.equal(await get(p,'document.activeElement.getAttribute("aria-label")'),'Maker');
                await open(p,first,width);
                const before=await get(p,'history.length');
                await input(p,root+' .ov-find-panel input[type=number]:nth-of-type(1)','1');
                // The maximum number field is a separate label; keep an open end then set it twice in one edit.
                const max=root+' .ov-find-numbers label:nth-child(2) input';
                await input(p,max,'2');
                await get(p,`(()=>{const s=document.querySelectorAll('${root} .ov-find-track input')[1];s.focus();s.value='2.25';s.dispatchEvent(new Event('input',{bubbles:true}));})()`); await wait(280);
                assert.deepEqual(await get(p,'filter.values.price'),{min:1,max:2.25});
                assert.equal(await get(p,'history.length'),before+1,'one debounced history entry');
                assert.equal(await get(p,'new URLSearchParams(location.search).get("price_max")'),'2.25');
                await close(p,first);
                await get(p,'history.back()'); await h.eventually(async()=>assert.deepEqual(await get(p,'filter.values'),{}),{timeout:3000,every:50});
                await open(p,root+' .ov-find-chip-set:nth-of-type(2) .ov-find-chip',width);
                await input(p,root+' .ov-find-panel input[type=search]','open');
                assert.equal((await get(p,`[...document.querySelectorAll('${root} .ov-find-option:not([hidden])')].map(x=>x.textContent.trim())`))[0].startsWith('OpenAI'),true);
                await click(p,root+' .ov-find-option input[value=openai]');
                assert.deepEqual(await get(p,'filter.values.maker'),['openai']); await close(p,root+' .ov-find-chip-set:nth-of-type(2) .ov-find-chip');
                await open(p,more,width);
                const set = async (label,type,value)=>get(p,`(() => {const f=[...document.querySelectorAll('${root} fieldset')].find(x=>x.querySelector('legend').textContent===${JSON.stringify(label)});const i=f.querySelector(${JSON.stringify('input[type='+type+']')});i.focus();i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
                await set('Name','text','A model'); await set('Speed','number','200'); await set('Rating','number','4.5'); await set('Date','date','2028-02-29');
                await get(p,`document.querySelector('${root} input[role=switch]').click();document.querySelector('${root} input[value=chat]').click();document.querySelector('${root} input[value=new]').click()`);
                assert.deepEqual(await get(p,'filter.values'),{maker:['openai'],vision:true,type:'chat',name:'A model',speed:200,rating:4.5,sort:'new',date:'2028-02-29'});
                await input(p,root+' .ov-find-saved input','My filter');
                await get(p,`[...document.querySelectorAll('${root} .ov-find-saved button')].find(b=>b.textContent==='Save current filters').onclick()`);
                assert.equal(await get(p,`[...document.querySelectorAll('${root} .ov-find-presets button')].at(-1).textContent`),'My filter');
                await input(p,root+' .ov-find-saved-row input','Renamed');
                await get(p,`[...document.querySelectorAll('${root} .ov-find-saved-row button')].find(b=>b.textContent==='Rename').onclick()`);
                await close(p,more);
                await get(p,'filter.clear()'); assert.deepEqual(await get(p,'filter.values'),{});
                await get(p,`[...document.querySelectorAll('${root} .ov-find-presets button')].find(b=>b.textContent==='Renamed').click()`);
                assert.equal(await get(p,'filter.values.rating'),4.5);
                await get(p,'filter.clear()');
                await input(p,root+' .ov-find-query','old'); await wait(25);
                await input(p,root+' .ov-find-query','cheap vision'); await wait(25);
                await get(p,`suggestions.find(s=>s.q==='cheap vision').resolve([{label:'Cheap',values:{price:{max:2}}}]);suggestions.find(s=>s.q==='old').resolve([{label:'Stale',values:{vision:true}}])`);
                await h.eventually(async()=>assert.equal(await get(p,`document.querySelector('${root} .ov-find-suggestions').textContent`),'Cheap'),{timeout:3000,every:50});
                await click(p,root+' .ov-find-suggestions button'); assert.equal(await get(p,'filter.values.price.max'),2);
                assert.equal(got.length,0,'filter never calls the legacy endpoint');
                await get(p,`document.querySelector('#legacy .ovfn-q').value='local test';document.querySelector('#legacy .ovfn-go').click()`);
                await h.eventually(async()=>assert.equal(await get(p,'document.querySelector("#legacy .ovfn-out").textContent'),'Legacy result'),{timeout:3000,every:50});
                assert.deepEqual(got,[{q:'local test'}]);
                await p.goto(base+'/models?keep=yes&theme=dark&price_max=2&maker=openai',{maxMs:5000});
                assert.deepEqual(await get(p,'filter.values'),{price:{max:2},maker:['openai']});
                assert.equal(await get(p,`[...document.querySelectorAll('${root} .ov-find-presets button')].at(-1).textContent`),'Renamed','explicit preset persists across reload');
                await open(p,more,width); await get(p,`[...document.querySelectorAll('${root} .ov-find-saved-row button')].find(b=>b.textContent==='Delete').onclick()`);
                assert.equal(await get(p,`document.querySelectorAll('${root} .ov-find-saved-row').length`),0); await close(p,more);
            }
            await p.close();
        }
        const native=await h.openPage(browser,ctx,{width:390,height:700,js:false,block:['https://*']});
        await native.goto(base+'/models?keep=yes&price_max=2&maker=openai',{maxMs:5000});
        assert.equal(await get(native,'typeof window.OpenVibeFind'),'undefined','no page script executed');
        assert.equal(await get(native,'document.querySelector("form").method'),'get');
        await get(native,`document.querySelector('input[name=q]').value='native search';document.querySelector('input[name=price_max]').value='3';document.querySelector('form button[type=submit]').scrollIntoView({block:'center'});`);
        assert.equal(await get(native,'document.querySelector("form").checkValidity()'),true,'native form validity');
        const at=await get(native,`(()=>{const r=document.querySelector('form button[type=submit]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
        assert.equal(await get(native,`document.elementFromPoint(${at.x},${at.y}).closest('button[type=submit]')!==null`),true,'native submit physically visible');
        for (const type of ['mousePressed','mouseReleased']) await native.send('Input.dispatchMouseEvent',{type,...at,button:'left',clickCount:1});
        await h.eventually(async()=>assert.equal(await get(native,'new URLSearchParams(location.search).get("q")'),'native search'),{timeout:5000,every:100});
        assert.equal(await get(native,'new URLSearchParams(location.search).get("price_max")'),'3');
        assert.equal(await get(native,'new URLSearchParams(location.search).get("maker")'),'openai');
        assert.equal(await get(native,'new URLSearchParams(location.search).get("keep")'),'yes');
        await h.eventually(async()=>assert.equal(await get(native,'document.querySelector("#result").textContent'),'39 models'),{timeout:3000,every:50});
        await native.close();
        const auto=await h.openPage(browser,ctx,{width:390,height:700,block:['https://*']});
        await auto.goto(base+'/models?plain=1&lazy=1&keep=yes&price_max=2',{maxMs:5000});
        await h.eventually(async()=>assert.equal(await get(auto,'!!document.querySelector("#filters form").__ovFilter && !!window.OVSurfaces'),true),{timeout:3000,every:50});
        await open(auto,root+' .ov-find-chip-set:nth-of-type(1) .ov-find-chip',390);
        await close(auto,root+' .ov-find-chip-set:nth-of-type(1) .ov-find-chip');
        await input(auto,root+' .ov-find-query','markup only');
        await h.eventually(async()=>assert.equal(await get(auto,'new URLSearchParams(location.search).get("q")'),'markup only'),{timeout:5000,every:100});
        await h.eventually(async()=>assert.equal(await get(auto,'document.querySelector("#result").textContent'),'40 models'),{timeout:3000,every:50});
        await auto.close();
        console.log('ov-find-filters-chrome: 10 viewport/theme cases, history, all kinds, suggestions, saved views, native GET, legacy coexistence ok');
    } finally { await browser.close(); server.close(); fs.rmSync(tmp,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1;});
