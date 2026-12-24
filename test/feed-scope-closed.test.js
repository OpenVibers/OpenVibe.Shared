'use strict';

// Actual widget in a local DOM. Every response is an inert public fixture (including an
// older Frame that doesn't filter). Focus calls are observed here; not browser geometry.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const instant = new Date(2026, 2, 8, 12).getTime();
class FixtureDate extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
}
const time = new FixtureDate().toISOString();
const rows = [
    ['deal', 'deals'], ['video', 'video'], ['stream', 'video'], ['clip', 'video'],
].map(([kind, site], i) => ({ id: 'fixture:' + i, title: 'Public paper ' + kind, text: 'paper', at: time, kind, site,
    actor: { name: 'Example' }, url: 'https://example.test/' + kind }));
const page = (items, next_cursor = null) => ({ ok: true, json: async () => ({ items, next_cursor }) });
const videoScope = { kinds: ['video', 'clip'], sites: ['video'], glimpse: 1 };
const route = (url) => url.pathname.split('/').pop();

function fixture(opts, state = 'legacy') {
    const { document, Event, HTMLElement } = parseHTML('<!doctype html><html><head></head><body><div id="feed"></div></body></html>').window;
    const el = document.getElementById('feed'), urls = [];
    let missing = 0, fallback = 0, focus = null, observer = null, href = 'http://127.0.0.1:49009/video';
    HTMLElement.prototype.focus = function () { focus = this; };
    HTMLElement.prototype.getBoundingClientRect = () => ({ top: 1200 });
    const win = {
        document, URL, URLSearchParams, AbortController, Date: FixtureDate, navigator: {}, clearTimeout,
        location: { get href() { return href; }, set href(value) { href = new URL(value, href).href; } }, innerHeight: 900,
        setTimeout: (fn, ms) => state === 'timeout' && ms === 15000 ? setImmediate(fn) : setTimeout(fn, ms),
        IntersectionObserver: class { constructor(cb) { observer = cb; } observe() {} unobserve() {} },
        fetch: async (url, init) => {
            const u = new URL(url);
            assert.equal(u.origin, 'http://127.0.0.1:49009');
            urls.push(u);
            if (route(u) === 'examples') return { ok: true, json: async () => ({ examples: [{ text: 'Unrelated author' }] }) };
            if (typeof state === 'function') return state(u);
            if (state === 'failed') return { ok: false };
            if (state === 'rejected') throw new Error('fixture backhaul failure');
            if (state === 'timeout') return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('fixture timeout')), { once: true }));
            const items = state === 'empty' ? [] : state === 'legacy-other' ? [rows[0]]
                : state === 'paged' && u.searchParams.has('cursor') ? [rows[0], rows[3]] : rows;
            const next = state === 'paged' && route(u) === 'feed' && !u.searchParams.has('cursor') ? 'next-page' : null;
            return { ok: true, json: async () => ({ items, next_cursor: next }) };
        },
    };
    win.window = win;
    vm.runInNewContext(source, win, { filename: 'ov-home.js' });
    const handle = win.OpenVibeHome.feed(el, {
        frameBase: 'http://127.0.0.1:49009/api/frame', siteLines: false, views: false,
        user: { id: 1, username: 'fixture' }, token: 'inert-fixture',
        onSearch: (q) => handle.search(q), ...opts,
        feedMissing: () => { missing++; el.textContent = 'Wider host replacement'; },
        onMore: opts.onMore === false ? undefined : () => { fallback++; el.textContent = 'Wider host page'; },
    });
    const cards = () => [...new Set([...el.querySelectorAll('.ovfd-list a[href]')].map((a) => a.href)
        .filter((u) => u.startsWith('https://example.test/')).map((u) => new URL(u).pathname.slice(1)))];
    return { el, handle, urls, cards, focus: () => focus, location: () => win.location.href,
        pending: () => !!observer, fallbacks: () => [missing, fallback], mode: (s) => { state = s; },
        click: (btn) => btn.dispatchEvent(new Event('click', { bubbles: true })), next: () => observer([{ isIntersecting: true }]),
        scroll: () => document.dispatchEvent(new Event('scroll')) };
}

let failures = 0;
async function check(name, fn) {
    try { await fn(); console.log('  passed:', name); }
    catch (err) { failures++; console.error('  failed:', name, err.message); }
}

