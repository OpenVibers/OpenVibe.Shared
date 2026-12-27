'use strict';
// Real Chromium, the actual feed + standalone hydrator, synthetic people/quests and intercepted emblem SVGs only.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness'), { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
const subject = 'usr_' + 'A'.repeat(26), group = subject + '~500000';
const card = { id: 'f:quest:achievement:' + group, kind:'quest', site:'quest', site_name:'Quest', subject,
    actor:{ name:'Fixture Person',handle:'fixture',avatar:'https://openvibe.network/fixture-avatar.svg' }, title:'Finished 4 quests', text:'', at:new Date().toISOString(),
    url:'https://openvibe.quest/achievements/' + group, counts:{}, achievements:[
        { id:'completion-a',title:'Play a game with happy puppies and get the biggest reward',kind:'quest',url:'https://openvibe.quest/quests/play-game?achievement=fixture',rewards:['25 XP','Badge: Slot Holder','Offers 5 OpenCoins'] },
        { id:'completion-b',title:'Enjoy exploring',kind:'quest',url:'https://openvibe.quest/quests/enjoy-exploring',rewards:['25 XP','Badge: Explorer'] },
        { id:'completion-c',title:'Say goodbye to the sleepy dragon',kind:'quest',url:'https://openvibe.quest/quests/say-goodbye',rewards:['25 XP'] },
        { id:'completion-d',title:'Fourth quest',kind:'quest',url:'https://openvibe.quest/quests/fourth',rewards:['25 XP'] }
    ] };
