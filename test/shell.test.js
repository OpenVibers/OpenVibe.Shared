'use strict';
// openvibe-shared/shell composes a whole page. These are the invariants a consumed shell must keep:
// the SEO head is present, the theme-loader runs before every other script, the runtime scripts are
// deferred and in order, the runtime boot is parseable JSON with `<` escaped, interpolated values are
// escaped, the page summary appears only when asked for, and the no-JS nav + shared footer are there.
const assert = require('node:assert/strict');
const shell = require('openvibe-shared/shell');
const fs = require('fs');
const path = require('path');

// ── A whole document, in order ────────────────────────────────────────────────────────────────────
const html = shell.page({
    name: 'example',
    title: 'Example <site>',
    siteName: 'Example',
    description: 'A <b>description</b>',
    canonical: 'https://example.com/',
    lang: 'en-GB',
    body: '<main id="hero">Hello</main>',
});
assert.ok(html.startsWith('<!doctype html>\n<html lang="en-GB">'), 'doctype and <html lang>');
assert.ok(html.trimEnd().endsWith('</html>'), 'document closes');
assert.match(html, /<title>Example &lt;site&gt;<\/title>/, 'title escaped');
assert.match(html, /<meta name="description" content="A &lt;b&gt;description&lt;\/b&gt;">/, 'description escaped');
assert.match(html, /<link rel="canonical" href="https:\/\/example\.com\/">/, 'canonical present');
assert.match(html, /<meta property="og:title" content="Example &lt;site&gt;">/, 'og:title present and escaped');
assert.match(html, /<div id="navbar-mount"><nav class="openvibe-navbar" aria-label="Site"/, 'server nav present in the client mount');
assert.match(html, /<footer id="ov-footer"/, 'shared footer present');
assert.ok(html.includes('<main id="hero">Hello</main>'), 'body kept verbatim');
assert.ok(html.includes('<script src="/shared/theme-loader.js?v='), 'theme-loader via serve.url');
// The deferred navbar lands in a mount that already holds its height.
assert.ok(html.includes(':where(#navbar-mount){min-height:52px}'), 'navbar mount reserved');
assert.ok(html.includes('<style>body{margin:0}'), 'no browser margin around the body');
// A page with no stylesheet of its own reads in the network's type, not the browser's serif (4.84.0), and at zero
// specificity, so a site's own body rule always wins.
assert.ok(html.includes(":where(body){font-family:var(--ov-font,'Inter',"), 'the base font, at zero specificity');
assert.ok(html.indexOf(':where(#navbar-mount){min-height:52px}') < html.indexOf('</head>'), 'in the head, before the first paint');
assert.ok(html.indexOf('<link rel="preload" as="style" href="/shared/navbar.css?v=') > 0, 'frame styles are preloaded');

// ── Script order: the look before first paint (12-29: no 14 KB script waited on), then the runtime, deferred ─────────
const scripts = shell.scripts({ name: 'example' });
assert.ok(!scripts.includes('<!doctype'), 'scripts() is the head block only');
const order = ['theme-season.css', 'theme-loader.css', 'theme-first.js', 'theme-loader.js', 'web-runtime.js', 'navbar.js', 'footer.js'].map((f) => html.indexOf(f));
assert.ok(order.every((i) => i > 0), 'every runtime script is present');
assert.deepEqual([...order].sort((a, b) => a - b), order, 'the season sheet, the display styles, theme-first, theme-loader, web-runtime, navbar, footer');
assert.ok(order.every((i) => i < html.indexOf('</head>')), 'all in <head>');
assert.match(html, /<link rel="stylesheet" href="\/shared\/theme-season\.css\?v=[0-9a-f]{12}">/, "today's season, by the hash of today's answer");
assert.match(html, /<link rel="stylesheet" id="ov-display-css" href="\/shared\/theme-loader\.css\?v=[0-9a-f]{12}">/, 'the display styles, under the id theme-loader.js and theme-first.js look for');
assert.match(html, /<script src="\/shared\/theme-first\.js\?v=[0-9a-f]{12}"><\/script>/, 'theme-first is eager (before first paint), from a file');
assert.ok(scripts.startsWith(shell.firstPaint()), 'scripts() starts with the same block');
const themeTag = html.match(/<script src="[^"]*theme-loader[^"]*"[^>]*><\/script>/)[0];
assert.ok(/ defer/.test(themeTag), 'theme-loader waits for the page, the first paint does not wait for it');
for (const f of ['web-runtime.js', 'navbar.js', 'footer.js']) {
    assert.match(html, new RegExp(`<script src="[^"]*${f.replace('.', '\\.')}[^"]*" defer><\\/script>`), `${f} is deferred`);
}

