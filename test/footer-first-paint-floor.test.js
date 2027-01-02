'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const footer = require('../footer-server');
const shell = require('../shell');
const frame = require('../frame');

const cfg = { service: 'tools', variant: 'compact', pulse: false, shipped: false, structuredData: false };
const printed = footer.ssr(cfg);
const doc = (body, attrs = '') => `<!doctype html><html><head></head><body${attrs}><div id="navbar-mount"></div>${body}</body></html>`;
const finish = (body, options = {}, attrs = '') => frame.finishDocument(doc(body, attrs), { name: 'OpenVibe.Tools', footerFloor: true, ...options });
const marked = /<body[^>]*data-ovf-floor/;

// Off by default: the renderer cannot see a site's CSS (Exchange's chat: a 100dvh flex body with a flex:1 pane and a
// hidden footer; a row body), so a page that does not ask keeps the measured floor.
assert.doesNotMatch(shell.page({ name: 'OpenVibe.Tools', footer: cfg }), marked, 'shell leaves the layout alone unless asked');
assert.doesNotMatch(shell.page({ name: 'OpenVibe.Exchange', bodyClass: 'ex-app ex-companion-shell', footer: cfg }), marked, 'a site-owned app body is not marked');
assert.doesNotMatch(frame.finishDocument(doc('<main>A page</main>' + printed), { name: 'OpenVibe.Tools' }), marked, 'finishDocument leaves the layout alone unless asked');
assert.doesNotMatch(frame.finishDocument(doc(printed, ' style="display:flex;flex-direction:row"'), { name: 'OpenVibe.Tools' }), marked, 'a row body is not marked');
assert.doesNotMatch(shell.page({ name: 'OpenVibe.Tools', footer: cfg, footerFloor: false }), marked, 'false stays off');
assert.doesNotMatch(shell.page({ name: 'OpenVibe.Tools', footer: cfg, footerFloor: 'yes' }), marked, 'only true turns it on');

// Asked for: the direct printed footer only.
assert.match(shell.page({ name: 'OpenVibe.Tools', footer: cfg, footerFloor: true }), /<body data-ovf-floor>/, 'shell names the layout before paint');
assert.equal((shell.page({ name: 'OpenVibe.Tools', footer: cfg, footerFloor: true, bodyAttributes: { 'data-ovf-floor': true } }).match(/data-ovf-floor/g) || []).length, 1, 'shell: existing marker not duplicated');
assert.match(finish('<main>A page</main>' + printed), /<body data-ovf-floor>/, 'hand-written page with direct printed footer');
assert.match(finish(printed, {}, ' class="sample > title"'), /<body data-ovf-floor class="sample > title">/, 'body attributes are preserved');
assert.doesNotMatch(finish('<main>' + printed + '</main>'), marked, 'a nested footer keeps its old layout');
assert.doesNotMatch(finish('<footer id="ov-footer"></footer>'), marked, 'a JS-only footer keeps its old layout');
assert.doesNotMatch(finish(printed, { footerFloor: false }), marked, 'hand-written site-owned layout stays off');
assert.equal((finish(printed, {}, ' data-ovf-floor').match(/data-ovf-floor/g) || []).length, 1, 'existing marker not duplicated');
const twice = frame.finishDocument(finish(printed).replace(/<div id="navbar-mount">[\s\S]*?<\/noscript>[\s\S]*?<\/div>/, '<div id="navbar-mount"></div>'), { name: 'OpenVibe.Tools', footerFloor: true });
assert.equal((twice.match(/data-ovf-floor/g) || []).length, 1, 'a second pass adds no second marker');

// The floor is the visible window, as footer.js measures it (innerHeight): 100vh is only the fallback, so it never
// outgrows a site's own 100dvh body behind a phone's toolbar. The spacer takes only what flex items leave.
const css = fs.readFileSync(path.join(__dirname, '../footer.css'), 'utf8');
const rule = (sel) => (css.match(new RegExp(sel.replace(/[[\]().>#:]/g, '\\$&') + '\\{([^}]*)\\}')) || [])[1] || '';
const bodyRule = rule(':where(body[data-ovf-floor]:not([hidden]))'), spacer = rule(':where(body[data-ovf-floor]:not([hidden]) > link#ovf-css)');
assert.match(bodyRule, /min-height:100vh;min-height:100dvh/, 'the floor is 100dvh, 100vh only before it');
assert.match(spacer, /margin-top:auto/, 'the spacer is an auto margin');
assert.doesNotMatch(spacer, /flex(?:-grow)?:/, 'the spacer never grows against a site\'s own flex items');
console.log('footer-first-paint-floor: off unless asked; when asked, only the direct printed layout, within a site\'s own flex layout');
