'use strict';
/** openvibe-shared/shipped: the network changelog rendered as DOM nodes (never HTML), hidden when empty or failing. */
const assert = require('assert');
const { parseHTML } = require('linkedom');

const { window, document } = parseHTML('<!doctype html><html><head></head><body><div id="s"></div><div id="n"></div><a id="pill" href="/updates"></a><div id="log"></div></body></html>');
globalThis.window = window; globalThis.document = document;
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });   // the load-time scan never reaches the network
const shipped = require('../shipped');
const shippedCss = require('fs').readFileSync(require('path').join(__dirname, '..', 'shipped.css'), 'utf8');

const data = {
    entries: [
        { service: 'live', subject: 'Fix <img src=x onerror=alert(1)> in chat', url: 'https://github.com/OpenVibers/OpenVibe.Live/commit/abc', deployed_at: new Date(Date.now() - 3 * 3600e3).toISOString(), major: false },
        { service: 'tools', subject: 'Recent tools in the launcher', url: 'javascript:alert(1)', deployed_at: new Date().toISOString(), major: true },
    ],
    latest_post: { title: 'Patch notes: Recent tools', url: 'https://openvibe.blog/@openvibe/patch-notes-recent-tools' },
};

(async () => {
    const node = document.getElementById('s');
    shipped.render(node, data, { limit: 5 });
    assert.strictEqual(node.hidden, false);
    assert.strictEqual(node.querySelector('h3').textContent, "What's new");
    const items = node.querySelectorAll('li');
    assert.strictEqual(items.length, 2);
    assert.strictEqual(node.querySelectorAll('img').length, 0, 'commit text is text, never markup');
    assert.ok(items[0].textContent.includes('<img src=x'));
    assert.strictEqual(items[0].querySelector('.ov-shipped-site').textContent, 'Live', 'network-wide: each line names its site');
    // Every site reads as its name, never as a lowercase id next to capitalised ones (the owner saw "space", "actor").
    for (const [id, name] of [['space', 'Space'], ['services', 'Services'], ['actor', 'Actor'], ['vip', 'VIP'], ['openre', 'OpenRe.Stream'], ['media-hub', 'Video'], ['brand-new', 'Brand New']]) {
        assert.strictEqual(shipped.siteName(id), name, id);
    }
    assert.strictEqual(items[1].querySelector('a'), null, 'a non-https link is not a link');
    assert.ok(items[0].querySelector('time').textContent.endsWith('h ago'));
    assert.strictEqual(node.querySelector('.ov-shipped-notes').getAttribute('href'), data.latest_post.url);
    // 4.53.1: the patch-notes link under the list wraps on a narrow screen (a whole post title ran past 320 px).
    assert.ok(shippedCss.includes('.ov-shipped-links .ov-shipped-notes{white-space:normal;min-width:0;overflow-wrap:anywhere}'), 'the long notes link may wrap');
    assert.ok(/\.ov-shipped-n\{(?![^}]*opacity)[^}]*\}/.test(shippedCss), 'a chip\'s count keeps the chip\'s full colour (axe color-contrast on /updates, 4.227.0)');

    const one = document.getElementById('n');
    shipped.render(one, data, { service: 'live', title: '' });
    assert.strictEqual(one.querySelector('h3'), null);
    assert.strictEqual(one.querySelector('.ov-shipped-site'), null, 'one site: no site labels');
    shipped.render(one, { entries: [] }, {});
    assert.strictEqual(one.hidden, true, 'nothing shipped: hidden');

    // mount(): the request, and a failure hides the element.
    let asked = null;
    globalThis.fetch = async (url) => { asked = url; return { ok: true, json: async () => data }; };
    await shipped.mount('#s', { service: 'live', limit: 3 });
    assert.strictEqual(asked, 'https://openvibe.network/api/v1/changelog?service=live&limit=9', 'the Network proxy every site\'s CSP already allows (three times the list: pin bumps are passed over)');
    globalThis.fetch = async () => { throw new Error('offline'); };
    const failed = await shipped.mount('#n', {});
    assert.strictEqual(failed.hidden, true);
    assert.ok(document.getElementById('ov-shipped-style'), 'styles injected once');

    // latest: the one-liner keeps the element's own link and never renders markup.
    const pill = document.getElementById('pill');
    shipped.renderLatest(pill, data, { service: 'live' });
    assert.strictEqual(pill.hidden, false);
    assert.strictEqual(pill.getAttribute('href'), '/updates');
    assert.ok(/Shipped · /.test(pill.textContent) && pill.querySelector('b').textContent.startsWith('Fix <img'));
    assert.strictEqual(pill.querySelectorAll('img').length, 0);
    assert.ok(pill.querySelector('time[data-ov-ago]'));
    shipped.renderLatest(pill, { entries: [] }, {});
    assert.strictEqual(pill.hidden, true, 'nothing shipped: the pill hides');
    const net = document.createElement('a');
    shipped.renderLatest(net, data, {});
    assert.ok(net.textContent.includes('Live shipped'), 'network-wide: the pill names the site');

    // list: an "All updates" link only for a local or https path.
    shipped.render(one, data, { service: 'live', more: '/updates' });
    assert.strictEqual(one.querySelector('.ov-shipped-links a').getAttribute('href'), '/updates');
    shipped.render(one, data, { service: 'live', more: 'javascript:alert(1)' });
    assert.ok(![...one.querySelectorAll('.ov-shipped-links a')].some((a) => /javascript/.test(a.getAttribute('href'))));

    // log: day groups continue across pages; the site label only network-wide.
    const box = document.createElement('div');
    const at = (h) => new Date(Date.UTC(2026, 8, 24, h)).toISOString();
    shipped.appendDays(box, [{ service: 'live', sha: 'a'.repeat(40), short: 'aaaaaaa', subject: 'one', author: 'OpenVibers', deployed_at: at(12), url: 'https://github.com/x/y/commit/a' }], true);
    shipped.appendDays(box, [{ service: 'tools', sha: 'b'.repeat(40), subject: 'two', deployed_at: at(11), url: 'https://github.com/x/y/commit/b' }], true);
    assert.strictEqual(box.querySelectorAll('.ov-shipped-day').length, 1, 'the same day continues');
    assert.strictEqual(box.querySelectorAll('.ov-shipped-entry').length, 2);
    assert.strictEqual(box.querySelectorAll('.ov-shipped-site').length, 2);
    assert.ok(!box.querySelector('.ov-shipped-meta').textContent.includes('OpenVibers'), 'the account every commit shares is not named on each row (4.47.2)');
    assert.strictEqual(box.querySelectorAll('.ov-shipped-hash')[1].textContent, 'bbbbbbb', 'short sha from the full sha');

    // 4.178: a row says its kind, its plain words (the subject as its title) and up to two areas; internal work
    // gathers in one counted fold at the end of its day, and pin bumps keep their own grouped row.
    const tagged = document.createElement('div');
    shipped.appendDays(tagged, [
        { service: 'chat', sha: 'e'.repeat(40), subject: 'Onboarding when joining a server (#441)', plain: 'Joining a server shows its rules first', kind: 'new', areas: ['Chat', 'Moderation', 'Phone'], deployed_at: at(9) },
        { service: 'chat', sha: 'f'.repeat(40), subject: 'workspace test: shell channel (#441)', kind: 'internal', deployed_at: at(9) },
        { service: 'chat', sha: '1'.repeat(40), subject: 'refactor the feed store (#442)', kind: 'internal', deployed_at: at(8) },
    ], false);
    const taggedRow = tagged.querySelector('.ov-shipped-day > .ov-shipped-entries > .ov-shipped-entry');
    assert.strictEqual(taggedRow.getAttribute('data-kind'), 'new');
    assert.strictEqual(taggedRow.querySelector('.ov-shipped-kind').textContent, 'New');
    assert.ok(taggedRow.querySelector('.ov-shipped-text').textContent.includes('Joining a server shows its rules first'), 'plain words');
    assert.strictEqual(taggedRow.querySelector('.ov-shipped-text').getAttribute('title'), 'Onboarding when joining a server (#441)');
    assert.strictEqual(taggedRow.querySelectorAll('.ov-shipped-areas span').length, 2, 'two areas at most');
    const house = tagged.querySelector('.ov-shipped-house');
    assert.ok(house, 'a housekeeping fold');
    assert.strictEqual(house.querySelector('summary').textContent, '2 housekeeping changes (library updates and internal work)');
    assert.strictEqual(house.querySelectorAll('.ov-shipped-entry').length, 2, 'every internal change is in it, counted');

    // 4.47.2: the same change on many sites is one row, across "Load more" pages too.
    const g = document.createElement('div');
    const pin = (svc, n, h) => ({ service: svc, sha: String(n).repeat(40).slice(0, 40), subject: `openvibe-shared v4.45.0 (was v4.43.0) (#${n})`, author: 'OpenVibers', deployed_at: at(h), url: `https://github.com/x/${svc}/commit/${n}` });
    shipped.appendDays(g, [pin('fun', 9, 17), { service: 'trade', sha: 'c'.repeat(40), subject: 'Touch targets on phones (fleet audit) (#141)', author: 'Someone', deployed_at: at(17), url: 'https://github.com/x/t/commit/c' }, pin('chat', 252, 17)], true);
    shipped.appendDays(g, [pin('cam', 7, 16), { service: 'search', sha: 'd'.repeat(40), subject: 'Touch targets on phones (fleet audit) (#139)', deployed_at: at(16), url: 'https://github.com/x/s/commit/d' }], true);
    const rows = g.querySelectorAll('.ov-shipped-entries > .ov-shipped-entry');
    assert.strictEqual(g.querySelectorAll('.ov-shipped-day > .ov-shipped-entries > .ov-shipped-entry').length, 2, 'five commits, two changes');
    assert.strictEqual(g.querySelector('.ov-shipped-group .ov-shipped-text').firstChild.textContent, 'Shared 4.45.0 reached 3 sites');
    assert.strictEqual(g.querySelector('.ov-shipped-group .ov-shipped-count').textContent, '3');
    assert.strictEqual(g.querySelector('.ov-shipped-notes').getAttribute('href'), 'https://github.com/OpenVibers/OpenVibe.Shared/blob/v4.45.0/CHANGELOG.md');
    assert.strictEqual(g.querySelectorAll('.ov-shipped-group .ov-shipped-fold .ov-shipped-entry').length, 5, 'every commit is still one tap away');
    assert.ok(rows.length >= 2 && [...g.querySelectorAll('.ov-shipped-group .ov-shipped-text')].some((t) => t.textContent === 'Touch targets on phones (fleet audit)'), 'the same subject on two sites is one row, without its PR number');
    assert.ok([...g.querySelectorAll('.ov-shipped-fold .ov-shipped-meta')].some((m) => m.textContent.startsWith('Someone · ')), 'another author is still named');
    const ge = shipped.groupEntries([pin('a', 1, 10), pin('b', 2, 10), { service: 'c', subject: 'Other' }], () => 'd');
    assert.deepStrictEqual(ge.map((x) => x.entries.length), [2, 1]);
    assert.strictEqual(shipped.groupTitle(ge[0]), 'Shared 4.45.0 reached 2 sites');
    const pre = shipped.groupEntries([{ service: 'play', subject: 'Play: sign-in on openvibe-sdk/sso 0.73.0 (#86)' }, { service: 'media-hub', subject: 'MediaHub: sign-in on openvibe-sdk/sso 0.73.0 (#197)' }, { service: 'help', subject: 'Fix: sign-in on openvibe-sdk/sso 0.73.0' }]);
    assert.deepStrictEqual(pre.map((x) => x.entries.length), [2, 1], "a leading name of the entry's own site is not part of the change; any other prefix is");
    assert.strictEqual(shipped.groupTitle(pre[0]), 'Sign-in on openvibe-sdk/sso 0.73.0');

    // serviceFor: hosts to registry ids.
    const sf = shipped.serviceFor;
    assert.strictEqual(sf('openvibe.wiki'), 'wiki');
    assert.strictEqual(sf('pdf.openvibe.tools'), 'tools');
    assert.strictEqual(sf('my.openvibe.network'), 'network');
    assert.strictEqual(sf('events.openvibe.network'), 'events');
    assert.strictEqual(sf('openvibe.events'), 'events');
    assert.strictEqual(sf('ingest.openre.stream'), 'openre');
    assert.strictEqual(sf('openvibe.bot'), 'bot', 'OpenVibe.Bot is a site');
    assert.strictEqual(sf('bot'), 'bot');
    assert.strictEqual(sf('www.openvibe.live'), 'live');
    assert.strictEqual(sf('example.com'), null);
    assert.strictEqual(sf('bench.openvibe.services'), 'bench', 'a Services subdomain is its own site');
    assert.strictEqual(sf('ai.openvibe.services'), 'ai');
    assert.strictEqual(sf('openvibe.services'), 'services');
    assert.strictEqual(sf('open.shoes'), 'shoes');
    assert.strictEqual(sf('live'), 'live');
    // Every site with a share card and app icon (icons/sites.json, from the Contracts site blocks) is a registry id, so its
    // own feed is the one shown: play.openvibe.network showed Network's changes while 'play' was missing (2026-10-15).
    for (const id of Object.keys(require('../icons/sites.json'))) assert.strictEqual(sf(id), id, `${id} is a registry id`);
    assert.strictEqual(sf('play.openvibe.network'), 'play');
    assert.strictEqual(sf('inventory.openvibe.network'), 'inventory');
    // A footer's own site id wins over the page's host; an id that is not a registry id falls back to the host.
    globalThis.location = { hostname: 'dev.openvibe.tools' };
    const own = document.createElement('a');
    await shipped.latest(own, { service: 'live', api: 'https://example.test/feed' });
    globalThis.fetch = async (url) => ({ ok: true, json: async () => ({ entries: [{ service: new URL(url).searchParams.get('service') || 'all', subject: 's', deployed_at: new Date().toISOString() }] }) });
    const sat = document.createElement('a');
    await shipped.latest(sat, { service: 'dev', api: 'https://example.test/feed2' });
    assert.ok(/shipped/i.test(sat.textContent) && !/all shipped/i.test(sat.textContent), 'a satellite id resolves to tools by host');
    delete globalThis.location;

    // log(): pages with the cursor, and the "Load more" button disappears on the last page.
    const calls = [];
    globalThis.location = { href: 'https://example.test/updates', search: '' };
    globalThis.history = { state: null, replaceState(_state, _title, path) { globalThis.location.href = `https://example.test${path}`; globalThis.location.search = new URL(globalThis.location.href).search; } };
    const page1 = { entries: [{ service: 'wiki', repo: 'OpenVibers/OpenVibe.Wiki', sha: 'c'.repeat(40), subject: 'three', deployed_at: at(10), kind: 'better' }], next: 'CUR', posts: [{ title: 'Patch notes: x', url: 'https://openvibe.blog/@openvibe/x', published_at: at(9), entries: 40 }], sites: [{ service: 'wiki' }], facets: { kinds: { new: 212, better: 15628, fixed: 431 } } };
    const page2 = { entries: [{ service: 'wiki', sha: 'd'.repeat(40), subject: 'four', deployed_at: at(8) }], next: null, posts: [] };
    globalThis.fetch = async (url) => { calls.push(url); return { ok: true, json: async () => (url.includes('before=CUR') ? page2 : page1) }; };
    const logEl = document.getElementById('log');
    await shipped.log(logEl, { service: 'wiki', api: 'https://example.test/api/v1/changelog' });
    assert.ok(logEl.textContent.includes('three'));
    assert.strictEqual(logEl.querySelector('.ov-shipped-posts a').getAttribute('href'), 'https://openvibe.blog/@openvibe/x');
    const more = logEl.querySelector('.ov-shipped-more');
    assert.strictEqual(more.hidden, false);
    assert.deepStrictEqual([...logEl.querySelectorAll('.ov-shipped-bar:not(.ov-shipped-kinds) .ov-shipped-chip')].map((b) => b.textContent), ['Wiki', 'All of OpenVibe']);
    assert.deepStrictEqual([...logEl.querySelectorAll('.ov-shipped-kinds .ov-shipped-chip')].map((b) => b.textContent), ['All changes', 'New 212', `Improved ${(15628).toLocaleString()}`, 'Fixed 431'], 'kind chips carry facet totals');
    assert.strictEqual(logEl.querySelector('.ov-shipped-kind'), null, 'Improved is not repeated as a badge on usual rows');
    more.dispatchEvent(new window.Event('click'));
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(calls.some((u) => u.includes('before=CUR') && u.includes('service=wiki')));
    assert.ok(logEl.textContent.includes('four'));
    assert.strictEqual(more.hidden, true, 'no next cursor: no button');
    logEl.querySelector('.ov-shipped-kinds .ov-shipped-chip').nextElementSibling.dispatchEvent(new window.Event('click'));
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(calls.some((u) => u.includes('kind=new')), 'choosing New requests a server-filtered feed');
    assert.ok(globalThis.location.search.includes('kind=new'), 'chosen kind is kept in the URL');
    delete globalThis.location;
    delete globalThis.history;

    // log()'s first load: one standalone "Loading…" line and the site's own chips up front, nothing inside the days
    // that the chips and patch notes would push down; all of it lands together.
    let release;
    globalThis.fetch = async () => { await new Promise((r) => { release = r; }); return { ok: true, json: async () => page2 }; };
    const steady = document.createElement('div');
    const done = shipped.log(steady, { service: 'wiki', api: 'https://example.test/api/v1/changelog-steady' });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepStrictEqual([...steady.querySelectorAll('.ov-shipped-bar:not(.ov-shipped-kinds) .ov-shipped-chip')].map((b) => b.textContent), ['Wiki', 'All of OpenVibe'], 'own chips before the data');
    assert.deepStrictEqual([...steady.children].map((c) => c.className), ['ov-shipped-bar', 'ov-shipped-bar ov-shipped-kinds', 'ov-shipped-posts', 'ov-shipped-empty', 'ov-shipped-days', 'ov-shipped-more']);
    assert.strictEqual(steady.querySelector('.ov-shipped-days').children.length, 0, 'the days stay empty while loading');
    release();
    await done;
    assert.strictEqual(steady.querySelectorAll('.ov-shipped-empty').length, 0, 'the loading line is gone once the data is in');
    assert.ok(steady.textContent.includes('four'));

    // scan(): markup mounts once.
    globalThis.fetch = async () => ({ ok: true, json: async () => data });
    const autoEl = document.createElement('section');
    autoEl.id = 'auto';
    for (const [k, v] of Object.entries({ 'data-ov-shipped': 'list', 'data-service': 'wiki', 'data-limit': '2', 'data-more': '/updates', 'data-api': 'https://example.test/feed' })) autoEl.setAttribute(k, v);
    document.body.appendChild(autoEl);
    const first = shipped.scan(document);
    assert.strictEqual(first.length, 1);
    await Promise.all(first);
    const auto = document.getElementById('auto');
    assert.ok(auto.hasAttribute('data-ov-shipped-mounted'));
    assert.strictEqual(auto.querySelectorAll('li').length, 2);
    assert.strictEqual(shipped.scan(document).length, 0, 'already mounted: not again');
    // Library pin bumps say nothing to a visitor: the one-liner and the list pass over them (the log keeps them).
    const bump = (n, subject) => ({ service: 'wiki', subject, url: `https://github.com/OpenVibers/OpenVibe.Wiki/commit/${n}`, deployed_at: new Date(Date.now() - n * 60e3).toISOString() });
    const mixed = { entries: [bump(1, 'openvibe-shared v4.1.0 (was v4.0.0) (#44)'), bump(2, 'openvibe-contracts v0.152.0 (was v0.143.0) (#43)'), bump(3, 'Wiki: page history shows who changed what'), bump(4, 'Sitemaps: every entry carries an honest lastmod')] };
    assert.ok(shipped.isHousekeeping(mixed.entries[0]) && shipped.isHousekeeping(mixed.entries[1]) && !shipped.isHousekeeping(mixed.entries[2]));
    const pill2 = document.createElement('a');
    shipped.renderLatest(pill2, mixed, { service: 'wiki' });
    assert.ok(pill2.textContent.includes('Page history shows who changed what'), 'the newest real change, not a pin bump');
    const list2 = document.createElement('section');
    shipped.render(list2, mixed, { service: 'wiki', limit: 5 });
    assert.deepStrictEqual([...list2.querySelectorAll('li .ov-shipped-subject')].map((a) => a.textContent), ['Page history shows who changed what', 'Sitemaps: every entry carries an honest lastmod']);
    const onlyBumps = { entries: [mixed.entries[0], mixed.entries[1]] };
    const list3 = document.createElement('section');
    shipped.render(list3, onlyBumps, { service: 'wiki', limit: 5 });
    assert.strictEqual(list3.querySelectorAll('li').length, 0, 'only pin bumps: no rows');
    assert.strictEqual(list3.hidden, true, 'only pin bumps: hide the block');
    shipped.renderLatest(pill2, onlyBumps, { service: 'wiki' });
    assert.strictEqual(pill2.hidden, true, 'only pin bumps: hide the chip');
    // A genuine feature whose title merely contains a version stays; only package pins and release lines are passed over.
    const genuine = bump(1, 'Pin your favorite creator on client 2.3.4 (#50)');
    const pins = { entries: [bump(2, 'Pin Shared to 4.547.0 (#51)'), bump(3, 'Wiki: Pin openvibe-sdk v0.512.0'), bump(4, 'Release 4.547.0'), bump(6, 'Release 4.548.0: (#1242) (#1254)'), bump(7, 'Release 4.548.0:'),
        bump(8, "Merge remote-tracking branch 'refs/remotes/build/main' into dot/agents-third-look (+1) (#613)"), genuine, bump(5, 'Pin Shared to 4.546.0')] };
    const pill3 = document.createElement('a');
    shipped.renderLatest(pill3, pins, { service: 'wiki' });
    assert.ok(pill3.textContent.includes('Pin your favorite creator on client 2.3.4'), 'a feature with a version in its title is the latest');
    const list4 = document.createElement('section');
    shipped.render(list4, pins, { service: 'wiki', limit: 5 });
    assert.deepStrictEqual([...list4.querySelectorAll('li .ov-shipped-subject')].map((a) => a.textContent), ['Pin your favorite creator on client 2.3.4']);
    const alone = { entries: [genuine] };
    const pill4 = document.createElement('a');
    shipped.renderLatest(pill4, alone, { service: 'wiki' });
    assert.strictEqual(pill4.hidden, false, 'a genuine feature alone is visible');
    assert.ok(shippedCss.includes('.ov-shipped-ic svg{width:20px;height:20px}'), 'a 20 px rocket in its 32 px tile (12-12)');
console.log('shipped: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
