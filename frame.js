'use strict';
// openvibe-shared/frame — the OpenVibe Frame (the navbar, footer and "shipped" views every OpenVibe site sits
// in): the parts that can be baked into HTML on the server. (Formerly openvibe-shared/chrome-ssr; the alias was removed in 2.0.0.)
//   footer(cfg)        the full shared footer (HTML + CSS); the browser's footer.js renders into the same element
//   noscriptNav(site)  a plain navigation bar inside <noscript>: the JavaScript navbar cannot exist without
//                      scripts, so visitors who block them (and text browsers) still get the brand and the network
//   shipped(opts)      a home page's "shipped" block: the recent changes (4.410.0: no pill above them; the footer has it),
//                      drawn on the server from the newest changelog answer (shipped-ssr) and redrawn by shipped.js;
//                      without either, a link to the update log
//   updatesBody(opts)  the body of a site's /updates page: the log by day in the HTML the server sends, which
//                      shipped.js replaces with the full log (filters, "Load more") when it runs
//   shippedScript()    the <script> tag for shipped.js (the footer loads it lazily too; a page that shows the
//                      log should load it itself)
//   preloadTags()      stylesheet preloads for the Frame, using the same URLs as the browser loaders
//   NAMES              the Frame's one name on every layer, and the old names kept only as listed compatibility aliases
const footerModule = require('./footer-server');
const navbarModule = require('./navbar');
const glyphs = require('./glyphs');
const mark = require('./mark');
const brands = require('./brands');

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
const FRAME_CSS_REV = { 'navbar.css': '87f9eef2aa83', 'ov-mark.css': 'f241bdaf828e', 'ov-glyphs.css': 'a9de4fdc9431', 'bottom.css': '3f34bff93cec', 'appbar.css': '72d258902aba' };

function preloadTags({ base = '/shared' } = {}) {
    const dir = esc(String(base).replace(/\/+$/, ''));
    return `<link rel="preload" as="font" type="font/woff2" crossorigin href="${dir}/ov-brand.woff2?v=3b4e6a8a5878">\n` + Object.entries(FRAME_CSS_REV)
        .map(([file, rev]) => `<link rel="preload" as="style" href="${dir}/${file}?v=${rev}" data-ov-frame-css="${file}">`)
        .join('\n');
}

