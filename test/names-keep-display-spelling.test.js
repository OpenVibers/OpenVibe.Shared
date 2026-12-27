'use strict';
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const subject = 'usr_01JZ0000000000000000000AAA';
(async () => {
    const calls = [];
    global.fetch = async (url, options) => {
        calls.push(String(url));
        assert.equal(options.credentials, 'omit');
        if (String(url).includes('/people/subjects')) return { ok: true, json: async () => ({ subjects: { alex: subject } }) };
        return { ok: true, json: async () => ({ equipped: [{ subject, username: 'alex', display_name: 'Alex', slots: { 'live.name_effect:name_effect': { token: 'name-fx-rainbow' } } }] }) };
    };
    require('../items');
    const { document } = parseHTML(`<main>
        <a id="link" data-ov-user="alex" href="/@alex" title="alex"> @<b>al</b>ex </a>
        <span id="upper" data-ov-subject="${subject}">ALEX</span>
        <span id="different" data-ov-subject="${subject}">Alexander</span>
        <span id="words" data-ov-subject="${subject}">alex posted</span>
        <span id="handle" data-ov-subject="${subject}" data-ov-handle>@alex</span>
        <code><span id="code" data-ov-subject="${subject}">alex</span></code>
        <div contenteditable="true"><span id="edit" data-ov-subject="${subject}">alex</span></div>
        <button data-copy="alex"><span id="copy" data-ov-subject="${subject}">alex</span></button>
        <textarea data-ov-subject="${subject}" id="input">alex</textarea>
    </main>`);
    const before = new Map([...document.querySelectorAll('[id]')].map(el => [el.id, el.textContent]));
    const link = document.getElementById('link'), bold = link.querySelector('b');
    let clicked = false;
    bold.addEventListener('click', () => { clicked = true; });
    await OpenVibeItems.decorate(document);
    assert.equal(link.textContent, ' @Alex ');
    assert.equal(link.getAttribute('href'), '/@alex');
    assert.equal(link.getAttribute('title'), 'alex');
    assert.equal(link.dataset.ovUser, 'alex');
    assert.equal(link.querySelector('b'), bold, 'keep child nodes and their listeners');
    bold.dispatchEvent(new document.defaultView.Event('click'));
    assert.equal(clicked, true);
    assert.equal(document.getElementById('upper').textContent, 'Alex');
    for (const id of ['different', 'words', 'handle', 'code', 'edit', 'copy', 'input']) assert.equal(document.getElementById(id).textContent, before.get(id), id);
    for (const [id, text] of before) assert.equal(document.getElementById(id).textContent.length, text.length, `${id}: same length`);
    assert.equal(calls.filter(u => u.includes('/items/equipped?')).length, 1, 'spelling rides the existing equipped request');
    assert.equal(calls.length, 2, 'subject lookup plus equipped set only');
    assert.ok(link.classList.contains('name-fx-rainbow'), 'decoration still applies');
    const later = document.createElement('span');
    later.dataset.ovSubject = subject; later.textContent = '@alex'; document.querySelector('main').append(later);
    await OpenVibeItems.decorate(document);
    assert.equal(later.textContent, '@Alex');
    assert.equal(calls.length, 2, 'cached spelling also corrects later names');
    for (const display of [undefined, '', 'Alexander', 'ALİX', '<b>Alex</b>']) {
        OpenVibeItems._cache.get(subject).display_name = display;
        const { document: d } = parseHTML(`<span data-ov-subject="${subject}">alex</span>`);
        await OpenVibeItems.decorate(d);
        assert.equal(d.querySelector('span').textContent, 'alex', `ignore nonmatching display ${display}`);
    }
    OpenVibeItems._cache.clear();
    let release;
    const held = new Promise(resolve => { release = resolve; });
    global.fetch = async () => { await held; return { ok: true, json: async () => ({ equipped: [{ subject, display_name: 'Alex', slots: {} }] }) }; };
    const { document: moved } = parseHTML(`<span data-ov-subject="${subject}">alex</span>`);
    const pending = OpenVibeItems.decorate(moved);
    await new Promise(resolve => setImmediate(resolve));
    moved.querySelector('span').dataset.ovSubject = 'usr_01JZ0000000000000000000BBB';
    release();
    await pending;
    assert.equal(moved.querySelector('span').textContent, 'alex', 'late response cannot rename a retargeted element');
    assert.equal(moved.querySelector('span').dataset.ovItems, undefined, 'retargeted element can be decorated again');
    OpenVibeItems._cache.clear();
    global.fetch = async () => { throw new Error('offline'); };
    const { document: offline } = parseHTML(`<a data-ov-subject="${subject}" href="/@alex">alex</a>`);
    await OpenVibeItems.decorate(offline);
    assert.equal(offline.querySelector('a').textContent, 'alex', 'failed request preserves usable text');
    assert.equal(offline.querySelector('a').getAttribute('href'), '/@alex');
    console.log('Marked names keep display spelling, markup and handles with no extra request');
})().catch(error => { console.error(error); process.exitCode = 1; });
