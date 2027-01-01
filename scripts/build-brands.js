#!/usr/bin/env node
'use strict';
/**
 * Writes brands.js: the brand logos the network shows (plan L54 K4: Font Awesome out), from Simple Icons (CC0-1.0,
 * https://simpleicons.org): the 24-unit path and the brand's colour, for every brand a Font Awesome `fa-brands` name on
 * an OpenVibe site points to. Brands Simple Icons does not carry (their owners asked for them to be removed: Microsoft,
 * Windows, LinkedIn, AWS) are left out, and those names stay with Font Awesome until the sites stop naming them.
 * A platform OpenVibe relays that Simple Icons does not draw is in OWN, drawn from its owner's own logo. The places of
 * OpenRestream's catalogue (test/fixtures/openrestream-places.json) have their mark through PLACES, or the letter tile.
 *
 *   node scripts/build-brands.js <path to an unpacked simple-icons package>   # writes brands.js and docs/brand-sources.md
 */
const fs = require('fs');
const path = require('path');

// Font Awesome brand name (without fa-) → Simple Icons slug.
const FA = {
    'reddit-alien': 'reddit', 'kickstarter-k': 'kick',
    youtube: 'youtube', 'square-youtube': 'youtube', twitch: 'twitch', discord: 'discord', github: 'github', 'square-github': 'github',
    'x-twitter': 'x', 'square-x-twitter': 'x', twitter: 'x', kick: 'kick', kickstarter: 'kickstarter',
    google: 'google', tiktok: 'tiktok', threads: 'threads', spotify: 'spotify', soundcloud: 'soundcloud', reddit: 'reddit',
    tumblr: 'tumblr', 'hacker-news': 'ycombinator', line: 'line',
    paypal: 'paypal', patreon: 'patreon', mastodon: 'mastodon', linux: 'linux', instagram: 'instagram', facebook: 'facebook', 'facebook-f': 'facebook',
    cloudflare: 'cloudflare', brave: 'brave', bluesky: 'bluesky', bitcoin: 'bitcoin', apple: 'apple', telegram: 'telegram', whatsapp: 'whatsapp',
    steam: 'steam', snapchat: 'snapchat', pinterest: 'pinterest', vimeo: 'vimeo', 'vimeo-v': 'vimeo', npm: 'npm', node: 'nodedotjs', 'node-js': 'nodedotjs',
    docker: 'docker', python: 'python', android: 'android', chrome: 'googlechrome', firefox: 'firefoxbrowser', 'firefox-browser': 'firefoxbrowser',
    gitlab: 'gitlab', ubuntu: 'ubuntu', raspberry: 'raspberrypi', 'raspberry-pi': 'raspberrypi', stripe: 'stripe', 'cc-stripe': 'stripe',
    signal: 'signal', matrix: 'matrix', medium: 'medium', wikipedia: 'wikipedia', 'wikipedia-w': 'wikipedia', openai: 'openai', ethereum: 'ethereum',
};

// Brands Simple Icons does not carry, from their owners' own logos, redrawn on the 24-unit grid as one path filled by
// the nonzero rule (ov-glyphs.js draws a bare <path>). RobotStreamer (the owner's ask 55, for the chat lines OpenVibe
// relays from it): robotstreamer.com's /images/robotlogo.svg, 61 by 45 scaled to 24 wide and centred, the holes wound
// against the body; its colour is the site's own green.
const OWN = {
    robotstreamer: { title: 'RobotStreamer', hex: '#1dd1a1', path: 'M11.478 4.572C12.631 4.572 13.565 5.483 13.565 6.607L9.391 6.607C9.391 5.483 10.326 4.572 11.478 4.572ZM9.096 3.267C9.259 3.108 9.523 3.108 9.686 3.267L11.478 5.014L13.27 3.267C13.433 3.108 13.697 3.108 13.86 3.267C14.023 3.426 14.023 3.683 13.86 3.842L11.478 6.165L9.096 3.842C8.933 3.683 8.933 3.426 9.096 3.267ZM0 7.116C0 6.835 .234 6.607 .522 6.607L23.478 6.607C23.766 6.607 24 6.835 24 7.116L24 18.309C24 18.59 23.766 18.817 23.478 18.817L.522 18.817C.234 18.817 0 18.59 0 18.309L0 7.116ZM16.696 16.782C17.848 16.782 18.783 15.871 18.783 14.747L14.609 14.747C14.609 15.871 15.543 16.782 16.696 16.782ZM4.956 11.695L4.956 13.475L3.13 13.475L3.13 15.002L4.956 15.002L4.956 16.782L6.521 16.782L6.521 15.002L8.348 15.002L8.348 13.475L6.521 13.475L6.521 11.695L4.956 11.695ZM14.609 13.73C14.609 13.168 14.142 12.712 13.565 12.712C12.989 12.712 12.522 13.168 12.522 13.73C12.522 14.292 12.989 14.747 13.565 14.747C14.142 14.747 14.609 14.292 14.609 13.73ZM19.826 14.747C20.403 14.747 20.87 14.292 20.87 13.73C20.87 13.168 20.403 12.712 19.826 12.712C19.25 12.712 18.783 13.168 18.783 13.73C18.783 14.292 19.25 14.747 19.826 14.747ZM4.174 18.817C4.174 19.941 3.24 20.852 2.087 20.852C.934 20.852 0 19.941 0 18.817C0 17.693 .934 16.782 2.087 16.782C3.24 16.782 4.174 17.693 4.174 18.817ZM24 18.817C24 19.941 23.066 20.852 21.913 20.852C20.761 20.852 19.826 19.941 19.826 18.817C19.826 17.693 20.761 16.782 21.913 16.782C23.066 16.782 24 17.693 24 18.817ZM18.783 18.817C18.783 19.941 17.848 20.852 16.696 20.852C15.543 20.852 14.609 19.941 14.609 18.817C14.609 17.693 15.543 16.782 16.696 16.782C17.849 16.782 18.783 17.693 18.783 18.817ZM9.391 18.817C9.391 19.941 8.457 20.852 7.304 20.852C6.152 20.852 5.217 19.941 5.217 18.817C5.217 17.693 6.152 16.782 7.304 16.782C8.457 16.782 9.391 17.693 9.391 18.817Z' },
};
const OWN_SOURCE = { robotstreamer: 'https://robotstreamer.com/images/robotlogo.svg' };

