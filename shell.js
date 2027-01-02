'use strict';
/**
 * openvibe-shared/shell — compose a whole server-rendered page from the pieces every OpenVibe site
 * already ships: the SEO head (`seo.headTags` / `seo.pageSummary`), the OpenVibe Frame
 * (`frame.noscriptNav`, `frame.footer`), the look before the first paint (`firstPaint`), and the deferred
 * web runtime (`web-runtime.js`, `navbar.js`, `footer.js`) booted from an escaped JSON blob.
 *
 * The shell adds no markup of its own — it is the composition the hand-written `<!doctype html>`
 * layouts repeat, in one place, so a repo's `layout.js` can become a call to it (the T11 sweep).
 *
 *   const shell = require('openvibe-shared/shell');
 *   res.type('html').send(shell.page({
 *       name: 'example', title: 'Example', description: '…', canonical: 'https://example.com/',
 *       summary: 'One line an AI can read',
 *       body: '<main>…</main>',
 *       features: { chat: { scripts: ['/js/chat.js'] } },
 *       routes: [{ path: '^/chat', features: ['chat'] }],
 *   }));
 *
 *   page(o)      the whole document: doctype, <head>, <body>.
 *   scripts(o)   just the <head> block (the look before first paint, theme-loader and the deferred runtime, the
 *                boot JSON and the inline boot call).
 *   firstPaint() the look before first paint alone: theme-season.css, the display styles and theme-first.js.
 *
 * Every value that reaches markup is escaped: `seo` escapes the head, this module escapes `lang` and
 * the body attributes, and the runtime boot is `JSON.stringify(…).replace(/</g, '\\u003c')` so a
 * feature name can never close the <script> and break out.
 */
const seo = require('./seo');
const frame = require('./frame');
const serve = require('./serve');
const social = require('./social');
const appIcons = require('./app-icons');

const esc = seo.esc;

/** JSON that is safe inside a <script>: `<` is escaped so nothing can close the element. */
function json(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c');
}

function navbarOptions(o, name) {
    const navbar = { service: name, ...(o.navbar || {}) };
    if (navbar.links === undefined && Array.isArray(o.navLinks)) navbar.links = o.navLinks;
    return navbar;
}

/** HTML attributes from an object; `true` is a bare attribute, null/false/undefined are dropped. */
function attrs(map) {
    return Object.entries(map || {})
        .filter(([, v]) => v != null && v !== false)
        .map(([k, v]) => (v === true ? ` ${esc(k)}` : ` ${esc(k)}="${esc(v)}"`))
        .join('');
}

/**
 * The look before the first paint, without a 14 KB script the page waits on (12-29): today's season or default in the
 * first stylesheet (theme-season.css), the display styles, and theme-first.js for a person's own look (docs/first-paint.md).
 */
function firstPaint() {
    return [
        `<link rel="stylesheet" href="${esc(serve.url('theme-season.css'))}">`,
        `<link rel="stylesheet" id="ov-display-css" href="${esc(serve.url('theme-loader.css'))}">`,
        `<script src="${esc(serve.url('theme-first.js'))}"></script>`,
    ].join('\n');
}

/**
 * The page's scripts, in order: the look before the first paint (firstPaint), then `theme-loader.js`, `web-runtime.js`,
 * `navbar.js` and `footer.js` deferred via `serve.url`, then one inline script that waits for DOMContentLoaded, hands the escaped JSON boot to
 * `OVWebRuntime.create(…).boot()` and initialises the navbar.
 *
 * o: name/service, navbar (OpenVibeNavbar.init options, `service` defaults to name),
 *    features, routes, versions (the runtime boot; `routes[].path` is a string, not a RegExp).
 */
function scripts(o = {}) {
    const name = o.name || o.service || 'OpenVibe';
    const navbar = navbarOptions(o, name);
    const footer = o.footer || { service: name, variant: 'compact' };
    const boot = { features: o.features || {}, routes: o.routes || [] };
    if (o.versions) boot.versions = o.versions;
    return [
        firstPaint(),
        // The shared fold (docs/fold.md): what is far below the first screen, the footer on every page first, is drawn when
        // somebody comes near it. After the site's own stylesheets (o.head comes before this block). fold: false leaves it out.
        o.fold === false ? '' : `<script src="${esc(serve.url('ov-fold-first.js'))}"></script>`,
        `<script src="${esc(serve.url('theme-loader.js'))}" defer></script>`,
        `<script src="${esc(serve.url('web-runtime.js'))}" defer></script>`,
        `<script src="${esc(serve.url('navbar.js'))}" defer></script>`,
        `<script src="${esc(serve.url('footer.js'))}" defer></script>`,
        // The footer this page renders (frame.footer) is started here too, a moment after the site's own scripts: a site
        // that starts it itself (OpenVibeFooter.init) keeps its own; one that does not gets its phone folds and its line.
        `<script>window.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init(${json(navbar)}); OVWebRuntime.create(${json(boot)}).boot(); setTimeout(function () { var f = document.getElementById('ov-footer'); if (window.OpenVibeFooter && f && !f.hasAttribute('data-ovf-live')) OpenVibeFooter.init(${json(footer)}); }, 0); });</script>`,
    ].filter(Boolean).join('\n');
}

