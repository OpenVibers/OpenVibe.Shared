'use strict';
// openvibe-shared/thread's renderThread (4.215.0): the inline Community thread Video, Pics, Community's paste page and
// /c show, carried from OpenVibe.MediaHub test/comments-inline.test.js and OpenVibe.Community's page tests. The
// markup is one renderer: attachments only where the site allows them, the draft kept, and signed out the composer's
// spot is one sign-in line (the whole empty state when nobody has commented).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { renderThread } = require('../thread');
const files = require('../files');
const serve = require('../serve');

const answer = {
    thread: { id: 'cth_1234567890123456789012' }, viewer: { can_comment: true },
    comments: [{ id: 10, message: 'A <picture>', author: { username: 'alice', display_name: 'Alice', avatar_url: 'https://openvibe.network/avatar/alice' },
        created_at: '2026-11-10T12:00:00Z', reply_count: 3, can_delete: true,
        attachments: [{ id: 'med_01JAB2C3D4E5F6G7H8J9K0MNPQ', name: 'image.png', media_type: 'image/png' },
            { id: 'med_01JAB2C3D4E5F6G7H8J9K0MNPR', name: 'notes.pdf', media_type: 'application/pdf' }],
        replies: [{ id: 11, parent_id: 10, reply_to_id: 10, reply_to: { display_name: 'Alice' }, message: 'First', author: { username: 'bob', display_name: 'Bob' } },
            { id: 12, parent_id: 10, reply_to_id: 11, reply_to: { display_name: 'Bob' }, message: 'Second', author: { username: 'alice', display_name: 'Alice' } }],
    }],
};
const options = { answer, base: '/watch?v=12345678901', post: '/u/vup_1/comments', remove: '/u/vup_1/comments/delete', sort: 'top' };

const signedOut = renderThread({ ...options, signedIn: false });

