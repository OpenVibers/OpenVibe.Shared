'use strict';
// ov-terms.js (plan-link-graph-1218 piece 1; the owner, 12-18: "links like this … Connect … actually link to the site
// that it's on, or Mac and Linux installer link to a relevant installer, or Tailscale Funnel or Cloudflare Tunnel would
// link to a wiki article on openvibe"): the linker every site runs over its content.
const assert = require('assert');
const T = require('openvibe-shared/ov-terms');
const { isBrowserFile } = require('../files');
assert.ok(isBrowserFile('ov-terms.js'), 'the standalone DOM linker is served');
assert.ok(!isBrowserFile('ov-terms-server.js'), 'the Node parser adapter is never served');

const terms = [
    { id: 'connect', label: 'OpenVibe Connect', aliases: ['Connect'], url: 'https://connect.openvibe.link/', summary: 'Your computer, on the web, privately', site: 'connect' },
    { id: 'link-install', label: 'the Link installer', aliases: ['Mac and Linux installer', 'Windows installer'], url: 'https://openvibe.link/install', summary: 'Install OpenVibe Link' },
    { id: 'tailscale-funnel', label: 'Tailscale Funnel', url: 'https://openvibe.wiki/glossary/tailscale-funnel', kind: 'concept', sameAs: 'https://www.wikidata.org/wiki/Q0' },
    { id: 'cloudflare-tunnel', label: 'Cloudflare Tunnel', url: 'https://openvibe.wiki/glossary/cloudflare-tunnel', kind: 'concept' },
    { id: 'live', label: 'OpenVibe.Live', aliases: ['OpenVibe Live', 'Live'], url: 'https://openvibe.live/', summary: 'Go live from your browser' },
    { id: 'link', label: 'OpenVibe Link', aliases: ['the Link app'], url: 'https://openvibe.link/', summary: 'Your machines, connected' },
    { id: 'bad', label: 'Bad', url: 'javascript:alert(1)' },
];
const m = T.compile(terms, { version: 'v1' });
assert.strictEqual(m.size, 6, 'a term with an unsafe URL is dropped');
assert.strictEqual(m.version, 'v1');

// The blog post's own paragraph.
const para = '<p>And Connect, the “local network tunneling” in the report, works like Tailscale Funnel or Cloudflare Tunnel: you choose which service to publish. The Mac and Linux installer refuses anything that doesn’t match.</p>';
let r = T.linkHtml(para, { matcher: m, density: 0 });
assert.match(r.html, /And <a class="ov-term" href="https:\/\/connect\.openvibe\.link\/" data-ov-term="connect" data-ov-tip="OpenVibe Connect" data-ov-tip-sub="Your computer, on the web, privately">Connect<\/a>, the/);
assert.match(r.html, /<a class="ov-term" href="https:\/\/openvibe\.wiki\/glossary\/tailscale-funnel"[^>]*>Tailscale Funnel<\/a>/);
assert.match(r.html, /<a class="ov-term" href="https:\/\/openvibe\.wiki\/glossary\/cloudflare-tunnel"[^>]*>Cloudflare Tunnel<\/a>/);
assert.match(r.html, /The <a class="ov-term" href="https:\/\/openvibe\.link\/install"[^>]*>Mac and Linux installer<\/a> refuses/);
assert.deepStrictEqual(r.mentions.map((t) => t.id), ['connect', 'tailscale-funnel', 'cloudflare-tunnel', 'link-install']);
assert.deepStrictEqual(T.jsonLd(r.mentions)[1], { '@type': 'DefinedTerm', name: 'Tailscale Funnel', url: 'https://openvibe.wiki/glossary/tailscale-funnel', sameAs: 'https://www.wikidata.org/wiki/Q0' });

// One-word aliases: their own capitals only, never the first word of a sentence; longer aliases any case.
r = T.linkHtml('<p>Live streams are fun. I connect to it. We stream on Live every night. Try openvibe live too.</p>', { matcher: m, density: 0 });
assert.ok(!/>Live<\/a> streams/.test(r.html), 'a sentence-opening "Live" is a word, not the site');
assert.ok(!/>connect<\/a>/.test(r.html), 'lower-case "connect" is a verb');
assert.match(r.html, /stream on <a class="ov-term" href="https:\/\/openvibe\.live\/"[^>]*>Live<\/a> every/);
assert.ok(!/openvibe live<\/a>/.test(r.html), 'a term links once per section');

