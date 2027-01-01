'use strict';
const assert = require('node:assert/strict');
const footer = require('../footer-server');
const shell = require('../shell');
const frame = require('../frame');

const cfg = { service: 'tools', variant: 'compact', pulse: false, shipped: false, structuredData: false };
const printed = footer.ssr(cfg);
const doc = (body, attrs = '') => `<!doctype html><html><head></head><body${attrs}><div id="navbar-mount"></div>${body}</body></html>`;
const finish = (body, options = {}, attrs = '') => frame.finishDocument(doc(body, attrs), { name: 'OpenVibe.Tools', ...options });
assert.match(shell.page({ name: 'OpenVibe.Tools', footer: cfg }), /<body data-ovf-floor>/, 'shell names the layout before paint');
assert.doesNotMatch(shell.page({ name: 'OpenVibe.Tools', footer: cfg, footerFloor: false }), /<body[^>]*data-ovf-floor/, 'site-owned layout can opt out');
assert.match(finish('<main>A page</main>' + printed), /<body data-ovf-floor>/, 'hand-written page with direct printed footer');
assert.match(finish(printed, {}, ' class="sample > title"'), /<body data-ovf-floor class="sample > title">/, 'body attributes are preserved');
assert.doesNotMatch(finish('<main>' + printed + '</main>'), /<body[^>]*data-ovf-floor/, 'a nested footer keeps its old layout');
assert.doesNotMatch(finish('<footer id="ov-footer"></footer>'), /<body[^>]*data-ovf-floor/, 'a JS-only footer keeps its old layout');
assert.doesNotMatch(finish(printed, { footerFloor: false }), /<body[^>]*data-ovf-floor/, 'hand-written site-owned layout can opt out');
assert.equal((finish(printed, {}, ' data-ovf-floor').match(/data-ovf-floor/g) || []).length, 1, 'existing marker not duplicated');
console.log('footer-first-paint-floor: shell and finished document mark only the direct printed layout');
