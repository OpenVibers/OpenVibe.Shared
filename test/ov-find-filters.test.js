'use strict';
const assert = require('assert/strict');
const legacy = require('../ov-find');
const find = legacy.OpenVibeFind;
assert.ok(find, 'the filter controller coexists with the existing AI Find API');
const fields = [
    { id: 'name', label: 'Name', kind: 'text' },
    { id: 'maker', label: 'Maker', kind: 'many', options: [{ value: 'google', label: 'Google' }, { value: 'openai', label: 'OpenAI' }] },
    { id: 'type', label: 'Type', kind: 'choice', options: [{ value: 'chat', label: 'Chat' }] },
    { id: 'price', label: 'Price', kind: 'range', min: 0, max: 10, step: .25, unit: '$' },
    { id: 'speed', label: 'Speed', kind: 'max', min: 0, max: 500, step: 10 },
    { id: 'rating', label: 'Rating', kind: 'min', min: 0, max: 5, step: .5 },
    { id: 'vision', label: 'Vision', kind: 'switch' },
    { id: 'order', label: 'Order', kind: 'sort', options: [{ value: 'new', label: 'Newest' }] },
    { id: 'day', label: 'Day', kind: 'date' },
];
const opts = { fields };
const values = { q: 'cheap vision', name: '  small model  ', maker: ['google', 'openai'], type: 'chat', price: { min: 0, max: 2.25 }, speed: 0, rating: 4.5, vision: true, order: 'new', day: '2028-02-29' };
const clean = { ...values, name: 'small model' };
assert.deepEqual(find.normalize(opts, values), clean);
const base = new URLSearchParams('other=kept&name=old&maker=old&maker=dup&price_max=9');
const written = find.write(opts, values, base);
assert.equal(written.get('other'), 'kept');
assert.equal(written.get('maker'), 'google,openai');
assert.equal(written.get('speed'), '0');
assert.deepEqual(find.read(opts, written), clean);
assert.deepEqual(find.read(opts, 'price_max=2&maker=google&maker=openai&vision=1'), { maker: ['google', 'openai'], price: { max: 2 }, vision: true });
assert.deepEqual(find.read(opts, 'price_min=1&rating=0'), { price: { min: 1 }, rating: 0 });
assert.deepEqual(find.read(opts, 'maker=unknown,google,google&price_min=9&price_max=2&speed=NaN&rating=9&order=bad&type=unknown&vision=maybe&day=2026-02-29'), { maker: ['google'] });
assert.deepEqual(find.read(opts, 'price_min=1.3&speed=0x10&rating=Infinity&day=2026-13-01'), {});
assert.deepEqual(find.read(opts, 'q=%20%20&name=%20&price_max=&vision=0&order='), {});
assert.deepEqual(find.normalize(opts, { maker: ['bad', 'openai', 'openai'], speed: '5', vision: 'false', rating: 0, price: { min: null, max: 0 }, day: '2026-04-31' }), { maker: ['openai'], price: { max: 0 }, rating: 0 });
assert.deepEqual(find.normalize(opts, { price: { min: 5 }, unknown: 'x' }), { price: { min: 5 } });
assert.equal(find.write(opts, {}, written).toString(), 'other=kept', 'clear removes every owned parameter only');
assert.equal(base.get('name'), 'old', 'caller params not mutated');
const markup = find.form({ ...opts, action: '/models', label: 'Search models', values: clean });
assert.match(markup, /^<form[^>]*method="get"[^>]*action="\/models"/);
assert.match(markup, /data-ov-find=/);
assert.match(find.form({...opts, placeholder:'Find a model or a provider'}), /type="search"[^>]*data-ov-trending="off"[^>]*placeholder="Find a model or a provider"|type="search"[^>]*placeholder="Find a model or a provider"[^>]*data-ov-trending="off"/);
assert.doesNotMatch(markup, /type="number"[^>]*data-ov-trending="off"/);
for (const n of ['q','name','maker','type','price_min','price_max','speed','rating','vision','order','day']) assert.match(markup, new RegExp('name="' + n + '"'));
// The native field style ends in an indexable class, for each input and select; the
// checkbox (and carried hidden fields) must not grow into full-size text controls.
for (const name of ['q','name','price_min','price_max','speed','rating','day'])
    assert.match(markup, new RegExp('<input class="ov-find-native-field"[^>]*name="' + name + '"'));
for (const name of ['maker','type','order'])
    assert.match(markup, new RegExp('<select class="ov-find-native-field"[^>]*name="' + name + '"'));
assert.doesNotMatch(markup, /<input class="ov-find-native-field"[^>]*type="checkbox"/);
assert.doesNotMatch(find.form({...opts, params:{keep:'yes'}}), /<input class="ov-find-native-field"[^>]*type="hidden"/);
assert.match(markup, /type="submit"/);
assert.match(markup, /value="openai" selected/);
assert.match(markup, /type="checkbox"[^>]*checked/);
assert.match(markup, /name="speed"[^>]*value="0"/);
assert.ok(!find.form({ fields: [{ id: 'x', kind: 'text', label: '<em>Hi</em>' }] }).includes('<em>Hi</em>'), 'server markup escapes descriptor text');
assert.ok(legacy.card && legacy.mount && legacy.inputOf, 'legacy AI Find remains');
console.log('ov-find-filters: all nine kinds, address roundtrip, bad values, native GET form ok');
