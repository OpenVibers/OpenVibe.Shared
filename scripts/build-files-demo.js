#!/usr/bin/env node
'use strict';
// Writes docs/files-demo.html: every kind of file drawn by OVFiles.draw() on the server (Node), in every size, with the
// Markdown through openvibe-sdk/markdown. The page reads without script; ov-files.js makes it live. Serve the package
// root and open /docs/files-demo.html (?mode=light for the light half). node scripts/build-files-demo.js [--check]
const fs = require('fs');
const path = require('path');
const OVFiles = require('../ov-files');
const { renderMarkdown } = require('openvibe-sdk/markdown');
const X = require('../test/fixtures/file-views');

const OUT = path.join(__dirname, '..', 'docs', 'files-demo.html');
const markdown = (s) => renderMarkdown(s, { headingShift: 2 });
const actions = [{ label: 'Send in Chat', href: 'https://openvibe.chat/share', icon: 'send' }, { label: 'Keep in Locker', href: 'https://openvibe.network/locker', icon: 'lock' }];
const card = (m, o = {}) => OVFiles.draw(m, { href: `/docs/files/${m.name}`, markdown, actions: o.actions, ...o });
const KINDS = ['tree', 'markdown', 'code', 'log', 'text', 'diff', 'archive', 'pdf', 'image', 'video', 'audio', 'subtitles', 'calendar', 'notebook', 'geo', 'font', 'model3d', 'binary'];

function build() {
    const sections = [
        `<section><h2>In a sentence</h2><p>The list is in ${card(X.table, { size: 'chip', view: '/docs/files-demo.html#med_affected01' })}, the notes in ${card(X.markdown, { size: 'chip' })}, and row 7 is ${card(X.table, { size: 'chip', title: 'the odd one', at: 'R7', view: '/docs/files-demo.html' })}.</p></section>`,
        `<section><h2>A shelf</h2>${[X.table, X.archive, X.pdf, X.log].map((m) => card(m, { size: 'line' })).join('')}</section>`,
        `<section><h2>A table, as a card</h2>${card(X.table, { caption: 'Accounts the late key rotation reached. Press a column\'s name for its shape.', actions, at: 'R7' })}</section>`,
        `<section><h2>A table, open, only the affected rows, largest first</h2>${card(X.table, { size: 'open', anchor: 'open-table', where: 'status=affected', sort: '-amount', columns: 'account,status,amount,seen,note' })}</section>`,
        ...KINDS.map((k) => `<section><h2>${k}</h2>${card(X[k], { at: k === 'code' ? 'L5-9' : k === 'tree' ? '/people/1/role' : undefined, actions: k === 'pdf' ? actions : undefined })}</section>`),
        `<section><h2>A file that cannot be read</h2>${card(X.problem)}</section>`,
        `<section><h2>What the owner sees</h2>${card(X.owner)}</section>`,
    ];
    return `<!doctype html>
<html lang="en" data-theme-mode="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Files: every kind, drawn the same way</title>
<!-- Made by scripts/build-files-demo.js from test/fixtures/file-views.js: do not edit by hand. test/ov-files-chrome.test.js runs it. -->
<script>document.documentElement.setAttribute('data-theme-mode', /[?&]mode=light\\b/.test(location.search) ? 'light' : 'dark');</script>
<link rel="stylesheet" href="../ov-files.css">
<style>
body { margin: 0; background: var(--bg-primary, #0a0f1c); color: var(--text-primary, #e6edf7); font: 15px/1.5 system-ui, sans-serif; }
html[data-theme-mode="light"] body { background: var(--bg-primary, #f6f7fb); color: var(--text-primary, #0f172a); }
main { max-width: 880px; margin: 0 auto; padding: 16px; }
h1 { font-size: 22px; margin: 8px 0; } h2 { font-size: 13px; margin: 28px 0 6px; text-transform: uppercase; letter-spacing: .06em; opacity: .8; }
.modes { display: flex; gap: 8px; } .modes a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; border: 1px solid currentColor; border-radius: 22px; color: inherit; text-decoration: none; }
</style>
</head>
<body>
<main>
<h1>Every file, the same way everywhere</h1>
<p class="modes"><a href="?mode=dark">Dark</a><a href="?mode=light">Light</a></p>
${sections.join('\n')}
</main>
<script src="../ov-glyphs.js"></script>
<script src="../ov-files.js"></script>
</body>
</html>
`;
}

if (require.main === module) {
    const html = build();
    if (process.argv.includes('--check')) {
        const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === html;
        console.log(same ? 'current' : 'stale: run node scripts/build-files-demo.js');
        process.exit(same ? 0 : 1);
    }
    fs.writeFileSync(OUT, html);
    console.log(`wrote ${path.relative(process.cwd(), OUT)} (${html.length} bytes)`);
}
module.exports = { build, OUT };
