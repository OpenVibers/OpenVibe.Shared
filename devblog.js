/**
 * openvibe-shared/devblog — OpenVibe's devblog look, one kit for every site (4.348.0; the owner, 11-28: "beautiful and
 * extravagant … in a modular way shared across sites … and people like Maticus can tell his bot to use our system").
 *
 * Every piece is a string, built the same way in Node (a site renders its blog on the server, for readers and search
 * engines) and in the browser (a site's "Recent updates" card, a bot's post preview). A post's art.scene is drawn by
 * title-hand.js when it is there: require('openvibe-shared/devblog') brings it on a server (devblog-server.js); a page
 * loads title-hand.js before this file, or gets the plain treatment:
 *
 *   OVDevblog.titleArt({ title, kicker?, style?, hue?, seed? })   the post's title as poster art (SVG)
 *   OVDevblog.hero(post)                                          the newest post as the page's banner
 *   OVDevblog.card(post)                                          one post in a grid
 *   OVDevblog.grid(posts)                                         cards in a grid
 *   OVDevblog.postHead(post)                                      a post page's banner
 *   OVDevblog.section(section, post)                              one part of a post: tag, author, picture behind, body
 *   OVDevblog.splitSections(html)                                 a rendered body cut at its h2s, for section()
 *   OVDevblog.styleFor(post) / hueFor(text)                       the art a post gets when it does not say
 *   OVDevblog.CSS                                                 the styles (devblog.css is the same text)
 *
 * post: { title, url, summary?, date?, site?, category?: { name, url? }, image?, art?: { style?, hue?, kicker?, scene?, words? },
 *         author?: { name, avatar?, url? }, image_at?, image_fit? }
 * image_at: what stays visible where the picture is cropped ('left bottom', '30% 80%'); image_fit 'whole' shows all of it.
 * section: { heading, html, author?, image?, id? }   (html is the site's own rendered, trusted body)
 *
 * The art needs no picture and no image model: the title is drawn in the brand face (OV Brand, which every page with
 * the navbar loads) as one of five treatments, in the post's hue. A post's picture (a screenshot of what changed, or one
 * an image model made) goes behind it. Motion follows html[data-ov-motion]: Calm shortens it, Off stops it.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root && typeof root === 'object') root.OVDevblog = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    // Inside a style="" attribute: single quotes, and a quote or backslash in the address encoded.
    const cssUrl = (u) => `url('${String(u).replace(/['"\\\n\r()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}')`;
    const safeUrl = (u) => {
        const s = String(u || '').trim();
        return /^(https?:)?\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//')) ? s : '';
    };
    function hash(text) {
        let x = 2166136261;
        for (const ch of String(text || '')) { x ^= ch.codePointAt(0); x = Math.imul(x, 16777619) >>> 0; }
        return x >>> 0;
    }
    /** A hue (0–359) for a name: the same site or bot gets the same colour everywhere. */
    const hueFor = (text) => hash(text) % 360;
    const STYLES = ['slab', 'neon', 'blueprint', 'stamp', 'chrome'];
    /** The treatment a post gets when it does not choose one: stable for its title. */
    function styleFor(post) {
        const asked = post && post.art && post.art.style;
        if (STYLES.includes(asked)) return asked;
        return STYLES[hash((post && post.title) || '') % STYLES.length];
    }
    // A post's art takes its own hue (the one it asks for, else its site's or bot's, else its title's); a category's tag
    // keeps one colour everywhere (Devblog, Community, Bots …), so a grid reads as one set.
    function hueOf(post) {
        const h = post && post.art && post.art.hue != null && post.art.hue !== '' ? Number(post.art.hue) : NaN;
        if (Number.isFinite(h)) return ((Math.round(h) % 360) + 360) % 360;
        return hueFor((post && post.site) || (post && post.title) || 'openvibe');
    }
    const TAG_HUES = { devblog: 8, community: 200, bots: 280, general: 150, guides: 45, daily: 330, news: 20 };
    const tagHue = (cat) => { const k = String((cat && cat.name) || '').toLowerCase(); return k in TAG_HUES ? TAG_HUES[k] : hueFor(k); };

    // ── Title art ─────────────────────────────────────────────
    const SMALL = new Set(['A', 'AN', 'AND', 'THE', 'OF', 'TO', 'IN', 'ON', 'FOR', 'WITH', 'AT', 'BY', 'OR', 'NOW', '&']);
    /**
     * Up to three balanced lines, upper case: "Printed and polished" -> ["PRINTED", "AND POLISHED"]. Every way to break
     * the words into that many lines is scored: the longest line, plus a penalty for a line that ends on a small word
     * ("PRINTED AND / POLISHED" reads as a mistake).
     */
    function lines(title) {
        const words = String(title || '').toUpperCase().replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 24);
        if (!words.length) return [''];
        const total = words.join(' ').length;
        // 4.421.0 (the owner, 12-13: "prevent dots … title is long af"): as many lines as the title needs, up to five, and a
        // line is never cut short with an ellipsis; the letters get smaller instead (titleArt sizes them by the longest line).
        const n = Math.min(words.length, total <= 12 ? 1 : total <= 28 ? 2 : total <= 48 ? 3 : total <= 72 ? 4 : 5);
        const len = (a, b) => words.slice(a, b).join(' ').length;
        let best = null;
        const score = (cuts) => {
            const b = [0, ...cuts, words.length];
            let worst = 0, pen = 0;
            for (let i = 0; i < b.length - 1; i++) {
                worst = Math.max(worst, len(b[i], b[i + 1]));
                if (i < b.length - 2 && b[i + 1] - b[i] > 0 && SMALL.has(words[b[i + 1] - 1])) pen += 8;
            }
            return worst + pen;
        };
        const walk = (from, left, cuts) => {
            if (left === 0) { const s = score(cuts); if (!best || s < best.s) best = { s, cuts: cuts.slice() }; return; }
            for (let c = from + 1; c <= words.length - left; c++) walk(c, left - 1, [...cuts, c]);
        };
        walk(0, n - 1, []);
        const b = [0, ...(best ? best.cuts : []), words.length];
        const out = [];
        for (let i = 0; i < b.length - 1; i++) out.push(words.slice(b[i], b[i + 1]).join(' '));
        return out;
    }
    const hsl = (h, s, l, a) => (a == null ? `hsl(${h} ${s}% ${l}%)` : `hsl(${h} ${s}% ${l}% / ${a})`);

    /**
     * The title as poster art: an SVG 1200 wide, each line fitted to its width (textLength), so no font has to be
     * measured. opts: { title, kicker?, style?, hue?, seed?, label? }.
     */
    function titleArt(opts) {
        const o = opts || {};
        const style = STYLES.includes(o.style) ? o.style : STYLES[hash(o.title) % STYLES.length];
        const h = Number.isFinite(Number(o.hue)) ? ((Math.round(Number(o.hue)) % 360) + 360) % 360 : hueFor(o.title);
        const id = `ovdb${hash(`${o.title}|${style}|${h}|${o.seed || ''}`).toString(36)}`;
        const ls = lines(o.title);
        const W = 1200;
        const longest = Math.max(...ls.map((l) => l.length), 4);
        const size = Math.max(60, Math.min(210, Math.round(1900 / Math.max(longest, 7))));
        const gap = Math.round(size * 0.94);
        const kicker = o.kicker ? String(o.kicker).toUpperCase().slice(0, 40) : '';
        const top = kicker ? 96 : 40;
        const H = top + gap * ls.length + Math.round(size * 0.34);
        const widthOf = (l) => Math.min(W - 80, Math.round(l.length * size * 0.66 + size * 0.2));
        const rows = ls.map((l, i) => ({ text: l, y: top + gap * (i + 1) - Math.round(size * 0.1), w: widthOf(l) }));
        const t = (r, attrs) => `<text x="${W / 2}" y="${r.y}" text-anchor="middle" textLength="${r.w}" lengthAdjust="spacingAndGlyphs" ${attrs}>${esc(r.text)}</text>`;
        const font = `font-family="'OV Brand', 'Nunito', 'Arial Rounded MT Bold', system-ui, sans-serif" font-weight="900" font-size="${size}"`;
        let defs = '', body = '';
        if (style === 'slab') {
            defs = `<linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hsl(h, 70, 88)}"/><stop offset=".55" stop-color="${hsl(h, 62, 64)}"/><stop offset="1" stop-color="${hsl(h, 58, 44)}"/></linearGradient>
<pattern id="${id}p" width="46" height="23" patternUnits="userSpaceOnUse"><rect width="46" height="23" fill="url(#${id}f)"/><path d="M0 22.5H46M23 0V11.5M0 11.5H46M11.5 11.5V23M34.5 11.5V23" stroke="${hsl(h, 40, 30, 0.28)}" stroke-width="1.4" fill="none"/></pattern>
<filter id="${id}s" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="18" stdDeviation="16" flood-color="#000" flood-opacity=".6"/></filter>`;
            const depth = 12;
            let ext = '';
            for (let d = depth; d >= 1; d--) ext += rows.map((r) => t({ ...r, y: r.y + d * 1.6 }, `${font} fill="${hsl(h, 45, 14 + d * 1.3)}" transform="translate(${d * 0.9} 0)"`)).join('');
            body = `<g filter="url(#${id}s)">${ext}${rows.map((r) => t(r, `${font} fill="url(#${id}p)" stroke="${hsl(h, 80, 92)}" stroke-width="2" paint-order="stroke"`)).join('')}</g>`;
        } else if (style === 'neon') {
            defs = `<filter id="${id}g" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="14" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
            body = `<g filter="url(#${id}g)">${rows.map((r) => t(r, `${font} fill="${hsl(h, 90, 55, 0.12)}" stroke="${hsl(h, 100, 62)}" stroke-width="7"`)).join('')}</g>${rows.map((r) => t(r, `${font} fill="none" stroke="${hsl(h, 100, 94)}" stroke-width="2.2"`)).join('')}`;
        } else if (style === 'blueprint') {
            defs = `<pattern id="${id}p" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="${hsl(h, 80, 80, 0.5)}" stroke-width="1"/></pattern>`;
            const marks = rows.map((r) => {
                const x0 = (W - r.w) / 2, x1 = x0 + r.w, yb = r.y + 14, yt = r.y - size * 0.78;
                return `<path d="M${x0} ${yb + 18}H${x1}M${x0} ${yb + 10}v16M${x1} ${yb + 10}v16M${x0 - 26} ${yt}V${r.y}M${x0 - 34} ${yt}h16M${x0 - 34} ${r.y}h16" stroke="${hsl(h, 70, 82, 0.75)}" stroke-width="1.6" fill="none" stroke-dasharray="7 5"/>`;
            }).join('');
            body = `${marks}${rows.map((r) => t(r, `${font} fill="url(#${id}p)" stroke="${hsl(h, 85, 90)}" stroke-width="3.2" stroke-linejoin="round"`)).join('')}`;
        } else if (style === 'stamp') {
            // Worn, not washed out: the grain takes specks from the ink where the noise peaks (alpha over .5 starts to fade, gone at .75).
            // At -2.2/1.35 it let a quarter of the ink through, and a title was pink dust on paper (the owner's phone, 12-23).
            defs = `<filter id="${id}r" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="${hash(o.title) % 97}" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -4 3" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>
<filter id="${id}t" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="${hash(o.title) % 89}"/><feDisplacementMap in="SourceGraphic" scale="22"/></filter>`;
            const band = rows.map((r) => `<rect x="${(W - r.w) / 2 - 36}" y="${r.y - size * 0.86}" width="${r.w + 72}" height="${size * 1.04}" fill="${hsl(h, 20, 92)}"/>`).join('');
            body = `<g transform="rotate(-3.2 ${W / 2} ${H / 2})"><g filter="url(#${id}t)">${band}</g><g filter="url(#${id}r)">${rows.map((r) => t(r, `${font} fill="${hsl(h, 82, 31)}"`)).join('')}</g></g>`;
        } else {
            defs = `<linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".42" stop-color="${hsl(h, 22, 78)}"/><stop offset=".5" stop-color="${hsl(h, 30, 34)}"/><stop offset=".62" stop-color="${hsl(h, 25, 62)}"/><stop offset="1" stop-color="${hsl(h, 35, 92)}"/></linearGradient>
<filter id="${id}s" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="${hsl(h, 80, 10)}" flood-opacity=".75"/></filter>`;
            let ext = '';
            for (let d = 6; d >= 1; d--) ext += rows.map((r) => t({ ...r, y: r.y + d * 1.4 }, `${font} fill="${hsl(h, 30, 12 + d * 2)}"`)).join('');
            body = `<g filter="url(#${id}s)">${ext}${rows.map((r) => t(r, `${font} fill="url(#${id}m)" stroke="${hsl(h, 35, 18)}" stroke-width="2.5" paint-order="stroke"`)).join('')}</g>`;
        }
        const kick = kicker ? `<text x="${W / 2}" y="58" text-anchor="middle" font-family="'OV Brand', 'Nunito', system-ui, sans-serif" font-weight="800" font-size="34" letter-spacing="10" fill="${hsl(h, 90, 82)}">${esc(kicker)}</text>` : '';
        const label = o.label || o.title || '';
        return `<svg class="ovdb-art-svg" data-style="${style}" viewBox="0 0 ${W} ${H}" ${o.decorative ? 'aria-hidden="true" focusable="false"' : `role="img" aria-label="${esc(label)}"`} xmlns="http://www.w3.org/2000/svg"><defs>${defs}</defs>${kick}${body}</svg>`;
    }

    // ── Pieces ────────────────────────────────────────────────
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function dateParts(v) {
        const d = v == null || v === '' ? null : new Date(typeof v === 'number' || /^\d+$/.test(String(v)) ? Number(v) : v);
        if (!d || !Number.isFinite(+d)) return null;
        // A day alone ("2026-12-24") is that day everywhere; a moment is another day in another time zone.
        const moment = !/^\d{4}-\d\d-\d\d$/.test(String(v).trim()), m = MONTHS[d.getUTCMonth()], rest = `${d.getUTCDate()}, ${d.getUTCFullYear()}`;
        return { iso: moment ? d.toISOString() : d.toISOString().slice(0, 10), moment, long: `${DAYS[d.getUTCDay()]}, ${m} ${rest}`, short: `${m.slice(0, 3)} ${rest}` };
    }
    const CLOCK = '<svg class="ovdb-ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    function dateChip(v, long) {
        const d = dateParts(v);
        // The words are the day in UTC; theme-loader.js writes the reader's own (data-ov-time), in the same form.
        return d ? `<time class="ovdb-date" datetime="${d.iso}"${d.moment ? ` data-ov-time="${long ? 'longdate' : 'date'}"` : ''}>${long ? CLOCK : ''}${esc(long ? d.long : d.short)}</time>` : '';
    }
    function tag(cat) {
        if (!cat || !cat.name) return '';
        const u = safeUrl(cat.url);
        const st = ` style="--ovdb-th:${tagHue(cat)}"`;
        return u ? `<a class="ovdb-tag" href="${esc(u)}"${st}>${esc(cat.name)}</a>` : `<span class="ovdb-tag"${st}>${esc(cat.name)}</span>`;
    }
    function authorChip(a) {
        if (!a || !a.name) return '';
        const img = safeUrl(a.avatar);
        const face = img ? `<img src="${esc(img)}" alt="" width="28" height="28" loading="lazy" decoding="async">` : `<span class="ovdb-face" aria-hidden="true">${esc(String(a.name).trim().charAt(0).toUpperCase())}</span>`;
        const u = safeUrl(a.url);
        return u ? `<a class="ovdb-author" href="${esc(u)}">${face}<span>${esc(a.name)}</span></a>` : `<span class="ovdb-author">${face}<span>${esc(a.name)}</span></span>`;
    }
    const AT = /^(?:left|center|right|top|bottom)(?: (?:left|center|right|top|bottom))?$|^(?:100|\d{1,2})%(?: (?:100|\d{1,2})%)?$/;
    const frameOf = (post) => (AT.test(post.image_at || '') ? `--ovdb-at:${post.image_at};` : '') + (post.image_fit === 'whole' ? '--ovdb-fit:contain;' : '');
    const vars = (post, extra) => `--ovdb-h:${hueOf(post)};${frameOf(post)}${extra || ''}`;
    // The soft backdrop. A picture on OpenVibe.Media comes 64 px wide: under 1 KB where the cover is 150 KB or more, for something
    // nobody sees sharp (2027-01-01). Shown this large it is soft by itself, and a smaller blur takes the last edges off.
    const bgOf = (u) => {
        const full = safeUrl(u);
        if (!full) return '';
        const small = /^https:\/\/openvibe\.media\/o\/[\w-]+$/.test(full);
        return `--ovdb-bg:${cssUrl(small ? full + '?w=64' : full)};--ovdb-soft:${small ? 'blur(16px)' : 'initial'};`;
    };
    // The post's own picture, crisp (12-12, the owner on a post page: "where's our custom hero BG"; Codex: the index drew
    // title-only art over the published cover): framed under the art on the banner and the head, the card's picture itself.
    const coverOf = (p, cls, eager) => (safeUrl(p.image) ? `<figure class="${cls}"><img src="${esc(safeUrl(p.image))}" alt="" decoding="async"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}></figure>` : '');
    // A title made by hand when the post names a scene and title-hand.js is loaded beside this file (it registers itself the same way in
    // both): a page's <script src="title-hand.js">; in Node require('openvibe-shared/title-hand') once, or openvibe-shared/devblog
    // (devblog-server.js), which loads it first. This file is served to browsers, so it never require()s (browser-bundles.test.js).
    // Without it, or when the scene cannot be drawn, the post gets its lettering.
    const Hand = () => (typeof globalThis !== 'undefined' && globalThis.OVTitleHand) || null;
    // live: only on the post's own page (its head) is it made in front of you, once; a banner or a card shows it finished.
    // A scene that throws on odd words takes the plain treatment: one post's title never fails the whole page or grid.
    const handOf = (post, decorative, crop, live) => {
        const a = post && post.art, H = a && a.scene ? Hand() : null;
        if (!H || typeof H.art !== 'function') return '';
        try { return H.art({ scene: a.scene, words: a.words, title: post.title, image: safeUrl(post.image), label: post.title, decorative, crop, live }) || ''; } catch { return ''; }
    };
    const artOf = (post, kicker, decorative = false, live = false) => handOf(post, decorative, false, live) || titleArt({ title: post.title, style: styleFor(post), hue: hueOf(post), kicker: kicker != null ? kicker : (post.art && post.art.kicker) || '', label: post.title, decorative });

    /** The newest post as the page's banner: art, date, summary, Read more. */
    function hero(post) {
        const p = post || {};
        const u = safeUrl(p.url);
        return `<section class="ovdb ovdb-hero${p.image ? ' has-bg has-cover' : ''}" style="${vars(p, bgOf(p.image))}">
<div class="ovdb-hero-bg" aria-hidden="true"></div>
<div class="ovdb-hero-in">
${u ? `<a class="ovdb-hero-art" href="${esc(u)}" aria-label="${esc(p.title || 'Read the post')}">${artOf(p, null, true)}</a>` : `<div class="ovdb-hero-art">${artOf(p)}</div>`}
<p class="ovdb-hero-meta">${dateChip(p.date, true)}${tag(p.category)}</p>
${p.summary ? `<p class="ovdb-hero-sum">${esc(p.summary)}</p>` : ''}
${u ? `<p class="ovdb-hero-go"><a class="ovdb-btn" href="${esc(u)}">Read more</a></p>` : ''}
${p.image ? (u ? `<a class="ovdb-cover-link" href="${esc(u)}" tabindex="-1" aria-hidden="true">${coverOf(p, 'ovdb-cover', true)}</a>` : coverOf(p, 'ovdb-cover', true)) : ''}
</div>
<svg class="ovdb-edge" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 22 C 120 10, 240 34, 380 20 S 640 6, 780 22 S 1040 36, 1200 16 V40 H0 Z"/></svg>
</section>`;
    }
    /** One post in a grid: art (its picture behind its title art), date and tag, title, summary. */
    function card(post) {
        const p = post || {};
        const u = safeUrl(p.url);
        // With a picture the card shows it (the title is right under it); without one, the title art.
        const hand = handOf(p, true, true);
        const art = hand ? `<span class="ovdb-card-art is-hand" style="${vars(p)}">${hand}</span>` : safeUrl(p.image)
            ? `<span class="ovdb-card-art is-cover" style="${vars(p)}"><img src="${esc(safeUrl(p.image))}" alt="" loading="lazy" decoding="async"></span>`
            : `<span class="ovdb-card-art" style="${vars(p)}">${artOf(p, '')}</span>`;
        return `<li class="ovdb-card" style="${vars(p)}">
${u ? `<a class="ovdb-card-pic" href="${esc(u)}" tabindex="-1" aria-hidden="true">${art}</a>` : `<span class="ovdb-card-pic">${art}</span>`}
<p class="ovdb-card-meta">${dateChip(p.date, false)}${tag(p.category)}</p>
<h3 class="ovdb-card-t">${u ? `<a href="${esc(u)}">${esc(p.title)}</a>` : esc(p.title)}</h3>
${p.summary ? `<p class="ovdb-card-s">${esc(p.summary)}</p>` : ''}
</li>`;
    }
    const grid = (posts) => `<ol class="ovdb ovdb-grid">${(posts || []).map(card).join('')}</ol>`;

    /** A post page's banner: its art big, the summary, date and tag; the post's picture behind it. */
    function postHead(post) {
        const p = post || {};
        return `<header class="ovdb ovdb-head${p.image ? ' has-bg has-cover' : ''}" style="${vars(p, bgOf(p.image))}">
<div class="ovdb-hero-bg" aria-hidden="true"></div>
<div class="ovdb-head-in">
<h1 class="ovdb-head-art">${artOf(p, null, true, true)}<span class="ovdb-sr">${esc(p.title)}</span></h1>
${p.summary ? `<p class="ovdb-hero-sum">${esc(p.summary)}</p>` : ''}
<p class="ovdb-hero-meta">${dateChip(p.date, false)}${tag(p.category)}${authorChip(p.author)}</p>
${coverOf(p, 'ovdb-cover', true)}
</div>
</header>`;
    }
    /** One part of a post: its heading as a tag, its author, its picture behind a panel (dark; the theme's card on a light theme), the body. */
    function section(s, post) {
        const x = s || {};
        const p = post || {};
        const id = x.id ? ` id="${esc(x.id)}"` : '';
        return `<section class="ovdb ovdb-sec${x.image ? ' has-bg' : ''}"${id} style="${vars(x.hue != null ? { art: { hue: x.hue } } : p, bgOf(x.image))}">
<div class="ovdb-sec-bg" aria-hidden="true"></div>
<div class="ovdb-sec-in">
<header class="ovdb-sec-h"><h2 class="ovdb-sec-tag">${esc(x.heading)}</h2>${authorChip(x.author || p.author)}</header>
<div class="ovdb-sec-panel">${x.html || ''}</div>
</div>
</section>`;
    }
    /**
     * A rendered body cut at its section headings: [{ heading, id, html, image }] — the first picture in a part is its
     * picture behind. The level is the body's highest heading level outside folds (h2, or h3 where a site demotes its
     * Markdown under the page's h1); a heading inside a <details> fold never cuts. Text before the first heading is the
     * intro ({ heading: '', ... }).
     */
    function splitSections(html) {
        const src = String(html || '');
        // Where the folds are: a heading inside one stays in its part.
        const folds = [];
        const dre = /<\/?details\b[^>]*>/gi;
        let dm, depth = 0, open = 0;
        while ((dm = dre.exec(src))) {
            if (dm[0][1] !== '/') { if (depth++ === 0) open = dm.index; }
            else if (depth > 0 && --depth === 0) folds.push([open, dm.index + dm[0].length]);
        }
        if (depth > 0) folds.push([open, src.length]);
        const inFold = (i) => folds.some(([a, b]) => i >= a && i < b);
        const heads = (lvl) => [...src.matchAll(new RegExp(`<h${lvl}\\b([^>]*)>([\\s\\S]*?)<\\/h${lvl}>`, 'gi'))].filter((m) => !inFold(m.index));
        let list = heads(2);
        if (!list.length) list = heads(3);
        const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
        const out = [];
        const push = (heading, id, from, to) => {
            const body = src.slice(from, to).trim();
            if (!heading && !body) return;
            const img = /<img\b[^>]*\bsrc="([^"]+)"/i.exec(body);
            out.push({ heading, id, html: body, image: img ? img[1].replace(/&amp;/g, '&') : null });
        };
        let cur = { heading: '', id: '', start: 0 };
        for (const m of list) {
            push(cur.heading, cur.id, cur.start, m.index);
            const idm = /\bid="([^"]+)"/i.exec(m[1]);
            cur = { heading: text(m[2]), id: idm ? idm[1] : '', start: m.index + m[0].length };
        }
        push(cur.heading, cur.id, cur.start, src.length);
        return out;
    }

    const CSS = `
.ovdb{--ovdb-h:220;--ovdb-ink:#eef1f6;--ovdb-dim:#b7bfcc;--ovdb-panel:rgb(8 10 14 / .82);--ovdb-face:'OV Brand','Nunito',system-ui,sans-serif;color:var(--ovdb-ink)}
.ovdb *{box-sizing:border-box}
.ovdb-sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.ovdb-art-svg{display:block;width:100%;height:auto;overflow:visible}
.ovdb-ic{width:14px;height:14px;flex:none}
.ovdb-date{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;background:rgb(0 0 0 / .55);color:#dfe4ec;font:800 12px/1.2 var(--ovdb-face);letter-spacing:.08em;text-transform:uppercase;border-radius:3px}
.ovdb-tag{--ovdb-th:var(--ovdb-h);display:inline-flex;align-items:center;padding:4px 9px;background:hsl(var(--ovdb-th) 78% 26%);color:#fff;font:900 12px/1.2 var(--ovdb-face);letter-spacing:.1em;text-transform:uppercase;border-radius:3px;text-decoration:none}
a.ovdb-tag:hover{background:hsl(var(--ovdb-th) 85% 22%)}
/* A tag's white words stay readable on every hue (12-29, axe on openvibe.blog's home: a yellow tag was 1.6:1): the hue's own
   colour no lighter than OKLCH .5 (.52 on hover), as Read more; without relative colour, a dark shade of the hue. */
@supports (color:oklch(from red l c h)){.ovdb-tag{background:oklch(from hsl(var(--ovdb-th) 78% 46%) min(l,.5) c h)}a.ovdb-tag:hover{background:oklch(from hsl(var(--ovdb-th) 85% 55%) min(l,.52) c h)}}
.ovdb-author{display:inline-flex;align-items:center;gap:8px;color:var(--ovdb-ink);font:800 14px/1.2 var(--ovdb-face);text-decoration:none}
.ovdb-author img,.ovdb-author .ovdb-face{width:28px;height:28px;border-radius:50%;object-fit:cover;flex:none}
.ovdb-author .ovdb-face{display:grid;place-items:center;background:hsl(var(--ovdb-h) 70% 26%);color:#fff;font-size:13px}
.ovdb-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;background:hsl(var(--ovdb-h) 80% 48%);color:#fff;font:900 16px/1 var(--ovdb-face);letter-spacing:.08em;text-transform:uppercase;text-decoration:none;border-radius:3px;box-shadow:0 10px 30px -12px hsl(var(--ovdb-h) 90% 40%);transition:transform .18s cubic-bezier(.2,1.4,.3,1),background-color .15s}
.ovdb-btn:hover{background:hsl(var(--ovdb-h) 85% 56%);transform:translateY(-2px)}
.ovdb-btn:active{transform:scale(.97)}@supports (color:oklch(from red l c h)){.ovdb-btn{background:oklch(from hsl(var(--ovdb-h) 80% 48%) min(l,.5) c h)}.ovdb-btn:hover{background:oklch(from hsl(var(--ovdb-h) 85% 56%) min(l,.52) c h)}}
/* The banner: the post's picture blurred and dimmed behind its art; no picture, a field in its hue. */
.ovdb-hero,.ovdb-head{position:relative;isolation:isolate;overflow:hidden;background:#0d0f13;padding:clamp(40px,8vw,96px) max(16px,env(safe-area-inset-left,0px)) clamp(56px,9vw,110px)}
.ovdb-hero-bg,.ovdb-sec-bg{position:absolute;inset:-40px;z-index:-1;background:radial-gradient(60% 70% at 50% 30%,hsl(var(--ovdb-h) 70% 28% / .55),transparent 70%),radial-gradient(40% 50% at 15% 80%,hsl(calc(var(--ovdb-h) + 40) 70% 25% / .45),transparent 70%),repeating-linear-gradient(135deg,rgb(255 255 255 / .025) 0 2px,transparent 2px 14px),#0d0f13}
.has-bg>.ovdb-hero-bg,.has-bg>.ovdb-sec-bg{background:linear-gradient(rgb(10 12 16 / .5),rgb(10 12 16 / .82)),radial-gradient(60% 70% at 50% 30%,hsl(var(--ovdb-h) 70% 30% / .35),transparent 70%),var(--ovdb-bg) center/cover no-repeat;filter:var(--ovdb-soft,blur(14px)) saturate(1.2)}
.ovdb-hero-in,.ovdb-head-in{max-width:980px;margin:0 auto;display:grid;justify-items:center;gap:22px;text-align:center}
.ovdb-hero-art,.ovdb-head-art{display:block;width:min(100%,860px);margin:0;filter:drop-shadow(0 24px 40px rgb(0 0 0 / .55))}
.ovdb-head-art{font-size:inherit}
.ovdb-hero-meta{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:10px;margin:0}
.ovdb-hero-sum{max-width:660px;margin:0;color:var(--ovdb-dim);font-size:clamp(16px,2.2vw,18px);line-height:1.6;text-wrap:balance}
.ovdb-hero-go{margin:4px 0 0}
.ovdb-edge{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:34px;fill:var(--ovdb-floor,var(--bg-primary,#15171c))}
/* Cards: the picture with the title art over it, the date and tag, the title in the brand face. */
.ovdb-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:clamp(18px,3vw,32px)}
.ovdb-card{min-width:0;display:grid;gap:10px;align-content:start}
.ovdb-card-pic{display:block;border-radius:6px;overflow:hidden;box-shadow:0 14px 34px -18px rgb(0 0 0 / .8);outline-offset:3px}
.ovdb-card-art{position:relative;isolation:isolate;display:grid;place-items:center;aspect-ratio:16/9;padding:7% 8%;background:radial-gradient(70% 80% at 50% 40%,hsl(var(--ovdb-h) 65% 26%),#0c0e12 75%);transition:transform .5s cubic-bezier(.2,.8,.2,1)}
.ovdb-card-art.has-bg{background:#0c0e12}
.ovdb-card-art.has-bg::before{content:'';position:absolute;inset:-14px;z-index:-1;background:linear-gradient(rgb(8 10 14 / .3),rgb(8 10 14 / .7)),radial-gradient(70% 80% at 50% 45%,hsl(var(--ovdb-h) 70% 30% / .45),transparent 75%),var(--ovdb-bg) center/cover no-repeat;filter:blur(4px) saturate(1.2)}
.ovdb-card-art .ovdb-art-svg{max-height:100%;filter:drop-shadow(0 10px 18px rgb(0 0 0 / .6))}
.ovdb-card:hover .ovdb-card-art{transform:scale(1.045)}
.has-cover>.ovdb-hero-bg{background:linear-gradient(rgb(10 12 16 / .28),rgb(10 12 16 / .7)),var(--ovdb-bg) center/cover no-repeat;filter:var(--ovdb-soft,blur(26px)) saturate(1.35)}
.ovdb-cover{display:block;width:min(100%,920px);aspect-ratio:16/9;margin:4px auto 0;border-radius:14px;overflow:hidden;background:#0c0e12;box-shadow:0 30px 60px -24px rgb(0 0 0 / .8),0 0 0 1px rgb(255 255 255 / .09);animation:ovdb-in .8s .08s cubic-bezier(.2,.8,.2,1) both}
.ovdb-cover img{display:block;width:100%;height:100%;object-fit:var(--ovdb-fit,cover);object-position:var(--ovdb-at,50% 50%)}
.ovdb-cover-link{display:block;width:100%;border-radius:14px;outline-offset:4px}
.has-cover .ovdb-head-art,.has-cover .ovdb-hero-art{width:min(100%,700px)}
.ovdb-card-art.is-cover{padding:0;background:#0c0e12}
.ovth{display:block;width:100%;height:auto;overflow:visible}
.ovdb-hero-art:has(.ovth),.ovdb-head-art:has(.ovth){width:min(100%,560px);filter:none}
.ovdb-card-art.is-hand{padding:12px 14px 0;background:radial-gradient(70% 60% at 55% 12%,hsl(var(--ovdb-h) 60% 20%),transparent),repeating-linear-gradient(-45deg,#0d0d10 0 14px,#111116 14px 16px)}
.ovdb-card-art.is-hand .ovth{height:100%;overflow:hidden}
.ovdb-grid:has(.is-hand) .ovdb-card-art{aspect-ratio:4/3}
.ovdb-card-art.is-cover img{display:block;width:100%;height:100%;object-fit:var(--ovdb-fit,cover);object-position:var(--ovdb-at,50% 50%)}
.ovdb-card-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0 0}
.ovdb-card-t{margin:0;color:var(--text-primary,var(--ovdb-ink));font:900 clamp(20px,2.4vw,26px)/1.15 var(--ovdb-face);letter-spacing:.01em;text-transform:uppercase;text-wrap:balance}
.ovdb-card-t a{color:inherit;text-decoration:none}
.ovdb-card-t a:hover{color:hsl(var(--ovdb-h) 85% 72%)}
.ovdb-card-s{margin:0;color:var(--text-secondary,var(--ovdb-dim));font-size:15px;line-height:1.6;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
/* A post's parts: the heading as a tag on the panel's corner, the author opposite, the picture behind. */
.ovdb-sec{position:relative;isolation:isolate;overflow:hidden;padding:clamp(28px,5vw,56px) max(16px,env(safe-area-inset-left,0px));border-top:1px solid rgb(255 255 255 / .08);background:#0d0f13}
.ovdb-sec-in{max-width:960px;margin:0 auto}
.ovdb-sec-h{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px 16px}
.ovdb-sec-tag{margin:0;padding:12px 18px 10px;background:hsl(var(--ovdb-h) 80% 46%);color:#141414;font:900 clamp(22px,3.6vw,34px)/1 var(--ovdb-face);letter-spacing:.02em;text-transform:uppercase;box-shadow:0 12px 26px -14px rgb(0 0 0 / .8)}
.ovdb-sec-h .ovdb-author{margin:0 4px 8px auto}
.ovdb-sec-panel{background:var(--ovdb-panel);padding:clamp(18px,3.4vw,32px);box-shadow:0 30px 60px -30px rgb(0 0 0 / .9);color:#d9dee6;font-size:16px;line-height:1.7;-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px)}
.ovdb-sec-panel>:first-child{margin-top:0}
.ovdb-sec-panel>:last-child{margin-bottom:0}
.ovdb-sec-panel a{color:hsl(var(--ovdb-h) 90% 74%)}
.ovdb-sec-panel img,.ovdb-sec-panel video{display:block;max-width:100%;height:auto;border-radius:6px;border:1px solid rgb(255 255 255 / .12);margin:18px auto}
.ovdb-sec-panel h3{font:900 20px/1.2 var(--ovdb-face);text-transform:uppercase;letter-spacing:.02em;color:#fff}
.ovdb-sec-panel code{background:rgb(255 255 255 / .08);padding:1px 5px;border-radius:4px}
.ovdb-sec-panel details{background:rgb(255 255 255 / .04);padding:10px 14px;border-radius:6px}
/* A light theme (plan 133, UI note #2628): the parts take the theme's floor, card and ink; the hue stays in the tag and a faint tint. */
html[data-theme-mode=light] .ovdb-sec{--ovdb-ink:var(--text-primary);--ovdb-dim:var(--text-secondary);background:var(--bg-secondary);border-top-color:var(--border)}
html[data-theme-mode=light] .ovdb-sec>.ovdb-sec-bg{filter:none;background:radial-gradient(60% 70% at 50% 30%,hsl(var(--ovdb-h) 70% 50% / .12),transparent 70%),var(--bg-secondary)}
html[data-theme-mode=light] .has-bg>.ovdb-sec-bg{filter:var(--ovdb-soft,blur(14px));background:linear-gradient(color-mix(in srgb,var(--bg-secondary) 62%,transparent),color-mix(in srgb,var(--bg-secondary) 88%,transparent)),var(--ovdb-bg) center/cover}
html[data-theme-mode=light] .ovdb-sec-panel{background:var(--bg-card);color:var(--text-primary);border:1px solid var(--border);box-shadow:var(--shadow-lg)}
html[data-theme-mode=light] .ovdb-sec-panel a{color:var(--accent-strong,var(--accent-dark))}
html[data-theme-mode=light] .ovdb-sec-panel :is(h3,blockquote){color:var(--text-primary)}
html[data-theme-mode=light] .ovdb-sec-panel :is(img,video,th,td){border-color:var(--border)}
html[data-theme-mode=light] .ovdb-sec-panel :is(code,details,blockquote){background:var(--bg-tertiary)}
html[data-theme-mode=light] .ovdb-sec-panel blockquote strong:only-child{color:var(--text-primary)}
/* Motion: the art arrives once; Calm shortens, Off stops. */
@keyframes ovdb-in{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
.ovdb-hero-art,.ovdb-head-art{animation:ovdb-in .7s cubic-bezier(.2,.8,.2,1) both}
html[data-ov-motion=reduced] .ovdb-hero-art,html[data-ov-motion=reduced] .ovdb-head-art,html[data-ov-motion=reduced] .ovdb-cover{animation-duration:.25s}
html[data-ov-motion=off] .ovdb *{animation:none!important;transition:none!important}
/* A title made by hand comes alive on its post's own page (title-hand.js live, 12-23), once, within 1.6 s: the pen writes
   stroke by stroke (stroke-dashoffset), cut-outs land with a small turn, tape sticks, the red pen last. Only transform,
   opacity and stroke-dashoffset move; a moving copy has no filter and gives way to the still one (ovth-sw) when done.
   It plays under Calm too (it ends; only Off stops motion, motion-setting.test.js); Off shows it still, and without
   this CSS it is finished. */
.ovth-live .ovth-w{stroke-dasharray:1 1.2;animation:ovth-write var(--l) var(--t) cubic-bezier(.5,.1,.5,.9) backwards}
.ovth-live .ovth-mv{animation:ovth-held 0s var(--t) backwards}
.ovth-live .ovth-sw{animation:ovth-hide 0s var(--t) backwards}
.ovth-live .ovth-in{transform-box:fill-box;transform-origin:50% 50%;animation:ovth-land var(--l) var(--t) cubic-bezier(.2,.9,.3,1.2) backwards}
.ovth-live .ovth-tp{animation-name:ovth-stick}
@keyframes ovth-write{from{stroke-dashoffset:1.1}to{stroke-dashoffset:0}}
@keyframes ovth-held{from,to{opacity:1}}
@keyframes ovth-hide{from,to{opacity:0}}
@keyframes ovth-land{from{opacity:0;transform:translateY(-14px) rotate(var(--r)) scale(1.2)}45%{opacity:1}}
@keyframes ovth-stick{from{opacity:0;transform:rotate(var(--r)) scale(1.3)}60%{opacity:.9}}
html[data-ov-motion=off] .ovth-live *{animation:none!important}
@media (max-width:600px){.ovdb-sec-h .ovdb-author{margin:0 0 6px}.ovdb-sec-tag{padding:10px 14px 8px}}
`;
    return { titleArt, hero, card, grid, postHead, section, splitSections, styleFor, hueFor, lines, STYLES, CSS, esc, dateParts };
}));
