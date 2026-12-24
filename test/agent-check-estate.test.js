'use strict';
/**
 * The estate checker against homes shaped like the estate's own (recheck of #940, 12-22). Run over the 55
 * crawl sites, it flagged good homes: a long title seo.headTags shortens while the twin keeps it whole
 * (openvibe.live), text above the h1 and numbered steps (openvibe.tools, .today, .quest), a signed-out
 * home that opens with "Sign in to write" or offers a box that posts to sign-in (openvibe.blog, .wiki),
 * and a 3.8 MB sitemap (openvibe.tours). Every page here comes from Shared's own producers.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkHost, PROBE_PATH } = require('../agent-check');
const { agentManifest, markdownTwin } = require('../agent-layer');
const seo = require('../seo');

const origin = 'https://site.example';
const about = '<p>Every stream, clip and replay on this site is free to watch, with chat beside it and no account needed to read along.</p>' +
    '<p>Replays stay up for a year, and every clip names the stream it came from.</p>';
const page = (main, title = 'Fixture home') => '<!doctype html><html><head>' + seo.headTags({ title, canonical: origin + '/' }) +
    '</head><body><nav><a href="/auth/login">Sign in</a></nav>' + main + '<footer>Fixture</footer></body></html>';
const reply = (body, type = 'text/plain', status = 200) => ({ status, headers: { 'Content-Type': type }, text: async () => body });

// `twin` stands in for the Markdown the home serves; by default it is Shared's own twin of `html`.
function host({ html, title, sitemap = seo.sitemapXml([{ loc: origin + '/' }]), twin }) {
    const llms = seo.llmsTxt({ name: 'Fixture', summary: 'Free streams and replays.', base: origin, agents: false,
        sections: [{ title: 'Pages', links: [{ title: 'Home', url: '/' }] }] });
    const fetch = async (address, options) => {
        const url = new URL(address);
        const accept = (options.headers || {}).accept;
        if (url.protocol === 'http:') return reply('', 'text/plain', 301);
        if (url.pathname === PROBE_PATH || url.pathname === '/.well-known/mcp.json') return reply('', 'text/plain', 404);
        if (url.pathname === '/robots.txt') return reply(seo.robotsTxt({ sitemaps: [origin + '/sitemap.xml'] }));
        if (url.pathname === '/sitemap.xml') return reply(sitemap, 'application/xml');
        if (url.pathname === '/llms.txt' || url.pathname === '/llms.txt/') return reply(llms);
        if (url.pathname === '/.well-known/agent.json') return reply(JSON.stringify(agentManifest({ name: 'Fixture', home: origin + '/' })), 'application/json');
        // A site's own render hands the twin its full title, as openvibe.live does.
        if (url.pathname === '/' && accept === 'text/markdown') return reply(twin || markdownTwin({ html, title, canonical: origin + '/' }), 'text/markdown');
        return reply(html, 'text/html');
    };
    return checkHost('site.example', { fetch: (address, options) => fetch(address, options).then((res) => {
        if (res.status === 301) res.headers.Location = origin + '/';
        return res;
    }), timeoutMs: 2000 });
}

const flagged = async (args) => (await host(args)).rows.filter((row) => !row.ok).map((row) => row.item + ': ' + row.detail);

test('a long title the head shortens still matches the twin that keeps it whole', async () => {
    const title = 'OpenVibe.Live — Free Live Streaming From Your Browser, With or Without OBS';
    const html = page('<main><h2>Go live from your browser</h2>' + about + '</main>', title);
    assert.match(html, /<title>OpenVibe\.Live — Free Live Streaming From Your Browser…<\/title>/);
    assert.deepEqual(await flagged({ html, title }), []);
    const other = page('<main><h2>Go live from your browser</h2>' + about + '</main>', 'OpenVibe.Live — Free Live Streaming From Your Phone, Today Only, No OBS');
    assert.deepEqual((await host({ html: other, title })).missing, ['markdown'], 'a different shortened title is still not this twin');
});

test('a short title that ends in an ellipsis is not the start of every longer twin title', async () => {
    // seo.headTags never cuts a title this short, so "Fixture…" is the whole title, not "Fixture of another kind" shortened.
    const main = '<main><h1>Fixture home</h1>' + about + '</main>';
    for (const [own, twin] of [['Fixture…', 'Fixture of another kind'], ['F…', 'Fun with replays'], ['Fixture home | Replays…', 'Replays of another kind']]) {
        const html = page(main).replace(/<title>[^<]*<\/title>/, '<title>' + own + '</title>');
        assert.ok(html.includes('<title>' + own + '</title>'));
        assert.deepEqual((await host({ html, title: twin })).missing, ['markdown'], own + ' is not ' + twin);
    }
    const html = page(main).replace(/<title>[^<]*<\/title>/, '<title>Fixture…</title>');
    assert.deepEqual(await flagged({ html, title: 'Fixture…' }), [], 'the same title, ellipsis and all, is still the twin');
});

test('text above the h1 and numbered steps are page text, as the twin carries them', async () => {
    const html = page('<main><p class="eyebrow">Open source · no account needed</p><h1>Use free browser tools</h1>' +
        '<ol><li>Convert a file</li><li>Merge a PDF</li><li>Format JSON</li></ol>' + about + '</main>');
    assert.deepEqual(await flagged({ html }), []);
});

test('a signed-out home that offers sign-in beside its public content is the public home', async () => {
    for (const [label, main] of [
        ['opens with a sign-in prompt', '<main><h1>Write on OpenVibe</h1><p>Sign in to write</p>' + about + '</main>'],
        ['idea box that posts to sign-in', '<main><h1>Make a wiki about any topic</h1><form action="/auth/login" method="post">' +
            '<input type="hidden" name="next" value="/vibe"><textarea name="idea"></textarea><button>Sign in to vibe</button></form>' + about + '</main>'],
    ]) assert.deepEqual(await flagged({ html: page(main) }), [], label);
    for (const [label, main] of [
        ['only a sign-in prompt', '<main><h1>Fixture home</h1><p>Sign in to continue.</p></main>'],
        ['only a box that posts to sign-in', '<main><h1>Fixture home</h1><form action="/auth/login"><input name="user"><button>Next</button></form></main>'],
    ]) {
        const { missing } = await host({ html: page(main) });
        for (const item of ['markdown', 'https', 'utm']) assert.ok(missing.includes(item), label + ' still fails ' + item);
    }
});

test('a twin that opens with a refusal or a sign-in prompt the home does not carry is not the home', async () => {
    const html = page('<main><h1>Fixture home</h1>' + about + '</main>');
    for (const opening of ['Access denied.', 'Authentication required', 'Sign in to continue.']) {
        // The denial goes on to repeat the home's lead word for word.
        const twin = markdownTwin({ html: page('<main><h1>Fixture home</h1><p>' + opening + '</p>' + about + '</main>'), canonical: origin + '/' });
        assert.ok(twin.includes(opening));
        assert.deepEqual((await host({ html, twin })).missing, ['markdown'], opening);
    }
    // A home that itself opens with a refusal is not a public home, however much text follows.
    const { missing } = await host({ html: page('<main><h1>Fixture home</h1><p>Access denied.</p>' + about + '</main>') });
    for (const item of ['markdown', 'https', 'utm']) assert.ok(missing.includes(item), 'access denied home still fails ' + item);
    // The home's own prompt, here inside a link, still opens its own twin.
    const prompted = page('<main><h1>Write on OpenVibe</h1><p><a href="/auth/login">Sign in</a> to write</p>' + about + '</main>');
    assert.deepEqual(await flagged({ html: prompted }), []);
});

test('a paragraph that begins with a number keeps it, as the twin does', async () => {
    for (const main of [
        '<main><h1>Fixture home</h1><p>1. Choose a replay</p>' + about + '</main>',
        '<main><h1>Fixture home</h1><p>2026) A year of replays</p>' + about + '</main>',
        '<main><h1>Fixture home</h1><ol start="3"><li>Choose a replay</li><li>Watch it</li></ol>' + about + '</main>',
    ]) {
        const html = page(main);
        assert.deepEqual(await flagged({ html }), [], main);
    }
    // The number is page text: a twin that drops it does not carry the home's lead.
    const html = page('<main><h1>Fixture home</h1><p>1. Choose a replay</p>' + about + '</main>');
    const twin = markdownTwin({ html: page('<main><h1>Fixture home</h1><p>Choose a replay</p>' + about + '</main>'), canonical: origin + '/' });
    assert.deepEqual((await host({ html, twin })).missing, ['markdown']);
});

test('list numbers alone are not page content a twin has to carry', async () => {
    // The only list item holds a Play button: with the control gone, all that is left is the number the lead adds.
    for (const main of [
        '<main><h1>Replays</h1><ol><li><button>Play</button></li></ol></main>',
        '<main><h1>Replays</h1><ol start="2021"><li><button>Play</button></li><li><svg></svg></li></ol></main>',
    ]) {
        const html = page(main, 'Replays');
        // Unrelated Markdown under the same title that happens to hold the number.
        const twin = markdownTwin({ html: page('<main><h1>Replays</h1><p>No episodes available in 2021 or 2022.</p></main>', 'Replays'), canonical: origin + '/' });
        assert.deepEqual((await host({ html, twin })).missing, ['markdown'], main);
        assert.deepEqual((await host({ html, title: 'Replays' })).missing, ['markdown'], 'even its own twin: ' + main);
    }
    // Real text in the list still counts, numbers and all.
    const html = page('<main><h1>Replays</h1><ol><li><button>Play</button> Every clip names the stream it came from, and replays stay up for a year.</li></ol></main>', 'Replays');
    assert.deepEqual(await flagged({ html, title: 'Replays' }), []);
});

test('a sitemap over 1 MB, within the protocol limit, is the file itself', async () => {
    const urls = Array.from({ length: 30000 }, (_, i) => ({ loc: origin + '/tours/' + i + '-a-long-enough-address', lastmod: '2026-12-22' }));
    const sitemap = seo.sitemapXml(urls);
    assert.ok(Buffer.byteLength(sitemap) > 2 * 1024 * 1024);
    const html = page('<main><h1>Fixture home</h1>' + about + '</main>');
    assert.deepEqual(await flagged({ html, sitemap }), []);
});
