'use strict';
/**
 * openvibe-shared/seo.js — one SEO toolkit for every OpenVibe site (Node, no dependencies).
 *
 *   const seo = require('openvibe-shared/seo');
 *   seo.headTags({ title, description, canonical, image, jsonLd: [seo.jsonLd.website({...})] })
 *   seo.sitemapXml([{ loc, lastmod, videos? }])   seo.robotsTxt({ sitemaps })   seo.llmsTxt({...})
 *
 * Rules it encodes so pages do not have to remember them: one canonical per page, titles cut at
 * 60 characters on a word, descriptions at 160, og/twitter mirrored from the same values, JSON-LD
 * serialised safely (no `</script>` break-outs), sitemaps with absolute URLs only, robots.txt that
 * welcomes search and AI crawlers by default and always names the sitemap, and an /llms.txt so
 * language-model crawlers get a clean map of the site.
 */

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
// XML 1.0 forbids most C0 controls, lone surrogates and U+FFFE/U+FFFF even when escaped as entities; drop them before escaping.
const XML_BAD = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const xmlClean = (s) => String(s == null ? '' : s).replace(XML_BAD, '');

/** Cut on a word boundary with an ellipsis; never mid-word, never longer than `max`. */
function clip(text, max) {
    const t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max - 1);
    const at = cut.lastIndexOf(' ');
    return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.\-–—]+$/, '') + '…';
}

function absolute(url, base) {
    if (!url) return '';
    try { return new URL(url, base || undefined).toString(); } catch { return String(url); }
}

