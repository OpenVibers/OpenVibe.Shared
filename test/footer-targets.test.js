'use strict';
// M4-1220-A Shared slice (from the Network audit): footer brand + account pills and the dock's
// search/composer inputs were under the 44 px touch standard (brand effective ~32 px incl. its
// ::after, account pills ~25 px, dock filter 40 px, dock composer input/send 38 px).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const dock = fs.readFileSync(path.join(__dirname, '..', 'dock.css'), 'utf8');

function rule(src, sel) {
    const m = new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{([^}]*)\\}`).exec(src);
    assert.ok(m, `${sel} rule exists`);
    return m[1];
}

assert.match(rule(footer, '.ovf-brand'), /min-height:\s*44px/, 'footer brand link is a 44 px touch target');
assert.match(rule(footer, '.ovf-account-links a'), /min-height:\s*44px/, 'account pills are 44 px touch targets');
assert.match(rule(footer, '.ovf-account-links i'), /font-size:\s*\.75rem/, 'account pill icons at least 12 px');
assert.match(rule(dock, '.ovdk-sv-filter'), /height:\s*44px/, 'dock server filter is 44 px');
assert.match(rule(dock, '.ovdk-gl-say input'), /height:\s*44px/, 'dock composer input is 44 px');
assert.match(rule(dock, '.ovdk-gl-send'), /width:\s*44px; height:\s*44px|width:\s*44px;height:\s*44px/, 'dock send button is 44x44');

console.log('footer-targets: brand, account pills and dock inputs meet the 44 px touch standard');
