'use strict';
/**
 * openvibe-shared/ai-activity.js - the "AI at work" card for the shared feed (plan-ai-activity-1217.md, piece 4).
 *
 *   const { snapshot, entry } = require('openvibe-shared/ai-activity');
 *   const card = entry(await snapshot({ url: 'https://openvibe.network' }), { href: '/ai' });
 *
 * The card is built from Network's public aggregate (GET /api/v1/ai/activity): buckets of
 * { site, kind, hour, count }, and nothing else. The rules the plan sets:
 *
 * - **Counts only, never the content.** A bucket says which site did what kind of work, in which hour, how
 *   many times. There is no prompt, no output, no name of a person, and no free text in the aggregate at all,
 *   so there is nothing here that could carry one.
 * - **A count under three is "a few".** Network already answers a count of one or two as the literal "a few";
 *   the card keeps that wording and drops the number, so a small number is never published.
 * - **One card, never a flood.** The card is a highlight: one entry, at most one per screen of feed. The
 *   caller decides when to show it (the module never returns more than one).
 * - **A kind the card cannot name is left out.** A new kind of work is not shown as a mystery.
 *
 * The card links to the page that explains it (/ai by default), so every card says what it is and how it works.
 */
const PATH = '/api/v1/ai/activity';
const FEW = 'a few';
const FLOOR = 3;

// The kinds the public contract carries, said the way a person reads them.
const KINDS = {
    agent_work: 'agents working',
    ai_run: 'AI runs',
    ai_clip: 'clips the AI picked',
    chat_summary: 'chat summaries written',
    blog_draft: 'blog drafts',
    image: 'images',
    coding_task: 'coding tasks run',
    lending: 'community machines helping',
};

// The sites that do the work. A site is not a person: naming one is naming a product.
const SITES = {
    ai: 'OpenVibe.AI',
    blog: 'OpenVibe.Blog',
    bot: 'OpenVibe.Bot',
    codes: 'OpenVibe.Codes',
    live: 'OpenVibe.Live',
    media: 'OpenVibe.Media',
};

const loopback = (host) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/**
 * The public aggregate, or null when it cannot be read. A site that cannot reach Network simply has no card:
 * nothing throws into a page, and no card is better than a wrong one.
 */
async function snapshot({ url, fetchImpl = globalThis.fetch, timeoutMs = 3000 } = {}) {
    let target;
    try {
        target = new URL(String(url || '').replace(/\/$/, ''));
    } catch {
        return null;
    }
    if (target.protocol !== 'https:' && !(target.protocol === 'http:' && loopback(target.hostname))) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchImpl(target.origin + PATH, { signal: controller.signal, headers: { accept: 'application/json' } });
        if (!res || res.status !== 200) return null;
        const body = await res.json();
        return body && typeof body === 'object' ? body : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** The count a bucket carries: a number, or the literal "a few". */
function countOf(bucket) {
    if (!bucket) return null;
    const c = bucket.count;
    if (c === FEW) return FEW;
    const n = Number(c);
    if (!Number.isInteger(n) || n < 0) return null;
    return n;
}

/** The buckets the card can say something about, best first. */
function buckets(snapshot) {
    const list = Array.isArray(snapshot?.buckets) ? snapshot.buckets : [];
    return list
        .filter((b) => b && KINDS[b.kind] && typeof b.hour === 'string')
        .map((b) => ({ bucket: b, count: countOf(b) }))
        .filter((b) => b.count !== null)
        .sort((a, b) => {
            const av = a.count === FEW ? FLOOR - 1 : a.count;
            const bv = b.count === FEW ? FLOOR - 1 : b.count;
            return bv - av || String(a.bucket.hour).localeCompare(String(b.bucket.hour));
        });
}

/**
 * The card: one feed entry, or null when there is nothing to say.
 *   { id, at, who, what, count?, href }   the shape the shared feed takes (ov-feed.js)
 */
function entry(snapshot, { href = '/ai', now = null } = {}) {
    const best = buckets(snapshot)[0];
    if (!best) return null;
    const { bucket, count } = best;
    const site = SITES[bucket.site] || String(bucket.site || '').trim();
    if (!site) return null;
    const few = count === FEW || count < FLOOR;
    const what = few ? 'a few ' + KINDS[bucket.kind] : KINDS[bucket.kind];
    const out = {
        id: 'ai-activity:' + [bucket.site, bucket.kind, bucket.hour].join(':'),
        at: bucket.hour,
        who: site,
        what,
        href,
    };
    if (!few) out.count = count;
    if (now) out.at = now;
    return out;
}

module.exports = { snapshot, entry, buckets, KINDS, SITES, PATH, FEW, FLOOR };