// The forum layout (4.364.0; the owner, 12-05: "that forum type feel of the old school days"): numbered posts with
// permalinks, Quote beside Reply, no link to itself on the forum's own page; the comment layout stays unnumbered.
const forum = renderThread({ ...options, signedIn: true, layout: 'forum', forumLink: false });
assert.match(forum, /class="ovc-thread ovc-thread--forum"/);
assert.match(forum, /<a class="ovc-n" href="#comment-10" title="Link to this post">#1<\/a>/);
assert.match(forum, /<a class="ovc-n" href="#comment-11" title="Link to this post">#1\.1<\/a>/);
assert.match(forum, /<a class="ovc-n" href="#comment-12" title="Link to this post">#1\.2<\/a>/);
assert.match(forum, /data-ovc-quote="A &lt;picture&gt;" data-ovc-quote-name="Alice">Quote<\/a>/, 'Quote carries the words, escaped');
assert.doesNotMatch(forum, /class="ovc-open"/, 'no forum link on the forum page');
assert.doesNotMatch(renderThread({ ...options, signedIn: true }), /ovc-n|data-ovc-quote|ovc-thread--forum/, 'comments stay as they were');
// An agent the person authorized wrote the comment (12-17, M20; author.via): the person's name stands
// with "via <agent>" beside it, escaped, and a comment without via carries no badge.
const viaSubject = 'usr_01JKMNPQRSTVWXYZ0123456789';
const viaHtml = renderThread({ ...options, signedIn: false, answer: { ...answer, comments: [
    { ...answer.comments[0], replies: [], author: { subject_id: viaSubject, username: 'alice', display_name: 'Someone else', via: { name: 'Chat<GPT>', by: 'agent:agt_x' } } },
] } });
const viaHeader = viaHtml.match(/<article class="ovc-comment" id="comment-10"><header>(.*?)<\/header>/s)?.[1];
assert.ok(viaHeader.includes(`src="https://openvibe.network/avatar/u/${viaSubject}?s=80"`), 'delegated comment keeps the person’s subject-based avatar');
const viaAuthor = `<a href="https://openvibe.network/u/${viaSubject}"><span data-ov-subject="${viaSubject}">alice</span></a>`;
const viaBadge = '<span class="ovc-via" title="Posted by Chat&lt;GPT&gt; for this person, with their permission">via Chat&lt;GPT&gt;</span>';
assert.ok(viaHeader.includes(viaAuthor + ' ' + viaBadge), 'the canonical person link and label precede the separately escaped agent badge');
assert.ok(!signedOut.includes('ovc-via'), 'no badge without author.via');
// A long valid agent name on a nested reply: the full name renders (title carries it) and the
// stylesheet constrains the pill in the 150 px author rail so it ellipsizes instead of clipping
// the attribution (12-17, D19 review).
const longVia = renderThread({ ...options, signedIn: false, layout: 'forum', answer: { ...answer, comments: [
    { ...answer.comments[0], replies: [{ id: 13, parent_id: 10, message: 'Nested', author: { username: 'alice', display_name: 'Alice', via: { name: 'A very long agent name that keeps going and going', by: 'agent:agt_y' } } }] },
] } });
assert.ok(longVia.includes('via A very long agent name that keeps going and going'), 'the long name renders in full');
const cssNow = fs.readFileSync(path.join(__dirname, '..', 'thread-inline.css'), 'utf8');
assert.match(cssNow, /\.ovc-via \{[^}]*max-width: 100%; overflow: hidden; text-overflow: ellipsis;/, 'the via pill ellipsizes rather than overflowing');
assert.match(cssNow, /header \.ovc-via \{ min-width: 0; \}/, 'the pill can shrink inside the rail');
assert.match(cssNow, /\.ovc-via \{[^}]*box-sizing: border-box;/, 'the pill max-width includes its padding and border (no overshoot past the rail)');
assert.match(cssNow, /header > a:not\(\.ovc-n\) \{ overflow-wrap: anywhere; \}/, 'a long author name wraps in the rail');
const quoted = renderThread({ ...options, signedIn: true, answer: { ...answer, comments: [{ ...answer.comments[0], replies: [], reply_count: 0, message: '> Bob wrote:\n> <b>hi</b>\n\nAnd me' }] } });
assert.match(quoted, /<blockquote class="ovc-quote"><cite>Bob wrote<\/cite><span>&lt;b&gt;hi&lt;\/b&gt;<\/span><\/blockquote><p>And me<\/p>/, 'a quote is a quote block, escaped');
assert.match(signedOut, /class="ovc-thread"/);
assert.match(signedOut, /Sign in to comment/);
assert.doesNotMatch(signedOut, /data-ovt-composer/);
assert.doesNotMatch(signedOut, /<nav class="ovc-order"/, 'one top-level comment has nothing to put in order');
assert.doesNotMatch(signedOut, /ovk-empty/, 'the empty box is gone; the sign-in line says it');
assert.match(signedOut, /1 more reply/);
assert.match(signedOut, /href="https:\/\/openvibe.network\/@alice"/);
assert.match(signedOut, /class="ovc-target"/);
assert.match(signedOut, /&lt;picture&gt;/);
assert.match(signedOut, /<img src="https:\/\/openvibe.media\/o\/med_/);
assert.match(signedOut, /notes.pdf/);
assert.match(signedOut, /%2Fwatch%3Fv%3D12345678901%26sort%3Dtop/);
// 4.440.0 (the owner, 12-15: "icon only"): an icon button in the head, named for screen readers and in its tooltip.
assert.match(signedOut, /<a class="ovc-open" href="https:\/\/openvibe.community\/c\/cth_1234567890123456789012" title="Open this discussion on OpenVibe.Community" aria-label="Open this discussion as a forum thread on OpenVibe.Community"><i class="ovg-fill" data-ov-icon="open" aria-hidden="true"><\/i><span class="ovc-sr">Forum thread<\/span><\/a>/, 'the forum thread is an icon button in the head, named for screen readers');
assert.match(require('fs').readFileSync(require('path').join(__dirname, '..', 'thread-inline.css'), 'utf8'), /\.ovc-open \{ justify-content: center; width: 40px; padding: 0;/, 'a 40 px round button');
assert.doesNotMatch(signedOut, /ovc-community|\u2192/, 'no text arrow');

// Top and Newest appear only when there is something to order.
const two = renderThread({ ...options, answer: { ...answer, comments: [...answer.comments, { ...answer.comments[0], id: 20, replies: [], reply_count: 0 }] }, signedIn: false });
assert.match(two, /<nav class="ovc-order"/);
assert.match(two, /sort=new/);
assert.match(two, /aria-current="page"/);

const signedIn = renderThread({ ...options, signedIn: true, replyId: 11 });
assert.match(signedIn, /data-ovt-composer/);
assert.match(signedIn, /name="parent_id" value="11"/);
assert.match(signedIn, /data-ovt-files/);
assert.match(signedIn, /name="comment_id" value="10"/);
assert.match(signedIn, /Up to four files, 16 MB each/);

// Community's paste page and Pics allow files; a thread that does not (attachmentsAllowed: false) draws no picker.
const noFiles = renderThread({ ...options, signedIn: true, attachmentsAllowed: false });
assert.doesNotMatch(noFiles, /data-ovt-files/);
assert.doesNotMatch(noFiles, /Up to four files/);
assert.doesNotMatch(noFiles, /enctype="multipart\/form-data"/);
assert.match(noFiles, /data-ovt-composer/);

// A failed post keeps the person's draft in the box, escaped.
const draft = renderThread({ ...options, signedIn: true, draft: 'half <b>written</b>' });
assert.match(draft, /data-ovt-text required>half &lt;b&gt;written&lt;\/b&gt;<\/textarea>/);

// Signed out with no comments yet: one line, not the line plus an empty-state box.
const emptyOut = renderThread({ ...options, answer: { ...answer, comments: [] }, signedIn: false });
assert.match(emptyOut, /<p class="ovc-signin"><span class="ovc-none-mark" aria-hidden="true">.*?<\/span><span>Be the first to comment\.<\/span> <a /, 'signed out with no comments: one line with its mark, sign-in beside it');
assert.doesNotMatch(emptyOut, /ovk-empty/);
assert.doesNotMatch(emptyOut, /<nav class="ovc-order"/);
assert.match(renderThread({ ...options, answer: { ...answer, comments: [] }, signedIn: true }), /<p class="ovc-none"><span class="ovc-none-mark" aria-hidden="true">.*?<\/span><span>No comments yet\. Say the first thing\.<\/span><\/p>/);

// The stylesheet is a sibling this package serves like thread.css: listed, present, content-addressed.
assert.ok(files.STYLES.includes('thread-inline.css'), 'thread-inline.css is a browser stylesheet');
assert.ok(fs.existsSync(path.join(__dirname, '..', 'thread-inline.css')));
assert.match(serve.url('thread-inline.css'), /^\/shared\/thread-inline\.css\?v=[0-9a-f]{12}$/);

process.stdout.write('Inline thread: order only with two, one sign-in line when empty, attachments and drafts per site, the hashed stylesheet\n');
