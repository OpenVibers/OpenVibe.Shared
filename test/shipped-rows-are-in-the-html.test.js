'use strict';
// The shipped list is in the HTML the server sends (the owner, 12-27: "nothing only in scripts"): frame.shipped and
// frame.updatesBody print the rows from the newest changelog answer, in the markup shipped.css styles, and a reader
// without scripts sees the changes instead of an empty box. A page never waits for the feed and a failed feed changes
// nothing.
//   node test/shipped-rows-are-in-the-html.test.js
const assert = require('node:assert/strict');
const frame = require('../frame');
const ssr = require('../shipped-ssr');
// PR #1317 review (2): the subpath the module's own comment documents resolves for a consumer (the exports map names it).
assert.strictEqual(require('openvibe-shared/shipped-ssr'), ssr, "require('openvibe-shared/shipped-ssr') is this module");

const entry = (over) => ({
    service: 'wiki', repo: 'OpenVibers/OpenVibe.Wiki', sha: '4e6c68f9a3100858b38ef7531f2b3e1c3792f798', short: '4e6c68f',
    subject: 'A clearer diff (#12)', plain: 'A clearer diff', kind: 'new', areas: ['diff'], author: null,
    deployed_at: '2026-12-28T06:34:32.000Z', major: false, url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/4e6c68f9a3100858b38ef7531f2b3e1c3792f798',
    ...over,
});
const data = {
    entries: [
        entry({}),
        entry({ sha: '965ad7cc81a8323c6399bca23af6e38bfc2516b0', short: '965ad7c', subject: 'openvibe-sdk v0.261.0 (was v0.260.0) (#630)', plain: 'openvibe-sdk v0.261.0 (was v0.260.0)', kind: 'internal', areas: [], deployed_at: '2026-12-28T04:48:55.000Z', url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/965ad7cc81a8323c6399bca23af6e38bfc2516b0' }),
        entry({ sha: '1111111111111111111111111111111111111111', short: '1111111', subject: 'Faster search (#31)', plain: 'Faster search', kind: 'fixed', areas: [], deployed_at: '2026-12-27T22:10:00.000Z', url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/1111111111111111111111111111111111111111' }),
    ],
    latest_post: { title: 'Patch notes: December', url: 'https://openvibe.blog/@openvibe/december' },
};
// ── the home page's short list ──
const home = frame.shipped({ service: 'wiki', items: data, title: 'Recently shipped on OpenVibe.Wiki', now: Date.parse('2026-12-28T07:00:00Z') });
assert.match(home, /<div data-ov-shipped="list" data-service="wiki" data-limit="5" data-more="\/updates" data-title="Recently shipped on OpenVibe\.Wiki">/);
assert.ok(!/<div data-ov-shipped="list"[^>]* hidden/.test(home), 'a drawn list is not hidden');
assert.match(home, /<li class="ov-shipped-row"><span class="ov-shipped-kind is-new">New<\/span><a class="ov-shipped-subject" href="https:\/\/git\.openvibe\.codes\/OpenVibers\/OpenVibe\.Wiki\/commit\/4e6c68f9a3100858b38ef7531f2b3e1c3792f798" rel="noopener" target="_blank" title="A clearer diff \(#12\)">A clearer diff<\/a>/);
assert.match(home, /<time datetime="2026-12-28T06:34:32\.000Z">25m ago<\/time>/);
assert.match(home, /<h3>Recently shipped on OpenVibe\.Wiki<\/h3>/);
assert.match(home, /<div class="ov-shipped-links"><a href="\/updates">All updates/);
assert.match(home, /<a class="ov-shipped-notes" href="https:\/\/openvibe\.blog\/@openvibe\/december">Patch notes: December/);
// The stylesheet is printed before the box, not in it (shipped.js empties the box when it redraws the list and uses this
// link instead of adding its own), and from the site's own /shared, which csp.js's default style-src 'self' allows.
assert.match(home, /^<section class="ov-shipped-home" aria-label="What shipped" data-ov-fold="ov-shipped"><link id="ov-shipped-style" rel="stylesheet" href="\/shared\/shipped\.css\?v=[0-9a-f]+"><div data-ov-shipped="list"/, 'the rows come with their stylesheet, before the box');
assert.ok(!home.slice(home.indexOf('<div data-ov-shipped=')).includes('ov-shipped-style'), 'the box itself holds no stylesheet');
const stylePolicy = /(?:^|; )style-src ([^;]*)/.exec(require('../csp').policy())[1].split(' ');
assert.ok(!stylePolicy.some((s) => s.includes('openvibe.network')) && stylePolicy.includes("'self'"), 'the default policy allows only this site\'s own stylesheets');
assert.ok(!home.includes('openvibe-sdk v0.261.0'), 'the short list leaves library bumps out');
assert.ok(!home.includes('<noscript>'), 'a drawn list needs no link instead');
assert.equal((home.match(/<li class="ov-shipped-row">/g) || []).length, 2);
// ── the updates page's log ──
const log = frame.updatesBody({ service: 'wiki', items: data });
assert.match(log, /<h1>What shipped on OpenVibe\.Wiki<\/h1>/);
assert.match(log, /<section class="ov-shipped-day" data-day="December 28, 2026"><h3>December 28, 2026<\/h3>/);
assert.match(log, /<section class="ov-shipped-day" data-day="December 27, 2026">/);
assert.match(log, /<a class="ov-shipped-hash" href="https:\/\/git\.openvibe\.codes\/OpenVibers\/OpenVibe\.Wiki\/commit\/4e6c68f9a3100858b38ef7531f2b3e1c3792f798" target="_blank" rel="noopener" title="The change on OpenVibers Git">4e6c68f<\/a>/);
assert.match(log, /<time datetime="2026-12-28T06:34:32\.000Z">06:34 UTC<\/time>/);
assert.match(log, /<details class="ov-shipped-house"><summary>1 housekeeping change \(library updates and internal work\)<\/summary>/);
assert.ok(log.includes('openvibe-sdk v0.261.0 (was v0.260.0)'), 'the log keeps every change');
assert.ok(!log.includes('<noscript>'), 'a drawn log needs no link instead');
assert.match(log, /<link id="ov-shipped-style" rel="stylesheet" href="\/shared\/shipped\.css\?v=[0-9a-f]+"><div class="ov-shipped-days" data-ov-ssr="log"[^>]*>/, 'the log comes with its stylesheet');
assert.match(log, /<\/section><\/div><div data-ov-shipped="log" data-service="wiki" data-limit="50"><\/div><\/section>$/, 'the printed log sits before the box, and the box is empty');
// Codes' /updates cuts the box out with /<div data-ov-shipped=[\s\S]*?<\/div>/ and prints its own list: on a two-day log
// that cut must leave whole markup, never a stray day or closing tags.
const cut = frame.updatesBody({ service: 'codes', siteName: 'OpenVibe.Codes', items: data }).replace(/<div data-ov-shipped=[\s\S]*?<\/div>/, '');
const count = (re) => (cut.match(re) || []).length;
assert.ok(!cut.includes('data-ov-shipped'), 'the cut takes the whole box');
assert.equal(count(/<div\b/g), count(/<\/div>/g), 'every div the cut leaves is closed');
assert.equal(count(/<section\b/g), count(/<\/section>/g), 'every section the cut leaves is closed');
assert.equal(count(/<section class="ov-shipped-day"/g), 2, 'both days are whole');
assert.ok(cut.endsWith('</div></section>'), 'nothing stray after the log');
assert.ok(!/class="ov-shipped-site"/.test(log), 'a site\'s own log does not name the site on every row');
const all = frame.updatesBody({ items: data });
assert.match(all, /<span class="ov-shipped-site">Wiki<\/span>/, 'the whole network\'s log names each site');
// ── what a caller may choose, and what is never markup ──
const scriptDrawn = frame.shipped({ service: 'wiki', items: null });
assert.match(scriptDrawn, /<div data-ov-shipped="list"[^>]* hidden><\/div><noscript><p><a href="\/updates">What shipped recently<\/a><\/p><\/noscript>/);
const empty = frame.updatesBody({ service: 'wiki', items: { entries: [] } });
assert.match(empty, /<div data-ov-shipped="log" data-service="wiki" data-limit="50"><noscript>/);
const hostile = ssr.listHtml({ entries: [entry({ plain: '<img src=x onerror=alert(1)>', subject: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)' })] }, {});
assert.ok(!hostile.includes('<img') && hostile.includes('&lt;img'), 'a subject is text, never markup');
assert.ok(!hostile.includes('javascript:'), 'a link is https or nothing');
const noDate = ssr.logHtml({ entries: [entry({ deployed_at: 'not a date' }), entry({})] }, {});
assert.equal((noDate.match(/ov-shipped-entry/g) || []).length, 1, 'a row without a usable date is left out');
// PR #1317 review (4): a feature whose words start "Pin Shared" is a feature: shown in the short list and in the log,
// never folded as housekeeping, as shipped.js shows it. A true pin line or a library bump stays out of the short list.
const pinFeature = entry({ sha: '2222222222222222222222222222222222222222', short: '2222222', subject: 'Pin Shared tabs while reading (#40)', plain: 'Pin Shared tabs while reading', kind: 'new' });
const pinLine = entry({ sha: '3333333333333333333333333333333333333333', short: '3333333', subject: 'Pin Shared to 4.547.0 (#41)', plain: 'Pin Shared to 4.547.0', kind: 'better' });
const pinData = { entries: [pinFeature, pinLine, data.entries[1]] };
assert.deepStrictEqual(ssr.forVisitors(pinData.entries, 5).map((e) => e.plain), ['Pin Shared tabs while reading'], 'the feature is kept, the pin and the bump are not');
assert.match(ssr.listHtml(pinData), /Pin Shared tabs while reading<\/a>/, 'the short list shows the feature');
const pinLog = ssr.logHtml(pinData);
const shownPart = pinLog.split('<details class="ov-shipped-house">')[0];
assert.ok(shownPart.includes('Pin Shared tabs while reading'), 'the log shows the feature, not folded');
assert.match(pinLog, /<summary>1 housekeeping change /, 'only the library bump is folded');
const browserShipped = require('../shipped');
for (const e of pinData.entries) {
    const folded = !pinLog.split('<details class="ov-shipped-house">')[0].includes(e.plain);
    assert.strictEqual(folded, browserShipped.isHousekeeping(e), 'the server folds what the browser folds: ' + e.plain);
}

// A version line behind the site's own name ("Tips: Pin openvibe-sdk v0.512.0") is one too: the server's short list and the
// browser's keep the same rows.
{
    const rows = [
        { service: 'tips', kind: 'better', subject: 'Tips: Pin openvibe-sdk v0.512.0 (#12)' },
        { service: 'tips', kind: 'better', subject: 'openvibe-shared v4.500.0 (was v4.499.0)' },
        { service: 'tips', kind: 'better', subject: 'Tips: a goal shows who gave last (#13)' },
        { service: 'tips', kind: 'better', subject: 'Pin a goal to the top: it stays there (#14)' },
    ];
    const server = ssr.forVisitors(rows, 9).map((e) => e.subject);
    assert.deepStrictEqual(server, [rows[2].subject, rows[3].subject], 'real changes only');
    assert.deepStrictEqual(server, browserShipped.forVisitors(rows, 9).map((e) => e.subject), 'the browser keeps the same');
}

// ── the cached answer: one request, kept a minute, never a throw ──
(async () => {
    let asked = 0;
    const base = 'https://changelog.test';
    const good = async (url) => { asked += 1; assert.match(url, /^https:\/\/changelog\.test\/api\/v1\/changelog\?service=wiki&limit=50$/); return { ok: true, json: async () => data }; };
    assert.equal(ssr.snapshot('wiki', { base, off: false, fetch: good }), null, 'nothing is known before the first answer');
    const first = await ssr.refresh('wiki', { base, fetch: good });
    assert.equal(first.entries.length, 3);
    assert.equal(asked, 1, 'a page asks in the background, and the request in flight is shared, not repeated');
    const cached = ssr.snapshot('wiki', { base, off: false, fetch: good });
    assert.equal(cached.entries.length, 3, 'the answer is kept');
    assert.equal(asked, 1, 'a fresh answer is not asked for again');
    ssr.snapshot('wiki', { base, off: false, fetch: good, now: () => Date.now() + ssr.REFRESH_MS + 1 });
    await new Promise((r) => setImmediate(r));
    assert.equal(asked, 2, 'an answer older than a minute is refreshed in the background');
    const failed = await ssr.refresh('wiki', { base, fetch: async () => { throw new Error('down'); } });
    assert.equal(failed.entries.length, 3, 'a failed refresh keeps the last answer');
    const wrong = await ssr.refresh('wiki', { base, fetch: async () => ({ ok: true, json: async () => ({ entries: 'no' }) }) });
    assert.equal(wrong.entries.length, 3, 'an answer that is not a changelog changes nothing');
    assert.equal(ssr.snapshot('wiki', { base, off: true, fetch: good }).entries.length, 3, 'a test process reads what is cached and asks nothing');
    // A restore drill starts a site with production's data and no way out: OpenVibe.Media's drill test caught this module asking (12-28).
    assert.deepEqual([{}, { MEDIA_DRILL: '1' }, { OV_DRILL: 'on' }, { DRILL: 'true' }, { MEDIA_DRILL: '0' }, { MEDIA_DRILL: '' }, { DRILL_NOTES: '1' }, { NODE_ENV: 'test' },
        { NODE_ENV: 'test', OV_SHIPPED_SSR: '1' }, { NODE_ENV: 'test', OV_SHIPPED_SSR: '1', LIVE_DRILL: '1' }].map((env) => ssr.quiet(env)),
    [false, true, true, true, false, false, false, true, false, true], 'quiet in a drill and in a test');
    const before = asked;
    process.env.MEDIA_DRILL = '1'; process.env.OV_SHIPPED_SSR = '1';
    ssr.snapshot('nobody-asked-yet', { base, fetch: good });
    await new Promise((r) => setImmediate(r));
    delete process.env.MEDIA_DRILL; delete process.env.OV_SHIPPED_SSR;
    assert.equal(asked, before, 'a drill asks nothing');
    console.log('shipped-rows-are-in-the-html: the shipped rows are in the HTML the server sends');
})().catch((err) => { console.error(err); process.exit(1); });
