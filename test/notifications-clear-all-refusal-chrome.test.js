'use strict';
// Actual optimistic read-state, Clear all and cross-tab sync functions on mounted lists. Only invented labels, local
// promises, a loopback store and display spies; no Network, session or live records.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const h=require('../browser-harness');
const { BUILTIN_THEMES }=require('../builtin-themes');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'notification-ui.js'),'utf8');
const part=(start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);};
const pending=source.match(/^    const _clearReadPending = new WeakMap\(\);$/m)?.[0]||'';
const read=part('    function applyReadLocally(', '    // The counts on the tabs');
const clear=part('    async function markAllRead(', '    async function dismiss(');
const script=`const _views=new Map(), requests=[], messages=[], completed=[];let _tabCounts={all:3,system:3},badge=3,polls=0;${pending}\n${read}\n${clear}
function isRead(n){return n.is_read===1||n.is_read===true||n.read===true}
function node(n){const row=document.createElement('div');row.className='openvibe-notif-item'+(isRead(n)?'':' unread');row.dataset.id=n.id;row.dataset.ids=n.id;row.textContent='Example '+n.id;if(!isRead(n)){const dot=document.createElement('i');dot.className='unread-dot';row.append(dot)}return row;}
function renderItems(v){v.root.querySelector('[data-role=list]').replaceChildren(...v.items.filter(n=>!v.unread||!isRead(n)).map(node));}
function foldAway(v,el){el.remove()}
function sameAccountLater(){return Promise.resolve(()=>Promise.resolve(true))}
function apiJson(){return new Promise((resolve,reject)=>requests.push({resolve,reject}))}
function setBadge(x){badge=x}function paintTabCounts(){}function broadcast(x){messages.push(x)}function pollUnread(){polls++}function loadTabCounts(){}function drawSeam(){}function paintEdit(){}
function reset(){_views.clear();requests.length=0;messages.length=0;completed.length=0;badge=3;polls=0;_tabCounts={all:3,system:3};for(const id of ['all','unread']){const v={root:document.getElementById(id),unread:id==='unread',items:[{id:'A',is_read:0},{id:'B',is_read:1},{id:'C',is_read:0}]};_views.set(id,v);renderItems(v)}}
const button=document.querySelector('[data-act=read-all]');button.addEventListener('click',()=>completed.push(markAllRead()));reset();
window.fixture={reset,requests,messages,settle:async(i,ok)=>{if(ok)requests[i].resolve({unread:0});else requests[i].reject(Error('Refused'));await completed[i]},
  fresh:()=>{for(const v of _views.values()){applyReadLocally(v,['C'],false);v.items.push({id:'D',is_read:0});renderItems(v)}},
  replaced:()=>{for(const v of _views.values()){v.items=v.items.map(n=>n.id==='A'?{id:'A',is_read:1}:n);renderItems(v)}},
  state:()=>({items:[..._views.values()].map(v=>v.items.map(n=>[n.id,isRead(n)])),rows:[..._views.values()].map(v=>[...v.root.querySelectorAll('.openvibe-notif-item.unread')].map(n=>n.dataset.id)),badge,polls,broadcasts:messages.length})};`;