/** An HTTP(S)-only URL for feeds/discovery: whitespace, malformed input and other schemes yield '' (omit it). */
function httpUrl(url, base) {
    if (url == null) return '';
    const raw = String(url).trim();
    if (!raw) return '';
    let baseUrl;
    if (base != null && String(base).trim()) {
        try {
            baseUrl = new URL(String(base).trim());
            if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') baseUrl = undefined;
        } catch { baseUrl = undefined; }
    }
    let parsed;
    try { parsed = new URL(raw, baseUrl ? baseUrl.href : undefined); } catch { return ''; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
}

/** JSON-LD script tag; `<` is escaped so content can never close the script element. */
function jsonLdTag(obj) {
    return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
}

// The no-training signals (the owner, 12-23): a person who turned off "Use my public posts for AI training" has every
// page of theirs say so. A page that says nothing keeps the site's default (yes, as robots.txt says); a page that passes
// `train` and anything but true (false, or null/undefined from a lookup that failed) says no.
const NO_AI = ['noai', 'noimageai'];
const mayTrain = (o) => !o || !Object.prototype.hasOwnProperty.call(o, 'train') || o.train === true;
/** A robots directive list with noai and noimageai added once: noAi('index, follow') → 'index, follow, noai, noimageai'. */
function noAi(directives) {
    const parts = String(directives == null ? '' : directives).split(',').map((v) => v.trim()).filter(Boolean);
    for (const d of NO_AI) if (!parts.some((v) => v.toLowerCase() === d)) parts.push(d);
    return parts.join(', ');
}

/**
 * The whole <head> SEO block as an HTML string.
 * @param {object} o title, description, canonical (absolute), image, imageAlt, type ('website'),
 *   siteName, robots ('index, follow'), locale ('en_US'), keywords (array|string), author,
 *   themeColor, twitterSite, alternates [{ hreflang, href }], prev, next, jsonLd (array|object),
 *   titleSuffix (appended when it fits and the title does not already name the site), noTitle (skip <title> when the page has its own),
 *   train (false: the person on this page said no to AI training, so robots gets noai, noimageai)
 */
function headTags(o = {}) {
    let title = String(o.title || o.siteName || 'OpenVibe');
    // The suffix (" · OpenVibe.Work") is left off a title that already names the site: "What shipped on OpenVibe.Work
    // · OpenVibe.Work" was every update log's title (11-02).
    const named = String(o.titleSuffix || '').replace(/^[\s·|—–-]+/, '').trim().toLowerCase();
    if (o.titleSuffix && !(named && title.toLowerCase().includes(named)) && (title + o.titleSuffix).length <= 60) title += o.titleSuffix;
    title = clip(title, 60);
    const description = clip(o.description || '', 160);
    const canonical = absolute(o.canonical);
    const image = o.image ? absolute(o.image, canonical) : '';
    const keywords = Array.isArray(o.keywords) ? o.keywords.join(', ') : (o.keywords || '');
    const robots = mayTrain(o) ? o.robots || 'index, follow, max-image-preview:large, max-snippet:-1'
        : noAi(o.robots || 'index, follow, max-image-preview:large, max-snippet:-1');
    const out = [];
    if (!o.noTitle) out.push(`<title>${esc(title)}</title>`);
    if (description) out.push(`<meta name="description" content="${esc(description)}">`);
    if (keywords) out.push(`<meta name="keywords" content="${esc(keywords)}">`);
    out.push(`<meta name="robots" content="${esc(robots)}">`);
    if (o.author) out.push(`<meta name="author" content="${esc(o.author)}">`);
    if (o.themeColor) out.push(`<meta name="theme-color" content="${esc(o.themeColor)}">`);
    if (canonical) out.push(`<link rel="canonical" href="${esc(canonical)}">`);
    // Every page's bar asks openvibe.network (the Frame, sign-in, the menu): open that connection early (4.135.0).
    if (o.preconnect !== false && !/^https:\/\/openvibe\.network(\/|$)/.test(canonical || '')) out.push('<link rel="preconnect" href="https://openvibe.network" crossorigin>');
    for (const a of o.alternates || []) if (a && a.href) out.push(`<link rel="alternate" hreflang="${esc(a.hreflang || 'x-default')}" href="${esc(absolute(a.href))}">`);
    if (o.prev) out.push(`<link rel="prev" href="${esc(absolute(o.prev))}">`);
    if (o.next) out.push(`<link rel="next" href="${esc(absolute(o.next))}">`);
    out.push(`<meta property="og:type" content="${esc(o.type || 'website')}">`);
    if (o.siteName) out.push(`<meta property="og:site_name" content="${esc(o.siteName)}">`);
    out.push(`<meta property="og:title" content="${esc(title)}">`);
    if (description) out.push(`<meta property="og:description" content="${esc(description)}">`);
    if (canonical) out.push(`<meta property="og:url" content="${esc(canonical)}">`);
    out.push(`<meta property="og:locale" content="${esc(o.locale || 'en_US')}">`);
    if (image) {
        out.push(`<meta property="og:image" content="${esc(image)}">`);
        if (o.imageAlt) out.push(`<meta property="og:image:alt" content="${esc(o.imageAlt)}">`);
    }
    out.push(`<meta name="twitter:card" content="${image && o.largeImage !== false ? 'summary_large_image' : 'summary'}">`);
    if (o.twitterSite) out.push(`<meta name="twitter:site" content="${esc(o.twitterSite)}">`);
    out.push(`<meta name="twitter:title" content="${esc(title)}">`);
    if (description) out.push(`<meta name="twitter:description" content="${esc(description)}">`);
    if (image) out.push(`<meta name="twitter:image" content="${esc(image)}">`);
    const ld = o.jsonLd ? (Array.isArray(o.jsonLd) ? o.jsonLd : [o.jsonLd]).filter(Boolean) : [];
    // A WebSite names its publisher by @id (OpenVibe's Organization). A page with a WebSite but no Organization gets the
    // node too, so the reference resolves on every site and search engines see one OpenVibe across the network.
    const types = (x) => [].concat(x && x['@type'] || []);
    // What the page already names, counting the nodes inside a graph it writes.
    const nodesNamed = () => ld.flatMap((x) => (Array.isArray(x['@graph']) ? x['@graph'] : [x]));
    const names = (t) => nodesNamed().some((x) => types(x).includes(t));
    // OpenVibe's own Organization, not any Organization: a page about a company, a game studio or a product's maker names
    // that one too, and still needs OpenVibe's for its WebSite's publisher @id to resolve.
    const namesOpenVibe = () => nodesNamed().some(isOpenVibeOrg);
    // One script, always: a page that writes one @graph keeps it and the nodes join it; a page that writes none gets
    // one graph of its own; a page that writes separate nodes keeps them. The new nodes go last, so a page's own first
    // node stays first for anything that reads it by position.
    const addNodes = (nodes) => {
        if (ld.length === 1 && ld[0] && Array.isArray(ld[0]['@graph'])) ld[0] = { ...ld[0], '@graph': [...ld[0]['@graph'], ...nodes] };
        else if (!ld.length) ld.push({ '@context': 'https://schema.org', '@graph': nodes.map(({ '@context': _context, ...node }) => node) });
        else ld.push(...nodes);
    };
    if (names('WebSite') && !namesOpenVibe()) addNodes([jsonLd.organization()]);
    // Every page says which site it belongs to and that the site is part of OpenVibe (the owner, 12-27): a page that
    // names neither gets both, the site read from the public directory by its canonical address. `siteNodes: false` opts out.
    // A page kept out of the index is left as it is: it says nothing to a search engine, and sites already rely on that.
    if (o.siteNodes !== false && !/noindex/i.test(String(o.robots || '')) && !names('WebSite') && !namesOpenVibe()) {
        let origin = '';
        try { origin = new URL(canonical).origin; } catch { origin = ''; }
        let site = null;
        try { site = origin ? (require('./crawl-sites.json').sites || []).find((s) => { try { return new URL(s.url).origin === origin; } catch { return false; } }) : null; } catch { site = null; }
        const nodes = [jsonLd.organization()];
        // The site is called what the page calls it (its siteName: Open.Shoes, OpenRe.Stream), the directory's name only
        // when it says none; and a WebSite the page already names for this address, even inside another node (a WebPage's
        // isPartOf), is not named a second time (12-29: two WebSite entries on open.shoes and openre.stream).
        const siteName = String(o.siteName || '').trim();
        if (site && !namesSiteAt(ld, origin)) nodes.push(jsonLd.website({ name: siteName || (/^Open/.test(site.name) ? site.name : `OpenVibe.${site.name}`), url: origin + '/', description: site.description }));
        addNodes(nodes);
    }
    for (const item of ld) out.push(jsonLdTag(item));
    return out.join('\n');
}

// OpenVibe, said so search engines and AI cannot take it for something else (the owner, 2026-10-28: Google's AI Overview
// for "whois openvibe" described an unrelated "Openvibe" mobile app): what it is, its other names, what it is not, and its
// sites. Network's home page carries the same Organization (#org); every site's pages name it as their publisher.
const ORG = {
    '@type': 'Organization', '@id': 'https://openvibe.network/#org', name: 'OpenVibe', alternateName: ['OpenVibe Network', 'OpenVibers'],
    url: 'https://openvibe.network/', logo: 'https://openvibe.network/assets/logo-512.png',
    description: 'OpenVibe is an open-source, community-run network of websites that share one free account: live streaming from the browser (OpenVibe.Live), more than 180 online tools (OpenVibe.Tools), chat and the Vibe assistant (OpenVibe.Chat), games, a wiki, news, reviews, deals and an open developer platform.',
    disambiguatingDescription: 'The open-source network of websites at openvibe.network, made by OpenVibers; not the Openvibe mobile social-media aggregator app.',
    sameAs: ['https://github.com/OpenVibers', 'https://discord.gg/M6MuRUaeJj', 'https://openvibe.live', 'https://openvibe.tools', 'https://openvibe.chat', 'https://openvibe.games',
        'https://openvibe.media', 'https://openvibe.video', 'https://openvibe.community', 'https://openvibe.space', 'https://openvibe.wiki', 'https://openvibe.blog',
        'https://openvibe.news', 'https://openvibe.services', 'https://openre.stream'],
};

// OpenVibe's Organization node: by its @id (this module's, or the footer's microdata id), or an Organization at openvibe.network.
const ORG_IDS = new Set([ORG['@id'], 'https://openvibe.network/#organization']);
function isOpenVibeOrg(x) {
    if (!x || typeof x !== 'object') return false;
    if (ORG_IDS.has(x['@id'])) return true;
    if (![].concat(x['@type'] || []).includes('Organization') || typeof x.url !== 'string') return false;
    try { return new URL(x.url).hostname.toLowerCase().replace(/^www\./, '') === 'openvibe.network'; } catch { return false; }
}

// A WebSite node for this origin anywhere in the page's structured data, nested ones too: by its @id or its url.
function namesSiteAt(ld, origin) {
    const at = (v) => { try { return typeof v === 'string' && new URL(v).origin === origin; } catch { return false; } };
    const seen = new Set();
    const walk = (x, depth) => {
        if (!x || typeof x !== 'object' || depth > 12 || seen.has(x)) return false;
        seen.add(x);
        if (Array.isArray(x)) return x.some((v) => walk(v, depth + 1));
        if ([].concat(x['@type'] || []).includes('WebSite') && (at(x['@id']) || at(x.url))) return true;
        return Object.values(x).some((v) => walk(v, depth + 1));
    };
    return walk(ld, 0);
}

const jsonLd = {
    organization(extra = {}) { return { '@context': 'https://schema.org', ...ORG, ...extra }; },
    /** WebSite; `searchUrl` with {q} adds the sitelinks SearchAction. */
    website({ name, url, description, searchUrl, inLanguage = 'en' } = {}) {
        const o = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${url}#site`, name, url, description, inLanguage, publisher: { '@id': ORG['@id'] } };
        if (searchUrl) o.potentialAction = { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: searchUrl.replace('{q}', '{search_term_string}') }, 'query-input': 'required name=search_term_string' };
        return o;
    },
    webPage({ name, url, description, type = 'WebPage', siteUrl, dateModified } = {}) {
        return { '@context': 'https://schema.org', '@type': type, '@id': `${url}#page`, name, url, description, ...(siteUrl ? { isPartOf: { '@id': `${siteUrl}#site` } } : {}), ...(dateModified ? { dateModified } : {}) };
    },
    /** A web tool. No price/offer fields: the platform makes no cost claims. */
    softwareApp({ name, url, description, category = 'UtilitiesApplication', keywords, image, os = 'Any (web browser)' } = {}) {
        return { '@context': 'https://schema.org', '@type': 'WebApplication', name, url, description, applicationCategory: category, operatingSystem: os, browserRequirements: 'Requires a modern web browser', ...(keywords ? { keywords: Array.isArray(keywords) ? keywords.join(', ') : keywords } : {}), ...(image ? { image } : {}), publisher: { '@id': ORG['@id'] } };
    },
    breadcrumbs(items = []) {
        return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })) };
    },
    itemList(name, items = [], { url } = {}) {
        return { '@context': 'https://schema.org', '@type': 'ItemList', name, ...(url ? { url } : {}), numberOfItems: items.length, itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: it.url, ...(it.description ? { description: it.description } : {}) })) };
    },
    faq(pairs = []) {
        return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: pairs.map((p) => ({ '@type': 'Question', name: p.q, acceptedAnswer: { '@type': 'Answer', text: p.a } })) };
    },
    howTo({ name, description, steps = [] } = {}) {
        return { '@context': 'https://schema.org', '@type': 'HowTo', name, description, step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.name || `Step ${i + 1}`, text: s.text })) };
    },
    article({ headline, url, description, author, datePublished, dateModified, image } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Article', headline: clip(headline, 110), url, description, ...(author ? { author: { '@type': 'Person', name: author } } : {}), ...(datePublished ? { datePublished } : {}), ...(dateModified ? { dateModified } : {}), ...(image ? { image } : {}), publisher: { '@id': ORG['@id'] } };
    },
    video({ name, url, description, thumbnailUrl, uploadDate, duration, contentUrl, embedUrl } = {}) {
        return { '@context': 'https://schema.org', '@type': 'VideoObject', name, url, description: description || name, thumbnailUrl, uploadDate, ...(duration ? { duration } : {}), ...(contentUrl ? { contentUrl } : {}), ...(embedUrl ? { embedUrl } : {}) };
    },
    videoObject(options = {}) { return jsonLd.video(options); },
    product({ name, url, description, image, sku, brand, offers, aggregateRating, review } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Product', name, url, description,
            ...(image ? { image } : {}), ...(sku ? { sku } : {}),
            ...(brand ? { brand: typeof brand === 'string' ? { '@type': 'Brand', name: brand } : brand } : {}),
            ...(offers ? { offers } : {}), ...(aggregateRating ? { aggregateRating } : {}), ...(review ? { review } : {}) };
    },
    review({ name, url, reviewBody, author, datePublished, itemReviewed, rating, bestRating = 5, worstRating = 1 } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Review', name, url, reviewBody,
            ...(author ? { author: typeof author === 'string' ? { '@type': 'Person', name: author } : author } : {}),
            ...(datePublished ? { datePublished } : {}), ...(itemReviewed ? { itemReviewed } : {}),
            ...(rating != null ? { reviewRating: { '@type': 'Rating', ratingValue: rating, bestRating, worstRating } } : {}) };
    },
    aggregateRating({ ratingValue, ratingCount, reviewCount, bestRating = 5, worstRating = 1 } = {}) {
        return { '@context': 'https://schema.org', '@type': 'AggregateRating', ratingValue,
            ...(ratingCount != null ? { ratingCount } : {}), ...(reviewCount != null ? { reviewCount } : {}), bestRating, worstRating };
    },
    imageGallery(images = []) {
        return images.map((image) => {
            const item = typeof image === 'string' ? { url: image } : image;
            return { '@context': 'https://schema.org', '@type': 'ImageObject', url: item.url,
                ...(item.name ? { name: item.name } : {}), ...(item.caption ? { caption: item.caption } : {}),
                ...(item.width != null ? { width: item.width } : {}), ...(item.height != null ? { height: item.height } : {}) };
        });
    },
    /** An event that really is happening at a time the page shows. Only the parts the page has are written. */
    event({ name, startDate, endDate, url, description, organizer, location, eventStatus, eventAttendanceMode, image } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Event', name, startDate,
            ...(endDate ? { endDate } : {}), ...(description ? { description } : {}),
            ...(eventStatus ? { eventStatus } : {}), ...(eventAttendanceMode ? { eventAttendanceMode } : {}),
            ...(location ? { location } : {}),
            ...(organizer ? { organizer: typeof organizer === 'string' ? { '@type': 'Organization', name: organizer } : organizer } : {}),
            ...(image ? { image } : {}), ...(url ? { url } : {}) };
    },
    /** A public job listing. `description` is the page's own excerpt; nothing is invented for the fields it omits. */
    jobPosting({ title, url, description, datePosted, validThrough, hiringOrganization, jobLocationType, employmentType, jobLocation, baseSalary, identifier, directApply } = {}) {
        return { '@context': 'https://schema.org', '@type': 'JobPosting', title,
            ...(description ? { description } : {}), ...(datePosted ? { datePosted } : {}), ...(validThrough ? { validThrough } : {}),
            ...(hiringOrganization ? { hiringOrganization: typeof hiringOrganization === 'string' ? { '@type': 'Organization', name: hiringOrganization } : hiringOrganization } : {}),
            ...(jobLocationType ? { jobLocationType } : {}), ...(employmentType ? { employmentType } : {}),
            ...(jobLocation ? { jobLocation } : {}), ...(baseSalary ? { baseSalary } : {}),
            ...(identifier ? { identifier } : {}), ...(directApply != null ? { directApply } : {}), ...(url ? { url } : {}) };
    },
    /** A recipe page's own ingredients and steps. Steps may be strings or ready HowToStep objects. */
    recipe({ name, url, description, image, recipeIngredient, recipeInstructions, recipeYield, totalTime, author, datePublished } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Recipe', name,
            ...(description ? { description } : {}), ...(image ? { image } : {}),
            ...(recipeIngredient ? { recipeIngredient } : {}),
            ...(recipeInstructions ? { recipeInstructions: recipeInstructions.map((s) => (typeof s === 'string' ? { '@type': 'HowToStep', text: s } : s)) } : {}),
            ...(recipeYield ? { recipeYield } : {}), ...(totalTime ? { totalTime } : {}),
            ...(author ? { author: typeof author === 'string' ? { '@type': 'Organization', name: author } : author } : {}),
            ...(datePublished ? { datePublished } : {}), ...(url ? { url } : {}) };
    },
    /** An open dataset a page publishes. `license` only when the site names one. */
    dataset({ name, url, description, license, creator, keywords, distribution } = {}) {
        return { '@context': 'https://schema.org', '@type': 'Dataset', name,
            ...(description ? { description } : {}), ...(license ? { license } : {}),
            ...(creator ? { creator: typeof creator === 'string' ? { '@type': 'Organization', name: creator } : creator } : {}),
            ...(keywords ? { keywords: Array.isArray(keywords) ? keywords.join(', ') : keywords } : {}),
            ...(distribution ? { distribution } : {}), ...(url ? { url } : {}) };
    },
};

