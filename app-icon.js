'use strict';
// ═══════════════════════════════════════════════════════════════
// openvibe-shared/app-icon — one app icon design for every OpenVibe site.
//
// The icon is the OpenVibe mark (openvibe-shared/mark: the Pair, a ring O and a round V) on the network's deep navy,
// with a soft glow behind it. No text: a home-screen icon is a few millimetres wide.
//   svg({ site, maskable })   full-bleed square SVG. maskable keeps the mark inside the 40 % radius
//                             safe zone, so round, squircle and teardrop masks never clip it.
//   favicon({ site })         the heavy form on a rounded tile, tuned for 16–32 px.
//   manifest({ site, name, shortName, description, startUrl })  web app manifest with shared colours.
//   SITES                     accent (the glow and the share cards) and the light in the O per site: Live's is the
//                             red record light, as in ov-mark.js's variants; white means none.
// PNG sets are rendered from these by scripts/build-app-icons.js.
// ═══════════════════════════════════════════════════════════════
const BG = '#0a0f1c', BG_EDGE = '#060912';
const SITES = {
    network: { accent: ['#60a5fa', '#2563eb'], dot: '#ffffff' },
    live: { accent: ['#60a5fa', '#2563eb'], dot: '#ef4444' },
    tools: { accent: ['#38bdf8', '#2563eb'], dot: '#ffffff' },
    community: { accent: ['#34d399', '#2563eb'], dot: '#ffffff' },
    games: { accent: ['#a78bfa', '#2563eb'], dot: '#facc15' },
    media: { accent: ['#fbbf24', '#2563eb'], dot: '#ffffff' },
    space: { accent: ['#818cf8', '#4f46e5'], dot: '#ffffff' },
    ai: { accent: ['#22d3ee', '#2563eb'], dot: '#ffffff' },
};
const of = (site) => SITES[site] || SITES.network;

const MARK = require('./mark');

// The mark centred on 0,0 (openvibe-shared/mark draws it centred on 50,50 in a 100-unit box), scaled.
function mark(site, scale, form = 'pair') {
    const c = of(site), g = MARK.geo(form), { body } = MARK.art({ form, id: 'ov', depth: true });
    const light = c.dot && c.dot.toLowerCase() !== '#ffffff' ? `<circle cx="${g.cx}" cy="${g.cy}" r="${+((g.r - g.sw / 2) * 0.62).toFixed(2)}" fill="${c.dot}"/>` : '';
    return `<g transform="scale(${scale}) translate(-50 -50)"><ellipse cx="50" cy="50" rx="52" ry="40" fill="url(#glow)"/>${body}${light}</g>`;
}

function defs(site, form = 'pair') {
    const [a] = of(site).accent;
    return `<defs>${MARK.art({ form, id: 'ov', depth: true }).defs}
<radialGradient id="glow"><stop offset="0" stop-color="${a}" stop-opacity=".3"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
<radialGradient id="bg" cx=".5" cy=".38" r=".8"><stop offset="0" stop-color="#16223a"/><stop offset=".6" stop-color="${BG}"/><stop offset="1" stop-color="${BG_EDGE}"/></radialGradient></defs>`;
}

/** Full-bleed square. `maskable`: mark radius ≤ 40 % of the half-width; otherwise it fills more of the tile. */
function svg({ site = 'network', maskable = true, size = 512 } = {}) {
    // The mark's farthest point (the V's caps) is 50 units from its centre: × 4 is 200 of the 256 half-width, inside
    // the maskable safe zone (40 % of the width, 204.8). A rounded tile carries it at three quarters of its width.
    // Not maskable: the mark fills the rounded tile (owner 12-05, "waste of space"): the OV spans ~86 % of the tile.
    const scale = maskable ? 4 : 5.3;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-256 -256 512 512" width="${size}" height="${size}">${defs(site)}
<rect x="-256" y="-256" width="512" height="512" fill="url(#bg)"${maskable ? '' : ' rx="112"'}/>${mark(site, scale)}</svg>`;
}

/** Small sizes: the heavy form, as wide as the tile allows, and the tile rounded because nothing masks a favicon. */
function favicon({ site = 'network' } = {}) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-32 -32 64 64">${defs(site, 'heavy')}<rect x="-32" y="-32" width="64" height="64" rx="15" fill="url(#bg)"/>${mark(site, 0.6, 'heavy')}</svg>`;
}