// OpenRestream's catalogue (the one list of outside places): place id → the brand that is its mark. Only a mark its
// maker publishes for others to use: on a brand, press or logo page, or under an open licence (Simple Icons' `source`,
// `guidelines` and `license`, written out in docs/brand-sources.md). A place not here, or whose maker only shows its
// logo on its home page (Bilibili, niconico, Rumble, Dailymotion, Dolby), or whose look-alike belongs to someone else
// (CHZZK is not Naver's mark, VRCDN not VRChat's, Vault not HashiCorp's), wears the letter tile: brands.tile().
const PLACES = {
    twitch: 'twitch', youtube: 'youtube', facebook: 'facebook', tiktok: 'tiktok', instagram: 'instagram', kick: 'kick', x: 'x',
    telegram: 'telegram', vimeo: 'vimeo', robotstreamer: 'robotstreamer', picarto: 'picartodottv', odysee: 'odysee', mixcloud: 'mixcloud',
    'vk-video-live': 'vk', 'ok-ru': 'odnoklassniki', aparat: 'aparat', kuaishou: 'kuaishou', 'cloudflare-stream': 'cloudflare',
    livekit: 'livekit', peertube: 'peertube', onlyfans: 'onlyfans',
};
const CATALOGUE = path.join(__dirname, '..', 'test', 'fixtures', 'openrestream-places.json');

