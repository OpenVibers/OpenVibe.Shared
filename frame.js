'use strict';
// openvibe-shared/frame — the OpenVibe Frame (the navbar, footer and "shipped" views every OpenVibe site sits
// in): the parts that can be baked into HTML on the server. (Formerly openvibe-shared/chrome-ssr; the alias was removed in 2.0.0.)
//   footer(cfg)        the full shared footer (HTML + CSS); the browser's footer.js renders into the same element
//   noscriptNav(site)  a plain navigation bar inside <noscript>: the JavaScript navbar cannot exist without
//                      scripts, so visitors who block them (and text browsers) still get the brand and the network
//   shipped(opts)      a home page's "shipped" block: the recent changes (4.410.0: no pill above them; the footer has it),
//                      filled by shipped.js; without JavaScript, a link to the update log
//   updatesBody(opts)  the body of a site's /updates page (the full log; openvibe.network's server-rendered
//                      log is the no-JavaScript fallback)
//   shippedScript()    the <script> tag for shipped.js (the footer loads it lazily too; a page that shows the
//                      log should load it itself)
//   preloadTags()      stylesheet preloads for the Frame, using the same URLs as the browser loaders
//   NAMES              the Frame's one name on every layer, and the old names kept only as listed compatibility aliases
const footerModule = require('./footer');
const navbarModule = require('./navbar');
const { ovIsLocalPage } = require('./network-origin');

// The Frame's names (the owner, 2026-09-24: "the OpenVibe Frame", never "chrome"). Each layer has one current name. An
// old name lives on only as an alias listed here, with who keeps it, why and when it goes; README "Frame names and old
// aliases" says the same, and test/frame-names.test.js fails on an old name anywhere else in the package.
const alias = (a) => Object.freeze(a);
const NAMES = Object.freeze({
    term: 'OpenVibe Frame',
    module: 'openvibe-shared/frame',
    global: 'OpenVibeFrame',
    storage: 'ov_frame_v2',
    api: 'https://openvibe.network/api/frame',
    sdk: 'openvibe-sdk/frame',
    aliases: Object.freeze([
        alias({ layer: 'global', old: 'OpenVibeChrome', current: 'OpenVibeFrame', owner: 'OpenVibe.Shared', since: '1.11.0', until: '5.0.0',
            why: 'navbar.js and footer.js from before 1.11.0 can share a page with this release and read the old global' }),
        alias({ layer: 'api', old: '/api/chrome', current: '/api/frame', owner: 'OpenVibe.Network', since: '1.11.0', until: 'Network retires it',
            why: 'copies of openvibe-shared older than 1.11.0 still ask the old route' }),
        alias({ layer: 'module', old: 'openvibe-shared/chrome-ssr', current: 'openvibe-shared/frame', owner: 'OpenVibe.Shared', since: '1.11.0', removed: '2.0.0',
            why: 'removed; listed so the old name is never brought back' }),
    ]),
});

const SITES = [['Live', 'https://openvibe.live/'], ['Tools', 'https://openvibe.tools/'], ['Community', 'https://openvibe.community/'], ['Games', 'https://openvibe.games/'], ['Media', 'https://openvibe.media/'], ['Network', 'https://openvibe.network/']];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FRAME_CSS_REV = { 'navbar.css': 'b74876acf0d7', 'ov-mark.css': '15b6b1d313c4', 'ov-glyphs.css': 'a183c98b2164', 'bottom.css': '3f34bff93cec', 'appbar.css': '23a459db673d' };

function preloadTags({ base = '/shared' } = {}) {
    const dir = esc(String(base).replace(/\/+$/, ''));
    return Object.entries(FRAME_CSS_REV)
        .map(([file, rev]) => `<link rel="preload" as="style" href="${dir}/${file}?v=${rev}" data-ov-frame-css="${file}">`)
        .join('\n');
}

