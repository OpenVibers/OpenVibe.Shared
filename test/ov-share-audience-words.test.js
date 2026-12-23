'use strict';
// The Share sheet in a service's own words (plan 235): a Wiki page set to "private" is also read by everyone with a role
// in that wiki (OpenVibe.Wiki server/wiki/access.js), so the sheet's "Only me" told its owner less than the truth. The
// share GET may carry audience_words (from the service's describe()), and the sheet then says those words on the choice,
// in the line under it, in the line under the link and in the "saving removes" warning. Without them, or with a word
// that is empty, not text or too long for a phone's segment, the sheet keeps its own. Words are text, never markup.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-share.js'), 'utf8');
const { document } = parseHTML('<!doctype html><html><head></head><body></body></html>');
const make = document.createElement.bind(document);
document.createElement = (tag, ...rest) => {
    const n = make(tag, ...rest);
    if (String(tag).toLowerCase() === 'dialog') { n.showModal = () => n.setAttribute('open', ''); n.close = () => n.removeAttribute('open'); }
    return n;
};
let answer = null;
const ctx = vm.createContext({ console, document, setTimeout, clearTimeout, URL, Promise });
ctx.window = ctx; ctx.globalThis = ctx; ctx.navigator = {};
ctx.location = { href: 'https://wiki.test/w/notes/plan', origin: 'https://wiki.test' };
ctx.requestAnimationFrame = (fn) => setTimeout(fn, 0);
ctx.fetch = async () => ({ ok: true, status: 200, headers: { get: () => '"1"' }, json: async () => JSON.parse(JSON.stringify(answer)) });
vm.runInContext(SRC, ctx);
assert.ok(ctx.OVShare && typeof ctx.OVShare.open === 'function', 'ov-share.js loads');

const OWNER = { subject: { type: 'user', id: 'usr_a' }, username: 'ada', display_name: 'Ada' };
const state = (extra) => ({
    audience: 'private', audiences: ['public', 'link', 'people', 'private'], roles: ['viewer'], title: 'Plan',
    link: 'https://wiki.test/w/notes/plan', you: { subject: OWNER.subject, role: 'owner' }, owner: OWNER, members: [],
    requests: [], transfer: null, ...extra,
});
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const text = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
async function sheet(s) {
    answer = s;
    ctx.OVShare.open({ kind: 'page', id: '7', title: 'Plan' });
    await flush();
    const dlg = [...document.querySelectorAll('dialog.ov-share')].pop();   // the one just opened (a closed one leaves after its motion)
    const opt = dlg.querySelector('[data-k="aud-private"]').closest('label');
    return {
        dlg,
        label: text(opt.querySelector('.ov-share-seglabel')),
        hint: opt.getAttribute('title'),
        desc: text(dlg.querySelector('.ov-share-desc')),
        linkFor: text(dlg.querySelector('.ov-share-linkfor')),
        warn: text(dlg.querySelector('.ov-share-warn')),
    };
}

const WIKI = {
    label: 'Wiki roles',
    title: 'You and this wiki’s roles',
    desc: 'You and everyone with a role in this wiki can read it.',
    link: 'Only you and this wiki’s roles can open this link.',
};

(async () => {
    // Without the service's words: the sheet's own, as before.
    let s = await sheet(state());
    assert.strictEqual(s.label, 'Only me');
    assert.strictEqual(s.desc, 'Only me. Only you can open it.');
    assert.strictEqual(s.linkFor, 'Only you can open this link. Choose who else can, below.');

    // A Wiki page: the service's words everywhere the choice is named, and "Only me" nowhere.
    s = await sheet(state({ audience_words: { private: WIKI } }));
    assert.strictEqual(s.label, 'Wiki roles', 'the segment says the service\'s label');
    assert.strictEqual(s.hint, WIKI.title, 'the segment\'s hint says the service\'s title');
    assert.strictEqual(s.desc, `${WIKI.title}. ${WIKI.desc}`, 'the line under the choice says who reads it');
    assert.strictEqual(s.linkFor, WIKI.link, 'the line under the link says who it opens for');
    assert.ok(!/Only me|Only you can open it\./.test(text(s.dlg)), 'the sheet does not say "Only me" on this page');
    // The other choices keep the sheet's words.
    assert.strictEqual(text(s.dlg.querySelector('[data-k="aud-public"]').closest('label')), 'Everyone');

    // The warning before saving away named people names the service's choice.
    s = await sheet(state({ audience_words: { private: WIKI }, members: [{ subject: { type: 'user', id: 'usr_b' }, username: 'bo', role: 'viewer' }] }));
    assert.strictEqual(s.warn, `${WIKI.title}: saving removes the person below.`);
    s = await sheet(state({ members: [{ subject: { type: 'user', id: 'usr_b' }, username: 'bo', role: 'viewer' }] }));
    assert.strictEqual(s.warn, 'Only me: saving removes the person below.', 'without words the warning is as before');

    // Words are text, never markup.
    s = await sheet(state({ audience_words: { private: { desc: '<img src=x onerror=alert(1)> and <b>roles</b>' } } }));
    assert.strictEqual(s.dlg.querySelector('.ov-share-desc img, .ov-share-desc b'), null, 'no markup from the service');
    assert.strictEqual(s.desc, 'Only me. <img src=x onerror=alert(1)> and <b>roles</b>');

    // A word that is empty, not text or too long for a phone keeps the sheet's own; one given is still used.
    s = await sheet(state({ audience_words: { private: { label: 'A label far too long for a segment', title: '   ', desc: 42, link: WIKI.link } } }));
    assert.strictEqual(s.label, 'Only me');
    assert.strictEqual(s.desc, 'Only me. Only you can open it.');
    assert.strictEqual(s.linkFor, WIKI.link);
    for (const bad of [null, 'Wiki roles', ['Wiki roles'], { private: null }, { private: 'Wiki roles' }, JSON.parse('{"__proto__":{"label":"x"}}')]) {
        s = await sheet(state({ audience_words: bad }));
        assert.strictEqual(s.label, 'Only me', `audience_words ${JSON.stringify(bad)} keeps the sheet's words`);
    }

    console.log('ov-share-audience-words: the sheet\'s own words, a service\'s words on the choice, its line, the link line and the warning, text only, bad words ignored');
})().catch((e) => { console.error(e); process.exit(1); });