const pkg = process.argv[2];
if (!pkg) { console.error('usage: node scripts/build-brands.js <simple-icons package dir>'); process.exit(1); }
const meta = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(pkg, 'data', 'simple-icons.json'), 'utf8'));
const list = Array.isArray(data) ? data : data.icons;
const bySlug = new Map(list.map((i) => [i.slug, i]));
const brands = {};
const missing = [];
const sources = {};
for (const slug of [...new Set([...Object.values(FA), ...Object.values(PLACES)])].filter((s) => !OWN[s]).sort()) {
    const file = path.join(pkg, 'icons', `${slug}.svg`);
    const info = bySlug.get(slug);
    if (!fs.existsSync(file) || !info) { missing.push(slug); continue; }
    const svg = fs.readFileSync(file, 'utf8');
    const d = (/<path d="([^"]+)"/.exec(svg) || [])[1];
    if (!d || !/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(d)) { missing.push(slug); continue; }
    brands[slug] = { title: info.title, hex: `#${String(info.hex).toLowerCase()}`, path: d };
    sources[slug] = { source: info.source, guidelines: info.guidelines || '', license: info.license ? info.license.type || info.license.url : '' };
}
for (const [slug, brand] of Object.entries(OWN)) brands[slug] = brand;
for (const slug of Object.keys(brands).sort()) { const b = brands[slug]; delete brands[slug]; brands[slug] = b; }
const fa = {};
for (const [name, slug] of Object.entries(FA)) if (brands[slug]) fa[name] = slug;
const places = {};
for (const [id, slug] of Object.entries(PLACES)) if (brands[slug]) places[id] = slug; else missing.push(slug);
const open = Object.entries(sources).filter(([, s]) => s.license);
const out = `'use strict';
/* Generated by scripts/build-brands.js from simple-icons ${meta.version} (CC0-1.0, https://simpleicons.org) and its OWN list. Do not edit. */
/**
 * openvibe-shared/brands — the brand logos OpenVibe shows, in place of Font Awesome's fa-brands (plan L54 K4):
 * ${Object.keys(brands).length} brands on a 24-unit grid, filled, each with its own colour. Brand names are their owners' marks; Simple Icons'
 * drawings are public domain; ${Object.values(OWN).map((b) => b.title + "'s is its own logo").join(', ')}, redrawn${open.map(([slug, s]) => `; ${brands[slug].title}'s is ${s.license} (${s.source})`).join('')}.
 * Where each one comes from: docs/brand-sources.md.
 *
 *   brands.get('youtube') → { title, hex, path } or null
 *   brands.fromFa('fa-youtube') → 'youtube' (or null)
 *   brands.svg('youtube', { size, title, color })
 *   brands.place('vk-video-live') → 'vk': the mark of a place in OpenRestream's catalogue (or null)
 *   brands.tile('Huya', { size, title }) → a calm letter tile in the text's colour, for a place without a mark
 *   brands.mark('huya', { name: 'Huya', size, title, color }) → the place's mark, else its tile
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.OVBrands = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const BRANDS = ${JSON.stringify(brands)};
    const FA = ${JSON.stringify(fa)};
    const PLACES = ${JSON.stringify(places)};
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const get = (slug) => (has(BRANDS, slug) ? BRANDS[slug] : null);
    const fromFa = (name) => { const n = String(name || '').replace(/^fa-/, ''); return has(FA, n) ? FA[n] : null; };
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function svg(slug, { size, title = '', color = 'currentColor' } = {}) {
        const b = get(slug);
        if (!b) return '';
        const dimension = Number(size) || '1em';
        const label = title ? \` role="img" aria-label="\${esc(title)}"><title>\${esc(title)}</title>\` : ' aria-hidden="true">';
        return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="\${dimension}" height="\${dimension}" fill="\${color === 'brand' ? b.hex : esc(color)}"\${label}<path d="\${b.path}"/></svg>\`;
    }
    const place = (id) => (has(PLACES, id) ? PLACES[id] : null);
    // The one letter tile: the name's first letter or digit on a faint rounded square, both in the text's colour, so
    // it sits calmly next to the marks on any theme.
    function tile(name, { size, title = '' } = {}) {
        const letter = (/[\\p{L}\\p{N}]/u.exec(String(name || '')) || ['?'])[0].toUpperCase();
        const dimension = Number(size) || '1em';
        const label = title ? \` role="img" aria-label="\${esc(title)}"><title>\${esc(title)}</title>\` : ' aria-hidden="true">';
        return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="\${dimension}" height="\${dimension}" fill="currentColor" data-ov-tile="\${esc(letter)}"\${label}<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill-opacity=".14"/><text x="12" y="16.3" text-anchor="middle" font-size="12.5" font-weight="700" font-family="inherit">\${esc(letter)}</text></svg>\`;
    }
    const mark = (id, { name = '', ...o } = {}) => (place(id) ? svg(place(id), o) : tile(name || id, o));
    return { BRANDS, FA, PLACES, get, fromFa, svg, place, tile, mark, SLUGS: Object.keys(BRANDS) };
});
`;
fs.writeFileSync(path.join(__dirname, '..', 'brands.js'), out);

// docs/brand-sources.md: where every mark comes from, and which places of the catalogue wear the letter tile.
const cell = (s) => String(s || '').replace(/\|/g, '\\|');
const catalogue = JSON.parse(fs.readFileSync(CATALOGUE, 'utf8')).places;
const doc = [
    '# Where each brand mark comes from',
    '',
    `Generated by \`scripts/build-brands.js\` from simple-icons ${meta.version} and its OWN list. Do not edit. Brand names and marks are`,
    'their owners\'. A mark is used only to name the place it belongs to, at its own colour or in the text\'s colour.',
    '',
    '| Mark | Slug | Source | Guidelines | Licence of the drawing |',
    '|---|---|---|---|---|',
    ...Object.keys(brands).map((slug) => OWN[slug]
        ? `| ${cell(brands[slug].title)} | \`${slug}\` | ${cell(OWN_SOURCE[slug])} | | redrawn here from its owner's logo |`
        : `| ${cell(brands[slug].title)} | \`${slug}\` | ${cell(sources[slug].source)} | ${cell(sources[slug].guidelines)} | ${cell(sources[slug].license || 'CC0-1.0, Simple Icons')} |`),
    '',
    `## OpenRestream's catalogue: ${catalogue.length} places`,
    '',
    `${catalogue.filter((p) => places[p.id]).length} have their mark (\`brands.place(id)\`). These ${catalogue.filter((p) => !places[p.id]).length} wear the letter tile (\`brands.tile(name)\`),`,
    'because no mark of theirs is drawn here: Simple Icons does not carry it (some owners asked it not to), its maker',
    'shows it only on its home page, or the look-alike there belongs to someone else:',
    '',
    ...catalogue.filter((p) => !places[p.id]).map((p) => `- ${cell(p.name)} (\`${p.id}\`)`),
    '',
];
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'brand-sources.md'), doc.join('\n'));
console.log(`brands.js: ${Object.keys(brands).length} brands for ${Object.keys(fa).length} Font Awesome names and ${Object.keys(places).length} places; not in Simple Icons: ${missing.join(', ') || 'none'}`);
