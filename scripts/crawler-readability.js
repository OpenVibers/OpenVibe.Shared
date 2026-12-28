'use strict';
/**
 * openvibe-shared/crawler-readability — read a page as a crawler and list what is missing.
 *
 *   const audit = require('openvibe-shared/crawler-readability');
 *   audit.page(html, { url, type })              → { url, type, found, problems }   no network: a site's own test renders the page
 *   await audit.site({ base, pages })            → the same for a running site, one request a second
 *   node scripts/crawler-readability.js https://openvibe.wiki /wiki/Mars:article /
 *   node scripts/crawler-readability.js https://openvibe.wiki --discover
 *
 * What it checks, per page: one h1, headings in order, the main content inside <main> early in the HTML and not only in
 * scripts, dates as <time datetime>, tables with headers, alternative texts, the Markdown and feed links, a canonical
 * address, and structured data that says what the page is: the site as part of OpenVibe, breadcrumbs, dates, author,
 * the right type with the fields Google and schema.org ask for, and nothing the page does not show. On a running site
 * it also reads the Markdown twin, the sitemap entry and the ETag.
 *
 * A problem is { code, message }. Codes are stable; a site test asserts the list it expects.
 */
const { parseHTML } = require('linkedom');
const { isOpenVibeOrg } = require('../seo');

const UA = 'Mozilla/5.0 (compatible; OpenVibeCrawlerAudit/1.0; +https://openvibe.network/bot.json)';
const THIN = 600;
const MAIN_LATE = 0.5;
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
const DATE_TEXT = new RegExp('\\b(?:(?:19|20)\\d{2}-\\d{2}-\\d{2}|\\d{1,2} (?:' + MONTHS + ') (?:19|20)\\d{2}|(?:' + MONTHS + ') \\d{1,2}, (?:19|20)\\d{2})\\b');

const TYPE_OF = {
    VideoObject: 'video', NewsArticle: 'news', BlogPosting: 'blog', Article: 'article', TechArticle: 'doc',
    DiscussionForumPosting: 'thread', Product: 'product', SoftwareApplication: 'tool', WebApplication: 'tool',
    JobPosting: 'job', Event: 'event', Dataset: 'dataset', ProfilePage: 'profile', CollectionPage: 'listing',
    FAQPage: 'question', VideoGame: 'game', Recipe: 'recipe',
};
const TYPE_NODE = { video: 'VideoObject', clip: 'VideoObject', live: 'VideoObject', news: 'NewsArticle', blog: 'BlogPosting', article: 'Article', doc: 'TechArticle', thread: 'DiscussionForumPosting', product: 'Product', tool: 'WebApplication', job: 'JobPosting', event: 'Event', dataset: 'Dataset', profile: 'ProfilePage', game: 'VideoGame', recipe: 'Recipe' };
const RULES = {
    VideoObject: { required: ['name', 'description', 'thumbnailUrl', 'uploadDate'], wanted: [['duration', ['duration']], ['transcript', ['transcript']], ['a file or player address', ['contentUrl', 'embedUrl']], ['clips', ['clip', 'hasPart']]] },
    DiscussionForumPosting: { required: ['author', 'datePublished', 'text|description|articleBody'], wanted: [['headline', ['headline', 'name']], ['reply count', ['interactionStatistic', 'comment']]] },
    NewsArticle: { required: ['headline', 'datePublished', 'author'], wanted: [['image', ['image']], ['dateModified', ['dateModified']]] },
    BlogPosting: { required: ['headline', 'datePublished', 'author'], wanted: [['image', ['image']], ['dateModified', ['dateModified']]] },
    Article: { required: ['headline', 'datePublished', 'author'], wanted: [['image', ['image']], ['dateModified', ['dateModified']]] },
    Product: { required: ['name'], wanted: [['image', ['image']], ['offers', ['offers']], ['price and currency', ['offers.price', 'offers.priceCurrency']]] },
    SoftwareApplication: { required: ['name'], wanted: [['applicationCategory', ['applicationCategory']], ['operatingSystem', ['operatingSystem']]] },
    WebApplication: { required: ['name'], wanted: [['applicationCategory', ['applicationCategory']], ['operatingSystem', ['operatingSystem']]] },
    JobPosting: { required: ['title', 'description', 'datePosted', 'hiringOrganization'], wanted: [['where the job is', ['jobLocation', 'jobLocationType']], ['validThrough', ['validThrough']]] },
    Event: { required: ['name', 'startDate'], wanted: [['location', ['location']], ['eventStatus', ['eventStatus']], ['attendance mode', ['eventAttendanceMode']]] },
    Dataset: { required: ['name', 'description'], wanted: [['license', ['license']], ['creator', ['creator']], ['dateModified', ['dateModified']]] },
    ProfilePage: { required: ['mainEntity'], wanted: [['the person\'s name', ['mainEntity.name']], ['dateModified', ['dateModified']]] },
};