(async () => {
    for (const opts of [
        { kinds: [], sites: ['deals'] }, { kinds: ['Not A Kind'], sites: ['video'] },
        { kinds: ['notakind'], sites: ['video'] }, { kinds: null, sites: ['video'] },
        { kinds: ['video'], sites: null }, { kinds: 'video', sites: ['video'] },
        { kinds: ['video'], sites: [] }, { kinds: ['video'], sites: ['Not.A.Site'] },
        { kinds: [], sites: [] }, { sites: 'video' },
    ]) await check('closed ' + JSON.stringify(opts), async () => {
        const x = fixture(opts);
        await tick();
        const example = x.el.querySelector('.ovfd-ex');
        if (example) x.click(example); // core ordinary UI entry point if accidentally present
        await x.handle.search('paper');
        const searchCards = x.cards();
        await x.handle.search('');
        await tick();
        assert.deepEqual(x.urls.map(route), [], 'no examples, feed, search or retry request when closed');
        assert.deepEqual(searchCards, []);
        assert.deepEqual(x.cards(), []);
        assert.equal(x.handle.query, '');
        assert.deepEqual(x.fallbacks(), [0, 0]);
        assert.equal(x.pending(), false);
        assert.equal(x.el.querySelector('.ovfd-more').textContent, 'Nothing here yet.');
        assert.equal(example, null, 'no misleading clickable examples');
    });
    for (const mode of ['empty', 'legacy-other']) await check('successful empty scoped glimpse (' + mode + ')', async () => {
        const x = fixture({ kinds: ['video'], glimpse: 2 }, mode);
        await tick();
        assert.deepEqual(x.fallbacks(), [0, 0]);
        assert.deepEqual(x.cards(), []);
        assert.equal(x.el.querySelector('.ovfd-more').textContent, 'Nothing here yet.');
        assert.equal(x.el.querySelector('.ovfd-glimpse-more'), null);
    });
    for (const mode of ['failed', 'rejected', 'timeout']) await check('scoped failure, then scoped Retry (' + mode + ')', async () => {
        const x = fixture({ kinds: ['video'], sites: ['video'], glimpse: 1 }, mode);
        await tick();
        assert.equal(x.el.querySelector('.ovfd-more p').textContent, 'That did not load.');
        assert.deepEqual(x.fallbacks(), [0, 0]);
        x.mode('legacy');
        x.click(x.el.querySelector('.ovfd-more button'));
        await tick();
        for (const u of x.urls.filter(u=>route(u) === 'feed')) {
            assert.equal(u.searchParams.get('kinds'), 'video');
            assert.equal(u.searchParams.get('sites'), 'video');
        }
        assert.deepEqual(x.cards(), ['video']);
    });
    await check('scoped Show more expands, re-focuses and pages with the original scope', async () => {
        const kinds = ['badkind', 'video', 'stream', 'clip'], sites = ['video'];
        const x = fixture({ kinds, sites, allLabel: 'All videos', glimpse: 1, moreHref: '/global' }, 'paged');
        await tick();
        assert.equal(x.el.querySelector('.ovfd-chips').hidden, true);
        const show = x.el.querySelector('.ovfd-glimpse-more');
        assert.ok(show);
        kinds.splice(0, kinds.length, 'deal'); sites.splice(0, sites.length, 'deals');
        x.click(show);
        await tick();
        assert.equal(x.location(), 'http://127.0.0.1:49009/video');
        assert.deepEqual(x.fallbacks(), [0, 0], 'generic callback/link is not used');
        assert.equal(x.el.querySelector('.ovfd-glimpse-more'), null);
        assert.equal(x.el.querySelector('.ovfd-chips').hidden, false);
        assert.equal(x.focus()?.textContent.trim(), 'All videos');
        assert.ok([...x.el.querySelectorAll('.ovfd-chip')].some(el => el.textContent.trim() === 'Streams'));
        assert.equal(x.cards().includes('deal'), false);
        x.scroll();
        await tick();
        assert.ok(x.urls.some(u => u.searchParams.get('cursor') === 'next-page'), 'scroll requests the next scoped page');
        const pages = x.urls.length;
        x.next();
        await tick();
        assert.equal(x.urls.length, pages, 'observer after the last page cannot reload or duplicate it');
        assert.ok(x.cards().includes('clip'));
        for (const u of x.urls.filter(u=>route(u) === 'feed')) {
            assert.equal(u.searchParams.get('kinds'), 'video,stream,clip');
            assert.equal(u.searchParams.get('sites'), 'video');
        }
        x.mode('failed');
        await x.handle.search('paper'); // filtered previously loaded results
        assert.ok(x.cards().length && x.cards().every(k => k !== 'deal'));
        x.mode('legacy');
        await x.handle.search(''); await tick();
        assert.ok(x.cards().length && x.cards().every(k => k !== 'deal'));
        assert.equal(x.urls.findLast(u => route(u) === 'feed').searchParams.get('sites'), 'video');
        const chip = (name) => [...x.el.querySelectorAll('.ovfd-chip')].find(el => el.textContent.trim() === name);
        x.click(chip('Streams')); await tick();
        assert.deepEqual(x.cards(), ['stream']);
        assert.equal(x.urls.findLast(u => route(u) === 'feed').searchParams.get('kind'), 'stream');
        x.click(chip('Following')); await tick();
        const following = x.urls.findLast(u => route(u) === 'feed').searchParams;
        assert.deepEqual([following.get('following'), following.get('kinds'), following.get('sites')], ['1','video,stream,clip','video']);
        assert.ok(x.cards().length && x.cards().every(k => k !== 'deal'));
    });
    await check('sites-only glimpse expands and IntersectionObserver loads the next scoped page', async () => {
        const x = fixture({ sites: ['video'], allLabel: 'This site only', glimpse: 1, onMore: false }, 'paged');
        await tick();
        x.click(x.el.querySelector('.ovfd-glimpse-more'));
        await tick();
        assert.equal(x.focus()?.textContent.trim(), 'This site only');
        x.next(); await tick();
        const next = x.urls.find(u => u.searchParams.get('cursor') === 'next-page');
        assert.ok(next);
        assert.equal(next.searchParams.get('sites'), 'video');
        assert.equal(next.searchParams.has('kinds'), false);
        assert.ok(x.cards().length && x.cards().every(k => k !== 'deal'));
    });
    await check('scoped examples exclude global authors and kinds and keep search accessible', async () => {
        let opened = 0;
        for (const opts of [videoScope, { sites: ['video'] }]) {
            const x = fixture({ ...opts, glimpse: 0, searchButton: () => opened++ });
            await tick();
            assert.doesNotMatch(x.el.querySelector('.ovfd-examples').textContent, /Unrelated author|photos|live/i);
            assert.ok(!x.urls.some(u => route(u) === 'examples'));
            x.click(x.el.querySelector('.ovfd-searchbtn'));
        }
        assert.equal(opened, 2);
        const global = fixture({});
        await tick();
        assert.match(global.el.querySelector('.ovfd-examples').textContent, /Unrelated author/);
    });
    const wideKinds = ['video', 'clip', 'stream', 'pic', 'deal', 'news', 'poll', 'paste'];
    for (const size of [6, 7, 8]) await check('From today and every kind are reachable with ' + size + ' kinds', async () => {
        const kinds = wideKinds.slice(0, size);
        const x = fixture({ kinds });
        await tick();
        const examples = [...x.el.querySelectorAll('.ovfd-ex')];
        assert.equal(examples.length, 6);
        assert.ok(examples.some(b => b.textContent === 'From today'), 'reserve one of six shortcuts for From today');
        const tabs = [...x.el.querySelectorAll('[role="tab"]')].slice(2); // after All and Following
        for (const tab of tabs) { x.click(tab); await tick(); }
        assert.deepEqual(x.urls.map(u => u.searchParams.get('kind')).filter(Boolean).sort(), kinds.sort());
    });
    // Mimic Network's literal title/body search. The feed fixture deliberately ignores
    // its filters, so the widget must also check kind, site and timestamp on the reply.
    const midnight = new FixtureDate(); midnight.setHours(0, 0, 0, 0);
    const tomorrow = new Date(midnight); tomorrow.setDate(tomorrow.getDate() + 1);
    const card = (name, kind, at, site = 'video', text = '') => ({ id: name, title: name, text, kind, site,
        at: new Date(at).toISOString(), url: 'https://example.test/' + name });
    const papers = [
        card('Harbour', 'video', midnight),
        card('Encore', 'clip', tomorrow.getTime() - 1),
        card('Archives', 'video', midnight.getTime() - 1, 'video', 'From today'),
        card('Trailer', 'clip', tomorrow, 'video', 'Video'),
        card('Offer', 'deal', midnight, 'video', 'Clip'),
        card('Elsewhere', 'clip', midnight, 'other', 'Video'),
    ];
    const literal = u => route(u) === 'search'
        ? page(papers.filter(x => (x.title + ' ' + x.text).toLowerCase().includes(u.searchParams.get('q').toLowerCase())))
        : page(papers);
    const shortcut = (x, label) => x.click([...x.el.querySelectorAll('.ovfd-ex')].find(b => b.textContent === label));
    for (const [label, expected] of [
        ['Video', ['Harbour', 'Archives']], ['Clip', ['Encore', 'Trailer']], ['From today', ['Harbour', 'Encore']],
    ]) await check(label + ' shortcut uses scoped card metadata', async () => {
        const x = fixture({ ...videoScope, glimpse: 0 }, literal);
        await tick();
        shortcut(x, label); await tick();
        assert.deepEqual(x.cards(), expected);
        const u = x.urls.at(-1);
        assert.equal(route(u), 'feed');
        assert.equal(u.searchParams.has('q'), false);
        assert.equal(u.searchParams.get('sites'), 'video');
        if (label === 'From today') assert.equal(u.searchParams.get('kinds'), 'video,clip');
        else assert.equal(u.searchParams.get('kind'), label.toLowerCase());
        // Typing the same label is still a literal search (including the decoys).
        await x.handle.search(label);
        assert.equal(x.urls.at(-1).searchParams.get('q'), label);
        assert.equal(route(x.urls.at(-1)), 'search');
        assert.deepEqual(x.cards(), label === 'Video' ? ['Trailer'] : label === 'Clip' ? [] : ['Archives']);
    });
    await check('shortcut paging and Retry keep their own filter and cursor', async () => {
        const x = fixture(videoScope, () => page([papers[0]]));
        await tick(); x.click(x.el.querySelector('.ovfd-glimpse-more'));
        x.mode(() => page([papers[1]], 'next-clip'));
        shortcut(x, 'Clip'); await tick();
        const action = label => [...x.el.querySelectorAll('button')].find(b => b.textContent === label);
        assert.deepEqual(x.cards(), ['Encore']);
        x.mode('failed');
        assert.ok(action('Show more'), 'there is another page of clips');
        x.click(action('Show more')); await tick();
        assert.deepEqual(x.cards(), ['Encore']);
        assert.ok(action('Retry'));
        const failed = x.urls.at(-1);
        assert.equal(failed.searchParams.get('kind'), 'clip');
        assert.equal(failed.searchParams.get('sites'), 'video');
        assert.equal(failed.searchParams.get('cursor'), 'next-clip');
        x.mode(() => page([papers[1], papers[3], papers[5]]));
        x.click(action('Retry')); await tick();
        assert.equal(x.urls.at(-1).href, failed.href);
        assert.deepEqual(x.cards(), ['Encore', 'Trailer']);
        assert.equal(x.el.querySelectorAll('.ovfd-list .ovfd-card').length, 2, 'a repeated clip is drawn only once');
        x.click(x.el.querySelector('[aria-label="Clear feed search"]')); await tick();
        assert.deepEqual(x.cards(), ['Harbour']);
        x.mode('failed');
        shortcut(x, 'From today'); await tick();
        assert.ok(action('Retry'), 'a failed first page offers Retry');
        x.mode(() => page([papers[2], papers[3], papers[4], papers[5]]));
        x.click(action('Retry')); await tick();
        assert.deepEqual(x.cards(), []);
        assert.match(x.el.querySelector('.ovfd-results').textContent, /0 results/);
        assert.equal(action('Retry'), undefined, 'a successful empty result is final');
    });
    await check('From today can page past an older live card and discard a late shortcut reply', async () => {
        const x = fixture({ sites: ['video'] }, () => page([]));
        await tick();
        const oldLive = { ...card('Broadcast', 'live', midnight.getTime() - 1), live_now: true };
        x.mode(() => page([oldLive, papers[0]], 'more-today'));
        shortcut(x, 'From today'); await tick();
        assert.deepEqual(x.cards(), ['Harbour']);
        const pending = Promise.withResolvers();
        x.mode(() => pending.promise);
        x.click([...x.el.querySelectorAll('.ovfd-results button')].find(b => b.textContent === 'Show more'));
        const u = x.urls.at(-1);
        assert.equal(u.searchParams.get('cursor'), 'more-today');
        assert.equal(u.searchParams.get('sites'), 'video');
        assert.equal(u.searchParams.has('kinds'), false);
        x.mode(literal);
        await x.handle.search('video');
        pending.resolve(page([papers[1]])); await tick();
        assert.deepEqual(x.cards(), ['Trailer'], 'late shortcut reply cannot replace typed results');
    });
    await check('a scoped standalone feed can search an example and clear it', async () => {
        const x = fixture({ ...videoScope, onSearch: undefined }, () => page([rows[1]]));
        await tick();
        x.click(x.el.querySelector('.ovfd-glimpse-more'));
        const example = x.el.querySelector('.ovfd-ex');
        x.mode(() => page([]));
        x.click(example); await tick();
        assert.equal(x.handle.query, example.textContent);
        assert.deepEqual(x.cards(), []);
        x.click(x.el.querySelector('[aria-label="Clear feed search"]')); await tick();
        assert.equal(x.handle.query, '');
        assert.deepEqual(x.cards(), ['video']);
    });
    const cursors = x => x.urls.filter(u => route(u) === 'feed').map(u => u.searchParams.get('cursor'));
    for (const [name, items] of [['success', [rows[3]]], ['empty', []], ['filtered', [rows[0]]]]) {
        await check('Show more preserves the cards and cursor through ' + name + ', failure and Retry', async () => {
            const x = fixture(videoScope, () => page([rows[1]], 'second'));
            await tick();
            const card = x.el.querySelector('.ovfd-list').firstElementChild;
            x.mode(() => page(items, 'third'));
            x.click(x.el.querySelector('.ovfd-glimpse-more'));
            await tick();
            assert.ok(x.el.querySelector('.ovfd-list').firstElementChild === card, 'keep the visible card');
            assert.deepEqual(cursors(x), [null, 'second']);
            const visible = items.includes(rows[3]) ? ['video', 'clip'] : ['video'];
            assert.deepEqual(x.cards(), visible);
            x.mode('failed');
            x.next(); await tick();
            assert.deepEqual(x.cards(), visible);
            x.mode(() => page([rows[3]]));
            x.click(x.el.querySelector('.ovfd-more button'));
            await tick();
            assert.deepEqual(cursors(x), [null, 'second', 'third', 'third']);
            assert.deepEqual(x.cards(), ['video', 'clip']);
            assert.ok(x.el.querySelector('.ovfd-list').firstElementChild === card);
        });
    }
    await check('a failed Show more keeps the glimpse visible and retries its continuation', async () => {
        const x = fixture(videoScope, () => page([rows[1]], 'second'));
        await tick();
        x.mode('failed');
        x.click(x.el.querySelector('.ovfd-glimpse-more')); await tick();
        assert.deepEqual(x.cards(), ['video']);
        assert.deepEqual(cursors(x), [null, 'second']);
        x.mode(() => page([rows[3]]));
        x.click(x.el.querySelector('.ovfd-more button')); await tick();
        assert.deepEqual(cursors(x), [null, 'second', 'second']);
        assert.deepEqual(x.cards(), ['video', 'clip']);
    });
    await check('Show more reveals the rest of the last page without requesting page one again', async () => {
        const x = fixture(videoScope, () => page([rows[1], rows[3]]));
        await tick();
        assert.deepEqual(x.cards(), ['video']);
        x.click(x.el.querySelector('.ovfd-glimpse-more'));
        await tick();
        assert.deepEqual(x.cards(), ['video', 'clip']);
        assert.deepEqual(cursors(x), [null]);
        assert.match(x.el.querySelector('.ovfd-more').textContent, /caught up/);
    });
    await check('expanded search ignores pending pages, pauses scroll and observation, and resumes on Clear', async () => {
        const x = fixture(videoScope, () => page([rows[1]], 'second'));
        await tick();
        const pending = Promise.withResolvers();
        x.mode(() => pending.promise);
        x.click(x.el.querySelector('.ovfd-glimpse-more'));
        x.mode(() => page([rows[3]]));
        await x.handle.search('clip');
        assert.deepEqual(x.cards(), ['clip']);
        const requests = x.urls.length;
        pending.resolve(page([rows[1]], 'stale'));
        await tick();
        x.scroll(); await tick(); x.next(); await tick();
        assert.equal(x.urls.length, requests, 'no repeat search or page request');
        assert.deepEqual(x.cards(), ['clip']);
        const staleSearch = Promise.withResolvers();
        x.mode(() => staleSearch.promise);
        const old = x.handle.search('older');
        x.mode(() => page([rows[3]], 'third'));
        await x.handle.search('');
        await tick();
        staleSearch.resolve(page([]));
        await old;
        assert.deepEqual(cursors(x), [null, 'second', 'second']);
        assert.deepEqual(x.cards(), ['video', 'clip']);
        x.mode(() => page([]));
        x.next(); await tick();
        assert.deepEqual(cursors(x), [null, 'second', 'second', 'third']);
    });
    await check('unscoped Show more keeps its callback or href', async () => {
        const callback = fixture({ glimpse: 1 });
        await tick(); callback.click(callback.el.querySelector('.ovfd-glimpse-more'));
        assert.deepEqual(callback.fallbacks(), [0, 1]);
        const link = fixture({ glimpse: 1, moreHref: '/wider', onMore: false });
        await tick(); link.click(link.el.querySelector('.ovfd-glimpse-more'));
        assert.equal(link.location(), 'http://127.0.0.1:49009/wider');
    });
    process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