/**
 * Where a site's tab icon is served (openvibe-shared/serve: /shared/favicon/<site>.svg, 4.379.0): an address a search
 * engine can fetch, which a data: URL is not (12-09: Google shows no icon in results for a data: favicon, and most
 * sites answered /favicon.ico 404). The ?v= is the icon's own content hash, so it is cached for good.
 */
function faviconUrl(site = 'network') {
    const id = String(site).replace(/[^a-z0-9-]/g, '') || 'network';
    const hash = require('./assets').hashAsset(favicon({ site: id }));
    return `/shared/favicon/${id}.svg?v=${hash}`;
}

/**
 * The icon variant for a host (4.379.0, for /favicon.ico, which names no site): openvibe.<tld> is <tld>, a
 * <name>.openvibe.network subdomain is <name>, www. is dropped; an id app-icons/sites.json maps to another icon
 * (as shell.js's faviconLink does) takes that one. Anything else is the network's.
 */
function siteForHost(host) {
    const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '');
    let m = /^openvibe\.([a-z0-9-]+)$/.exec(h) || /^([a-z0-9-]+)\.openvibe\.network$/.exec(h);
    const id = m ? m[1] : 'network';
    let known = null;
    try { known = require('./app-icons').site(id); } catch { known = null; }
    return String((known && known.icon) || id).replace(/[^a-z0-9-]/g, '') || 'network';
}

