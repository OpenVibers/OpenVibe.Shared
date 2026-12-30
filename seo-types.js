'use strict';
/**
 * openvibe-shared/seo-types: describe a page once, get every representation (4.463.0; the owner, 2026-12-16: "a shared
 * unified SEO type system" across all sites).
 *
 *   const { describe } = require('openvibe-shared/seo-types');
 *   const page = describe({ type: 'live', site: 'live', path: '/@alex', title: 'Alex is live', answer: 'Alex streams …',
 *       updated, image, author: { name: 'Alex' }, media: { thumbnail, started, embed }, facts: [{ label, value, at }] });
 *   page.head          <title>, meta, canonical, og/twitter and JSON-LD (seo.headTags)
 *   page.linkHeader    the Link header naming the Markdown twin and llms.txt
 *   page.jsonLd        the JSON-LD objects, for a page that writes its own head
 *   page.sitemap       a seo.sitemapXml entry (with its video when the type has one)
 *   page.feedItem      a seo.feedXml item
 *   page.llms          an llms.txt link { title, url, note }
 *   page.actions       the actions named in `actions`, resolved through seo-actions to API/CLI/MCP calls
 *   page.problems      what breaks the rules below; empty when the page is right (tests assert it)
 *
 * The types and what each becomes are one table (TYPES); a page never hand-writes schema.org. Every type names its
 * publisher as OpenVibe (#org), so search engines see one network. The rules a page is held to (`problems`):
 *   - a title and an `answer`: one plain sentence that says what the page is, at most 160 characters, reading ease
 *     60 or more (Flesch), and no route keys or codenames;
 *   - an absolute https canonical on one of our sites;
 *   - each type's required fields (a live page its start time and a thumbnail, a video its upload date …);
 *   - every fact carries its date (answer engines cite dated numbers, never undated ones).
 */
const seo = require('./seo');
const { linkHeaderTags } = require('./agent-layer');
const seoActions = require('./seo-actions');

const ORG_ID = 'https://openvibe.network/#org';
const AGENTS_FRONT_DOOR = 'https://openvibe.network/agents';
const OURS = /^https:\/\/([a-z0-9-]+\.)*(openvibe\.[a-z]+|openre\.stream|open\.shoes)(\/|$)/i;
// Parse an absolute URL once: only a valid HTTPS OpenVibe-site canonical is accepted, normalized the way
// the URL parser writes it (root query kept, default port dropped, spaces encoded).
function canonicalHref(raw) {
    if (!raw) return null;
    let u;
    try { u = new URL(String(raw)); } catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return OURS.test(u.href) ? u.href : null;
}

let catalog = null;
const siteOf = (id) => {
    if (!catalog) catalog = require('./crawl-sites.json').sites || [];
    return catalog.find((s) => s.id === id) || null;
};

const iso = (v) => { if (!v) return undefined; const d = new Date(v); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); };
const seconds = (n) => (Number.isFinite(n) && n > 0 ? `PT${Math.round(n)}S` : undefined);
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === '') delete o[k]; return o; };
const person = (a) => (a ? clean({ '@type': 'Person', name: a.name, url: a.url }) : undefined);

/**
 * What each type becomes. `ld(p)` returns the JSON-LD objects; `needs` the fields it requires; `og` its og:type.
 * `p` is the described page with absolute `url`, `site` (catalog entry) and the caller's fields.
 */