const isAbs = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

/**
 * One <video:video> of a video sitemap (Google's sitemap-video/1.1), or '' when a required part is missing: a thumbnail,
 * a title, a description and the video itself (content_loc, the file, or player_loc, a page or embed that plays it).
 * Duration is whole seconds (1–28,800, longer is left out); publication_date an ISO date or date-time.
 */
function videoXml(v) {
    if (!v || !isAbs(v.thumbnail_loc) || !v.title || !v.description || !(isAbs(v.content_loc) || isAbs(v.player_loc))) return '';
    const parts = [`<video:thumbnail_loc>${xml(v.thumbnail_loc)}</video:thumbnail_loc>`,
        `<video:title>${xml(String(v.title).slice(0, 100))}</video:title>`,
        `<video:description>${xml(String(v.description).slice(0, 2048))}</video:description>`];
    if (isAbs(v.content_loc)) parts.push(`<video:content_loc>${xml(v.content_loc)}</video:content_loc>`);
    if (isAbs(v.player_loc)) parts.push(`<video:player_loc>${xml(v.player_loc)}</video:player_loc>`);
    const d = Math.round(Number(v.duration));
    if (d >= 1 && d <= 28800) parts.push(`<video:duration>${d}</video:duration>`);
    if (v.view_count != null && Number.isFinite(Number(v.view_count))) parts.push(`<video:view_count>${Math.max(0, Math.floor(Number(v.view_count)))}</video:view_count>`);
    if (v.publication_date) parts.push(`<video:publication_date>${xml(String(v.publication_date))}</video:publication_date>`);
    if (v.family_friendly === false) parts.push('<video:family_friendly>no</video:family_friendly>');
    if (v.uploader) {
        const info = isAbs(v.uploader_info) ? ` info="${xml(v.uploader_info)}"` : '';
        parts.push(`<video:uploader${info}>${xml(String(v.uploader).slice(0, 255))}</video:uploader>`);
    }
    if (v.live != null) parts.push(`<video:live>${v.live ? 'yes' : 'no'}</video:live>`);
    return `<video:video>${parts.join('')}</video:video>`;
}

