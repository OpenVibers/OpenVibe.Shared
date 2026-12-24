'use strict';
/**
 * Server-side terms linker (plan-link-graph-1218 shared consumer module): one registry reader and one
 * link() wrapper around ov-terms for every site. Covers the registry lifecycle (background refresh,
 * ETag/304, timeout, last good copy on 5xx/bad JSON/bad document, retry floor, body/field bounds,
 * close, drill) and every linking rule (opt-out/non-public/noindex gate before fetch, authored
 * links/quotes/code/headings/URLs/@handles preserved, one link per section, density, self,
 * data-ov-noterms, short messages capped at one, JSON-LD sameAs validation).
 *
 *   node test/ov-terms-linker.test.js
 */
const assert = require('assert');
const { createLinker, endpointFor, safeSameAs } = require('openvibe-shared/ov-terms-linker');

const TERMS = [
    { id: 'connect', label: 'OpenVibe Connect', aliases: ['Connect'], url: 'https://connect.openvibe.link/', summary: 'Share one port', site: 'connect', kind: 'feature', sameAs: 'https://www.wikidata.org/wiki/Q1' },
    { id: 'wiki', label: 'OpenVibe.Wiki', aliases: ['OpenVibe Wiki'], url: 'https://openvibe.wiki/', summary: 'The OpenVibe wiki', site: 'wiki', kind: 'site' },
];
const DOC = { version: 'v1', count: TERMS.length, terms: TERMS };
const jsonResponse = (body, { status = 200, etag = null } = {}) => ({
    status, ok: status >= 200 && status < 300,
    headers: etag ? { get: (name) => (name.toLowerCase() === 'etag' ? etag : null) } : {},
    text: async () => JSON.stringify(body),
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

(async () => {
    assert.strictEqual(endpointFor('https://openvibe.network'), 'https://openvibe.network/api/v1/terms');
    assert.strictEqual(endpointFor('https://openvibe.network/api/v1/terms/'), 'https://openvibe.network/api/v1/terms');
    assert.strictEqual(endpointFor('http://127.0.0.1:4000/base'), 'http://127.0.0.1:4000/base/api/v1/terms');
    assert.strictEqual(endpointFor('ftp://nope'), null);
    assert.strictEqual(safeSameAs('https://www.wikidata.org/wiki/Q1'), 'https://www.wikidata.org/wiki/Q1');
    assert.strictEqual(safeSameAs('http://www.wikidata.org/wiki/Q1'), null);
    assert.strictEqual(safeSameAs('javascript:alert(1)'), null);

    // 1. A link() call never waits for the registry: it returns plain text immediately, starts one
    //    background read, and links once the answer arrives.
    {
        let calls = 0, release;
        const requests = [];
        const linker = createLinker({
            url: 'http://terms.test', site: 'live', fetch: (url, init) => {
                calls++; requests.push({ url, init });
                return new Promise((resolve) => { release = resolve; });
            },
        });
        const before = linker.link('<p>We use OpenVibe Connect here.</p>');
        assert.deepStrictEqual(before, { html: '<p>We use OpenVibe Connect here.</p>', mentions: [] }, 'a cold page renders unlinked');
        assert.strictEqual(calls, 1, 'the one background read starts');
        linker.link('<p>OpenVibe Wiki</p>');
        linker.link('<p>OpenVibe Connect</p>');
        await tick();
        assert.strictEqual(calls, 1, 'concurrent renders share the single-flight read');
        assert.strictEqual(requests[0].url, 'http://terms.test/api/v1/terms', 'the fixed registry path is read');
        assert.strictEqual(requests[0].init.headers.Accept, 'application/json');
        assert.match(requests[0].init.headers['User-Agent'], /OpenVibe\.live terms-linker/);
        assert.strictEqual(requests[0].init.redirect, 'manual');
        release(jsonResponse(DOC, { etag: '"v1"' }));
        await linker.refresh();
        const after = linker.link('<p>We use OpenVibe Connect here.</p>');
        assert.match(after.html, /class="ov-term" href="https:\/\/connect\.openvibe\.link\/"/);
        assert.deepStrictEqual(after.mentions.map((t) => t.id), ['connect']);
        assert.strictEqual(calls, 1);
    }

    // 2. ETag/304: a refresh sends If-None-Match, 304 keeps the last good matcher and extends freshness;
    //    an identical 200 document reuses the compiled matcher (no recompile).
    {
        let calls = 0, clock = 1_000_000, mode = 'ok';
        const requests = [];
        let linker;
        const fetch = async (url, init) => {
            calls++; requests.push(init.headers);
            if (mode === '304') return { status: 304, headers: { get: () => '"v1"' } };
            return jsonResponse(DOC, { etag: '"v1"' });
        };
        linker = createLinker({ url: 'http://terms.test', site: 'wiki', fetch, now: () => clock, ttlMs: 1000, log: { warn() {} } });
        await linker.refresh();
        assert.strictEqual(linker.state().compiles, 1);
        assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/);
        assert.strictEqual(linker.version(), 'v1');
        assert.strictEqual(calls, 1, 'inside the TTL no read');
        clock += 1001;
        mode = '304';
        const same = await linker.refresh();
        assert.strictEqual(calls, 2);
        assert.strictEqual(requests[1]['If-None-Match'], '"v1"', 'the ETag goes back as If-None-Match');
        assert.ok(same && same.size === 2, '304 keeps the last good matcher');
        assert.strictEqual(linker.state().compiles, 1, '304 does not recompile');
        assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/);
        clock += 1001;
        mode = 'ok';
        await linker.refresh();
        assert.strictEqual(calls, 3);
        assert.strictEqual(linker.state().compiles, 1, 'an unchanged 200 document reuses the compiled matcher');
        // A 304 without a cached copy is a failure, never a crash.
        const empty = createLinker({ url: 'http://terms.test', fetch: async () => ({ status: 304, headers: {} }), log: { warn() {} } });
        assert.strictEqual(await empty.refresh(), null);
        assert.deepStrictEqual(empty.link('<p>We use OpenVibe Connect here.</p>'), { html: '<p>We use OpenVibe Connect here.</p>', mentions: [] });
    }

    // 3. Every registry failure keeps the last good copy (5xx, bad JSON, bad document, timeout, network
    //    error), applies the retry floor, and logs a warning; a failed first read leaves text plain.
    {
        let calls = 0, clock = 2_000_000, mode = 'ok';
        const warnings = [];
        const fetch = async () => {
            calls++;
            if (mode === 'throw') throw new Error('connection refused');
            if (mode === '503') return { status: 503, ok: false, headers: {} };
            if (mode === 'badjson') return { status: 200, ok: true, headers: {}, text: async () => '{not json' };
            if (mode === 'badshape') return jsonResponse({ version: 'v1' });
            return jsonResponse(DOC, { etag: '"v1"' });
        };
        const linker = createLinker({ url: 'http://terms.test', fetch, now: () => clock, ttlMs: 1000, retryMs: 100, log: { warn: (m) => warnings.push(m) } });
        const plain = linker.link('<p>We use OpenVibe Connect here.</p>');
        assert.deepStrictEqual(plain, { html: '<p>We use OpenVibe Connect here.</p>', mentions: [] });
        await linker.refresh();
        assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/, 'first good read links');
        for (const failure of ['503', 'badjson', 'badshape', 'throw']) {
            mode = failure;
            clock += 1001;
            const kept = await linker.refresh();
            assert.ok(kept && kept.size === 2, `${failure}: last good matcher kept`);
            assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/, `${failure}: pages still linked`);
            assert.ok(warnings.some((m) => /last good copy/.test(m)), `${failure}: logged at warn`);
            const count = calls;
            clock += 50;
            linker.link('<p>We use OpenVibe Connect here.</p>');
            await tick();
            assert.strictEqual(calls, count, `${failure}: retry floor shares no extra fetch`);
            mode = 'ok';
            clock += 60;
            linker.link('<p>We use OpenVibe Connect here.</p>');
            await tick();
            assert.strictEqual(calls, count + 1, `${failure}: next allowed attempt runs`);
            assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/, `${failure}: recovered`);
        }
        assert.ok(calls > 4);
        // A failed first read also waits out the retry floor, then recovers.
        let coldCalls = 0, coldClock = 1_000, coldMode = 'throw';
        const cold = createLinker({
            url: 'http://terms.test', now: () => coldClock, ttlMs: 1000, retryMs: 100, log: { warn() {} },
            fetch: async () => { coldCalls++; if (coldMode === 'throw') throw new Error('down'); return jsonResponse(DOC); },
        });
        assert.deepStrictEqual(cold.link('<p>We use OpenVibe Connect here.</p>').mentions, []);
        await cold.refresh();
        assert.strictEqual(coldCalls, 1);
        coldClock += 50;
        cold.link('<p>We use OpenVibe Connect here.</p>');
        await tick();
        assert.strictEqual(coldCalls, 1, 'retry floor holds after a failed first read');
        coldMode = 'ok';
        coldClock += 100;
        cold.link('<p>We use OpenVibe Connect here.</p>');
        await tick();
        assert.strictEqual(coldCalls, 2);
        assert.match(cold.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/, 'recovered after the retry floor');
    }

    // 4. Timeout and close() bound hanging fetches; a closed linker never starts another read.
    {
        const hanging = createLinker({ url: 'http://terms.test', timeoutMs: 25, fetch: () => new Promise(() => {}), log: { warn() {} } });
        const started = Date.now();
        const result = await hanging.refresh();
        assert.strictEqual(result, null, 'a timed-out refresh resolves null');
        assert.ok(Date.now() - started < 500, 'the request is bounded by its timeout');
        assert.strictEqual(hanging.state().pending, false);

        let calls = 0;
        const closing = createLinker({ url: 'http://terms.test', timeoutMs: 5000, fetch: () => { calls++; return new Promise(() => {}); }, log: { warn() {} } });
        const pending = closing.refresh();
        closing.close();
        closing.close();
        const closedResult = await pending;
        assert.strictEqual(closedResult, null, 'close aborts and settles an in-flight refresh');
        closing.link('<p>We use OpenVibe Connect here.</p>');
        await tick();
        assert.strictEqual(calls, 1, 'no fetch after close');
        assert.strictEqual(closing.state().closed, true);
    }

    // 5. Body and field bounds: oversized bodies are refused before buffering/parsing, a bad term is
    //    skipped without rejecting the good ones, and an unsafe sameAs is dropped from JSON-LD.
    {
        let mode = 'ok';
        const big = 'x'.repeat(2000);
        const linker = createLinker({
            url: 'http://terms.test', maxBytes: 800, log: { warn() {} },
            fetch: async () => {
                if (mode === 'length') return { status: 200, headers: { 'content-length': '5000' }, text: async () => big };
                if (mode === 'long') return { status: 200, headers: {}, text: async () => JSON.stringify({ version: 'v2', terms: [{ id: 'x', label: big, url: 'https://x.test/' }] }) };
                if (mode === 'valid') return jsonResponse({ version: 'v2', count: 3, terms: [
                    { id: 'connect', label: 'OpenVibe Connect', aliases: ['Connect'], url: 'https://connect.openvibe.link/', sameAs: 'http://insecure.test/q' },
                    { id: 'bad', label: 'Bad', url: 'javascript:alert(1)' },
                    { id: 'too-many-aliases', label: 'Too Many', url: 'https://too-many.test/', aliases: Array.from({ length: 33 }, (_, i) => `a${i}`) },
                ] });
                return jsonResponse(DOC);
            },
        });
        mode = 'length';
        assert.strictEqual(await linker.refresh(), null, 'declared oversized response is refused');
        mode = 'long';
        assert.strictEqual(await linker.refresh(), null, 'actual oversized body is refused');
        assert.deepStrictEqual(linker.link('<p>Connect</p>').mentions, [], 'nothing is linked after failed oversized reads');
        mode = 'valid';
        const matcher = await linker.refresh();
        assert.ok(matcher && matcher.size === 1, 'valid term kept while invalid/oversized terms are skipped');
        const out = linker.link('<p>Try Connect here.</p>');
        assert.match(out.html, /class="ov-term"/);
        assert.deepStrictEqual(linker.jsonLd(out.mentions), [{ '@type': 'DefinedTerm', name: 'OpenVibe Connect', url: 'https://connect.openvibe.link/' }], 'unsafe sameAs is dropped from JSON-LD');
        // A ReadableStream body over the cap is cancelled while reading.
        let cancelled = false;
        const streamed = createLinker({ url: 'http://terms.test', maxBytes: 20, log: { warn() {} }, fetch: async () => ({
            status: 200, headers: {}, body: { getReader: () => ({ read: async () => ({ done: false, value: Buffer.alloc(40) }), cancel: async () => { cancelled = true; }, releaseLock() {} }) },
        }) });
        assert.strictEqual(await streamed.refresh(), null);
        assert.strictEqual(cancelled, true, 'oversized stream is cancelled');
    }

    // 6. Opt-out, non-public and noindex pages return the exact input without even fetching; a cold
    //    drill never fetches; an invalid URL never fetches.
    {
        let calls = 0;
        const linker = createLinker({ url: 'http://terms.test', fetch: async () => { calls++; return jsonResponse(DOC); } });
        const html = '<p>We use OpenVibe Connect here.</p>';
        for (const opts of [{ optOut: true }, { noindex: true }, { public: false }, { isPublic: false }, { nonPublic: true }, { visibility: 'unlisted' }, { visibility: 'private' }, { optOut: () => true }]) {
            assert.deepStrictEqual(linker.link(html, opts), { html, mentions: [] });
        }
        await tick();
        assert.strictEqual(calls, 0, 'ineligible pages do not read the registry');
        assert.strictEqual(linker.state().version, '');
        let drillCalls = 0;
        const drilled = createLinker({ url: 'http://terms.test', drill: true, fetch: async () => { drillCalls++; return jsonResponse(DOC); } });
        assert.deepStrictEqual(drilled.link(html), { html, mentions: [] });
        assert.strictEqual(await drilled.refresh(), null);
        assert.strictEqual(drilled.version(), '');
        await tick();
        assert.strictEqual(drillCalls, 0, 'drill mode never fetches');
        let invalidCalls = 0;
        const invalid = createLinker({ url: 'notaurl', fetch: async () => { invalidCalls++; return jsonResponse(DOC); } });
        assert.deepStrictEqual(invalid.link(html), { html, mentions: [] });
        assert.strictEqual(await invalid.refresh(), null);
        assert.strictEqual(invalidCalls, 0, 'a bad registry URL fetches nothing');
    }

    // 7. link() rules through the module: authored links, URLs, @handles, quotes, code and headings stay
    //    byte-for-byte; first mention per section; self/data-ov-noterms skipped; short message links once.
    {
        const linker = createLinker({ url: 'http://terms.test', fetch: async () => jsonResponse(DOC) });
        await linker.refresh();
        const authored = [
            '<p>See <a href="https://example.test/">OpenVibe Connect</a>, <blockquote>OpenVibe Connect quoted</blockquote>',
            '<code>OpenVibe Connect</code> and <pre>OpenVibe Connect</pre> and <h2>OpenVibe Connect</h2>.',
            'Raw https://openvibe.wiki/OpenVibe.Connect?a=1&amp;b=@Connect, www.openvibe.wiki/OpenVibe.Connect, /docs/OpenVibe.Connect?x=1 and @OpenVibe.Connect or mail@OpenVibe.Connect stay.</p>',
        ].join('');
        const protectedHtml = linker.link(authored, { density: 0 });
        assert.strictEqual(protectedHtml.html, authored, 'protected prose is untouched byte-for-byte');
        assert.deepStrictEqual(protectedHtml.mentions, []);
        const handles = '<p>Reach @Connect or https://example.test/Connect or /Connect now.</p>';
        assert.strictEqual(linker.link(handles, { density: 0 }).html, handles, 'a bare @handle or URL carrying a term name stays verbatim');
        assert.strictEqual(linker.link(handles, { density: 0 }).mentions.length, 0);
        const linked = linker.link('<p>First OpenVibe Connect and second OpenVibe Connect here.</p>');
        assert.strictEqual((linked.html.match(/class="ov-term"/g) || []).length, 1, 'one link per term per section by default');
        assert.deepStrictEqual(linked.mentions.map((t) => t.id), ['connect']);
        const sections = linker.link('<p>First OpenVibe Connect here.</p><h2>Next</h2><p>Again OpenVibe Connect here.</p>', { density: 0 });
        assert.strictEqual((sections.html.match(/class="ov-term"/g) || []).length, 2, 'a new section links the term again');
        const skippedSelf = linker.link('<p>OpenVibe Connect shares a port.</p>', { self: 'connect' });
        assert.ok(!/ov-term/.test(skippedSelf.html), 'the page subject is not linked to itself');
        const noterms = linker.link('<div data-ov-noterms><p>OpenVibe Connect</p></div><p>OpenVibe Connect</p>');
        assert.strictEqual((noterms.html.match(/class="ov-term"/g) || []).length, 1);
        const short = linker.link('<p>OpenVibe Connect and OpenVibe.Wiki and OpenVibe Connect again.</p><h2>More</h2><p>OpenVibe.Wiki.</p>', { short: true });
        assert.strictEqual((short.html.match(/class="ov-term"/g) || []).length, 1, 'a short message carries at most one link');
        assert.strictEqual(short.mentions.length, 1);
        const ambiguous = '<noscript>OpenVibe Connect</noscript><p>OpenVibe Connect</p>';
        assert.strictEqual(linker.link(ambiguous).html, ambiguous, 'ambiguous markup falls back to the original bytes');
        const dirty = linker.link('<p>Try Connect, then OpenVibe Wiki: OpenVibe.Wiki &amp; Connect.</p>', { density: 0 });
        assert.match(dirty.html, /data-ov-term="connect"/);
        assert.match(dirty.html, /data-ov-term="wiki"/);
        assert.ok(dirty.html.includes('&amp;'), 'entities stay as written');
        assert.deepStrictEqual(linker.jsonLd(dirty.mentions).map((x) => x['@type']), ['DefinedTerm', 'DefinedTerm']);
    }

    // 8. version() starts the background refresh when stale/failed so a site cache key recovers.
    {
        let calls = 0, clock = 5_000_000, fail = true;
        const linker = createLinker({
            url: 'http://terms.test', now: () => clock, ttlMs: 1000, retryMs: 100, log: { warn() {} },
            fetch: async () => { calls++; if (fail) throw new Error('down'); return jsonResponse({ version: 'v7', count: TERMS.length, terms: TERMS }, { etag: '"v7"' }); },
        });
        assert.strictEqual(linker.version(), '');
        await tick();
        assert.strictEqual(calls, 1);
        fail = false;
        clock += 150;
        assert.strictEqual(linker.version(), '');
        await tick();
        assert.strictEqual(calls, 2);
        assert.strictEqual(linker.version(), 'v7');
        assert.strictEqual(linker.state().hasMatcher, true);
    }

    // 9. Registry documents are complete: count must match the terms list, a mismatched/partial or
    //    count-less reply never replaces the last good links, and a genuine count 0 empty list is accepted.
    //    The page-cache version stays coherent when accepted content changes under the same/absent version.
    {
        const clock = 6_000_000;
        let at = clock, mode = 'v1';
        const docs = {
            v1: { version: 'v1', count: 2, terms: TERMS },
            short: { version: 'v2', count: 2, terms: [TERMS[0]] },
            extra: { version: 'v2', count: 1, terms: TERMS },
            emptyBad: { version: 'v2', count: 1, terms: [] },
            noCount: { version: 'v2', terms: TERMS },
            empty: { version: 'v2', count: 0, terms: [] },
            changed: { version: 'v1', count: 1, terms: [TERMS[1]] },
            noVersion: { count: 1, terms: [TERMS[0]] },
            noVersion2: { count: 1, terms: [TERMS[1]] },
            allInvalid: { version: 'v3', count: 2, terms: [{ id: '', label: 'Broken' }, null] },
            // Clean as records, but compile() links none of them: a bad deploy must not unlink every page.
            httpUrls: { version: 'v4', count: 2, terms: TERMS.map((t) => ({ ...t, url: t.url.replace('https:', 'http:') })) },
            scriptUrls: { version: 'v5', count: 2, terms: TERMS.map((t) => ({ ...t, url: 'javascript:alert(1)' })) },
            shortNames: { version: 'v6', count: 1, terms: [{ id: 'x', label: 'X', url: 'https://x.test/' }] },
        };
        const warnings = [];
        const linker = createLinker({
            url: 'http://terms.test', now: () => at, ttlMs: 1000, retryMs: 1_000_000, log: { warn: (m) => warnings.push(m) },
            fetch: async () => jsonResponse(docs[mode], { etag: `"${mode}"` }),
        });
        assert.ok(await linker.refresh());
        const goodKey = linker.version();
        assert.strictEqual(goodKey, 'v1');
        assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/);
        for (const bad of ['short', 'extra', 'emptyBad', 'noCount', 'allInvalid', 'httpUrls', 'scriptUrls', 'shortNames']) {
            mode = bad;
            at += 1001;
            const kept = await linker.refresh();
            assert.ok(kept && kept.size === 2, `${bad}: a partial/mismatched/count-less document keeps the last good matcher`);
            assert.strictEqual(linker.version(), goodKey, `${bad}: cache key stays the accepted copy's key`);
            assert.match(linker.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/, `${bad}: pages keep their links`);
        }
        assert.ok(warnings.some((m) => /partial|mismatched|unexpected document|no usable terms/.test(m)));
        // Same registry version, different accepted terms: the matcher and page-cache key change together.
        mode = 'changed';
        at += 1001;
        const changed = await linker.refresh();
        assert.ok(changed && changed.size === 1, 'new accepted terms replace the matcher');
        const changedKey = linker.version();
        assert.notStrictEqual(changedKey, goodKey, 'changed content under the same version gets a distinct page-cache key');
        assert.match(changedKey, /^v1:/, 'the version stays readable while the content key disambiguates');
        assert.match(linker.link('<p>We use OpenVibe.Wiki here.</p>').html, /data-ov-term="wiki"/);
        assert.ok(!/ov-term/.test(linker.link('<p>We use OpenVibe Connect here.</p>').html), 'old terms are no longer linked');
        // Genuine empty: count 0 and an empty list replaces the old links and changes the cache key.
        mode = 'empty';
        at += 1001;
        const emptied = await linker.refresh();
        assert.ok(emptied && emptied.size === 0, 'a genuine empty registry (count 0) is accepted');
        assert.notStrictEqual(linker.version(), changedKey);
        assert.ok(!/ov-term/.test(linker.link('<p>We use OpenVibe.Wiki here.</p>').html), 'empty registry leaves prose plain');
        // No version and no ETag: accepted content still has a non-empty, changing page-cache key.
        let nm = 'noVersion';
        const bare = createLinker({
            url: 'http://terms.test', ttlMs: 100000, retryMs: 100000, log: { warn() {} },
            fetch: async () => jsonResponse(docs[nm]),
        });
        assert.ok(await bare.refresh());
        const bareKey = bare.version();
        assert.ok(bareKey && bareKey.length > 0, 'content without version/ETag still has a cache key');
        assert.match(bare.link('<p>We use OpenVibe Connect here.</p>').html, /data-ov-term="connect"/);
        nm = 'noVersion2';
        assert.ok(await bare.refresh());
        assert.notStrictEqual(bare.version(), bareKey, 'changed content without version/ETag changes the cache key');
        assert.match(bare.link('<p>We use OpenVibe.Wiki here.</p>').html, /data-ov-term="wiki"/);
    }

    // 10. Every response body path is bounded and rejected/error/abandoned response streams are released.
    {
        let cancelled = false;
        const streamed = (read, max = 20) => ({ status: 200, headers: {}, body: {
            getReader: () => ({ read, cancel: async () => { cancelled = true; }, releaseLock() {} }),
        } });
        const linker = createLinker({ url: 'http://terms.test', maxBytes: 20, log: { warn() {} }, fetch: async () => ({
            status: 200, headers: { 'content-length': '100' }, body: {
                getReader: () => ({ read: async () => ({ done: true }), cancel: async () => { cancelled = true; }, releaseLock() {} }),
            },
        }) });
        assert.strictEqual(await linker.refresh(), null);
        assert.strictEqual(cancelled, true, 'declared oversized response cancels its body stream');

        cancelled = false;
        const failed = createLinker({ url: 'http://terms.test', maxBytes: 20, log: { warn() {} }, fetch: async () => ({
            status: 503, ok: false, headers: {}, body: { cancel: async () => { cancelled = true; } },
        }) });
        assert.strictEqual(await failed.refresh(), null);
        assert.strictEqual(cancelled, true, 'an error response releases its body stream');

        // text/arrayBuffer/json fallbacks still enforce maxBytes and release any stream they were handed.
        for (const [name, res, max] of [
            ['text', { status: 200, headers: {}, body: { cancel: async () => { cancelled = true; } }, text: async () => 'x'.repeat(100) }, 20],
            ['arrayBuffer', { status: 200, headers: {}, body: { cancel: async () => { cancelled = true; } }, arrayBuffer: async () => new Uint8Array(100) }, 20],
            ['json', { status: 200, headers: {}, body: { cancel: async () => { cancelled = true; } }, json: async () => DOC }, 20],
        ]) {
            cancelled = false;
            const l = createLinker({ url: 'http://terms.test', maxBytes: max, log: { warn() {} }, fetch: async () => res });
            assert.strictEqual(await l.refresh(), null, `${name}: oversized body is rejected`);
            assert.strictEqual(cancelled, true, `${name}: rejected response releases its body`);
        }

        // Timeout and close cancel a stream that never finishes reading.
        for (const how of ['timeout', 'close']) {
            cancelled = false;
            let finish;
            const fetch = async () => {
                const res = streamed(() => new Promise(() => {}));
                if (finish) finish();
                return res;
            };
            const l = createLinker({ url: 'http://terms.test', timeoutMs: how === 'timeout' ? 25 : 5000, log: { warn() {} }, fetch });
            const p = l.refresh();
            await tick();
            if (how === 'timeout') assert.strictEqual(await p, null);
            else { l.close(); assert.strictEqual(await p, null); }
            assert.strictEqual(cancelled, true, `${how}: abandoned stream is cancelled`);
        }
    }

    // 11. Authored link tokens and sentence context survive masking, with no unintended autolinks.
    {
        const linker = createLinker({ url: 'http://terms.test', fetch: async () => jsonResponse(DOC) });
        await linker.refresh();
        for (const [name, html] of [
            ['raw URL ending a sentence', '<p>Read https://example.test/docs. OpenVibe.Wiki is useful.</p>'],
            ['root link ending a sentence', '<p>Read /docs. OpenVibe.Wiki is useful.</p>'],
            ['handle ending a sentence', '<p>Read @OpenVibe.Wiki. OpenVibe.Wiki is useful.</p>'],
            ['bare host path', '<p>Visit openvibe.wiki/OpenVibe.Wiki now.</p>'],
            ['plain relative path', '<p>See docs/Connect and wiki/OpenVibe.Connect now.</p>'],
            ['email local part', '<p>Mail OpenVibe.Connect@example.test or mail@OpenVibe.Connect.</p>'],
            ['fragment token', '<p>Jump #OpenVibe.Wiki now.</p>'],
            ['raw URL with query and entities', '<p>Raw https://example.test/OpenVibe.Wiki?q=OpenVibe.Wiki&amp;x=1 and @OpenVibe.Wiki stay.</p>'],
        ]) {
            assert.strictEqual(linker.link(html, { density: 0 }).html, html, `${name}: authored tokens and sentence-start terms stay untouched`);
        }
        const after = linker.link('<p>Read https://example.test/docs. Connect is useful. We use Connect now.</p>', { density: 0 });
        assert.strictEqual((after.html.match(/class="ov-term"/g) || []).length, 1, 'only the later Connect is linked');
        assert.ok(after.html.startsWith('<p>Read https://example.test/docs. Connect is useful. We use <a'), `the sentence-start Connect is skipped (${after.html})`);
        assert.ok(after.html.endsWith('>Connect</a> now.</p>'));
    }

    // 12. Shared#993 review of 47c443b6: link() stays linear on hostile prose. A long unbroken run (letters, a.a.a…,
    //     a-a-a…, digits) and an unterminated tag come back quickly and unchanged; input above ov-terms' 500,000
    //     character bound is returned before any masking; prose `Word/Word` and `Term:Word` keep their links
    //     while paths, opaque schemes and comments stay protected.
    {
        const linker = createLinker({ url: 'http://terms.test', fetch: async () => jsonResponse(DOC) });
        await linker.refresh();
        for (const [name, run] of [
            ['letters', 'a'.repeat(120_000)],
            ['dotted', 'a.'.repeat(60_000)],
            ['hyphenated', 'a-'.repeat(60_000)],
            ['digits', '1'.repeat(120_000)],
            ['email-ish', 'a.'.repeat(60_000) + '@'],
            ['path-ish', 'a.'.repeat(60_000) + '/'],
            ['unterminated tags', '<a'.repeat(60_000)],
            ['above the input bound', 'a'.repeat(600_000)],
        ]) {
            const html = `<p>${run}</p>`;
            const started = Date.now();
            const out = linker.link(html, { density: 0 });
            const took = Date.now() - started;
            assert.strictEqual(out.html, html, `${name}: a long unbroken run comes back unchanged`);
            assert.deepStrictEqual(out.mentions, []);
            assert.ok(took < 2000, `${name}: a long unbroken run is linked in linear time (${took} ms)`);
        }
        const prose = linker.link('<p>Pick Connect/Wiki today.</p>', { density: 0 });
        assert.match(prose.html, /<p>Pick <a [^>]*data-ov-term="connect"[^>]*>Connect<\/a>\/Wiki today\.<\/p>/, `Word/Word is prose, not a path (${prose.html})`);
        const colon = linker.link('<p>We use Connect:Wiki now.</p>', { density: 0 });
        assert.match(colon.html, /use <a [^>]*data-ov-term="connect"[^>]*>Connect<\/a>:Wiki now/, `an unknown scheme-like word:word is prose (${colon.html})`);
        for (const [name, html] of [
            ['lowercase directory path', '<p>See docs/Connect now.</p>'],
            ['opaque mailto scheme', '<p>Write mailto:Connect@example.test now.</p>'],
            ['urn scheme', '<p>Cite urn:Connect:1 now.</p>'],
            ['comment with an apostrophe', "<!-- don't --><p>Raw https://example.test/Connect stays.</p>"],
            ['unterminated comment', '<p>Raw https://example.test/Connect</p><!-- Connect'],
        ]) {
            assert.strictEqual(linker.link(html, { density: 0 }).html, html, `${name}: stays byte-for-byte`);
        }
    }

    // 13. Bodies under the cap are read in full on every bounded path, and a Node-stream body (async-iterable, no
    //     getReader, as from node-fetch v2) is read with the cap instead of buffered whole through arrayBuffer().
    {
        const text = JSON.stringify(DOC);
        const parts = [text.slice(0, 7), text.slice(7, 40), text.slice(40)];
        const max = Buffer.byteLength(text);
        let reads = 0;
        const reader = createLinker({ url: 'http://terms.test', maxBytes: max, fetch: async () => {
            let n = 0;
            return { status: 200, headers: {}, body: { getReader: () => ({
                read: async () => (n < parts.length ? { done: false, value: Buffer.from(parts[n++]) } : { done: true }),
                cancel: async () => {}, releaseLock() {},
            }) } };
        } });
        const viaReader = await reader.refresh();
        assert.ok(viaReader && viaReader.size === 2, 'a stream exactly at the cap is read in full');
        let buffered = false;
        const iterable = createLinker({ url: 'http://terms.test', maxBytes: max, fetch: async () => ({
            status: 200, headers: {},
            body: { async *[Symbol.asyncIterator]() { for (const p of parts) { reads++; yield Buffer.from(p); } } },
            arrayBuffer: async () => { buffered = true; return new Uint8Array(0); },
        }) });
        const viaIterable = await iterable.refresh();
        assert.ok(viaIterable && viaIterable.size === 2, 'an async-iterable body under the cap is read in full');
        assert.strictEqual(reads, parts.length);
        assert.strictEqual(buffered, false, 'the bounded stream is preferred over arrayBuffer()');
        assert.match(iterable.link('<p>We use OpenVibe Connect here.</p>').html, /class="ov-term"/);

        let pulled = 0, destroyed = false;
        const endless = createLinker({ url: 'http://terms.test', maxBytes: 100, log: { warn() {} }, fetch: async () => ({
            status: 200, headers: {},
            body: {
                async *[Symbol.asyncIterator]() { for (;;) { pulled++; yield Buffer.alloc(40, 0x20); } },
                destroy() { destroyed = true; },
            },
            arrayBuffer: async () => { buffered = true; throw new Error('read the whole body'); },
        }) });
        assert.strictEqual(await endless.refresh(), null, 'an oversized async-iterable body is refused');
        assert.strictEqual(buffered, false, 'the oversized body never goes through arrayBuffer()');
        assert.ok(pulled <= 4, `reading stops at the cap (${pulled} chunks pulled)`);
        assert.strictEqual(destroyed, true, 'the refused Node stream is destroyed');
    }

    // 14. The same accepted terms written out differently under one version keep the page-cache key and the
    //     compiled matcher: whitespace, key order and a dropped invalid term are not a content change.
    {
        let at = 7_000_000, body = JSON.stringify(DOC);
        const linker = createLinker({
            url: 'http://terms.test', now: () => at, ttlMs: 1000, log: { warn() {} },
            fetch: async () => ({ status: 200, headers: {}, text: async () => body }),
        });
        await linker.refresh();
        assert.strictEqual(linker.version(), 'v1');
        const reordered = TERMS.map((t) => Object.fromEntries(Object.entries(t).reverse()));
        body = JSON.stringify({ terms: [...reordered, { id: '', label: 'dropped' }], count: 3, version: 'v1' }, null, 4);
        at += 1001;
        const same = await linker.refresh();
        assert.ok(same && same.size === 2);
        assert.strictEqual(linker.version(), 'v1', 'a differently written identical registry keeps its page-cache key');
        assert.strictEqual(linker.state().compiles, 1, 'and reuses the compiled matcher');
        body = JSON.stringify({ version: 'v1', count: 1, terms: [TERMS[1]] });
        at += 1001;
        await linker.refresh();
        assert.match(linker.version(), /^v1:/, 'a real content change under the same version still changes the key');
        assert.strictEqual(linker.state().compiles, 2);
    }

    console.log('ov-terms-linker: background registry lifecycle, failures/ETag/bounds, opt-out gates and all ov-terms link rules passed');
})().catch((err) => { console.error(err); process.exit(1); });