function noscriptNav({ name, home = '/', links = [] } = {}) {
    const own = links.map(l => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join('');
    const net = SITES.filter(([n]) => !String(name || '').endsWith('.' + n)).map(([n, u]) => `<a href="${u}">${n}</a>`).join('');
    return `<noscript><nav aria-label="Site" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:12px 20px;border-bottom:1px solid rgba(255,255,255,.1);font:500 14px/1.4 system-ui,sans-serif"><a href="${esc(home)}" style="font-weight:700;color:inherit;text-decoration:none">${esc(name || 'OpenVibe')}</a>${own}<span style="flex:1"></span>${net}</nav></noscript>`;
}

/** Draw a glyph in the response, without waiting for the browser icon loader. */
function icon(name, { size = 24, title = '' } = {}) {
    const key = glyphs.path(name) ? name : glyphs.fromFa(name) || 'circle';
    return glyphs.svg(key, { size, title });
}

/** Upgrade the icon placeholders in server-authored HTML before it leaves the server. */
function inlineIcons(html) {
    let markId = 0;
    return String(html || '')
        // data-ov-drawn names what was drawn, so ov-glyphs.js keeps this drawing only while the element still asks for it.
        .replace(/<i\b([^>]*\bdata-ov-icon="([a-z0-9-]+)"[^>]*)><\/i>/g, (_all, attrs, name) => `<i ${attrs} data-ov-drawn="icon:${name}">${icon(name)}</i>`)
        .replace(/<i\b([^>]*\bclass="[^"]*\bfa-[a-z0-9-]+[^"]*"[^>]*)><\/i>/gi, (all, attrs) => {
            const names = /\bfa-[a-z0-9-]+\b/g;
            const name = [...attrs.matchAll(names)].map(x => x[0]).find(x => glyphs.fromFa(x));
            // The server draws no data-fa-transform: an icon that carries one is left for ov-glyphs.js to draw.
            return name && !/\bdata-fa-transform=(?:"[^"]+"|'[^']+')/.test(attrs) ? `<i ${attrs} data-ov-drawn="fa:${name.slice(3)}">${icon(name)}</i>` : all;
        })
        .replace(/<i\b([^>]*\bdata-ov-brand="([a-z0-9-]+)"[^>]*)><\/i>/gi, (all, attrs, name) => {
            const drawn = brands.svg(name);
            return drawn ? `<i ${attrs} data-ov-drawn="brand:${name}">${drawn}</i>` : all;
        })
        .replace(/<span\b([^>]*\bclass="[^"]*\bov-mark\b[^"]*"[^>]*)><\/span>/gi, (all, attrs) => {
            if (/\bdata-static=(?:"1"|'1')/.test(attrs)) return all;
            const wide = /\bdata-wide\b/.test(attrs);
            const size = Number(/\bdata-size="(\d+)"/.exec(attrs)?.[1] || 42);
            return `<span ${attrs} data-ov="server">${mark.svg({ wide, size, id: `ovm-first-${markId++}` })}</span>`;
        });
}

// The geometry visible before navbar.css arrives. Theme variables are already set by the inline theme boot.
const SERVER_NAV_CSS = `<style data-ov-first-nav>@font-face{font-family:'OV Brand';src:url('/shared/ov-brand.woff2?v=3b4e6a8a5878') format('woff2');font-weight:700 900;font-display:swap}
.ovnav-skip{position:fixed;left:8px;top:8px;z-index:2147483646;transform:translateY(calc(-100% - 16px));opacity:0;pointer-events:none}.ovnav-skip:focus-visible{transform:none;opacity:1;pointer-events:auto}
#navbar-mount{position:sticky;top:0;z-index:10000}.openvibe-navbar[data-ov-hydrate]{box-sizing:border-box;position:sticky;top:0;z-index:10000;height:52px;display:flex;align-items:center;gap:6px;padding:0 clamp(8px,1.6vw,16px);overflow-x:clip;background:var(--bg-secondary,#252530);border-bottom:1px solid var(--border,#333340);color:var(--text-primary,#e0e0e0);font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;--ovn-tld:var(--accent-light,var(--accent,#60a5fa));--ovn-core:var(--text-secondary,#a8b3c4)}
.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-brand{display:flex;align-items:center;gap:6px;padding:2px;border-radius:12px;min-width:0;flex:none}.openvibe-navbar[data-ov-hydrate] .ovnav-brand{all:unset;position:relative;box-sizing:border-box;display:inline-flex;align-items:center;gap:10px;height:44px;padding:0 12px 0 4px;border-radius:12px;cursor:pointer;color:inherit}.openvibe-navbar[data-ov-hydrate] .flame{display:inline-grid;place-items:center;width:44px;min-width:44px;height:44px;line-height:0}.openvibe-navbar[data-ov-hydrate] .name{font:800 19px 'OV Brand',Nunito,Inter,sans-serif;letter-spacing:-.25px;white-space:nowrap}.openvibe-navbar[data-ov-hydrate] .name .b-core{color:var(--text-primary,#e6edf7)}.openvibe-navbar[data-ov-hydrate] .name .b-tld{color:var(--ovn-tld)}.openvibe-navbar[data-ov-hydrate] .name .b-dot{color:var(--accent,#3b82f6);opacity:.5}.openvibe-navbar[data-ov-hydrate] .ov-mark{display:inline-grid;place-items:center;width:42px;aspect-ratio:94/57;line-height:0}.openvibe-navbar[data-ov-hydrate] .ov-mark svg{max-width:100%;max-height:100%}
.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links{display:flex;align-items:center;gap:2px;margin-left:2px}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links>*{flex:none;white-space:nowrap}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links>.ovnav-mi{display:contents}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links a{box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 13px;border-radius:12px;font-size:14.5px;font-weight:600;line-height:1;color:var(--text-secondary,#b0b0b8);text-decoration:none}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links a.active{background:color-mix(in srgb,var(--accent,#3b82f6) 14%,transparent);color:var(--accent-light,#60a5fa)}.openvibe-navbar[data-ov-hydrate] .icon{display:inline-grid;place-items:center;width:20px;height:20px}.openvibe-navbar[data-ov-hydrate] .icon svg{width:20px;height:20px}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-spacer{flex:1}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-right{display:flex;align-items:center;gap:6px;flex:none}.openvibe-navbar[data-ov-hydrate]:has(.ovnav-burger) .ovnav-search{display:none}.openvibe-navbar[data-ov-hydrate] .ovnav-orb.ovnav-burger{all:unset;position:relative;box-sizing:border-box;display:inline-grid;place-items:center;width:34px;height:34px;border-radius:11px;cursor:pointer;color:var(--text-secondary,#a8b3c4)}:where(.openvibe-navbar[data-ov-hydrate]) :is(.ovnav-drawer,.ovnav-dd-menu){display:none}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-avatar{width:44px;height:44px;object-fit:cover;border-radius:50%;border:2px solid var(--border,#333340)}.openvibe-navbar[data-ov-hydrate] .ovnav-avatar-wrap{position:relative;display:inline-flex}.openvibe-navbar[data-ov-hydrate] .ovnav-avatar-count[hidden]{display:none}
.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-avatar{box-sizing:border-box}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-login{box-sizing:border-box;display:inline-grid;place-items:center;flex:none;width:44px;height:44px;border-radius:50%;background:var(--accent-strong,#1d4ed8);color:var(--on-accent-strong,#fff);text-decoration:none}.openvibe-navbar[data-ov-hydrate] .ovsi{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
@media(max-width:860px){.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-links,.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-spacer{display:none}.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-right{margin-left:auto}}@media(max-width:400px){.openvibe-navbar[data-ov-hydrate] .openvibe-navbar-right{gap:1px}.openvibe-navbar[data-ov-hydrate] .ovnav-orb.ovnav-burger{width:44px;height:44px}}</style>`;

function finishedNav({ name, service, home = '/', links, navbar = {}, url, base = '/shared' } = {}) {
    let serverUrl = url;
    try { serverUrl = new URL(url || home, 'https://openvibe.network').href; } catch { serverUrl = 'https://openvibe.network/'; }
    const target = new URL(serverUrl);
    const printed = navbarModule.serverHTML({ ...navbar, service: service || navbar.service || name,
        brandName: navbar.brandName || name, links: links || navbar.links,
        serverHost: target.hostname, serverPath: target.pathname, serverUrl });
    // Without JavaScript the printed bar is hidden and this list is the way round: the same links the bar was given,
    // a dropdown's places too.
    const source = Array.isArray(links) ? links : Array.isArray(navbar.links) ? navbar.links
        : navbarModule._defaults.linksFor(service || navbar.service);
    const cleanBase = String(base || '/shared').replace(/\/+$/, '');
    const navCss = cleanBase === '/shared' ? SERVER_NAV_CSS : SERVER_NAV_CSS.replace("url('/shared/ov-brand.woff2", `url('${cleanBase}/ov-brand.woff2`);
    return `${navCss}<div id="navbar-mount">${inlineIcons(printed)}<noscript><style>.openvibe-navbar[data-ov-hydrate]{display:none}</style></noscript>${noscriptNav({ name: name || navbar.brandName, home, links: reachable(source) })}</div>`;
}

// Hand-written pages may have the same printed footer as shell.page, but not
// always in the document flow. When the site asks (footerFloor: true), mark only
// a direct body footer with its printed stylesheet beside it. Parsing the
// structure, not matching a string in an article or script, also leaves
// nested/JS-only mounts with their legacy floor.
function footerFloorDocument(html) {
    if (!html.includes('id="ovf-css"')) return html;
    const document = require('htmlparser2').parseDocument(html, { withStartIndices: true });
    const body = document.children.find(n => n.name === 'html')?.children.find(n => n.name === 'body');
    if (!body || Object.hasOwn(body.attribs, 'data-ovf-floor')) return html;
    const children = body.children.filter(n => n.type === 'tag');
    if (!children.some((n, i) => n.name === 'footer' && (n.attribs.class || '').split(/\s+/).includes('ovf')
        && i > 0 && children[i - 1].name === 'link' && children[i - 1].attribs.id === 'ovf-css')) return html;
    return html.slice(0, body.startIndex + 5) + ' data-ovf-floor' + html.slice(body.startIndex + 5);
}

/** Bring a hand-written document onto the same server bar as shell.page. */
function finishDocument(html, options) {
    const source = String(html || '');
    const mount = /<div id="navbar-mount">(?:<nav\b[^>]*>[\s\S]*?<\/nav>)?<\/div>/;
    if (!mount.test(source)) throw new Error('finishDocument requires one navbar-mount');
    const preloaded = source.includes('data-ov-frame-css=') ? source : source.replace(/<\/head>/i, `${preloadTags()}\n</head>`);
    const replaced = preloaded.replace(mount, finishedNav(options));
    const drawn = inlineIcons(replaced);
    return options && options.footerFloor === true ? footerFloorDocument(drawn) : drawn;
}

// 4.480.0: a dropdown's places are links too (OpenVibe.Video's Studio holds Record, Your videos and Playlists): the bar
// without JavaScript lists every one, once.
function reachable(source) {
    const flat = source.flatMap(l => (l && Array.isArray(l.children) ? [l, ...l.children] : [l]));
    return flat.filter((l, i) => l && (l.href || l.url) && (l.label || l.name)
        && flat.findIndex(x => x && (x.href || x.url) === (l.href || l.url) && (x.label || x.name) === (l.label || l.name)) === i)
        .map(l => ({ href: l.href || l.url, label: l.label || l.name }));
}

// Legacy rendering stays available while sites opt into the finished first paint.
function serverNav({ name, service, home = '/', links } = {}) {
    const source = Array.isArray(links) ? links : navbarModule._defaults.linksFor(service);
    // 12-29 (review of #1413): the links take the bar's own foreground, never the browser's link blue (1.6:1 on its ground).
    const own = reachable(source).map(l => `<a data-ov-nav-link="true" href="${esc(l.href)}" style="color:inherit;text-decoration:none">${esc(l.label)}</a>`).join('');
    const brand = `<a href="${esc(home)}" style="flex:none;font-weight:700;color:inherit;text-decoration:none">${esc(name || 'OpenVibe')}</a>`;
    // 12-29 (Network's home at 390 px): the links that do not fit scroll inside the bar, never widen the page. A page
    // wider than its screen is drawn zoomed out on a phone until navbar.js takes over, and the fold read the wrong width.
    // Inline, so it holds on a page without FRAME_CRITICAL_CSS too. As tall as navbar.js's bar (52 px and its 1 px line,
    // with no scrollbar at any width), on the same ground, so nothing below moves when it takes over. Its ground and its
    // foreground are one pair: the theme's tokens, or navbar.css's dark fallbacks together (11.5:1), never a dark ground
    // under the page's own black text (1.4:1 on a page without tokens).
    return `<div id="navbar-mount"><nav class="openvibe-navbar" aria-label="Site" data-ov-server-nav="true" style="box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:0 16px;min-height:53px;max-width:100%;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;white-space:nowrap;color:var(--text-primary,#e0e0e0);background:var(--bg-secondary,#252530);border-bottom:1px solid var(--border,#333340);font:500 14px/1.4 system-ui,sans-serif">${brand}${own}</nav></div>`;
}

const NETWORK = 'https://openvibe.network';
const SERVICE_RE = /^[a-z][a-z0-9-]{1,39}$/;
const svc = (s) => (SERVICE_RE.test(String(s || '')) ? String(s) : '');

function shipped({ service, updates = '/updates', title = null, limit = 5, items, base = NETWORK, now, fold = true } = {}) {
    const id = svc(service);
    const n = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 20);
    // 12-27 (the owner: nothing only in scripts): the rows shipped.js draws are printed here too, from the newest
    // changelog answer this process has (shipped-ssr keeps it fresh in the background; a page never waits for it).
    // `items` is a caller's own answer ({ entries, latest_post }); `items: null` leaves the list to the script alone.
    const ssr = require('./shipped-ssr');
    const data = items === undefined ? ssr.snapshot(id, { base }) : items;
    const rows = data ? ssr.listHtml(data, { limit: n, more: updates, title: title || '', showSite: !id, ...(now != null ? { now } : {}) }) : '';
    // 4.410.0: no "latest" card above the list (the owner, 12-12: "small and awkward pos"): the list's first row is the
    // same change, and the footer shows it too.
    // The rows' stylesheet goes before the box, not in it: shipped.js empties the box when it redraws the list and uses
    // this link (by id) instead of adding its own.
    // 12-29: a block of the shared fold (docs/fold.md) inside a page's fold root, drawn when somebody comes near it (on
    // Quest's home it cost a slow phone as much again as the footer). Inside a page's own block it is part of that one;
    // outside a root, or with fold: false, nothing is folded.
    return `<section class="ov-shipped-home" aria-label="What shipped"${rows && fold !== false ? ' data-ov-fold="ov-shipped"' : ''}>`
        + (rows ? ssr.styleHtml(shippedCssRev()) : '')
        + `<div data-ov-shipped="list" data-service="${esc(id)}" data-limit="${n}" data-more="${esc(updates)}"${title ? ` data-title="${esc(title)}"` : ''}${rows ? '' : ' hidden'}>${rows}</div>`
        + (rows ? '' : `<noscript><p><a href="${esc(updates)}">What shipped recently</a></p></noscript>`)
        + `</section>`;
}

