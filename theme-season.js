'use strict';
/**
 * openvibe-shared/theme-season — the look a visitor with no theme of their own gets today, as the first stylesheet a page
 * blocks on (12-29: Live, Network and Tools painted the default blue and turned teal a second later, because only the
 * deferred theme-loader.js knew the season). serve.js answers /shared/theme-season.css with it; shell.js links it.
 *
 *   serve.url('theme-season.css')   → /shared/theme-season.css?v=<hash of today's answer>
 *
 * The answer is the season's dark half on its days (builtin-themes.js SEASONS, the table theme-loader.js is built from),
 * else the default theme, on html:root: above a site's own :root (0,1,1 over 0,1,0), below the inline style
 * theme-loader.js and theme-first.js write. Only the dark half: with no display setting the scheme is manual and the
 * default and season themes are dark; Light and Auto are display settings, which theme-first.js carries. The day is the
 * server's: on the night a season turns, a visitor far from it gets theme-loader.js's correction, as before.
 */
const { BUILTIN_THEMES, DEFAULT_VARS, seasonOn } = require('./builtin-themes');
const { hashAsset } = require('./assets');

const NAME = 'theme-season.css';
const byId = new Map(BUILTIN_THEMES.map((t) => [t.id, t]));

/** The theme a visitor with no theme of their own gets on `date`: the season's dark half, else the default. */
function themeOn(date = new Date()) {
    const s = seasonOn(date);
    return s && byId.has(s.theme) ? s.theme : 'vibe';
}

const bodies = new Map();
/** The stylesheet for `date`: every token of that theme, its canvas and its color-scheme. */
function css(date = new Date()) {
    const id = themeOn(date);
    if (!bodies.has(id)) {
        const vars = { ...DEFAULT_VARS, ...byId.get(id).variables };
        const decls = Object.entries(vars).filter(([k, v]) => k.startsWith('--') && v != null && String(v).trim() !== '').map(([k, v]) => `${k}:${String(v).trim()}`);
        const mode = vars['--color-scheme'] === 'light' || vars['--color-scheme'] === 'dark' ? `;color-scheme:${vars['--color-scheme']}` : '';
        bodies.set(id, `/* openvibe-shared/theme-season.css: ${id} */\nhtml:root{${decls.join(';')}${mode};background-color:var(--bg-primary);color:var(--text-primary)}\n`);
    }
    return bodies.get(id);
}

/** Milliseconds from `date` until the answer changes: the local midnight after the season's last day (or before its first). */
function untilChange(date = new Date()) {
    const now = themeOn(date);
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    for (let i = 0; i < 400 && themeOn(d) === now; i++) d.setDate(d.getDate() + 1);
    return Math.max(1000, d.getTime() - date.getTime());
}

/** Cache-Control: the current hash lives until the answer changes, never past it; any other address five minutes at most. */
function cacheControl(date = new Date(), hashed = false) {
    const secs = Math.floor(untilChange(date) / 1000);
    return `public, max-age=${hashed ? Math.min(secs, 31536000) : Math.min(secs, 300)}`;
}

const hash = (date) => hashAsset(css(date));

module.exports = { NAME, themeOn, css, hash, untilChange, cacheControl };
