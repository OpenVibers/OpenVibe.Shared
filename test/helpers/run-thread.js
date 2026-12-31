'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const message = (seq, text, from = 'agent') => ({ seq, kind: 'message', from, text });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

async function setup(status = 'running') {
    const { document } = parseHTML('<html><head></head><body><div id="host"></div></body></html>');
    const posts = [], uploads = [], frames = new Map(), streams = new Map(), composers = [];
    let frameId = 0;
    const window = { OpenVibeComposer: { mount(slot, options) { composers.push(options.onSubmit); } } };
    const response = (body) => ({ ok: true, json: async () => body });
    const fetch = async (url, init = {}) => {
        if (url.endsWith('/files')) {
            const pending = deferred(); uploads.push(pending);
            return response(await pending.promise);
        }
        const ref = decodeURIComponent(url.match(/\/runs\/([^/?]+)/)[1]);
        if (url.endsWith('/events')) {
            return { ok: true, body: new ReadableStream({ start(c) { streams.set(ref, c); } }) };
        }
        if (url.endsWith('/messages')) {
            const pending = deferred();
            posts.push({ ref, text: JSON.parse(init.body).text, resolve: (body) => pending.resolve(response(body)), fail: (error) => pending.resolve({ ok: false, status: 503, json: async () => ({ error }) }) });
            return pending.promise;
        }
        if (url.includes('/steps?')) return response({ steps: [message(1, `Answer for ${ref}`)] });
        return response({ ref, kind: 'code', title: ref, status });
    };
    new Function('window', 'document', 'fetch', 'requestAnimationFrame', 'cancelAnimationFrame', fs.readFileSync(path.join(__dirname, '../../ov-run.js'), 'utf8'))(
        window, document, fetch, (fn) => { frames.set(++frameId, fn); return frameId; }, (id) => frames.delete(id));
    const host = document.getElementById('host');
    const view = window.OpenVibeRun.mount(host, { blank: true });
    const flush = () => { const batch = [...frames.values()]; frames.clear(); batch.forEach((fn) => fn()); };
    await view.open('codes:a'); flush(); await tick();
    return {
        view, host, posts, uploads, frames, flush, composers,
        send: (text, files) => composers[composers.length - 1]({ text, files }),
        async events(events, ref = 'codes:a') {
            streams.get(ref).enqueue(new TextEncoder().encode(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')));
            await tick();
        },
        async status(status) { await this.events([['run', { run: { ref: 'codes:a', kind: 'code', status } }]]); },
    };
}

module.exports = { setup, message, tick };