/**
 * Compose a whole page. Options:
 *   name / service      the site's service name (navbar init, noscript-nav brand, footer default)
 *   lang ('en')         `<html lang>`
 *   title, siteName, description, canonical, image, imageAlt, type, robots, train, keywords, author,
 *   themeColor, twitterSite, locale, titleSuffix, alternates, jsonLd      → `seo.headTags`
 *   summary             a one-line AI summary; when given, `seo.pageSummary`'s head goes in <head>
 *                       and its <noscript> block at the top of <body> (facts/url/updated feed it)
 *   facts, url, updated the `seo.pageSummary` inputs
 *   head                extra <head> markup appended verbatim (already trusted/escaped)
 *   manifest            the installable web app links (manifest + apple-touch-icon) are added when the
 *                       page's service has an icon set; `false` opts out
 *   favicon             the tab icon: the service's OpenVibe mark (openvibe-shared/app-icon favicon) as an inline
 *                       SVG, added unless `head` already has a rel=icon link; `false` opts out (4.157.0)
 *   body                the page's main content (trusted markup — the caller escaped it)
 *   bodyAttributes      attributes for <body>, escaped; bodyClass is shorthand for `class`
 *   footerFloor         true places the printed footer at the window's end before paint (the body becomes a flex
 *                       column); off by default: a site's own body layout and a hidden footer keep the measured floor
 *   navLinks, home      the `frame.noscriptNav` no-JavaScript navigation
 *   footer              `frame.footer` config; defaults to { service: name, variant: 'compact' }
 *   navbar, features, routes, versions   the runtime boot (see `scripts`)
 *                       navbar.faces 'names' is written to <html data-ov-faces> from the first paint (item 124), so CSS and
 *                       a box the server drew (openvibe-shared/faces svg(), data-ov-face="<name>" data-ov-face-drawn) agree
 *                       with the bar before it wakes; without a word nothing is written ('names' is the
 *                       library's default since 4.599.0), 'letters' keeps the letters on that page
 *   fold                false: no ov-fold-first.js in the head, so nothing on the page is folded (docs/fold.md)
 */
// Most sites name their service on the navbar and footer configs rather than on the page itself.
function serviceOf(o) {
    return o.service || (o.navbar && o.navbar.service) || (o.footer && o.footer.service);
}

// The site's id as theme-loader.js reads it from <html data-ov-service>: a short lowercase name (live, chat, bot…), else none.
const siteId = (o) => { const s = String(serviceOf(o) || '').toLowerCase(); return /^[a-z][a-z0-9-]{1,31}$/.test(s) ? s : ''; };

// A page that names no image shares its site's card (openvibe-shared/social), when the site has one and the page
// has a canonical URL to make it absolute against; a page on one of a service's named domains (openvibe.pics) shares
// that domain's card. `image: null` opts out.
function defaultImage(o) {
    if (!o.canonical) return null;
    let host = '';
    try { host = new URL(o.canonical).host; } catch (e) { /* a relative canonical: the service's card */ }
    const domain = social.domainForHost(host);
    if (domain && social.has(domain.id)) return social.url(domain.id);
    const service = serviceOf(o);
    return service ? social.url(service) : null;
}

