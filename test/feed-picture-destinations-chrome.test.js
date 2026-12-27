'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const ROOT = path.join(__dirname, '..');
const object = 'med_01KZK5GRQ088Y3CW1TMEF4Z4RN', subject = 'usr_01KZK5GRQ088Y3CW1TMEF4Z4RM';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#294d56"/><circle cx="300" cy="240" r="110" fill="#f3c998"/><path d="M90 600v-50a210 210 0 01420 0v50" fill="#c17b72"/></svg>';
const image = 'https://pictures.test/portrait.svg';
const person = { subject, name: 'Bula_Mukhi', url: `https://openvibe.network/u/${subject}`, avatar: image };
const items = [
    { id: 'f:network:avatar:71', kind: 'pic', site: 'network', site_name: 'Network', title: 'Bula_Mukhi has a new profile picture', url: `https://openvibe.pics/faces/${object}`, subject, actor: person, media: { thumb: image, ratio: 1 } },
    { id: 'f:network:avatar:72', kind: 'pic', site: 'network', title: 'A Network-only picture', url: `https://openvibe.network/u/${subject}`, subject, actor: person, media: { thumb: image, ratio: 1 } },
    { id: 'f:live:vod:7', kind: 'video', site: 'live', title: 'A video', url: 'https://openvibe.live/v/7', media: { thumb: image, ratio: 1.5 } },
    { id: 'f:meme:meme:8', kind: 'meme', site: 'meme', title: 'A meme elsewhere', url: 'https://openvibe.network/elsewhere', media: { thumb: image, ratio: 1 } },
    { id: 'f:deals:deal:9', kind: 'deal', site: 'deals', title: 'A shop offer', url: 'https://example.test/offer' },
    { id: 'f:community:paste:10', kind: 'paste', site: 'community', title: 'A paste elsewhere', url: 'https://openvibe.live/p/a' },
    { id: 'f:meme:meme:11', kind: 'meme', site: 'meme', title: 'Already on Meme', url: 'https://openvibe.meme/m/11', media: { thumb: image, ratio: 1 } },
    { id: 'f:news:story:12', kind: 'news', site: 'news', title: 'A story elsewhere', url: 'https://example.test/story' },
].map((c, i) => ({ ...c, at: new Date(Date.now() - i * 60e3).toISOString() }));
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Picture destinations</title><link rel="icon" href="data:,">
<script>localStorage.setItem('ov_display', JSON.stringify({scheme:'auto',at:Date.now()})); window.calls=[]; const J=(v)=>Promise.resolve({ok:true,status:200,json:async()=>v}); window.fetch=(u,o={})=>{calls.push({url:String(u),body:o.body}); if(String(u).startsWith('/api/v1/feed?'))return J({items:${JSON.stringify(items)},next_cursor:null}); if(String(u).endsWith('/comments/resolve'))return J({thread:{id:'cth_fixture'}}); return J({counts:{},sections:{item:{up:1,down:0,mine:1}}});};</script>
<script src="/shared/theme-loader.js"></script><script src="/shared/navbar.js"></script><style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px/1.5 system-ui}#feed{max-width:1200px;margin:12px auto;padding:0 8px}</style></head><body><div id="navbar-mount"></div><div id="feed"></div>
<script>OpenVibeNavbar.init({service:'network',user:null,countViews:false,notifications:false,wallet:false,messages:false});</script><script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script>
<script>OpenVibeHome.feed(document.getElementById('feed'),{frameBase:'/api/v1',siteLines:false,masonry:300,token:'fixture-session',user:{id:71,subject_id:'${subject}'}});</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/portrait.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(svg); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : m[2] === 'js' ? 'application/javascript' : 'font/woff2' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); res.end();
});
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('feed-picture-destinations-chrome: skipped (no Chrome)');
    process.exit(0);
}
(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-picture-links-')) });
    try {
        for (const mode of ['dark', 'light']) for (const width of [390, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 1000 });
            p.on('Fetch.requestPaused', (e) => p.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200,
                responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from(svg).toString('base64') }));
            await p.send('Fetch.enable', { patterns: [{ urlPattern: 'https://pictures.test/*' }] });
            await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
            for (let i = 0; i < 100; i++) { if (await p.evaluate("document.querySelectorAll('.ovfd-post').length >= 8")) break; await new Promise((r) => setTimeout(r, 50)); }
            // Only an image near the viewport receives a src. Exercise that real loading path.
            await p.evaluate(`(async () => {
                const pictures = [...document.querySelectorAll('.ovfd-media img')];
                if (!pictures.length) throw new Error('no fixture pictures');
                for (const picture of pictures) {
                    picture.scrollIntoView({block:'center'});
                    for (let n=0; n<100 && !picture.getAttribute('src'); n++) await new Promise(r=>setTimeout(r,50));
                    if (!picture.getAttribute('src')) throw new Error('visible picture did not request its source');
                    await Promise.race([picture.decode(), new Promise((_, reject)=>setTimeout(()=>reject(new Error('fixture picture did not load')),5000))]);
                }
                window.scrollTo(0,0);
            })()`);
            assert.ok(await p.evaluate("[...document.querySelectorAll('.ovfd-media img')].some(i => i.complete && i.naturalWidth === 600 && i.getBoundingClientRect().height > 100)"), 'the actual picture is drawn');
            const got = JSON.parse(await p.evaluate(`JSON.stringify({theme:document.documentElement.getAttribute('data-theme-mode'),overflow:document.documentElement.scrollWidth-innerWidth,cards:[...document.querySelectorAll('.ovfd-post')].map(c=>({text:c.textContent,main:c.querySelector('.ovfd-card')?.href,links:[...c.querySelectorAll('.ovfd-destinations a')].map(a=>({text:a.textContent,href:a.href,height:a.getBoundingClientRect().height,font:parseFloat(getComputedStyle(a).fontSize)}))}))})`));
            assert.equal(got.theme, mode);
            assert.ok(got.overflow <= 0, JSON.stringify(got));
            const first = got.cards.find((c) => c.text.includes('On OpenVibe.Pics'));
            assert.ok(first, 'the placement is named beside Network');
            assert.ok(first.text.includes('Network'), 'the original Network brand stays beside the Pics destination');
            assert.equal(first.main, `https://openvibe.pics/faces/${object}`);
            assert.deepStrictEqual(first.links.map((l) => [l.text, l.href]), [['Make one like it', 'https://openvibe.studio/photo'], ['More by them', `https://openvibe.pics/new-faces?by=${subject}`]]);
            assert.ok(got.cards.some((c) => c.links.some((l) => l.href === 'https://openvibe.video/')));
            assert.ok(got.cards.some((c) => c.links.some((l) => l.href === 'https://openvibe.meme/')));
            assert.ok(got.cards.some((c) => c.links.some((l) => l.href === 'https://openvibe.deals/')));
            assert.ok(got.cards.some((c) => c.links.some((l) => l.href === 'https://openvibe.community/')));
            assert.ok(got.cards.some((c) => c.links.some((l) => l.href === 'https://openvibe.news/')));
            assert.equal(got.cards.filter((c) => c.text.includes('On OpenVibe.Pics')).length, 1, 'opted-out cards never claim to be on Pics');
            for (const c of got.cards) for (const a of c.links) { assert.ok(a.height >= 44, `${width}/${mode}: touch target`); assert.ok(a.font >= 12); }
            await p.evaluate("document.querySelector('.ovfd-like').click()");
            await new Promise((r) => setTimeout(r, 150));
            const refs = JSON.parse(await p.evaluate("JSON.stringify(calls.filter(c=>c.url.endsWith('/comments/resolve')).map(c=>JSON.parse(c.body).ref))"));
            assert.ok(refs.some((r) => r.service === 'network' && r.type === 'avatar' && r.id === '71'), 'liking uses the original feed reference');
            assert.deepStrictEqual(p.state.errors, [], 'no browser or console errors');
            if (process.env.OV_SCREENSHOTS) {
                fs.mkdirSync(process.env.OV_SCREENSHOTS, { recursive: true });
                const shot = await p.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.OV_SCREENSHOTS, `feed-${width}-${mode}.png`), Buffer.from(shot.data, 'base64'));
            }
            await p.close();
        }
        console.log('Real Chrome: picture destinations, original like ref, unseeded editor and 44px actions at 390/1280 dark/light pass');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
