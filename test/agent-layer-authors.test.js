'use strict';
// The no-training signals per person, read for the page's authors (the owner, 12-24): a site hands agentLayer.mount its
// openvibe-sdk/ai-training reader, and a page that render() returns with `authors` says ai-train=no / noai, noimageai when
// any author turned "Use my public posts for AI training" off, or cannot be read. Run against the real SDK reader and
// a stub Network: held checks, a Network that is down, a clock moved on.
const assert = require('node:assert/strict');
const express = require('express');
const { createAiTraining } = require('openvibe-sdk/ai-training');
const agent = require('../agent-layer');
const shell = require('../shell');

const YES = 'search=yes, ai-input=yes, ai-train=yes';
const NO = 'search=yes, ai-input=yes, ai-train=no';
const id = (c) => `usr_${c.repeat(26)}`;
const [ANN, BOB, CY, DAN, EVE, FAY] = ['A', 'B', 'C', 'D', 'E', 'F'].map(id);
const descriptor = { id: 'example', name: 'Example', home: 'https://example.com/' };
const page = (title) => `<!doctype html><html><head><title>${title}</title><meta name="robots" content="index, follow"></head><body><main><h1>${title}</h1><p>Hello</p></main></body></html>`;

// The stub Network: who is on, at which revision; `down` makes the check fail; `hold` keeps answers back until released.
const network = { [ANN]: [true, 0], [BOB]: [false, 3], [CY]: [true, 0], [EVE]: [true, 0], [FAY]: [true, 0] };
let down = false, hold = null, asked = 0;
const fetchStub = async (_url, init) => {
    asked += 1;
    if (hold) await hold.promise;
    if (down) throw new Error('connect ECONNREFUSED');
    const subjects = {};
    for (const s of JSON.parse(init.body).subjects) if (network[s]) subjects[s] = { use_for_training: network[s][0], revision: network[s][1] };
    return new Response(JSON.stringify({ subjects, checked_at: new Date().toISOString() }), { status: 200 });
};
const holdChecks = () => { let release; const promise = new Promise((r) => { release = r; }); hold = { promise, release }; return () => { hold = null; release(); }; };
let clock = 1_000_000;
const reader = createAiTraining({ networkUrl: 'http://network.invalid', token: () => 'tok', fetch: fetchStub, log: null, now: () => clock });

const pages = {
    '/@ann': { authors: [ANN] }, '/@bob': { authors: [BOB] }, '/@dan': { authors: DAN }, '/@eve': { authors: [EVE] },
    '/@fay': { authors: [FAY] },
    '/co': { authors: [ANN, BOB] }, '/co-on': { authors: [ANN, CY, ANN] }, '/nobody': { authors: [] },
    '/lookup-failed': { authors: [ANN, null] }, '/authors-undefined': { authors: undefined }, '/guest': { authors: ['guest-1'] },
    '/said-yes': { authors: [BOB], train: true }, '/plain': {},
};
// A page a site builds from its model: the authors come from a getter on the class, not from a field of the object.
class PostPage {
    constructor(path, by) { this.html = page(path); this.by = by; }
    get authors() { return this.by; }
}
const classPages = { '/class/bob': [BOB], '/class/ann': [ANN] };
const render = async (path) => (classPages[path] ? new PostPage(path, classPages[path]) : pages[path] ? { html: page(path), ...pages[path] } : null);
const pub = (res) => res.set('Cache-Control', 'public, max-age=60').type('html');

const app = express();
agent.mount(app, { descriptor, render, aiTraining: reader });
// The site's own HTML route asks the same question and passes the answer to shell.page; its auto twin follows the meta.
const own = (authors) => async (_req, res) => {
    const train = await agent.authorsMayTrain(reader, authors);
    pub(res).send(shell.page({ name: 'Example', title: 'Own', canonical: 'https://example.com/own', train, body: '<main><h1>Own</h1></main>' }));
};
const ownApp = express();
agent.mount(ownApp, { descriptor, render: async () => null, aiTraining: reader });
ownApp.get('/own/bob', own([BOB]));
ownApp.get('/own/ann', own([ANN]));
// A site with no reader that names authors anyway cannot know: no. A page that names nobody stays as it was.
const bareApp = express();
agent.mount(bareApp, { descriptor, render });
// A reader that fails, and one that answers something that is not a list.
const brokenApp = express();
agent.mount(brokenApp, { descriptor, render, aiTraining: { filter: async () => { throw new Error('boom'); } } });
const oddApp = express();
agent.mount(oddApp, { descriptor, render, aiTraining: { filter: async () => ({ [ANN]: true }) } });

const listen = async (a) => { const s = a.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); return s; };