// Two tabs of one origin on a loopback page: the real BroadcastChannel sync, a local store standing in for Network's
// UPDATE ... WHERE is_read = 0 (the write lands when the request arrives) and a Clear all reply the test releases.
const sync=part('    function channel() {', '    function announceCount()');
const tabScript=`let _channel=null;const _views=new Map(),completed=[];let _tabCounts=null,badge=null;${pending}\n${sync}\n${read}\n${clear}
function isRead(n){return n.is_read===1||n.is_read===true||n.read===true}
function node(n){const row=document.createElement('div');row.className='openvibe-notif-item'+(isRead(n)?'':' unread');row.dataset.id=n.id;row.dataset.ids=n.id;row.textContent='Example '+n.id;return row;}
function renderItems(v){v.root.querySelector('[data-role=list]').replaceChildren(...v.items.filter(n=>!v.unread||!isRead(n)).map(node));}
function foldAway(v,el){el.remove()}function drawSeam(){}function paintEdit(){}function paintTabCounts(){}function loadTabCounts(){}function setBadge(x){badge=x}
function sameAccountLater(){return Promise.resolve(()=>Promise.resolve(true))}
async function apiJson(url,o={}){const r=await fetch(url,{method:o.method||'GET'});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}
async function refreshView(v){const d=await apiJson('/list');v.items=d.notifications;renderItems(v)}
async function pollUnread(){const d=await apiJson('/count');setBadge(d.count);await Promise.all([..._views.values()].map(refreshView))}
for(const id of ['all','unread'])_views.set(id,{root:document.getElementById(id),unread:id==='unread',items:[]});let heard=0;channel().addEventListener('message',()=>heard++);
window.tab={heard:()=>heard,ready:()=>Promise.all([..._views.values()].map(refreshView)),clear:()=>{completed.push(markAllRead())},done:()=>completed[completed.length-1],
  rows:()=>[..._views.values()].map(v=>[...v.root.querySelectorAll('.openvibe-notif-item.unread')].map(n=>n.dataset.id))};`;
