'use strict';
// L8 (plan-polish-1220): the frame pulse chip says "2 Live" then an eye icon + the watching count —
// not "2 streams live now · 8 watching" in words. The quiet state and the other bits are unchanged.
// Review of #927: the mounted footer's stylesheet (footer.css) carries the eye's rules too, a screen reader hears
// "8 watching" (a tooltip alone is not read), the normal strip's live tile says the same, the newer read wins, and an
// answer that knows nothing never leaves the box busy — normal, cold, refresh/recovery, zero and unknown.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');
const { hashAsset } = require('../assets');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const SSR_CSS = require('../footer-server').CSS;
const FILE_CSS = fs.readFileSync(path.join(__dirname, '..', 'footer.css'), 'utf8');
function load(host = 'openvibe.live') {
    const ctx = vm.createContext({ console, URLSearchParams });
    ctx.globalThis = ctx; ctx.window = ctx;
    ctx.location = { protocol: 'https:', hostname: host, origin: `https://${host}`, pathname: '/@kim', href: `https://${host}/@kim` };
    ctx.localStorage = { getItem: () => null, setItem() {} };
    vm.runInContext(SRC, ctx);
    return ctx.OpenVibeFooter;
}
/** What a person or a screen reader gets as words: tags dropped, aria-hidden parts dropped, spaces collapsed. */
const readable = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<span class="ovf-dot" aria-hidden="true"><\/span>/g, '')
    .replace(/<span class="ovf-sep" aria-hidden="true">·<\/span>/g, ' · ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const f = load();
assert.strictEqual(typeof f.pulseHTML, 'function', 'pulseHTML is exported for tests');

const chip = f.pulseHTML({ live_now: 2, watching: 8, sites: 0, views_7d: 0 });
assert.ok(chip.includes('ovf-pulse-live'), 'the live bit is the live link');
assert.ok(chip.includes('>2 Live</a>'), `shortened to "2 Live": ${chip}`);
assert.ok(!chip.includes('live now'), 'the words "live now" are gone from the chip');
assert.ok(!/>\s*8 watching/.test(chip), 'the word "watching" is not shown (only read out and the tooltip)');
assert.ok(chip.includes('title="8 watching"'), 'the count keeps its meaning as a tooltip');
assert.match(chip, /<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>8/, 'eye icon immediately before the watching count');
assert.ok(chip.includes('ovf-pulse-watch'), 'the watching bit carries its class');
assert.ok(/\.ovf-pulse-watch\s*\{[^}]*display:\s*inline-flex/.test(SSR_CSS), 'the watching bit aligns its icon and count');
assert.ok(/\.ovf-pulse-watch svg/.test(SSR_CSS), 'the eye icon is sized by the footer CSS');

// (2) The words: "8 watching" is text a screen reader reads, hidden from sight by .ovf-sr, not a tooltip only.
assert.strictEqual(readable(chip), '2 Live · 8 watching', `the fallback line reads "2 Live · 8 watching": ${readable(chip)}`);
assert.ok(chip.includes('8<span class="ovf-sr"> watching</span>'), 'the word is visually hidden, not dropped');
assert.match(SSR_CSS, /\.ovf-sr\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0,0,0,0\)/, 'hidden from sight, kept for a screen reader');

