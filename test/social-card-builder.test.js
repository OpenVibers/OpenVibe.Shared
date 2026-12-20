'use strict';
// Shared share-card inputs. Exercise Node's actual loopback fetch, including a stalled body;
// no Google Fonts, OpenVibe traffic, or screenshot generator subprocess is involved in this test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { readSiteCatalog, cardsFor, siteCount, networkCard, card, shownDomain } = require('../scripts/build-social-cards');
const social = require('../social');

(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-catalog-'));
    let server;
    try {
        // Contracts v0.475.0's layout: manifests/services is where site descriptions live.
        // `contracts/services/` contains unrelated contracts; there is no top-level `services/` directory.
        const dir = path.join(root, 'manifests', 'services');
        fs.mkdirSync(dir, { recursive: true });
        const manifest = (id, domains, site) => fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, domains, site }));
        const ids = ['network', 'live', 'media-hub', 'rent', 'space', 'codes', 'actor', 'bot', 'community', 'compare', 'games', 'services', 'exchange'];
        for (const id of ids) {
            const name = id[0].toUpperCase() + id.slice(1);
            manifest(id, [id === 'media-hub' ? 'openvibe.video' : `openvibe.${id}`], { name, tagline: `Try ${name}.` });
        }
        manifest('ai', ['ai.openvibe.services']);
        manifest('internal', ['internal.example.com']);
        manifest('nodomain', [], { name: 'No domain', tagline: 'Not a card.' });
        const catalog = readSiteCatalog(root);
        assert.equal(catalog.sites.size, ids.length, 'count exactly the site manifest rows the card builder accepts');
        const allCards = cardsFor(catalog);
        assert.equal(allCards.length, ids.length + social.PAGES.length + social.DOMAINS.length + 1);
        const network = catalog.sites.get('network');
        const ai = cardsFor(catalog, new Set(['ai']));
        assert.deepEqual(ai.map(x => [x.id, x.domain]), [['ai', 'ai.openvibe.services']]);
        assert.match(card(ai[0], ''), />ai\.OpenVibe\.Services</, 'legacy API-only card applies display casing without changing the domain');
        assert.ok(social.has('ai') && /\/social\/ai\.[a-f0-9]{12}\.jpg$/.test(social.url('ai')), 'existing AI card remains served by the package');
        assert.equal(path.basename(social.path('social/ai.jpg')), 'ai.jpg', 'the same package image path still resolves');
        assert.equal(shownDomain('openvibe.live/broadcast'), 'OpenVibe.Live/broadcast');
        assert.equal(shownDomain('yt.openvibe.tools'), 'yt.OpenVibe.Tools');
        assert.equal(shownDomain('openre.stream'), 'openre.stream');

        const nav = [{ id: 'network', name: 'Network', url: 'https://openvibe.network/' },
            ...Array.from({ length: 20 }, (_, i) => ({ id: `app-${i}`, name: `App ${i}`, url: `https://app-${i}.example.test/` })),
            { id: 'alias', name: 'Alias', url: 'https://alias.example.test/', of: 'app-0' }];
        const frame = { site: { id: 'network', host: 'openvibe.network' }, nav };
        let sawStalledBody = false;
        server = http.createServer((req, res) => {
            res.setHeader('Content-Type', 'application/json');
            if (req.url === '/offline') { req.socket.destroy(); return; }
            if (req.url === '/timeout-body') {
                sawStalledBody = true;
                res.write('{"site":');
                return; // peer gets headers but deliberately never sends the remaining body
            }
            const fixtures = {
                '/ok': frame,
                '/sparse': { ...frame, nav: nav.slice(0, 3) },
                '/wrong-scope': { ...frame, site: { id: 'live', host: 'openvibe.live' } },
                '/duplicate': { ...frame, nav: [...nav, nav[0]] },
                '/broken-url': { ...frame, nav: [...nav.slice(0, -1), { ...nav.at(-1), url: 'http://alias.example.test/' }] },
                '/orphan': { ...frame, nav: [...nav.slice(0, -1), { ...nav.at(-1), of: 'missing' }] },
            };
            if (req.url === '/bad-json') return res.end('{');
            res.end(JSON.stringify(fixtures[req.url]));
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const base = `http://127.0.0.1:${server.address().port}`;
        const read = (pathname, timeoutMs = 2000) => siteCount(catalog, { frameUrl: base + pathname, timeoutMs });
        const valid = await read('/ok');
        assert.deepEqual(valid, { source: 'frame', count: 22 }, 'the public frame menu defines the open count (Network and its product entry included)');
        const liveHtml = networkCard(network, '', valid);
        assert.match(liveHtml, />22 open apps</);
        assert.match(liveHtml, />\+11 more</);
        assert.equal((liveHtml.match(/class="hw"/g) || []).length, 11);
        assert.match(liveHtml, />OpenVibe\.Network<\//);
        for (const path of ['/sparse', '/wrong-scope', '/duplicate', '/broken-url', '/orphan', '/bad-json', '/offline']) {
            assert.deepEqual(await read(path), { source: 'manifest', count: ids.length }, path);
        }
        const timed = await read('/timeout-body', 150);
        assert.equal(sawStalledBody, true, 'tested the response-body timeout, not a missing fixture connection');
        assert.deepEqual(timed, { source: 'manifest', count: ids.length });
        const offlineHtml = networkCard(network, '', timed);
        assert.match(offlineHtml, />13 sites</, 'a local inventory is not described as a verified open menu count');
        assert.match(offlineHtml, />\+2 more</);
        assert.match(offlineHtml, />OpenVibe\.Network<\//);
        assert.equal((offlineHtml.match(/class="hw"/g) || []).length, 11);
        console.log('social-card-builder: verified Frame scope/menu count, bounded body and manifest fallback, and the existing AI card');
    } finally {
        if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
        fs.rmSync(root, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