// ── The runtime boot is JSON, parseable, and can never close the <script> ─────────────────────────
const bootSrc = shell.page({
    name: 'example',
    features: { chat: { scripts: ['/js/chat.js'] } },
    routes: [{ path: '^/chat', features: ['chat'] }],
    versions: { '/js/chat.js': 'abc123' },
});
const m = bootSrc.match(/OVWebRuntime\.create\((\{.*?\})\)\.boot\(\);/);
assert.ok(m, 'the create(...).boot() call is present');
assert.deepEqual(JSON.parse(m[1]), {
    features: { chat: { scripts: ['/js/chat.js'] } },
    routes: [{ path: '^/chat', features: ['chat'] }],
    versions: { '/js/chat.js': 'abc123' },
});
assert.match(bootSrc, /OpenVibeNavbar\.init\(\{"service":"example"\}\);/, 'navbar init carries the service');
// The footer it renders is started too, unless the site started it (Video and five more never did: 2026-11-02).
assert.match(bootSrc, /setTimeout\(function \(\) \{ var f = document\.getElementById\('ov-footer'\); if \(window\.OpenVibeFooter && f && !f\.hasAttribute\('data-ovf-live'\)\) OpenVibeFooter\.init\(\{"service":"example","variant":"compact"\}\); \}, 0\);/, 'the page starts its footer after the site\'s own scripts');
const withFooter = shell.scripts({ name: 'v', footer: { service: 'media-hub', variant: 'full', brandName: 'OpenVibe.Video' } });
assert.ok(withFooter.includes('OpenVibeFooter.init({"service":"media-hub","variant":"full","brandName":"OpenVibe.Video"})'), 'with the page\'s own footer config');
const footerSrc = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
assert.ok(/_mounted = el;\s*\/\/[^\n]*\n\s*try \{ el\.setAttribute\('data-ovf-live', ''\); \}/.test(footerSrc), 'a started footer says so');
assert.ok(require('../footer-server').CSS.includes('.ovf-compact-links{justify-content:center}'), 'the compact row centres its links under the brand');
const evil = shell.page({ name: 'x', features: { a: '</script><script>alert(1)</script>' } });
assert.ok(!evil.includes('</script><script>alert(1)'), 'a feature name cannot break out of the boot script');
assert.ok(evil.includes('\\u003c/script>'), 'the boot escapes <');

// ── Body attributes are escaped ───────────────────────────────────────────────────────────────────
const attrs = shell.page({ name: 'x', bodyClass: 'a" onload="b', bodyAttributes: { 'data-x': '" y="', hidden: true, skip: null } });
assert.ok(attrs.includes('<body class="a&quot; onload=&quot;b" data-x="&quot; y=&quot;" hidden data-ovf-floor>'), 'body attributes escaped, bare flag kept, null dropped');

