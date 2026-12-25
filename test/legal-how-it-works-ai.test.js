'use strict';
// 12-23 (the owner, do first): How OpenVibe works lists the AI companies OpenVibe sends work to now, from OpenVibe.AI's
// one public list (GET /api/v1/ai-companies, the one Network's /privacy reads too), read on the server, kept an hour,
// and the last good list when AI does not answer well. A failure is never read as "no companies".
const assert = require('assert');
process.env.NODE_ENV = 'test';
process.env.OV_AI_COMPANIES_URL = 'https://ai.test/api/v1/ai-companies';
const legal = require('../legal');

const site = { name: 'OpenVibe.Live', host: 'openvibe.live', profile: 'streaming' };
const open = (s) => (legal.build('how-it-works', s).sections.find(([h]) => h === 'Why it’s open') || [])[1] || '';
const lines = (h) => [...h.matchAll(/<li class="ov-how-ai-co"><b>([^<]*)<\/b><span>([^<]*)<\/span>(?:<small>([^<]*)<\/small>)?(?:<span class="ov-how-open-links">([\s\S]*?)<\/span>)?<\/li>/g)]
    .map(([, company, says, more, links]) => ({ company, says, more: more || '', links: [...(links || '').matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[2], m[1]]) }));

const openai = { id: 'openai', company: 'OpenAI', label: 'anonymized', says: 'Keeps what you send for 30 days, and does not train on it.', uses: ['chat and writing', 'reading pictures'],
    models: ['gpt-x'], keeps: { answer: 'yes', days: 30, source: 'https://openai.com/enterprise-privacy' }, trains: { answer: 'no', source: 'https://openai.com/enterprise-privacy' },
    policy_url: 'https://openai.com/policies/api-data-usage-policies', checked_on: '2026-12-01' };
const unnamed = { id: 'unnamed', company: 'A provider we have not named', label: 'anonymized', says: 'We don\'t know if it keeps what you send or trains on it.', uses: [],
    keeps: { answer: 'unknown', days: null, source: null }, trains: { answer: 'unknown', source: null }, policy_url: null, checked_on: null };
const own = { id: 'own', company: 'OpenVibe (its own machines)', says: 'OpenVibe runs it on its own machines: what you send does not leave them.', uses: ['speech to text'], policy_url: null, checked_on: null };

