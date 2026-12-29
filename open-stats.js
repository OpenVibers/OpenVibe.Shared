'use strict';
/**
 * Open numbers on every OpenVibe site (12-13, the owner: openvibe.network/stats beside openvibe.report/stats "should these
 * not just be unified?", then "keep the .network one, just make them use the same data source … maybe even have each site
 * have its own that's all pulling from the same data resource"). One renderer, one source: OpenVibe.Network's
 * GET /api/v1/stats (page views, people, streams, OpenCoins, each service's speed; counts only), held five minutes here.
 * Network, Report and every site that mounts legal.PATHS answer /stats with it (legal.js hands /stats here).
 *
 *   load(days, { fetchImpl, apiBase })  → Network's answer for 7, 30 or 90 days (30 for anything else), or null
 *   article(data, days, { base })       → the page's <main> (a site that wraps its own layout)
 *   page(data, days, site)              → a complete page: Shared's head, navbar and footer, readable without script.
 *                                         site: { id, service, name, host, canonical? }; the canonical is Report's page
 *                                         unless the site names its own (Network and Report do).
 *   handler(site)                       → Express handler for /stats
 * Ported from OpenVibe.Network server/stats/open.js (the charts are server-drawn SVG, crisp, with their numbers in text).
 */
const esc = require('./seo').esc;
const icons = require('./ov-icons');

const API = 'https://openvibe.network';
const REPORT = 'https://openvibe.report/stats';
const WINDOWS = [7, 30, 90];
const TTL_MS = 5 * 60 * 1000;
const windowOf = (q) => { const d = parseInt(q, 10); return WINDOWS.includes(d) ? d : 30; };
const fmt = (n) => {
    if (n == null || !Number.isFinite(Number(n))) return '—';
    const v = Number(n), a = Math.abs(v);
    if (a >= 1e9) return `${(v / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, '')}B`;
    if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (a >= 1e5) return `${Math.round(v / 1e3)}k`;
    return Math.round(v).toLocaleString('en-US');
};
const exact = (n) => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-US'));
/** Change against the window before, as a percentage, or null when there is nothing to compare with. */
const change = (now, before) => (before > 0 && now != null ? Math.round(((now - before) / before) * 100) : null);

const UTC_DAY_MS = 86_400_000;
const PACE_FROM = UTC_DAY_MS / 4;
const utcDay = (ms) => Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
const dateKey = (day) => {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    return utcDay(Date.parse(day + 'T00:00:00Z')) === day ? day : null;
};
const valueOf = (n) => {
    if (typeof n !== 'number' && (typeof n !== 'string' || !n.trim())) return null;
    const v = Number(n);
    return Number.isFinite(v) && v >= 0 ? v : null;
};
const paper = (points) => Array.isArray(points) ? points.filter(Boolean) : [];

// The day must still be current at render time, but divide by the portion
// covered by the data snapshot, not the reader's later clock. Never invent
// dates for undated points, or a pace for an unproven / pre-quarter bucket.
function chartPlot(rows, { generatedAt, now = Date.now() } = {}) {
    const renderMs = new Date(now).getTime(), today = utcDay(renderMs);
    const snapshotMs = typeof generatedAt === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(generatedAt) ? Date.parse(generatedAt) : NaN;
    const elapsed = today && utcDay(snapshotMs) === today && snapshotMs <= renderMs
        ? snapshotMs - Date.parse(today + 'T00:00:00Z') : 0;
    return rows.map((row, i) => {
        const actual = valueOf(row.n), day = dateKey(row.day);
        if (actual == null || (day && today && day > today)) return null;
        const current = day != null && day === today;
        if (current && (i !== rows.length - 1 || elapsed < PACE_FROM)) return null;
        const plotted = current ? actual / (elapsed / UTC_DAY_MS) : actual;
        return Number.isFinite(plotted) ? { i, day, actual, plotted, current } : null;
    });
}
const pointLabel = (p) => `Today so far: ${exact(p.actual)}; on pace for ${exact(p.plotted)}`;
const coord = (n) => n.toFixed(1);

