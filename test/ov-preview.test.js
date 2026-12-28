'use strict';
// OvPreview (ov-preview.js) and the rich OVTip, without Chrome. PR #1313's reviews:
// (1) a paste's picture comes from this site or openvibe.media only: a backslash, a tab or another host is refused;
// (2) when ov-tip.js fails to load, the next tip tries again, and every tip that waited binds once it arrives;
// (3) a site's renderer that throws leaves a plain card (and a plain tooltip), never a stale picture or an empty tip.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function page() {
    const { window: w, document } = parseHTML('<!doctype html><html><head></head><body></body></html>');
    const errors = [];
    const ctx = {
        document, console, URL, Map, WeakMap, Set, JSON, Math, Date, Number, String, Array, Object, RegExp,
        location: { href: 'https://openvibe.example/paste/1', origin: 'https://openvibe.example' },
        innerWidth: 1280, innerHeight: 900, Event: w.Event,
        setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0,
        addEventListener: () => {}, reportError: (err) => errors.push(err),
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    return { ctx, document, errors, run: (file) => vm.runInContext(read(file), ctx, { filename: file }) };
}
const scripts = (document, file) => [...document.querySelectorAll('script')].filter((s) => s.src.split('?')[0].endsWith('/' + file));

// (1) The one address a paste can name.
{
    const { ctx, document, run } = page();
    run('ov-preview.js');
    const picture = (src) => { const host = document.createElement('div'); ctx.OvPreview.card(host, { kind: 'image', title: 'Picture', image: src }); return host.querySelector('img'); };
    const refused = ['/\\evil.example/x.png', '/\t/evil.example/x.png', '/\n/evil.example/x.png', '/\\\\evil.example/x.png', '//evil.example/x.png',
        'javascript:alert(1)', 'data:image/svg+xml,<svg/>', 'https://openvibe.media.evil.example/x.png', 'https://openvibe.media@evil.example/x.png',
        'http://openvibe.media/x.png', 'https://evil.example/x.png', '/ x.png', ''];
    for (const src of refused) assert.strictEqual(picture(src) === null, true, `refused: ${JSON.stringify(src)}`);
    assert.strictEqual(picture('/media/x.png').src, 'https://openvibe.example/media/x.png', 'a path on this site');
    assert.strictEqual(picture('https://openvibe.media/a/b.png').src, 'https://openvibe.media/a/b.png', 'openvibe.media');
}

// (2) ov-tip.js did not load: the next tip asks again, and what waited binds when it comes.
{
    const { ctx, document, run } = page();
    run('ov-preview.js');
    const a = document.createElement('button'), b = document.createElement('button');
    assert.strictEqual(ctx.OvPreview.tip(a, { kind: 'text', title: 'First', lines: ['one'] }), true);
    assert.strictEqual(a.getAttribute('data-ov-tip'), 'First', 'the plain title is there at once');
    const first = scripts(document, 'ov-tip.js');
    assert.strictEqual(first.length, 1, 'one load of ov-tip.js');
    ctx.OvPreview.tip(document.createElement('button'), { title: 'While loading' });
    assert.strictEqual(scripts(document, 'ov-tip.js').length, 1, 'no second load while the first is on its way');
    first[0].onerror();
    ctx.OvPreview.tip(b, { kind: 'text', title: 'Second', lines: ['two'] });
    const again = scripts(document, 'ov-tip.js');
    assert.strictEqual(again.length, 2, 'after a failed load the next tip loads ov-tip.js again');
    const bound = [];
    ctx.OVTip = { register: (el, draw) => bound.push([el, draw]) };
    again[1].onload();
    assert.ok(bound.some(([el]) => el === a) && bound.some(([el]) => el === b), 'the tips from before and after the failure both bind');
    const host = document.createElement('div');
    bound.find(([el]) => el === b)[1](host);
    assert.ok(host.querySelector('.ovprev.ovprev-large'), 'the bound drawing is the large preview');
    assert.ok(/[?]v=[0-9a-f]{12}$/.test(again[1].src), 'ov-tip.js by its content hash');
}

// (3) A renderer of the site's own that throws.
{
    const { ctx, document, errors, run } = page();
    run('ov-preview.js');
    assert.strictEqual(ctx.OvPreview.register('boom', (body) => { body.append(document.createElement('hr')); throw new Error('site renderer'); }), true);
    const host = document.createElement('div');
    host.append(document.createTextNode('the last paste'));
    const scene = ctx.OvPreview.card(host, { kind: 'boom', title: 'Broken kind', lines: ['words that still show'] });
    assert.ok(scene && host.firstChild === scene && host.childNodes.length === 1, 'the card is drawn again, not left as the last one');
    assert.strictEqual(scene.querySelector('.ovprev-body').textContent, 'words that still show', 'a plain card, without what the renderer half drew');
    assert.strictEqual(errors.length, 1, 'and the error is reported, not swallowed');

    // The same in the tooltip, through ov-tip.js itself.
    run('ov-tip.js');
    const el = document.createElement('button');
    document.body.append(el);
    ctx.OvPreview.tip(el, { kind: 'boom', title: 'Broken kind', lines: ['tip words'] });
    ctx.OVTip.show(el);
    const tip = document.querySelector('.ovtip');
    assert.ok(tip.querySelector('.ovprev-large'), 'the tip shows the plain preview');
    assert.ok(tip.textContent.includes('tip words'));

    // A drawing handed to OVTip.register that throws leaves the plain tooltip with its second line.
    const plain = document.createElement('button');
    plain.setAttribute('data-ov-tip', 'Plain words');
    plain.setAttribute('data-ov-tip-sub', 'Second line');
    document.body.append(plain);
    ctx.OVTip.register(plain, () => { throw new Error('rich tip'); });
    ctx.OVTip.show(plain);
    assert.strictEqual(tip.textContent, 'Plain wordsSecond line', 'the plain tooltip instead');
    assert.ok(!tip.classList.contains('ovtip-preview'), 'without the preview look');
    assert.strictEqual(errors.length, 3, 'each error reported');
}
console.log('ov-preview: only this site\'s and openvibe.media\'s pictures, a failed tip load retried, a throwing renderer leaves a plain card and tip');