// Never inside links, code, headings or quotes; the first mention per section; a new <h2> starts a new section.
r = T.linkHtml('<h2>Connect</h2><blockquote><p>Cloudflare Tunnel is scary</p></blockquote><p>So <a href="/x">Cloudflare Tunnel</a> and <code>Cloudflare Tunnel</code>. Then Cloudflare Tunnel and Cloudflare Tunnel.</p><h2>Next</h2><p>Again Cloudflare Tunnel.</p>',
    { matcher: m, density: 0 });
assert.ok(!/<h2><a/.test(r.html) && /<blockquote><p>Cloudflare Tunnel is scary<\/p><\/blockquote>/.test(r.html), 'headings and quotes stay as written');
assert.match(r.html, /<a href="\/x">Cloudflare Tunnel<\/a> and <code>Cloudflare Tunnel<\/code>\. Then <a class="ov-term"[^>]*>Cloudflare Tunnel<\/a> and Cloudflare Tunnel\./);
assert.match(r.html, /Again <a class="ov-term"[^>]*>Cloudflare Tunnel<\/a>\./, 'the next section links it again');

// Density: at most one link per N words; the page's own subject is never linked; data-ov-noterms opts out.
r = T.linkHtml('<p>Tailscale Funnel and Cloudflare Tunnel side by side.</p>', { matcher: m, density: 60 });
assert.strictEqual((r.html.match(/class="ov-term"/g) || []).length, 1, 'one link in a short paragraph at density 60');
r = T.linkHtml('<p>OpenVibe Connect shares a port.</p>', { matcher: m, density: 0, self: 'https://connect.openvibe.link' });
assert.ok(!/ov-term/.test(r.html), 'Connect is not linked on its own page');
r = T.linkHtml('<div data-ov-noterms><p>Cloudflare Tunnel</p></div><p>Cloudflare Tunnel</p>', { matcher: m, density: 0 });
assert.strictEqual((r.html.match(/class="ov-term"/g) || []).length, 1);