function sparkline(points, { w = 120, h = 32, generatedAt, now = Date.now() } = {}) {
    const rows = paper(points), plot = chartPlot(rows, { generatedAt, now });
    const today = plot.at(-1)?.current ? plot.at(-1) : null;
    const highest = Math.max(1, ...plot.map((p) => p?.plotted ?? 0));
    if ((!today && !plot.some((p) => p?.actual > 0)) || !plot.length) return '<span class="ovst-spark ovst-spark--empty" aria-hidden="true"></span>';
    const x = (p) => coord(rows.length > 1 ? 3 + (p.i / (rows.length - 1)) * (w - 6) : w / 2);
    const y = (p) => coord(h - 3 - (p.plotted / highest) * (h - 6));
    const xy = (p) => `${x(p)},${y(p)}`;
    const runs = [];
    let run = [];
    for (const p of plot) {
        if (p && !p.current) run.push(p);
        else if (run.length) { runs.push(run); run = []; }
    }
    if (run.length) runs.push(run);
    const history = runs.map((r) => r.length === 1
        ? `<circle class="ovst-spark-single" cx="${x(r[0])}" cy="${y(r[0])}" r="2"/>`
        : `<path class="ovst-spark-area" d="M${x(r[0])},${h} L${r.map(xy).join(' L')} L${x(r.at(-1))},${h} Z"/><polyline points="${r.map(xy).join(' ')}"/>`).join('');
    const before = plot.at(-2);
    const label = today ? esc(pointLabel(today)) : '';
    const next = today ? `<g class="ovst-spark-pace" data-day="${today.day}"><title>${label}</title>${before && !before.current
        ? `<line x1="${x(before)}" y1="${y(before)}" x2="${x(today)}" y2="${y(today)}"/>` : ''}<circle cx="${x(today)}" cy="${y(today)}" r="2.8"/></g>` : '';
    return `<svg class="ovst-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" ${today ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${history}${next}</svg>`;
}

