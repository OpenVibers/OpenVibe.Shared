'use strict';
// shipped.js taking over what the server printed (frame.shipped, frame.updatesBody): the redrawn list and log keep the
// stylesheet the server printed (the script finds it by id and adds none of its own, so it must not sit in a box the
// script empties), the printed log goes once the script's own log has loaded, and stays when the feed cannot be read.
//   node test/shipped-script-keeps-the-printed-style.test.js
const assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const frame = require('../frame');

const entry = (over) => ({
    service: 'wiki', repo: 'OpenVibers/OpenVibe.Wiki', sha: '4e6c68f9a3100858b38ef7531f2b3e1c3792f798', short: '4e6c68f',
    subject: 'A clearer diff (#12)', plain: 'A clearer diff', kind: 'new', areas: [], author: null,
    deployed_at: '2026-12-28T12:00:00.000Z', major: false, url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/4e6c68f9a3100858b38ef7531f2b3e1c3792f798',
    ...over,
});
const data = {
    entries: [
        entry({}),
        entry({ sha: '1111111111111111111111111111111111111111', short: '1111111', subject: 'Faster search (#31)', plain: 'Faster search', kind: 'fixed', deployed_at: '2026-12-26T12:00:00.000Z', url: 'https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/1111111111111111111111111111111111111111' }),
    ],
};
const page = () => parseHTML('<!doctype html><html><head></head><body>'
    + frame.shipped({ service: 'wiki', items: data, title: 'Recently shipped on OpenVibe.Wiki' })
    + frame.updatesBody({ service: 'wiki', siteName: 'OpenVibe.Wiki', items: data })
    + '</body></html>').document;
const sheets = (doc) => Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).filter((l) => /shipped\.css/.test(l.getAttribute('href') || ''));

(async () => {
    // No window: the script loads as a module and mounts nothing by itself; the test mounts each box.
    const shipped = require('../shipped');

    // ── the feed answers: both boxes are redrawn, and the printed stylesheet is still on the page ──
    let doc = page();
    globalThis.document = doc;
    globalThis.fetch = async () => ({ ok: true, json: async () => data });
    assert.equal(sheets(doc).length, 2, 'the server printed one stylesheet beside each box');
    const list = doc.querySelector('[data-ov-shipped="list"]');
    await shipped.list(list, { service: 'wiki', limit: 5, title: 'Recently shipped on OpenVibe.Wiki', more: '/updates' });
    assert.equal(list.querySelectorAll('.ov-shipped-row').length, 2, 'the list is redrawn');
    assert.ok(!list.querySelector('[data-ov-ssr]'), 'by the script, not the printed rows');
    assert.ok(doc.querySelector('.ov-shipped-home link[rel="stylesheet"][href*="shipped.css"]'), 'the redrawn list keeps its own stylesheet');
    const box = doc.querySelector('[data-ov-shipped="log"]');
    await shipped.log(box, { service: 'wiki', limit: 50 });
    assert.equal(box.querySelectorAll('.ov-shipped-day').length, 2, 'the log is redrawn, both days');
    assert.equal(doc.querySelectorAll('[data-ov-ssr="log"]').length, 0, 'the printed log goes once the script\'s own has loaded');
    assert.equal(doc.querySelectorAll('.ov-shipped-day').length, 2, 'no day is shown twice');
    assert.ok(sheets(doc).length >= 1 && sheets(doc).every((l) => l.isConnected), 'the redrawn log keeps its stylesheet');
    assert.ok(sheets(doc).every((l) => !l.closest('[data-ov-shipped]')), 'no stylesheet sits in a box the script empties');

    // ── the feed is down: what the server printed stays, styled, with no error line over it ──
    doc = page();
    globalThis.document = doc;
    globalThis.fetch = async () => ({ ok: false, json: async () => null });
    const downList = doc.querySelector('[data-ov-shipped="list"]');
    await shipped.list(downList, { service: 'wiki', limit: 5, title: 'Recently shipped on OpenVibe.Wiki', more: '/updates', api: 'https://openvibe.network/api/v1/changelog?down=1' });
    assert.equal(downList.querySelectorAll('.ov-shipped-row').length, 2, 'the printed rows stay');
    const downBox = doc.querySelector('[data-ov-shipped="log"]');
    await shipped.log(downBox, { service: 'wiki', limit: 50, api: 'https://openvibe.network/api/v1/changelog?down=1' });
    assert.equal(doc.querySelectorAll('[data-ov-ssr="log"] .ov-shipped-day').length, 2, 'the printed log stays');
    assert.ok(!downBox.textContent.includes('could not be loaded'), 'no error line over a log the page already shows');
    assert.ok(!downBox.textContent.includes('Loading'), 'no loading line under it either');
    assert.ok(doc.getElementById('ov-shipped-style').isConnected, 'and it keeps its stylesheet');

    console.log('shipped-script-keeps-the-printed-style: the script redraws the printed list and log and keeps their stylesheet');
})().catch((err) => { console.error(err); process.exit(1); });
