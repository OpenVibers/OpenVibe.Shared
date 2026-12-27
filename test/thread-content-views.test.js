'use strict';
// openvibe-shared/thread content views (plan-connected-content-1219 pieces 3 and 5): one thread renders as a
// Discord-like channel, a forum topic, a media-first grid and feed cards; the switcher works without script (CSS
// :has over the checked radio) and ov-thread.js remembers the chosen view per place in localStorage.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const t = require('../thread');

const media = [{ url: 'https://openvibe.media/o/med_ok/pic.png', alt: 'A safe <pic>', kind: 'image' },
    { url: '/files/notes.pdf', alt: 'Notes', kind: 'file' },
    { url: 'javascript:alert(1)', alt: 'bad' },
    { url: 'http://insecure.example/x.png', alt: 'not https', kind: 'image' }];
const thread = {
    id: 'th_123',
    title: 'Thread <title>',
    place: 'forum/space/topic',
    items: [
        { id: 1, author: { name: 'Alice <admin>' }, at: '2026-12-19T10:00:00Z', text: 'First <script>alert(1)</script> line', media,
            replies: [{ id: 11, author: 'Bob', at: '10:01', text: 'Reply <b>here</b>' }, { id: 12, author: { username: 'Cara' }, text: 'Second reply' }] },
        { id: 2, author: 'Bob', at: '2026-12-19T10:02:00Z', text: 'Second line', replies: [] },
    ],
};
const html = t.renderContentThread(thread, { view: 'forum' });

assert.ok(html.startsWith('<div class="ovcv" data-ovcv data-ovcv-place="forum/space/topic" data-ovcv-current="forum">'), html.slice(0, 160));
assert.ok(html.includes('<h2 class="ovcv-title">Thread &lt;title&gt;</h2>'), 'title escaped');
assert.ok(html.includes('<legend class="ovcv-sr">View</legend>'), 'the switcher names itself');
for (const view of ['channel', 'forum', 'media-grid', 'feed']) {
    const label = view === 'media-grid' ? 'Media' : view[0].toUpperCase() + view.slice(1);
    assert.ok(html.includes(`class="ovcv-radio" type="radio" name="ovcv-forum-space-topic-view" id="ovcv-forum-space-topic-tab-${view}" value="${view}" data-ovcv-view="${view}"${view === 'forum' ? ' checked' : ''}>`), `radio ${view}`);
    assert.ok(html.includes(`<label class="ovcv-tab" for="ovcv-forum-space-topic-tab-${view}">${label}</label>`), `tab ${view}`);
    assert.ok(html.includes(`<section class="ovcv-panel" id="ovcv-forum-space-topic-panel-${view}" data-ovcv-panel="${view}" aria-label="${label} view">`), `panel ${view}`);
}
assert.strictEqual((html.match(/ checked>/g) || []).length, 1, 'only the initial view is selected');
assert.strictEqual((html.match(/class="ovcv-panel"/g) || []).length, 4, 'all four skins are rendered from the same data');