function bars(points, label, unit = '', { generatedAt, now = Date.now() } = {}) {
    const rows = paper(points);
    if (!rows.length) return '';
    const plot = chartPlot(rows, { generatedAt, now });
    const W = 720, H = 180, gap = rows.length > 40 ? 1 : 2, bw = W / rows.length - gap, floor = H - 16;
    const max = Math.max(1, ...plot.map((p) => p?.plotted ?? 0));
    const total = rows.reduce((sum, p) => sum + (valueOf(p.n) ?? 0), 0);
    const best = rows.reduce((a, p) => valueOf(p.n) != null && (!a || Number(p.n) > Number(a.n)) ? p : a, null);
    const rects = plot.map((p) => {
        if (!p) return '';
        const x = p.i * (bw + gap);
        const box = (n) => {
            const h = Math.max(n > 0 ? 2 : 0, (n / max) * (H - 24));
            return `x="${coord(x)}" y="${coord(floor - h)}" width="${coord(Math.max(1, bw))}" height="${coord(h)}" rx="${coord(Math.max(0, Math.min(3, bw / 2)))}"`;
        };
        if (!p.current) return `<rect data-day="${esc(rows[p.i].day || '')}" ${box(p.actual)}><title>${esc(rows[p.i].day || '')}: ${exact(p.actual)}${esc(unit)}</title></rect>`;
        const outline = p.plotted > 0 ? `<rect class="ovst-bar-pace" ${box(p.plotted)}/>`
            : `<line class="ovst-bar-pace" x1="${coord(x)}" x2="${coord(x + Math.max(1, bw))}" y1="${floor}" y2="${floor}"/>`;
        return `<g class="ovst-bar-current" data-day="${p.day}"><title>${esc(pointLabel(p))}${esc(unit)}</title><rect class="ovst-bar-actual" ${box(p.actual)}/>${outline}</g>`;
    }).join('');
    const first = rows[0].day, last = rows.at(-1).day;
    const busiest = best ? `busiest ${best.day}: ${exact(best.n)}` : '';
    const current = plot.at(-1)?.current ? plot.at(-1) : null;
    const summary = `${label}, ${first} to ${last}: ${exact(total)} in all${busiest ? ', ' + busiest : ''}${current ? '; ' + pointLabel(current) : ''}`;
    // The chart can omit or estimate a partial point, but the dates, totals, and table use reported actuals.
    return `<figure class="ovst-chart">${rects ? `<svg viewBox="0 0 ${W} ${H - 16}" preserveAspectRatio="none" role="img" aria-label="${esc(summary)}">${rects}</svg>` : ''}<div class="ovst-axis"><span>${esc(first)}</span><span>${esc(busiest)}</span><span>${esc(last)}</span></div>
<details class="ovst-table"><summary>Every day</summary><table><thead><tr><th>Day</th><th>${esc(label)}</th></tr></thead><tbody>${rows.slice().reverse().map((p) => `<tr><td>${esc(p.day)}</td><td>${exact(p.n)}</td></tr>`).join('')}</tbody></table></details></figure>`;
}
/** A site's mark, drawn on the server and styled by the inlined icon CSS: complete on the first paint, no spinning ring. */
// data-icon and data-ovi name it: the page's icon script re-draws every .ov-icon by its data-icon, and one without a
// name became the OpenVibe "V" on every site (the owner's /stats shot, 11-15).
const mark = (name, size, cls) => `<span class="ov-icon ${cls}" data-icon="${esc(name)}" data-ovi="${esc(name)}" data-fx="none" style="--ovi-size:${size}px">${icons.svg(name, size)}</span>`;
// A change of 1,000 % or more reads as a multiple ("▲ 109×", not "▲ 10773%": the owner's shot of /stats, 11-15).
const pillWords = (pct) => (pct >= 1000 ? `${Math.round(pct / 100 + 1)}×` : `${Math.abs(pct)}%`);
const pill = (pct, days) => (pct == null ? '' : `<span class="ovst-pill ${pct > 0 ? 'is-up' : pct < 0 ? 'is-down' : 'is-flat'}" title="${pct >= 1000 ? `${Math.round(pct / 100 + 1)} times the ${days} days before` : `Against the ${days} days before`}">${pct > 0 ? '▲' : pct < 0 ? '▼' : '–'} ${pillWords(pct)}</span>`);
const tile = (label, value, sub, extra = '') => `<div class="ovst-tile"><span class="ovst-tile-l">${esc(label)}</span><b class="ovst-tile-v">${value}</b>${sub ? `<span class="ovst-tile-s">${sub}</span>` : ''}${extra}</div>`;


