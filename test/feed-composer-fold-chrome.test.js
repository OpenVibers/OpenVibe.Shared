'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-composer-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const url = new URL(req.url, 'http://127.0.0.1');
    if (['/ov-composer.js', '/ov-picker.js', '/ov-window.js'].includes(url.pathname)) {
        res.writeHead(200, { 'content-type': 'application/javascript' });
        return res.end(fs.readFileSync(path.join(__dirname, '..', url.pathname.slice(1))));
    }
    const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
    const vars = BUILTIN_THEMES.find(t => t.slug === (theme === 'light' ? 'daylight' : 'vibe')).variables;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html data-ov-motion="off" data-theme-mode="${theme}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{${Object.entries({ ...vars, ...deriveTokens(vars) }).map(([k, v]) => k + ':' + v).join(';')}}body{margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font-family:sans-serif}</style>
<div id="host"></div><div id="other"></div><button id="outside">Outside</button>
<script>window.fx={starts:0,posts:[],result:'refuse'};window.SpeechRecognition=class {
 start(){fx.starts++;fx.rec=this;}
 stop(){fx.rec=null;this.onend?.();}
};</script><script src="/ov-composer.js"></script>
<script>
OpenVibeComposer.tool('poll',{label:'Poll',path:'M5 20V10M12 20V4M19 20v-7',run:(ctx)=>ctx.insert('[poll] ')});
window.post=OpenVibeComposer.mount(document.getElementById('host'),{id:'f1',preset:'post',user:{display_name:'Fixture reader'},placeholder:'Ask your followers a question',
 tools:['photo','file','emoji','voice','poll'], audience:{name:'audience', label:'Who can see it', options:[['public','Everyone'],['followers','Followers']]},
 onSubmit:async v=>{fx.posts.push(v.text); if(fx.result==='error')throw new Error('Fixture send failed'); if(fx.result==='deferred')return new Promise(r=>{fx.release=r});return fx.result==='ok';}});