// The installable web app links: the hashed manifest and the 192px touch icon. `manifest: false` opts out (a site
// that serves its own /manifest.webmanifest), and a page whose `head` already carries a manifest link keeps it.
function manifestLinks(o) {
    if (o.manifest === false) return '';
    const service = serviceOf(o);
    if (!service || !appIcons.has(service)) return '';
    if (typeof o.head === 'string' && /rel=["']?manifest/.test(o.head)) return '';
    const manifest = serve.manifestUrl(service);
    const touch = appIcons.url(service, 192);
    if (!manifest || !touch) return '';
    return `<link rel="manifest" href="${esc(manifest)}">\n<link rel="apple-touch-icon" href="${esc(touch)}">`;
}

// The tab icon (4.157.0): without one the browser asks /favicon.ico, which most sites answer 404, and the tab shows a
// blank page icon (11-09: Computer, Email and Studio, all on this shell). The service's mark, the same tint as its app
// icons; a page whose `head` already has an icon keeps its own.
function faviconLink(o) {
    if (o.favicon === false) return '';
    if (typeof o.head === 'string' && /rel=["']?(?:shortcut )?icon\b/i.test(o.head)) return '';
    const service = siteId(o) || 'network';
    const known = appIcons.site(service);
    const variant = String((known && known.icon) || service).replace(/[^a-z0-9-]/g, '');
    // 4.379.0: the served address, which a search engine can fetch (a data: URL it cannot); theme-loader.js repaints it.
    return `<link rel="icon" type="image/svg+xml" data-ov-icon="${esc(variant)}" href="${esc(require('./app-icon').faviconUrl(variant))}">`;
}

// The shared navbar's script is deferred and mounts into the page's #navbar-mount: the mount holds the bar's 52px from
// the first paint so the page does not drop when it lands (layout shift). The body
// has no browser margin, so the Frame's navbar and footer meet the window's edges on a page with no stylesheet of its own
// (openvibe.events and openvibe.bot showed an 8px frame around the footer). The same page also had no font: its text fell
// back to the browser's Times New Roman (five sites' /updates, 2026-11-01), so the body gets the network's type at zero
// specificity, which any site's own rule beats.
const FRAME_STYLE = `<style>body{margin:0}:where(body){font-family:var(--ov-font,'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif)}${require('./app-icon').FRAME_CRITICAL_CSS}</style>`;

// One bar mount per page (4.190.0). A page whose own body has <div id="navbar-mount"></div> gets the server's bar in
// that place; before, it got a second mount, and the empty one held 52 px under the bar on seventeen sites.
const OWN_MOUNT = /<div id="navbar-mount"(?:\s[^>]*)?>\s*<\/div>/;
function oneMount(nav, body) {
    return OWN_MOUNT.test(body) ? [body.replace(OWN_MOUNT, () => nav)] : [nav, body];
}

function page(o = {}) {
    const name = o.name || o.service || 'OpenVibe';
    const navbar = navbarOptions(o, name);
    const title = o.title || name;
    const summary = o.summary == null ? null
        : seo.pageSummary({ title, summary: o.summary, facts: o.facts, url: o.url || o.canonical, updated: o.updated });
    const tags = (more) => seo.headTags({
        title, siteName: o.siteName || name, description: o.description,
        canonical: o.canonical, image: o.image === undefined ? defaultImage(o) : o.image, imageAlt: o.imageAlt || (o.image === undefined && defaultImage(o) ? o.siteName || name : undefined), type: o.type,
        robots: o.robots, keywords: o.keywords, author: o.author, themeColor: o.themeColor,
        twitterSite: o.twitterSite, locale: o.locale, titleSuffix: o.titleSuffix,
        alternates: o.alternates, jsonLd: o.jsonLd,
        ...(Object.prototype.hasOwnProperty.call(o, 'train') ? { train: o.train } : {}),
        ...more,
    });
    // OpenVibe and the site are named once: in the head when it can name both (a canonical address in the public
    // directory, or the page's own JSON-LD), else by the footer alone, which knows the site by its service.
    const namesBoth = (html) => html.includes(`"${seo.jsonLd.organization()['@id']}"`) && /"@type":"WebSite"/.test(html);
    let head = tags({});
    const inHead = namesBoth(head);
    if (!inHead) head = tags({ siteNodes: false });
    // The printed footer can have its place before the first paint, when the site asks: the page cannot see the
    // site's CSS (a fixed-height app body, a row body, a hidden footer), so every other page keeps the measured floor.
    const bodyAttributes = { ...(o.bodyClass ? { class: o.bodyClass } : {}), ...(o.bodyAttributes || {}) };
    if (o.footerFloor === true && bodyAttributes['data-ovf-floor'] === undefined) bodyAttributes['data-ovf-floor'] = true;
    return [
        '<!doctype html>',
        // data-ov-service: which site this is, so theme-loader.js can ask for the person's theme for this site (4.43.0).
        `<html lang="${esc(o.lang || 'en')}"${siteId(o) ? ` data-ov-service="${siteId(o)}"` : ''}${navbar.faces === 'names' || navbar.faces === 'letters' ? ` data-ov-faces="${navbar.faces}"` : ''}>`,
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        head,
        o.agentLayer && o.canonical ? require('./agent-layer').linkHeaderTags(o.canonical, o.llms).head : '',
        summary ? summary.head : '',
        o.head || '',
        faviconLink(o),
        manifestLinks(o),
        FRAME_STYLE,
        frame.preloadTags(),
        scripts(o),
        '</head>',
        `<body${attrs(bodyAttributes)}>`,
        summary ? summary.body : '',
        ...oneMount(o.firstPaint ? frame.finishedNav({ name, service: navbar.service, home: o.home, links: navbar.links, navbar, url: o.canonical || o.url }) : frame.serverNav({ name, service: navbar.service, home: o.home, links: navbar.links }), o.firstPaint ? frame.inlineIcons(o.body || '') : o.body || ''),
        frame.footer({ ...(o.footer || { service: name, variant: 'compact' }), ...(inHead || /noindex/i.test(String(o.robots || '')) ? { structuredData: false } : {}) }),
        '</body>',
        '</html>',
    ].filter((part) => part !== '').join('\n');
}

module.exports = { page, scripts, firstPaint };