function updatesBody({ service, siteName = null, base = NETWORK, items } = {}) {
    const id = svc(service);
    const name = siteName || (id ? `OpenVibe.${id.charAt(0).toUpperCase()}${id.slice(1)}` : 'OpenVibe');
    const network = `${String(base).replace(/\/+$/, '')}/updates${id ? `?site=${encodeURIComponent(id)}` : ''}`;
    // 12-27 (the owner: nothing only in scripts): the log is in the HTML the server sends, from the newest changelog
    // answer this process has (shipped-ssr); shipped.js replaces it with the full log (filters, "Load more") when it
    // runs. `items` is a caller's own answer; `items: null` leaves the log to the script alone.
    const ssr = require('./shipped-ssr');
    const data = items === undefined ? ssr.snapshot(id, { base }) : items;
    const log = data ? ssr.logHtml(data, { showSite: !id }) : '';
    return `<section class="ov-updates">`
        + `<h1>What shipped on ${esc(name)}</h1>`
        + `<p class="ov-updates-lede">Every change deployed to ${esc(name)}, newest first. Each line is a commit from the OpenVibers repositories, linked to the change itself; batches become <a href="https://openvibe.blog/@openvibe">Patch notes on openvibe.blog</a>. Switch to <a href="${esc(String(base).replace(/\/+$/, ''))}/updates">the whole network</a>.</p>`
        // The printed log and its stylesheet sit before the box, never in it: a caller that cuts the box out (Codes'
        // /updates) keeps whole markup, and shipped.js takes the printed log away once its own has loaded.
        + (log ? ssr.styleHtml(shippedCssRev()) + log : '')
        + `<div data-ov-shipped="log" data-service="${esc(id)}" data-limit="50">${log ? '' : `<noscript><p>The update log needs JavaScript here; <a href="${esc(network)}">the same log on openvibe.network</a> works without it.</p></noscript>`}</div>`
        + `</section>`;
}

