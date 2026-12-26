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
    assert.strictEqual(s.desc, 'Private. <img src=x onerror=alert(1)> and <b>roles</b>', 'a line from the service, so not the sheet\'s Only me');

    // A word the sheet cannot use never brings back its own narrower words beside the service's (plan 235 review, 12-22):
    // the sheet said "Only me. Only you can open it." above "Only you and this wiki's roles can open this link."
    const ONLY_ME = /Only me|Only you can open/;
    const BO = [{ subject: { type: 'user', id: 'usr_b' }, username: 'bo', role: 'viewer' }];
    s = await sheet(state({ audience_words: { private: { label: 'A label far too long for a segment', title: '   ', desc: 42, link: WIKI.link } } }));
    assert.strictEqual(s.label, 'A label far too…', 'a label too long for the segment is cut, not swapped for Only me');
    assert.strictEqual(s.desc, 'A label far too long for a segment.', 'the line names the service\'s choice and claims nothing of its own');
    assert.strictEqual(s.linkFor, WIKI.link);
    assert.ok(!ONLY_ME.test(text(s.dlg)), 'no "Only me" beside the service\'s words');
    // The Wiki's own name for the choice (41 characters) on the segment.
    s = await sheet(state({ audience_words: { private: { ...WIKI, label: 'Private (people with a role in this wiki)' } } }));
    assert.strictEqual(s.label, 'Private (people…');
    assert.ok(!ONLY_ME.test(text(s.dlg)), 'a long label is not Only me');
    // A line over 200 characters is cut at the end, its beginning (who reads it) kept.
    const LONG = `${WIKI.desc} ${'Editors, reviewers and the wiki owner all have roles. '.repeat(4)}`;
    s = await sheet(state({ audience_words: { private: { ...WIKI, desc: LONG } } }));
    assert.ok(s.desc.startsWith(`${WIKI.title}. ${WIKI.desc}`), s.desc);
    assert.ok(s.desc.endsWith('…') && s.desc.length <= WIKI.title.length + 2 + 200, s.desc);
    // A label and a line, no title: the hint, the line and the warning use the label, never Only me.
    s = await sheet(state({ audience_words: { private: { label: 'Wiki roles', desc: WIKI.desc } }, members: BO }));
    assert.strictEqual(s.hint, 'Wiki roles');
    assert.strictEqual(s.desc, `Wiki roles. ${WIKI.desc}`);
    assert.strictEqual(s.warn, 'Wiki roles: saving removes the person below.');
    assert.strictEqual(s.linkFor, '', 'no "Only you can open this link" under a renamed choice');
    assert.ok(!ONLY_ME.test(text(s.dlg)), 'label and line only');
    // A title only: the segment takes it, cut to fit.
    s = await sheet(state({ audience_words: { private: { title: WIKI.title } } }));
    assert.strictEqual(s.label, 'You and this wi…');
    assert.strictEqual(s.desc, `${WIKI.title}.`);
    assert.ok(!ONLY_ME.test(text(s.dlg)), 'title only');
    // A line only, no name: the choice is called by what it is, not "Only me".
    s = await sheet(state({ audience_words: { private: { desc: WIKI.desc } } }));
    assert.strictEqual(s.label, 'Private');
    assert.strictEqual(s.desc, `Private. ${WIKI.desc}`);
    assert.ok(!ONLY_ME.test(text(s.dlg)), 'line only');
    // Words for People: the switch note and the link line are the service's too.
    s = await sheet(state({ audience: 'people', audience_words: { people: { label: 'Roles+people' } }, members: BO }));
    assert.strictEqual(s.linkFor, '', 'no "Only you and the people below" under a renamed People');
    assert.ok(!/Only you and the people below/.test(text(s.dlg)));
    for (const bad of [null, 'Wiki roles', ['Wiki roles'], { private: null }, { private: 'Wiki roles' }, JSON.parse('{"__proto__":{"label":"x"}}')]) {
        s = await sheet(state({ audience_words: bad }));
        assert.strictEqual(s.label, 'Only me', `audience_words ${JSON.stringify(bad)} keeps the sheet's words`);
    }

    console.log('ov-share-audience-words: the sheet\'s own words, a service\'s words on the choice, its line, the link line and the warning, text only, bad words ignored');
})().catch((e) => { console.error(e); process.exit(1); });
