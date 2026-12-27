'use strict';
// Every OpenVibe site prints links to all the others in the HTML its server sends (the owner, 12-27: "interconnect all
// our sites and improve agent parsing and readability"). footer.ssr prints the whole network list, by the sites
// manifest's names and addresses, with every variant and with the options real sites pass; only showNetwork: false
// leaves it out. The groups are printed folded, so a phone is short before any script runs.
const assert = require('assert');
const zlib = require('zlib');
const footer = require('../footer-server');
const { sites, groups } = require('../crawl-sites.json');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The options five sites pass today (their layouts on 12-27), and two a site gets by passing its own object through.
const SITES = {
    'Chat, front page': { service: 'chat', variant: 'full', updates: '/updates' },
    'Chat, a room': { service: 'chat', variant: 'compact', updates: '/updates' },
    'Codes, a repository page': { service: 'codes', variant: 'auto', path: '/openvibers/openvibe.shared', mount: '#ov-footer', brandName: 'OpenVibe.Codes', shipped: false },
    'Tools, with its own columns': { service: 'tools', variant: 'full', updates: '/updates', links: [{ heading: 'OpenVibe.Tools', items: [{ name: 'Tools API & developer docs', url: '/developers' }, { name: 'llms.txt', url: '/llms.txt' }] }, { heading: 'For AI agents & developers', items: [{ name: 'Agent manifest', url: '/.well-known/agent.json' }] }] },
    'Wiki, with its own column': { service: 'wiki', variant: 'full', mount: '#ov-footer', brandName: 'OpenVibe.Wiki', updates: '/updates', links: [{ heading: 'Wiki', items: [{ name: 'Recent changes', url: '/recent' }, { name: 'Search', url: '/search' }] }] },
    'Report, its open stats page': { service: 'report', variant: 'compact' },
    'Tips, a legal page (the shell default)': { service: 'tips', variant: 'compact' },
    'a site passing keys it never set': { service: 'news', variant: undefined, showNetwork: undefined, showAccount: undefined, links: undefined, sitemap: undefined },
    'a site passing showNetwork: null': { service: 'blog', variant: 'compact', showNetwork: null },
};

for (const [label, cfg] of Object.entries(SITES)) {
    const html = footer.ssr(cfg);
    const links = [...html.matchAll(/<a href="([^"]*)" data-ovf-site="([^"]*)"[^>]*>[\s\S]*?<span>([^<]*)<\/span><\/a>/g)].map((m) => ({ url: m[1], id: m[2], name: m[3] }));
    assert.strictEqual(links.length, sites.length, `${label}: one link for each of the ${sites.length} sites (${links.length})`);
    for (const s of sites) {
        const a = links.filter((l) => l.id === s.id);
        assert.strictEqual(a.length, 1, `${label}: ${s.id} is linked once`);
        assert.strictEqual(a[0].url, esc(s.url), `${label}: ${s.id} links its real address`);
        assert.strictEqual(a[0].name, esc(s.name), `${label}: ${s.id} has the manifest's name`);
    }
    for (const g of groups) assert.ok(html.includes(`<details class="ovf-fold"><summary><h2>${esc(g.name)}</h2>`), `${label}: ${g.name} is a folded group`);
    assert.ok(!/<details class="ovf-fold" open/.test(html), `${label}: every group is printed folded`);
    assert.ok(html.includes('<section class="ovf-network" aria-label="The OpenVibe network">'), `${label}: the network section`);
    assert.ok(html.includes('href="https://openvibe.network/sites"') && html.includes('href="https://openvibe.network/agents"'), `${label}: all places and the agents' door`);
    for (const group of cfg.links || []) for (const item of group.items) assert.ok(html.includes(`href="${esc(item.url)}"`), `${label}: the site's own ${item.url} stays`);
}

// A site that left keys undefined gets the defaults, not empty values.
{
    const html = footer.ssr(SITES['a site passing keys it never set']);
    assert.match(html, /data-variant="full"/, 'an undefined variant is the full footer');
    assert.match(html, /href="\/sitemap\.xml" aria-label="Sitemap"/, 'an undefined sitemap is the default one');
    assert.match(html, /data-ovf-guest/, 'an undefined showAccount keeps the sign-in line');
    assert.deepStrictEqual(footer.buildHTML({ service: 'news', showNetwork: undefined }), footer.buildHTML({ service: 'news' }), 'buildHTML reads undefined as the default too');
}

// Only saying so turns the list off.
for (const variant of ['full', 'compact']) {
    const off = footer.ssr({ service: 'live', variant, showNetwork: false });
    assert.ok(!/data-ovf-site=/.test(off) && !/class="ovf-network"/.test(off), `${variant}: showNetwork: false leaves the list out`);
}

// One markup for everybody: a crawler's user agent changes nothing the server prints.
{
    const plain = footer.ssr(SITES['Chat, front page']);
    const keep = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, configurable: true });
    try {
        for (const k of Object.keys(require.cache)) if (/[\\/]footer(-server)?\.js$/.test(k)) delete require.cache[k];
        assert.strictEqual(require('../footer-server').ssr(SITES['Chat, front page']), plain, 'a crawler gets the same footer');
    } finally {
        if (keep) Object.defineProperty(globalThis, 'navigator', keep); else delete globalThis.navigator;
    }
}

// The size stays where it was: the printed footer, gzipped.
{
    const page = footer.ssr({ service: 'news', variant: 'full' });
    const gz = zlib.gzipSync(page, { level: 9 }).length;
    assert.ok(gz < 3.5 * 1024, `the printed footer is ${gz} bytes gzipped`);
}

console.log('footer-every-site-ssr: all checks passed');