const esc = s => s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/shared/ov-home.css"></head><body style="margin:0;padding:16px;box-sizing:border-box;font-family:system-ui"><main id="feed" style="max-width:700px;margin:auto;display:grid;gap:20px"></main><div id="standalone" style="max-width:700px;margin:20px auto" data-ov-achievement-card="${esc(JSON.stringify(card))}"></div><script>
window.fixtureCard=${JSON.stringify(card)};window.fetch=async()=>({ok:false,status:503,json:async()=>({})});window.EventSource=class{addEventListener(){}close(){}};
</script><script src="/shared/ov-home.js"></script><script>feed.append(OpenVibeHome.card(JSON.parse(JSON.stringify(fixtureCard)),{token:null}));</script></body></html>`;
const server = http.createServer((req,res)=>{
    if(serveCss(req,res))return;
    const file=String(req.url).split('?')[0].replace('/shared/','');
    if(/^[a-z-]+\.js$/.test(file)&&fs.existsSync(path.join(__dirname,'..',file))){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(__dirname,'..',file)));}
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(page);
});
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80"><rect width="80" height="80" rx="12" fill="#2563eb"/><circle cx="40" cy="40" r="25" fill="#fbbf24"/></svg>';
const expectedRoutes = ['play-game','enjoy-exploring','say-goodbye'].map(x=>'https://openvibe.network/api/v1/feed/badges/quests/'+x+'.svg');
const measure = `(() => {
    const c=document.querySelector('#feed .ovfd-achievement-card'), list=c.querySelector('.ovfd-achievement-list'), rows=[...list.querySelectorAll(':scope > .ovfd-achievement-item')];
    const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom,top:r.top}};
    const vertical=e=>{const cs=getComputedStyle(e),r=e.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(e);
        return {trim:cs.textBoxTrim,overflow:cs.overflow,inside:[...range.getClientRects()].every(x=>x.top>=r.top-1&&x.bottom<=r.bottom+1),line:cs.whiteSpace};};
    return {list:box(list).h, gap:c.querySelector('.ovfd-acts').getBoundingClientRect().top-list.getBoundingClientRect().bottom,
        docOverflow:document.documentElement.scrollWidth-innerWidth, link:c.querySelector('.ovfd-achievement-person')?.href, title:c.querySelector('h3').textContent,
        avatar:!!c.querySelector('.ovfd-face img')?.naturalWidth, avatarLink:c.querySelector('a.ovfd-achievement-face')?.href, trophy:!!c.querySelector('.ovfd-achievement-trophy svg'), meta:c.querySelector('.ovfd-achievement-meta').textContent,
        second:document.querySelectorAll('#standalone .ovfd-achievement-list > a.ovfd-achievement-item').length,
        rows:rows.map(r=>{const b=r.getBoundingClientRect(),i=r.querySelector('.ovfd-achievement-sign img'),at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          return {h:b.height,sign:box(r.querySelector('.ovfd-achievement-sign')),url:r.href,anchor:r.tagName==='A',nested:r.querySelectorAll('a').length,hit:at?.closest('.ovfd-achievement-item')===r,
              title:vertical(r.querySelector('.ovfd-achievement-title')),reward:vertical(r.querySelector('.ovfd-achievement-rewards')),
              image:i?.src,loaded:i?.naturalWidth===80,fallbackHidden:r.querySelector('.ovfd-achievement-sign svg').hasAttribute('hidden')};})};
})()`;
(async()=>{
    if(process.env.OV_SKIP_BROWSER==='1'||!h.findChrome()){console.log('achievement-card-compact-chrome: skipped');return;}
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ov-quest-compact-'));let browser;
    try{
        browser=await h.launch({tmpDir:tmp,args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
        for(const width of [390,1280])for(const theme of ['dark','light']){
            const context=await browser.newContext(),p=await h.openPage(browser,context,{width,height:900});
            const seen=[], errors=[];
            p.on('Fetch.requestPaused', async e=>{try{
                const url=e.request.url;
                if(url.startsWith(base+'/'))await p.send('Fetch.continueRequest',{requestId:e.requestId});
                else if(expectedRoutes.includes(url)||url==='https://openvibe.network/fixture-avatar.svg'){seen.push(url);await p.send('Fetch.fulfillRequest',{requestId:e.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'image/svg+xml'}],body:Buffer.from(svg).toString('base64')});}
                else if(url==='https://openvibe.network/api/v1/feed/badges/quests/fourth.svg'){await p.send('Fetch.fulfillRequest',{requestId:e.requestId,responseCode:404,body:''});}
                else await p.send('Fetch.failRequest',{requestId:e.requestId,errorReason:'BlockedByClient'});
            }catch(err){errors.push(err.message);}});
            await p.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
            try{
                await p.goto(base+'/');
                const t=BUILTIN_THEMES.find(t=>t.id===(theme==='light'?'paper':'vibe'));
                await p.evaluate(`for(const [k,v] of Object.entries(${JSON.stringify(t.variables)}))document.documentElement.style.setProperty(k,v);document.documentElement.dataset.themeMode='${theme}';document.body.style.background='var(--bg-primary)';document.body.style.color='var(--text-primary)'`);
                await h.eventually(async()=>assert.ok(await p.evaluate("document.querySelectorAll('#feed .ovfd-achievement-list > a.ovfd-achievement-item').length===3 && [...document.querySelectorAll('#feed .ovfd-achievement-list > a img')].every(i=>i.naturalWidth>0) && !!document.querySelector('#feed .ovfd-face img')?.naturalWidth && document.querySelectorAll('#standalone .ovfd-achievement-list > a.ovfd-achievement-item').length===3")));
                const m=await p.evaluate(measure);
                assert.equal(m.title,'Fixture Person finished 4 quests');assert.equal(m.link,'https://openvibe.network/u/'+subject);assert.ok(m.avatar&&m.trophy);assert.equal(m.avatarLink,m.link);assert.match(m.meta,/Quest/i);assert.ok(m.meta.trim().length>5);assert.equal(m.second,3);
                assert.ok(m.list<=260,JSON.stringify(m));assert.ok(m.gap<=8);assert.ok(m.docOverflow<=1);
                for(let i=0;i<m.rows.length;i++){const r=m.rows[i];assert.ok(r.h>=56&&r.h<=60,JSON.stringify(r));assert.equal(r.sign.w,40);assert.equal(r.sign.h,40);assert.ok(r.anchor&&r.nested===0&&r.hit);assert.equal(r.url,card.achievements[i].url);assert.equal(r.image,expectedRoutes[i]);assert.ok(r.loaded&&r.fallbackHidden);
                    for(const text of [r.title,r.reward]){assert.notEqual(text.trim,'trim-both');assert.ok(text.inside);assert.equal(text.line,'nowrap');}}
                assert.ok(expectedRoutes.every(url=>seen.includes(url)));assert.deepEqual(errors,[]);
                await p.evaluate("document.querySelector('#feed details summary').click()");
                await h.eventually(async()=>assert.ok(await p.evaluate("document.querySelector('#feed details').open && !document.querySelector('#feed details .ovfd-achievement-sign img') && !document.querySelector('#feed details .ovfd-achievement-sign svg').hasAttribute('hidden')")));
                // A rewardless level/item repeats its title only in the heading. Verify the actual
                // accessibility tree, not just the attribute, and initials inside profile links.
                const examples = [
                    { service:'games', kind:'game', achievementKind:'level', title:'Reached level 2', url:'https://openvibe.games/games/fixture' },
                    { service:'inventory', kind:'item', achievementKind:'item', title:'Earned a fixture item', url:'https://inventory.openvibe.network/items/fixture' },
                    { service:'games', kind:'game', achievementKind:'level', title:'Reached level 3', url:'https://openvibe.games/games/rewarded-fixture', rewards:['50 XP'] },
                ];
                await p.evaluate(`(() => { const host=document.body.appendChild(document.createElement('main'));host.id='accessibility';host.style.maxWidth='700px';host.style.margin='auto';
                    for(const x of ${JSON.stringify(examples)}) {
                        const data={...fixtureCard,id:'f:'+x.service+':'+x.achievementKind+':fixture',kind:x.kind,site:x.service,title:x.title,url:x.url,
                            actor:{name:'Fixture Person',handle:'fixture'},achievements:[{id:'fixture-'+x.achievementKind,kind:x.achievementKind,title:x.title,url:x.url,rewards:x.rewards||[]}]};
                        host.append(OpenVibeHome.card(data,{token:null}));
                    } })()`);
                const controls=await p.evaluate(`[...document.querySelectorAll('#accessibility .ovfd-achievement-card')].map(c=>{
                    const row=c.querySelector('a.ovfd-achievement-item'),face=c.querySelector('a.ovfd-achievement-face'),s=row.querySelector('.ovfd-achievement-sign').getBoundingClientRect();
                    return {href:row.href,label:row.getAttribute('aria-label'),underline:getComputedStyle(face).textDecorationLine,initial:face.querySelector('.ovfd-face').textContent,
                        h:row.getBoundingClientRect().height,sign:[s.width,s.height],rewardless:!row.querySelector('.ovfd-achievement-title,.ovfd-achievement-rewards')};
                })`);
                const ax=await p.send('Accessibility.getFullAXTree'), names=ax.nodes.filter(n=>!n.ignored&&n.role?.value==='link').map(n=>n.name?.value);
                console.log(width,theme,'AX rewardless',controls.map(x=>x.label), 'computed initial decoration',controls.map(x=>x.underline), 'names',names.filter(x=>x&&/Reached level|Earned a fixture/.test(x)));
                for(let n=0;n<examples.length;n++){
                    const x=examples[n],r=controls[n],name=x.title+': '+[...(x.rewards||[]),'View'].join(', ');
                    assert.equal(r.href,x.url);assert.equal(r.initial,'F');assert.equal(r.underline,'none');assert.equal(r.rewardless,!x.rewards);
                    assert.equal(r.label,name);assert.ok(names.includes(name),'row is named in real AX tree: '+name);
                    assert.ok(r.h>=56);assert.deepEqual(r.sign,[40,40]);
                }
                assert.ok(card.achievements.every(a=>names.some(n=>n&&n.startsWith(a.title+': ')&&n.endsWith('Try it'))),'quest links retain their complete title, rewards and action in AX');
                assert.ok(await p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
                console.log(width,theme,'list',m.list,'gap',m.gap,'rows',m.rows.map(r=>r.h),'emblems loaded',m.rows.every(r=>r.loaded),'overflow',m.docOverflow);
            }finally{await p.close();await context.dispose();}
        }
        console.log('achievement-card-compact-chrome: both render entry points, 390/1280 Paper/Vibe, real loaded mock emblems, 404 fallback and descenders passed');
    }finally{if(browser)await browser.close();server.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