/**
 * urls: [{ loc, lastmod?, changefreq?, priority?, alternates?: [{hreflang, href}], images?: [url], videos?: [video] }],
 * absolute http(s) only. A video is { thumbnail_loc, title, description, content_loc and/or player_loc, duration?,
 * view_count?, publication_date?, family_friendly?, uploader?, uploader_info?, live? } (see videoXml); the video
 * namespace is declared only when a video is listed.
 */
function sitemapXml(urls = []) {
    let videos = false;
    const rows = urls.filter((u) => u && /^https?:\/\//i.test(u.loc)).map((u) => {
        const parts = [`<loc>${xml(u.loc)}</loc>`];
        if (u.lastmod) parts.push(`<lastmod>${xml(String(u.lastmod).slice(0, 10))}</lastmod>`);
        if (u.changefreq) parts.push(`<changefreq>${xml(u.changefreq)}</changefreq>`);
        if (u.priority != null) parts.push(`<priority>${Number(u.priority).toFixed(1)}</priority>`);
        for (const a of u.alternates || []) parts.push(`<xhtml:link rel="alternate" hreflang="${xml(a.hreflang)}" href="${xml(a.href)}"/>`);
        for (const img of u.images || []) parts.push(`<image:image><image:loc>${xml(img)}</image:loc></image:image>`);
        for (const v of u.videos || []) { const x = videoXml(v); if (x) { parts.push(x); videos = true; } }
        return `  <url>${parts.join('')}</url>`;
    });
    const videoNs = videos ? ' xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"' : '';
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"${videoNs}>\n${rows.join('\n')}\n</urlset>\n`;
}

