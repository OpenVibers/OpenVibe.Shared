'use strict';
// ov-related.js shared-term suggestions (plan-link-graph-1218 piece 7): an item's words (or data-terms) matched
// against Network's term registry add cards for our sites, tools, pages and wiki concepts, alongside Search Fabric
// results; the page's own subject/current URL, unsafe URLs, external URLs and its own site term are never suggested.
//   node test/related-terms.test.js
const assert = require('assert');
const { parseHTML } = require('linkedom');
const OVR = require('../ov-related.js');

let failures = 0;
const check = (name, fn) => {
    try { fn(); console.log('  ✓', name); } catch (e) { failures++; console.log('  ✗', name, '\n    ', e.stack); }
};
const checkAsync = async (name, fn) => {
    try { await fn(); console.log('  ✓', name); } catch (e) { failures++; console.log('  ✗', name, '\n    ', e.stack); }
};

const TERMS = [
    { id: 'connect', label: 'OpenVibe Connect', aliases: ['Connect'], url: 'https://connect.openvibe.link/', summary: 'Share one port on your computer with the people you pick', site: 'connect', kind: 'feature' },
    { id: 'whip', label: 'WHIP ingest', aliases: ['WHIP'], url: 'https://openvibe.live/docs/whip', summary: 'Publish a stream to OpenVibe.Live with WHIP', site: 'live', kind: 'page' },
    { id: 'tailscale-funnel', label: 'Tailscale Funnel', url: 'https://openvibe.wiki/glossary/tailscale-funnel', summary: 'Expose a local service to the internet', kind: 'concept' },
    { id: 'live', label: 'OpenVibe.Live', aliases: ['OpenVibe Live', 'Live'], url: 'https://openvibe.live/', summary: 'Go live from your browser', site: 'live', kind: 'site' },
    { id: 'restream', label: 'restreaming', url: 'https://openvibe.live/docs/restreaming', summary: 'Go live once, stream everywhere', site: 'live', kind: 'page' },
    { id: 'bad', label: 'Bad URL', url: 'javascript:alert(1)', kind: 'page' },
    { id: 'external', label: 'External', url: 'https://example.com/x', kind: 'page' },
    { id: 'here', label: 'This post', url: 'https://openvibe.chat/post/1', kind: 'page' },
];

check('pickTerms matches multi-word phrases any case, capitalised one-word aliases only, and lowercase labels any case', () => {
    let cards = OVR.pickTerms('OpenVibe Connect shares Tailscale Funnel safely', TERMS, { site: 'openvibe.chat' });
    assert.deepStrictEqual(cards.map((c) => c.term).sort(), ['connect', 'tailscale-funnel']);
    for (const c of cards) {
        assert.ok(c.url.startsWith('https://'));
        assert.ok(c.title && c.site && c.kind && c.snippet);
        assert.strictEqual(c.image, '');
        assert.strictEqual(c.at, 0);
    }
    assert.strictEqual(OVR.pickTerms('I connect to the server', TERMS, { site: 'openvibe.chat' }).length, 0, 'lowercase "connect" is a verb, not the term');
    assert.deepStrictEqual(OVR.pickTerms('Try WHIP for streaming', TERMS, { site: 'openvibe.chat' }).map((c) => c.term), ['whip']);
    assert.ok(!OVR.pickTerms('whip the cream', TERMS, { site: 'openvibe.chat' }).some((c) => c.term === 'whip'));
    assert.ok(OVR.pickTerms('Big restreaming day', TERMS, { site: 'openvibe.chat' }).some((c) => c.term === 'restream'));
    assert.ok(OVR.pickTerms('we talk about tailscale funnel', TERMS, { site: 'openvibe.chat' }).some((c) => c.term === 'tailscale-funnel'));
    assert.strictEqual(OVR.pickTerms('', TERMS, { site: 'openvibe.chat' }).length, 0);
    assert.strictEqual(OVR.pickTerms('OpenVibe Connect and Tailscale Funnel', TERMS, { site: 'openvibe.chat', limit: 1 }).length, 1);
});