/** The words a reader sees: scripts, styles and templates are not content, and neither are the words drawn inside an
 *  illustration (an SVG's text is art, and a Markdown twin cannot carry it). */
function visibleText(el) {
    if (!el) return '';
    const copy = el.cloneNode(true);
    for (const s of [...copy.querySelectorAll('script,style,noscript,template,svg')]) s.remove();
    return copy.textContent || '';
}
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const get = (o, dotted) => dotted.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const has = (o, dotted) => { const v = get(o, dotted); return v != null && v !== '' && !(Array.isArray(v) && !v.length); };
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
// A link's address read against the page's; '' for one no browser could follow (a malformed href is a link that goes nowhere, not a crash).
const absUrl = (href, base) => { try { return new URL(href, base || 'https://x/').href; } catch { return ''; } };
let catalogHosts = null;
function ourHost(host) {
    if (!catalogHosts) catalogHosts = new Set((require('../crawl-sites.json').sites || []).map((s) => hostOf(s.url)));
    return /(^|\.)openvibe\.[a-z]+$/.test(host) || catalogHosts.has(host);
}

function nodes(document) {
    const out = [];
    for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
        let data;
        try { data = JSON.parse(el.textContent); } catch { out.push({ __bad: true }); continue; }
        const walk = (v) => {
            if (Array.isArray(v)) { v.forEach(walk); return; }
            if (v && typeof v === 'object') {
                if (v['@type']) out.push(v);
                if (Array.isArray(v['@graph'])) v['@graph'].forEach(walk);
            }
        };
        walk(data);
    }
    return out;
}
const typesOf = (node) => (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).filter(Boolean).map(String);
const nodeOf = (list, type) => list.find((n) => typesOf(n).includes(type));

function detect(list) {
    for (const n of list) for (const t of typesOf(n)) if (TYPE_OF[t] && t !== 'WebApplication' && t !== 'SoftwareApplication') return TYPE_OF[t];
    for (const n of list) for (const t of typesOf(n)) if (TYPE_OF[t]) return TYPE_OF[t];
    return 'page';
}

