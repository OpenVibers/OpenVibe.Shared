#!/usr/bin/env node
'use strict';
// Render the share card (og:image, 1200×630 JPEG) of every OpenVibe site into social/<service>.jpg, and the page cards
// (openvibe-shared/social PAGES) into social/<service>-<page>.jpg.
//   node scripts/build-social-cards.js --contracts <OpenVibe.Contracts checkout> [--chrome <path>] [--only <id,id>]
// --only takes site ids (a site's page cards come with it) or page card ids.
// Needs Chrome (the drawing) and ImageMagick's `convert` (PNG → a ~60 KB progressive JPEG).
// The name, tagline, domain and accent come from each service manifest's `site` block (Contracts is the source of
// truth; this script only draws them). The mark is openvibe-shared/app-icon. The names are set in the brand face
// (ov-brand.woff2, Nunito, as the navbar draws them) and the rest in Inter, fetched once from Google Fonts; both are
// embedded, so a card never depends on the fonts of the machine that rendered it. Re-run after a tagline,
// accent or domain changes, and commit the JPEGs: sites serve them from their pinned copy (openvibe-shared/serve).
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');
const icon = require('../app-icon');
const social = require('../social');

const OUT = path.join(__dirname, '..', 'social');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 12-18 (the owner: "ALWAYS capitalize 'OpenVibe' and also the domain anytime it's added like 'OpenVibe.Live'"): a card
// shows openvibe.network as OpenVibe.Network, openvibe.live/broadcast as OpenVibe.Live/broadcast, yt.openvibe.tools as
// yt.OpenVibe.Tools. Other names (openre.stream) are left as they are.
const shownDomain = (d) => String(d).replace(/(^|\.)openvibe\.([a-z]+)/i, (m, pre, site) => `${pre}OpenVibe.${site[0].toUpperCase()}${site.slice(1).toLowerCase()}`);
const ovIcons = require('../ov-icons');
// The front door's card (12-18, the owner: "We are way more than streaming", "AI. Agents. Bots. Code. Community.
// Compare. Games. Live. Video. Services. Exchange. And way more"): the same words, each in its own light, as on the
// home page and the YouTube banner, with the sites behind them as the menu's tiles.
const WORDS = [['AI', '#d9c8ff', '#a77bff'], ['Agents', '#c7d2ff', '#7c8cff'], ['Bots', '#bff3ff', '#38bdf8'], ['Code', '#b6fff0', '#2dd4bf'],
    ['Community', '#c8ffd4', '#4ade80'], ['Compare', '#f5ffb5', '#d4e157'], ['Games', '#ffe7ad', '#ffb347'], ['Live', '#ffc2cf', '#ff4d6d'],
    ['Video', '#ffd9c2', '#ff8a5c'], ['Services', '#ffc8f0', '#f472b6'], ['Exchange', '#e5ccff', '#c084fc']];
const TILES = ['live', 'actor', 'codes', 'bot', 'community', 'compare', 'games', 'video', 'services', 'exchange'];

function get(url, headers = {}) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers }, (res) => {
            if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${url}: ${res.statusCode}`)); }
            const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
}

async function interFaces() {
    // A desktop user agent gets woff2; each weight's latin subset is embedded as a data: URL.
    const css = (await get('https://fonts.googleapis.com/css2?family=Inter:wght@500;600;800&display=block',
        { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' })).toString();
    const out = [];
    for (const [, block] of css.matchAll(/\/\* latin \*\/\s*@font-face\s*\{([^}]*)\}/g)) {
        const weight = /font-weight:\s*(\d+)/.exec(block)[1];
        const url = /url\((https:[^)]+\.woff2)\)/.exec(block)[1];
        const data = (await get(url)).toString('base64');
        out.push(`@font-face{font-family:'Inter';font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2')}`);
    }
    if (!out.length) throw new Error('no latin Inter faces in the Google Fonts CSS');
    return out.join('\n');
}

/** The brand face the names are set in (ov-brand.woff2 beside navbar.js), embedded. */
function brandFace() {
    const data = fs.readFileSync(path.join(__dirname, '..', 'ov-brand.woff2')).toString('base64');
    return `@font-face{font-family:'OV Brand';font-style:normal;font-weight:700 900;font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2')}`;
}

// `site` in Contracts marks a branded human-facing site. The AI service no longer has that block
// but we still ship its existing API card; keep its copy and current manifest domain without counting it as a site.
const API_CARD = {
    id: 'ai', name: 'AI', tagline: 'Many models, one API. Every answer explained',
    what: 'One API for chat, generation, summaries, classification, extraction and embeddings across many models; every run says which model answered.',
};

