'use strict';
// L8 (plan-polish-1220): the frame pulse chip says "2 Live" then an eye icon + the watching count —
// not "2 streams live now · 8 watching" in words. The quiet state and the other bits are unchanged.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
function load(host = 'openvibe.live') {
    const ctx = vm.createContext({ console, URLSearchParams });
    ctx.globalThis = ctx; ctx.window = ctx;
    ctx.location = { protocol: 'https:', hostname: host, origin: `https://${host}`, pathname: '/@kim', href: `https://${host}/@kim` };
    ctx.localStorage = { getItem: () => null, setItem() {} };
    vm.runInContext(SRC, ctx);
    return ctx.OpenVibeFooter;
}

const f = load();
assert.strictEqual(typeof f.pulseHTML, 'function', 'pulseHTML is exported for tests');

const chip = f.pulseHTML({ live_now: 2, watching: 8, sites: 0, views_7d: 0 });
assert.ok(chip.includes('ovf-pulse-live'), 'the live bit is the live link');
assert.ok(chip.includes('>2 Live</a>'), `shortened to "2 Live": ${chip}`);
assert.ok(!chip.includes('live now'), 'the words "live now" are gone from the chip');
assert.ok(!/>\s*8 watching/.test(chip), 'the word "watching" is gone from the visible chip (it stays only as the tooltip)');
assert.ok(chip.includes('title="8 watching"'), 'the count keeps its meaning as a tooltip');
assert.match(chip, /<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>8/, 'eye icon immediately before the watching count');
assert.ok(chip.includes('ovf-pulse-watch'), 'the watching bit carries its class');
assert.ok(/\.ovf-pulse-watch\s*\{[^}]*display:\s*inline-flex/.test(f.CSS), 'the watching bit aligns its icon and count');
assert.ok(/\.ovf-pulse-watch svg/.test(f.CSS), 'the eye icon is sized by the footer CSS');

const quiet = f.pulseHTML({ live_now: 0, watching: 0, sites: 0, views_7d: 0 });
assert.ok(quiet.includes('Nobody live right now · go live'), 'the quiet state is unchanged');
assert.ok(!quiet.includes('ovf-pulse-watch'), 'no watching bit at zero');

const full = f.pulseHTML({ live_now: 2, watching: 12345, sites: 61, views_7d: 999 });
assert.ok(full.includes('sites, one account') && full.includes('page views this week'), 'the other bits are unchanged');
assert.ok(full.includes('12k'), 'counts still abbreviate');

console.log('footer-pulse-chip: "2 Live" + eye + count; quiet and other bits unchanged');
