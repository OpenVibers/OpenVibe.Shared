'use strict';
/**
 * Stream-closed-without-end re-read (Open Plan §8.9 leftover, 12-11 Codex trace):
 * ov-session's and ov-run's follow() loops reconnected forever when the server
 * closed the events stream without an `end` event, so a finished run kept
 * showing "Working" until a reload (which re-reads fresh anyway). follow() now
 * reports such a close via onClose (never on `end`, stop, or abort), and each
 * followRun re-reads the run once, taking the normal terminal path iff it ended.
 *
 * The follow() helper is extracted verbatim from each shipped file and driven
 * with a stub fetch; the followRun wiring is asserted against the sources.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function extractFollow(file) {
    const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const sig = src.indexOf('function follow({');
    assert.ok(sig > 0, `${file}: follow() found`);
    const paramsEnd = src.indexOf(') {', sig);
    assert.ok(paramsEnd > 0, `${file}: follow() signature closes`);
    let depth = 0;
    let end = -1;
    for (let i = paramsEnd + 2; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    assert.ok(end > 0, `${file}: follow() body closes`);
    const text = src.slice(sig, end);
    assert.match(text, /onClose/, `${file}: follow() knows onClose`);
    // follow() fetches through the file's own ovFetch (network-origin policy, #1215), which lives outside the
    // extracted text. For these non-openvibe.network URLs that policy passes the call to fetch unchanged, so the
    // harness supplies exactly that: an ovFetch reading globalThis.fetch at call time (the stubs swap it per case).
    assert.match(text, /\bovFetch\(/, `${file}: follow() fetches through ovFetch`);
    const ovFetch = (...args) => globalThis.fetch(...args);
    return { follow: new Function('ovFetch', `${text}; return follow;`)(ovFetch), src };
}

const enc = new TextEncoder();
function stubFetch(mode) {
    const state = { calls: 0, release: null };
    const fetchImpl = async () => {
        state.calls++;
        if (mode === 'closed') {
            return { ok: true, status: 200, body: { getReader: () => ({ read: async () => ({ done: true, value: undefined }), cancel: async () => {}, releaseLock: () => {} }) } };
        }
        if (mode === 'end') {
            let sent = false;
            return { ok: true, status: 200, body: { getReader: () => ({
                read: async () => {
                    if (!sent) { sent = true; return { done: false, value: enc.encode('event: end\ndata: {"status":"done"}\n\n') }; }
                    return new Promise(() => {}); // once() must have returned 'end' before needing this
                },
                cancel: async () => {}, releaseLock: () => {},
            }) } };
        }
        // 'hang': read stays pending until the test releases it
        return { ok: true, status: 200, body: { getReader: () => ({
            read: () => new Promise((resolve) => { state.release = () => resolve({ done: true, value: undefined }); }),
            cancel: async () => { if (state.release) { const r = state.release; state.release = null; r(); } },
            releaseLock: () => {},
        }) } };
    };
    return { fetchImpl, state };
}

const tick = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
    const t0 = Date.now();
    while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out waiting'); await tick(20); }
}

(async () => {
    const session = extractFollow('ov-session.js');
    const run = extractFollow('ov-run.js');

    for (const [name, follow, headers] of [
        ['ov-session', session.follow, () => ({})],
        ['ov-run', run.follow, {}],
    ]) {
        // Clean server close without end -> onClose fires (once per close).
        {
            const realFetch = globalThis.fetch;
            const stub = stubFetch('closed');
            globalThis.fetch = stub.fetchImpl;
            try {
                let closes = 0;
                const stop = follow({ url: 'https://x.test/runs/r1/events', headers, after: 0, onEvent: () => null, onClose: () => { closes++; } });
                await until(() => closes >= 1);
                stop();
                await tick(50);
                assert.equal(closes, 1, `${name}: one close, one onClose (stop mutes later ones)`);
            } finally { globalThis.fetch = realFetch; }
        }
        // A proper end event -> loop ends, onClose never fires.
        {
            const realFetch = globalThis.fetch;
            const stub = stubFetch('end');
            globalThis.fetch = stub.fetchImpl;
            try {
                let closes = 0; const events = [];
                const stop = follow({ url: 'https://x.test/runs/r1/events', headers, after: 0,
                    onEvent: (e) => { events.push(e); return e === 'end' ? 'end' : null; },
                    onClose: () => { closes++; } });
                await until(() => events.includes('end'));
                await tick(1200); // past one backoff: a live loop would have reconnected or reported close
                assert.equal(closes, 0, `${name}: end event never reports onClose`);
                assert.equal(stub.state.calls, 1, `${name}: end event stops the loop (no reconnect)`);
                stop();
            } finally { globalThis.fetch = realFetch; }
        }
        // Our own stop mid-stream -> the eventual close is not reported.
        {
            const realFetch = globalThis.fetch;
            const stub = stubFetch('hang');
            globalThis.fetch = stub.fetchImpl;
            try {
                let closes = 0;
                const stop = follow({ url: 'https://x.test/runs/r1/events', headers, after: 0, onEvent: () => null, onClose: () => { closes++; } });
                await until(() => stub.state.release !== null);
                stop();
                if (stub.state.release) stub.state.release();
                await tick(300);
                assert.equal(closes, 0, `${name}: own stop never reports onClose`);
            } finally { globalThis.fetch = realFetch; }
        }
        console.log(`${name} follow(): close/end/stop behaviour ok`);
    }

    // Wiring: both followRuns re-read their run on close and end only if it ended.
    const wiring = (src, readText, paintTexts, label) => {
        const at = src.indexOf('onClose() {');
        assert.ok(at > 0, `${label}: followRun passes onClose`);
        const segment = src.slice(at, at + 1600);
        assert.ok(segment.includes(readText), `${label}: re-reads its run (the open() read)`);
        assert.ok(segment.includes('!isEnd(r)'), `${label}: ends only on a finished re-read`);
        assert.ok(segment.includes('steps?limit='), `${label}: re-reads the stored steps tail before finishing`);
        assert.ok(segment.includes('ended'), `${label}: terminal transition is fenced so a late re-read cannot finalize twice`);
        for (const t of paintTexts) assert.ok(segment.includes(t), `${label}: terminal path reaches ${t}`);
    };
    wiring(session.src, 'api(`/runs/${encodeURIComponent(ref)}`)', ['session.ended', 'loadRuns()'], 'ov-session');
    wiring(run.src, 'api(`/${encodeURIComponent(ref)}`)', ['paintHead(r)', 'flushQueue()'], 'ov-run');

    console.log('ov-follow-close: all checks passed');
    process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