check('pickTerms skips unsafe/external URLs, this page and self tokens, and own-site site terms but keeps own-site docs', () => {
    const ids = (text, opts) => OVR.pickTerms(text, TERMS, { site: 'openvibe.chat', ...opts }).map((c) => c.term).sort();
    assert.deepStrictEqual(ids('Bad URL External', {}), [], 'javascript: and non-OpenVibe hosts are refused');
    assert.deepStrictEqual(ids('This post', { here: 'https://openvibe.chat/post/1?x=1' }), [], 'the current URL (ignoring query) is never suggested as a related card');
    assert.deepStrictEqual(ids('This post', { self: 'https://openvibe.chat/post/1' }), []);
    assert.deepStrictEqual(ids('OpenVibe Connect', { self: 'connect' }), [], 'data-self ids are excluded');
    assert.deepStrictEqual(ids('OpenVibe Connect', { self: 'OpenVibe Connect' }), []);
    assert.deepStrictEqual(ids('OpenVibe Live restreaming', { site: 'openvibe.live' }), ['restream'], 'own site term is dropped; own docs page is kept');
    assert.ok(ids('OpenVibe Live restreaming', { site: 'openvibe.chat' }).includes('live'));
    assert.deepStrictEqual(ids('', { explicit: 'whip,live' }), ['live', 'whip'], 'data-terms ids/names match without appearing in the text');
    assert.deepStrictEqual(ids('', { explicit: 'https://openvibe.wiki/glossary/tailscale-funnel' }), ['tailscale-funnel']);
    assert.strictEqual(OVR.pickTerms('OpenVibe Connect', [null, 42, { id: 'x', label: 'X', url: 'javascript:1' }, { id: 'y', label: 'Empty', url: 'https://openvibe.wiki/y' }], { site: 'openvibe.chat' }).length, 0);
    assert.strictEqual(OVR.pickTerms('OpenVibe Connect', TERMS, { site: 'openvibe.chat', limit: 0 }).length, 0);
});