// ── Network's answer, held five minutes per window; a stale one is served while it refreshes ──
const held = new Map();
const refreshing = new Map();
// Tests never reach production: under NODE_ENV=test with no apiBase or fetchImpl given, the address answers nothing.
const defaultApi = () => (process.env.NODE_ENV === 'test' ? 'http://127.0.0.1:9' : API);
async function fetchStats(days, { fetchImpl = globalThis.fetch, apiBase = defaultApi() } = {}) {
    const r = await fetchImpl(`${apiBase}/api/v1/stats?days=${days}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const d = await r.json();
    return d && typeof d === 'object' ? d : null;
}
async function load(days, opts = {}) {
    const w = windowOf(days);
    const hit = held.get(w);
    const fresh = hit && Date.now() - hit.at < TTL_MS;
    if (fresh) return hit.data;
    if (!refreshing.has(w)) {
        refreshing.set(w, fetchStats(w, opts).then((data) => { if (data) held.set(w, { at: Date.now(), data }); return data; })
            .catch(() => null).finally(() => refreshing.delete(w)));
    }
    if (hit) return hit.data;   // stale while it refreshes
    return (await refreshing.get(w)) || null;
}

/** The page's <main>: every number, its charts and how they are counted. base: where this site's /stats is ('' here). */
function article(data, days, { base = '', now = Date.now() } = {}) {
    const d = data || { totals: {}, sites: [] };
    const T = d.totals || {};
    const chart = { generatedAt: d.generated_at, now };
    const tabs = WINDOWS.map((w) => `<a href="${base}/stats${w === 30 ? '' : `?days=${w}`}"${w === days ? ' aria-current="page"' : ''}>${w} days</a>`).join('');
    const siteRows = (d.sites || []).map((s) => {
        const t = s.traffic_24h;
        return `<li class="ovst-site">
<a class="ovst-site-head" href="${esc(s.url)}">${mark(s.icon, 34, 'ovst-site-icon')}<span class="ovst-site-name"><b><span class="ovst-pre">OpenVibe.</span>${esc(s.short || s.name)}</b><small>${esc(s.host)}</small></span></a>
<div class="ovst-site-main"><span class="ovst-site-n">${fmt(s.pageviews)}</span><span class="ovst-site-l">page views</span>${pill(s.change_pct, days)}</div>
${s.daily ? sparkline(s.daily, chart) : '<span class="ovst-site-own">counts its own visits</span>'}
<dl class="ovst-site-meta">${s.unique_visitors != null ? `<div><dt>Visitors</dt><dd>${fmt(s.unique_visitors)}</dd></div>` : ''}${t ? `<div><dt>Requests, 24 h</dt><dd>${fmt(t.requests)}</dd></div><div><dt>Fast (p95)</dt><dd>${t.p95_ms != null ? `${exact(t.p95_ms)} ms` : '—'}</dd></div><div><dt>Errors</dt><dd>${t.requests ? `${((t.server_errors / t.requests) * 100).toFixed(t.server_errors && t.server_errors / t.requests < 0.001 ? 2 : 1)}%` : '—'}</dd></div>` : ''}</dl>
</li>`;
    }).join('');
    const L = d.live;
    const liveTiles = L ? [
        ['Live now', fmt(L.live_now)], ['Watching', fmt(L.watching)], ['Streamers', fmt(L.streamers)], ['Streams', fmt(L.streams)],
        ['Chatted, 7 days', fmt(L.chatted_7d)], ['Messages', fmt(L.messages)], ['Visitors', fmt(L.visitors)], ['Hours watched', fmt(L.hours_watched)],
        ['Recordings', fmt(L.vods)], ['Clips', fmt(L.clips)], ['Hours archived', fmt(L.hours_archived)], ['AI moments', fmt(L.ai_moments)],
    ].map(([l, v]) => `<div class="ovst-mini"><b>${v}</b><span>${esc(l)}</span></div>`).join('') : '';
    const C = d.coins;
    const A = d.accounts;
    const busy = (d.busiest_pages_24h || []).map((r) => `<tr><td><code>${esc(r.route)}</code></td><td>${esc(r.service)}</td><td>${exact(r.requests)}</td></tr>`).join('');

    return `<main class="ovst" id="main">
<header class="ovst-head">
<p class="ovst-kicker">Open numbers</p>
<h1>Every OpenVibe site's numbers</h1>
<p class="ovst-lede">Public for everyone: page views, people, streams, OpenCoins and how fast each service answers. Counts only, never about a person. Updated every five minutes${d.generated_at ? ` · <time datetime="${esc(d.generated_at)}" data-ov-time="day">${esc(d.generated_at.slice(0, 16).replace('T', ' '))} UTC</time>` : ''}.</p>
<nav class="ovst-tabs" aria-label="Time range">${tabs}</nav>
<p class="ovst-data"><a href="${API}/api/v1/stats?days=${days}">JSON</a> · <a href="${API}/api/v1/stats/pageviews.csv?days=${days}">CSV</a> · <a href="${API}/status">Service status</a></p>
</header>
${data ? '' : '<p class="ovst-lede">The numbers are being gathered. Try again in a minute.</p>'}
<section class="ovst-tiles" aria-label="Across the network">
${tile(`Page views, ${days} days`, fmt(T.pageviews), pill(T.change_pct, days), sparkline(d.pageviews_daily, { ...chart, w: 160, h: 36 }))}
${tile('Accounts', fmt(T.accounts), A ? `+${exact(A.new)} in ${days} days ${pill(change(A.new, A.prev), days)}` : '')}
${L ? tile('Live right now', fmt(L.live_now), `${fmt(L.watching)} watching`) : ''}
${C ? tile('OpenCoins earned', fmt(C.earned), `+${fmt(C.earned_window)} in ${days} days ${pill(change(C.earned_window, C.earned_prev), days)}`) : ''}
${T.services ? tile('Services up', `${exact(T.services.up)}<small> of ${exact(T.services.checked)}</small>`, '<a href="${API}/status">Status</a>') : ''}
${T.requests_24h != null ? tile('Requests, 24 h', fmt(T.requests_24h), `${exact(T.sites_open)} sites`) : ''}
</section>
${d.pageviews_daily ? `<section class="ovst-sec" aria-labelledby="h-pv"><h2 id="h-pv">Page views a day</h2><p class="ovst-fine">Every site with the shared navbar. OpenVibe.Live counts its own visits and is in the totals above, not in these bars.</p>${bars(d.pageviews_daily, 'Page views', '', chart)}</section>` : ''}
<section class="ovst-sec" aria-labelledby="h-sites"><h2 id="h-sites">Every site</h2><p class="ovst-fine">Most visited first, over the last ${days} days. Requests, speed (95% of answers were at least this fast) and server errors are over the last 24 hours.</p>
<ul class="ovst-sites">${siteRows}</ul></section>
${L ? `<section class="ovst-sec" aria-labelledby="h-live"><h2 id="h-live">${mark('live', 28, 'ovst-h-icon')}OpenVibe.Live</h2><div class="ovst-minis">${liveTiles}</div><p class="ovst-fine"><a href="https://openvibe.live/">openvibe.live</a> has these over time on its home page: tap any number there.</p></section>` : ''}
${A ? `<section class="ovst-sec" aria-labelledby="h-acc"><h2 id="h-acc">New accounts a day</h2>${bars(A.daily, 'New accounts', '', chart)}</section>` : ''}
${C ? `<section class="ovst-sec" aria-labelledby="h-coins"><h2 id="h-coins">OpenCoins</h2><p class="ovst-fine">The coin people earn across every OpenVibe site, for watching, chatting and using the tools.</p><div class="ovst-minis">${[['Earned', fmt(C.earned)], ['Spent', fmt(C.spent)], ['Wallets holding coins', fmt(C.holders)], ['Transactions', fmt(C.transactions)]].map(([l, v]) => `<div class="ovst-mini"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>${bars(C.daily, 'OpenCoins earned', '', chart)}</section>` : ''}
${busy ? `<section class="ovst-sec" aria-labelledby="h-busy"><h2 id="h-busy">Busiest routes, 24 hours</h2><p class="ovst-fine">Pages and API routes, by their template (never a real address), with plumbing left out.</p><div class="ovst-scroll"><table class="ovst-busy"><thead><tr><th>Route</th><th>Service</th><th>Requests</th></tr></thead><tbody>${busy}</tbody></table></div></section>` : ''}
<section class="ovst-sec ovst-how" aria-labelledby="h-how"><h2 id="h-how">How these are counted</h2><p class="ovst-fine">${esc(d.note || '')} Accounts leave out anons and banned accounts. Nothing here names or follows anyone. Reuse anything: <a href="${API}/api/v1/stats?days=${days}"><code>/api/v1/stats</code></a> answers the same numbers as JSON, open to every site and agent.</p></section>
</main>`;
}

const CSS = `
.ovst{--up:#22c55e;--down:#f87171;--bg-card:var(--bg-secondary,#0f1729);--border:var(--border-color,var(--border,#1f2d47))}.ovst{max-width:1180px;margin:0 auto;padding:28px 20px 56px}
.ovst-head{margin-bottom:22px}
.ovst-kicker{margin:0 0 6px;font-size:.78rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
.ovst h1{margin:0 0 8px;font-size:clamp(1.6rem,4vw,2.3rem);letter-spacing:-.02em}
.ovst-lede{margin:0 0 14px;max-width:760px;color:var(--text-secondary);line-height:1.55}
.ovst-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:999px;background:var(--bg-secondary);border:1px solid var(--border)}
.ovst-tabs a{padding:7px 14px;border-radius:999px;color:var(--text-secondary);text-decoration:none;font-size:.86rem;font-weight:700}
.ovst-tabs a[aria-current]{background:var(--accent-strong,var(--accent));color:var(--on-accent-strong,#fff)}
.ovst-data{margin:12px 0 0;font-size:.84rem;color:var(--text-muted)}
.ovst-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:22px 0 8px}
.ovst-tile{position:relative;display:flex;flex-direction:column;gap:4px;padding:16px 16px 14px;border-radius:16px;background:linear-gradient(160deg,color-mix(in srgb,var(--accent) 10%,transparent),transparent 70%),var(--bg-card);border:1px solid var(--border);min-height:112px}
.ovst-tile-l{font-size:.76rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted)}
.ovst-tile-v{font-size:1.9rem;font-weight:850;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ovst-tile-v small{font-size:.9rem;color:var(--text-muted);font-weight:700}
.ovst-tile-s{font-size:.82rem;color:var(--text-secondary);display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.ovst-tile .ovst-spark{position:absolute;right:12px;bottom:12px;width:44%;height:34px;opacity:.9}
.ovst-pill{display:inline-flex;align-items:center;gap:3px;padding:1px 8px;border-radius:999px;font-size:.74rem;font-weight:800;white-space:nowrap}
.ovst-pill.is-up{color:var(--up);background:color-mix(in srgb,var(--up) 14%,transparent)}
.ovst-pill.is-down{color:var(--down);background:color-mix(in srgb,var(--down) 14%,transparent)}
.ovst-pill.is-flat{color:var(--text-muted);background:color-mix(in srgb,var(--text-muted) 14%,transparent)}
.ovst-spark{display:block;width:100%;height:32px;color:var(--accent);overflow:visible}
.ovst-spark polyline{fill:none;stroke:currentColor;stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.ovst-spark-area{fill:currentColor;opacity:.14}
.ovst-spark-single{fill:currentColor}
.ovst-spark-pace line,.ovst-spark-pace circle{stroke:currentColor;stroke-width:2;vector-effect:non-scaling-stroke}
.ovst-spark-pace line{stroke-dasharray:4 3}
.ovst-spark-pace circle{fill:none;stroke-dasharray:2 1}
.ovst-spark--empty{display:block;height:32px;border-bottom:1px dashed var(--border)}
.ovst-sec{margin-top:34px}
.ovst-sec h2{display:flex;align-items:center;gap:10px;margin:0 0 6px;font-size:1.25rem}
.ovst-h-icon{display:inline-flex}
.ovst-fine{margin:0 0 14px;font-size:.86rem;color:var(--text-muted);line-height:1.5;max-width:820px}
.ovst-sites{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
.ovst-site{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:16px;background:var(--bg-card);border:1px solid var(--border)}
.ovst-site-head{display:flex;align-items:center;gap:10px;color:inherit;text-decoration:none;min-width:0}
.ovst-site-head:hover b{text-decoration:underline}
.ovst-site-icon{flex:none;display:inline-flex}
.ovst-site-name{display:flex;flex-direction:column;min-width:0}
.ovst-site-name b{font-size:.98rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovst-site-name small{font-size:.78rem;color:var(--text-muted)}
.ovst-site-main{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.ovst-site-n{font-size:1.45rem;font-weight:850;font-variant-numeric:tabular-nums}
.ovst-site-l{font-size:.8rem;color:var(--text-muted)}
.ovst-site-own{font-size:.78rem;color:var(--text-muted);height:32px;display:flex;align-items:center}
.ovst-site-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(58px,1fr));gap:8px;margin:0;padding-top:10px;border-top:1px solid var(--border)}
.ovst-site-meta div{min-width:0}
.ovst-site-meta dt{font-size:.75rem;color:var(--text-muted);white-space:normal}
.ovst-site-meta dd{margin:2px 0 0;font-size:.88rem;font-weight:700;font-variant-numeric:tabular-nums}
.ovst-minis{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-bottom:14px}
.ovst-mini{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border-radius:14px;background:var(--bg-card);border:1px solid var(--border)}
.ovst-mini b{font-size:1.25rem;font-variant-numeric:tabular-nums}
.ovst-mini span{font-size:.78rem;color:var(--text-muted)}
.ovst-chart{margin:0;padding:14px;border-radius:16px;background:var(--bg-card);border:1px solid var(--border)}
.ovst-chart svg{display:block;width:100%;height:clamp(110px,22vw,170px)}
.ovst-axis{display:flex;justify-content:space-between;gap:10px;margin-top:6px;font-size:.74rem;color:var(--text-muted);font-variant-numeric:tabular-nums}
.ovst-axis span:nth-child(2){text-align:center}
.ovst-chart rect{fill:var(--accent)}
.ovst-chart rect:hover{fill:color-mix(in srgb,var(--accent) 70%,#fff)}
.ovst-chart .ovst-bar-pace,.ovst-chart .ovst-bar-pace:hover{fill:none;stroke:var(--accent);stroke-width:1.5;stroke-dasharray:4 3;vector-effect:non-scaling-stroke}
.ovst-table{margin-top:8px;font-size:.84rem}
.ovst-table summary{cursor:pointer;color:var(--text-secondary)}
.ovst-table table,.ovst-busy{width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}
.ovst-table td,.ovst-table th,.ovst-busy td,.ovst-busy th{padding:6px 10px;border-bottom:1px solid var(--border);text-align:left}
.ovst-table td:last-child,.ovst-busy td:last-child,.ovst-busy th:last-child{text-align:right}
.ovst-scroll{overflow-x:auto;overflow-y:hidden;border-radius:14px;border:1px solid var(--border);background:var(--bg-card)}
.ovst-busy code{font-size:.82rem;overflow-wrap:anywhere}
.ovst-busy th{font-size:.76rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em}
.ovst-how{padding-top:6px;border-top:1px solid var(--border)}
@media (max-width:600px){.ovst{padding:20px 16px 44px}.ovst-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.ovst-tile{min-height:104px;padding:14px 12px 12px}.ovst-tile-v{font-size:1.5rem}.ovst-tile .ovst-spark{position:static;width:100%;margin-top:4px}
/* Phones: two sites to a row, each its views, change, line and two facts (37 full cards made a 10,000 px page). */
.ovst-sites{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ovst-pre{display:none}.ovst-site{padding:10px;gap:6px;border-radius:14px}.ovst-site-name small,.ovst-site-l{display:none}.ovst-site-name b{font-size:.86rem}.ovst-site-n{font-size:1.15rem}.ovst-site-meta{grid-template-columns:1fr 1fr;padding-top:6px}.ovst-site-meta div:nth-child(n+3){display:none}.ovst-site-meta dt{font-size:.75rem}.ovst-site-meta dd{font-size:.8rem}.ovst-site-own{height:26px;font-size:.7rem}.ovst-site .ovst-spark{height:26px}.ovst-axis span:nth-child(2){display:none}}
`;

/** A complete page on any site: Shared's head, theme, navbar and footer; readable without JavaScript. */
function page(data, days, site = {}, { now = Date.now() } = {}) {
    const d = data || { totals: {}, sites: [] };
    const id = site.service || site.id || 'network';
    const self = `https://${site.host || 'openvibe.network'}/stats${days === 30 ? '' : `?days=${days}`}`;
    const canonical = site.canonical === 'self' ? self : (site.canonical || `${REPORT}${days === 30 ? '' : `?days=${days}`}`);
    const title = "Every OpenVibe site's numbers";
    const desc = `Page views, people, streams, OpenCoins and traffic for every OpenVibe site over the last ${days} days, public and free to reuse as JSON or CSV.`;
    let head;
    let image = null;
    try { image = require('./social').url(site.id || id, '/shared'); } catch { image = null; }
    try { head = require('./seo').headTags({ title: `${title} · ${site.name || 'OpenVibe'}`, description: desc, canonical, siteName: site.name || 'OpenVibe', type: 'website', ...(image ? { image } : {}) }); }
    catch { head = `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(canonical)}">`; }
    const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Dataset', name: title, description: desc, url: canonical, isAccessibleForFree: true,
        creator: { '@type': 'Organization', name: 'OpenVibe', url: 'https://openvibe.network' },
        distribution: [{ '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${API}/api/v1/stats?days=${days}` }, { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${API}/api/v1/stats/pageviews.csv?days=${days}` }] }).replace(/</g, '\\u003c');
    let appIcon = '';
    try { appIcon = require('./app-icon').headTags({ site: site.id || id }); } catch { appIcon = ''; }
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${head}
<meta name="robots" content="index, follow"><link rel="alternate" type="application/json" href="${API}/api/v1/stats?days=${days}" title="These numbers as JSON">
${appIcon}
<meta name="color-scheme" content="dark light"><script type="application/ld+json">${ld}</script>
${require('./shell').firstPaint()}
<script src="/shared/theme-loader.js" defer></script><style>*,*::before,*::after{box-sizing:border-box}body{margin:0;background:var(--bg-primary,#0a0f1c);color:var(--text-primary,#e6edf7);font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}a{color:var(--accent,#3b82f6)}
${icons.CSS}
${CSS}</style></head><body>
${require('./frame').noscriptNav({ name: site.name || 'OpenVibe' })}
${article(data, days, { now })}${require('./footer-server').ssr({ service: id, variant: 'compact' })}
<script src="/shared/navbar.js" defer></script><script src="/shared/footer.js" defer></script>
<script>addEventListener('DOMContentLoaded',function(){var t=null;try{t=(document.cookie.match(/(?:^|; )ov_token=([^;]*)/)||[])[1]||localStorage.getItem('ov_token')}catch(e){}
try{OpenVibeNavbar.init({service:${JSON.stringify(id)},apiBase:'https://openvibe.network',token:t?decodeURIComponent(t):null})}catch(e){}
try{OpenVibeFooter.init({service:${JSON.stringify(id)},variant:'compact',mount:'#ov-footer',apiBase:'https://openvibe.network'})}catch(e){}});</script>
</body></html>`;
}

/** Express handler for /stats on any site: Network's numbers, five minutes fresh. */
function handler(site = {}, opts = {}) {
    return function ovOpenStats(req, res, next) {
        const p = String(req.path || '').replace(/\/+$/, '');
        if (p !== '/stats') return next();
        const days = windowOf(req.query && req.query.days);
        load(days, opts).then((data) => {
            res.set('Content-Type', 'text/html; charset=utf-8');
            const now = new Date(typeof opts.now === 'function' ? opts.now() : Date.now()).getTime();
            const elapsed = now - Math.floor(now / UTC_DAY_MS) * UTC_DAY_MS;
            const until = Math.max(0, Math.floor(((elapsed < PACE_FROM ? PACE_FROM : UTC_DAY_MS) - elapsed) / 1000)) || 0;
            // Never serve a cached day's outline over a UTC cutoff, including via SWR.
            const fresh = Math.min(60, until), stale = Math.min(300, until - fresh);
            res.set('Cache-Control', `public, max-age=${fresh}${stale ? `, stale-while-revalidate=${stale}` : ''}`);
            res.send(page(data, days, site, { now }));
        }, next);
    };
}

module.exports = { WINDOWS, windowOf, load, article, page, handler, CSS, sparkline, bars, pill, API, REPORT };