function page(html, { url = '', type = null } = {}) {
    const problems = [];
    const add = (code, message) => problems.push({ code, message });
    const { document } = parseHTML(String(html || ''));
    const all = nodes(document);
    if (all.some((n) => n.__bad)) add('structured-data-broken', 'a JSON-LD block is not valid JSON');
    const list = all.filter((n) => !n.__bad);
    const found = detect(list);
    const kind = type || found;
    const main = document.querySelector('main') || document.querySelector('article') || document.body;
    const text = visibleText(main).replace(/\s+/g, ' ').trim();

    const h1s = document.querySelectorAll('h1');
    if (h1s.length === 0) add('no-h1', 'the page has no h1');
    else if (h1s.length > 1) add('many-h1', 'the page has ' + h1s.length + ' h1 headings');
    const levels = [...(main ? main.querySelectorAll('h1,h2,h3,h4,h5,h6') : [])].map((h) => Number(h.tagName.slice(1)));
    for (let i = 1; i < levels.length; i++) if (levels[i] - levels[i - 1] > 1) { add('heading-order', 'a heading jumps from h' + levels[i - 1] + ' to h' + levels[i]); break; }
    if (!document.querySelector('main') && !document.querySelector('article')) add('no-main', 'the content is not inside <main> or <article>');
    else {
        // Where <main> starts among the markup a reader sees: scripts and styles in the head do not push the content down.
        const visible = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
        const at = visible.indexOf('<main') > -1 ? visible.indexOf('<main') : visible.indexOf('<article');
        if (at > visible.length * MAIN_LATE) add('main-late', '<main> starts after half of the HTML');
    }
    if (text.length < THIN) add('thin', 'the main content has ' + text.length + ' characters of text (at least ' + THIN + ')');
    const scriptBytes = [...document.querySelectorAll('script')].reduce((n, s) => n + (s.textContent || '').length, 0);
    if (text.length < 300 && scriptBytes > text.length * 10) add('content-in-scripts', 'the main content has ' + text.length + ' characters while scripts carry ' + scriptBytes);
    const noAlt = [...document.querySelectorAll('img')].filter((img) => img.getAttribute('alt') === null);
    if (noAlt.length) add('img-no-alt', noAlt.length + (noAlt.length === 1 ? ' image without an alt attribute' : ' images without an alt attribute'));
    if (main) {
        // A date the site writes is a short line of its own ("Published 3 March 2026"): it belongs in a <time>. A date inside
        // a person's own words or code is theirs, not the site's, and is left alone; so is a date inside a headline or a
        // link, which is a title and not a date line (an outlet's own "PM Letter to NHS workers: 23 December 2026").
        // Only the innermost such line is counted.
        const dated = [...main.querySelectorAll('*')].filter((el) => {
            if (el.tagName === 'TIME' || el.closest('time') || el.querySelector('time') || el.closest('pre, code, samp')) return false;
            if (el.closest('a, h1, h2, h3, h4, h5, h6')) return false;
            const words = visibleText(el);
            return words.length <= 80 && DATE_TEXT.test(words);
        });
        const outside = dated.filter((el) => !dated.some((other) => other !== el && el.contains(other)));
        if (outside.length) add('date-not-time', outside.length + (outside.length === 1 ? ' date written as text, not as <time datetime>' : ' dates written as text, not as <time datetime>'));
        const bare = [...main.querySelectorAll('table')].filter((t) => !t.querySelector('th') && !t.querySelector('caption') && !t.getAttribute('aria-label'));
        if (bare.length) add('table-no-headers', bare.length + (bare.length === 1 ? ' table without a header row, a caption or a label' : ' tables without a header row, a caption or a label'));
    }

    const canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) add('no-canonical', 'no canonical address');
    else if (!/^https:\/\//i.test(canonical.getAttribute('href') || '')) add('canonical-not-https', 'the canonical address is not an absolute https address: ' + canonical.getAttribute('href'));
    if (!document.querySelector('link[rel="alternate"][type="text/markdown"]')) add('no-markdown-link', 'no <link rel="alternate" type="text/markdown">');
    if (!document.querySelector('link[rel="alternate"][type*="rss"],link[rel="alternate"][type*="atom"],link[rel="alternate"][type*="json"]')) add('no-feed-link', 'no feed link in the head');

    // A page the site keeps out of the index is not asked to say what it belongs to: it says nothing to a search engine.
    const robotsTag = document.querySelector('meta[name="robots"]');
    const noindex = /\bnoindex\b/i.test((robotsTag && robotsTag.getAttribute('content')) || '');
    if (!list.length && !noindex) add('no-structured-data', 'the page has no JSON-LD');
    const website = nodeOf(list, 'WebSite');
    // OpenVibe's own Organization (seo.headTags's rule): a page that also names a company it is about is read by that one.
    const org = list.find(isOpenVibeOrg);
    if (!noindex) {
        if (!website) add('no-website', 'no WebSite in the structured data');
        if (!org || !Array.isArray(org.sameAs) || org.sameAs.length < 2) add('no-organization', 'no Organization with its sameAs (OpenVibe) in the structured data');
        const publisher = website && (get(website, 'publisher') || {});
        if (website && !(publisher['@id'] || publisher.name || (org && publisher['@id'] === org['@id']))) add('website-not-in-org', 'the WebSite does not name its organization as publisher');
    }
    if (kind !== 'home' && kind !== 'listing' && !nodeOf(list, 'BreadcrumbList')) add('no-breadcrumbs', 'no BreadcrumbList');
    // A tool may be said as a WebApplication or as a SoftwareApplication (both are schema.org's types for a program a person uses).
    const nodeTypes = kind === 'tool' ? ['WebApplication', 'SoftwareApplication'] : (TYPE_NODE[kind] ? [TYPE_NODE[kind]] : []);
    const nodeType = nodeTypes.find((t) => nodeOf(list, t)) || nodeTypes[0] || null;
    const node = nodeType ? nodeOf(list, nodeType) : null;
    if (nodeType && !node) add('wrong-type', 'a ' + kind + ' page should carry a ' + nodeType + ' (found: ' + ([...new Set(list.flatMap(typesOf))].join(', ') || 'nothing') + ')');
    if (node && RULES[nodeType]) {
        const rule = RULES[nodeType];
        for (const need of rule.required) if (!need.split('|').some((d) => has(node, d))) add('schema-missing', nodeType + ' needs ' + need);
        // A picture is asked for only where the page shows one: an article with no picture of its own has no image to name.
        for (const [label, paths] of rule.wanted) {
            if (label === 'image' && main && !main.querySelector('img')) continue;
            if (!paths.some((d) => has(node, d))) add('schema-incomplete', nodeType + ' has no ' + label);
        }
    }
    // What the page shows: its words, and what it states in its own head for a reader or an agent (the title, the
    // description and the summary a page writes for agents).
    const head = document.querySelector('title');
    const meta = document.querySelector('meta[name="description"]');
    const agentSummary = document.querySelector('meta[name="ai-summary"]');
    const shown = norm([visibleText(document.body), head ? head.textContent : '', meta ? meta.getAttribute('content') : '', agentSummary ? agentSummary.getAttribute('content') : ''].join(' '));
    // The site and the organization describe the network, not the page: they are not held to the page's words.
    const describesSite = (n) => typesOf(n).some((t) => t === 'WebSite' || t === 'Organization');
    for (const n of list) {
        if (describesSite(n)) continue;
        for (const field of ['name', 'headline', 'title', 'text', 'articleBody', 'description']) {
            const value = n[field];
            if (typeof value !== 'string' || value.length < 12) continue;
            const probe = norm(value).slice(0, 30);
            if (probe && !shown.includes(probe)) { add('schema-not-on-page', typesOf(n).join('/') + ' ' + field + ' "' + value.slice(0, 60) + '" is not on the page'); break; }
        }
    }
    if (kind !== 'home' && main) {
        const here = hostOf(url);
        const cross = new Set([...main.querySelectorAll('a[href]')].map((a) => hostOf(absUrl(a.getAttribute('href'), url))).filter((h) => h && h !== here && ourHost(h)));
        if (!cross.size) add('no-related-links', 'the main content links to no other OpenVibe site');
    }
    return { url, type: kind, found, problems };
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function fetchPage(url, { accept = 'text/html,application/xhtml+xml', method = 'GET', fetch: fetchImpl } = {}) {
    const transport = fetchImpl || globalThis.fetch;
    const res = await transport(url, { method, redirect: 'follow', headers: { 'user-agent': UA, accept } });
    const body = method === 'HEAD' ? '' : await res.text();
    return { status: res.status, url: res.url || url, type: res.headers.get('content-type') || '', etag: res.headers.get('etag') || '', body };
}
const sameUrl = (a, b) => String(a || '').replace(/[?#].*$/, '').replace(/\/+$/, '') === String(b || '').replace(/[?#].*$/, '').replace(/\/+$/, '');

function twin({ html, markdown, url = '', type = null }) {
    const problems = [];
    const base = page(html, { url, type });
    const { document } = parseHTML(String(html || ''));
    const main = document.querySelector('main') || document.querySelector('article') || document.body;
    const text = norm(visibleText(main));
    const md = String(markdown || '');
    // The links of the page's own content: a table of contents or a footer is navigation, which a twin need not repeat.
    // (A no-JS fallback inside <noscript> is not asked for twice: the twin is the form that needs no script.)
    const links = [...(main ? main.querySelectorAll('a[href]') : [])].filter((a) => !a.closest('nav,footer,aside,noscript')).map((a) => absUrl(a.getAttribute('href'), url)).filter((href) => href && ourHost(hostOf(href)));
    // The twin's own links, read as a browser reads them: a relative link there is the page's address plus its path.
    const mdLinks = new Set([...md.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g), ...md.matchAll(/<(https?:\/\/[^>\s]+)>/g)]
        .map((m) => { try { return new URL(m[1], url || 'https://x/').href; } catch { return ''; } }).filter(Boolean));
    const missing = [...new Set(links)].filter((href) => !mdLinks.has(href) && !md.includes(href));
    // A page whose content moves (a chat room, a live list) is read twice, a moment apart: a few links that are not there
    // any more are not a twin that drops links. A twin with none of the page's links always is; otherwise a quarter of
    // them, and three.
    const dropsLinks = missing.length > 0 && (missing.length === links.length || (missing.length >= 3 && missing.length > links.length * 0.25));
    if (!md.trim()) problems.push({ code: 'markdown-twin-missing', message: 'the page has no Markdown twin' });
    else {
        const h1 = document.querySelector('h1');
        if (h1 && !norm(md).includes(norm(visibleText(h1)).slice(0, 30))) problems.push({ code: 'markdown-twin-title', message: 'the Markdown twin does not carry the page h1' });
        if (text.length > 200 && norm(md).length < text.length * 0.6) problems.push({ code: 'markdown-twin-thin', message: 'the Markdown twin has ' + norm(md).length + ' characters against ' + text.length + ' on the page' });
        if (dropsLinks) problems.push({ code: 'markdown-twin-links', message: 'the Markdown twin lacks ' + missing.length + ' of the page ' + links.length + ' links (for example ' + missing.slice(0, 2).join(', ') + ')' });
    }
    return { ...base, problems: [...base.problems, ...problems] };
}

async function site({ base, pages = [], discover = false, maxPages = 10, gapMs = 1000, fetch: fetchImpl, log = null }) {
    const origin = new URL(base).origin;
    const out = { base: origin, problems: [], pages: [] };
    const ask = async (url, opts) => { const r = await fetchPage(url, { fetch: fetchImpl, ...opts }); if (gapMs) await sleep(gapMs); return r; };
    const add = (code, message) => out.problems.push({ code, message });

    const robots = await ask(origin + '/robots.txt', { accept: 'text/plain' });
    if (robots.status !== 200) add('no-robots', 'robots.txt answers ' + robots.status);
    else if (/^disallow:\s*\/\s*$/im.test(robots.body) && !/^allow:\s*\//im.test(robots.body)) add('robots-closed', 'robots.txt closes the site to crawlers');
    const llms = await ask(origin + '/llms.txt', { accept: 'text/plain' });
    if (llms.status !== 200) add('no-llms', 'llms.txt answers ' + llms.status);
    else {
        const named = new Set([...llms.body.matchAll(/https:\/\/([a-z0-9.-]+)\/llms\.txt/g)].map((m) => m[1])).size;
        if (!llms.body.includes('## The rest of OpenVibe')) add('llms-no-tail', 'llms.txt has no "The rest of OpenVibe" section');
        else if (named < 20) add('llms-few-sites', 'llms.txt names ' + named + ' other sites');
        if (!llms.body.includes('What an agent can do here')) add('llms-no-account', 'llms.txt does not say what an agent can do here');
    }
    const map = await ask(origin + '/sitemap.xml', { accept: 'application/xml' });
    let urls = [];
    let entries = [];
    if (map.status !== 200) add('no-sitemap', 'sitemap.xml answers ' + map.status);
    else {
        urls = [...map.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
        entries = [...map.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
        if (urls.length && /<sitemapindex/i.test(map.body)) {
            // A sitemap index names the sitemaps: each one on this site is read (at most eight), so that a page can be
            // found in them and a page to look at can be chosen from them.
            const children = urls.filter((u) => u.startsWith(origin)).slice(0, 8);
            out.sitemaps = children;
            urls = [];
            entries = [];
            for (const child of children) {
                const res = await ask(child, { accept: 'application/xml' });
                if (res.status !== 200) continue;
                urls.push(...[...res.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()));
                entries.push(...[...res.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]));
            }
        }
    }

    const list = [...pages.map((p) => (typeof p === 'string' ? { path: p.split(':')[0], type: p.includes(':') ? p.split(':').slice(1).join(':') : null } : p))];
    if (discover || !list.length) {
        list.push({ path: '/', type: 'home' });
        const step = Math.max(1, Math.floor(urls.length / (maxPages * 3)));
        for (let i = 0; i < urls.length && list.length < maxPages + 1; i += step) {
            const u = urls[i];
            if (!u.startsWith(origin) || list.some((p) => sameUrl(new URL(p.path, origin).href, u))) continue;
            list.push({ path: u.slice(origin.length) || '/', type: null });
        }
    }

    const seenTypes = new Set();
    for (const p of list) {
        const url = new URL(p.path, origin).href;
        const res = await ask(url);
        const row = { url, type: p.type || null, status: res.status, problems: [] };
        if (res.status !== 200) { row.problems.push({ code: 'status', message: 'the page answers ' + res.status }); out.pages.push(row); continue; }
        if (!/text\/html/i.test(res.type)) row.problems.push({ code: 'not-html', message: 'the page answers ' + (res.type || 'no content type') });
        // A note, not a problem: a CDN drops the ETag of a compressed dynamic answer, so only the origin's own answer tells.
        if (!res.etag) (row.notes = row.notes || []).push({ code: 'no-etag', message: 'this answer carried no ETag' });
        const md = await ask(url, { accept: 'text/markdown' });
        const markdown = /text\/markdown/i.test(md.type) ? md.body : '';
        if (!/text\/markdown/i.test(md.type)) row.problems.push({ code: 'markdown-twin-missing', message: 'Accept: text/markdown answers ' + (md.type || md.status) });
        const entry = entries.find((block) => { const loc = /<loc>([^<]+)<\/loc>/.exec(block); return loc && sameUrl(loc[1].trim(), url); });
        if (map.status === 200 && !entry) row.problems.push({ code: 'sitemap-missing', message: 'the page is not in the sitemap' });
        else if (entry && !/<lastmod>/.test(entry)) row.problems.push({ code: 'sitemap-no-lastmod', message: 'the sitemap entry has no lastmod' });
        const audit = twin({ html: res.body, markdown, url, type: p.type });
        row.type = audit.type;
        row.problems.push(...audit.problems);
        if (p.type && p.type !== 'home' && audit.found !== p.type && !row.problems.some((x) => x.code === 'wrong-type')) row.problems.push({ code: 'wrong-type', message: 'expected a ' + p.type + ' page, the structured data says ' + audit.found });
        seenTypes.add(audit.type);
        out.pages.push(row);
        if (log) log(url + ' ' + row.problems.length + ' problem(s)');
    }
    out.types = [...seenTypes];
    return out;
}

module.exports = { page, twin, site, nodes, detect, UA, RULES };

if (require.main === module) {
    const args = process.argv.slice(2);
    const base = args.find((a) => /^https?:\/\//.test(a));
    if (!base) { console.error('usage: node scripts/crawler-readability.js <base> [path[:type] ...] [--discover] [--json]'); process.exit(2); }
    const pages = args.filter((a) => a.startsWith('/'));
    const max = Number((args.find((a) => a.startsWith('--max-pages=')) || '').split('=')[1]) || 10;
    site({ base, pages, discover: args.includes('--discover'), maxPages: max })
        .then((r) => {
            if (args.includes('--json')) { console.log(JSON.stringify(r, null, 2)); return; }
            console.log(r.base + ': ' + r.problems.length + ' site problem(s), ' + r.pages.length + ' page(s)');
            for (const p of r.problems) console.log('  site  ' + p.code + ': ' + p.message);
            for (const pg of r.pages) {
                console.log('  ' + pg.url + ' [' + pg.type + ']' + (pg.status ? ' ' + pg.status : ''));
                for (const p of pg.problems) console.log('     ' + p.code + ': ' + p.message);
            }
        })
        .catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
}
