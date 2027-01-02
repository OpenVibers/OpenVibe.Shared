'use strict';
// Actual optimistic read-state and Clear all functions on an inert mounted UI. Only invented labels,
// local promises and display spies; no notification requests, session, cross-tab or live records.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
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
    }}finally{await browser.close();}assert.equal(cells,4);console.log('notifications-clear-all-refusal: '+cells+' viewport/theme fixtures passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