function readSiteCatalog(contracts) {
    const dir = path.join(contracts, 'manifests', 'services');
    const sites = new Map(), primaryDomains = new Map();
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
        const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const domain = Array.isArray(m.domains) && m.domains[0];
        if (!domain || typeof domain !== 'string') continue;
        primaryDomains.set(m.id, domain);
        if (!m.site) continue;
        sites.set(m.id, { id: m.id, name: m.site.name, tagline: m.site.tagline, what: m.site.what || '', domain, accent: social.accentOf(m.id, m.site.accent) });
    }
    return { sites, primaryDomains };
}

function cardsFor({ sites, primaryDomains }, only = null) {
    const out = [...sites.values()].filter((site) => !only || only.has(site.id));
    if (!sites.has(API_CARD.id) && primaryDomains.has(API_CARD.id) && (!only || only.has(API_CARD.id))) {
        out.push({ ...API_CARD, domain: primaryDomains.get(API_CARD.id), accent: social.accentOf(API_CARD.id) });
    }
    for (const pg of social.PAGES) {
        const site = sites.get(pg.service);
        if (!site) throw new Error(`page card ${pg.id}: no site ${pg.service} in the manifests`);
        if (only && !only.has(pg.id) && !only.has(pg.service)) continue;
        out.push({ ...site, id: pg.id, heading: pg.heading, tagline: pg.tagline, what: pg.what, domain: `${site.domain}${pg.path}`, iconId: site.id });
    }
    for (const d of social.DOMAINS) {
        const site = sites.get(d.service);
        if (!site) throw new Error(`domain card ${d.id}: no site ${d.service} in the manifests`);
        if (only && !only.has(d.id) && !only.has(d.service)) continue;
        out.push({ ...site, id: d.id, name: d.name, tagline: d.tagline, what: d.what, domain: d.host,
            accent: d.accent ? social.accentOf(d.id, d.accent) : site.accent, iconId: site.id });
    }
    return out;
}

const FRAME_URL = 'https://openvibe.network/api/frame?host=openvibe.network';
const SITE_ID = /^[a-z0-9][a-z0-9-]*$/;
const MIN_FRAME_ENTRIES = 21;   // refuse a partial/stub menu, not a fixed production count

/** Count the Network menu's public entries (front door and each product entry), not the homepage tile grid. */
function frameSiteCount(frame) {
    if (frame?.site?.id !== 'network' || frame.site.host !== 'openvibe.network'
        || !Array.isArray(frame.nav) || frame.nav.length < MIN_FRAME_ENTRIES) return null;
    const byId = new Map();
    for (const row of frame.nav) {
        if (typeof row?.id !== 'string' || !SITE_ID.test(row.id) || byId.has(row.id)
            || typeof row.name !== 'string' || !row.name.trim() || typeof row.url !== 'string') return null;
        let url;
        try { url = new URL(row.url); } catch { return null; }
        if (url.protocol !== 'https:' || url.username || url.password
            || (row.id === 'network' && url.origin !== 'https://openvibe.network')) return null;
        byId.set(row.id, row);
    }
    if (!byId.has('network') || byId.get('network').of != null) return null;
    for (const row of byId.values()) {
        if (row.of != null && (!byId.has(row.of) || row.of === row.id || byId.get(row.of).of != null)) return null;
    }
    return byId.size;
}