// Longest match wins; escaping; entities untouched; text outside tags unchanged.
r = T.linkHtml('<p>Get the Link app &amp; OpenVibe Link.</p>', { matcher: m, density: 0 });
assert.match(r.html, /Get <a class="ov-term" href="https:\/\/openvibe\.link\/"[^>]*>the Link app<\/a> &amp; OpenVibe Link\./);
const evil = T.compile([{ id: 'x', label: 'Foo', url: 'https://openvibe.wiki/x', summary: '"><script>alert(1)</script>' }]);
r = T.linkHtml('<p>A Foo here.</p>', { matcher: evil, density: 0 });
assert.ok(!/<script>/.test(r.html) && /data-ov-tip-sub="&quot;&gt;&lt;script&gt;/.test(r.html), 'summaries are escaped');

// Chat lines: spans, each term once.
const spans = T.linkText('try Connect or Cloudflare Tunnel, then Connect again', { matcher: m });
assert.deepStrictEqual(spans.map((s) => [s.text, s.term && s.term.id]), [['try ', undefined], ['Connect', 'connect'], [' or ', undefined], ['Cloudflare Tunnel', 'cloudflare-tunnel'], [', then Connect again', undefined]]);


// HTML is tokenized using actual attributes and element boundaries, while existing source stays intact.
const markup = [
    '<p title="Version > Cloudflare Tunnel">Cloudflare Tunnel</p>',
    '<h2>Next</h2><p data-ov-noterms>Cloudflare Tunnel<p>Cloudflare Tunnel</p>',
    '<textarea>literal </div> and Cloudflare Tunnel</textarea>',
    '<p>More on <em>Live</em>; <code>Cloudflare Tunnel</code>.</p>',
    '<p><span>Live</span> streams remain sentence-opening. Alive<span>Live</span>ly stays a word.</p>',
].join('');
r = T.linkHtml(markup, { matcher: m, density: 0 });
assert.strictEqual(r.html.replace(/<a class="ov-term"[^>]*>([^<]*)<\/a>/g, '$1'), markup, 'only links are inserted; original bytes are untouched');
assert.ok(r.html.startsWith('<p title="Version > Cloudflare Tunnel"><a class="ov-term"'));
assert.match(r.html, /<p data-ov-noterms>Cloudflare Tunnel<p><a class="ov-term"/);
assert.match(r.html, /<em><a class="ov-term"[^>]*>Live<\/a><\/em>/, 'a word wrapped in inline emphasis is still mid-sentence');
assert.ok(r.html.includes('<textarea>literal </div> and Cloudflare Tunnel</textarea>'));
assert.ok(r.html.includes('<span>Live</span> streams') && r.html.includes('Alive<span>Live</span>ly'));
assert.strictEqual(T.linkHtml('<h2>Separate</h2><p>That is <em>Live</em>ly.</p>', { matcher: m, density: 0 }).mentions.length, 0);

const opaqueFallback = '<noscript>Cloudflare Tunnel</noscript><p>Cloudflare Tunnel</p>';
assert.strictEqual(T.linkHtml(opaqueFallback, { matcher: m }).html, opaqueFallback, 'leave document-dependent fragments unchanged');
const urls = T.compile([
    { id: 'relative', label: 'Supported path', url: '/docs/link?os=linux#install' },
    { id: 'absolute', label: 'Supported HTTPS', url: 'https://openvibe.wiki/link' },
    { id: 'not-local', label: 'Not a local path', url: '//unregistered.invalid/docs' },
]);
assert.deepStrictEqual([...urls.byId.keys()], ['relative', 'absolute'], 'only HTTPS URLs or true root-relative paths are accepted');
assert.strictEqual(urls.version, null, 'term count cannot stand in for registry version');

// Speed: 5,000 terms over a long post. One warm-up, then the fastest of five: a single timed call on a shared
// machine measures the scheduler, not the linker (this assert flaked red on main at 2,068 ms while warm calls
// took ~20 ms). The 60 ms bar itself is unchanged; a slower algorithm moves every run, fastest included.
const many = Array.from({ length: 5000 }, (_, i) => ({ id: `t${i}`, label: `Gadget Number ${i}`, url: `https://openvibe.wiki/g/${i}` }));
const big = T.compile(many.concat(terms));
const post = '<p>' + 'Connect works like Cloudflare Tunnel and Gadget Number 42 does too. '.repeat(400) + '</p>';
T.linkHtml(post, { matcher: big });
const runs = [];
for (let k = 0; k < 5; k++) {
    const t0 = process.hrtime.bigint();
    r = T.linkHtml(post, { matcher: big });
    runs.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
runs.sort((a, b) => a - b);
const ms = runs[0];
assert.ok(ms < 60, `a 5,000-word post with 5,000 terms links in ${ms.toFixed(1)} ms (fastest of ${runs.map((x) => x.toFixed(1)).join(', ')})`);
assert.ok(r.mentions.length >= 2);

// Click counts (link graph piece 7): following a term link beacons one aggregate count to the
// registry — once per term per page load, never blocking the navigation, never for a non-term click.
assert.strictEqual(T.clickBeaconUrl('connect'), 'https://openvibe.network/api/v1/terms/connect/click');
assert.strictEqual(T.clickBeaconUrl('bad/id'), null, 'a path-shaped id builds no URL');
assert.strictEqual(T.clickBeaconUrl(''), null);
{
    const sent = [];
    const listeners = {};
    const fakeDoc = {
        addEventListener: (type, fn) => { listeners[type] = fn; },
        removeEventListener: (type, fn) => { if (listeners[type] === fn) delete listeners[type]; },
    };
    const uninstall = T.installClickBeacon(fakeDoc, { sendBeacon: (url) => { sent.push(url); return true; } });
    const clickOn = (termId) => listeners.click({ target: { closest: () => (termId ? { getAttribute: () => termId } : null) } });
    clickOn('connect');
    clickOn('connect'); // same term again on this page: already counted
    clickOn('tailscale-funnel');
    clickOn(null); // not a term link
    clickOn('bad/id');
    assert.deepStrictEqual(sent, [
        'https://openvibe.network/api/v1/terms/connect/click',
        'https://openvibe.network/api/v1/terms/tailscale-funnel/click',
    ], 'one beacon per term per page load, to the registry click route');
    uninstall();
    assert.strictEqual(listeners.click, undefined, 'uninstall removes the delegated listener');
    const again = T.installClickBeacon(fakeDoc, { sendBeacon: (url) => { sent.push(url); return true; } });
    clickOn('connect');
    assert.strictEqual(sent.length, 3, 'reinstalling starts a fresh per-page count');
    again();
}

// Registry-shaped IDs from every family the registry serves are accepted and one path segment; opt-outs silence both transports;
// a declined Beacon falls back to a keepalive fetch.
assert.strictEqual(T.clickBeaconUrl('site:live'), 'https://openvibe.network/api/v1/terms/site%3Alive/click');
assert.strictEqual(T.clickBeaconUrl('tool:connect'), 'https://openvibe.network/api/v1/terms/tool%3Aconnect/click');
assert.strictEqual(T.clickBeaconUrl('concept:tailscale-funnel'), 'https://openvibe.network/api/v1/terms/concept%3Atailscale-funnel/click');
assert.strictEqual(T.clickBeaconUrl('site:'), null);
assert.strictEqual(T.clickBeaconUrl('other:live'), null, 'a family the registry does not serve builds no URL');
// Every id shape the Network registry serves counts: products (product:<tld>), harvested docs pages
// (docs:<site>:<slug>-<hash>) and answered concepts whose slug runs to 80 characters. Before, these links were
// followed and silently never counted.
const longConcept = 'concept:' + 'a-very-long-concept-name-that-a-reader-asked-for-and-got-a-page'.padEnd(80, 'x');
for (const id of ['product:actor', 'docs:live:docs-go-live-in-your-browser-0123456789', 'docs:openvibe.live:docs-whip-abcdef0123', longConcept]) {
    assert.strictEqual(T.clickBeaconUrl(id), `https://openvibe.network/api/v1/terms/${encodeURIComponent(id)}/click`, `${id} counts`);
}
for (const id of ['docs::x', 'docs:live:', ':live', 'site:Live', 'a:b:c:d', 'x'.repeat(121), 'site:live/../admin', 'site:live?x=1']) {
    assert.strictEqual(T.clickBeaconUrl(id), null, `${id} is not a registry id`);
}
// The registry also serves `product:<slug>` and `docs:<siteId>:<slug>-<10 hex>` ids (OpenVibe.Network
// server/terms/seeds.js), up to its 120-character id limit; review of a924f83b: these sent no beacon at all.
{
    const docsId = (siteId, path) => {
        const slug = path.replace(/^\/+/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'index';
        return `docs:${siteId}:${slug}-${require('crypto').createHash('sha256').update(path).digest('hex').slice(0, 10)}`;
    };
    const whip = docsId('live', '/docs/whip');
    assert.strictEqual(T.clickBeaconUrl('product:live'), 'https://openvibe.network/api/v1/terms/product%3Alive/click');
    assert.strictEqual(T.clickBeaconUrl(whip), `https://openvibe.network/api/v1/terms/${encodeURIComponent(whip)}/click`);
    assert.ok(/^docs%3Alive%3Adocs-whip-[0-9a-f]{10}$/.test(T.clickBeaconUrl(whip).split('/')[6]), 'a docs id is one encoded path segment');
    // A docs id with a host-shaped site id, and the longest the registry serves (120 characters).
    assert.ok(T.clickBeaconUrl(docsId('openvibe.live', '/docs/go-live-in-your-browser')));
    const longest = `docs:${'s'.repeat(39)}:${'a'.repeat(64)}-0123456789`;
    assert.strictEqual(longest.length, 120);
    assert.ok(T.clickBeaconUrl(longest), 'a 120-character docs id is counted');
    assert.strictEqual(T.clickBeaconUrl(`docs:${'s'.repeat(40)}:${'a'.repeat(64)}-0123456789`), null, 'past the registry\'s 120 characters: no URL');
    // Every family follows the registry's limit, not a shorter one: an 80-character concept slug is served.
    assert.ok(T.clickBeaconUrl(`concept:${'a'.repeat(80)}`), 'a long concept id is counted');
    assert.ok(T.clickBeaconUrl('a'.repeat(120)), 'a 120-character plain id is counted');
    assert.strictEqual(T.clickBeaconUrl('a'.repeat(121)), null);
    // Still never more than one segment, nor a malformed docs id.
    for (const bad of ['product:', 'product:live/../x', 'docs:live:docs/whip-0123456789', 'docs:live:docs-whip', 'docs:live:docs-whip-012345678g',
        'docs::docs-whip-0123456789', 'docs:live/x:docs-whip-0123456789', 'product:live?x=1', 'product:live#x', 'product:%2e%2e']) {
        assert.strictEqual(T.clickBeaconUrl(bad), null, `${bad} builds no URL`);
    }
    // A click on a product or docs link sends its beacon.
    const sent = [];
    const listeners = {};
    const uninstall = T.installClickBeacon({ addEventListener: (type, fn) => { listeners[type] = fn; } },
        { navigator: {}, sendBeacon: (url) => { sent.push(url); return true; } });
    for (const id of ['product:live', whip]) listeners.click({ target: { closest: () => ({ getAttribute: () => id }) } });
    assert.deepStrictEqual(sent, [
        'https://openvibe.network/api/v1/terms/product%3Alive/click',
        `https://openvibe.network/api/v1/terms/${encodeURIComponent(whip)}/click`,
    ], 'product and docs links are counted');
    uninstall();
}
for (const nav of [{ globalPrivacyControl: true }, { doNotTrack: '1' }]) {
    const sent = [];
    const fetched = [];
    const listeners = {};
    const fakeDoc = {
        addEventListener: (type, fn) => { listeners[type] = fn; },
        removeEventListener: (type, fn) => { if (listeners[type] === fn) delete listeners[type]; },
    };
    const uninstall = T.installClickBeacon(fakeDoc, {
        navigator: nav,
        sendBeacon: (url) => { sent.push(url); return true; },
        fetchFn: (url) => { fetched.push(url); return Promise.resolve(); },
    });
    listeners.click({ target: { closest: () => ({ getAttribute: () => 'site:live' }) } });
    assert.deepStrictEqual(sent, [], 'opt-out sends no beacon');
    assert.deepStrictEqual(fetched, [], 'opt-out sends no fetch');
    uninstall();
}
{
    const fetched = [];
    const listeners = {};
    const fakeDoc = {
        addEventListener: (type, fn) => { listeners[type] = fn; },
        removeEventListener: (type, fn) => { if (listeners[type] === fn) delete listeners[type]; },
    };
    const uninstall = T.installClickBeacon(fakeDoc, {
        navigator: {},
        sendBeacon: () => false,
        fetchFn: (url, opts) => { fetched.push({ url, opts }); return Promise.resolve(); },
    });
    listeners.click({ target: { closest: () => ({ getAttribute: () => 'site:live' }) } });
    assert.deepStrictEqual(fetched.map((x) => x.url), ['https://openvibe.network/api/v1/terms/site%3Alive/click']);
    assert.strictEqual(fetched[0].opts.keepalive, true);
    assert.strictEqual(fetched[0].opts.method, 'POST');
    assert.strictEqual(fetched[0].opts.credentials, 'omit', 'the fetch fallback sends no cookies with a count');
    uninstall();
}

// Plan 330: the count says nothing about the person (no body, cookies or referrer), and a page turns it on from the
// script tag only (data-ov-term-clicks), once per document however often the file loads.
{
    const fetched = [];
    const listeners = {};
    const fakeDoc = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener() {} };
    const uninstall = T.installClickBeacon(fakeDoc, { navigator: {}, fetchFn: (url, opts) => { fetched.push({ url, opts }); return Promise.resolve(); } });
    listeners.click({ target: { closest: () => ({ getAttribute: () => 'connect' }) } });
    assert.deepStrictEqual(fetched, [{ url: 'https://openvibe.network/api/v1/terms/connect/click', opts: {
        method: 'POST', keepalive: true, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    } }], 'with no Beacon passed in, one keepalive fetch with no body, no cookies and no referrer');
    uninstall();
}
{
    const pageDoc = (attrs) => {
        const doc = { listeners: 0, addEventListener() { doc.listeners++; }, removeEventListener() { doc.listeners--; } };
        doc.currentScript = attrs && {
            hasAttribute: (n) => Object.prototype.hasOwnProperty.call(attrs, n),
            getAttribute: (n) => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null),
        };
        return doc;
    };
    const off = pageDoc({ src: '/shared/ov-terms.js' });
    assert.strictEqual(T.autoClicks(off), false, 'no attribute: nothing counts');
    assert.strictEqual(off.listeners, 0);
    assert.strictEqual(T.autoClicks(pageDoc(null)), false, 'no current script (a module or a later call): nothing counts');
    const on = pageDoc({ src: '/shared/ov-terms.js', 'data-ov-term-clicks': '' });
    assert.strictEqual(T.autoClicks(on), true, 'the attribute turns counting on');
    assert.strictEqual(T.autoClicks(on), false, 'a second copy of the file adds no second listener');
    assert.strictEqual(on.listeners, 1);
    const plain = pageDoc({ 'data-ov-term-clicks': 'http://counts.example/terms' });
    assert.strictEqual(T.autoClicks(plain), false, 'a base that is not https counts nothing');
    assert.strictEqual(plain.listeners, 0);
}

console.log(`ov-terms: links our terms once per section, by the rules; quotes and code untouched; 5k terms over a long post in ${ms.toFixed(1)} ms`);
