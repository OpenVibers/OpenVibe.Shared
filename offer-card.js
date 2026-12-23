'use strict';

/**
 * One offer from the network's shops (open.shoes, Deals, Coupons): what it is, where, the all-in price and how fresh
 * that price is. Unknown shipping and an unknown check time stay unknown; the card never invents them. Opus's design
 * (11-09): the title and the shop on the left, the price large on the right with what it includes under it, one quiet
 * freshness line; styles in kit-data.css (`.ov-offer`), so a site that loads the kit gets the look.
 *
 * The offer's own terms and where it was posted (plan 87 PRODUCT-02) are optional lines of their own: `terms` in plain
 * words as the source posted them (cut at a word with "Full terms" only when `terms_url` gives a page for the rest, else
 * shown whole), and `source`, the offer's canonical page, linked on its own line apart from the shop's link in the
 * title. The source is never guessed from the shop's link; a `source` given without a usable link says "no link recorded".
 *
 *   offerCard({ title, url, store, price | all_in, currency, shipping, size, condition, checked_at, stale,
 *               terms, terms_url, source: 'https://…' | { url, name } })
 */
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(amount, currency) {
    const code = /^[A-Z]{3}$/.test(String(currency || '')) ? currency : 'USD';
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(amount); } catch { return `${code} ${amount.toFixed(2)}`; }
}

function checkedText(iso, now = Date.now()) {
    const t = Date.parse(String(iso || ''));
    if (!Number.isFinite(t)) return 'Check time not known yet';
    const mins = Math.max(0, Math.round((now - t) / 60000));
    if (mins < 2) return 'Checked just now';
    if (mins < 60) return `Checked ${mins} minutes ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `Checked ${hours} hour${hours === 1 ? '' : 's'} ago`;
    return `Checked ${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** Past this many characters the terms show their start and "Full terms", when `terms_url` is a page for the rest. */
const TERMS_MAX = 200;

/** An absolute http(s) address a browser can open (it parses and names a host), or a path on this site ("/c/12"); anything else is no link. */
function safeHref(v, { local = false } = {}) {
    const s = typeof v === 'string' ? v.trim() : '';
    if (/^https?:\/\/[^\s]+$/i.test(s)) {
        try { return new URL(s).hostname ? s : ''; } catch { return ''; }
    }
    if (local && /^\/(?![/\\])[^\s]*$/.test(s)) return s;
    return '';
}

function termsLine(offer) {
    const text = String(offer.terms == null ? '' : offer.terms).replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const more = safeHref(offer.terms_url, { local: true });
    if (text.length <= TERMS_MAX || !more) return `<p class="ov-offer-terms">Terms as posted: ${esc(text)}</p>`;
    // Never cut a character in two: a lone half of an emoji would show as a replacement mark.
    const cut = text.slice(0, TERMS_MAX).replace(/[\uD800-\uDBFF]$/, '').replace(/\s+\S*$/, '');
    // An off-site terms page is a link the source posted: like the source's own link, it is not endorsed.
    const rel = more.startsWith('/') ? '' : ' rel="nofollow ugc noopener"';
    return `<p class="ov-offer-terms">Terms as posted: ${esc(cut)}… <a href="${esc(more)}"${rel}>Full terms</a></p>`;
}

function sourceLine(offer) {
    if (offer.source == null || offer.source === '') return '';
    const src = typeof offer.source === 'object' ? offer.source : { url: offer.source };
    const href = safeHref(src.url);
    if (!href) return '<p class="ov-offer-source">Source: no link recorded</p>';
    let host = '';
    try { host = new URL(href).hostname.replace(/^www\./, ''); } catch { host = ''; }
    const name = String(src.name == null ? '' : src.name).replace(/\s+/g, ' ').trim() || host || 'link';
    return `<p class="ov-offer-source">Source: <a href="${esc(href)}" rel="nofollow ugc noopener">${esc(name)}</a></p>`;
}

function offerCard(offer = {}, { now = Date.now() } = {}) {
    const href = typeof offer.url === 'string' && /^https?:\/\//i.test(offer.url) ? offer.url : '';
    const allIn = Number(offer.all_in ?? offer.price);
    const price = Number.isFinite(allIn) ? money(allIn, offer.currency) : '';
    const shipping = offer.shipping == null || offer.shipping === '' ? 'Shipping not stated'
        : Number(offer.shipping) === 0 ? 'Free shipping' : `+ ${money(Number(offer.shipping), offer.currency)} shipping`;
    const title = esc(offer.title || offer.store || 'Offer');
    const facts = [offer.store ? esc(offer.store) : 'Shop not known', offer.size ? `Size ${esc(offer.size)}` : '', offer.condition ? esc(offer.condition) : ''].filter(Boolean).join(' · ');
    return `<article class="ov-offer${offer.stale ? ' is-stale' : ''}" data-offer-card>`
        + `<div class="ov-offer-main"><h3 class="ov-offer-title">${href ? `<a href="${esc(href)}" rel="nofollow noopener">${title}</a>` : title}</h3><p class="ov-offer-facts">${facts}</p></div>`
        + `<div class="ov-offer-price">${price ? `<b>${esc(price)}</b>` : '<b class="is-unknown">Price not known yet</b>'}<small>${esc(shipping)}</small></div>`
        + termsLine(offer) + sourceLine(offer)
        + `<p class="ov-offer-fresh">${esc(checkedText(offer.checked_at, now))}${offer.stale ? ' · <span class="ov-offer-stale">may have changed</span>' : ''}</p>`
        + '</article>';
}

module.exports = { offerCard, TERMS_MAX };