// (1) The mounted footer links footer.css (never the inline CSS the server writes): it carries the same eye rules, the
// 5 px between the eye and its count included, and its URL changes with it (FOOTER_REV is its current hash).
for (const sel of ['.ovf-pulse-watch', '.ovf-pulse-watch svg', '.ovf-sr', '.ovf-network-pulse .ovf-live-note']) {
    const rule = new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{[^}]*\\}`).exec(SSR_CSS);
    assert.ok(rule, `${sel} has a rule in footer.js`);
    assert.ok(rule && FILE_CSS.includes(rule[0].trim()), `footer.css carries ${rule ? rule[0].trim() : sel}`);
}
assert.ok(/\n\.ovf-pulse-watch\{[^}]*gap:5px/.test(FILE_CSS), 'the mounted footer spaces the eye 5 px from its count, as the server-rendered one does');
// The hash itself is written by the release (node scripts/sibling-revs.js), never by a pull request: main's rule since
// 2026-12-22 (#1056, test/sibling-revs.test.js), as overlay-chat-embed-chrome holds CSS_REV. So between two releases a
// pull request that changes footer.css leaves the older hash, and only a tag is ever served: a release must carry the
// current one, and every other run checks that footer.css is linked through a hash the release's table rewrites.
const rev = /const FOOTER_REV = \{[^}]*'footer\.css': '([0-9a-f]{12})'/.exec(SRC);
assert.ok(rev, 'FOOTER_REV names footer.css with a hash');
assert.ok(SRC.includes("cssLink('ovf-css', 'footer.css', FOOTER_REV['footer.css'])"), 'the footer links footer.css by FOOTER_REV');
assert.ok(require('../scripts/sibling-revs').OWN['footer.js'].files.includes('footer.css'), "the release's table rewrites FOOTER_REV['footer.css']");
if (process.env.OV_RELEASE || /^release-/.test(process.env.GITHUB_HEAD_REF || '')) assert.strictEqual(rev[1], hashAsset(FILE_CSS), 'a release loads footer.css by its current hash: no stale copy from a cache (run node scripts/sibling-revs.js)');

const quiet = f.pulseHTML({ live_now: 0, watching: 0, sites: 0, views_7d: 0 });
assert.ok(quiet.includes('Nobody live right now · go live'), 'the quiet state is unchanged');
assert.ok(!quiet.includes('ovf-pulse-watch'), 'no watching bit at zero');

const full = f.pulseHTML({ live_now: 2, watching: 12345, sites: 61, views_7d: 999 });
assert.ok(full.includes('sites, one account') && full.includes('page views this week'), 'the other bits are unchanged');
assert.ok(full.includes('12k'), 'counts still abbreviate');

// (3) The normal strip (the /api/frame/online read) says it the same way: "2 Live", then the eye and the count.
const ONLINE = { members: 1, guests: 0, total: 1, people: [{ username: 'kim', name: 'Kim' }], live: { channels: 2, watching: 41, first: [] }, counts: [], items: [], sites: 40, views_7d: 1500 };
{
    const html = f.onlineHTML(f.cleanOnline(ONLINE));
    const live = /<a class="ovf-tile is-live"[\s\S]*?<\/a>/.exec(html)[0];
    assert.ok(!live.includes('live now'), `the live tile no longer says "live now": ${live}`);
    assert.match(live, /<b>2<\/b><span>Live<\/span><small class="ovf-pulse-watch" title="41 watching"><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>41<span class="ovf-sr"> watching<\/span><\/small>/, 'Live, then the eye and the count');
    assert.strictEqual(readable(live), '2Live41 watching', 'read out: 2, Live, 41 watching');
    const none = f.onlineHTML(f.cleanOnline({ ...ONLINE, live: { channels: 0, watching: 0, first: [] } }));
    assert.ok(!none.includes('is-live') && !none.includes('ovf-pulse-watch'), 'zero: no live tile, no eye');
    assert.strictEqual(f.onlineHTML(f.cleanOnline({})), '', 'an answer that knows nothing draws nothing');
}

// The strip on a page: linkedom, a fetch that answers what the test says, the reader's clock and the 60 s timer by hand.
function page() {
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><footer id="f"></footer></body></html>');
    let now = 1_000_000;
    const answers = { online: [], pulse: [] };
    const asked = [];
    let observer = null, tick = null;
    const ctx = vm.createContext({ console, URLSearchParams, URL, Promise });
    Object.assign(ctx, {
        window: ctx, document, location: { protocol: 'https:', hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', href: 'https://openvibe.live/' },
        navigator: { userAgent: 'Mozilla/5.0 Chrome/140' }, Event: window.Event, CustomEvent: window.CustomEvent,
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, setTimeout: () => 0, clearTimeout() {},
        setInterval: (fn) => { tick = fn; return 1; }, clearInterval() {},
        // The first observer is the strip's reader (the live dots' own, made after it, only rests them).
        IntersectionObserver: class { constructor(cb) { observer = observer || cb; } observe() {} disconnect() {} },
        fetch: (url) => {
            const which = String(url).includes('/api/frame/online') ? 'online' : String(url).includes('/api/frame/pulse') ? 'pulse' : null;
            if (!which) return Promise.reject(new Error('not this test\'s read'));   // the Frame's own links: its built-in list
            asked.push(which);
            const a = answers[which].shift();
            if (a === undefined) throw new Error(`unexpected ${which} read`);
            return a instanceof Error ? Promise.reject(a) : Promise.resolve({ ok: a !== 500, json: () => Promise.resolve(a) });
        },
    });
    ctx.globalThis = ctx;
    vm.runInContext(SRC, ctx);
    vm.runInContext('Date.now = () => globalThis.__now', ctx);
    ctx.__now = now;
    const F = ctx.OpenVibeFooter;
    F.init({ mount: document.getElementById('f'), service: 'live', variant: 'full', shipped: false, showAccount: false });
    const box = () => document.querySelector('[data-ovf-pulse]');
    const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
    return {
        answers, asked, box, settle,
        async seen() { observer([{ isIntersecting: true }]); await settle(); },
        async minute() { ctx.__now = (now += 60_000); tick(); await settle(); },
        text: () => readable(box().innerHTML),
    };
}
const PULSE = { live_now: 2, watching: 8, sites: 40, views_7d: 1500 };

(async () => {
    // Normal: the online read answers; the strip shows it, not busy.
    {
        const p = page();
        assert.ok(p.box().classList.contains('is-waiting') && !p.box().hasAttribute('aria-busy'), 'waiting, not busy, before it is near');
        p.answers.online.push(ONLINE);
        await p.seen();
        assert.ok(!p.box().hidden && !p.box().hasAttribute('aria-busy') && !p.box().classList.contains('is-waiting'), 'normal: shown, not busy');
        assert.ok(p.text().includes('2 Live41 watching') && !p.text().includes('live now'), `normal: "2 Live", eye, "41 watching": ${p.text()}`);
        assert.ok(p.box().querySelector('.ovf-live-note .ovf-pulse-watch svg[aria-hidden="true"]'), 'normal: the eye is drawn');
    }
    // Cold: the online read fails; the old line answers (fallback), "2 Live · 8 watching".
    {
        const p = page();
        p.answers.online.push(500); p.answers.pulse.push(PULSE);
        await p.seen();
        assert.deepStrictEqual(p.asked, ['online', 'pulse']);
        assert.ok(p.text().startsWith('2 Live · 8 watching'), `cold: the fallback line: ${p.text()}`);
        assert.ok(!p.box().hasAttribute('aria-busy') && !p.box().hidden, 'cold: shown, not busy');
    }
    // Refresh, then recovery: a minute later the online read fails and the fallback answers with fresh counts; the old
    // online answer must not cover them. When the online read comes back it is the newest again.
    {
        const p = page();
        p.answers.online.push(ONLINE);
        await p.seen();
        assert.ok(p.text().includes('41 watching'));
        p.answers.online.push(new Error('offline')); p.answers.pulse.push({ live_now: 5, watching: 90, sites: 40, views_7d: 1500 });
        await p.minute();
        assert.ok(p.text().startsWith('5 Live · 90 watching'), `refresh: the fresh fallback shows, not the cached online counts: ${p.text()}`);
        p.answers.online.push({ ...ONLINE, live: { channels: 3, watching: 7, first: [] } });
        await p.minute();
        assert.ok(p.text().includes('3 Live7 watching') && !p.text().includes('90 watching'), `recovery: the online read again: ${p.text()}`);
    }
    // Zero: nobody live and nobody watching: the quiet line, no eye.
    {
        const p = page();
        p.answers.online.push(500); p.answers.pulse.push({ live_now: 0, watching: 0, sites: 0, views_7d: 0 });
        await p.seen();
        assert.strictEqual(p.text(), 'Nobody live right now · go live', 'zero: the quiet line');
        assert.ok(!p.box().querySelector('.ovf-pulse-watch') && !p.box().hasAttribute('aria-busy'), 'zero: no eye, not busy');
    }
    // Unknown: both reads answer (200) but know nothing: the box goes, and is never left saying it is busy.
    {
        const p = page();
        p.answers.online.push({}); p.answers.pulse.push({ live_now: null, watching: null });
        await p.seen();
        assert.deepStrictEqual(p.asked, ['online', 'pulse'], 'an empty online answer asks the old line');
        assert.ok(!p.box().hasAttribute('aria-busy'), 'unknown: not left busy');
        assert.ok(!p.box().hidden && p.box().classList.contains('is-empty') && !p.box().classList.contains('is-waiting'), 'unknown: the empty box goes, as on a failure');
    }
    {
        const p = page();
        p.answers.online.push(500); p.answers.pulse.push({ live_now: null, watching: null, sites: null, views_7d: null });
        await p.seen();
        assert.ok(!p.box().hasAttribute('aria-busy'), 'unknown fallback (200, every count null): not left busy');
        assert.ok(!p.box().hidden && p.box().classList.contains('is-empty') && !p.box().classList.contains('is-waiting'), 'unknown fallback: the box goes');
    }
    console.log('footer-pulse-chip: "2 Live" + eye + "8 watching" read out, in footer.css too; normal, cold, refresh/recovery, zero and unknown');
})().catch((e) => { console.error(e); process.exit(1); });
