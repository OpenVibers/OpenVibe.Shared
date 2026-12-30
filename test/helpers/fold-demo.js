'use strict';
// The demo page of docs/fold.md (docs/fold-demo.html) served beside /shared, for the ov-fold Chrome tests.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const serve = require('../../serve');

const DEMO = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'fold-demo.html'), 'utf8');

/** start({ demo }) → { base, set(html), close() }: /fold-demo is the demo (or what set() gave), /other a plain page. */
async function start() {
    let html = DEMO;
    const app = express();
    app.use('/shared', serve.handler());
    app.get(['/fold-demo', '/fold-demo/elsewhere'], (req, res) => res.type('html').set('Cache-Control', 'no-store').send(html));
    app.get('/other', (req, res) => res.type('html').send('<!doctype html><title>Other</title><p>Another page.</p>'));
    const server = http.createServer(app);
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    return { base: `http://127.0.0.1:${server.address().port}`, set: (h) => { html = h || DEMO; }, close: () => server.close() };
}

// What the page shows now: each block's place, open or folded, and whether anything inside it is drawn.
const STATE = `(() => ({ fold: document.documentElement.hasAttribute('data-ov-folding'), y: scrollY, ih: innerHeight,
    page: document.documentElement.scrollHeight, watching: !!(window.OVFold && OVFold.watching),
    blocks: [...document.querySelectorAll('[data-ov-fold]')].map((b) => { const r = b.getBoundingClientRect(); return { name: b.dataset.ovFold,
        open: b.hasAttribute('data-ov-open'), hidden: b.hidden, top: r.top + scrollY, h: r.height,
        shown: !b.hidden && [...b.children].some((c) => getComputedStyle(c).display !== 'none') }; }),
    fills: window.fills || [], list: (document.getElementById('list') || {}).textContent,
    sideways: document.documentElement.scrollWidth > innerWidth }))()`;
const FRAMES = 'new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const block = (s, name) => s.blocks.find((b) => b.name === name);
// Every block shows (a hidden one has no place to show in).
const allShown = (s) => s.blocks.every((b) => b.shown || b.hidden);
const allOpen = (s) => s.blocks.every((b) => b.open);

/** A fresh visit: about:blank first, so each is a new navigation of its own. */
async function visit(page, url, settle = 700) {
    await page.send('Page.navigate', { url: 'about:blank' });
    await sleep(100);
    await page.goto(url, { quietMs: 300, minMs: 200 });
    await sleep(settle);
    await page.evaluate(FRAMES);
    return page.evaluate(STATE);
}

module.exports = { start, visit, STATE, FRAMES, sleep, block, allShown, allOpen, DEMO };