(async () => {
    // With no list (tests, or before AI first answers): where to read it, nothing made up.
    const none = open(site);
    assert.deepStrictEqual(lines(none), []);
    assert.match(none, /Which AI companies those are, and what each one keeps, is in <a href="https:\/\/ai\.test\/api\/v1\/ai-companies">OpenVibe\.AI’s public list<\/a>\./);

    // The loader: one line per company, only plain words, https links and a day survive.
    let clock = 5e9, calls = 0, reply;
    const fetchImpl = async (u, o) => {
        calls++;
        assert.strictEqual(u, 'https://ai.test/api/v1/ai-companies');
        assert.ok(o && o.signal, 'with a timeout');
        return reply();
    };
    const json = (body, status = 200) => () => ({ ok: status < 300, status, json: async () => body });
    const opts = { fetchImpl, now: () => clock };
    const evil = { company: 'Evil <b>Co</b>', says: 'Says "hi" & <script>x</script>', uses: ['chat'], policy_url: 'javascript:alert(1)', keeps: { source: 'http://plain.example/' }, checked_on: '2026-13-99<' };
    reply = json({ companies: [openai, unnamed, own, evil, { company: 'No words' }, null, 'x'], count: 7 });
    // Two pages asked at once: one request.
    const [a, b] = await Promise.all([legal.aiCompanies(opts), legal.aiCompanies(opts)]);
    assert.strictEqual(calls, 1, 'two at once share one request');
    assert.strictEqual(a, b);
    assert.deepStrictEqual(a.map((c) => c.company), ['OpenAI', 'A provider we have not named', 'OpenVibe (its own machines)', 'Evil <b>Co</b>'], 'a line without its sentence is left out');
    const first = a;

    const html = open({ ...site, aiCompanies: first });
    const got = lines(html);
    assert.match(html, /<b>The AI companies we send work to now<\/b>, from <a href="https:\/\/ai\.test\/api\/v1\/ai-companies">OpenVibe\.AI’s public list<\/a>:/);
    assert.deepStrictEqual(got[0], { company: 'OpenAI', says: 'Keeps what you send for 30 days, and does not train on it.', more: 'For chat and writing, reading pictures. Checked December 1, 2026.',
        links: [['Their policy', 'https://openai.com/policies/api-data-usage-policies'], ['Where we read it', 'https://openai.com/enterprise-privacy']] });
    assert.deepStrictEqual(got[1], { company: 'A provider we have not named', says: 'We don&#39;t know if it keeps what you send or trains on it.', more: '', links: [] });
    assert.deepStrictEqual(got[2].links, []);
    assert.strictEqual(got[2].more, 'For speech to text.');
    assert.deepStrictEqual(got[3], { company: 'Evil &lt;b&gt;Co&lt;/b&gt;', says: 'Says &quot;hi&quot; &amp; &lt;script&gt;x&lt;/script&gt;', more: 'For chat.', links: [] }, 'escaped, and no link that is not https');
    assert.doesNotMatch(html, /javascript:|<script>|http:\/\/plain/);
    // The "Why it's open" rows stay as they were.
    assert.strictEqual((html.match(/<li><span class="ov-how-tile">/g) || []).length, 4);

    // Kept an hour.
    clock += 59 * 60_000;
    assert.strictEqual(await legal.aiCompanies(opts), first);
    assert.strictEqual(calls, 1, 'not asked again within the hour');

    // After the hour, whatever is not a good list keeps the last good one, and AI is not asked again at once.
    for (const [why, bad] of [
        ['a 503', json({ type: 'ai.companies_unavailable' }, 503)],
        ['a dropped request', () => { throw new Error('ECONNRESET'); }],
        ['an HTML maintenance page', () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } })],
        ['no list at all', json({ ok: true })],
        ['lines with no words', json({ companies: [{ id: 'x' }] })],
    ]) {
        clock += 61 * 60_000;
        reply = bad;
        const before = calls;
        assert.strictEqual(await legal.aiCompanies(opts), first, `${why}: the last good list stays`);
        assert.strictEqual(calls, before + 1, `${why}: asked once`);
        clock += 30_000;
        assert.strictEqual(await legal.aiCompanies(opts), first);
        assert.strictEqual(calls, before + 1, `${why}: not asked again within a minute`);
    }

    // AI answers again: a company added and one removed show up.
    clock += 61_000;
    reply = json({ companies: [{ ...openai, company: 'Anthropic', policy_url: 'https://www.anthropic.com/legal/privacy' }, own] });
    const next = await legal.aiCompanies(opts);
    assert.deepStrictEqual(next.map((c) => c.company), ['Anthropic', 'OpenVibe (its own machines)']);

    // An empty list in a 200 is AI's answer, not a failure (AI answers a failed read with a 503): it sends work to nobody
    // now, so the page says so and no longer names the companies of an hour ago.
    clock += 61 * 60_000;
    reply = json({ companies: [], count: 0 });
    const nobody = await legal.aiCompanies(opts);
    assert.deepStrictEqual(nobody, [], 'an empty list replaces the last one');
    const nobodyHtml = open({ ...site, aiCompanies: nobody });
    assert.deepStrictEqual(lines(nobodyHtml), [], 'no company of an hour ago is named');
    assert.match(nobodyHtml, /<b>We send work to no AI company now<\/b>, says <a href="https:\/\/ai\.test\/api\/v1\/ai-companies">OpenVibe\.AI’s public list<\/a>\./);
    // And a company that is used for many things shows every use (AI names twelve kinds of use).
    clock += 61 * 60_000;
    const twelve = ['chat and writing', 'reading pictures', 'matching search', 'speech to text', 'making pictures', 'video', 'reading aloud',
        'ranking search results', 'answering yes/no and multiple-choice questions', 'searching the web', 'finding pictures on the web', 'matching pictures'];
    reply = json({ companies: [{ ...openai, company: 'Google', uses: twelve }] });
    const google = await legal.aiCompanies(opts);
    assert.deepStrictEqual(google[0].uses, twelve, 'no use is dropped');
    assert.strictEqual(lines(open({ ...site, aiCompanies: google }))[0].more, `For ${twelve.join(', ')}. Checked December 1, 2026.`);

    // The page the sites serve: the handler reads the same list and the page changes when the list does.
    const served = async () => {
        let body = '';
        const res = { set() {}, send(b) { body = b; } };
        await new Promise((done, fail) => { res.send = (b) => { body = b; done(); }; legal.handler(site)({ path: '/how-it-works' }, res, fail); });
        return body;
    };
    const realFetch = globalThis.fetch;
    const realNow = Date.now;
    let wall = clock + 2 * 3_600_000;
    Date.now = () => wall;
    globalThis.fetch = async () => json({ companies: [{ ...openai, company: 'Mistral AI' }] })();
    try {
        assert.match(await served(), /<li class="ov-how-ai-co"><b>Mistral AI<\/b>/, 'the served page carries the list');
        wall += 2 * 3_600_000;
        globalThis.fetch = async () => json({}, 503)();
        const page = await served();
        assert.match(page, /<li class="ov-how-ai-co"><b>Mistral AI<\/b>/, 'and keeps it when AI is down');
        assert.match(page, /\.ov-how-ai>li\{/, 'its styles ship with the page');
        // AI answers that it sends work to nobody now: the served page says so, and Mistral AI is gone from it.
        wall += 2 * 3_600_000;
        globalThis.fetch = async () => json({ companies: [], count: 0 })();
        const empty = await served();
        assert.doesNotMatch(empty, /<li class="ov-how-ai-co">/, 'the served page names no company');
        assert.match(empty, /We send work to no AI company now/);
        // A site's own `ai` flag (its privacy policy names its AI providers, which "Why it's open" cites) is its own: AI
        // down and no list yet, the served page is the page that site gets without the list.
        delete require.cache[require.resolve('../legal')];
        const fresh = require('../legal');
        const own = { name: 'OpenVibe.Hooks', host: 'openvibe.hooks', profile: 'service', ai: true, processors: ['payment processors'] };
        globalThis.fetch = async () => { throw new Error('down'); };
        const body = await new Promise((done, fail) => fresh.handler(own)({ path: '/how-it-works' }, { set() {}, send: done }, fail));
        assert.strictEqual(body, fresh.page('how-it-works', own), 'the site\'s own flags pass through untouched');
    } finally { globalThis.fetch = realFetch; Date.now = realNow; }

    console.log('how it works: the AI companies, from OpenVibe.AI\'s one list, kept an hour, the last good list when AI does not answer');
})().catch((e) => { console.error(e); process.exit(1); });