function manifest({ site = 'network', name, shortName, description, startUrl = '/', iconBase = '/assets' }) {
    const sizes = [72, 192, 512];
    return {
        name, short_name: shortName || name, description, start_url: startUrl, scope: '/', display: 'standalone',
        background_color: BG, theme_color: '#3b82f6',
        icons: [...sizes.map(s => ({ src: `${iconBase}/logo-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })),
            ...[192, 512].map(s => ({ src: `${iconBase}/logo-maskable-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'maskable' })),
            { src: `${iconBase}/logo.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    };
}

// First paint must never depend on another server. These two inline tags give every page the network's
// dark canvas and the visitor's cached theme immediately; theme-loader.js (deferred, from the Network)
// reconciles with the account afterwards. If the Network is slow or restarting, the page is still
// styled and readable instead of blank white.
const FRAME_CRITICAL_CSS = [
    ':where(#navbar-mount){min-height:52px}',
    '.openvibe-navbar[data-ov-server-nav]:not([data-ov-hydrate]){overflow-x:auto;overflow-y:hidden;scroll-padding-inline:16px;white-space:nowrap}',
    ':where([data-ov-server-nav]:not([data-ov-hydrate]) a){flex:0 1 auto;max-width:100%;min-width:44px;min-height:44px;align-content:center;overflow:hidden;text-overflow:ellipsis;color:inherit;text-decoration:none}',
    // Give focus one layout to reveal a clipped link, then release the snap target for touch scrolling.
    '@keyframes ov-server-nav-reveal{from{scroll-snap-align:center}to{scroll-snap-align:none}}',
    '@media(max-width:640px){.openvibe-navbar[data-ov-server-nav]:not([data-ov-hydrate]){scroll-snap-type:inline mandatory}'
        + ':where([data-ov-server-nav]:not([data-ov-hydrate]) a){flex:none;max-width:60%;white-space:normal;overflow-wrap:anywhere}'
        + ':where([data-ov-server-nav]:not([data-ov-hydrate]) a:focus-visible){animation:ov-server-nav-reveal 120ms step-end both}'
        // Motion Off shortens the animation itself. Hold the initial snap point with backwards fill
        // for one layout, so keyboard focus can reveal the link before touch scrolling takes over.
        + ':where(html[data-ov-motion=off] [data-ov-server-nav]:not([data-ov-hydrate]) a:focus-visible){animation-delay:120ms}}',
    ':where([data-ov-server-nav]:not([data-ov-hydrate]) a:focus-visible){outline-offset:-2px}',
    ':where(.ovnav-skip){position:fixed;top:8px;left:8px;z-index:10001}',
    ':where(.ovnav-skip:not(:focus-visible)){opacity:0;pointer-events:none}',
    // Skip to content before navbar.css (12-21, plan card 50): the same solid pill, never bare text over the brand. Its
    // colours are navbar.css's pair, applied together and !important so a page's own a/a:focus rules cannot split them;
    // a theme without both strong tokens gets #fff on #1d4ed8, never a legacy --accent half.
    ':where(.ovnav-skip:focus-visible){padding:10px 16px;border-radius:10px;background:var(--ovnav-skip-bg,#1d4ed8)!important;color:var(--ovnav-skip-fg,#fff)!important;font:600 14px/1.2 system-ui,sans-serif;text-decoration:none;outline:2px solid var(--text-primary,#fff);outline-offset:2px}',
    '@supports (color:color-mix(in srgb,red 100%,blue)){:where(.ovnav-skip){--ovnav-skip-bg:color-mix(in srgb,var(--accent-strong) 100%,var(--on-accent-strong));--ovnav-skip-fg:color-mix(in srgb,var(--on-accent-strong) 100%,var(--accent-strong))}}',
    ':where(.ovnav-appbar){display:none}',
    ':where(.ov-mark[data-size]){display:inline-grid;place-items:center;flex:none;vertical-align:middle;line-height:0;width:32px;height:32px;width:attr(data-size px,32px);height:attr(data-size px,32px)}',
    ':where(.ov-mark[data-size][data-wide]){height:auto;aspect-ratio:94/57}',
].join('');
const CRITICAL = `<style id="ov-critical">html{background:${BG};color:#e6edf7;color-scheme:dark}${FRAME_CRITICAL_CSS}</style>`
    + `<script>(function(){try{var r=localStorage.getItem('ov_theme');if(!r)return;var t=JSON.parse(r),v=t&&t.variables;if(!v)return;var e=document.documentElement;for(var k in v)if(k.charAt(0)==='-')e.style.setProperty(k,v[k]);if(v['--bg-primary'])e.style.background=v['--bg-primary'];if(v['--text-primary'])e.style.color=v['--text-primary'];if(v['--color-scheme']==='light'||v['--color-scheme']==='dark')e.style.colorScheme=v['--color-scheme'];if(t.id)e.setAttribute('data-theme',t.id)}catch(_){}})();</script>`;

/** <head> tags every site shares: SVG favicon (inline, no request), theme colour, and the PNG touch icon when the site ships one. */
function headTags({ site = 'network', iconBase = null } = {}) {
    // The served address (crawlable); theme-loader.js still repaints it in the page with the theme's ground.
    return [`<link rel="icon" type="image/svg+xml" data-ov-icon="${String(site).replace(/[^a-z]/g, '')}" href="${faviconUrl(site)}">`, '<meta name="theme-color" content="#0d131d">', '<meta name="color-scheme" content="dark">', CRITICAL,
        iconBase ? `<link rel="apple-touch-icon" href="${iconBase}/logo-192.png">` : '', iconBase ? `<link rel="manifest" href="/manifest.webmanifest">` : ''].filter(Boolean).join('\n');
}

module.exports = { svg, favicon, faviconUrl, siteForHost, manifest, headTags, CRITICAL, FRAME_CRITICAL_CSS, SITES, BG };
