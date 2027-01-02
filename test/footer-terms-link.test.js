'use strict';
// The shared footer's Terms link is the same canonical path whether it is printed or drawn on a page.
const assert = require('assert');
const footer = require('../footer-server');
const links = html => Object.fromEntries([...html.matchAll(/<a href="([^"]+)">(Terms|Privacy|DMCA)<\/a>/g)].map(m => [m[2], m[1]]));
const expected = base => ({ Terms: base + '/terms', Privacy: base + '/privacy', DMCA: base + '/dmca' });
for (const variant of ['full', 'compact']) {
    const cfg = { service: 'live', variant };
    assert.deepStrictEqual(links(footer.ssr(cfg)), expected('https://openvibe.live'), `${variant}: printed fallback uses the canonical terms path`);
    for (const legalBase of ['https://fixture.invalid', 'https://fixture.invalid/']) {
        assert.deepStrictEqual(links(footer.ssr({ ...cfg, legalBase })), expected('https://fixture.invalid'), `${variant}: a site's configured legal origin`);
    }
    global.location = { hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', protocol: 'https:' };
    try {
        assert.deepStrictEqual(links(footer.buildHTML(cfg)), expected(''), `${variant}: Live renders a local canonical path`);
        global.location = { hostname: 'fixture.invalid', origin: 'https://fixture.invalid', pathname: '/', protocol: 'https:' };
        assert.deepStrictEqual(links(footer.buildHTML(cfg)), expected('https://openvibe.live'), `${variant}: non-Live without its own legal origin uses fallback`);
    } finally { delete global.location; }
    const legal = { terms: 'https://fixture.invalid/terms', privacy: 'https://fixture.invalid/privacy', dmca: 'https://fixture.invalid/dmca' };
    const frame = { nav: [], footer: { legal } };
    assert.deepStrictEqual(links(footer.buildHTML({ ...cfg, _frame: frame })), expected('https://fixture.invalid'), `${variant}: the site's supplied Frame links stay unchanged`);
    assert.deepStrictEqual(links(footer.buildHTML({ ...cfg, _frame: frame, legalBase: 'https://other.invalid/' })), expected('https://other.invalid'), `${variant}: explicit legal origin still wins`);
}
console.log('footer-terms-link: fallback, local path and both configured origins use /terms; other links unchanged');
