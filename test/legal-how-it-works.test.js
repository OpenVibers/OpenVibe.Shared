'use strict';
// How OpenVibe works (4.414.0, the owner, 12-12: "make sure we're clear, transparent … we are the good guys", after a
// stream's chat called an opt-in Link feature "residential IP proxying"): one plain page for the whole network at
// /how-it-works beside Terms and Privacy, and a link to it in every footer. What it must say, in words a viewer can hold
// us to: a page never uses your computer for anyone else, nothing is shared unless you switch it on, a lent browser's
// visits use your connection, community AI sees prompts and is labelled, your information is not for sale, the code is
// public.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
process.env.NODE_ENV = 'test';   // no live machine list: a test never reaches openvibe.bot
const legal = require('../legal');

assert.ok(legal.PATHS.includes('/how-it-works'));
assert.strictEqual(legal.TITLES['how-it-works'], 'How OpenVibe works');
const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
const text = html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
for (const must of [
    'Visiting a site never uses your computer for anyone else.',
    'Your computer is not lent to anyone unless you turn lending on',
    'OpenVibe Link, a separate app you install yourself',
    'the websites it visits see your connection\'s public address',
    "The requester's prompt is sent to your model",
    'every answer is labelled Community',
    'We do not sell or rent personal information',
    'GitHub.com/OpenVibers',   // 12-18: link text names the site (link-names.js)
    'both a small company (an LLC) and a nonprofit, charitable side',
    'paid for out of pocket',
    'Watching, reading chat and playing in your browser do not install software on your computer.',
]) assert.ok(text.includes(must), `says: ${must}`);
// 12-18 (the owner): no "Last updated" on this page while it changes daily; the legal pages keep their dates.
assert.ok(!/Last updated/.test(html), 'How OpenVibe works shows no date');
assert.match(legal.page('terms', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' }), /Last updated <time datetime=/, 'Terms still do');
// Questions, best first: a ticket, email, a DM to Alex, any chat.
const ask = [...html.matchAll(/<li class="ov-how-ask-item">[\s\S]*?<b>([^<]+)<\/b>/g)].map((x) => x[1]);
assert.deepStrictEqual(ask, ['Open a ticket', 'Email us', 'Message Alex directly', 'Ask in any OpenVibe chat']);
// 12-23: a ticket needs no account (OpenVibe.Help#536): the page says so and never that a ticket needs a sign-in.
assert.match(html, /href="https:\/\/openvibe\.help\/tickets\/new"[^>]*>OpenVibe\.Help<\/a>\. No account needed: send it without one and keep the private link to read the answer\. Signed in, you follow it in your account\./);
assert.doesNotMatch(text, /After signing in, you can open/);
assert.match(html, /href="https:\/\/openvibe\.chat\/messages\/new\?to=alex"[^>]*>OpenVibe\.Chat<\/a> \(an anon signs in first\)\./);
assert.doesNotMatch(html, /messages#oc-new|it is tracked, answered, and fixed in public/);
assert.match(html, /data-ov-icon=/);
assert.match(html, /ov-how-card|ov-how-map/);
assert.match(html, /Folding@home/);
assert.match(html, /Seven things to know/);
assert.match(html, /ov-how-check-item/);
assert.match(html, /Read the code:/);
// plan-ai-activity-1217 item 16: Network's How OpenVibe works links the published AI activity page;
// other sites' copies of this shared page do not (the /ai page is Network's).
const networkHtml = legal.page('how-it-works', { id: 'network', host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' });
assert.match(networkHtml, /href="https:\/\/openvibe\.network\/ai">AI at work<\/a>/, 'network page links AI at work');
assert.match(networkHtml, /published anonymous aggregates one completed hour at a time/);
assert.doesNotMatch(html, /openvibe\.network\/ai/, 'non-network pages do not carry the /ai link');
// Keep the privacy qualifiers next to the claims. A linked path on whole /main is not evidence for these.
assert.match(text, /composer camera.*dictate a message.*speak a search.*talk to Vibe.*short recording to OpenVibe for transcription/);
assert.match(text, /named sandbox.*tools and sign-ins you choose to save.*person who operates that computer could still look inside/);
assert.match(text, /Files sent to the job, configured mounts and sign-ins saved in the requester's named sandbox/);
// 12-18 (the owner: "running locally should be the default option, and it shouldn't also sound scary"): said as the
// normal thing it is, with the alternatives, and still honest that it is the default and lends nothing.
assert.match(text, /Your agents browse from home\. When your agents browse on OpenVibe computers.*the starting point if you haven't picked something else.*never lends your connection to anyone else.*OpenVibe’s internet address.*Choosing which machine runs a job is a separate setting/);
assert.match(html, /href="https:\/\/openvibe\.link\/#browsing"/);
assert.doesNotMatch(html, /openvibe\.network\/my\/link|pick an official node|switch them to OpenVibe's servers or an official node/);
assert.doesNotMatch(text, /Your agents use your own internet On by default/);
assert.match(text, /Borrowing a community machine and lending yours are separate choices\. Lending starts off/);
assert.match(text, /aggregate traffic from our server logs/);
assert.doesNotMatch(text, /fewer "are you a robot\?"|every request OpenVibe|Nothing of yours to write to|none of your sign-ins or keys/);
const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
const gh = 'https://github.com/OpenVibers/';
assert.ok(hrefs.includes(gh + 'OpenVibe.Network/blob/36772d9a957c08f5bf656bdcdcda11578ce293ef/migrations/0106_own_agent_internet_default_on.sql#L1-L5'));
assert.ok(hrefs.includes(gh + 'OpenVibe.Bot/blob/eb91e24c8851c8c5a1692fcc214b2e9dbdf097e8/server/jobs/dispatch.js#L127-L136'),
    'a service-job refusal is pinned to the Bot dispatcher, not asserted across other services');
assert.match(text, /For jobs sent through the Bot dispatcher , a service’s own job with no person attached is refused on a person’s machine/);
assert.doesNotMatch(text, /cost plus a small margin|where it is cheapest|runs best and cheapest|own services never send|own work never goes/i);
for (const [file, lines] of [['search.js', '1734-L1746'], ['ov-composer.js', '1263-L1285'], ['ov-composer.js', '981-L1000'], ['dock-vibe.js', '346-L375']]) {
    assert.ok(hrefs.includes(gh + `OpenVibe.Shared/blob/66ca3badf6f6309c3db09a62433df19ecfce6b20/${file}#L${lines}`), `capture evidence: ${file}:${lines}`);
}
const rows = [...html.matchAll(/class="ov-how-code-links"><a href="([^"]+)">OpenVibe Git<\/a><a href="([^"]+)">GitHub<\/a>/g)];
assert.ok(rows.length >= 7);
for (const [, gitHref, ghHref] of rows) {
    const github = /^https:\/\/github\.com\/OpenVibers\/(OpenVibe\.[^/]+)\/blob\/([0-9a-f]{40})\/(.+)#L(\d+)(?:-L\d+)?$/.exec(ghHref);
    assert.ok(github, `GitHub proof is pinned to a commit and a source line: ${ghHref}`);
    const [, repo, sha, file, line] = github;
    const forge = new URL(gitHref);
    assert.strictEqual(forge.origin, 'https://git.openvibe.codes');
    assert.strictEqual(forge.pathname, `/openvibers/${repo.toLowerCase()}/blob`);
    assert.strictEqual(forge.searchParams.get('ref'), sha);
    assert.strictEqual(forge.searchParams.get('path'), file);
    assert.strictEqual(forge.hash, '#L' + line);
}

const privacy = legal.page('privacy', { host: 'openvibe.network', name: 'OpenVibe.Network', profile: 'account' });
assert.match(privacy, /Read the code:/);
assert.match(privacy, /account deletion and retention/);

// 12-23: the critic's own words ("he wants to use your compute") are quotes; the check is about the page's words.
assert.ok(!/\b(he|she|his|her)\b/i.test(text.slice(text.indexOf('At a glance'), text.indexOf('Questions')).replace(/“[^”]*”/g, ' ')), 'the founder without pronouns');

// The handler serves it like the other documents.
let sent = null;
// It waits for the live machine list (none in tests), so its answer comes a moment later.
legal.handler({ host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' })({ path: '/how-it-works' }, { set() {}, send(b) { sent = b; } }, () => { throw new Error('next'); });
setTimeout(() => assert.ok(sent && sent.includes('How OpenVibe works'), 'the handler answered'), 50);

// Every footer links to the network's copy.
const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
assert.match(footer, /const HOW = '<a href="https:\/\/openvibe\.network\/how-it-works">How OpenVibe works<\/a>';/);
assert.strictEqual((footer.match(/\$\{HOW\}/g) || []).length, 1, 'one shared legal row for either footer variant');
// 12-13 (the owner: "official vs community … the page that describes … what host we use to use data directly from our
// current config and nodes … how everything is hella open"): the machines live, official and community said plainly.
{
    const machines = { nodes: [
        { id: 'dev_1', name: 'ov-node-01', official: true, online: true, lends: ['browser desks', 'jobs'], specs: { cpu: 'Intel(R) Core(TM) i7-7700 CPU @ 3.60GHz', cores: 4, threads: 8, memory_gb: 15 } },
        { id: 'community-1', name: 'Community machine', official: false, online: true, lends: ['jobs'], specs: {} },
    ] };
    const d = legal.build('how-it-works', { name: 'OpenVibe', host: 'openvibe.network', machines });
    const sec = (h) => (d.sections.find(([x]) => x === h) || [])[1] || '';
    const runs = sec('Where OpenVibe runs').replace(/<[^>]+>/g, '');
    assert.match(runs, /The last report lists 1 official machine serving everyone, plus 1 community machine lent by people who chose to share/);
    assert.match(runs, /ov-node-01, a computer \(Intel Core i7-7700, 4 cores \(8 threads\), 15 GB of memory\); it runs browser desks and jobs for everyone\. Last reported online\./);
    const listed = (sec('Where OpenVibe runs').match(/<ul class="ov-legal-machines">([\s\S]*?)<\/ul>/) || [])[1] || '';
    assert.ok(listed && !/Community machine/.test(listed), 'a community machine is counted, never listed');
    const oc = sec('Where OpenVibe runs');
    assert.match(oc, /Only OpenVibe's owner can mark a machine official/);
    assert.match(oc, /Everyone starts on official machines only/);
    assert.match(oc, /could still look inside it/);
    assert.match(runs, /caches that list for a minute and keeps the last successful report when a refresh fails/);
    assert.doesNotMatch(runs, /Right now|Online now|read live|read again on every visit/i);
    const desk = sec('OpenVibe Link: your computers, working for you');
    // 12-18 (the owner): the official nodes are in the flow; Link leads with your own computers, then friends, then everyone.
    assert.match(sec('At a glance'), /Official nodes/);
    const order = ['Run your coding agents at home', 'Use your own AI models', 'Share with friends', 'Lend to everyone, if you want to', 'Help run other people'].map((w) => desk.indexOf(w));
    assert.ok(order.every((i, k) => i > -1 && (k === 0 || i > order[k - 1])), `yours first, then friends, then everyone: ${order}`);
    assert.strictEqual((d.sections.find(([x]) => x === 'Seven things to know') || [])[1].match(/ov-how-check-item/g).length, 7, 'seven things are seven');
    assert.ok(!d.sections.some(([x]) => x === 'Official and community machines'), 'said once, in Where OpenVibe runs');
    assert.match(desk, /Paid work can earn credits after it runs/);
    assert.match(desk, /volunteering an AI model earns kudos instead/);
    assert.doesNotMatch(desk, /earn credits while it is on/);
    assert.match(desk, /Lend a browser desk to other people’s agents/);
    assert.match(desk, /shared browser-desk docs<\/a> describe this mode; they do not describe whole-desktop lending/);
    assert.match(sec('Everything is open'), /href="https:\/\/openvibe\.report\/traffic"/);
    // Without the live list (tests, Bot down) it still reads, and points at the list.
    const plain = legal.build('how-it-works', { name: 'OpenVibe', host: 'openvibe.network' });
    assert.match((plain.sections.find(([x]) => x === 'Where OpenVibe runs') || [])[1], /the public machine list<\/a>\./);
}
console.log('how OpenVibe works: one plain page, every claim a viewer can hold us to, linked from every footer');

// 12-23 (the owner: "I don't see him in the 'how it works' yet … double down on this"): what one critic said on stream beside
// what came back, and the blog series, read from the blog. This code names nobody: the names are in the posts.
{
    const site = { name: 'OpenVibe', host: 'openvibe.network' };
    const sec = (d) => (d.sections.find(([x]) => x === 'Our toughest reader') || [])[1] || '';
    const heads = legal.build('how-it-works', site).sections;
    assert.strictEqual((heads.find(([x]) => x === 'Our toughest reader') || [])[2], 'on-the-record', 'its own anchor, so the numbered ones stay put');
    assert.strictEqual(heads.findIndex(([x]) => x === 'Our toughest reader'), heads.findIndex(([x]) => x === 'Seven things to know') + 1, 'near the top');
    const plain = sec(legal.build('how-it-works', site));
    for (const [said, back] of [['Reported for running a botnet', 'No supporting evidence found.'], ['he wants to use your compute', 'Your browser, to play a video.'], ['it’s breaking TOS with AI providers', 'Requires additional evidence.'], ['scan if my computer’s being hijacked', 'I found no sign that another entity is currently controlling this PC.']]) {
        assert.ok(plain.includes(said) && plain.includes(back), said);
    }
    assert.strictEqual((plain.match(/https:\/\/openvibe\.chat\/logs\/m\/l\d+/g) || []).length, 3, 'three quotes link to their line in the log');
    assert.ok(plain.includes('https://openvibe.blog/@openvibe/series/on-the-record'), 'no posts yet: a link to the series');
    const record = [{ title: 'Part <two>', summary: 'A & B', url: 'https://openvibe.blog/@openvibe/two', picture: 'https://openvibe.media/o/med_01AAAAAAAAAAAAAAAAAAAAAAAA' }, { title: 'Part one', summary: '', url: 'https://openvibe.blog/@openvibe/one', picture: null }];
    const full = sec(legal.build('how-it-works', { ...site, record }));
    assert.strictEqual((full.match(/class="ov-how-post"/g) || []).length, 2, 'every part is a card');
    assert.ok(full.includes('Part &lt;two&gt;') && full.includes('A &amp; B') && !full.includes('<two>'), 'a post\'s words are escaped');
    assert.strictEqual((full.match(/<img /g) || []).length, 1, 'no broken picture for a post without one');
}
(async () => {
    process.env.OV_RECORD_URL = 'https://blog.test/api/v1';
    delete require.cache[require.resolve('../legal')];
    const fresh = require('../legal');
    const part = (id, position, slug = 'on-the-record', url = `https://openvibe.blog/@openvibe/${id}`) => ({ id, title: id, summary: 's', url, series: slug ? { slug, position } : null });
    let up = true, calls = 0, clock = 1e6;
    const fetchImpl = async (u) => {
        calls++;
        if (!up) throw new Error('down');
        const posts = u.includes('/devblogs') ? [{ id: 'b', figure: { url: 'https://openvibe.media/o/med_01BBBBBBBBBBBBBBBBBBBBBBBB' } }, { id: 'a', figure: { url: 'https://elsewhere.example/x.png' } }]
            : [part('a', 1), part('b', 2), part('other', 3, 'patch-notes'), part('none', 4, null), part('away', 5, 'on-the-record', 'https://elsewhere.example/')];
        return { ok: true, json: async () => ({ posts }) };
    };
    const opts = { fetchImpl, now: () => clock };
    const got = await fresh.recordPosts(opts);
    assert.deepStrictEqual(got.map((p) => [p.title, p.picture]), [['b', 'https://openvibe.media/o/med_01BBBBBBBBBBBBBBBBBBBBBBBB'], ['a', null]], 'the series only, newest part first, our own addresses only');
    const before = calls; await fresh.recordPosts(opts); assert.strictEqual(calls, before, 'kept for ten minutes');
    clock += 700_000; up = false;
    assert.deepStrictEqual((await fresh.recordPosts(opts)).map((p) => p.title), ['b', 'a'], 'the blog is down: the last list stays');
    const after = calls; await fresh.recordPosts(opts); assert.strictEqual(calls, after, 'and it is not asked again at once');
    delete process.env.OV_RECORD_URL;
})().catch((e) => { console.error(e); process.exit(1); });
