'use strict';
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const kit = require('../kit');
const components = require('../components');
const { window } = parseHTML('<html><head><title>Fixture</title></head><body></body></html>');
global.window = window;
require('../ov-share');

const base = { title: 'Fixture', url: 'https://example.test/p/fixture', kind: 'picture', id: 'item-123' };
for (const render of [p => kit.share(p), p => components.render({ type: 'share', props: p }, kit)]) {
    for (const [extra, hasAccessTarget] of [[{ isOwner: false }, false], [{ isOwner: true }, true], [{}, true]]) {
        window.document.body.innerHTML = render({ ...base, ...extra });
        const button = window.document.querySelector('button[data-ov-share-sheet]');
        assert.ok(button, 'all viewers can open the link-sharing sheet');
        const options = window.OVShare.fromButton(button);
        assert.equal(options.url, base.url);
        assert.equal(options.title, base.title);
        assert.equal(button.hasAttribute('data-kind'), hasAccessTarget, 'a non-owner button omits the item kind');
        assert.equal(button.hasAttribute('data-id'), hasAccessTarget, 'a non-owner button omits the item id');
        assert.equal(options.kind, hasAccessTarget ? base.kind : undefined);
        assert.equal(options.id, hasAccessTarget ? base.id : undefined);
    }
}
console.log('kit-share-non-owner-link-only: direct and component buttons keep the link; only eligible buttons forward the item');