// Every skin has its own structure over the same items and replies.
assert.match(html, /data-ovcv-panel="channel"[^>]*><ol class="ovcv-channel"><li class="ovcv-msg" data-item="1">/);
assert.match(html, /data-ovcv-panel="forum"[^>]*><ol class="ovcv-forum"><li class="ovcv-post" id="ovcv-forum-space-topic-post-1" data-item="1"><article class="ovcv-post-card"><header class="ovcv-post-head"><a class="ovcv-n" href="#ovcv-forum-space-topic-post-1">#1<\/a>/);
assert.match(html, /data-ovcv-panel="media-grid"[^>]*><div class="ovcv-media-grid"><article class="ovcv-media-card" data-item="1"><ul class="ovcv-media ovcv-media--grid"><li class="ovcv-media-item ovcv-media-image"><img src="https:\/\/openvibe\.media\/o\/med_ok\/pic\.png" alt="A safe &lt;pic&gt;" loading="lazy">/);
assert.match(html, /data-ovcv-panel="feed"[^>]*><div class="ovcv-feed"><article class="ovcv-feed-card" data-item="1"><div class="ovcv-item-head">/);
assert.ok(html.includes('<a class="ovcv-file" href="/files/notes.pdf" target="_blank" rel="noopener">Notes</a>'), 'a file media becomes a safe link');
assert.strictEqual((html.match(/class="ovcv-replies /g) || []).length, 4, 'replies appear in all four skins');
assert.ok(html.includes('<span class="ovcv-author">Alice &lt;admin&gt;</span>'), 'author escaped');
const built = t.renderContentThread({ id: 'anon-copy', items: [
    { id: 1, text: 'A guest post', replies: [{ id: 2, text: 'Reply' }] },
    { id: 3, author: 'Guest Speaker', text: 'On the show' },
] });
assert.match(built, /class="ovcv-author">anon<\/span>/, 'missing author gets the public anon label');
assert.match(built, /<b class="ovcv-author">anon<\/b>/, 'missing reply author gets the same label');
assert.match(built, /Guest Speaker/);
assert.match(built, /A guest post/);

assert.ok(html.includes('<p class="ovcv-text">First &lt;script&gt;alert(1)&lt;/script&gt; line</p>'), 'text escaped');
assert.ok(html.includes('<p class="ovcv-reply-text">Reply &lt;b&gt;here&lt;/b&gt;</p>'), 'reply escaped');
assert.ok(!html.includes('<script>alert(1)</script>') && !html.includes('<b>here</b>'), 'nothing from the text becomes markup');
assert.ok(!html.includes('javascript:') && !html.includes('insecure.example'), 'only https or local absolute media URLs render');
assert.ok(html.includes('4 replies') || html.includes('2 replies'), 'feed shows reply count');

// Custom initial view, place and allowed views; empty threads still draw the switcher and an empty line.
const custom = t.renderContentThread({ ...thread, view: 'media-grid' }, { place: 'custom place', views: ['feed', 'media-grid', 'bogus'], id: 'my thread!' });
assert.ok(custom.includes('data-ovcv-place="custom place" data-ovcv-current="media-grid"'));
assert.ok(custom.includes('name="my-thread-view"') && custom.includes('id="my-thread-tab-media-grid"'));
assert.ok(custom.includes('data-ovcv-view="media-grid" checked>'));
const contractDefault = t.renderContentThread({ ...thread, views: ['feed', 'media-grid'], preferred_view: 'media-grid' }, { place: 'contract' });
assert.ok(contractDefault.includes('data-ovcv-current="media-grid"') && contractDefault.includes('data-ovcv-view="media-grid" checked>'), 'contract preferred_view media-grid is honoured');
assert.ok(!contractDefault.includes('data-ovcv-view="channel"'), 'contract views limits the offered skins');
assert.ok(!custom.includes('data-ovcv-view="channel"') && !custom.includes('data-ovcv-view="bogus"'), 'only known allowed views are offered');
const fallback = t.renderContentThread({ ...thread, view: 'nope' }, { views: ['feed', 'forum'] });
assert.ok(fallback.includes('data-ovcv-current="forum"'), 'a disallowed initial view falls back to the first offered');
const empty = t.renderContentThread({ id: 'empty', items: [] });
assert.ok(empty.includes('No messages yet.') && empty.includes('No posts yet.') && empty.includes('Nothing shared yet.') && empty.includes('Nothing here yet.'));

// The CSS drives the four skins from the radios without script, and styles every class the component emits.
const css = fs.readFileSync(path.join(__dirname, '..', 'thread.css'), 'utf8');
for (const view of ['channel', 'forum', 'media-grid', 'feed']) {
    assert.ok(css.includes(`.ovcv:has(.ovcv-radio[value="${view}"]:checked) .ovcv-panel[data-ovcv-panel="${view}"] { display: block; }`), `:has rule for ${view}`);
}
const emitted = [...new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)))].filter((c) => c.startsWith('ovcv-'));
assert.ok(emitted.length >= 20, emitted.length);
const unstyled = emitted.filter((c) => !new RegExp(`\\.${c}(?![a-z0-9-])`).test(css));
assert.deepStrictEqual(unstyled, [], `classes without a CSS rule: ${unstyled.join(', ')}`);

// ── The browser script: restore the remembered view per place, save a change, independent boxes ─────────────────
const page = `<!doctype html><html><head><meta charset="utf-8"></head><body>${t.renderContentThread(thread, { place: 'forum/a' })}${t.renderContentThread({ ...thread, id: 'b' }, { place: 'chat/b' })}</body></html>`;
const doc = parseHTML(page);
const store = new Map([['ov.contentView:forum/a', 'media-grid'], ['ov.contentView:chat/b', 'feed']]);
doc.window.localStorage = {
    getItem: (key) => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => { store.set(key, String(value)); },
};
const nav = { clipboard: { writeText: async () => {} } };
const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-thread.js'), 'utf8');
delete globalThis.OVThread;
new Function('window', 'document', 'navigator', 'location', 'setTimeout', SRC)(doc.window, doc.document, nav, { hash: '' }, setTimeout);
const boxes = doc.document.querySelectorAll('[data-ovcv]');
assert.strictEqual(boxes.length, 2);
const first = boxes[0], second = boxes[1];
assert.strictEqual(first.getAttribute('data-ovcv-current'), 'media-grid', 'the first place restores its remembered view');
assert.strictEqual(first.querySelector('[data-ovcv-view="media-grid"]').checked, true);
assert.ok(!first.querySelector('[data-ovcv-view="channel"]').checked);
assert.strictEqual(second.getAttribute('data-ovcv-current'), 'feed', 'another place remembers its own view');
assert.strictEqual(second.querySelector('[data-ovcv-view="feed"]').checked, true);
assert.ok(!second.querySelector('[data-ovcv-view="media-grid"]').checked);

// A person picks Forum in the first place: the radio changes and the choice is saved only for that place.
const pick = first.querySelector('[data-ovcv-view="forum"]');
pick.checked = true;
pick.dispatchEvent(new doc.window.Event('change'));
assert.strictEqual(first.getAttribute('data-ovcv-current'), 'forum');
assert.strictEqual(store.get('ov.contentView:forum/a'), 'forum');
assert.strictEqual(store.get('ov.contentView:chat/b'), 'feed', 'the other place keeps its view');
assert.ok(doc.window.OVThread.contentViews);
assert.strictEqual(doc.window.OVThread.contentViews.STORAGE_PREFIX, 'ov.contentView:');
assert.deepStrictEqual(doc.window.OVThread.contentViews.VIEWS, ['channel', 'forum', 'media-grid', 'feed']);
assert.strictEqual(doc.window.OVThread.contentViews.select(first, 'bogus'), false, 'an unknown view is refused');
const narrow = parseHTML(`<!doctype html><body>${t.renderContentThread(thread, { place: 'narrow', views: ['feed'] })}</body>`);
assert.strictEqual(doc.window.OVThread.contentViews.select(narrow.document.querySelector('[data-ovcv]'), 'channel'), false, 'a view with no radio in that box is refused');

// No stored view, or storage throwing, keeps the server's initial view and still switches on click.
const doc2 = parseHTML(`<!doctype html><body>${t.renderContentThread(thread, { place: 'fresh', view: 'channel' })}</body>`);
doc2.window.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
delete globalThis.OVThread;
new Function('window', 'document', 'navigator', 'location', 'setTimeout', SRC)(doc2.window, doc2.document, nav, { hash: '' }, setTimeout);
const fresh = doc2.document.querySelector('[data-ovcv]');
assert.strictEqual(fresh.getAttribute('data-ovcv-current'), 'channel');
const feedRadio = fresh.querySelector('[data-ovcv-view="feed"]');
feedRadio.checked = true;
feedRadio.dispatchEvent(new doc2.window.Event('change'));
assert.strictEqual(fresh.getAttribute('data-ovcv-current'), 'feed', 'switching still works when storage throws');

// Distinct radio groups for every rendered thread, even omitted, identical or normalized-colliding places.
const radioNames = (html) => [...html.matchAll(/class="ovcv-radio"[^>]*name="([^"]+)"/g)].map((m) => m[1]);
const radioIds = (html) => [...html.matchAll(/class="ovcv-radio"[^>]*id="([^"]+)"/g)].map((m) => m[1]);
const omitted1 = t.renderContentThread({ items: [{ id: 'a', text: 'A' }] });
const omitted2 = t.renderContentThread({ items: [{ id: 'b', text: 'B' }] });
assert.notStrictEqual(radioNames(omitted1)[0], radioNames(omitted2)[0], 'omitted threads get separate radio groups');
assert.notStrictEqual(radioIds(omitted1)[0], radioIds(omitted2)[0], 'omitted threads get separate radio ids');
const samePlace1 = t.renderContentThread(thread, { place: 'same/place' });
const samePlace2 = t.renderContentThread(thread, { place: 'same/place' });
assert.notStrictEqual(radioNames(samePlace1)[0], radioNames(samePlace2)[0], 'identical places still get separate radio groups');
const collidingA = t.renderContentThread(thread, { place: 'a b' });
const collidingB = t.renderContentThread(thread, { place: 'a-b' });
assert.notStrictEqual(radioNames(collidingA)[0], radioNames(collidingB)[0], 'places normalizing to one id still stay separate');
assert.ok(collidingA.includes('data-ovcv-place="a b"') && collidingB.includes('data-ovcv-place="a-b"'), 'each thread keeps its own place key');
const dupDoc = parseHTML(`<!doctype html><body>${samePlace1}${samePlace2}</body>`);
dupDoc.window.localStorage = { getItem: () => null, setItem: () => {} };
delete globalThis.OVThread;
new Function('window', 'document', 'navigator', 'location', 'setTimeout', SRC)(dupDoc.window, dupDoc.document, nav, { hash: '' }, setTimeout);
const dupBoxes = dupDoc.document.querySelectorAll('[data-ovcv]');
const dupPick = dupBoxes[0].querySelector('[data-ovcv-view="forum"]');
dupPick.checked = true;
dupPick.dispatchEvent(new dupDoc.window.Event('change'));
assert.strictEqual(dupBoxes[0].getAttribute('data-ovcv-current'), 'forum');
assert.strictEqual(dupBoxes[1].getAttribute('data-ovcv-current'), 'channel', 'switching one thread never unchecks another thread');
assert.ok(dupBoxes[1].querySelector('[data-ovcv-view="channel"]').hasAttribute('checked'), 'the other thread keeps its own checked radio');
assert.ok(!dupBoxes[1].querySelector('[data-ovcv-view="forum"]').checked, 'the other thread radio stays unchecked');

// A generated suffix never equals a later public id: "a", "a", "a-2" (and the reverse order) give three distinct groups, ids and panels.
for (const order of [['sfx-a', 'sfx-a', 'sfx-a-2'], ['sfx-b-2', 'sfx-b', 'sfx-b']]) {
    const htmls = order.map((id) => t.renderContentThread({ items: [{ id: 'x', text: 'X' }] }, { id }));
    const names = htmls.map((h) => radioNames(h)[0]);
    assert.strictEqual(new Set(names).size, 3, `distinct radio groups for ${order}: ${names}`);
    const ids = htmls.flatMap((h) => radioIds(h));
    assert.strictEqual(new Set(ids).size, ids.length, `distinct radio ids for ${order}`);
    const panels = htmls.flatMap((h) => [...h.matchAll(/<section class="ovcv-panel" id="([^"]+)"/g)].map((m) => m[1]));
    assert.strictEqual(new Set(panels).size, panels.length, `distinct panel ids for ${order}`);
}

// Forum post ids follow the stable item key, not the item's position, so inserting a post keeps copied links.
const forumPostId = (html, item) => (new RegExp(`<li class="ovcv-post" id="([^"]+)" data-item="${item}"`).exec(html) || [])[1];
const beforeInsert = t.renderContentThread({ id: 'stable/thread', items: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] });
const afterInsert = t.renderContentThread({ id: 'stable/thread', items: [{ id: 'x', text: 'New first' }, { id: 'a', text: 'A' }, { id: 'b', text: 'B' }] });
assert.ok(forumPostId(beforeInsert, 'a').endsWith('-post-a'), 'the post id names the stable item key');
assert.strictEqual(forumPostId(beforeInsert, 'a'), forumPostId(afterInsert, 'a'), 'inserting a post keeps the copied link target');
assert.strictEqual(forumPostId(beforeInsert, 'b'), forumPostId(afterInsert, 'b'), 'later post links stay stable too');
assert.ok(afterInsert.includes(`href="#${forumPostId(afterInsert, 'b')}"`), 'the forum permalink points at the stable post id');

// A long file name in a file link wraps inside its card instead of forcing horizontal scroll.
assert.match(css, /\.ovcv-file \{[^}]*min-width:\s*0[^}]*\}/);
assert.match(css, /\.ovcv-file \{[^}]*overflow-wrap:\s*anywhere[^}]*\}/);

// A copied forum permalink opens the forum panel even when the stored view is another skin.
const hashHtml = t.renderContentThread(thread, { place: 'hash/place', view: 'channel' });
const hashDoc = parseHTML(`<!doctype html><body>${hashHtml}</body>`);
const hashTarget = hashDoc.document.querySelector('.ovcv-post[data-item="2"]').getAttribute('id');
hashDoc.window.localStorage = { getItem: () => 'feed', setItem: () => {} };
delete globalThis.OVThread;
new Function('window', 'document', 'navigator', 'location', 'setTimeout', SRC)(hashDoc.window, hashDoc.document, nav, { hash: '#' + encodeURIComponent(hashTarget) }, setTimeout);
const hashBox = hashDoc.document.querySelector('[data-ovcv]');
assert.strictEqual(hashBox.getAttribute('data-ovcv-current'), 'forum', 'the hash target opens its panel view even when storage remembers feed');
assert.strictEqual(hashBox.querySelector('[data-ovcv-view="forum"]').checked, true);
assert.ok(!hashBox.querySelector('[data-ovcv-view="feed"]').checked);

console.log('thread-content-views: one thread renders four skins; CSS switches without script; the view is remembered per place');
