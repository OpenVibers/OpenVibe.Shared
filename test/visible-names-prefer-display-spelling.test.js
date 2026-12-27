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
console.log('Visible text rejects bare handles, including username-first fallbacks; addresses and explicit handles remain valid');
