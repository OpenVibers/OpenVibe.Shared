'use strict';
const assert = require('node:assert/strict');
const { auditSource } = require('../name-display-audit');
const bad = [
    'html`<a href="/@${u.username}">@${esc(u.username)}</a>`',
    '`<strong>${u.username || u.display_name}</strong>`',
    '`<span>${u ? `@${u.username}` : "Someone"}</span>`',
    'name.textContent = "@" + user.username;',
    'name.innerText = person.handle;',
    '`<p>${escape(row.owner_username)}</p>`',
    '"<span>" + esc(person.username) + "</span>"',
    '<script>name.textContent = user.username;</script>',
];
for (const source of bad) assert.equal(auditSource(source, source.startsWith('<script>') ? 'page.html' : 'source.js').length, 1, source);
const good = [
    'html`<a href="/@${u.username}" data-ov-user="${u.username}">@${esc(u.display_name || u.username)}</a>`',
    '`<span>${displayUsername(u)}</span>`',
    '`<span data-ov-handle>@${u.username}</span>`',
    '`<input value="${u.username}"><code>@${u.username}</code>`',
    '`<span>${u.username ? html`<a href="/@${u.username}">${u.display_name || u.username}</a>` : "Someone"}</span>`',
    'face.textContent = person.username.slice(0, 1).toUpperCase();',
];
for (const source of good) assert.deepEqual(auditSource(source), [], source);
assert.equal(auditSource('<a href="/@<%= u.username %>"><%= u.username %></a>', 'page.ejs').length, 1);
assert.deepEqual(auditSource('<a href="/@<%= u.username %>"><%= u.display_name || u.username %></a>', 'page.ejs'), []);
assert.deepEqual(auditSource('html`<code${attrs}>${u.username}</code>`'), []);
assert.match(auditSource('const = ;')[0].reason, /Cannot audit syntax/);
// display-property-and-conjunction-and-uppercase: a display-named property is not a handle, `a && b` shows b,
// and a whole handle in another case is still the handle. Initials stay exempt.
for (const prefix of ['u.', '']) {
    const cases = [
        `${prefix}displayUsername`,
        `${prefix}displayUsername || ${prefix}username`,
        `${prefix}display_name && ${prefix}username`,
        `${prefix}username && ${prefix}display_name`,
        `${prefix}username.toUpperCase()`,
    ];
    assert.deepEqual(cases.map(e => auditSource('`<span>${' + e + '}</span>`').length), [0, 0, 1, 0, 1], `display-property-and-conjunction-and-uppercase (${prefix || 'identifier'})`);
    assert.deepEqual(cases.map(e => auditSource(`el.textContent = ${e};`).length), [0, 0, 1, 0, 1], `same decisions for DOM text (${prefix || 'identifier'})`);
    const initials = [`${prefix}username.charAt(0).toUpperCase()`, `${prefix}username.slice(0, 2).toUpperCase()`, `${prefix}username[0].toUpperCase()`];
    assert.deepEqual(initials.map(e => auditSource('`<span>${' + e + '}</span>`').length), [0, 0, 0], 'initials remain exempt');
}
assert.deepEqual(auditSource('`<span data-ov-handle>@${u.username.toLowerCase()}</span>`'), [], 'explicit handles remain exempt');
console.log('Visible text rejects bare handles, including username-first fallbacks; addresses and explicit handles remain valid');