function sitemapIndexXml(maps = []) {
    const rows = maps.filter((m) => m && m.loc).map((m) => `  <sitemap><loc>${xml(m.loc)}</loc>${m.lastmod ? `<lastmod>${xml(String(m.lastmod).slice(0, 10))}</lastmod>` : ''}</sitemap>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</sitemapindex>\n`;
}

// Crawlers that build search and AI indexes — welcomed by name so a generic Disallow never hits them.
const AI_AND_SEARCH_BOTS = ['Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'Claude-Web', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'CCBot', 'Google-Extended', 'Amazonbot', 'meta-externalagent', 'YouBot', 'Bytespider'];

// Every bot welcome (owner, 2026-11-21: "allow robots and AI and everything. Everything should be just crawlable. We
// should take advantage of as many bots as we can"): no crawler is blocked, the AI crawlers are named and allowed, AI use
// is said yes to, and no site closes itself whole by accident. A site's own `disallow` is kept (4.336.0): it holds what
// is one person's alone (a share or unlisted link, a plan, a watchlist, a draft) and the screens that only answer
// "sign in"; 4.333.0's open default dropped those and let share links be crawled. A deliberate close (`allow: []` with
// `Disallow: /`, a sandbox site) is written as given. `costly` adds paths where each request spends money or someone's
// quota. `open: true` keeps only NEVER_PAGES (sign-in plumbing, service-only routes) plus `costly`.
const NEVER_PAGES = ['/auth/', '/oauth/', '/internal', '/metrics', '/release-metrics', '/_openvibe/', '/realtime/'];
// Sign-in plumbing is kept from every crawler on every site (4.368.0): pages link to /auth/login?next=<this page>, a new address each, and
// in nine days OpenAI, Bing and Apple spent some 13,000 visits in openvibe.video's sign-in, 3,600 of them refused (2026-12-06).
const SIGN_IN = ['/auth/', '/oauth/'];
const neverPage = (path) => NEVER_PAGES.some((p) => String(path).startsWith(p));

function robotsTxt({ sitemaps = [], disallow = [], allow = ['/'], allowAI = true, block = [], crawlDelay, costly = [], open = false, greet = true } = {}) {
    const closed = Array.isArray(allow) && allow.length === 0 && disallow.includes('/');
    if (!closed) {
        allowAI = true;
        block = [];
        disallow = disallow.filter((d) => d && d !== '/' && d !== '/*');
        if (open) { disallow = disallow.filter(neverPage); allow = ['/']; }
        disallow = [...new Set([...disallow, ...costly, ...SIGN_IN.filter((d) => !allow.some((a) => String(a).startsWith(d)))])];
    }
    const lines = [];
    // A hello to agents first (4.462.0): where to start, the Markdown twins, MCP, the network map. Comments change no rule.
    if (greet && !closed) lines.push(...require('./agent-hospitality').robotsGreeting(), '');
    // Content signals (contentsignals.org): with allowAI the network says yes to search, AI answers and training in so many
    // words (owner, 2026-10-25: "fully AI allowed and indexable"), so no crawler has to guess from silence.
    if (allowAI) lines.push('# Content signals: you may use this site\'s content for search, AI answers (ai-input) and AI training.', 'Content-Signal: search=yes, ai-input=yes, ai-train=yes', '');
    lines.push('User-agent: *');
    for (const a of allow) lines.push(`Allow: ${a}`);
    for (const d of disallow) lines.push(`Disallow: ${d}`);
    if (crawlDelay) lines.push(`Crawl-delay: ${crawlDelay}`);
    if (allowAI) {
        lines.push('');
        for (const bot of AI_AND_SEARCH_BOTS) lines.push(`User-agent: ${bot}`);
        lines.push('Allow: /');
        for (const d of disallow) lines.push(`Disallow: ${d}`);
    }
    for (const b of block) { lines.push('', `User-agent: ${b}`, 'Disallow: /'); }
    lines.push('');
    for (const s of sitemaps) lines.push(`Sitemap: ${s}`);
    return lines.join('\n') + '\n';
}

// The endings that make a path a file rather than a page (4.108.1). Any dot used to count, so a page named after a
// domain (Help's /sites/openvibe.blog, Host's /catalog/domains/co.uk) lost its twin, unless its ending was longer
// than eight letters (/sites/openvibe.community kept it).
const FILE_EXT = new Set(('txt md json jsonl xml rss atom csv tsv yaml yml toml ics vcf webmanifest html htm js mjs cjs css map wasm '
    + 'png jpg jpeg gif webp avif svg ico bmp tif tiff heic pdf zip gz tgz tar bz2 xz 7z rar dmg exe msi deb rpm apk '
    + 'mp3 mp4 m4a m4v webm ogg oga ogv wav flac mov avi mkv m3u8 ts srt vtt woff woff2 ttf otf eot sh ps1 py').split(' '));

/**
 * Whether llms.txt's markdown mode links `url` at its Markdown twin: one of the site's own pages. A file (a last path
 * segment with a file ending: /openapi.json, /feed.xml, /llms-full.txt), a path the agent layer makes no twin for (/api/, /mcp,
 * /auth/, /.well-known/; its own list since 4.370.2) and, when `base` is given, another origin's link keep their URL (4.108.0;
 * before, /openapi.json became /openapi.json.md).
 */
function twinnable(url, base) {
    let u;
    try { u = new URL(url, base || 'https://agent.invalid'); } catch { return false; }
    if (!/^https?:$/.test(u.protocol)) return false;
    if (base && /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(String(url)) && u.origin !== new URL(base).origin) return false;
    if (!require('./agent-layer').mayHaveTwin(u.pathname)) return false;
    const last = u.pathname.split('/').pop();
    const dot = last.lastIndexOf('.');
    return dot < 0 || !FILE_EXT.has(last.slice(dot + 1).toLowerCase());
}

/**
 * /llms.txt (llmstxt.org): a markdown map of the site for language-model crawlers. `markdown: true` links each of the
 * site's own pages at its Markdown twin (/hot → /hot.md, / → /index.md); `base` (the site's origin) says which absolute
 * links are its own. A page with no twin takes `html: true` and keeps its URL, marked "(HTML)". `optional` is the
 * llmstxt.org "## Optional" section: links an agent may skip when it needs a shorter context.
 */
function llmsTxt({ name, summary, details, sections = [], markdown = false, optional = [], base, agents = true } = {}) {
    const out = [`# ${name}`, '', `> ${String(summary || '').replace(/\s+/g, ' ').trim()}`, ''];
    if (details) out.push(String(details).trim(), '');
    const href = (l) => (markdown && !l.html && twinnable(l.url, base) ? require('./agent-layer').twinUrl(l.url) : l.url);
    // Every llms.txt says what an agent can do and where the rest of OpenVibe is (4.462.0), before the Optional links
    // (llmstxt.org keeps Optional last). `agents` may be the site's agent descriptor, true, or false to leave it out.
    // The tail (the account of what an agent can do here, then every other OpenVibe site from crawl-sites.json) is
    // the same on every site, so one agent that reads one llms.txt knows the whole network.
    const descriptor = agents && typeof agents === 'object' ? agents : {};
    const hospitality = agents ? require('./agent-hospitality') : null;
    const titled = (title) => sections.some((x) => x && x.title === title);
    const forAgents = agents && !titled('For AI agents') ? [hospitality.llmsSection({ descriptor, base })] : [];
    const tail = agents ? hospitality.llmsTail({ descriptor, base }).filter((sec) => !titled(sec.title) && !forAgents.some((x) => x.title === sec.title)) : [];
    // A Markdown reader must get back the exact title and destination: escape the brackets a title can
    // carry, angle-wrap a destination whose parentheses would otherwise end the link, and never emit a
    // link with a blank title.
    const mdTitle = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
    const mdDest = (u) => {
        const s = String(u == null ? '' : u);
        return /[()\s]/.test(s) && !/[<>\s]/.test(s) ? `<${s}>` : s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    };
    for (const sec of [...sections, ...forAgents, ...tail, ...(optional.length ? [{ title: 'Optional', links: optional }] : [])]) {
        const lines = sec && Array.isArray(sec.lines) ? sec.lines : [];
        if (!lines.length && (!sec || !sec.links || !sec.links.length)) continue;
        out.push(`## ${sec.title}`, '');
        // A section may be written lines (the shared tail is), links, or both.
        if (lines.length) out.push(...lines.map((line) => String(line)), '');
        for (const l of sec.links || []) {
            const title = mdTitle(l.title);
            if (!title) continue;
            out.push(`- [${title}](${mdDest(href(l))})${l.html ? ' (HTML)' : ''}${l.note ? `: ${String(l.note).replace(/\s+/g, ' ').trim()}` : ''}`);
        }
        out.push('');
    }
    return out.join('\n');
}

/** Preserve full-text paragraphs while enforcing a character limit, including the ellipsis. */
function limitText(value, max) {
    const text = String(value == null ? '' : value);
    if (max == null || !Number.isFinite(max)) return text;
    const size = Math.max(0, Math.floor(max));
    if (text.length <= size) return text;
    return size ? text.slice(0, size - 1).trimEnd() + '…' : '';
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text from HTML: scripts, styles and comments dropped, block ends kept as line breaks. */
function htmlText(html) {
    return String(html == null ? '' : html)
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\s*\/?>|<\/(li|dt|dd|tr)\s*>/gi, '\n')
        .replace(/<\/(p|div|section|article|header|footer|main|aside|nav|ul|ol|dl|table|h[1-6]|blockquote|pre|figure)\s*>/gi, '\n\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
            if (e[0] !== '#') return ENTITIES[e.toLowerCase()] || m;
            const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
        })
        .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** One /llms-full.txt page: `### title`, `URL: …` and its full text (`text`, or `html` stripped to text). */
function llmsPage(page, base) {
    const url = absolute(page.url, base);
    const text = page.text != null ? String(page.text).replace(/\r\n?/g, '\n').trim() : htmlText(page.html);
    return `\n### ${page.title || ''}\n${url ? `\nURL: ${url}\n` : ''}${text ? `\n${text}\n` : ''}`;
}

/**
 * /llms-full.txt: the llms.txt header followed by full, plain-text sections. A section with
 * `pages: [{ title, url, text | html }]` renders `## title` then every page in input order, never
 * clipped; `maxBytes` stops before the first page that would pass it and ends with a
 * `(truncated: N more pages at <base>/llms.txt)` line. A section with `url`/`body` renders as in 2.4.0.
 * A page or section that passes `train` and anything but true (its person said no to AI training, or the lookup
 * failed) is left out: this file is the one an AI trainer takes whole, and the page itself stays public.
 */
function llmsFull({ site, summary, base, sections = [], maxChars, maxTotal, maxBytes } = {}) {
    const name = site && typeof site === 'object' ? site.name || site.title : site;
    base = base || (site && typeof site === 'object' ? site.url : site);
    let out = llmsTxt({ name, summary, agents: false });
    let left = 0;
    for (const section of sections) {
        if (!section || !mayTrain(section)) continue;
        if (Array.isArray(section.pages)) {
            let heading = `\n## ${section.title || ''}\n`;
            for (const page of section.pages) {
                if (!page || !mayTrain(page)) continue;
                const chunk = heading + llmsPage(page, base);
                if (left || (maxBytes != null && Buffer.byteLength(out + chunk) > maxBytes)) { left++; continue; }
                out += chunk;
                heading = '';
            }
            continue;
        }
        if (left) continue;
        const url = absolute(section.url, base);
        const body = limitText(String(section.body == null ? '' : section.body).trim(), section.maxChars == null ? maxChars : section.maxChars);
        out += `\n## ${section.title || ''}\n\n${url}\n\n${body}\n`;
    }
    if (left) out += `\n(truncated: ${left} more page${left === 1 ? '' : 's'} at ${absolute('/llms.txt', base)})\n`;
    return limitText(out, maxTotal);
}

/**
 * AI-readable page summary. As a string (`${seo.pageSummary(…)}`, `String(…)`) it is the HTML:
 * `<meta name="ai-summary">` (clipped to 160 like the description), a WebPage JSON-LD tag and, when
 * `facts` (strings) are given, a `<noscript><section data-ai-summary>` block. `.head` and `.body` hold
 * the head part and the noscript block on their own; `.meta`, `.jsonLd` and `.html` are the 2.4.0 values.
 */
function pageSummary({ title, summary, facts = [], url, updated } = {}) {
    const pageUrl = absolute(url);
    const text = String(summary == null ? '' : summary);
    const jsonLd = { '@context': 'https://schema.org', '@type': 'WebPage', name: title, url: pageUrl,
        abstract: text, ...(updated ? { dateModified: updated } : {}) };
    const rows = facts.filter(Array.isArray).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${esc(value)}</dd>`).join('');
    const html = `<section data-ov-summary hidden><h2>${esc(title)}</h2><p>${esc(text)}</p>${rows ? `<dl>${rows}</dl>` : ''}${pageUrl ? `<a href="${esc(pageUrl)}">${esc(pageUrl)}</a>` : ''}${updated ? `<time datetime="${esc(updated)}">${esc(updated)}</time>` : ''}</section>`;
    const modified = feedDate(updated, 'iso');
    const ld = { '@context': 'https://schema.org', '@type': 'WebPage', ...(title != null ? { name: String(title) } : {}),
        description: text, ...(pageUrl ? { url: pageUrl } : {}), ...(modified ? { dateModified: modified } : {}), abstract: text };
    const head = [text ? `<meta name="ai-summary" content="${esc(clip(text, 160))}">` : '', jsonLdTag(ld)].filter(Boolean).join('\n');
    const items = facts.map((f) => (Array.isArray(f) ? f.filter((x) => x != null && x !== '').join(': ') : String(f == null ? '' : f)).trim()).filter(Boolean);
    const body = items.length ? `<noscript><section data-ai-summary><h2>${esc(title)}</h2><p>${esc(text)}</p><ul>${items.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section></noscript>` : '';
    const result = { meta: esc(clip(text, 160)), jsonLd, html };
    const tags = body ? `${head}\n${body}` : head;
    Object.defineProperties(result, { head: { value: head }, body: { value: body }, toString: { value: () => tags } });
    return result;
}

function feedDate(value, format) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : (format === 'rss' ? date.toUTCString() : date.toISOString());
}

const FEED_MIME = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif' };
function feedImage(raw, home) {
    const url = httpUrl(raw, home);
    if (!url) return { url: '', type: '' };
    let parsed;
    try { parsed = new URL(url); } catch { return { url: '', type: '' }; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { url: '', type: '' };
    const fmt = String(parsed.searchParams.get('fmt') || '').toLowerCase();
    if (fmt) return { url, type: FEED_MIME[fmt] || '' };
    const ext = ((/\.([a-z0-9]+)$/i.exec(parsed.pathname) || [])[1] || '').toLowerCase();
    return { url, type: FEED_MIME[ext] || '' };
}

/** JSON Feed 1.1 through the same feed shape; JSON strings carry the clean text (never XML escapes). */
function feedJson({ title, link, description, language, selfUrl, publisher, items = [] } = {}) {
    const home = httpUrl(link);
    const self = httpUrl(selfUrl, home);
    const author = feedPublisher(publisher, title, home);
    const feed = {
        version: 'https://jsonfeed.org/version/1.1',
        title: xmlClean(title),
        ...(home ? { home_page_url: home } : {}),
        ...(self ? { feed_url: self } : {}),
        ...(description ? { description: xmlClean(description) } : {}),
        ...(language ? { language: xmlClean(language) } : {}),
        authors: [{ name: author.name, ...(author.url ? { url: author.url } : {}) }],
        items: (() => {
            const seen = new Set();
            return items.map((item) => {
                const url = httpUrl(item.link || item.url, home);
                let explicitId = null;
                for (const candidate of [item.guid, item.id]) {
                    if (candidate == null) continue;
                    const text = String(candidate);
                    if (text.trim()) { explicitId = text; break; }
                }
                const id = explicitId != null ? explicitId : (url && url.trim() ? url : null);
                if (!id) throw new TypeError('openvibe-shared/seo: JSON Feed item needs a stable id or url');
                if (seen.has(id)) throw new TypeError(`openvibe-shared/seo: duplicate JSON Feed item id "${id}"`);
                seen.add(id);
                const title = xmlClean(item.title);
                const summary = xmlClean(item.description || item.summary);
                const content = item.content ? xmlClean(item.content) : '';
                const text = summary || (!content ? title : '');
                if (!text && !content) throw new TypeError('openvibe-shared/seo: JSON Feed item needs content or a title');
                const published = feedDate(item.published, 'atom');
                const modified = feedDate(item.updated, 'atom');
                const image = feedImage(item.image, home).url;
                return {
                    id,
                    ...(url ? { url } : {}),
                    ...(title ? { title } : {}),
                    ...(text ? { content_text: text } : {}),
                    ...(content ? { content_html: content } : {}),
                    ...(image ? { image } : {}),
                    ...(published ? { date_published: published } : {}),
                    ...(modified ? { date_modified: modified } : {}),
                    ...(item.author ? { authors: [{ name: xmlClean(item.author) }] } : {}),
                };
            });
        })(),
    };
    return JSON.stringify(feed, null, 2) + '\n';
}

/**
 * One feed shape for RSS 2.0, Atom 1.0 and JSON Feed 1.1; `format` is 'rss', 'atom' or 'json', anything else throws.
 * feed: { title, link, description, language?, updated?, selfUrl?, publisher?, items }
 * publisher: { name, url? } (or a name string): the feed-level author; defaults to the site
 * name (the feed title) and feed link. `updated` is used as given; without it the newest item time
 * is used, else the fixed epoch (never the clock: an empty feed keeps the same ETag).
 * item: { title, link, guid?, description?, content?, author?, published, updated?, image? } (the 2.4.0
 * `url`, `id` and `summary` names still work). Dates are Dates or ISO strings: RFC 822 in RSS,
 * RFC 3339 in Atom and JSON Feed. Relative item links resolve against feed.link; items keep their order.
 */
const FEED_EPOCH = '1970-01-01T00:00:00.000Z';
function feedPublisher(publisher, name, home) {
    if (publisher && typeof publisher === 'object') {
        const n = xmlClean(publisher.name || name || home || 'OpenVibe').trim() || 'OpenVibe';
        const u = publisher.url ? httpUrl(xmlClean(publisher.url), home) : home;
        return { name: n, url: httpUrl(u) || httpUrl(home) };
    }
    if (typeof publisher === 'string' && xmlClean(publisher).trim()) return { name: xmlClean(publisher).trim(), url: httpUrl(home) };
    return { name: xmlClean(name || home || 'OpenVibe'), url: httpUrl(home) };
}
function feedXml(feed = {}, { format = 'rss' } = {}) {
    if (format === 'json') return feedJson(feed);
    if (format !== 'rss' && format !== 'atom') throw new TypeError('format must be rss, atom or json');
    const { title, link, description, language, updated, selfUrl, publisher, items = [] } = feed;
    const home = httpUrl(link);
    const self = httpUrl(selfUrl, home);
    const times = items.map((item) => new Date(item.updated || item.published || 0).getTime()).filter((t) => t > 0);
    const built = feedDate(updated || (times.length ? Math.max(...times) : FEED_EPOCH), format);
    const author = feedPublisher(publisher, title, home);
    const escX = (v) => esc(xmlClean(v));
    const images = items.map((item) => feedImage(item.image, home));
    const rows = items.map((item, i) => {
        const url = httpUrl(item.link || item.url, home);
        let guid = null;
        for (const candidate of [item.guid, item.id]) {
            if (candidate == null) continue;
            const text = String(candidate);
            if (text.trim()) { guid = text; break; }
        }
        const summary = item.description || item.summary;
        const published = feedDate(item.published || item.updated, format);
        const modified = feedDate(item.updated || item.published, format);
        const image = images[i].url;
        const imageType = images[i].type;
        if (format === 'rss') return `  <item><title>${escX(item.title)}</title><link>${escX(url)}</link><guid isPermaLink="${guid ? 'false' : 'true'}">${escX(guid || url)}</guid>${summary ? `<description>${escX(summary)}</description>` : ''}${published ? `<pubDate>${escX(published)}</pubDate>` : ''}${item.author ? `<author>${escX(item.author)}</author>` : ''}${image ? `<media:thumbnail url="${escX(image)}"/>` : ''}</item>`;
        return `  <entry><id>${escX(guid ? absolute(guid, home) : url)}</id><title>${escX(item.title)}</title><link href="${escX(url)}"/>${published ? `<published>${escX(published)}</published>` : ''}${modified ? `<updated>${escX(modified)}</updated>` : ''}${summary ? `<summary>${escX(summary)}</summary>` : ''}${item.content ? `<content type="html">${escX(item.content)}</content>` : ''}${item.author ? `<author><name>${escX(item.author)}</name></author>` : ''}${image ? `<link rel="enclosure"${imageType ? ` type="${imageType}"` : ''} href="${escX(image)}"/>` : ''}</entry>`;
    });
    const anyImage = images.some((entry) => entry.url);
    const body = rows.length ? `\n${rows.join('\n')}` : '';
    if (format === 'rss') return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"${self ? ' xmlns:atom="http://www.w3.org/2005/Atom"' : ''}${anyImage ? ' xmlns:media="http://search.yahoo.com/mrss/"' : ''}><channel><title>${escX(title)}</title><link>${escX(home)}</link><description>${escX(description)}</description>${language ? `<language>${escX(language)}</language>` : ''}<lastBuildDate>${escX(built)}</lastBuildDate>${self ? `<atom:link href="${escX(self)}" rel="self" type="application/rss+xml"/>` : ''}${body}\n</channel></rss>\n`;
    const atomAuthor = `<author><name>${escX(author.name)}</name>${author.url ? `<uri>${escX(author.url)}</uri>` : ''}</author>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"${language ? ` xml:lang="${escX(language)}"` : ''}><id>${escX(home)}</id><title>${escX(title)}</title>${description ? `<subtitle>${escX(description)}</subtitle>` : ''}<updated>${escX(built)}</updated>${atomAuthor}<link rel="alternate" href="${escX(home)}"/>${self ? `<link rel="self" href="${escX(self)}"/>` : ''}${body}\n</feed>\n`;
}

function discoveryUrl(url) {
    if (url == null) return '';
    const raw = String(url).trim();
    if (!raw || /[\s\x00-\x1f\\]/.test(raw)) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return httpUrl(raw);
    if (raw.startsWith('//')) {
        let parsed;
        try { parsed = new URL('https:' + raw); } catch { return ''; }
        if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
        return '//' + parsed.host + parsed.pathname + parsed.search + parsed.hash;
    }
    try {
        const parsed = new URL(raw, 'https://openvibe.invalid/');
        if (parsed.origin !== 'https://openvibe.invalid') return '';
    } catch { return ''; }
    return raw;
}

function feedLinkTags({ rss, atom, json, title = 'Feed' } = {}) {
    const out = [];
    const rssUrl = discoveryUrl(rss), atomUrl = discoveryUrl(atom), jsonUrl = discoveryUrl(json);
    if (rssUrl) out.push(`<link rel="alternate" type="application/rss+xml" title="${esc(title)}" href="${esc(rssUrl)}">`);
    if (atomUrl) out.push(`<link rel="alternate" type="application/atom+xml" title="${esc(title)}" href="${esc(atomUrl)}">`);
    if (jsonUrl) out.push(`<link rel="alternate" type="application/feed+json" title="${esc(title)}" href="${esc(jsonUrl)}">`);
    return out.join('\n');
}

// A crawler or an AI agent by its user agent: every one robots.txt welcomes by name, and the usual words. A site that
// sends browsers through a silent sign-in skips it for these, so an AI agent reading for a person (ChatGPT-User,
// Google-Extended, meta-externalagent: no "bot" in the name) gets the page, not a redirect (11-21: Directory and My
// sent them to sign-in).
const CRAWLER_RE = new RegExp(`bot|crawl|spider|slurp|archiver|facebookexternalhit|embedly|preview|headless|${AI_AND_SEARCH_BOTS.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}|cohere-ai|diffbot|omgili|timpibot|imagesift|petalbot|yandex|baiduspider|sogou|seznam|qwant|mojeek|kagi|brave|ahrefs|semrush|mj12|dotbot`, 'i');
function isCrawler(ua) { return CRAWLER_RE.test(String(ua || '')); }

module.exports = { headTags, noAi, mayTrain, jsonLd, jsonLdTag, isOpenVibeOrg, sitemapXml, sitemapIndexXml, robotsTxt, llmsTxt, llmsFull, pageSummary, feedXml, feedJson, feedLinkTags, clip, esc, absolute, FEED_EPOCH, AI_AND_SEARCH_BOTS, isCrawler, NEVER_PAGES };

// Lazy server-only agent helpers; ordinary SEO rendering need not load the HTML parser.
for (const name of ['agentManifest', 'markdownTwin', 'linkHeaderTags']) {
    module.exports[name] = (...args) => require('./agent-layer')[name](...args);
}