function noscriptNav({ name, home = '/', links = [] } = {}) {
    const own = links.map(l => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('');
    const net = SITES.filter(([n]) => !String(name || '').endsWith('.' + n)).map(([n, u]) => `<a href="${u}">${n}</a>`).join('');
    return `<noscript><nav aria-label="Site" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:12px 20px;border-bottom:1px solid rgba(255,255,255,.1);font:500 14px/1.4 system-ui,sans-serif"><a href="${esc(home)}" style="font-weight:700;color:inherit;text-decoration:none">${esc(name || 'OpenVibe')}</a>${own}<span style="flex:1"></span>${net}</nav></noscript>`;
}

// The client navbar replaces this node on its first render. Keeping configured links in the same
// mount makes the page useful to crawlers before any JavaScript runs.
function serverNav({ name, service, home = '/', links } = {}) {
    const source = Array.isArray(links) ? links : navbarModule._defaults.linksFor(service);
    // 4.480.0: a dropdown's places are links too (OpenVibe.Video's Studio holds Record, Your videos and Playlists): the bar
    // without JavaScript lists every one, once.
    const flat = source.flatMap(l => (l && Array.isArray(l.children) ? [l, ...l.children] : [l]));
    const items = flat.filter((l, i) => l && (l.href || l.url) && (l.label || l.name)
        && flat.findIndex(x => x && (x.href || x.url) === (l.href || l.url) && (x.label || x.name) === (l.label || l.name)) === i);
    const own = items.map(l => `<a data-ov-nav-link="true" href="${esc(l.href || l.url)}">${esc(l.label || l.name)}</a>`).join('');
    const brand = `<a href="${esc(home)}" style="font-weight:700;color:inherit;text-decoration:none">${esc(name || 'OpenVibe')}</a>`;
    return `<div id="navbar-mount"><nav class="openvibe-navbar" aria-label="Site" data-ov-server-nav="true" style="box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:0 16px;min-height:52px;font:500 14px/1.4 system-ui,sans-serif">${brand}${own}</nav></div>`;
}

const NETWORK = 'https://openvibe.network';
const SERVICE_RE = /^[a-z][a-z0-9-]{1,39}$/;
const svc = (s) => (SERVICE_RE.test(String(s || '')) ? String(s) : '');

function shipped({ service, updates = '/updates', title = null, limit = 5 } = {}) {
    const id = svc(service);
    const n = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 20);
    // 4.410.0: no "latest" card above the list (the owner, 12-12: "small and awkward pos"): the list's first row is the
    // same change, and the footer shows it too.
    return `<section class="ov-shipped-home" aria-label="What shipped">`
        + `<div data-ov-shipped="list" data-service="${esc(id)}" data-limit="${n}" data-more="${esc(updates)}"${title ? ` data-title="${esc(title)}"` : ''} hidden></div>`
        + `<noscript><p><a href="${esc(updates)}">What shipped recently</a></p></noscript>`
        + `</section>`;
}

function updatesBody({ service, siteName = null, base = NETWORK } = {}) {
    const id = svc(service);
    const name = siteName || (id ? `OpenVibe.${id.charAt(0).toUpperCase()}${id.slice(1)}` : 'OpenVibe');
    const network = `${String(base).replace(/\/+$/, '')}/updates${id ? `?site=${encodeURIComponent(id)}` : ''}`;
    return `<section class="ov-updates">`
        + `<h1>What shipped on ${esc(name)}</h1>`
        + `<p class="ov-updates-lede">Every change deployed to ${esc(name)}, newest first. Each line is a commit from the OpenVibers repositories, linked to the change itself; batches become <a href="https://openvibe.blog/@openvibe">Patch notes on openvibe.blog</a>. Switch to <a href="${esc(String(base).replace(/\/+$/, ''))}/updates">the whole network</a>.</p>`
        + `<div data-ov-shipped="log" data-service="${esc(id)}" data-limit="50"><noscript><p>The update log needs JavaScript here; <a href="${esc(network)}">the same log on openvibe.network</a> works without it.</p></noscript></div>`
        + `</section>`;
}

// shipped.js by its content hash (4.138.0), so an updates page never runs a copy an edge kept from before a release.
let _shippedRev = null;
function shippedRev() {
    if (_shippedRev === null) {
        try { _shippedRev = require('./assets').hashAsset(require('fs').readFileSync(require('path').join(__dirname, 'shipped.js'))); } catch { _shippedRev = ''; }
    }
    return _shippedRev;
}
function shippedScript({ base = NETWORK, host = null } = {}) {
    const v = shippedRev();
    let local = false;
    if (host) {
        try { local = ovIsLocalPage({ location: new URL('http://' + host) }); } catch { /* no named request host */ }
    }
    const prefix = local && base === NETWORK ? '' : String(base).replace(/\/+$/, '');
    return `<script src="${esc(prefix)}/shared/shipped.js${v ? `?v=${v}` : ''}" defer></script>`;
}

module.exports = { footer: (cfg) => footerModule.ssr(cfg), noscriptNav, serverNav, shipped, updatesBody, shippedScript, preloadTags, NAMES };