checkAsync('fill draws Search results and matching shared terms together, keeps room for terms, and works with data-terms or no results', async () => {
    const { document } = parseHTML('<!doctype html><html><head></head><body>' +
        '<section id="rel" data-ov-related data-q="Publish with WHIP and Tailscale Funnel" data-site="openvibe.chat" data-limit="3"></section>' +
        '<section id="only" data-ov-related data-q="Try OpenVibe Connect" data-site="openvibe.chat"></section>' +
        '<section id="explicit" data-ov-related data-terms="whip" data-site="openvibe.chat"></section>' +
        '<section id="none" data-ov-related data-q="nothing special" data-site="openvibe.chat"></section>' +
        '</body></html>');
    const prevDoc = globalThis.document;
    const prevLoc = globalThis.location;
    globalThis.document = document;
    globalThis.location = { href: 'https://openvibe.chat/post/1', hostname: 'openvibe.chat' };
    try {
        const asked = [];
        const fetch = async (url) => {
            asked.push(String(url));
            if (String(url).startsWith('https://openvibe.network/api/frame/query?')) {
                return {
                    ok: true,
                    json: async () => ({
                        results: [
                            { title: 'Stream notes', url: 'https://openvibe.community/p/notes', site: 'openvibe.community', type: 'post', snippet: 'Notes about streaming' },
                            { title: 'Own result', url: 'https://openvibe.chat/p/own', site: 'openvibe.chat' },
                        ],
                    }),
                };
            }
            if (String(url).startsWith('https://openvibe.network/api/v1/terms')) {
                return { ok: true, json: async () => ({ terms: TERMS }) };
            }
            return { ok: false, json: async () => ({}) };
        };
        const termsUrl = 'https://openvibe.network/api/v1/terms#fill-test';
        const count = await OVR.fill(document.getElementById('rel'), { fetch, termsUrl, terms: undefined });
        assert.strictEqual(count, 3);
        const place = document.getElementById('rel');
        assert.strictEqual(place.hidden, false);
        const cards = [...place.querySelectorAll('.ovrl-card')].map((a) => ({
            href: a.getAttribute('href'),
            title: a.querySelector('.ovrl-t').textContent,
            meta: a.querySelector('.ovrl-s').textContent,
            quote: (a.querySelector('.ovrl-quote') || {}).textContent || '',
            big: (a.querySelector('.ovrl-big') || {}).textContent || '',
        }));
        assert.deepStrictEqual(cards.map((c) => c.title), ['Stream notes', 'WHIP ingest', 'Tailscale Funnel']);
        assert.strictEqual(cards[0].href, 'https://openvibe.community/p/notes');
        assert.strictEqual(cards[1].href, 'https://openvibe.live/docs/whip');
        assert.strictEqual(cards[1].meta, 'Page · OpenVibe.Live');
        assert.ok(/WHIP/.test(cards[1].quote));
        assert.strictEqual(cards[2].meta, 'Concept · OpenVibe.Wiki');
        assert.ok(asked.some((u) => u.startsWith('https://openvibe.network/api/frame/query?q=Publish%20with%20WHIP')));
        assert.ok(asked.some((u) => u === termsUrl), 'the registry was fetched once');

        // Search returns nothing: matching shared terms still give the place cards.
        const countOnly = await OVR.fill(document.getElementById('only'), {
            fetch: async () => ({ ok: true, json: async () => ({ results: [] }) }),
            terms: TERMS,
        });
        assert.strictEqual(countOnly, 1);
        const only = document.getElementById('only');
        assert.strictEqual(only.hidden, false);
        assert.strictEqual(only.querySelector('.ovrl-t').textContent, 'OpenVibe Connect');
        assert.strictEqual(only.querySelector('.ovrl-s').textContent, 'Feature · OpenVibe.Connect');

        // data-terms works without data-q; search is not asked with an empty query.
        let searchAsked = 0;
        const explicitCount = await OVR.fill(document.getElementById('explicit'), {
            fetch: async (url) => { if (String(url).includes('/api/frame/query')) searchAsked++; return { ok: true, json: async () => ({ results: [] }) }; },
            terms: TERMS,
        });
        assert.strictEqual(explicitCount, 1);
        assert.strictEqual(searchAsked, 0);
        assert.strictEqual(document.getElementById('explicit').querySelector('.ovrl-t').textContent, 'WHIP ingest');

        // Both requests failing (or terms missing) leaves the place empty and takes no room; never throws.
        const noneCount = await OVR.fill(document.getElementById('none'), {
            fetch: async () => { throw new Error('network down'); },
            termsUrl: 'https://openvibe.network/api/v1/terms#fail-test',
        });
        assert.strictEqual(noneCount, 0);
        assert.strictEqual(document.getElementById('none').hidden, true);
    } finally {
        globalThis.document = prevDoc;
        globalThis.location = prevLoc;
    }
}).then(() => checkAsync('a terms registry that never answers does not hold back Search cards; the clock moved on 4 s draws them', async () => {
    const { document } = parseHTML('<!doctype html><html><head></head><body><section id="slow" data-ov-related data-q="trail shoes" data-site="openvibe.chat"></section></body></html>');
    const prevDoc = globalThis.document;
    globalThis.document = document;
    try {
        let late = null, ms = 0, signal = null;
        const fetch = async (url, init) => {
            if (String(url).includes('/api/v1/terms')) { signal = init && init.signal; return new Promise(() => {}); }
            return { ok: true, json: async () => ({ results: [{ title: 'Trail shoes', url: 'https://openvibe.deals/d/shoes' }] }) };
        };
        const filling = OVR.fill(document.getElementById('slow'), { fetch, termsUrl: 'https://openvibe.network/api/v1/terms#hang', wait: (fn, t) => { late = fn; ms = t; } });
        assert.strictEqual(typeof late, 'function', 'the terms fetch has a time limit');
        assert.strictEqual(ms, 4000);
        late();
        assert.strictEqual(await filling, 1, 'Search\'s card is drawn once the registry is late');
        assert.strictEqual(document.querySelector('#slow .ovrl-t').textContent, 'Trail shoes');
        assert.ok(signal && signal.aborted, 'the late request is aborted');
        // late counts as failed: within 30 s no new request, after it one
        let asked = 0;
        const count = async (url) => { if (String(url).includes('/api/v1/terms')) asked++; return { ok: true, json: async () => ({ results: [], terms: TERMS }) }; };
        const again = (id, now) => { const { document: d } = parseHTML(`<body><section id="${id}" data-ov-related data-q="OpenVibe Connect"></section></body>`); globalThis.document = d; return OVR.fill(d.getElementById(id), { fetch: count, termsUrl: 'https://openvibe.network/api/v1/terms#hang', now: () => now }); };
        await again('a1', Date.now() + 1000);
        assert.strictEqual(asked, 0);
        assert.strictEqual(await again('a2', Date.now() + 31_000), 1);
        assert.strictEqual(asked, 1);
    } finally { globalThis.document = prevDoc; }
})).then(() => checkAsync('two places asking at once share one registry request', async () => {
    const { document } = parseHTML('<!doctype html><html><head></head><body><section id="a" data-ov-related data-q="OpenVibe Connect" data-site="openvibe.chat"></section><section id="b" data-ov-related data-q="Tailscale Funnel" data-site="openvibe.chat"></section></body></html>');
    const prevDoc = globalThis.document;
    globalThis.document = document;
    try {
        let asked = 0;
        const fetch = async (url) => {
            if (String(url).includes('/api/v1/terms')) { asked++; await null; return { ok: true, json: async () => ({ terms: TERMS }) }; }
            return { ok: true, json: async () => ({ results: [] }) };
        };
        const termsUrl = 'https://openvibe.network/api/v1/terms#twice';
        const [a, b] = await Promise.all([OVR.fill(document.getElementById('a'), { fetch, termsUrl }), OVR.fill(document.getElementById('b'), { fetch, termsUrl })]);
        assert.deepStrictEqual([a, b], [1, 1]);
        assert.strictEqual(asked, 1, 'one request for both places');
    } finally { globalThis.document = prevDoc; }
})).then(() => checkAsync('a 200 without a terms list counts as failed (30 s), not as an empty registry for five minutes', async () => {
    let asked = 0;
    const fetch = async (url) => { if (String(url).includes('/api/v1/terms')) asked++; return { ok: true, json: async () => (String(url).includes('/api/v1/terms') ? { error: 'upstream' } : { results: [] }) }; };
    const prevDoc = globalThis.document;
    try {
        const t0 = Date.now();
        for (const [id, now] of [['m1', t0], ['m2', t0 + 60_000]]) {
            const { document } = parseHTML(`<body><section id="${id}" data-ov-related data-q="OpenVibe Connect"></section></body>`);
            globalThis.document = document;
            assert.strictEqual(await OVR.fill(document.getElementById(id), { fetch, termsUrl: 'https://openvibe.network/api/v1/terms#shape', now: () => now }), 0);
        }
        assert.strictEqual(asked, 2, 'asked again after 30 s');
    } finally { globalThis.document = prevDoc; }
})).then(() => checkAsync('the page that asked is the page that counts: a move while waiting changes nothing, a place that left draws nothing', async () => {
    const { document } = parseHTML('<!doctype html><html><head></head><body><section id="stay" data-ov-related data-q="Try WHIP" data-site="openvibe.chat"></section><section id="gone" data-ov-related data-q="Try WHIP" data-site="openvibe.chat"></section></body></html>');
    const prevDoc = globalThis.document;
    const prevLoc = globalThis.location;
    globalThis.document = document;
    globalThis.location = { href: 'https://openvibe.chat/post/1', hostname: 'openvibe.chat' };
    try {
        const fetch = async () => { globalThis.location = { href: 'https://openvibe.live/docs/whip', hostname: 'openvibe.live' }; return { ok: true, json: async () => ({ results: [] }) }; };
        assert.strictEqual(await OVR.fill(document.getElementById('stay'), { fetch, terms: TERMS }), 1, 'the WHIP card is not this page: the page that asked was /post/1');
        globalThis.location = { href: 'https://openvibe.chat/post/1', hostname: 'openvibe.chat' };
        const gone = document.getElementById('gone');
        const filling = OVR.fill(gone, { fetch: async () => ({ ok: true, json: async () => ({ results: [] }) }), terms: TERMS });
        gone.remove();
        assert.strictEqual(await filling, 0);
        assert.strictEqual(gone.querySelectorAll('.ovrl-card').length, 0);
    } finally { globalThis.document = prevDoc; globalThis.location = prevLoc; }
})).then(() => check('a link with a user name or password is refused, for Search results and shared terms alike (as ov-terms.js)', () => {
    const term = [{ id: 'connect', label: 'OpenVibe Connect', url: 'https://u:pw@connect.openvibe.link/', kind: 'feature' }];
    assert.strictEqual(OVR.pickTerms('OpenVibe Connect', term, { site: 'openvibe.chat' }).length, 0);
    assert.strictEqual(OVR.pickTerms('OpenVibe Connect', [{ ...term[0], url: 'https://u@connect.openvibe.link/' }], { site: 'openvibe.chat' }).length, 0);
    assert.strictEqual(OVR.pick([{ title: 'Boots', url: 'https://u:pw@openvibe.deals/d/1' }], { site: 'openvibe.chat' }).length, 0);
    assert.strictEqual(OVR.pick([{ title: 'Boots', url: 'https://openvibe.deals/d/1' }], { site: 'openvibe.chat' }).length, 1);
})).then(() => check('a capitalised one-word name opening a sentence is the word, not the term (as ov-terms.js), unless the term says bareStart', () => {
    const ids = (text, terms) => OVR.pickTerms(text, terms || TERMS, { site: 'openvibe.chat' }).map((c) => c.term);
    assert.deepStrictEqual(ids('Connect two phones over Bluetooth'), []);
    assert.deepStrictEqual(ids('Phones. Connect them'), []);
    assert.deepStrictEqual(ids('Live from Berlin'), []);
    assert.deepStrictEqual(ids('How to Connect phones'), ['connect'], 'inside a sentence it is the term');
    assert.deepStrictEqual(ids('OpenVibe Connect setup'), ['connect'], 'a phrase is a phrase anywhere');
    assert.deepStrictEqual(ids('WHIP ingest notes'), ['whip'], 'the label phrase still matches');
    assert.deepStrictEqual(ids('WHIP for streaming', [{ ...TERMS[1], label: 'WHIP', aliases: [], bareStart: true }]), ['whip']);
})).then(() => {
    if (failures) process.exit(1);
    console.log('related-terms: all passed');
});