(async () => {
    const servers = await Promise.all([app, ownApp, bareApp, brokenApp, oddApp].map(listen));
    const [main, ownS, bare, broken, odd] = servers.map((s) => (path, headers = {}, signal) => fetch(`http://127.0.0.1:${s.address().port}${path}`, { headers, signal }));
    const read = async (get, path, headers) => { const res = await get(path, headers); return { res, text: await res.text() }; };
    const frontmatter = (text) => (text.match(/\nsignal: (.*)\n/) || [])[1];
    const says = async (get, path) => {
        const md = await read(get, `${path}.md`);
        assert.equal(md.res.status, 200, path);
        const signal = md.res.headers.get('content-signal');
        assert.equal(frontmatter(md.text), signal, `${path}: frontmatter and header agree`);
        const html = await read(get, path, { accept: 'text/html' });
        const no = signal === NO;
        assert.equal(md.res.headers.get('x-robots-tag'), no ? 'noai, noimageai' : null, path);
        assert.equal(html.res.headers.get('x-robots-tag'), no ? 'noai, noimageai' : null, path);
        assert.equal(/<meta name="robots" content="index, follow, noai, noimageai">/.test(html.text), no, path);
        return signal;
    };
    try {
        // On and off, from Network's check.
        assert.equal(await says(main, '/@ann'), YES);
        assert.equal(await says(main, '/@bob'), NO);
        // One author off is enough; every author on (said twice) is a yes; a page that names nobody keeps the default.
        assert.equal(await says(main, '/co'), NO);
        assert.equal(await says(main, '/co-on'), YES);
        assert.equal(await says(main, '/nobody'), YES);
        assert.equal(await says(main, '/plain'), YES);
        // A lookup that failed on the site's side, a guest, and a page that said train: true about an author who is off: no.
        for (const path of ['/lookup-failed', '/authors-undefined', '/guest', '/said-yes']) assert.equal(await says(main, path), NO, path);
        // Authors named by the page's class are asked too: Bob is off, Ann on.
        assert.equal(await says(main, '/class/bob'), NO, 'a getter names Bob');
        assert.equal(await says(main, '/class/ann'), YES, 'a getter names Ann');

        // Network is down and the reader never heard of Dan: no. Once it is back (the quiet window passed), Dan's yes counts.
        down = true;
        network[DAN] = [true, 0];
        assert.equal(await says(main, '/@dan'), NO);
        // A site that has not heard of a change keeps the last answer it knew, also after the recheck time.
        clock += 6 * 60_000;
        assert.equal(await says(main, '/@ann'), YES);
        assert.equal(await says(main, '/@bob'), NO);
        down = false;
        clock += 11_000;
        assert.equal(await says(main, '/@dan'), YES);

        // Changed while it waited: Ann turns it off; the next visit with the old ETag gets a new answer, not a 304.
        const before = await read(main, '/@ann.md');
        assert.equal(before.res.headers.get('content-signal'), YES);
        assert.equal(reader.onEvent({ subject_id: ANN, revision: 1, use_for_training: false }), 'applied');
        const after = await read(main, '/@ann.md', { 'if-none-match': before.res.headers.get('etag') });
        assert.equal(after.res.status, 200);
        assert.equal(after.res.headers.get('content-signal'), NO);
        assert.equal(await says(main, '/co-on'), NO);
        // A late "on" at the same revision changes nothing.
        assert.equal(reader.onEvent({ subject_id: ANN, revision: 1, use_for_training: true }), 'stale');
        assert.equal(await says(main, '/@ann'), NO);

        // Two visits at once while Eve's check is on its way; she turns it off before Network's old "on" lands: both say no.
        clock += 6 * 60_000;
        let release = holdChecks();
        const sent = asked;
        const twoAtOnce = [read(main, '/@eve.md'), read(main, '/@eve.md')];
        for (let i = 0; i < 200 && asked < sent + 2; i += 1) await new Promise((r) => setTimeout(r, 5));
        assert.equal(asked, sent + 2, 'both checks are on their way');
        assert.equal(reader.onEvent({ subject_id: EVE, revision: 2, use_for_training: false }), 'applied');
        release();
        for (const r of await Promise.all(twoAtOnce)) {
            assert.equal(r.res.headers.get('content-signal'), NO);
            assert.equal(frontmatter(r.text), NO);
        }

        // The reader answers after the visitor left: nothing breaks, and the next visit is answered.
        release = holdChecks();
        const gone = new AbortController();
        const left = main('/@fay.md', {}, gone.signal).catch((e) => e);
        await new Promise((r) => setTimeout(r, 30));
        gone.abort();
        assert.equal((await left).name, 'AbortError');
        release();
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(await says(main, '/@fay'), YES);

        // The site's own page, through shell.page and its auto twin.
        let r = await read(ownS, '/own/bob', { accept: 'text/html' });
        assert.match(r.text, /<meta name="robots" content="[^"]*noai, noimageai">/);
        r = await read(ownS, '/own/bob.md');
        assert.equal(r.res.headers.get('content-signal'), NO);
        r = await read(ownS, '/own/ann.md');
        assert.equal(r.res.headers.get('content-signal'), NO, 'Ann is off now');
        network[ANN] = [true, 4];
        clock += 6 * 60_000;
        r = await read(ownS, '/own/ann.md');
        assert.equal(r.res.headers.get('content-signal'), YES, 'back on at a newer revision');

        // No reader, a failing reader and an odd answer: authors named means no; a page with none stays yes.
        for (const get of [bare, broken, odd]) {
            assert.equal(await says(get, '/@ann'), NO);
            assert.equal(await says(get, '/nobody'), YES);
            assert.equal(await says(get, '/plain'), YES);
        }

        // The helper on its own, and mount refusing something that is not a reader.
        assert.equal(await agent.authorsMayTrain(reader, []), true);
        assert.equal(await agent.authorsMayTrain(reader, null), false);
        assert.equal(await agent.authorsMayTrain(null, [ANN]), false);
        assert.equal(await agent.authorsMayTrain(reader, [ANN, '']), false);
        assert.throws(() => agent.mount(express(), { descriptor, aiTraining: {} }), TypeError);
        console.log('agent-layer authors: ok');
    } finally {
        for (const s of servers) s.close();
    }
})().catch((error) => { console.error(error); process.exit(1); });