// shipped.js by its content hash (4.138.0), so an updates page never runs a copy an edge kept from before a release.
// shipped.css by its content hash, for the server-drawn rows (a reader without scripts gets no stylesheet otherwise).
let _shippedCssRev = null;
function shippedCssRev() {
    if (_shippedCssRev === null) {
        try { _shippedCssRev = require('./assets').hashAsset(require('fs').readFileSync(require('path').join(__dirname, 'shipped.css'))); } catch { _shippedCssRev = ''; }
    }
    return _shippedCssRev;
}
let _shippedRev = null;
function shippedRev() {
    if (_shippedRev === null) {
        try { _shippedRev = require('./assets').hashAsset(require('fs').readFileSync(require('path').join(__dirname, 'shipped.js'))); } catch { _shippedRev = ''; }
    }
    return _shippedRev;
}
function shippedScript({ base = NETWORK } = {}) {
    const v = shippedRev();
    return `<script src="${esc(String(base).replace(/\/+$/, ''))}/shared/shipped.js${v ? `?v=${v}` : ''}" defer></script>`;
}

module.exports = { footer: (cfg) => footerModule.ssr(cfg), noscriptNav, serverNav, finishedNav, finishDocument, icon, inlineIcons, shipped, updatesBody, shippedScript, preloadTags, NAMES };