window.chat=OpenVibeComposer.mount(document.getElementById('other'),{preset:'chat',id:'f2'});
</script>`);
});
const query = (sel) => 'document.querySelector(' + JSON.stringify(sel) + ')';
const f = "post.form.classList.contains('ovc-folded')";
const outside = "document.getElementById('outside').focus()";
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-fold-'));
    const browser = await h.launch({ tmpDir, args: ['--disable-gpu', '--renderer-process-limit=1', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width, height: 900, block: ['https://*'] });
            const read = expr => page.evaluate(expr);
            const until = async (expr, label) => {
                const end = Date.now() + 6000;
                while (Date.now() < end) {
                    if (await read(expr)) return;
                    await new Promise(r => setTimeout(r, 30));
                }
                assert.fail(`${width} ${theme}: ${label || expr}`);
            };
            const focus = sel => read(query(sel) + '.focus()');
            const rect = sel => read(`(() => { const r=${query(sel)}.getBoundingClientRect(), b=post.form.getBoundingClientRect();
                return { x:r.left+r.width/2,y:r.top+r.height/2,left:r.left-b.left,top:r.top-b.top }; })()`);
            const mouse = (type,{x,y}) => page.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
            const click = async (sel) => { const r=await rect(sel); await mouse('mousePressed',r); await mouse('mouseReleased',r); };
            const key = async (name) => {
                const keyCode = name === 'Enter' ? 13 : 27;
                const value = name === 'Enter' ? '\r' : '';
                const keys = { key:name, code:name, windowsVirtualKeyCode:keyCode, nativeVirtualKeyCode:keyCode };
                await page.send('Input.dispatchKeyEvent',{type:value?'keyDown':'rawKeyDown',...keys,text:value,unmodifiedText:value});
                await page.send('Input.dispatchKeyEvent',{type:'keyUp',...keys});
            };
            const setText = (str) => read(`post.text.value=${JSON.stringify(str)};post.text.dispatchEvent(new Event('input',{bubbles:true}))`);
            const mkState = () => read(`(() => {
                const a=post.text.getBoundingClientRect(), b=post.send.getBoundingClientRect();
                const tools=[...post.form.querySelectorAll('.ovt-c-tools .ovt-btn')].filter(e=>e.getClientRects().length);
                return { oneRow:Math.abs((a.top+a.height/2)-(b.top+b.height/2))<=16&&a.right<=b.left+1, rows:post.text.rows,
                    overflow:document.documentElement.scrollWidth, width:innerWidth, tools:tools.map(e=>e.getAttribute('aria-label')),
                    sizes:['.ovc-mic','.ovc-more','.ovt-send'].map(sel=>{const e=post.form.querySelector(sel);return [e.offsetWidth,e.offsetHeight];}) };
            })()`);
            const checkGeometry = async () => {
                const s=await mkState();
                assert.equal(s.width, width); assert.equal(s.overflow, width);
                assert.ok(s.sizes.every(([w,ht])=>w>=44&&ht>=44), `Mic, Add and Post targets: ${JSON.stringify(s.sizes)}`);
                return s;
            };
            try {
                await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`,{maxMs:5000});
                await until(`!!window.post && !!window.chat && ${f} && post.form.querySelector('.ovc-head').getClientRects().length === 0`);
                // The public busy and running hooks are independent, even when both are active.
                await read('post.setBusy(true)');
                await until(`!${f} && post.send.disabled`,'setBusy(true) unfolds an empty idle box');
                await read('post.setRunning(true,()=>fx.stopped=true)');
                assert.equal(await read("post.send.getAttribute('aria-label')==='Stop' && !post.send.disabled"),true);
                await read('post.setRunning(false)');
                await until(`!${f} && post.send.disabled`,'ending a run preserves pending busy');
                await read('post.setBusy(false)'); await until(f);
                await read('post.setRunning(true,()=>fx.stopped=true);post.setBusy(true);post.setBusy(false)');
                await until(`!${f} && !post.send.disabled`,'ending busy does not disable Stop');
                await click('#f1 .ovt-send'); assert.equal(await read('fx.stopped && fx.posts.length===0'),true);
                await read(`post.setRunning(false); ${outside}`); await until(f);
                const idle=await checkGeometry();
                assert.ok(idle.oneRow && idle.rows===1 && idle.tools.length===2 && !idle.tools.includes('Poll'));
                assert.equal(await read('post.text.placeholder'),'Ask your followers a question');
                // Shared#821 fitted to this fold: an open box cuts words too wide for it with an ellipsis; the folded
                // row keeps them whole for its CSS ellipsis, also after the open box had cut them.
                const long = 'Ask your followers a question about the thing you made this week, '.repeat(4).trim();
                await read(`post.text.placeholder=${JSON.stringify(long)}`);
                await until(`post.text.placeholder===${JSON.stringify(long)} && ${f}`,'the folded row keeps the long words');
                await focus('#f1 textarea');
                await until(`!${f} && post.text.placeholder.endsWith('…') && post.text.placeholder.length < ${long.length}`,'the open box cuts them to fit');
                await read(outside);
                await until(`${f} && post.text.placeholder===${JSON.stringify(long)}`,'folded again, the long words come back whole');
                await read("post.text.placeholder='Ask your followers a question'");
                await until("post.text.placeholder==='Ask your followers a question'");

                for (const mode of ['touch','mouse','keyboard']) {
                    await page.send('Emulation.setTouchEmulationEnabled',{enabled:mode==='touch',maxTouchPoints:1});
                    const use = async sel => {
                        if (mode === 'keyboard') { await focus(sel); await until(`!${f}`); await key('Enter'); return; }
                        const r=await rect(sel);
                        if (mode==='touch') await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x,y:r.y}]});
                        else await mouse('mousePressed',r);
                        assert.equal(await read(f),true,`${mode}: stays folded through pointerdown`);
                        const mid=await rect(sel);
                        assert.ok(Math.abs(r.left-mid.left)<=2 && Math.abs(r.top-mid.top)<=2,'the button stays under the pointer');
                        if (mode==='touch') await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
                        else await mouse('mouseReleased',r);
                    };
                    const starts=await read('fx.starts');
                    await use('#f1 .ovc-mic');
                    await until(`fx.starts === ${starts+1} && !${f}`,`${mode}: first Mic click starts once and expands`);
                    await read(`fx.rec.stop(); ${outside}`); await until(f);
                    await use('#f1 .ovc-more');
                    const more=query('#f1 .ovc-more');
                    await until(`${more}.getAttribute('aria-expanded')==='true' && !${f}`,`${mode}: first Add opens and unfolds`);
                    await checkGeometry();
                    await key('Escape'); await until(`${more}.getAttribute('aria-expanded')==='false'`,'Escape closes Add');
                    await read(outside); await until(f);
                }
                await page.send('Emulation.setTouchEmulationEnabled',{enabled:false});
                await mouse('mousePressed',await rect('#f1 .ovc-mic')); await mouse('mouseReleased',await rect('#outside'));
                assert.equal(await read('fx.starts'),3,'release elsewhere does not activate the Mic');

                // The owner's picker is held through programmatic focus movement. Another picker is not its owner.
                await focus('#f1 textarea');
                assert.equal((await checkGeometry()).rows,2);
                if (width===1280) assert.ok((await mkState()).tools.includes('Poll'));
                await until('!!window.OpenVibePicker');
                await read("post.form.querySelector('.ovc-chip').click()");
                await until("!!document.querySelector('.ovp')");
                await read(outside); await until(`!${f}`);
                await read("document.querySelector('.ovp [data-id=\"followers\"]').click()");
                await until("post.values().audience==='followers' && !document.querySelector('.ovp')");
                await read(outside); await until(f);
                await focus('#f1 textarea');
                await read("OpenVibePicker.open({anchor:document.getElementById('outside'),title:'Other picker',rows:[{id:'one',name:'One'}]})");
                await until(`!!document.querySelector('.ovp') && ${f}`,'separate picker cannot hold the post open');
                await key('Escape');

                await setText('Draft fixture'); await read(outside); await until(`!${f}`);
                await read(`post.clear(); ${outside}`); await until(f);
                await read("post.add([new File(['hi'],'note.txt',{type:'text/plain'})])"); await until(`!${f}`);
                await read(`post.clear(); ${outside}`); await until(f);
                await setText('First fictional post'); await click('#f1 .ovt-send');
                await until("fx.posts.length===1 && !post.form.classList.contains('is-busy')");
                assert.equal(await read('post.text.value'),'First fictional post');
                await read("fx.result='error'"); await click('#f1 .ovt-send');
                await until("post.note.textContent.includes('Fixture send failed')");
                assert.equal(await read('post.text.value'),'First fictional post');
                await read("fx.result='deferred'"); await click('#f1 .ovt-send'); await until('!!fx.release');
                await setText('Newer draft'); await read('fx.release(true)');
                await until("!post.form.classList.contains('is-busy')");
                assert.equal(await read('post.text.value'),'Newer draft');
                await read("fx.result='ok'"); await click('#f1 .ovt-send');
                await until(`fx.posts.length===4 && !post.text.value && ${f}`,'success returns to the compact row');
                await focus('#f2 textarea'); await read(outside);
                assert.equal(await read("chat.form.classList.contains('ovc-folded')"),false);
                console.log(`feed-composer-fold-chrome: ${width}px ${theme}: real touch/mouse/keyboard, picker, busy/run, draft/error, 44px and overflow pass`);
            } finally { await page.close(); await ctx.dispose(); }
        }
    } finally {
        await browser.close(); server.close(); fs.rmSync(tmpDir,{recursive:true,force:true});
    }
})().catch(e=>{ console.error(e); process.exit(1); });