/** The frame's deadline covers connection and body reads; fonts still use their original fetcher. */
async function siteCount(catalog, { frameUrl = FRAME_URL, timeoutMs = 2500 } = {}) {
    try {
        const res = await fetch(frameUrl, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
        if (res.ok) {
            const count = frameSiteCount(await res.json());
            if (count != null) return { count, source: 'frame' };
        }
    } catch { /* use the exact same eligible manifest rows as the site card generator */ }
    return { count: catalog.sites.size, source: 'manifest' };
}

function networkCard(site, fonts, { count, source }) {
    const words = WORDS.map(([w, a, b]) => `<span class="hw" style="background-image:linear-gradient(180deg, ${a}, ${b})">${w}.</span>`).join(' ');
    const more = Math.max(0, count - WORDS.length);
    return `<!doctype html><html><head><meta charset="utf-8"><style>
${fonts}
${ovIcons.CSS || ''}${ovIcons.APP_CSS || ''}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1200px;height:630px;overflow:hidden}
body{font-family:'Inter',sans-serif;color:#f8fafc;background:#070a16;position:relative;-webkit-font-smoothing:antialiased}
.glow{position:absolute;inset:0;background:radial-gradient(640px 420px at 10% -10%, #4f7cff4d, transparent 64%),
  radial-gradient(600px 460px at 100% 0%, #8b5cf647, transparent 64%), radial-gradient(760px 380px at 60% 120%, #2dd4bf33, transparent 66%)}
.grid{position:absolute;inset:0;background-image:radial-gradient(#ffffff12 1.2px, transparent 1.3px);background-size:28px 28px}
.wrap{position:absolute;inset:0;padding:52px 72px 50px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;gap:20px}
.icon{width:84px;height:84px;border-radius:22px;overflow:hidden;box-shadow:0 18px 50px -12px #8b5cf688, 0 0 0 1px #ffffff1a}
.icon svg{width:84px;height:84px;display:block}
.brand{font-family:'OV Brand','Inter',sans-serif;font-size:40px;font-weight:900;letter-spacing:-.01em}
.brand .d{color:#8b9cff}.brand .p{background:linear-gradient(100deg,#7c9bff,#b48cff);-webkit-background-clip:text;background-clip:text;color:transparent}
.words{margin-top:34px;font-size:61px;font-weight:800;letter-spacing:-.025em;line-height:1.12}
.hw{-webkit-background-clip:text;background-clip:text;color:transparent}
.more{display:inline-block;vertical-align:.1em;margin-left:6px;padding:6px 18px 8px;border-radius:999px;font-size:38px;font-weight:800;color:#fff;
  background:linear-gradient(135deg,#5b7cff,#a35cf2 55%,#2bc4ad);box-shadow:0 10px 26px #7864ff66}
.sub{margin-top:22px;font-size:31px;font-weight:600;color:#c3cff0}.sub b{color:#fff}
.foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:24px}
.dom{display:inline-flex;align-items:center;gap:14px;font-size:30px;font-weight:600;color:#e2e8f0;padding:12px 24px 12px 18px;border-radius:999px;
  background:#ffffff0d;box-shadow:inset 0 0 0 1.5px #8b9cff55}
.dom i{width:14px;height:14px;border-radius:50%;background:#8b9cff;box-shadow:0 0 18px #8b9cff}
.tiles{display:flex;gap:10px;-webkit-mask-image:linear-gradient(90deg,#000 70%,transparent);mask-image:linear-gradient(90deg,#000 70%,transparent)}
</style></head><body>
<div class="glow"></div><div class="grid"></div>
<div class="wrap">
  <div class="top"><div class="icon">${icon.svg({ site: social.iconSite('network'), maskable: false })}</div><div class="brand">OpenVibe<span class="d">.</span><span class="p">Network</span></div></div>
  <div class="words">${words}${more ? ` <span class="more">+${more} more</span>` : ''}</div>
  <div class="sub"><b>${count} ${source === 'frame' ? 'open apps' : 'sites'}</b> · one free account · open source</div>
  <div class="foot"><span class="dom"><i></i>${esc(shownDomain(site.domain))}</span><div class="tiles">${TILES.map((t) => ovIcons.appHtml(t, { size: 56 })).join('')}</div></div>
</div></body></html>`;
}

function card(site, fonts) {
    const [a1, a2] = site.accent;
    // The product name after "OpenVibe.", unless the product carries its own name: OpenRestream reads "OpenRe" +
    // "stream" as one word, the way the navbar draws it.
    const own = /^Open(Re)(.+)$/.exec(site.name);
    const siteBrand = own
        ? `<span class="w">Open${own[1]}</span><span class="p">${esc(own[2])}</span>`
        : `<span class="w">OpenVibe</span><span class="d">.</span><span class="p">${esc(site.name)}</span>`;
    // A page card: the page's name is the headline and the site's brand takes the line beside the mark.
    const brand = site.heading ? `<span class="p">${esc(site.heading)}</span>` : siteBrand;
    const long = (site.heading || site.name).length > 9;
    return `<!doctype html><html><head><meta charset="utf-8"><style>
${fonts}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1200px;height:630px;overflow:hidden}
body{font-family:'Inter',sans-serif;color:#f8fafc;background:#0a0f1c;position:relative;-webkit-font-smoothing:antialiased}
.glow{position:absolute;inset:0;background:
  radial-gradient(760px 520px at 88% -8%, ${a1}38, transparent 62%),
  radial-gradient(620px 460px at -6% 112%, ${a2}2e, transparent 64%)}
.grid{position:absolute;inset:0;background-image:radial-gradient(#ffffff14 1.2px, transparent 1.3px);background-size:28px 28px;
  -webkit-mask-image:linear-gradient(115deg, transparent 30%, #000 75%);mask-image:linear-gradient(115deg, transparent 30%, #000 75%)}
.ring{position:absolute;right:-150px;top:50%;width:620px;height:620px;margin-top:-310px;border-radius:50%;
  border:44px solid ${a1};opacity:.09}
.ring2{position:absolute;right:-30px;top:50%;width:380px;height:380px;margin-top:-190px;border-radius:50%;border:2px solid ${a1};opacity:.16}
.wrap{position:absolute;inset:0;padding:60px 84px 60px;display:flex;flex-direction:column}
.top{display:flex;align-items:center;gap:22px}
.icon{width:96px;height:96px;border-radius:24px;overflow:hidden;box-shadow:0 18px 50px -12px ${a2}88, 0 0 0 1px #ffffff1a}
.icon svg{width:96px;height:96px;display:block}
.net{font-size:26px;font-weight:600;color:#94a3b8;letter-spacing:.01em}
.net.site{font-family:'OV Brand','Inter',sans-serif;font-size:36px;font-weight:900;letter-spacing:-.01em}
.net.site .w{color:#f8fafc}.net.site .d{color:${a1}}
.net.site .p{background:linear-gradient(100deg, ${a1}, ${a2});-webkit-background-clip:text;background-clip:text;color:transparent}
.name{margin-top:36px;font-family:'OV Brand','Inter',sans-serif;font-size:${long ? 94 : 110}px;font-weight:900;letter-spacing:-.02em;line-height:1}
.name .w{color:#f8fafc}.name .d{color:${a1}}
.name .p{background:linear-gradient(100deg, ${a1}, ${a2});-webkit-background-clip:text;background-clip:text;color:transparent}
.tag{margin-top:22px;max-width:900px;font-size:42px;font-weight:600;line-height:1.18;color:#cbd5e1;letter-spacing:-.012em;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.what{margin-top:18px;max-width:900px;font-size:27px;font-weight:500;line-height:1.38;color:#8b9ab3;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between}
.dom{display:inline-flex;align-items:center;gap:14px;font-size:30px;font-weight:600;color:#e2e8f0;
  padding:12px 24px 12px 18px;border-radius:999px;background:#ffffff0d;box-shadow:inset 0 0 0 1.5px ${a1}55}
.dom i{width:14px;height:14px;border-radius:50%;background:${a1};box-shadow:0 0 18px ${a1}}
.part{font-size:24px;font-weight:500;color:#64748b}
</style></head><body>
<div class="glow"></div><div class="grid"></div><div class="ring"></div><div class="ring2"></div>
<div class="wrap">
  <div class="top"><div class="icon">${icon.svg({ site: social.iconSite(site.iconId || site.id), maskable: false })}</div>${site.heading ? `<div class="net site">${siteBrand}</div>` : '<div class="net">One account. All of OpenVibe.</div>'}</div>
  <div class="name">${brand}</div>
  <div class="tag">${esc(site.tagline)}</div>
  ${site.what ? `<div class="what">${esc(site.what)}</div>` : ''}
  <div class="foot"><span class="dom"><i></i>${esc(shownDomain(site.domain))}</span><span class="part">Open source · part of the OpenVibe network</span></div>
</div></body></html>`;
}

async function main() {
    const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
    const contracts = arg('contracts');
    const chrome = arg('chrome', '/usr/bin/google-chrome');
    const only = arg('only') ? new Set(arg('only').split(',')) : null;
    if (!contracts) throw new Error('usage: build-social-cards.js --contracts <OpenVibe.Contracts checkout> [--chrome <path>] [--only <ids>]');
    const catalog = readSiteCatalog(contracts);
    fs.mkdirSync(OUT, { recursive: true });
    const fonts = `${brandFace()}\n${await interFaces()}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-social-'));
    const list = cardsFor(catalog, only);
    for (const site of list) {
        const html = path.join(tmp, `${site.id}.html`);
        fs.writeFileSync(html, site.id === 'network' ? networkCard(site, fonts, await siteCount(catalog)) : card(site, fonts));
        const png = path.join(tmp, `${site.id}.png`);
        const jpg = path.join(OUT, `${site.id}.jpg`);
        execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
            '--window-size=1200,630', '--virtual-time-budget=3000', `--user-data-dir=${path.join(tmp, 'profile')}`,
            `--screenshot=${png}`, `file://${html}`], { stdio: 'ignore' });
        execFileSync('convert', [png, '-strip', '-quality', '82', '-sampling-factor', '4:2:0', '-interlace', 'JPEG', jpg]);
        console.log(`${site.id}: ${path.relative(process.cwd(), jpg)} (${Math.round(fs.statSync(jpg).size / 1024)} KB)`);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { readSiteCatalog, cardsFor, siteCount, networkCard, card, shownDomain };