const tabHtml=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';connect-src 'self';script-src 'unsafe-inline'"><div id="all"><div data-role="list"></div></div><div id="unread"><div data-role="list"></div></div><script>${tabScript}</script>`;
async function lateSuccess(browser,width){
    let rows=[],held=[],arrived=0;
    const server=http.createServer((req,res)=>{
        const json=(x)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(x))};
        if(req.url==='/')return res.writeHead(200,{'content-type':'text/html'}),res.end(tabHtml);
        if(req.url==='/list')return json({notifications:rows.map(n=>({...n}))});
        if(req.url==='/count')return json({count:rows.filter(n=>!n.is_read).length});
        if(req.method==='POST'&&req.url==='/api/notifications/read-all'){let changed=0;for(const n of rows)if(!n.is_read){n.is_read=1;changed++}arrived++;held.push(()=>json({ok:true,changed}));return;}
        res.writeHead(404);res.end();
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const url=`http://127.0.0.1:${server.address().port}/`;
    const ctx=await browser.newContext(),a=await h.openPage(browser,ctx,{width}),b=await h.openPage(browser,ctx,{width});
    const unreadStored=()=>rows.filter(n=>!n.is_read).map(n=>n.id);
    const both=async(want,msg)=>h.eventually(async()=>{assert.deepEqual(await a.evaluate('tab.rows()'),want,msg+' (tab A)');assert.deepEqual(await b.evaluate('tab.rows()'),want,msg+' (tab B)');});
    const open=async()=>{rows=[{id:'1',is_read:0},{id:'2',is_read:1},{id:'3',is_read:0}];held=[];arrived=0;for(const p of [a,b]){await p.goto(url);await p.evaluate('tab.ready()');}await both([['1','3'],['1','3']],'both tabs start with 1 and 3 unread');};
    try{
        // late-success-new-tab: the write lands, notice 4 arrives and opens in tab B, then A hears success.
        await open();
        await a.evaluate('tab.clear()');await h.eventually(()=>assert.equal(arrived,1));
        assert.deepEqual(unreadStored(),[],'the clear is written');
        rows.push({id:'4',is_read:0});await b.evaluate('tab.ready()');
        assert.deepEqual(await b.evaluate('tab.rows()'),[['4'],['4']],'tab B shows the new notice 4');
        held.shift()();await a.evaluate('tab.done()');await h.eventually(async()=>assert.equal(await b.evaluate('tab.heard()'),1,'tab B hears the confirmed clear'));
        await both([['4'],['4']],'a late Clear all success leaves notice 4 unread in both tabs');
        assert.deepEqual(unreadStored(),['4'],'stored unread is notice 4');
        // reply before 4: the peer still learns of the clear, then both keep 4.
        await open();
        await a.evaluate('tab.clear()');await h.eventually(()=>assert.equal(arrived,1));held.shift()();await a.evaluate('tab.done()');
        await both([[],[]],'a confirmed Clear all reaches the other tab');
        rows.push({id:'4',is_read:0});await a.evaluate('tab.ready()');await b.evaluate('tab.ready()');
        await both([['4'],['4']],'notice 4 after the reply stays unread in both tabs');
    }finally{await a.close();await b.close();await ctx.dispose();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
(async()=>{
    if(!h.findChrome()){if(process.env.OV_REQUIRE_BROWSER==='1')throw Error('Chrome required');console.log('notifications-clear-all-refusal: skipped (no Chrome)');return;}
    const browser=await h.launch({args:['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});let cells=0;
    try{for(const width of [390,1280])for(const slug of ['paper','vibe']){
        const theme=BUILTIN_THEMES.find(t=>t.slug===slug),vars=Object.entries(theme.variables).map(([k,v])=>k+':'+v).join(';');
        const html=`<!doctype html><html data-theme-mode="${theme.mode}" data-ov-motion="off" style="${vars}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline'"><style>body{margin:8px}button{min-height:44px;min-width:44px}.openvibe-notif-item.unread{font-weight:bold}</style><button data-act="read-all">Clear all</button><div id="all"><div data-role="list"></div></div><div id="unread"><div data-role="list"></div></div><script>${script}</script></html>`;
        const ctx=await browser.newContext(),page=await h.openPage(browser,ctx,{width,height:900,block:['http://*','https://*']});
        try{
            await page.goto('data:text/html;base64,'+Buffer.from(html).toString('base64'));
            const click=()=>page.evaluate(`document.querySelector('[data-act=read-all]').click()`),state=()=>page.evaluate('fixture.state()'),wait=n=>h.eventually(async()=>assert.equal(await page.evaluate('fixture.requests.length'),n));
            if(width===390){await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});const point=await page.evaluate(`(()=>{const r=document.querySelector('[data-act=read-all]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
            else{await page.evaluate(`document.querySelector('[data-act=read-all]').focus()`);await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',text:' ',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});}
            await wait(1);assert.deepEqual((await state()).rows,[[],[]],'optimistic clear removes unread look');
            await page.evaluate('fixture.settle(0,false)');let s=await state();
            assert.deepEqual(s.rows,[['A','C'],['A','C']],'a refused clear restores originally unread rows to both views');
            assert.equal(s.broadcasts,0,'no optimistic broadcast on refusal');assert.equal(s.badge,3,'refused clear keeps prior count until fresh poll');assert.ok(s.polls>0);
            await page.evaluate('fixture.reset()');await click();await wait(1);await page.evaluate('fixture.fresh()');await page.evaluate('fixture.settle(0,false)');s=await state();
            assert.deepEqual(s.rows,[['A','D'],['A','D']],'newer acknowledged C stays read; new D stays unread; A is restored');
            await page.evaluate('fixture.reset()');await click();await wait(1);await page.evaluate('fixture.replaced()');await page.evaluate('fixture.settle(0,false)');s=await state();
            assert.deepEqual(s.rows,[['C'],['C']],'refreshed replacement A is not repainted unread by stale refusal');
            await page.evaluate('fixture.reset()');await click();await wait(1);await click();await wait(2);await page.evaluate('fixture.settle(1,true)');await page.evaluate('fixture.settle(0,false)');s=await state();
            assert.deepEqual(s.rows,[[],[]],'older refused clear does not undo newer successful clear');
            assert.ok(s.broadcasts>0,'confirmed clear can notify other views');
            cells++;
        }finally{await page.close();await ctx.dispose();}
    }
    for(const width of [390,1280]){await lateSuccess(browser,width);cells++;}
    }finally{await browser.close();}assert.equal(cells,6);console.log('notifications-clear-all-refusal: '+cells+' viewport/theme and two-tab fixtures passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
