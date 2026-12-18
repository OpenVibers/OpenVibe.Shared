'use strict';
// ov-feed.js (plan 5.1, 4.383.0): one live feed. Rows are kept by key (nothing already there is redrawn), new ones slide
// in, a growing count bumps, gone ones leave, a repeat at the top merges into its ×N, times move on, text is text, and
// Off motion draws without animation.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-feed.js'), 'utf8');
const files = require('../files');
assert.ok(files.BROWSER.includes('ov-feed.js'), 'every site serves it');

function boot(motion) {
    delete globalThis.OVFeed;   // linkedom's windows share unknown properties through globalThis
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><ol id="f"></ol></body></html>');
    if (motion) document.documentElement.setAttribute('data-ov-motion', motion);
    new Function('window', 'document', SRC)(window, document);
    return { window, document, list: document.getElementById('f') };
}

// 4.384.0 (Codex 12-09: Bot's CSP refused the injected <style>): the look is the ov-feed.css file beside it (a <link>,
// its revision in FEED_REV); with no address to go by it still links /shared/ov-feed.css (12-16: no <style> element).
{
    delete globalThis.OVFeed;
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><ol id="f"></ol></body></html>');
    Object.defineProperty(document, 'currentScript', { value: { src: 'https://openvibe.bot/shared/ov-feed.js?v=abc' }, configurable: true });
    new Function('window', 'document', SRC)(window, document);
    window.OVFeed.mount(document.getElementById('f'), {});
    const css = document.getElementById('ovfeed-css');
    assert.ok(css && css.tagName === 'LINK' && css.getAttribute('rel') === 'stylesheet', 'a stylesheet link, not an inline style');
    const rev = /const FEED_REV = \{ 'ov-feed\.css': '([0-9a-f]{12})' \};/.exec(SRC);
    assert.ok(rev, 'FEED_REV carries the file\'s revision');
    assert.strictEqual(css.getAttribute('href'), `https://openvibe.bot/shared/ov-feed.css?v=${rev[1]}`);
    assert.ok(files.BROWSER.includes('ov-feed.css') || (files.STYLES || []).includes('ov-feed.css') || JSON.stringify(files).includes('ov-feed.css'), 'every site serves the file');
    assert.ok(fs.readFileSync(path.join(__dirname, '..', 'ov-feed.css'), 'utf8').includes('.ovfeed-item'), 'the file holds the look');
}
{
    const { window, document } = boot();
    window.OVFeed.mount(document.getElementById('f'), {});
    const css = document.getElementById('ovfeed-css');
    assert.ok(css && css.tagName === 'LINK' && css.getAttribute('rel') === 'stylesheet', 'no address: still a stylesheet link');
    assert.ok(css.getAttribute('href').startsWith('/shared/ov-feed.css?v='), 'served from /shared/ with its revision');
}

const NOW = Date.parse('2026-12-09T18:00:00Z');
const at = (s) => new Date(NOW - s * 1000).toISOString();

{
    const { window, document, list } = boot();
    const decorated = [];
    const feed = window.OVFeed.mount(list, { empty: 'Nothing yet.', decorate: (e, extra) => { decorated.push(e.id); extra.textContent = e.role || ''; } });
    feed.set([], { now: NOW });
    assert.strictEqual(list.querySelector('.ovfeed-empty').textContent, 'Nothing yet.', 'the empty line');
    feed.set([{ id: 2, at: at(30), who: 'ann', what: 'drove forward' }, { id: 1, at: at(200), who: 'bo', what: 'looked left', count: 3 }], { now: NOW });
    assert.ok(!list.querySelector('.ovfeed-empty'), 'the empty line goes');
    const rows = [...list.querySelectorAll('.ovfeed-item')];
    assert.deepStrictEqual(rows.map((r) => r.querySelector('.ovfeed-who').textContent), ['ann', 'bo'], 'newest first');
    assert.ok(!rows.some((r) => r.classList.contains('is-new')), 'the first paint does not animate');
    assert.deepStrictEqual(rows.map((r) => r.querySelector('.ovfeed-when').textContent), ['30s', '3m']);
    assert.strictEqual(rows[1].querySelector('.ovfeed-count').textContent, '×3');
    const ann = rows[0];

    // A new row at the top slides in; ann's row is the same node; bo's count grows and bumps; a gone row leaves.
    feed.set([{ id: 3, at: at(2), who: '<b>cy</b>', what: 'turned the light on', role: 'Mod' }, { id: 2, at: at(30), who: 'ann', what: 'drove forward' }], { now: NOW });
    const after = [...list.querySelectorAll('.ovfeed-item:not(.is-leaving)')];
    assert.strictEqual(after[0].querySelector('.ovfeed-who').textContent, '<b>cy</b>', 'text, never HTML');
    assert.ok(after[0].classList.contains('is-new'), 'a new row slides in');
    assert.strictEqual(after[1], ann, 'a row already there is kept, not redrawn');
    assert.strictEqual(after[0].querySelector('.ovfeed-extra').textContent, 'Mod', 'decorate fills the extra slot');
    assert.ok(list.querySelector('.ovfeed-item.is-leaving'), 'bo leaves');
    assert.strictEqual(after[0].querySelector('.ovfeed-when').textContent, 'now');

    // The count grows: a bump.
    feed.set([{ id: 3, at: at(2), who: '<b>cy</b>', what: 'turned the light on', count: 2 }, { id: 2, at: at(30), who: 'ann', what: 'drove forward' }], { now: NOW });
    assert.ok(list.querySelector('[data-key="3"] .ovfeed-count.is-bump'), 'a growing count bumps');

    // add(): a repeat of the top row merges; anything else goes on top.
    feed.add({ id: 9, at: at(0), who: '<b>cy</b>', what: 'turned the light on' });
    assert.strictEqual(list.querySelector('[data-key="3"] .ovfeed-count').textContent, '×3', 'merged into the top row');
    feed.add({ id: 10, at: at(0), who: 'dee', what: 'said hi' });
    assert.strictEqual(list.querySelector('.ovfeed-item:not(.is-leaving) .ovfeed-who').textContent, 'dee', 'a new top row');

    // tick: the times move on.
    feed.tick(NOW + 120000);
    assert.strictEqual(list.querySelector('[data-key="2"] .ovfeed-when').textContent, '2m');
    assert.ok(document.getElementById('ovfeed-css'), 'its styles, once');
}

{
    // Motion off: rows come and go without animation.
    const { window, list } = boot('off');
    const feed = window.OVFeed.mount(list);
    feed.set([{ id: 1, at: at(5), who: 'a', what: 'x' }], { now: NOW });
    feed.set([{ id: 2, at: at(1), who: 'b', what: 'y' }], { now: NOW });
    assert.ok(!list.querySelector('.is-new') && !list.querySelector('.is-leaving'), 'no animation classes');
    assert.strictEqual(list.querySelectorAll('.ovfeed-item').length, 1, 'the gone row is removed at once');
}

assert.strictEqual(boot().window.OVFeed.ago('2026-12-09T17:00:00Z', NOW), '1h', 'an hour ago');
console.log('ov-feed: kept rows, rows that slide in and leave, merged repeats with a bump, moving times, text only');
process.exit(0);