// Server navigation uses the exact configured links sent to OpenVibeNavbar.init, in the mount
// that the client replaces atomically after hydration.
{
    const links = [{ label: 'Places', href: '/places' }, { label: 'Elsewhere', href: 'https://openvibe.live/' }];
    const rendered = shell.page({ name: 'example', navbar: { service: 'example', links }, body: '' });
    assert.ok(rendered.includes('<a data-ov-nav-link="true" href="/places" style="color:inherit;text-decoration:none">Places</a>'), 'server emits configured local links');
    assert.ok(rendered.includes('<a data-ov-nav-link="true" href="https://openvibe.live/" style="color:inherit;text-decoration:none">Elsewhere</a>'), 'server emits configured cross-site links');
    assert.match(rendered, /OpenVibeNavbar\.init\(\{"service":"example","links":\[\{"label":"Places","href":"\/places"\}/, 'client receives same configured list');
    assert.equal((rendered.match(/aria-label="Site"/g) || []).length, 1, 'one navigation landmark before hydration');
}
{
    const defaults = require('../navbar')._defaults.linksFor('tools');
    const rendered = shell.page({ name: 'OpenVibe.Tools', navbar: { service: 'tools' }, body: '' });
    for (const link of defaults) assert.ok(rendered.includes(`<a data-ov-nav-link="true" href="${link.href}" style="color:inherit;text-decoration:none">${link.label}</a>`), `server uses the navbar default ${link.label}`);
    assert.equal((rendered.match(/aria-label="Site"/g) || []).length, 1, 'one default navigation landmark');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8'), /mount\.replaceChildren\(nav\)/, 'hydration atomically replaces the server nav');
}

// ── The AI page summary is present only when given, and its JSON-LD comes with it ────────────────
assert.ok(!shell.page({ name: 'x' }).includes('"@type":"WebPage"'), 'no WebPage JSON-LD without a summary');
const withSummary = shell.page({ name: 'x', title: 'X', summary: 'One line', facts: [['Sites', 12]], url: 'https://example.com/' });
assert.match(withSummary, /<meta name="ai-summary" content="One line">/, 'ai-summary meta');
assert.match(withSummary, /"@type":"WebPage"/, 'WebPage JSON-LD with the summary');
assert.match(withSummary, /<noscript><section data-ai-summary>/, 'noscript summary in the body');
assert.ok(withSummary.indexOf('</head>') < withSummary.indexOf('<noscript><section data-ai-summary>'), 'summary body sits after </head>');

// 4.43.0: the page says which site it is, for theme-loader's per-site theme.
{
    const shellLib = require('../shell');
    assert.match(shellLib.page({ name: 'OpenVibe.Bot', service: 'bot', body: '' }), /<html lang="en" data-ov-service="bot">/);
    assert.match(shellLib.page({ name: 'X', navbar: { service: 'games' }, body: '' }), /data-ov-service="games"/);
    assert.doesNotMatch(shellLib.page({ name: 'OpenVibe.Design', body: '' }), /data-ov-service/, 'a display name is not an id');
}
// ── The tab icon (4.157.0): the service's mark unless the page brings its own; `favicon: false` opts out ──
{
    const withIcon = shell.page({ name: 'OpenVibe.Email', service: 'mail', body: '' });
    const icons = withIcon.match(/<link rel="icon"[^>]*>/g) || [];
    assert.equal(icons.length, 1, 'one tab icon');
    assert.match(icons[0], /type="image\/svg\+xml" data-ov-icon="[a-z0-9-]+" href="\/shared\/favicon\/[a-z0-9-]+\.svg\?v=[0-9a-f]+"/, "the mark at a served address a crawler can fetch (4.379.0)");
    assert.ok(!/['"<>]/.test(icons[0].slice(icons[0].indexOf('href="') + 6, -2)), 'the data URI is fully encoded');
    assert.ok(withIcon.indexOf(icons[0]) < withIcon.indexOf('</head>'), 'in the head');
    const own = shell.page({ name: 'X', service: 'mail', head: '<link rel="icon" href="/icon.svg">', body: '' });
    assert.equal((own.match(/rel="icon"/g) || []).length, 1, 'a page with its own icon keeps only that one');
    assert.doesNotMatch(shell.page({ name: 'X', service: 'mail', favicon: false, body: '' }), /rel="icon"/, 'favicon: false opts out');
    assert.match(shell.page({ name: 'Plain', body: '' }), /data-ov-icon="network"/, 'no service: the network mark');
}
{
    // One bar mount per page: the server's bar goes into the page's own mount where it has one (4.190.0).
    const count = (html) => (html.match(/id="navbar-mount"/g) || []).length;
    const plain = shell.page({ name: 'X', service: 'mail', body: '<main>Hi</main>' });
    assert.equal(count(plain), 1, 'a page with no mount of its own gets one');
    const own = shell.page({ name: 'X', service: 'mail', body: '<div id="navbar-mount"></div>\n<main>Hi</main>' });
    assert.equal(count(own), 1, 'a page with its own mount keeps one, not two (the second was an empty 52 px box)');
    assert.match(own, /<div id="navbar-mount"><nav class="openvibe-navbar"[^>]*data-ov-server-nav="true"[\s\S]*<\/nav><\/div>\n<main>Hi<\/main>/, 'and the server\'s bar is in it, where the page put it');
    const classed = shell.page({ name: 'X', service: 'mail', body: '<div id="navbar-mount" class="top"></div><main>Hi</main>' });
    assert.equal(count(classed), 1, 'a mount with attributes is the same mount');
    const price = shell.page({ name: 'X', navbar: { service: 'mail', links: [{ label: 'Costs $1 $& more', href: '/a' }] }, body: '<div id="navbar-mount"></div>' });
    assert.ok(price.includes('Costs $1 $&amp; more') && (price.match(/id="navbar-mount"/g) || []).length === 1, 'a dollar sign in a link is written as it is');
}
console.log('shell: all checks passed');
