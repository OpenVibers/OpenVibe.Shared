'use strict';

const seo = require('./seo');
const catalog = require('./crawl-sites.json');
const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const absolute = (url, base) => new URL(url, base).href;

const GLOSSARY_MAX = 500;
// A capped list of capped fields: one term cannot inflate every site's llms.txt past the flood bound.
const GLOSSARY_LABEL_MAX = 120;
const GLOSSARY_SUMMARY_MAX = 240;
const glossaryText = (value, max) => {
    const raw = String(value == null ? '' : value).slice(0, max * 4).replace(/\s+/g, ' ').trim();
    return raw.length > max ? raw.slice(0, max).trimEnd() : raw;
};

/**
 * Static navigation, network links and discovery metadata for HTML sent before JavaScript runs.
 * `glossary` (link graph piece 7): registry terms [{ label, url, summary? }] the site hands over to
 * be listed in its llms.txt under "## Glossary" — https URLs to OpenVibe targets only (an openvibe.*
 * host or a catalogued site, custom domains included), de-duplicated by URL and capped, so a
 * crawler-facing file can never carry a script URL, an unrelated destination or a flood.
 */
function render({ name, service, url, description = '', links, pages = [], searchUrl, glossary = [] } = {}) {
    if (!name || !url) throw new TypeError('crawlable.render requires name and url');
    const base = new URL(url).origin;
    const ownLinks = Array.isArray(links) ? links : [];
    const ownItems = ownLinks.flatMap((item) => Array.isArray(item.items) ? item.items : [item])
        .filter((item) => item && (item.href || item.url) && (item.label || item.name || item.title))
        .map((item) => ({ label: item.label || item.name || item.title, href: item.href || item.url }));
    const nav = `<nav aria-label="${esc(name)}"><ul><li><a href="/">Home</a></li>${ownItems.filter((item) => item.href !== '/').map((item) => `<li><a href="${esc(item.href)}">${esc(item.label)}</a></li>`).join('')}</ul></nav>`;
    const network = catalog.sites.filter((site) => site.id !== service);
    const footer = `<nav aria-label="OpenVibe">${catalog.groups.map((group) => {
        const sites = network.filter((site) => site.group === group.id);
        return sites.length ? `<section><h2>${esc(group.name)}</h2><ul>${sites.map((site) => `<li><a href="${esc(site.url)}">${esc(site.name)}</a> — ${esc(site.description)}</li>`).join('')}</ul></section>` : '';
    }).join('')}</nav>`;
    const sameAs = [...new Set(catalog.sites.map((site) => new URL(site.url).origin))];
    const jsonLd = [seo.jsonLd.organization({ sameAs }), seo.jsonLd.website({ name, url: base + '/', description, searchUrl })];
    const head = jsonLd.map((item) => `<script type="application/ld+json">${JSON.stringify(item).replace(/</g, '\\u003c')}</script>`).join('\n');
    const glossaryLinks = [];
    const seenUrls = new Set();
    const catalogHosts = new Set(catalog.sites.map((site) => { try { return new URL(site.url).hostname; } catch { return ''; } }));
    // OpenVibe-only targets: an openvibe.* registrable domain (subdomains included, lookalikes like
    // openvibe.live.attacker.example or evilopenvibe.example excluded) or a catalogued site host,
    // which is where the approved custom domains (openre.stream, open.shoes, …) live.
    const openVibeHost = (host) => {
        const labels = String(host).toLowerCase().split('.');
        return labels[labels.length - 2] === 'openvibe' || catalogHosts.has(host);
    };
    for (const term of Array.isArray(glossary) ? glossary : []) {
        if (glossaryLinks.length >= GLOSSARY_MAX) break;
        const label = glossaryText(term && term.label, GLOSSARY_LABEL_MAX);
        if (!label || !term.url) continue;
        let u;
        try { u = new URL(term.url); } catch { continue; }
        if (u.protocol !== 'https:' || !openVibeHost(u.hostname) || seenUrls.has(u.href)) continue;
        seenUrls.add(u.href);
        const summary = glossaryText(term.summary, GLOSSARY_SUMMARY_MAX);
        glossaryLinks.push({ title: label, url: u.href, note: summary || undefined });
    }
    const llmsTxt = seo.llmsTxt({ name, summary: description || name, sections: [
        { title: 'Main pages', links: [{ title: 'Home', url: base + '/' }, ...pages.map((page) => ({ title: page.title || page.name, url: absolute(page.url || page.href, base) }))] },
        ...catalog.groups.map((group) => ({ title: group.name, links: network.filter((site) => site.group === group.id).map((site) => ({ title: site.name, url: site.url, note: site.description })) })).filter((section) => section.links.length),
        ...(glossaryLinks.length ? [{ title: 'Glossary', links: glossaryLinks }] : []),
    ] });
    return { nav, footer, head, jsonLd, llmsTxt };
}

module.exports = { render, catalog };