const TYPES = {
    home: {
        og: 'website', needs: [],
        ld: (p) => [seo.jsonLd.website({ name: p.siteName, url: p.siteUrl, description: p.answer, searchUrl: p.searchUrl }), seo.jsonLd.organization()],
    },
    listing: {
        og: 'website', needs: [],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'CollectionPage', '@id': `${p.url}#page`, name: p.title, url: p.url, description: p.answer,
            isPartOf: { '@id': `${p.siteUrl}#site` }, publisher: { '@id': ORG_ID } }),
            ...(p.items && p.items.length ? [seo.jsonLd.itemList(p.title, p.items.slice(0, 50), { url: p.url })] : [])],
    },
    item: {
        og: 'website', needs: [],
        ld: (p) => [seo.jsonLd.webPage({ name: p.title, url: p.url, description: p.answer, siteUrl: p.siteUrl, dateModified: iso(p.updated) })],
    },
    profile: {
        og: 'profile', needs: ['author'],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'ProfilePage', '@id': `${p.url}#page`, url: p.url, name: p.title, description: p.answer,
            dateModified: iso(p.updated), mainEntity: person({ name: p.author.name, url: p.url }) })],
    },
    live: {
        og: 'video.other', needs: ['media.started', 'image'],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'VideoObject', name: p.title, description: p.answer, url: p.url,
            thumbnailUrl: p.image, uploadDate: iso(p.media.started), embedUrl: p.media.embed, author: person(p.author), publisher: { '@id': ORG_ID },
            publication: clean({ '@type': 'BroadcastEvent', isLiveBroadcast: true, startDate: iso(p.media.started), endDate: iso(p.media.ended) }) })],
        video: true,
    },
    video: {
        og: 'video.other', needs: ['media.uploaded', 'image'],
        ld: (p) => [clean({ ...seo.jsonLd.video({ name: p.title, url: p.url, description: p.answer, thumbnailUrl: p.image, uploadDate: iso(p.media.uploaded),
            duration: seconds(p.media.duration), contentUrl: p.media.content, embedUrl: p.media.embed }), author: person(p.author), publisher: { '@id': ORG_ID } })],
        video: true,
    },
    clip: {
        og: 'video.other', needs: ['media.uploaded', 'image'],
        ld: (p) => TYPES.video.ld(p).map((x) => clean({ ...x, ...(p.media.from ? { isPartOf: { '@type': 'VideoObject', url: p.media.from } } : {}) })),
        video: true,
    },
    article: {
        og: 'article', needs: ['published'],
        ld: (p) => [clean({ ...seo.jsonLd.article({ headline: p.title, url: p.url, description: p.answer, author: p.author && p.author.name,
            datePublished: iso(p.published), dateModified: iso(p.updated), image: p.image }), '@type': p.news ? 'NewsArticle' : 'Article' })],
    },
    doc: {
        og: 'article', needs: [],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'TechArticle', headline: p.title, url: p.url, description: p.answer,
            dateModified: iso(p.updated), publisher: { '@id': ORG_ID } }),
            ...(p.steps && p.steps.length ? [seo.jsonLd.howTo({ name: p.title, description: p.answer, steps: p.steps })] : [])],
    },
    tool: {
        og: 'website', needs: [],
        ld: (p) => [clean({ ...seo.jsonLd.softwareApp({ name: p.title, url: p.url, description: p.answer, category: p.category, keywords: p.keywords, image: p.image }) })],
    },
    product: {
        og: 'product', needs: [],
        ld: (p) => [clean(seo.jsonLd.product({ name: p.title, url: p.url, description: p.answer, image: p.image, brand: p.brand, offers: p.offers }))],
    },
    game: {
        og: 'website', needs: [],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'VideoGame', name: p.title, url: p.url, description: p.answer, image: p.image,
            gamePlatform: 'Web browser', applicationCategory: 'Game', author: person(p.author), publisher: { '@id': ORG_ID } })],
    },
    thread: {
        og: 'article', needs: ['published', 'author'],
        ld: (p) => [clean({ '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: p.title, url: p.url, text: p.answer,
            datePublished: iso(p.published), dateModified: iso(p.updated), author: person(p.author),
            interactionStatistic: Number.isFinite(p.replies) ? { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: p.replies } : undefined })],
    },
    event: {
        og: 'website', needs: ['starts'],
        ld: (p) => [clean(seo.jsonLd.event({ name: p.title, url: p.url, description: p.answer, startDate: iso(p.starts), endDate: iso(p.ends), image: p.image,
            eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode', location: { '@type': 'VirtualLocation', url: p.url } }))],
    },
    dataset: {
        og: 'website', needs: ['updated'],
        ld: (p) => [clean({ ...seo.jsonLd.dataset({ name: p.title, url: p.url, description: p.answer, license: p.license, creator: 'OpenVibe', distribution: p.distribution }),
            dateModified: iso(p.updated) })],
    },
    question: {
        og: 'website', needs: ['qa'],
        // faq() takes {q, a} pairs; a page may write {question, answer} or [question, answer] instead.
        ld: (p) => [seo.jsonLd.faq((p.qa || []).map((item) => (Array.isArray(item)
            ? { q: item[0], a: item[1] }
            : { q: item && (item.q ?? item.question), a: item && (item.a ?? item.answer) })))],
    },
};

// Words that belong to code and internal plans, never to a page a person reads (the owner: plain words, no codenames).
const INTERNAL = /\b(undefined|null|NaN|TODO|lorem|route key|slug|[a-z]+_[a-z_]+|default\.[a-z]+|v\d+\.\d+\.\d+)\b/;

/** Flesch reading ease of English text (higher is easier; 60 to 70 is plain English). */
function readingEase(text) {
    const words = String(text || '').match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    if (!words.length) return 0;
    const sentences = Math.max(1, (String(text).match(/[.!?](\s|$)/g) || []).length);
    const syllables = words.reduce((n, w) => {
        const s = w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
        return n + Math.max(1, s ? s.length : 1);
    }, 0);
    return Math.round((206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / words.length)) * 10) / 10;
}

const get = (o, dotted) => dotted.split('.').reduce((x, k) => (x == null ? x : x[k]), o);

/** The rules a described page is held to; [] when it is right. */
function problems(p, type) {
    const out = [];
    if (!p.title) out.push('no title');
    if (!p.answer) out.push('no answer: one plain sentence saying what the page is');
    else {
        if (p.answer.length > 160) out.push(`answer is ${p.answer.length} characters (at most 160)`);
        const ease = readingEase(p.answer);
        if (ease < 60) out.push(`answer reads hard (reading ease ${ease}; aim for 60 or more: shorter words and sentences)`);
        const internal = p.answer.match(INTERNAL);
        if (internal) out.push(`answer has an internal word: "${internal[0]}"`);
    }
    if (!canonicalHref(p.url)) out.push(`canonical ${p.url || '(none)'} is not an absolute https address on an OpenVibe site`);
    for (const need of type.needs) if (get(p, need) == null || get(p, need) === '') out.push(`${p.type} needs ${need}`);
    if (p.type === 'question') {
        if (!Array.isArray(p.qa) || !p.qa.length) out.push('question needs at least one question and answer');
        else p.qa.forEach((item, i) => {
            const q = Array.isArray(item) ? item[0] : item && (item.q ?? item.question);
            const a = Array.isArray(item) ? item[1] : item && (item.a ?? item.answer);
            if (!q || !a) out.push(`question ${i + 1} needs both a question and an answer`);
        });
    }
    for (const f of p.facts || []) if (!f || !f.at || !iso(f.at)) out.push(`fact "${f && f.label}" has no date`);
    return out;
}

/** Describe a page once; every representation comes from it. Throws on an unknown type (a typo must not ship). */
function describe(input = {}) {
    const type = TYPES[input.type];
    if (!type) throw new TypeError(`openvibe-shared/seo-types: unknown type "${input.type}"; one of ${Object.keys(TYPES).join(', ')}`);
    const site = input.site && typeof input.site === 'object' ? input.site : siteOf(input.site);
    const siteUrl = String(input.siteUrl || (site && site.url) || '').replace(/\/$/, '');
    const siteName = input.siteName || (site ? (/^Open/.test(site.name) ? site.name : `OpenVibe.${site.name}`) : 'OpenVibe');
    let url = input.url;
    if (!url && siteUrl) url = new URL(input.path || '/', siteUrl + '/').href;
    const p = { ...input, media: input.media || {}, siteUrl, siteName, url, answer: input.answer ? String(input.answer).replace(/\s+/g, ' ').trim() : '' };
    // Only a valid absolute HTTPS canonical on one of our sites is shareable — the same rule as the canonical check.
    // Parse it once and use that normalized URL in both share fields, so copied links never carry raw spaces.
    const shareUrl = canonicalHref(p.url);
    const shareable = !!shareUrl;
    const jsonLd = type.ld(p).filter(Boolean);
    const facts = (p.facts || []).filter((f) => f && f.label != null && f.value != null);
    let origin = '';
    try { origin = new URL(url).origin; } catch { origin = ''; }
    const resolvedActions = seoActions.forPage(p.type, p.actions || [], {
        ...(p.actionContext && typeof p.actionContext === 'object' ? p.actionContext : {}),
        url, origin, siteUrl, site: input.site,
    });
    const head = seo.headTags({
        title: p.title, description: p.answer, canonical: url, image: p.image, imageAlt: p.imageAlt, type: type.og, siteName,
        titleSuffix: p.titleSuffix === undefined ? ` · ${siteName}` : p.titleSuffix, robots: p.robots, author: p.author && p.author.name, jsonLd,
        ...(Object.prototype.hasOwnProperty.call(p, 'train') ? { train: p.train } : {}),
    });
    const links = url ? linkHeaderTags(url) : null;
    const lastmod = iso(p.updated) || iso(p.published) || iso(p.media.uploaded) || iso(p.media.started);
    const sitemap = url ? clean({ loc: url, lastmod,
        videos: type.video && p.image && (p.media.content || p.media.embed || url) ? [clean({ thumbnail_loc: p.image, title: p.title, description: p.answer,
            content_loc: p.media.content, player_loc: p.media.embed || url, duration: p.media.duration, publication_date: lastmod, uploader: p.author && p.author.name, live: p.type === 'live' ? true : undefined })] : undefined }) : null;
    const shareText = shareable ? `${p.answer || p.title || shareUrl} ${shareUrl} · agents & developers: ${AGENTS_FRONT_DOOR}`.trim() : '';
    return {
        type: p.type, url, title: p.title, answer: p.answer, jsonLd, head,
        linkHeader: links ? links.header : '', linkTags: links ? links.head : '',
        sitemap, actions: resolvedActions.actions,
        feedItem: url ? clean({ title: p.title, link: url, description: p.answer, published: iso(p.published) || lastmod, updated: iso(p.updated), author: p.author && p.author.name }) : null,
        llms: url ? { title: p.title, url, note: p.answer } : null,
        share: shareable ? { text: shareText, url: shareUrl, agents: AGENTS_FRONT_DOOR } : null,
        shareText,
        facts: facts.map((f) => ({ label: String(f.label), value: f.value, at: iso(f.at) })),
        problems: [...problems(p, type), ...resolvedActions.problems],
    };
}

module.exports = { describe, readingEase, problems: (input) => describe(input).problems, TYPES: Object.freeze(Object.keys(TYPES)), actions: seoActions };
