'use strict';
// On a phone the site's word sits beside the mark (4.437.0). The owner on Live: "move closer to OV logo". At 480 px and
// under the brand is the mark and one word ("Live"); measured on production at 390 px they were 9 px apart (the button's
// 7 px gap and the mark's 2 px right padding). Now 2 px, only there: a brand with a sub-page name or a joined name keeps
// its spacing.
//   node test/navbar-brand-tight.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');

const phone = src.slice(src.indexOf('@media (max-width: 480px) {'), src.indexOf('}', src.indexOf('.ovnav-brand .flame { padding-right: 0; }')) + 1);
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \{ gap: 6px; \}/);
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \.flame \{ padding-right: 0; \}/);
assert.match(phone, /\.b-core,\s*\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.b-dot \{ display: none; \}/, 'in the same place the long name goes');
// 4.463.0 (the owner: "the space between the OV logo and the label is inconsistent… the text should be slightly larger"):
// on touch screens the word's 44px target used to centre short words ("Live" 8.7 px from the mark, "Community" 2 px,
// measured at 390 px); it starts at the mark now, and the single phone word is 19px beside the 21px mark.
assert.match(src, /@media \(pointer: coarse\) \{[\s\S]*?\.name \.b-tld \{ display: inline-flex; align-items: center; justify-content: flex-start; min-width: 44px;/, 'the word starts at the mark on touch screens');
assert.ok(!/\.name \.b-tld \{[^}]*justify-content: center/.test(src), 'no centred site word anywhere');
assert.match(phone, /:not\(\.own-core\) \.name \{ font-size: 19px; \}/, 'the single phone word is 19px');
console.log('navbar: on a phone the site word sits 6 px from the mark');


// S1: a real phone-width measurement on the two named sites, not only the CSS text.
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-brand-tight: Chrome skipped'); process.exit(0); }
const sitePage = (tld, label) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenVibe.${label}</title><link rel="icon" href="data:,"></head><body><div id="navbar-mount"></div><script src="/navbar.js"></script><script>OpenVibeNavbar.init({ service: ${JSON.stringify(tld)}, user: null, links: [{ label: 'Home', href: '/' }], brand: { tld: ${JSON.stringify(tld)}, tldLabel: ${JSON.stringify(label)} } });</script></body></html>`;
const pages = { '/live': sitePage('live','Live'), '/community': sitePage('community','Community') };
const server = http.createServer((req,res)=>{ const u=new URL(req.url,'http://x'); if(pages[u.pathname]){res.writeHead(200,{'content-type':'text/html'});return res.end(pages[u.pathname]);} if(u.pathname==='/navbar.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(fs.readFileSync(path.join(__dirname,'..','navbar.js')));} res.writeHead(404);res.end(); });
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base=`http://127.0.0.1:${server.address().port}`;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ov-brand-gap-'));const b=await h.launch({tmpDir:dir});try{for(const at of Object.keys(pages)){const ctx=await b.newContext();const p=await h.openPage(b,ctx,{width:390,height:844});await p.goto(base+at,{maxMs:5000});await p.evaluate('new Promise(r=>setTimeout(r,300))');const m=JSON.parse(await p.evaluate(`(()=>{const f=document.querySelector('.flame').getBoundingClientRect(),n=document.querySelector('.name').getBoundingClientRect();return JSON.stringify({gap:n.left-f.right,css:getComputedStyle(document.querySelector('.ovnav-brand')).gap,cls:document.querySelector('.openvibe-navbar-brand').className,compact:document.querySelector('.openvibe-navbar').dataset.compact})})()`));assert.ok(Math.abs(m.gap-6)<1.5,`${at}: measured ${m.gap}px`);assert.strictEqual(m.css,'6px',`${at}: CSS gap ${JSON.stringify(m)}`);}console.log('navbar-brand-tight: Live and Community measure 6 px at 390 px');}finally{await b.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
