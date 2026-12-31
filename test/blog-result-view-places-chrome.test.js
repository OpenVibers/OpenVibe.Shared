'use strict';
// Public result-card markup only. The view collector is never loaded: no views are sent or looked up.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const related = require('../related');
const { BUILTIN_THEMES, deriveTokens } = require('../builtin-themes');

const blog = { kind: 'document', scope: 'network', owner: 'blog', type: 'post', id: 'post_42', url: 'https://openvibe.blog/@fixture/a-title-not-the-id', title: 'Fixture post', views: 0 };
const rows = [
    blog,
    { ...blog, id: 'post_43', url: 'https://openvibe.blog/@fixture/next', title: 'Another post', views: undefined },
    { ...blog, id: null, url: 'https://openvibe.blog/@fixture/old', title: 'Old result' },
    { ...blog, id: 'x'.repeat(120), url: 'https://openvibe.blog/@fixture/valid-long', title: 'Longest id', views: undefined },
    { ...blog, id: 'x'.repeat(121), url: 'https://openvibe.blog/@fixture/long', title: 'Too long' },
    { ...blog, owner: 'community', url: 'https://openvibe.community/p/fixture', title: 'Community post' },
    { ...blog, scope: 'mine', url: 'https://openvibe.blog/@fixture/personal', title: 'Personal result' },
    { ...blog, visibility: 'private', url: 'https://openvibe.blog/@fixture/withheld', title: 'Withheld result' },
    { ...blog, kind: 'page', url: 'https://openvibe.blog/@fixture/page', title: 'Page result' },
];
const refs = ['blog:post:post_42', 'blog:post:post_43', 'blog:post:'+'x'.repeat(120)];
const printed = related.render({ items: related.cards(rows, {site: 'openvibe.wiki', limit: 12}), site: 'openvibe.wiki', limit: 12 });
assert.deepEqual([...printed.matchAll(/data-ov-view="([^"]+)"/g)].map(m => m[1]), refs, 'the server reuses the indexed id, not the title or URL');
assert.equal((printed.match(/data-ov-view-count/g) || []).length, 3, 'only the three identified public blog cards have a count place');
assert.match(printed, /data-ov-views="0"/, 'a given zero remains a count, not missing');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('blog-result-view-places: skipped (no Chrome; the printed markup checks above passed)');
    if (process.env.OV_REQUIRE_BROWSER === '1') process.exit(1);
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const assets = new Set(['ov-related.js', 'ov-related.css', 'search.js', 'search.css', 'kit.css', 'theme-loader.css']);
const page = (theme) => {
    const vars = BUILTIN_THEMES.find(t => t.id === theme).variables;
    const css = Object.entries({ ...vars, ...deriveTokens(vars) }).map(([k,v]) => k + ':' + v).join(';');
    return `<!doctype html><html data-theme="${theme}" data-theme-mode="${theme === 'paper' ? 'light' : 'dark'}" data-ov-motion="off"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'none'">
<link rel="stylesheet" href="/shared/kit.css"><style>:root{${css};color-scheme:${theme === 'paper' ? 'light' : 'dark'}}body{margin:0;font:15px system-ui;padding:16px;background:var(--bg-primary);color:var(--text-primary)}</style>
<script>window.fetch = async (u) => new Response(JSON.stringify(String(u).includes('/query?') && new URL(u).searchParams.get('scopes') !== 'web' ? { results: ${JSON.stringify(rows)} } : { results: [], terms: [], suggestions: [] }), { status: 200 });</script>
</head><body><div id="printed">${printed}</div><section id="dynamic" data-q="fixture" data-site="openvibe.wiki" data-limit="12"></section>
<button id="opener">Search</button><script src="/shared/ov-related.js"></script><script src="/shared/search.js"></script>
<script>OVRelated.fill(document.getElementById('dynamic'),{terms:[]}); document.getElementById('opener').addEventListener('click',()=>OpenVibeSearch.open({service:'wiki',sibling:n=>'/shared/'+n}));</script>
</body></html>`;
};
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://local');
    if (u.pathname === '/') { res.writeHead(200, {'Content-Type':'text/html'}); return res.end(page(u.searchParams.get('theme') || 'paper')); }
    const name = u.pathname.replace(/^\/shared\//,'');
    if (assets.has(name) && fs.existsSync(path.join(ROOT, name))) {
        res.writeHead(200, {'Content-Type': name.endsWith('.css') ? 'text/css' : 'application/javascript'});
        return res.end(fs.readFileSync(path.join(ROOT, name)));
    }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const browser = await h.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    try {
        for (const width of [390,1280]) for (const theme of ['paper','vibe']) {
            const p = await h.openPage(browser, await browser.newContext(), {width,height:844});
            await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`, {maxMs:6000});
            await h.eventually(async () => assert.equal(await p.evaluate('document.querySelectorAll("#dynamic .ovrl-card").length'),rows.length));
            const info = (selector) => p.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(a=>({ref:a.getAttribute('data-ov-view'), places:a.querySelectorAll('[data-ov-view-count]').length, given:a.querySelector('[data-ov-view-count]')?.getAttribute('data-ov-views')||a.getAttribute('data-ov-views'), height:a.getBoundingClientRect().height}))`);
            const d = await info('#dynamic .ovrl-card');
            assert.deepEqual(d.map(a=>a.ref).filter(Boolean),refs);
            assert.deepEqual(d.map(a=>a.places),[1,1,0,1,0,0,0,0,0]);
            assert.equal(d[0].given,'0');
            assert.equal(await p.evaluate(`document.querySelector('#dynamic [data-ov-view-count]').textContent`),'0 views','known number remains visible even before enhancement');
            assert.ok(d[0].height >= 44);
            assert.equal(await p.evaluate(`(() => { const a=document.querySelector('#dynamic .ovrl-card'); a.focus(); return document.activeElement===a && a.tabIndex===0; })()`),true,'related link remains keyboard focusable');
            assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'),true);
            await p.evaluate('document.getElementById("opener").click()');
            await h.eventually(async () => assert.ok(await p.evaluate('document.querySelector(".ovs-input")')));
            await p.evaluate(`(() => { const i=document.querySelector('.ovs-input'); i.value='fixture'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); })()`);
            await h.eventually(async () => assert.ok(await p.evaluate('!![...document.querySelectorAll(".ovs-opt")].find(a=>a.textContent.includes("Fixture post"))')));
            const s = await info('.ovs-opt[data-ov-view]');
            assert.deepEqual(s.map(a=>a.ref),refs);
            assert.deepEqual(s.map(a=>a.places),[1,1,1]);
            assert.equal(s[0].given,'0');
            assert.ok(s.every(a=>a.height>=44));
            assert.ok(await p.evaluate(`(() => { const a=document.querySelector('.ovs-opt[data-ov-view]'); const r=a.getBoundingClientRect(); return a.matches('[role=option]') && r.width>=44 && r.height>=44; })()`),'result uses existing keyboard option and touch target');
            assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'),true);
            assert.equal(await p.evaluate('typeof window.OpenVibeViews'), 'undefined', 'the collector stays absent in this visual fixture');
            console.log(`  ok ${width} ${theme}: three blog count places, no other card decorated`);
            await p.close();
        }
    } finally { await browser.close(); server.close(); }
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
