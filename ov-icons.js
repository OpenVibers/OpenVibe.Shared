/**
 * openvibe-shared/ov-icons.js — the OpenVibe animated icon family.
 *
 *   <span class="ov-icon" data-icon="youtube" data-size="40"></span>
 *   <span class="ov-icon" data-icon="pdf" data-state="busy" data-progress="0.4" data-fx="orbit"></span>
 *
 * One construction for every icon so the network reads as one brand: the OV ring (with its comet)
 * around a glyph drawn in the theme accent. The ring is also a progress meter (data-progress 0–1)
 * and a status light (data-state idle|busy|ok|error), so the same icon that names a tool can show
 * what the tool is doing. Glyphs are 24×24 stroke paths centred in the ring.
 *
 *   OpenVibeIcons.names()                          every registered icon
 *   OpenVibeIcons.register(name, { glyph, fx?, accent? })
 *   OpenVibeIcons.mount(root?)                     (re)scan; new nodes are picked up automatically
 *   OpenVibeIcons.set(el, { progress, state, icon })
 *   OpenVibeIcons.svg(name, size)                  markup string, for server-side / templates
 *
 * Nothing moves at rest (the owner, 10-31 and 11-07: "things only spin if they're active"; the comet spun forever on
 * every icon until 4.128.0). The comet, the pulse and the bounce run only while data-state="busy"; at rest an icon is
 * its ring and glyph, with a small lift on hover where a pointer hovers. "draw" plays once when an icon appears.
 * Effects (data-fx, what busy looks like): orbit (default) · pulse · draw · bounce · none. Motion is opacity/stroke inside the
 * SVG and transform on the <svg> element only: no CSS transform ever touches an element inside the SVG
 * (transform-box/transform-origin on SVG children left glyphs and whole icons unpainted on phones while
 * scrolling), and hover effects apply only where a pointer can hover, so a thumb scrolling over a link
 * starts nothing. Calm slows the loops; only motion off stops them. Other owned glyph names draw their own glyph;
 * truly unknown names fall back to the OV mark "V".
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-icons.css': 'b3add59d92f8' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    if (root.OpenVibeIcons) return;

    const P = (d) => `<path d="${d}"/>`;
    // Glyphs: stroke-only, 24×24 box, designed to sit inside the ring.
    const GLYPHS = {
        ov: '<path d="M3.5 4.4L12 19.8l8.5-15.5"/>',
        network: '<circle cx="12" cy="6.1" r="2"/><circle cx="5.5" cy="17.1" r="2"/><circle cx="18.5" cy="17.1" r="2"/><path d="M12 8.1v3.5M12 11.6L6.8 15.5M12 11.6l5.2 3.9"/>',
        live: '<circle cx="12" cy="12" r="1.9"/><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.7M15.8 8.2a5.4 5.4 0 0 1 0 7.7M5.9 6a8.5 8.5 0 0 0 0 11.9M18.1 6a8.5 8.5 0 0 1 0 11.9"/>',
        tools: '<path d="M16.9 4a5.2 5.2 0 0 0-6.7 6.7L4 16.8a2.2 2.2 0 0 0 3.2 3.2l6.2-6.2a5.2 5.2 0 0 0 6.7-6.7l-3.3 3.3l-2.6-0.7l-0.7-2.6Z"/>',
        media: '<rect x="3.5" y="5.6" width="17" height="12.7" rx="2.1"/><path d="M9.9 9.3v5.3l4.8-2.7Z"/>',
        games: '<path d="M7.2 7.7h9.5a3.9 3.9 0 0 1 3.8 4.7l-0.6 2.5a1.9 1.9 0 0 1-3.3 0.8L15.3 14.4h-6.7l-1.2 1.2a1.9 1.9 0 0 1-3.3-0.8l-0.6-2.5A3.9 3.9 0 0 1 7.2 7.7ZM8.1 10.1v2.8M6.7 11.5h2.8"/><circle cx="15.3" cy="10.6" r="0.6"/><circle cx="17.2" cy="12.5" r="0.6"/>',
        community: '<circle cx="8.9" cy="8.5" r="2.7"/><circle cx="16.7" cy="9.5" r="2.1"/><path d="M3.4 18.3a5.5 5.5 0 0 1 10.9 0M14.7 13.9a4.2 4.2 0 0 1 5.9 4"/>',
        chat: '<path d="M5 5.9h14.2a1.5 1.5 0 0 1 1.5 1.5v7.1A1.5 1.5 0 0 1 19.2 15.8h-7.1l-4.1 3v-3H5A1.5 1.5 0 0 1 3.5 14.3V7.2A1.5 1.5 0 0 1 5 5.9ZM7.8 9.7h8.1M7.8 12.5h5.1"/>',
        codes: '<path d="M8.6 7.5L3.5 12L8.6 16.5M15.4 7.5l5.1 4.5l-5.1 4.5M13.4 5.2l-2.7 13.6"/>',
        bot: '<rect x="5.4" y="9.5" width="13.2" height="9.4" rx="2.5"/><circle cx="12" cy="5.5" r="1.1"/><path d="M12 6.6V9.5M9.6 13.5v1.5M14.4 13.5v1.5M3.5 13.1v2.5M20.5 13.1v2.5"/>',
        code: '<path d="M8.6 7.5L3.5 12L8.6 16.5M15.4 7.5l5.1 4.5l-5.1 4.5M13.4 5.2l-2.7 13.6"/>',
        blog: '<path d="M3.5 20.5l1.5-5.1L16.8 3.5l3.6 3.6l-11.9 11.9ZM14.4 5.9l3.6 3.6"/>',
        wiki: '<path d="M3.5 4.1h7.3a2.4 2.4 0 0 1 2.4 2.4V20.5a2.4 2.4 0 0 0-2.4-2.4H3.5ZM20.5 4.1h-4.9a2.4 2.4 0 0 0-2.4 2.4V20.5a2.4 2.4 0 0 1 2.4-2.4h4.9Z"/>',
        news: '<rect x="3.5" y="5.1" width="13.8" height="13.8" rx="1.6"/><path d="M17.4 8.9h3.2v8.5a1.6 1.6 0 0 1-3.2 0M6.7 8.9h7.4M6.7 12.1h7.4M6.7 15.2h4.2"/>',
        reviews: '<path d="M12 3.6l2.6 5.4l5.9 0.8l-4.2 4.1l1.1 5.9l-5.3-2.8l-5.3 2.8l1.1-5.9L3.6 9.8l5.9-0.8Z"/>',
        tips: '<path d="M12 20.5s-8.5-5-8.5-11.2A4.7 4.7 0 0 1 12 6.1a4.7 4.7 0 0 1 8.5 3.1C20.5 15.5 12 20.5 12 20.5Z"/>',
        vip: '<path d="M3.5 15.9L5.2 6.3l4.3 4L12 4.6l2.5 5.7L18.8 6.3l1.7 9.6ZM4.1 18.7h15.9"/>',
        trade: '<path d="M3.2 18h17.1M5.6 14l4.1-4.6l3.5 2.8l5.2-6.9M18.1 5.2h-3.5M18.1 5.2v3.5"/>',
        host: '<rect x="3.5" y="4.1" width="17" height="6.2" rx="1.4"/><rect x="3.5" y="13.7" width="17" height="6.2" rx="1.4"/><circle cx="6.9" cy="7.2" r="0.7"/><circle cx="6.9" cy="16.8" r="0.7"/>',
        deals: '<path d="M3.8 11.7V3.8h7.9l9.1 9.1l-7.9 7.9ZM7.9 7.9h0"/>',
        coupons: '<path d="M3.6 7.8h17v2.7a1.6 1.6 0 0 0 0 3.2v2.7H3.6V13.6a1.6 1.6 0 0 0 0-3.2ZM9.9 7.8v8.5"/>' ,
        stream: '<path d="M3.5 19.8L12 5.8l8.5 14M7.1 14.3h9.7"/><circle cx="12" cy="5.8" r="1.7"/>',
        youtube: '<rect x="3.5" y="6.5" width="17" height="11" rx="3"/>' + P('M10.5 9.8v4.4l3.8-2.2z'),
        video: '<rect x="3.5" y="6.5" width="17" height="11" rx="3"/>' + P('M10.5 9.8v4.4l3.8-2.2z'),
        download: '<path d="M12 3v11.9M7.2 10.8l4.8 4.8l4.8-4.8M3.7 20.2h16.6"/>',
        upload: '<path d="M12 15.9v-12.1M7.1 8l4.9-4.9l4.9 4.9M3.5 20.1h17"/>',
        image: '<rect x="3.5" y="4.4" width="17.1" height="15.1" rx="2.1"/><circle cx="8.8" cy="9.7" r="1.6"/><path d="M4 17.4l4.9-4.9l3.8 3.8l2.7-2.7l4.9 4.9"/>',
        audio: '<path d="M8.8 17.7V5.8l11.3-2.5V15.2"/><circle cx="6" cy="17.7" r="2.7"/><circle cx="17.3" cy="15.2" r="2.7"/>',
        pdf: '<path d="M6.1 3.5h7.9l4.5 4.5V19.9a0.6 0.6 0 0 1-0.6 0.6h-11.9A0.6 0.6 0 0 1 5.5 19.9V4a0.6 0.6 0 0 1 0.6-0.6ZM14 3.5v4.5h4.5M8.4 13.1h6.8M8.4 16.5h4.5"/>',
        docs: '<path d="M6.1 3.5h7.9l4.5 4.5V19.9a0.6 0.6 0 0 1-0.6 0.6h-11.9A0.6 0.6 0 0 1 5.5 19.9V4a0.6 0.6 0 0 1 0.6-0.6ZM14 3.5v4.5h4.5M8.4 13.1h6.8M8.4 16.5h4.5"/>',
        text: '<path d="M3.5 5.8V3.9h17V5.8M12 3.9v17M8.7 20.9h6.5"/>',
        logo: '<path d="M10.5 3.5l1.9 4.5l4.5 1.9l-4.5 1.9L10.5 16.2l-1.9-4.5L4.2 9.9l4.5-1.9ZM16.9 15.2l0.8 1.8l1.8 0.8l-1.8 0.8l-0.8 1.8l-0.8-1.8l-1.8-0.8l1.8-0.8Z"/>',
        json: '<path d="M8.3 4c-2.5 0-2.5 1.9-2.5 3.7s0 4.3-2.5 4.3c2.5 0 2.5 2.5 2.5 4.3s0 3.7 2.5 3.7M15.7 4c2.5 0 2.5 1.9 2.5 3.7s0 4.3 2.5 4.3c-2.5 0-2.5 2.5-2.5 4.3s0 3.7-2.5 3.7"/>',
        dns: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.8 2.3 2.8 14.7 0 17M12 3.5c-2.8 2.3-2.8 14.7 0 17"/>',
        ip: '<path d="M12.1 20.9s-6.7-5.7-6.7-11.1a6.7 6.7 0 0 1 13.3 0c0 5.3-6.7 11.1-6.7 11.1Z"/><circle cx="12.1" cy="9.7" r="2.4"/>',
        ssl: '<rect x="5" y="10.2" width="14.1" height="10" rx="2.1"/><path d="M7.9 10.2V7.2a4.1 4.1 0 0 1 8.2 0V10.2M12 14.3v2.3"/>',
        ping: P('M3.5 12h4l2-5 3.5 10 2.5-7 1.5 2h3.5'),
        whois: '<circle cx="10.4" cy="10.4" r="6.7"/><path d="M15.5 15.5L20.7 20.7M7.9 9.2a2.4 2.4 0 0 1 4.9 0c0 1.8-2.4 1.9-2.4 3.6M10.4 15.3h0"/>',
        search: '<circle cx="10.4" cy="10.4" r="6.7"/><path d="M15.5 15.5L20.7 20.7"/>',
        map: '<path d="M3.5 6.3l5.7-2.3l5.7 2.3l5.7-2.3v13.6l-5.7 2.3l-5.7-2.3l-5.7 2.3ZM9.2 4.1v13.6M14.8 6.3v13.6"/>',
        food: '<path d="M6.5 3.8v6.9a2.3 2.3 0 0 0 4.6 0v-6.9M8.7 3.8v17.1M17.5 3.8c-2.3 1.7-2.8 4.6-2.8 7.5h2.8ZM17.5 11.2v9.7"/>',
        // Page furniture the product homes name (2026-10-10, 2.21.1).
        gauge: '<path d="M3.3 16.5a8.6 8.6 0 1 1 17.1 0M11.9 16.5l4.1-5.2"/><circle cx="11.9" cy="16.5" r="0.8"/>',
        link: '<path d="M9.6 14.4a4.2 4.2 0 0 0 6.1 0l3.6-3.6a4.2 4.2 0 0 0-6.1-6.1l-1.2 1.2M14.4 9.6a4.2 4.2 0 0 0-6.1 0l-3.6 3.6a4.2 4.2 0 0 0 6.1 6.1l1.2-1.2"/>',
        shield: '<path d="M12 3.5L19.5 6.3v5.8c0 4.6-3.2 7.6-7.5 8.6c-4.3-1-7.5-4.1-7.5-8.6V6.3Z"/>',
        plug: '<path d="M8.7 3.9V7.9M15.5 3.9V7.9M6.4 7.9h11.3v3.4a5.7 5.7 0 0 1-11.3 0ZM12.1 16.9v4"/>',
        // Products (2026-10-10): the sites that had only the "V"; a solid twin where its glyph has one (RING_SOLIDS, scripts/build-navbar-icons.js).
        work: '<rect x="3.5" y="7.6" width="17" height="11.7" rx="2.1"/><path d="M8.8 7.6V6A1.6 1.6 0 0 1 10.4 4.4h3.2A1.6 1.6 0 0 1 15.2 6V7.6M3.5 12.9h17"/>',
        rent: '<circle cx="7.5" cy="11.8" r="3.8"/><path d="M11.4 11.8H20.7M17.4 11.8v3.3M20.7 11.8v2.7"/>',
        help: '<circle cx="12" cy="12.1" r="8.5"/><circle cx="12" cy="17" r="0.7"/><path d="M9.4 9.6a2.7 2.7 0 1 1 3.6 2.4c-0.7 0.3-1.1 0.8-1.1 1.6v0.6"/>',
        quest: '<path d="M7 3.8h9.8v5a5 5 0 0 1-9.8 0ZM7 5.6H4a3 3 0 0 0 3.2 4.3M17 5.6h3a3 3 0 0 1-3.2 4.3M12 13.6v3.7M8.3 21h7.4M9.6 17.3h5"/>',
        inventory: '<path d="M3.5 7.5L12 3.5l8.5 4v9.1L12 20.5l-8.5-4ZM3.5 7.5L12 11.5l8.5-4M12 11.5v9.1"/>',
        play: '<path d="M3.5 19.8h17M5 19.8v-5h4.5v5M9.5 19.8v-8.5h5V19.8M14.5 19.8v-6.5H19V19.8M12 3.6l0.9 1.8l2 0.3l-1.4 1.4l0.3 2l-1.8-0.9l-1.8 0.9l0.3-2l-1.4-1.4l2-0.3Z"/>',
        drive: '<rect x="3.3" y="12.3" width="17.1" height="6.5" rx="1.6"/><circle cx="16.8" cy="15.6" r="0.7"/><path d="M4.3 12.3l2.1-7.5h10.8l2.1 7.5"/>',
        services: '<rect x="3.5" y="12.2" width="7.4" height="7.4" rx="1.1"/><rect x="13.1" y="12.2" width="7.4" height="7.4" rx="1.1"/><rect x="8.3" y="3.7" width="7.4" height="7.4" rx="1.1"/>',
        space: '<circle cx="12" cy="10.1" r="1.6"/><path d="M12 3.5c3.3 2.2 4.9 5.5 4.9 9.9l-2.2 3.3h-5.5l-2.2-3.3c0-4.4 1.6-7.7 4.9-9.9ZM9.3 16.6l-2.2 3.8M14.7 16.6l2.2 3.8"/>',
        watch: '<circle cx="12" cy="12" r="2.5"/>' + P('M3.5 12s3-5.5 8.5-5.5 8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S3.5 12 3.5 12z'),
        actor: '<circle cx="10.1" cy="8.8" r="3.3"/><path d="M3.5 20.4a6.7 6.7 0 0 1 13.4 0M18.4 4.2l0.7 1.5l1.5 0.7l-1.5 0.7l-0.7 1.5l-0.7-1.5l-1.5-0.7l1.5-0.7Z"/>',
        // The three doors of 2026-11-13 (openvibe.expert, openvibe.markets, openvibe.finance): Expert is a person with
        // a spark inside the head (an agent with a soul), Markets is a magnifier over a grid of listings (one search over
        // every marketplace), Finance is a wallet (a person's own money). Each on its own hue: the hue follows the name.
        expert: '<circle cx="12" cy="7.2" r="3.8"/><path d="M12 4.8l0.8 1.7l1.7 0.8l-1.7 0.8l-0.8 1.7l-0.8-1.7l-1.7-0.8l1.7-0.8Z"/><path d="M3.9 20.6a8.1 8.1 0 0 1 16.2 0"/>',
        markets: '<circle cx="10" cy="10" r="6.8"/><path d="M15 15l5.4 5.4M6.2 8.2h5.6M6.2 11.6h5.6M6.2 15h3.4"/>',
        finance: '<rect x="3.5" y="6.4" width="17" height="11.6" rx="2.4"/><path d="M3.5 9.9h17"/><circle cx="16.4" cy="14" r="1.2"/>',
        events: '<path d="M13.5 3.5L6.5 13.5h5l-1 7l7-10h-5Z"/>',
        ai: '<rect x="6.3" y="6.3" width="11.3" height="11.3" rx="1.7"/><path d="M9.7 3.5V6.3M14.3 3.5V6.3M9.7 17.7v2.8M14.3 17.7v2.8M3.5 9.7H6.3M3.5 14.3H6.3M17.7 9.7h2.8M17.7 14.3h2.8"/>',
        run: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/>' + P('M7.5 10l2.5 2-2.5 2M12 14.5h4'),
        billing: '<path d="M3.5 7.4h14.7a2.3 2.3 0 0 1 2.3 2.3v7.9a2.3 2.3 0 0 1-2.3 2.3h-12.5a2.3 2.3 0 0 1-2.3-2.3ZM3.5 7.4l11.3-3.4v3.4M15.9 13.6h2.3"/>',
        feeds: '<circle cx="5.6" cy="18.3" r="1.9"/><path d="M4.3 9.8a9.9 9.9 0 0 1 9.9 9.9M4.3 3.3A16.4 16.4 0 0 1 20.7 19.7"/>',
        // Their own glyphs (11-07; until then each borrowed a neighbour's: Cam showed Video's, Casino and Surf the gamepad,
        // Fun Quest's trophy), so every site in the menu reads at a glance.
        cam: '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/>' + P('M8.6 7.5 10 5h4l1.4 2.5') + '<circle cx="12" cy="13.5" r="3.3"/><circle cx="17.3" cy="10.2" r=".6"/>',
        casino: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.6"/><circle cx="8.4" cy="8.4" r="0.8"/><circle cx="15.6" cy="8.4" r="0.8"/><circle cx="12" cy="12" r="0.8"/><circle cx="8.4" cy="15.6" r="0.8"/><circle cx="15.6" cy="15.6" r="0.8"/>',
        surf: '<path d="M3.5 15.8c2 0 2.5-1.4 4.3-1.4S9.8 15.8 12.1 15.8s2.5-1.4 4.3-1.4S18.7 15.8 20.6 15.8M3.5 19.1c2 0 2.5-1.3 4.3-1.3s2.3 1.3 4.4 1.3s2.5-1.3 4.3-1.3s2.3 1.3 4.4 1.3M5.5 12.3C6.5 7.7 10.2 4.2 15.7 4.2c-2.4 1.4-3.6 3.8-3.2 6.7"/>',
        fun: '<path d="M3.6 20.3L8 8.1l7.8 7.8ZM8 8.1l7.8 7.8M13.7 3.3v2.1M17.9 6l1.5-1.5M20.6 10.3h-2.1M16.6 9.1c1-1 2.5-1.3 3.6-0.5"/>',
        meme: '<circle cx="12" cy="11.9" r="8.5"/><path d="M8.1 13.3a3.9 3.9 0 0 0 7.7 0ZM8.3 9.1l1.8 1.1M15.7 9.1l-1.8 1.1"/>',
        tours: '<circle cx="12" cy="12" r="8.5"/><path d="M15.4 8.6l-2 4.8L8.6 15.4l2-4.8Z"/>',
        vision: P('M3.5 12S6.5 6.5 12 6.5 20.5 12 20.5 12 17.5 17.5 12 17.5 3.5 12 3.5 12z') + '<circle cx="12" cy="12" r="2.6"/>',
        shoes: '<path d="M3.5 15.5V10.9l3-1.4l2 1.4l2.3-2.9l4.4 3.8c1.7 1.4 3.3 1.9 5.5 2.1v1.6ZM3.5 15.5h17.1M9.4 11.7l1 1M11.4 10.5l1 1"/>',
        today: '<rect x="4" y="5.4" width="16.1" height="15.1" rx="2.7"/><path d="M4 9.9h16.1M8.2 3.3v3.4M15.9 3.3v3.4"/><circle cx="12.1" cy="15.4" r="1.9"/>',
        report: '<path d="M3.4 20.2h17M6.5 16.5v-4.9M10.7 16.5V6.8M15 16.5v-7.3M19.3 16.5V3.2"/>',
        design: '<path d="M12 3.6l5.3 7.5l-5.3 9.6l-5.3-9.6ZM12 3.6v7.7"/><circle cx="12" cy="12.7" r="1.3"/>',
        domains: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5S14.5 18.1 12 20.5c-2.5-2.4-3.7-5.2-3.7-8.5S9.5 5.9 12 3.5Z"/>',
        exchange: '<path d="M3.5 8.1h17l-4.2-4.2M20.5 15.9h-17l4.2 4.2"/>',
        bench: '<path d="M3.5 18.5h17M8.6 18.5v-8.5h6.8v8.5M3.5 18.5v-5.1H8.6M15.4 13.4h5.1v5.1"/><circle cx="12" cy="5.7" r="0.8"/>',
        pics: '<rect x="5.9" y="3.5" width="14.7" height="12.5" rx="1.7"/><path d="M3.6 7.5v10.8a2.3 2.3 0 0 0 2.3 2.3H16.7M8.2 13.7l3.4-3.4l2.8 2.8l1.7-1.7l2.8 2.8"/>',
        homes: '<path d="M3.5 10.5L12 3.7l8.5 6.8M5.8 8.8V19.6h12.5V8.8M9.7 19.6v-5.7h4.5v5.7"/>',
        website: '<rect x="3.6" y="5.3" width="17" height="14" rx="2"/><circle cx="6.6" cy="7.3" r="0.7"/><circle cx="8.9" cy="7.3" r="0.7"/><path d="M3.6 9.3h17"/>',
        zone: '<ellipse cx="12" cy="6.2" rx="7.4" ry="2.7"/><path d="M4.6 6.2v11.7c0 1.5 3.3 2.7 7.4 2.7s7.4-1.2 7.4-2.7v-11.7M4.6 12.1c0 1.5 3.3 2.7 7.4 2.7s7.4-1.2 7.4-2.7"/>',
        fund: '<circle cx="15.2" cy="7" r="2.6"/><path d="M3 13.9h3.1L9.9 12.4h4.3a1.6 1.6 0 0 1 0 3.1h-3.1M6.2 19.3l3.1-1.6H15.2l4.8-4.3a1.5 1.5 0 0 0-2.1-2.1l-3.1 2.6"/>',
        paste: '<rect x="5.6" y="5.4" width="12.9" height="15.1" rx="1.9"/><path d="M9.6 5.4V4.4a1.1 1.1 0 0 1 1.1-1.1h3.2a1.1 1.1 0 0 1 1.1 1.1v1.1M9 10.8h6.5M9 14h6.5M9 17.3h3.2"/>',
        account: '<circle cx="12" cy="7.6" r="4.2"/><path d="M3.6 20.7a8.4 8.4 0 0 1 16.9 0"/>',
        // 4.182.0: the products that had no mark of their own drew the fallback "V" in every site grid (Live's and
        // Network's homes showed five of them), and so did a few things sites name as marks (a shoe, a heart, a
        // calendar, a camera). Each has its glyph now.
        computer: '<rect x="3.5" y="4.8" width="17" height="11.3" rx="2"/><path d="M9.2 19.5h5.7M12 16.1v3.4"/>',
        mail: '<rect x="3.5" y="6.2" width="17" height="11.7" rx="2.1"/><path d="M4.6 8.4l7.4 5.3l7.4-5.3"/>',
        lock: '<rect x="5" y="10.2" width="13.9" height="10.1" rx="2.3"/><path d="M8.1 10.2V7.1a3.8 3.8 0 0 1 7.6 0V10.2"/>',
        git: '<circle cx="7.1" cy="5.6" r="2.1"/><circle cx="7.1" cy="18.5" r="2.1"/><circle cx="17.6" cy="7.9" r="2.1"/><path d="M7.1 7.7v8.7M17.6 10c0 4.7-5.9 3.7-9.6 7"/>',
        barcode: '<path d="M3.3 6v12M7.3 6v12M10.6 6v12M14.6 6v12M17.3 6v12M20.5 6v12"/>',
        party: '<rect x="3.5" y="4.1" width="17" height="10.8" rx="2"/><circle cx="8.1" cy="18.6" r="1.5"/><circle cx="16" cy="18.6" r="1.5"/><path d="M10.4 7.5v4.1l3.5-2Z"/>',
        studio: '<circle cx="15.5" cy="7.1" r="2.2"/><circle cx="8.3" cy="12" r="2.2"/><circle cx="16.8" cy="16.9" r="2.2"/><path d="M3.4 7.1h10M17.8 7.1H20.5M3.4 12h2.7M10.5 12H20.5M3.4 16.9h11.2M19 16.9H20.5"/>',
        home: '<path d="M3.5 11.3L12 4.1l8.5 7.3M5.9 10.1V19.2h12.1v-9.1M10.2 19.2v-4.9h3.6v4.9"/>',
        heart: '<path d="M12 20.7s-8.5-5.2-8.5-11.8a4.7 4.7 0 0 1 8.5-2.9a4.7 4.7 0 0 1 8.5 2.9c0 6.5-8.5 11.8-8.5 11.8Z"/>',
        // Saved (plan 83): the menu's own You draws it as a ring tile; ov-home's star, so both You lists agree.
        star: '<path d="M12 4l2.6 5.3l5.7 0.6l-4.3 3.9l1.2 5.7L12 16.8l-5.2 2.9l1.2-5.7l-4.3-3.9l5.7-0.6Z"/>',
        calendar: '<rect x="3.8" y="5.9" width="16.4" height="14.7" rx="2.3"/><path d="M3.8 10.5h16.4M8.5 3.5v4.1M15.5 3.5v4.1"/>',
        camera: '<circle cx="12" cy="12.9" r="3.4"/><path d="M3.5 7.4h3.6l1.8-2.8h6.1L16.9 7.4h3.6v11.5H3.5Z"/>',
        shoe: '<path d="M3.6 14.8v-4.8l3.5-0.5l2.6-3.5l2.8 1.2l-0.8 2.3l3.5 1.9l4.1 0.9a1.8 1.8 0 0 1 1.3 1.7v0.8ZM3.6 17.3h17"/>',
        bell: '<path d="M5 16h14.1l-1.5-2.6V8.9a5.5 5.5 0 0 0-11 0v4.5ZM10.1 19.2a2 2 0 0 0 3.8 0"/>',
        history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.8l3.2 2"/>',
        theme: '<path d="M12.2 3.6a8.6 8.6 0 1 0 0 17.2c1.2 0 1.8-1 1.4-1.9c-0.6-1.2 0.3-2.7 1.7-2.7h1.8a3.6 3.6 0 0 0 3.6-3.6C20.8 7.7 16.9 3.6 12.2 3.6Z"/><circle cx="8" cy="11.1" r="0.8"/><circle cx="11.5" cy="7.7" r="0.8"/><circle cx="15.6" cy="8.8" r="0.8"/>',
        check: '<path d="M3.5 12.4l5.7 5.7l11.3-12.8"/>',
        error: '<path d="M12 3.8v10.9M12 21h0"/>',
        clip: '<path d="M3.5 3.5l17 17M3.5 20.5L20.5 3.5"/>' ,
    };
    // [dx, dy] in glyph units that move each glyph's drawn bounds onto the centre of the ring. Generated.
    const OFFSETS = {"ov":[0,-0.05],"logo":[0.15,0.05],"computer":[0,-0.15],"mail":[0,-0.05],"lock":[0.05,0.2],"git":[-0.35,-0.05],"barcode":[0.1,0],"party":[0,-0.1],"studio":[0.05,0],"home":[0,0.35],"heart":[0,-0.38],"star":[0,0.15],"calendar":[0,-0.05],"camera":[0,0.25],"shoe":[-0.1,0.35]};
    const ALIASES = { yt: 'youtube', net: 'dns', dev: 'code', img: 'image', sound: 'audio', document: 'pdf', pastes: 'paste', openre: 'stream', maps: 'map', directory: 'docs', compare: 'bench', user: 'account', notifications: 'bell', 'media-hub': 'drive', mediahub: 'drive', sources: 'feeds', agent: 'actor', jobs: 'work', homes: 'homes', page: 'docs', db: 'zone', database: 'zone', location: 'ip', gamepad: 'games', robot: 'bot', deploy: 'upload', copy: 'paste', activity: 'ping',
        // The 2026-10-28 rooms, on the nearest glyph until each has its own (rooms.js): never the fallback mark.
        domains: 'dns', design: 'theme', today: 'history', report: 'gauge', surf: 'games', casino: 'games', fun: 'quest', meme: 'image', exchange: 'trade', cam: 'video', tours: 'map', vision: 'ai', shoes: 'deals',
        // OpenVibe Connect (Website Connect v0, 2026-11-02): a port on your machine, on the web.
        connect: 'plug',
        // 4.182.0: other names the same products go by.
        my: 'account', locker: 'lock', email: 'mail', restream: 'stream', node: 'link', desktop: 'computer' };
    const registry = Object.create(null);
    for (const [k, g] of Object.entries(GLYPHS)) registry[k] = { glyph: g };

    /** The app icon's own rules (design rule 142). A page drawn on the server puts these in its stylesheet once
     * (OpenVibeIcons.APP_CSS) and its appHtml() icons are whole before any script runs. */
    const APP_CSS = `
.ov-appicon{--ova-h:215;--ova-size:56px;position:relative;display:inline-block;flex:none;width:var(--ova-size);height:var(--ova-size);border-radius:var(--ov-app-corner, 22.5%);overflow:hidden;vertical-align:middle;background:linear-gradient(150deg,hsl(var(--ova-h) 72% 58% / .36),hsl(var(--ova-h) 70% 38% / .2));box-shadow:inset 0 0 0 1px hsl(var(--ova-h) 70% 64% / .3)}
.ov-appicon>.ov-icon{position:absolute;inset:0;width:100%;height:100%;display:block;--ovi-glyph:hsl(var(--ova-h) 92% 84%);color:hsl(var(--ova-h) 92% 84%)}
.ov-appicon>.ov-icon svg{position:absolute;left:-13%;top:-13%;width:126%;height:126%;margin:0;transform:none!important}
.ov-appicon .ovi-ring,.ov-appicon .ovi-bg,.ov-appicon .ovi-comet,.ov-appicon .ovi-prog{display:none}
:root[data-theme-mode="light"] .ov-appicon>.ov-icon{--ovi-glyph:hsl(var(--ova-h) 70% 30%);color:hsl(var(--ova-h) 70% 30%)}
.ov-appicon[data-size="20"]{--ova-size:20px}
.ov-appicon[data-size="26"]{--ova-size:26px}
.ov-appicon[data-size="32"]{--ova-size:32px}
.ov-appicon[data-size="44"]{--ova-size:44px}
.ov-appicon[data-size="56"]{--ova-size:56px}
.ov-appicon[data-size="64"]{--ova-size:64px}`;
    const CSS = `${APP_CSS}
.ov-icon{--ovi-size:32px;display:inline-grid;place-items:center;width:var(--ovi-size);height:var(--ovi-size);flex:none;vertical-align:middle;line-height:0;color:var(--ovi-accent,var(--accent,#3b82f6));position:relative}
.ov-icon svg{width:100%;height:100%;overflow:visible;display:block;transition:transform .25s cubic-bezier(.2,1.4,.3,1)}
.ov-icon .ovi-bg{fill:currentColor;opacity:.1;transition:opacity .25s}
.ov-icon .ovi-ring{fill:none;stroke:currentColor;stroke-width:2.4;opacity:.26}
.ov-icon .ovi-comet{fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-dasharray:26 99.66;display:none}
.ov-icon .ovi-prog{fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-dasharray:125.7;stroke-dashoffset:125.7;transition:stroke-dashoffset .35s cubic-bezier(.2,.8,.2,1),opacity .2s;opacity:0}
.ov-icon .ovi-glyph{fill:none;stroke:var(--ovi-glyph,var(--text-primary,#e6edf7));stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;transition:stroke .2s}
.ov-icon .ovi-glyph--solid{fill:var(--ovi-glyph,var(--text-primary,#e6edf7));stroke:none;transition:fill .2s}
.ov-icon .ovi-glyph circle[r=".6"],.ov-icon .ovi-glyph circle[r=".7"]{fill:currentColor;stroke:none}
.ov-icon[style*="--ovi-size:2"] .ovi-glyph,.ov-icon[data-size^="2"] .ovi-glyph{stroke-width:2.3}
.ov-icon[style*="--ovi-size:2"] .ovi-ring,.ov-icon[data-size^="2"] .ovi-ring{stroke-width:3;opacity:.34}
@media (hover:hover){.ov-icon:hover svg,a:hover>.ov-icon svg,button:hover>.ov-icon svg{transform:scale(1.06)}.ov-icon:hover .ovi-bg,a:hover>.ov-icon .ovi-bg{opacity:.18}}
.ov-icon[data-fx=none] .ovi-comet{display:none}
.ov-icon[data-fx=pulse] .ovi-comet{display:none}
.ov-icon[data-fx=pulse][data-state=busy] .ovi-bg{animation:oviPulse 2s ease-in-out infinite}
.ov-icon[data-fx=draw] .ovi-glyph path{stroke-dasharray:80;animation:oviDraw 1.2s cubic-bezier(.2,.8,.2,1) both}
.ov-icon[data-fx=bounce][data-state=busy] svg{animation:oviBounce 1.8s cubic-bezier(.3,1.4,.4,1) infinite}
.ov-icon[data-progress] .ovi-prog{opacity:1}
.ov-icon[data-progress] .ovi-comet{opacity:0}
.ov-icon[data-state=busy] .ovi-comet{display:inline;animation:oviSpin 1.1s linear infinite;opacity:1;stroke-dasharray:40 85.66}
.ov-icon[data-state=busy][data-fx=none] .ovi-comet,.ov-icon[data-state=busy][data-fx=pulse] .ovi-comet{display:none}
.ov-icon[data-state=busy][data-progress] .ovi-comet{opacity:.35}
.ov-icon[data-state=ok]{--ovi-accent:var(--success,#22c55e)}
.ov-icon[data-state=error]{--ovi-accent:var(--danger,#ef4444)}
.ov-icon[data-state=ok] .ovi-comet,.ov-icon[data-state=error] .ovi-comet{display:none}
.ov-icon[data-state=ok] .ovi-ring,.ov-icon[data-state=error] .ovi-ring{opacity:.9}
.ov-icon[data-state=ok] svg{animation:oviPop .5s cubic-bezier(.2,1.6,.3,1)}
.ov-icon[data-state=error] svg{animation:oviShake .4s ease}
@keyframes oviSpin{from{stroke-dashoffset:0}to{stroke-dashoffset:-125.66}}
@keyframes oviPulse{0%,100%{opacity:.08}50%{opacity:.24}}
@keyframes oviDraw{from{stroke-dashoffset:80}to{stroke-dashoffset:0}}
@keyframes oviBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-6%)}}
@keyframes oviPop{0%{transform:scale(.8)}60%{transform:scale(1.12)}100%{transform:scale(1)}}
@keyframes oviShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6%)}75%{transform:translateX(6%)}}
html[data-ov-motion=off] .ov-icon .ovi-comet{display:none}`;

    // BEGIN generated ring solids (scripts/build-navbar-icons.js from glyphs.js)
    // The solid drawing of the glyph that stands for each product (24-unit grid, openvibe-shared/glyphs).
    const SOLID = {
        // network: the glyph nodes
        network: '<circle cx="12" cy="5.2" r="3"/><circle cx="5.6" cy="18" r="3"/><circle cx="18.4" cy="18" r="3"/><path class="ln" d="M10.9 7.6L6.8 15.5M13.1 7.6l4.1 7.9M8.4 18h7.1"/>',
        // live: the glyph live
        live: '<circle cx="12" cy="12" r="2.5"/><path class="ln" d="M8.5 8.55a4.9 4.9 0 0 0 0 6.9M15.5 8.55a4.9 4.9 0 0 1 0 6.9M6.2 6.25a8.2 8.2 0 0 0 0 11.5M17.8 6.25a8.2 8.2 0 0 1 0 11.5"/>',
        // tools: the glyph wrench
        tools: '<path d="M14.9 2.5a6 6 0 0 0-5.5 8.3L2.7 17.5V21.3H6.5l6.7-6.7a6 6 0 0 0 8.3-5.5l-3.5 1.3l-2.9-2.9l1.3-3.5Z"/>',
        // media: the glyph film
        media: '<path fill-rule="evenodd" d="M4.8 3.6h14.4a2.3 2.3 0 0 1 2.3 2.3v12.3a2.3 2.3 0 0 1-2.3 2.3H4.8A2.3 2.3 0 0 1 2.5 18.2V5.8A2.3 2.3 0 0 1 4.8 3.6Zm3.8 2v12.9h6.8V5.5ZM4.4 6v2h2.1V6Zm0 5v1.8h2.1v-1.8Zm0 4.9v2h2.1v-2Zm13.1-10v2h2.1V6Zm0 5v1.8h2.1v-1.8Zm0 4.9v2h2.1v-2Z"/>',
        // games: the glyph game
        games: '<path fill-rule="evenodd" d="M7.6 6.3h8.8a5.8 5.8 0 0 1 0 11.5H7.6a5.8 5.8 0 0 1 0-11.5Zm-1.4 3.7v1.6H4.7v1.8h1.6v1.6H7.9v-1.6h1.6v-1.8H7.9v-1.6Zm9.2 1a1.2 1.2 0 1 0 0 2.3a1.2 1.2 0 0 0 0-2.3Zm2.5 1.6a1.2 1.2 0 1 0 0 2.3a1.2 1.2 0 0 0 0-2.3Z"/>',
        // community: the glyph members
        community: '<circle cx="9.1" cy="7.5" r="3.5"/><path d="M2.6 20c0-3.7 2.9-6.3 6.4-6.3s6.4 2.6 6.4 6.3Z"/><circle cx="16.5" cy="7" r="2.8"/><path d="M16.7 12.8c2.8 0.4 4.7 2.7 4.7 6.2V20h-4.3c0-2.8-1-5.1-2.7-6.5Z"/>',
        // chat: the glyph chat
        chat: '<path d="M2.7 4.3A1.8 1.8 0 0 1 4.5 2.6h15.2a1.8 1.8 0 0 1 1.8 1.8v10.9a1.8 1.8 0 0 1-1.8 1.8H8.3L2.7 21.4Z"/>',
        // domains: the glyph globe
        domains: '<path d="M2.6 11.1A9.5 9.5 0 0 1 12 2.6a4.5 9.5 0 0 0-4.5 8.5ZM21.4 11.1A9.5 9.5 0 0 0 12 2.6a4.5 9.5 0 0 1 4.5 8.5ZM2.6 12.9A9.5 9.5 0 0 0 12 21.5a4.5 9.5 0 0 1-4.5-8.5ZM21.4 12.9A9.5 9.5 0 0 1 12 21.5a4.5 9.5 0 0 0 4.5-8.5ZM12 2.6a2.7 9.5 0 0 0-2.7 8.5h5.3A2.7 9.5 0 0 0 12 2.6ZM12 21.5a2.7 9.5 0 0 1-2.7-8.5h5.3A2.7 9.5 0 0 1 12 21.5Z"/>',
        // bench: the glyph flag
        bench: '<path class="ln" d="M7.2 20.5V4.3"/><path d="M7.8 4.1h10.9l-2 4.1l2 4.1H7.8Z"/>',
    };
    // Owned line drawings for names outside the ring catalog; generated from glyphs.js.
    const FALLBACK = Object.assign(Object.create(null), {
        'airplane': { glyph: '<path d="M12 3.2c0.9 0 1.4 0.9 1.4 2.4V9.8l7 4.2V15.4l-7-2.4V17.2l1.9 1.4V20L12 19.1l-3.3 0.9v-1.4l1.9-1.4v-4.2L3.6 15.4v-1.4L10.6 9.8V5.6C10.6 4.2 11.1 3.2 12 3.2Z"/>' },
        'alert': { glyph: '<path d="M12 4.5L3.6 18.8h16.9Z"/><path d="M12 10v3.7M12 16.5h0"/>' },
        'alert-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.5h.01"/>' },
        'align-left': { glyph: '<path d="M4 5.9h16.6M4 10h10.4M4 14.3h16.6M4 18.5h10.4"/>' },
        'archive': { glyph: '<rect x="3.5" y="4.8" width="17" height="4.7" rx="0.9"/><path d="M5.4 9.5v9.4a0.9 0.9 0 0 0 0.9 0.9h11.3a0.9 0.9 0 0 0 0.9-0.9V9.5M10.1 13.3h3.8"/>' },
        'arrow-down': { glyph: '<path d="M12 3.2v16.7M5.7 13.7l6.3 6.3l6.3-6.3"/>' },
        'arrow-left': { glyph: '<path d="M20.8 12H4M10.3 5.7l-6.3 6.3l6.3 6.3"/>' },
        'arrow-right': { glyph: '<path d="M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3"/>' },
        'arrow-up': { glyph: '<path d="M12 20.8V4M5.7 10.3l6.3-6.3l6.3 6.3"/>' },
        'arrows-h': { glyph: '<path d="M3.8 12h16.5M7.6 8.1l-3.9 3.9l3.9 3.9M16.4 8.1l3.9 3.9l-3.9 3.9"/>' },
        'at': { glyph: '<circle cx="12" cy="12" r="3.4"/><path d="M15.4 12v1.3a2.5 2.5 0 0 0 4.9 0V12a8.3 8.3 0 1 0-3.2 6.5"/>' },
        'back': { glyph: '<path d="M16.1 3.6l-8.4 8.4l8.4 8.4"/>' },
        'ban': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>' },
        'bell': { glyph: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/>' },
        'bell-ring': { glyph: '<path d="M12 3.5a1.22 1.22 0 0 1 1.22 1.22v0.47a5.44 5.44 0 0 1 4.22 5.25v3.38c0 0.84 0.28 1.59 0.84 2.25l0.75 0.84a0.75 0.75 0 0 1 -0.56 1.31H5.53a0.75 0.75 0 0 1 -0.56 -1.31l0.75 -0.84c0.56 -0.66 0.84 -1.41 0.84 -2.25v-3.38a5.44 5.44 0 0 1 4.22 -5.25v-0.47A1.22 1.22 0 0 1 12 3.5ZM9.94 18.97a2.16 2.16 0 0 0 4.13 0"/><path d="M3.84 9.31a8.63 8.63 0 0 1 2.34 -4.6M20.16 9.31a8.63 8.63 0 0 0 -2.34 -4.6"/>' },
        'binoculars': { glyph: '<rect x="4.4" y="7.4" width="6" height="12.8" rx="3"/><rect x="13.6" y="7.4" width="6" height="12.8" rx="3"/><path d="M10.4 10.2h3.2M10.4 15.8h3.2"/><path d="M6.9 7.4V5.7a1.6 1.6 0 0 1 3.2 0v1.7M13.9 7.4V5.7a1.6 1.6 0 0 1 3.2 0v1.7"/>' },
        'book': { glyph: '<path d="M5 5.7a1.9 1.9 0 0 1 1.9-1.9h12.1v14.9H6.8a1.9 1.9 0 0 0-1.9 1.9Z"/><path d="M5 18.7V5.7"/>' },
        'book-open': { glyph: '<path d="M12 6.3C10 4.8 7 4.3 3.5 4.9v13.2c3.5-0.6 6.5-0.1 8.5 1.4c2-1.5 5-2 8.5-1.4V4.9C17 4.3 14 4.8 12 6.3Z"/><path d="M12 6.3v13.2"/>' },
        'box': { glyph: '<path d="M3.6 7.9L11.9 3.9l8.4 3.9v8.4L11.9 20.1l-8.4-3.9Z"/><path d="M3.6 7.9L11.9 11.8l8.4-3.9M11.9 11.8v8.4M7.8 5.9l8.4 3.9"/>' },
        'brain': { glyph: '<path d="M9.2 4.2a2.8 2.8 0 0 0-2.8 2.8a2.8 2.8 0 0 0-1.9 4.8a2.8 2.8 0 0 0 1.9 4.8a2.8 2.8 0 0 0 5.6 1.1V5.8A1.9 1.9 0 0 0 9.2 4.2ZM14.8 4.2a2.8 2.8 0 0 1 2.8 2.8a2.8 2.8 0 0 1 1.9 4.8a2.8 2.8 0 0 1-1.9 4.8a2.8 2.8 0 0 1-5.6 1.1M12 5.8A1.9 1.9 0 0 1 14.8 4.2"/>' },
        'branch': { glyph: '<circle cx="6.7" cy="5.6" r="1.9"/><circle cx="6.7" cy="18.6" r="1.9"/><circle cx="17.9" cy="7.5" r="1.9"/><path d="M6.7 7.5v9.3M17.9 9.3c0 5.1-6 3.7-10.2 7.9"/>' },
        'bridge': { glyph: '<path d="M3.5 16h17M7 19.5V5M17 19.5V5"/><path d="M3.5 10c1.8 0 2.8-2.3 3.5-5c2.4 5.2 7.6 5.2 10 0c.7 2.7 1.7 5 3.5 5"/><path d="M12 10.9V16"/>' },
        'briefcase': { glyph: '<rect x="3.5" y="7.2" width="17" height="12.3" rx="1.9"/><path d="M9.2 7.2V5.7A1.4 1.4 0 0 1 10.6 4.3h2.8A1.4 1.4 0 0 1 14.8 5.7V7.2M3.5 12.3h7.1M13.4 12.3H20.5M10.6 11.4h2.8v2.4h-2.8Z"/>' },
        'bug': { glyph: '<rect x="7.2" y="6.2" width="9.6" height="13.3" rx="4.8"/><path d="M9.3 6.5a2.7 2.7 0 0 1 5.3 0M12 10.9v8.5M7.2 12H3.5M20.5 12h-3.7M7.6 8.3L4.6 5.6M16.4 8.3L19.4 5.6M7.6 16.3L4.6 18.9M16.4 16.3L19.4 18.9"/>' },
        'burst': { glyph: '<path d="M11.9 3.7L13.6 7.8L17.8 6.2L16.2 10.4L20.3 12.1L16.2 13.8L17.8 18L13.6 16.4L11.9 20.4L10.2 16.4L6 18L7.6 13.8L3.6 12.1L7.6 10.4L6 6.2L10.2 7.8Z"/>' },
        'busy': { glyph: '<path d="M4.6 12h0" stroke-width="4.2"/><path d="M12 12h0" stroke-width="4.2"/><path d="M19.4 12h0" stroke-width="4.2"/>' },
        'calendar': { glyph: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10.5h16M9 3.5v4M15 3.5v4"/>' },
        'camera': { glyph: '<path d="M3.5 8h3.4l1.8-2.8h6.6L17.1 8h3.4v11.5h-17Z"/><circle cx="12" cy="13.3" r="3.4"/>' },
        'camera-flip': { glyph: '<path d="M3.5 8h3.4l1.8-2.8h6.6L17.1 8h3.4v11.5h-17Z"/><path d="M15 12.6a3.1 3.1 0 0 0-5.6-1.2M9 14.4a3.1 3.1 0 0 0 5.6 1.2M9.3 9.5v2h2M14.7 17.5v-2h-2"/>' },
        'camera-off': { glyph: '<path d="M3.7 7.9h3.3l1.7-2.7h6.4L16.9 7.9h3.3v11.2h-16.5Z"/><circle cx="11.9" cy="13" r="3.3"/><path d="M3.7 3.5l16.5 16.5"/>' },
        'car': { glyph: '<path d="M3.5 15.8v-4.5L6.2 5.8h11.6l2.7 5.5V15.8Z"/><path d="M3.5 11.3h17M6.5 15.8v2.5M17.5 15.8v2.5M7.2 13.8h0M16.8 13.8h0"/>' },
        'card': { glyph: '<rect x="3.7" y="5.8" width="16.7" height="12.3" rx="1.8"/><path d="M3.7 10.3h16.7M6.7 14.6h3.5"/>' },
        'care': { glyph: '<path d="M12 10.6s-3.8-2.3-3.8-5a2.1 2.1 0 0 1 3.8-1.3a2.1 2.1 0 0 1 3.8 1.3c0 2.7-3.8 5-3.8 5Z"/><path d="M3.5 13.5v6.5M3.5 15h3.3l3.4 2.8h7.7a1.8 1.8 0 0 0 0-3.6h-4.1"/>' },
        'cart': { glyph: '<path d="M3.5 4.1h1.9l2.2 10.2h10.2L20.3 6.9H6.5"/><circle cx="9.1" cy="18.6" r="1.2"/><circle cx="16.5" cy="18.6" r="1.2"/>' },
        'cc': { glyph: '<rect x="3.5" y="5.4" width="17" height="13.2" rx="2.4"/><path d="M10.7 10.2a2.3 2.3 0 1 0 0 3.6M16.8 10.2a2.3 2.3 0 1 0 0 3.6"/>' },
        'chart': { glyph: '<path d="M3.9 3.4v16.7h16.7"/><path d="M7.7 14.5l3.6-4.1l3.2 2.7l5.2-6.3"/>' },
        'chat': { glyph: '<path d="M3.8 4.3h16.8v11.7H8l-4.2 4.2Z"/>' },
        'chat-off': { glyph: '<path d="M4.2 5.1h15.7v10.9H8l-4 4Z"/><path d="M3.7 3.7l16.7 16.7"/>' },
        'check': { glyph: '<path d="M3.7 12.1l5.4 5.4L20.4 6.1"/>' },
        'check-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12.4 2.8 2.8L16 9.6"/>' },
        'check-double': { glyph: '<path d="M3.6 11.7l3.6 3.6L14.6 7.7M11.1 15.2l0.9 0.9L20.4 7.7"/>' },
        'chevron': { glyph: '<path d="M7.9 3.6l8.4 8.4l-8.4 8.4"/>' },
        'chevrons-left': { glyph: '<path d="M10.9 19.3l-7.3-7.3l7.3-7.3M20.4 19.3l-7.3-7.3l7.3-7.3"/>' },
        'chevrons-right': { glyph: '<path d="M3.6 19.3l7.3-7.3l-7.3-7.3M13.1 19.3l7.3-7.3l-7.3-7.3"/>' },
        'child': { glyph: '<circle cx="12" cy="5.8" r="2.1"/><path d="M7.9 10.5L12 9.2l4.1 1.4M12 9.2v5.6M9.2 20.4l2.8-5.6l2.8 5.6"/>' },
        'chip': { glyph: '<rect x="7.3" y="7.3" width="9.4" height="9.4" rx="1.4"/><path d="M10.1 3.5v3.8M13.9 3.5v3.8M10.1 16.7v3.8M13.9 16.7v3.8M3.5 10.1h3.8M3.5 13.9h3.8M16.7 10.1h3.8M16.7 13.9h3.8"/>' },
        'circle': { glyph: '<circle cx="12" cy="12" r="8.5"/>' },
        'city': { glyph: '<path d="M3.5 19.7h17M5.4 19.7V8.3h4.7v11.3M10.1 19.7V3.6h5.7v16.1M15.8 19.7v-7.6h3.3v7.6M7.8 11.2h0M7.8 14.5h0M12.9 6.9h0M12.9 10.2h0M12.9 13.5h0"/>' },
        'clapper': { glyph: '<path d="M4 10.4h16.3v8.6a1 1 0 0 1-1 1h-14.4a1 1 0 0 1-1-1Z"/><path d="M4 10.4L3.4 7.2l15.7-2.9l0.7 3.3ZM8.5 6.3l2.2 3.2M13.3 5.4l2.2 3.2"/>' },
        'clipboard': { glyph: '<rect x="5.7" y="5" width="12.6" height="15.5" rx="1.9"/><path d="M9.1 5V3.5h5.8V5M9.1 10.8h5.8M9.1 14.7h3.9"/>' },
        'clipboard-check': { glyph: '<rect x="5.7" y="4.9" width="12.6" height="15.5" rx="1.9"/><path d="M9.1 4.9V3.5h5.8V4.9M9.1 13.2l1.9 1.9l3.9-3.9"/>' },
        'clock': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>' },
        'close': { glyph: '<path d="M3.7 3.7l16.7 16.7M20.4 3.7L3.7 20.4"/>' },
        'cloud': { glyph: '<path d="M7.8 17.6h8.9a3.4 3.4 0 0 0 0.5-7A5.2 5.2 0 0 0 6.9 10.1A3.7 3.7 0 0 0 7.8 17.6Z"/>' },
        'cloud-off': { glyph: '<path d="M7.5 17.6h9.5a3.8 3.8 0 0 0 0.5-7.5A5.7 5.7 0 0 0 6.4 9.6A4.1 4.1 0 0 0 7.5 17.6Z"/><path d="M4 3.9l16.1 16.1"/>' },
        'code': { glyph: '<path d="M7.8 7.8l-4.2 4.2l4.2 4.2M16.2 7.8l4.2 4.2l-4.2 4.2M14.2 4.6l-4.2 14.8"/>' },
        'coin': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2-.4-2.5-1.2M12 6.5v11"/>' },
        'columns': { glyph: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15M3.5 9h17"/>' },
        'commit': { glyph: '<circle cx="12" cy="12" r="3.4"/><path d="M3.5 12h5.1M15.4 12H20.5"/>' },
        'compass': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z"/>' },
        'compress': { glyph: '<path d="M8.8 3.5v5.3H3.5M15.2 3.5v5.3h5.3M8.8 20.5v-5.3H3.5M15.2 20.5v-5.3h5.3"/>' },
        'computer': { glyph: '<rect x="3.5" y="4.5" width="17" height="11.3" rx="1.9"/><path d="M8.2 19.7h7.6M12 15.9v3.8"/>' },
        'contrast': { glyph: '<circle cx="11.7" cy="12" r="8.4"/><path d="M11.7 3.6v16.7M11.7 7.9h6.5M11.7 12h8.4M11.7 16.2h6.5"/>' },
        'cookie': { glyph: '<path d="M20.6 12.3a8.4 8.4 0 1 1-8.9-8.9a3 3 0 0 0 3.9 3.5a3 3 0 0 0 4.9 5.3Z"/><path d="M8.8 9.4h0M12.2 13.8h0M8.3 15.3h0M15.7 15.3h0"/>' },
        'copy': { glyph: '<rect x="8" y="8" width="12.5" height="12.5" rx="2.1"/><path d="M16.3 8V5.8a2.1 2.1 0 0 0-2.1-2.1H5.8a2.1 2.1 0 0 0-2.1 2.1v8.4a2.1 2.1 0 0 0 2.1 2.1h2.1"/>' },
        'couch': { glyph: '<path d="M5.4 10.1V7.2a1.9 1.9 0 0 1 1.9-1.9h9.4a1.9 1.9 0 0 1 1.9 1.9v2.8"/><path d="M3.5 11.9a1.9 1.9 0 0 1 3.8 0v1.4h9.4V11.9a1.9 1.9 0 0 1 3.8 0v4.7H3.5ZM5.4 16.7v1.9M18.6 16.7v1.9"/>' },
        'cpu': { glyph: '<rect x="7" y="7" width="10" height="10" rx="1.6"/><rect x="10.4" y="10.4" width="3.2" height="3.2" rx="0.6"/><path d="M9.5 3.5v3.5M14.5 3.5v3.5M9.5 17v3.5M14.5 17v3.5M3.5 9.5h3.5M3.5 14.5h3.5M17 9.5h3.5M17 14.5h3.5"/>' },
        'crown': { glyph: '<path d="M3.5 8.3L7.8 12L11.9 5.5l4.2 6.5l4.2-3.7L18.4 18.1H5.4Z"/>' },
        'cubes': { glyph: '<path d="M12 3.2L8.1 5.2v4.4l3.9 2l3.9-2V5.2ZM7.6 11.6L3.6 13.6v4.4l3.9 2l3.9-2V13.6ZM16.4 11.6l-3.9 2v4.4l3.9 2l3.9-2V13.6Z"/>' },
        'database': { glyph: '<ellipse cx="12" cy="6.4" rx="6.6" ry="2.8"/><path d="M5.4 6.4v11.3c0 1.6 2.9 2.8 6.6 2.8s6.6-1.2 6.6-2.8V6.4M5.4 12c0 1.6 2.9 2.8 6.6 2.8s6.6-1.2 6.6-2.8"/>' },
        'dice': { glyph: '<rect x="3.7" y="3.6" width="16.7" height="16.7" rx="3"/><path d="M8.6 8.6h0M15.5 8.6h0M12.1 12h0M8.6 15.4h0M15.5 15.4h0" stroke-width="2.6"/>' },
        'dish': { glyph: '<path d="M3.8 9.2A10.9 10.9 0 0 0 14.8 20.2Z"/><path d="M9 15l5.2-5.2M14.8 3.4a5.8 5.8 0 0 1 5.8 5.8M14.8 7.5a1.8 1.8 0 0 1 1.8 1.8"/>' },
        'dollar': { glyph: '<path d="M15.7 8C15 6.6 13.7 5.6 12 5.6C9.6 5.6 8.3 6.9 8.3 8.5s1.6 2.5 3.7 2.8s3.7 1.3 3.7 3.1s-1.5 3-3.7 3c-1.8 0-3.2-0.9-3.7-2.4M12 3.7v16.7"/>' },
        'donate': { glyph: '<circle cx="11.9" cy="8.4" r="5.2"/><path d="M11.9 6v4.3M3.7 15.6h16.5V20H3.7ZM8.3 17.7h7.2"/>' },
        'door': { glyph: '<path d="M13.7 4.7L6.3 3.2v16.7l7.5-1.4ZM13.7 5.1h3.3a0.9 0.9 0 0 1 0.9 0.9v14M3.5 20h16.7M11 11.6h0"/>' },
        'down': { glyph: '<path d="M3.6 7.9l8.4 8.4l8.4-8.4"/>' },
        'download': { glyph: '<path d="M12 3.2v11.5M6.8 9.5l5.2 5.2l5.2-5.2M4.7 20h14.7"/>' },
        'drive': { glyph: '<rect x="3.5" y="12.3" width="17" height="6.6" rx="1.9"/><path d="M3.9 12.3L6.8 4.7h10.4l2.8 7.6M16.7 15.6h0M13.8 15.6h0"/>' },
        'drop': { glyph: '<path d="M12 3.5s5.9 6.4 5.9 10.8a5.9 5.9 0 0 1-11.8 0c0-4.4 5.9-10.8 5.9-10.8Z"/>' },
        'ear': { glyph: '<path d="M6.2 9.5a5.7 5.7 0 1 1 10.8 2.4c-0.9 1.9-3.1 3-3.1 5.2a3.4 3.4 0 0 1-6.5 1.6"/><path d="M9.7 9.9a2.4 2.4 0 1 1 3.8 1.5"/>' },
        'enter': { glyph: '<path d="M13.8 3.6h4.1a2.1 2.1 0 0 1 2.1 2.1v12.5a2.1 2.1 0 0 1-2.1 2.1h-4.1M9.5 7.9l4.1 4.1l-4.1 4.1M13.8 12H3.2"/>' },
        'eraser': { glyph: '<path d="M14.3 4.4l5.5 5.5l-9 9H6.6l-2.6-2.6a1.5 1.5 0 0 1 0-2.1Z"/><path d="M9.3 9.4l5.5 5.5M10.8 18.9H20.3"/>' },
        'expand': { glyph: '<path d="M3.5 8.8V3.5h5.3M20.5 8.8V3.5h-5.3M3.5 15.2v5.3h5.3M20.5 15.2v5.3h-5.3"/>' },
        'eye': { glyph: '<path d="M3.5 12S6.6 6.2 12 6.2S20.5 12 20.5 12S17.4 17.8 12 17.8S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="2.7"/>' },
        'eye-off': { glyph: '<path d="M10.6 6.1c0.5-0.1 0.9-0.1 1.4-0.1c5.2 0 8.5 6 8.5 6s-0.6 1.1-1.7 2.4M6.9 7.6C4.7 9.2 3.5 12 3.5 12s3.3 6 8.5 6c1.6 0 3-0.5 4.2-1.2"/><path d="M10 10a2.8 2.8 0 0 0 4 4M4.5 4.5l15 15"/>' },
        'fast-forward': { glyph: '<path d="M4 6.4v11.2L11.6 12ZM13.1 6.4v11.2L20.7 12Z"/>' },
        'file': { glyph: '<path d="M6.4 3.5h7.6l3.8 3.8v13.2H6.4Z"/><path d="M13.9 3.5v3.8h3.8"/>' },
        'file-code': { glyph: '<path d="M13.9 3.5H7.4a1.9 1.9 0 0 0-1.9 1.9v13a1.9 1.9 0 0 0 1.9 1.9h9.3a1.9 1.9 0 0 0 1.9-1.9V8.2Z"/><path d="M13.9 3.5v4.6h4.6M10.1 12.4L8.3 14.3l1.9 1.9M13.9 12.4l1.9 1.9l-1.9 1.9"/>' },
        'film': { glyph: '<rect x="3.5" y="4.4" width="17" height="15.1" rx="1.9"/><path d="M7.7 4.4v15.1M16.3 4.4v15.1M3.5 9.2h4.3M3.5 14.8h4.3M16.3 9.2H20.5M16.3 14.8H20.5"/>' },
        'filter': { glyph: '<path d="M3.5 6h17M6.7 12.4h10.6M9.9 18.7h4.2"/>' },
        'finish': { glyph: '<path d="M5.2 20.7V4"/><rect x="5.2" y="4.6" width="13.9" height="8.6" rx="1"/><path d="M5.2 8.8h13.9M9.6 4.6v8.6M14.3 4.6v8.6"/>' },
        'fire': { glyph: '<path d="M12 20.5a6.8 6.8 0 0 0 6.8-6.8c0-4.3-2.9-6.8-4.2-10.1c-2 2.3-2.6 4.5-2.6 4.5S10.7 5.8 9.5 3.8C7 6.6 5.2 10 5.2 13.7a6.8 6.8 0 0 0 6.8 6.8Z"/>' },
        'fish': { glyph: '<path d="M9 12c1.8-3.2 4.3-4.8 7.1-4.8c2.6 0 4.2 2 4.9 4.8c-0.7 2.8-2.3 4.8-4.9 4.8c-2.8 0-5.3-1.6-7.1-4.8Z"/><path d="M9 12L4.2 8.6M9 12l-4.8 3.4M17.3 10.6h0.01"/>' },
        'fist': { glyph: '<path d="M6.4 10.1V6.4a1.6 1.6 0 0 1 3.2 0V9.1M9.5 8.5v-3.2a1.6 1.6 0 0 1 3.2 0v3.2M12.6 8.5v-2.1a1.6 1.6 0 0 1 3.2 0V9.1M15.7 9.1V8a1.6 1.6 0 0 1 3.2 0v5.2a7.3 7.3 0 0 1-7.3 7.3H11.1a5.7 5.7 0 0 1-5.7-5.7V12.3A2.1 2.1 0 0 1 7.4 11.2h2.1a1.6 1.6 0 0 1 0 3.2H8"/>' },
        'flag': { glyph: '<path d="M6.7 20.7V4M6.7 4h10.8l-2 3.9l2 3.9H6.7"/>' },
        'flame': { glyph: '<path d="M12 20c3.3 0 5.6-2.3 5.6-5.3c0-3.9-4.1-7.2-5.6-11.4c-1.5 4.2-5.6 7.6-5.6 11.4C6.4 17.8 8.6 20 12 20Z"/><path d="M12 16.7c1.3 0 2.3-0.9 2.3-2.2c0-1.3-1.1-2.5-2.3-3.9c-1.1 1.5-2.3 2.6-2.3 3.9c0 1.2 0.9 2.2 2.3 2.2Z"/>' },
        'flask': { glyph: '<path d="M9.5 3.2h4.9M10 3.2V9.2L4.9 17.7a1.5 1.5 0 0 0 1.3 2.3h11.6a1.5 1.5 0 0 0 1.3-2.3L14 9.2V3.2"/><path d="M7.3 14.6h9.5"/>' },
        'focus': { glyph: '<circle cx="12" cy="12" r="2.8"/><path d="M3.5 9V5.9A2.4 2.4 0 0 1 5.9 3.5H9M15 3.5h3.1A2.4 2.4 0 0 1 20.5 5.9V9M20.5 15v3.1a2.4 2.4 0 0 1-2.4 2.4H15M9 20.5H5.9A2.4 2.4 0 0 1 3.5 18.1V15"/>' },
        'folder': { glyph: '<path d="M3.8 7.3a1.9 1.9 0 0 1 1.9-1.9h3.6l1.9 1.9h7.4a1.9 1.9 0 0 1 1.9 1.9v7.4a1.9 1.9 0 0 1-1.9 1.9H5.8a1.9 1.9 0 0 1-1.9-1.9Z"/>' },
        'folder-tree': { glyph: '<path d="M4.1 3.3v13.2a1 1 0 0 0 1 1H9.7M4.1 8.3H9.7"/><path d="M10.2 5.3h3.1l1 1.5h5.6V10.9h-9.7ZM10.2 14.5h3.1l1 1.5h5.6V20.1h-9.7Z"/>' },
        'food': { glyph: '<path d="M8.2 4v6.5M6.3 4v4.2a1.9 1.9 0 0 0 3.7 0V4M8.2 10.5v10.2M17.5 20.8V4c-1.9 1.1-3 3.3-3 6.5v2.8H17.5"/>' },
        'forward': { glyph: '<path d="M7.9 3.6l8.4 8.4l-8.4 8.4"/>' },
        'game': { glyph: '<rect x="3.7" y="7.2" width="16.7" height="9.7" rx="4.4"/><path d="M7.6 10.7v2.7M6.4 12h2.7M15.1 11.6h0M17.4 12.9h0"/>' },
        'gauge': { glyph: '<path d="M3.6 16.9a8.4 8.4 0 1 1 16.7 0"/><path d="M11.9 13.2l4.1-5.7"/><circle cx="11.9" cy="13.2" r="1.4"/>' },
        'gavel': { glyph: '<path d="M13.7 4.1l5.1 5.1M10.5 7.4l5.1 5.1M12.1 5.8l-5.6 5.6l5 5l5.6-5.6M3.5 19.5l5.9-5.9M13.7 19.5h6.5"/>' },
        'gear': { glyph: '<path d="M10.45 5.74L10.67 3.62A8.48 8.48 0 0 1 13.33 3.62L13.55 5.74A6.45 6.45 0 0 1 15.33 6.47L16.98 5.14A8.48 8.48 0 0 1 18.86 7.02L17.53 8.67A6.45 6.45 0 0 1 18.26 10.45L20.38 10.67A8.48 8.48 0 0 1 20.38 13.33L18.26 13.55A6.45 6.45 0 0 1 17.53 15.33L18.86 16.98A8.48 8.48 0 0 1 16.98 18.86L15.33 17.53A6.45 6.45 0 0 1 13.55 18.26L13.33 20.38A8.48 8.48 0 0 1 10.67 20.38L10.45 18.26A6.45 6.45 0 0 1 8.67 17.53L7.02 18.86A8.48 8.48 0 0 1 5.14 16.98L6.47 15.33A6.45 6.45 0 0 1 5.74 13.55L3.62 13.33A8.48 8.48 0 0 1 3.62 10.67L5.74 10.45A6.45 6.45 0 0 1 6.47 8.67L5.14 7.02A8.48 8.48 0 0 1 7.02 5.14L8.67 6.47A6.45 6.45 0 0 1 10.45 5.74Z"/><circle cx="12" cy="12" r="2.4"/>' },
        'gem': { glyph: '<path d="M6.8 4.9h10.3L20.2 9.5l-8.3 10.3L3.6 9.5Z"/><path d="M3.6 9.5h16.7M9.6 4.9L8.1 9.5l3.8 10.3M14.2 4.9L15.7 9.5l-3.8 10.3"/>' },
        'ghost': { glyph: '<path d="M4.7 20V10.6a7.3 7.3 0 0 1 14.7 0v9.4l-2.4-1.9l-2.5 1.9l-2.4-1.9L9.6 20l-2.5-1.9Z"/><path d="M9.4 10.1h0M14.6 10.1h0"/>' },
        'gift': { glyph: '<rect x="4.45" y="8.15" width="15.1" height="10.4" rx="0.9"/><path d="M3.5 8.15h17M12 8.15v10.4M12 8.15c-1.4-2.8-4.7-3.8-4.7-1.4S12 8.15 12 8.15s4.7 1 4.7-1.4S13.4 5.35 12 8.15"/>' },
        'globe': { glyph: '<circle cx="11.9" cy="11.9" r="8.3"/><path d="M3.6 11.9h16.7M11.9 3.6c2.7 2.7 2.7 13.9 0 16.7M11.9 3.6c-2.7 2.7-2.7 13.9 0 16.7"/>' },
        'gpu': { glyph: '<rect x="3.5" y="5.5" width="14.4" height="10" rx="1.6"/><circle cx="8.2" cy="10.5" r="2.8"/><path d="M8.2 8.3v4.4M6 10.5h4.4"/><path d="M17.9 8h2.6v5h-2.6M3.5 15.5v2.5"/>' },
        'grid': { glyph: '<rect x="3.5" y="3.5" width="7.4" height="7.4" rx="1.6"/><rect x="13.1" y="3.5" width="7.4" height="7.4" rx="1.6"/><rect x="3.5" y="13.1" width="7.4" height="7.4" rx="1.6"/><rect x="13.1" y="13.1" width="7.4" height="7.4" rx="1.6"/>' },
        'grip': { glyph: '<path d="M8.3 4.5h0M15.8 4.5h0M8.3 12h0M15.8 12h0M8.3 19.5h0M15.8 19.5h0" stroke-width="3.8"/>' },
        'group': { glyph: '<path d="M3.5 7.3V3.5h3.8M16.7 3.5h3.8v3.8M20.5 16.7v3.8h-3.8M7.3 20.5H3.5v-3.8"/><rect x="7.3" y="7.3" width="5.7" height="4.7" rx="0.9"/><rect x="11.1" y="12" width="5.7" height="4.7" rx="0.9"/>' },
        'hammer': { glyph: '<path d="M13.1 3.7L19.3 9.9l-2.7 2.7l-6.2-6.2Z"/><path d="M13.6 9.4L5 18.1a1.3 1.3 0 0 0 1.9 1.9l8.6-8.6"/>' },
        'hand': { glyph: '<path d="M9.9 13.6V6.2a1.5 1.5 0 0 1 3 0V11.7M12.8 10.7V5.3a1.5 1.5 0 0 1 3 0V11.7M15.8 11.2V6.7a1.5 1.5 0 0 1 3 0v6.9c0 3.9-2.5 6.9-6.4 6.9c-2.6 0-4.1-1.3-5.6-3.5L4.9 14.2a1.5 1.5 0 0 1 2.4-1.8L9.9 15.6"/>' },
        'handshake': { glyph: '<path d="M3.6 9.9v5.3M20.3 9.9v5.3"/><path d="M3.6 10.8h2.2l3.5-2.7l2.9 1.3L14.5 8.2l3.5 2.7h2.2"/><path d="M5.7 10.8l5.6 5.6a1.4 1.4 0 0 0 2-2M18 10.8l-4.7 4.5M17.5 12.8l-4-4l-2.3 2.1a1.3 1.3 0 0 1-1.9-1.9l1.9-2"/>' },
        'hash': { glyph: '<path d="M5 9h15M4 15h15M10 3.5 8 20.5M16 3.5l-2 17"/>' },
        'heading': { glyph: '<path d="M5.6 3.5v17M18.4 3.5v17M5.6 12h12.7M3.5 3.5h4.2M16.2 3.5h4.2M3.5 20.5h4.2M16.2 20.5h4.2"/>' },
        'heading-small': { glyph: '<path d="M3.5 6.5v11M11.5 6.5v11M3.5 12h8M15.2 7h5.1l-3.1 4.4a3 3 0 1 1-2.6 4.7"/>' },
        'headphones': { glyph: '<path d="M4.4 13.9v-2.8a7.5 7.5 0 0 1 14.9 0v2.8"/><rect x="3.5" y="13" width="4.2" height="6" rx="1.4"/><rect x="16.1" y="13" width="4.2" height="6" rx="1.4"/>' },
        'heart': { glyph: '<path d="M12 20.4C12 20.4 3.52 15.24 3.52 8.55A4.83 4.83 0 0 1 12 5.27A4.83 4.83 0 0 1 20.48 8.55C20.48 15.24 12 20.4 12 20.4Z"/>' },
        'heart-broken': { glyph: '<path d="M11.9 20.3s-8.1-5.1-8.1-11.6a4.6 4.6 0 0 1 8.1-3A4.6 4.6 0 0 1 20 9.2c0 6.5-8.1 11.6-8.1 11.6Z"/><path d="M11.9 5.8L10 9.8l3.5 2.3l-1.6 3.9"/>' },
        'heart-pulse': { glyph: '<path d="M19 12.3c-1.7 3.6-7 6.7-7 6.7s-5.3-3.1-7-6.7M4.3 9.7A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.7 2.2"/><path d="M3.5 11.9h4l1.3-2.2l2.2 4.5l1.8-3.1h7.6"/>' },
        'help': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.8M12 17h.01"/>' },
        'history': { glyph: '<path d="M3.8 12.1a8.3 8.3 0 1 0 2.5-5.9L3.8 8.5M3.8 4.2v4.2h4.2"/><path d="M12 7.9v4.3l3.1 1.9"/>' },
        'home': { glyph: '<path d="M3.6 10.6L12 3.3l8.4 7.3v8.4a1 1 0 0 1-1 1h-4.2v-6.3h-6.3v6.3H4.7a1 1 0 0 1-1-1Z"/>' },
        'hot-tub': { glyph: '<circle cx="8.6" cy="5.8" r="1.7"/><path d="M3.8 11.9h16.6v3.3a4.2 4.2 0 0 1-4.2 4.2h-8.4A4.2 4.2 0 0 1 3.8 15.2ZM6.8 11.9v-1.4A2.4 2.4 0 0 1 8.9 8.2H9.4M13.7 9.5c0.8-0.9-0.8-1.9 0-2.8M17.3 9.5c0.8-0.9-0.8-1.9 0-2.8"/>' },
        'hourglass': { glyph: '<path d="M6 3.5h12M6 20.5h12M7.5 3.5c0 4.5 4.5 5.5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5.5-4.5 8.5s4.5 4 4.5 8.5"/>' },
        'id': { glyph: '<rect x="3.7" y="5.5" width="16.7" height="13" rx="1.9"/><circle cx="9.2" cy="11" r="1.9"/><path d="M6.4 15.6c0.5-1.4 1.6-2.2 2.8-2.2s2.4 0.8 2.8 2.2M14.8 10.1h2.8M14.8 13.4h2.8"/>' },
        'idea': { glyph: '<path d="M9.1 17.6h5.8M10.1 20.5h3.9M8.7 14.3A5.8 5.8 0 1 1 15.2 14.3c-0.7 0.6-1.4 1.5-1.4 2.3h-3.9c0-0.9-0.7-1.7-1.4-2.3Z"/>' },
        'image': { glyph: '<rect x="3.5" y="5.4" width="16.7" height="13" rx="2.8"/><circle cx="9.1" cy="10" r="1.5"/><path d="M20.3 15.6l-4.7-4.7l-7.4 7.4"/>' },
        'inbox': { glyph: '<path d="M3.5 12.7L5.9 4.8h12.1l2.4 7.9V17.8a0.9 0.9 0 0 1-0.9 0.9H4.4a0.9 0.9 0 0 1-0.9-0.9ZM3.5 12.7h4.6l1.4 2.4h4.6l1.4-2.4h4.6"/>' },
        'infinity': { glyph: '<path d="M12 12c-1.8-2.4-3.3-3.6-4.9-3.6a3.6 3.6 0 0 0 0 7.2c1.6 0 3.1-1.2 4.9-3.6Zm0 0c1.8 2.4 3.3 3.6 4.9 3.6a3.6 3.6 0 0 0 0-7.2c-1.6 0-3.1 1.2-4.9 3.6Z"/>' },
        'info': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>' },
        'invite': { glyph: '<circle cx="9.2" cy="8.2" r="2.9"/><path d="M3.8 18.8c0-3 2.4-4.8 5.3-4.8s5.3 2 5.3 4.8M17.9 8.2v5.3M15.3 10.9h5.3"/>' },
        'joystick': { glyph: '<path d="M4.3 19.6h15.4l-2.6-7.3H6.9Z"/><path d="M12 12.3V7.6"/><circle cx="12" cy="5.4" r="2.1"/><circle cx="8.3" cy="16.6" r="1.1"/><circle cx="15.7" cy="16.6" r="1.1"/>' },
        'key': { glyph: '<circle cx="8.1" cy="15.9" r="4.3"/><path d="M11.1 12.9l9.4-9.4M16.8 7.3l3.2 3.2M14.6 9.4l2.2 2.2"/>' },
        'keyboard': { glyph: '<rect x="3.5" y="6.6" width="17" height="10.7" rx="1.8"/><path d="M6.6 10.2h0M9.3 10.2h0M12 10.2h0M14.7 10.2h0M17.4 10.2h0M8.4 13.8h7.2"/>' },
        'language': { glyph: '<path d="M4.6 5.4h8.4M8.8 3.6v1.9M6.4 5.4c0.5 2.8 2.3 5.6 5.6 7M11.1 5.4c-0.6 3.2-2.6 6.3-6 7.9M12 20.3l3.7-8.4l3.7 8.4M13.3 17.5h4.8"/>' },
        'laugh': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M8 13.5h8a4 4 0 0 1-8 0ZM7.5 8.6l2.2 1.2-2.2 1.2M16.5 8.6l-2.2 1.2 2.2 1.2"/>' },
        'layers': { glyph: '<path d="M12 5.4l8.3 4.6l-8.3 4.6l-8.3-4.6Z"/><path d="M3.8 14l8.3 4.6l8.3-4.6"/>' },
        'layers-plus': { glyph: '<path d="M3.8 9.8l8.2-4.8l8.2 4.8M3.8 14l8.2 4.8l4.8-2.8"/><path d="M18.6 14.4v5M16.1 16.9h5"/>' },
        'leaf': { glyph: '<path d="M3.8 20.1c0-9.5 5.6-15.2 16.7-16.7c-1 11.1-6.7 16.7-16.7 16.7ZM3.8 20.1l8.9-8.9"/>' },
        'leave': { glyph: '<path d="M12.7 3.5h4.2a2.1 2.1 0 0 1 2.1 2.1v12.7a2.1 2.1 0 0 1-2.1 2.1h-4.2M8.5 16.2l-4.2-4.2l4.2-4.2M4.2 12h10.6"/>' },
        'lifebuoy': { glyph: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.8"/><path d="M6 6l3.4 3.4M14.6 14.7l3.4 3.4M18 6l-3.4 3.4M9.4 14.7l-3.4 3.4"/>' },
        'link': { glyph: '<path d="M9.9 14.1a4.3 4.3 0 0 0 6.1 0l3.2-3.2a4.3 4.3 0 0 0-6.1-6.1l-1.1 1.1M14.1 9.9a4.3 4.3 0 0 0-6.1 0l-3.2 3.2a4.3 4.3 0 0 0 6.1 6.1l1.1-1.1"/>' },
        'link-off': { glyph: '<path d="M10 13.8a4 4 0 0 0 5.6 0l2.9-2.9a4 4 0 0 0-5.6-5.6l-1 1M13.8 10a4 4 0 0 0-5.6 0l-2.9 2.9a4 4 0 0 0 5.6 5.6l1-1"/><path d="M3.6 3.6l16.7 16.7"/>' },
        'list': { glyph: '<path d="M8.2 5.5h11.9M8.2 12h11.9M8.2 18.5h11.9M3.3 5.5h0M3.3 12h0M3.3 18.5h0"/>' },
        'list-ordered': { glyph: '<path d="M9.7 6.8h10.8M9.7 12.8h10.8M9.7 18.8h10.8M3.8 5.4L4.7 5v4.4M3.8 9.3h2M3.8 13.7a1 1 0 0 1 2 0.3c0 1.1-2 1.7-2 2.7h2.2"/>' },
        'live': { glyph: '<circle cx="12" cy="12" r="2"/><path d="M8.6 8.45a4.9 4.9 0 0 0 0 7.1M15.4 8.45a4.9 4.9 0 0 1 0 7.1M6.3 6.05a8.1 8.1 0 0 0 0 11.9M17.7 6.05a8.1 8.1 0 0 1 0 11.9"/>' },
        'lock': { glyph: '<rect x="4.7" y="10.7" width="14.5" height="9.4" rx="2.1"/><path d="M7.8 10.7V7.5a4 4 0 0 1 8.3 0v3.2"/>' },
        'lungs': { glyph: '<path d="M12 3.5v8M12 9.4l-3 2.1M12 9.4l3 2.1M8.4 6.5C5.6 6.5 3.5 10.4 3.5 15.2c0 2.8 1.1 4.8 3.2 4.8s2.7-2.1 2.7-4.8V8.3M15.6 6.5C18.4 6.5 20.5 10.4 20.5 15.2c0 2.8-1.1 4.8-3.2 4.8s-2.7-2.1-2.7-4.8V8.3"/>' },
        'mail': { glyph: '<rect x="3.5" y="5.5" width="17" height="13.2" rx="1.9"/><path d="M4.4 7.4l7.6 5.7l7.6-5.7"/>' },
        'map': { glyph: '<path d="M9.1 4.6L3.5 6.5v13l5.6-1.9l5.6 1.9l5.6-1.9V4.6l-5.6 1.9Z"/><path d="M9.1 4.6v13M14.7 6.5v13"/>' },
        'mask': { glyph: '<path d="M3.5 7c3 1.3 5.8 1.8 8.5 1.8S17.5 8.3 20.5 7c0 6-2.5 10-5 10-1.4 0-2-1.5-3.5-1.5S9.9 17 8.5 17c-2.5 0-5-4-5-10Z"/><path d="M7.5 11.5h2M14.5 11.5h2"/>' },
        'medical': { glyph: '<rect x="3.5" y="7.1" width="17" height="12.3" rx="1.9"/><path d="M9.2 7.1V5.2a0.9 0.9 0 0 1 0.9-0.9h3.8a0.9 0.9 0 0 1 0.9 0.9v1.9M12 10.4v5.7M9.2 13.3h5.7"/>' },
        'megaphone': { glyph: '<path d="M3.6 9.5v4a1 1 0 0 0 1 1H7.1l9 4.5v-15L7.1 8.5H4.5a1 1 0 0 0-1 1Z"/><path d="M7.1 14.5l1.3 5h2.4L10.1 15.1M19.1 9a3.2 3.2 0 0 1 0 5"/>' },
        'members': { glyph: '<circle cx="9.2" cy="7.9" r="3"/><path d="M3.6 19.1c0-3.1 2.6-5.1 5.6-5.1s5.6 2.1 5.6 5.1M15.7 5a3 3 0 0 1 0 5.9M17.6 14.3c1.8 0.6 2.8 2.3 2.8 4.8"/>' },
        'memory': { glyph: '<rect x="3.5" y="5.5" width="17" height="7.5" rx="1.2"/><path d="M3.5 15v3.5M6.6 15v3.5M9.7 15v3.5M12.8 15v3.5M15.9 15v3.5M19 15v3.5"/><path d="M6.7 8h4.8M6.7 10.8h3M13.4 8h3.9M13.4 10.8h2.4"/>' },
        'menu': { glyph: '<path d="M3.5 6.7h17M3.5 12h17M3.5 17.3h17"/>' },
        'mic': { glyph: '<rect x="9.2" y="3.5" width="5.7" height="10.4" rx="2.8"/><path d="M5.4 11.1a6.6 6.6 0 0 0 13.2 0M12 17.7v2.8"/>' },
        'mic-off': { glyph: '<rect x="9.2" y="3.6" width="5.7" height="10.4" rx="2.8"/><path d="M5.5 11.1a6.6 6.6 0 0 0 11 5M18.7 11.1c0 0.8-0.1 1.5-0.4 2.2M12.1 17.7v2.8M4.5 4.5l15.1 15.1"/>' },
        'microscope': { glyph: '<path d="M3.4 19.9h17.2M6.2 19.9v-3.4h5.8v3.4M9.2 16.5h8.6M14.1 16.5V7.4M14.1 7.4a4 4 0 0 1 4-4h1.2M19.3 3.4v4.8M9.9 9.9h3.6"/>' },
        'minus': { glyph: '<path d="M3.5 12h17"/>' },
        'minus-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>' },
        'money': { glyph: '<rect x="3.5" y="6.6" width="17" height="10.7" rx="1.8"/><circle cx="12" cy="12" r="2.2"/><path d="M6.6 9.8v0M17.4 14.2v0"/>' },
        'moon': { glyph: '<path d="M20.5 14.6A8.6 8.6 0 1 1 9.4 3.5a6.9 6.9 0 0 0 11.2 11.2Z"/>' },
        'more': { glyph: '<circle cx="5.2" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.8" cy="12" r="1.6"/>' },
        'mountain': { glyph: '<path d="M3.6 17.5L9.3 6l3.7 6.3L15.5 9.1L20.3 17.5Z"/>' },
        'move': { glyph: '<path d="M11.9 3.6v16.7M3.6 11.9h16.7M9 6.5l2.9-2.9l2.9 2.9M9 17.3l2.9 2.9l2.9-2.9M6.5 9l-2.9 2.9l2.9 2.9M17.3 9l2.9 2.9l-2.9 2.9"/>' },
        'mug': { glyph: '<path d="M4.8 9.1h11v7a4 4 0 0 1-4 4h-3a4 4 0 0 1-4-4Z"/><path d="M15.8 10.5H17.3a2.5 2.5 0 0 1 0 5h-1.5M8.3 3.5c-0.8 1 0.8 2 0 3M11.8 3.5c-0.8 1 0.8 2 0 3"/>' },
        'music': { glyph: '<path d="M8.6 17.7V5.6l11.1-2.1v12.2"/><circle cx="6" cy="17.7" r="2.6"/><circle cx="17.2" cy="15.7" r="2.6"/>' },
        'mute': { glyph: '<path d="M3.9 9.4h3.6L12.2 5.8v12.4l-4.6-3.6H3.9Z"/><path d="M16.3 9.9l4.1 4.1M20.5 9.9l-4.1 4.1"/>' },
        'news': { glyph: '<path d="M3.5 3.5h13.8v14.9a2.1 2.1 0 0 0 2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1Z"/><path d="M17.3 7.7h3.2v10.6a2.1 2.1 0 0 1-2.1 2.1M7.2 7.7h6.4M7.2 11.5h6.4M7.2 15.2h3.7"/>' },
        'nodes': { glyph: '<circle cx="12" cy="5.4" r="2.1"/><circle cx="5.8" cy="17.9" r="2.1"/><circle cx="18.2" cy="17.9" r="2.1"/><path d="M11 7.4L6.8 15.9M13 7.4l4.3 8.6M7.9 17.9h8.3"/>' },
        'open': { glyph: '<path d="M14 3.8h6.3v6.3M20.2 3.8l-9.4 9.4M18.2 14.2v4.2a2.1 2.1 0 0 1-2.1 2.1H5.6a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4.2"/>' },
        'palette': { glyph: '<path d="M12.2 3.8a8.4 8.4 0 1 0 0 16.8c1.1 0 1.7-0.9 1.7-1.6c0-1.1-0.9-1.5-0.9-2.6s0.9-1.6 1.9-1.6H16.9a3.7 3.7 0 0 0 3.7-3.7C20.6 7.2 16.9 3.8 12.2 3.8Z"/><circle cx="8" cy="11.4" r="1.1"/><circle cx="10.3" cy="7.9" r="1.1"/><circle cx="14.5" cy="7.9" r="1.1"/>' },
        'parking': { glyph: '<rect x="3.7" y="3.7" width="16.7" height="16.7" rx="3"/><path d="M9.6 17V7.2h3.4a3 3 0 0 1 0 5.9H9.6"/>' },
        'pause': { glyph: '<path d="M7.1 3.5v17M16.9 3.5v17"/>' },
        'paw': { glyph: '<path d="M7.8 18.5c0-3 1.9-5.3 4.2-5.3s4.2 2.3 4.2 5.3c0 1.4-1.1 2.1-2.1 2.1c-0.8 0-1.4-0.5-2.1-0.5s-1.3 0.5-2.1 0.5c-1.1 0-2.1-0.7-2.1-2.1Z"/><circle cx="5.4" cy="10.6" r="1.9"/><circle cx="9.2" cy="5.7" r="1.9"/><circle cx="14.8" cy="5.7" r="1.9"/><circle cx="18.6" cy="10.6" r="1.9"/>' },
        'pencil': { glyph: '<path d="M11.9 19.6h8.4M16.1 4.2a2 2 0 0 1 2.8 2.8L7.2 18.7l-3.7 0.9l0.9-3.7Z"/>' },
        'phone': { glyph: '<path d="M5.7 3.4h3.9l2 4.9l-2.5 1.5a10.8 10.8 0 0 0 4.9 4.9L15.6 12.3l4.9 2v3.9a2 2 0 0 1-2 2A15.8 15.8 0 0 1 3.8 5.4a2 2 0 0 1 2-2"/>' },
        'phone-off': { glyph: '<path d="M5.6 4.1h3.7l1.9 4.7l-2.4 1.4a10.3 10.3 0 0 0 4.7 4.7L15.1 12.5l4.7 1.9v3.7a1.9 1.9 0 0 1-1.9 1.9A15.1 15.1 0 0 1 3.8 5.9a1.9 1.9 0 0 1 1.9-1.9"/><path d="M4.3 3.6l16.1 16.1"/>' },
        'piggy': { glyph: '<path d="M3.5 11.4c0-3.2 3.3-5.7 7.7-5.7c1.3 0 2.4 0.2 3.4 0.6L17.4 4.7v3.3c0.8 0.7 1.4 1.6 1.6 2.5h1.4v3.4H18.8c-0.5 1-1.3 1.7-2.3 2.3V19.1h-2.9v-1.9c-0.8 0.2-1.7 0.3-2.5 0.3c-0.8 0-1.6-0.1-2.3-0.3v1.9h-2.9v-2.9C4.4 15.1 3.5 13.4 3.5 11.4Z"/><path d="M14.9 10.1h0M8.7 8.1h2.9"/>' },
        'pin': { glyph: '<path d="M12 20.7s-6.2-5.4-6.2-10.5a6.2 6.2 0 0 1 12.4 0C18.2 15.2 12 20.7 12 20.7Z"/><circle cx="12" cy="10" r="2.3"/>' },
        'plane': { glyph: '<path d="M20 4L3.5 10.8l6.6 3.1l3.1 6.6Z"/><path d="M10.1 13.9l9.9-9.9"/>' },
        'play': { glyph: '<path d="M5.6 3.6v16.9l13.4-8.5Z"/>' },
        'plug': { glyph: '<path d="M9.2 4v4.6M14.8 4v4.6M6.9 8.7h10.2v2.8a5.1 5.1 0 0 1-10.2 0ZM12 16.6V20.7"/>' },
        'plus': { glyph: '<path d="M12 3.5v17M3.5 12h17"/>' },
        'plus-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>' },
        'print': { glyph: '<path d="M7.1 8.9V3.5h9.9V8.9"/><rect x="3.6" y="8.9" width="16.7" height="7.9" rx="2"/><path d="M7.1 13.8h9.9v6.4H7.1ZM16.4 11.9h0"/>' },
        'puzzle': { glyph: '<path d="M3.8 7h4.2a2.6 2.6 0 1 1 4.8 0h4.2v4.2a2.6 2.6 0 1 1 0 4.8v4.2h-4.2a2.6 2.6 0 1 0-4.8 0H3.8v-4.2a2.6 2.6 0 1 0 0-4.8Z"/>' },
        'quote': { glyph: '<path d="M9.8 6.2C5.8 7.2 3.6 10 3.6 13.9v3.3h5.6v-5.6h-5.6M20.3 6.2c-3.9 1.1-6.1 3.9-6.1 7.8v3.3h5.6v-5.6h-5.6"/>' },
        'radio': { glyph: '<rect x="3.5" y="8.3" width="16.8" height="11.3" rx="1.9"/><path d="M7.3 8.3L16.7 3.9"/><circle cx="15.3" cy="14" r="2.4"/><path d="M6.8 12.4h3.8M6.8 15.4h3.8"/>' },
        'ranking': { glyph: '<path d="M3.5 19.9h17M4.5 19.9V13.8h4.7M9.2 19.9V10h5.7v9.9M14.9 19.9V15.7h4.7v4.3"/><path d="M12 3.4l0.9 1.7l1.9 0.3l-1.4 1.3l0.3 1.9L12 7.7l-1.7 0.9l0.3-1.9L9.3 5.4l1.9-0.3Z"/>' },
        'record': { glyph: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>' },
        'recycle': { glyph: '<path d="M7.8 18.2H5.7a1.2 1.2 0 0 1-1-1.8l2.3-3.9M10 5.5l0.9-1.5a1.2 1.2 0 0 1 2.1 0l2.3 3.9M17.7 12.4l1.6 2.7a1.2 1.2 0 0 1-1 1.8h-4.5"/><path d="M11.1 16.5l1.8 1.8l-1.8 1.8M4.5 10.4l2.4-0.7l0.7 2.5M17.2 6.1l-0.7 2.5l-2.5-0.7"/>' },
        'reply': { glyph: '<path d="M9.2 5.8L4 11l5.1 5.1M4 11h10.3a6.2 6.2 0 0 1 6.2 6.2v1"/>' },
        'restroom': { glyph: '<circle cx="7.1" cy="5.3" r="1.7"/><circle cx="16.4" cy="5.3" r="1.7"/><path d="M11.7 3.6v16.7M5.6 20.3v-5.1H4.7V10.6A1.4 1.4 0 0 1 6.1 9.2h1.9a1.4 1.4 0 0 1 1.4 1.4v4.6H8.5V20.3M15.5 20.3v-3.7h-2.4l1.9-6.1a0.9 0.9 0 0 1 0.9-0.9h0.9a0.9 0.9 0 0 1 0.9 0.9l1.9 6.1H17.3v3.7"/>' },
        'retry': { glyph: '<path d="M3.7 12a8.2 8.2 0 0 1 14.1-5.9L20.2 8.4M20.2 3.8v4.6h-4.6M20.2 12a8.2 8.2 0 0 1-14.1 5.9L3.7 15.6M3.7 20.3v-4.6h4.6"/>' },
        'rewind': { glyph: '<path d="M20 6.4v11.2L12.4 12ZM10.9 6.4v11.2L3.3 12Z"/>' },
        'road': { glyph: '<path d="M8.2 3.5L4.4 20.5M15.8 3.5l3.8 17M12 4.4v2.4M12 10.6v2.8M12 17.2V19.6"/>' },
        'robot': { glyph: '<rect x="5.4" y="8.3" width="13.2" height="10.4" rx="2.8"/><path d="M12 4.6v3.8M9.2 13.1h0M14.8 13.1h0M9.6 16.4h4.7M3.5 13.1v1.9M20.5 13.1v1.9"/>' },
        'rocket': { glyph: '<path d="M19.81 4.19C20.45 8.58 18.09 12.56 15.17 14.52C15.98 16.63 15.42 18.67 13.38 20.53L11.02 17.04L6.96 12.98L3.47 10.62C5.33 8.58 7.37 8.02 9.48 8.83C11.44 5.91 15.42 3.55 19.81 4.19Z"/><path d="M5.74 15.98C4.85 17.21 4.43 18.43 4.27 19.73C5.57 19.57 6.79 19.15 8.02 18.26"/><circle cx="14.93" cy="9.07" r="2.18"/>' },
        'route': { glyph: '<circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="6" r="2.4"/><path d="M8.4 18H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h7.6"/>' },
        'rss': { glyph: '<path d="M4 3.5a16.5 16.5 0 0 1 16.5 16.5M4 10.4A9.6 9.6 0 0 1 13.6 20.1"/><path d="M4.6 19.4h0" stroke-width="3.9"/>' },
        'save': { glyph: '<path d="M4.7 3.5h11.5l3.2 3.2v13.6H4.7Z"/><path d="M7.8 3.5v5.2h7.3V3.5M7.8 20.2v-6.3h8.4v6.3"/>' },
        'scale': { glyph: '<path d="M12 4.3V19.5M8.5 19.5h6.9M5.5 7.4h13M12 4.3h0M3.7 13.4L5.9 7.8L8.1 13.4M15.9 13.4L18.1 7.8l2.2 5.6M3.7 13.4a2.2 2.2 0 0 0 4.3 0M15.9 13.4a2.2 2.2 0 0 0 4.3 0"/>' },
        'scissors': { glyph: '<circle cx="6" cy="7" r="2.6"/><circle cx="6" cy="17" r="2.6"/><path d="M8.2 8.6 20 18M8.2 15.4 20 6"/>' },
        'scroll': { glyph: '<path d="M8.3 3.8h10.1a1.9 1.9 0 0 1 1.9 1.9v1.5H17M8.3 3.8a1.9 1.9 0 0 0-1.9 1.9v11.7a2.9 2.9 0 0 1-2.9 2.9h10.7a2.9 2.9 0 0 0 2.9-2.9v-11.7a1.9 1.9 0 0 0-1.9-1.9M10.2 9.2h3.9M10.2 13h3.9"/>' },
        'search': { glyph: '<circle cx="10.6" cy="10.6" r="7"/><path d="M20.4 20.4l-4.5-4.5"/>' },
        'seedling': { glyph: '<path d="M12 20.8v-9.8M12 11C12 6.7 9.3 4 4.4 4c0 4.3 2.7 7 7.6 7ZM12 13.7c0-4.3 2.7-7 7.6-7c0 4.3-2.7 7-7.6 7Z"/>' },
        'send': { glyph: '<path d="M12 20.7V4.2M3.7 12.4l8.3-8.3l8.3 8.3"/>' },
        'server': { glyph: '<rect x="3.5" y="3.5" width="17" height="7.4" rx="2.1"/><rect x="3.5" y="13.1" width="17" height="7.4" rx="2.1"/><path d="M7.8 7.2h0M7.8 16.8h0"/>' },
        'shapes': { glyph: '<circle cx="7.5" cy="7.7" r="3.4"/><path d="M16.4 3.7l3.9 6.9h-7.9ZM13.9 14.1h5.9v5.9h-5.9ZM3.6 20l3.4-5.9l3.4 5.9Z"/>' },
        'share': { glyph: '<path d="M12 15.2V3.3M7.4 8.1L12 3.3L16.6 8.1M4.9 12.9v6.1a1 1 0 0 0 1 1h12.2a1 1 0 0 0 1-1v-6.1"/>' },
        'shelter': { glyph: '<path d="M3.7 10.5L12 4l8.3 6.5M5.9 9.2v10.4M18.1 9.2v10.4"/><circle cx="12" cy="11" r="1.6"/><path d="M9.8 19.6v-3.9a2.2 2.2 0 0 1 4.3 0V19.6"/>' },
        'shield': { glyph: '<path d="M12 3.7L5.5 6.6v5.6c0 4.1 2.8 7.1 6.5 8.4c3.7-1.3 6.5-4.2 6.5-8.4V6.6Z"/>' },
        'shirt': { glyph: '<path d="M8.2 3.8L3.7 6.6l1.8 3.8l1.8-0.9v11.2h9.3V9.4l1.8 0.9l1.8-3.8l-4.7-2.7c-0.5 1.4-1.8 2.3-3.8 2.3S8.8 5.1 8.2 3.8Z"/>' },
        'shoe': { glyph: '<path d="M3.7 14.8v-4.8l3.5-0.4l2.6-3.5l2.8 1.2l-0.8 2.3l3.5 1.9l4.1 0.9a1.7 1.7 0 0 1 1.3 1.7V14.8Z"/><path d="M3.7 17.2h16.6"/>' },
        'sidebar': { glyph: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>' },
        'signature': { glyph: '<path d="M3.9 14c2.4 0 3.3-8.4 5.6-8.4c1.4 0 0.9 5.6 2.4 5.6c0.9 0 1.4-2.4 2.4-2.4s0.8 1.9 1.9 1.9c0.8 0 1.4-0.6 1.9-1.1M3.9 17.8h16.7"/>' },
        'skip': { glyph: '<path d="M4.8 3.5l10.8 8.4l-10.8 8.4Z"/><path d="M19.7 3.5v16.7"/>' },
        'skull': { glyph: '<path d="M12 3.7a6.5 6.5 0 0 0-6.5 6.5c0 2.2 1 3.6 2.4 4.6v2.8h8.4v-2.8c1.3-1 2.4-2.6 2.4-4.6a6.5 6.5 0 0 0-6.5-6.5Z"/><circle cx="9.6" cy="10.7" r="1.3"/><circle cx="14.4" cy="10.7" r="1.3"/><path d="M10.6 17.7v2.8M13.4 17.7v2.8"/>' },
        'slash': { glyph: '<path d="M3.6 3.6l16.7 16.7"/>' },
        'sliders': { glyph: '<path d="M3.5 6.8h10M18.7 6.8H20.3M3.5 17.2h3.6M12.4 17.2H20.3"/><circle cx="16.2" cy="6.8" r="2.4"/><circle cx="9.8" cy="17.2" r="2.4"/>' },
        'smartphone': { glyph: '<rect x="7" y="3.5" width="10" height="17" rx="2.4"/><path d="M10.8 17.3h2.4"/>' },
        'smile': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>' },
        'snow': { glyph: '<path d="M12 3.5v17M4.6 7.8l14.7 8.5M4.6 16.3l14.7-8.5M9.6 4.9L12 7.3l2.4-2.4M9.6 19.1L12 16.7l2.4 2.4"/>' },
        'sort': { glyph: '<path d="M3.5 5.8h9.2M3.5 12h6.2M3.5 18.2h3M17.5 4.8v14.4M14.3 16.2l3 3l3-3"/>' },
        'sort-asc': { glyph: '<path d="M3.4 5.4h3M3.4 11.6h6.3M3.4 17.9h9.3M17.5 4.3v14.6M14.3 16l3 3l3-3"/>' },
        'spark': { glyph: '<path d="M10.4 3.6l1.7 4.8L17 10.1l-4.8 1.7L10.4 16.7l-1.7-4.8L3.9 10.1l4.8-1.7ZM17 14.8l0.8 2.1L19.8 17.6l-2.1 0.8L17 20.3l-0.8-2.1L14.3 17.6l2.1-0.8Z"/>' },
        'square': { glyph: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.7"/>' },
        'star': { glyph: '<path d="M12 3.93L14.52 9.39L20.48 10.1L16.07 14.17L17.24 20.07L12 17.13L6.76 20.07L7.93 14.17L3.52 10.1L9.48 9.39Z"/>' },
        'steps': { glyph: '<path d="M9.7 5.7h11M9.7 11.8h11M9.7 17.8h11"/><path d="M3.7 5.7l1.5 1.5L7.7 4.8M3.7 11.8l1.5 1.5L7.7 10.8M3.7 17.8l1.5 1.5L7.7 16.8"/>' },
        'stop': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 8.5 7 7"/>' },
        'store': { glyph: '<path d="M3.7 8.8L5.3 3.7h13.4L20.3 8.8M3.7 8.8h16.5v1.6a2.8 2.8 0 0 1-5.4 0a2.8 2.8 0 0 1-5.6 0A2.8 2.8 0 0 1 3.7 10.4ZM4.8 12.9v7.2h14.5v-7.2M9.9 20.1v-4.1h4.1v4.1"/>' },
        'storm': { glyph: '<path d="M7.8 16a3.8 3.8 0 1 1 0.8-7.4A4.5 4.5 0 0 1 17.4 10.5a3.1 3.1 0 0 1-0.4 6.2"/><path d="M12.9 12.2l-2.1 3.3h2.5L11.3 18.9"/>' },
        'sun': { glyph: '<circle cx="11.9" cy="11.9" r="3.4"/><path d="M11.9 3.5v1.8M11.9 18.6v1.8M6 6l1.2 1.2M16.7 16.7l1.2 1.2M3.5 11.9h1.8M18.6 11.9h1.8M6 17.9l1.2-1.2M16.7 7.2l1.2-1.2"/>' },
        'swap': { glyph: '<path d="M3.5 7.8h14.9l-3.7-3.7M20.5 16.3H5.6l3.7 3.7"/>' },
        'sword': { glyph: '<path d="M20.3 3.7v3.7L10.4 17.3L6.7 13.6L16.7 3.7Z"/><path d="M5.2 12L12 18.8M8.3 15.7L3.6 20.4"/>' },
        'table': { glyph: '<rect x="3.5" y="4.3" width="17" height="15.1" rx="1.9"/><path d="M3.5 9.5h17M3.5 14.7h17M9.2 9.5V19.4M14.8 9.5V19.4"/>' },
        'tack': { glyph: '<path d="M9.3 4h5.6l-0.9 4.6l2.8 2.8H7.4l2.8-2.8ZM12 11.4v9.3"/>' },
        'tag': { glyph: '<path d="M3.8 11.2V3.8h7.4l9.3 9.3l-7.4 7.4Z"/><circle cx="8" cy="8" r="1.2"/>' },
        'target': { glyph: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>' },
        'task': { glyph: '<rect x="3.7" y="3.6" width="16.7" height="16.7" rx="3.2"/><path d="M7.8 12l3.2 3.2l5.2-6.3"/>' },
        'telescope': { glyph: '<path d="M3.1 11.4l14.4-7.2l2.5 5l-14.4 7.2Z"/><path d="M9.1 14.9l-1.6 4.7M9.1 14.9l5.5 4.7M8.2 17.3h6.4"/>' },
        'tent': { glyph: '<path d="M3.5 18.4h17M12 4.9L4.8 18.4M12 4.9l7.2 13.4M12 12.5L9.3 18.4M12 12.5l2.7 5.8"/>' },
        'terminal': { glyph: '<rect x="3.7" y="4.6" width="16.7" height="14.9" rx="1.9"/><path d="M7.4 9.2l2.8 2.8l-2.8 2.8M12.9 14.8h3.7"/>' },
        'text': { glyph: '<path d="M5.2 20.3L10.9 3.6h2.1l5.7 16.7M7.4 14h9.2"/>' },
        'thumbs-up': { glyph: '<path d="M7.3 10.4v9.6H4.8a1 1 0 0 1-1-1v-7.6a1 1 0 0 1 1-1Z"/><path d="M7.3 10.4L10.9 3.3a2.2 2.2 0 0 1 2.5 2.6L12.7 9.4H18.5a2 2 0 0 1 2 2.4l-1.3 6.6a2 2 0 0 1-2 1.6H7.3"/>' },
        'ticket': { glyph: '<path d="M3.6 7.4h16.7v2.8a1.9 1.9 0 0 0 0 3.7v2.8H3.6v-2.8a1.9 1.9 0 0 0 0-3.7Z"/><path d="M13.8 7.4v9.3"/>' },
        'timeline': { glyph: '<path d="M3.5 12h0.9M8.2 12h1.9M13.9 12h1.9M19.6 12h0.9"/><circle cx="6.3" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="17.7" cy="12" r="1.9"/><path d="M6.3 10.1V5.9M12 13.9v4.3M17.7 10.1V5.9"/>' },
        'toolbox': { glyph: '<rect x="3.5" y="8.1" width="17" height="11.3" rx="1.9"/><path d="M9.2 8.1V5.8A1.4 1.4 0 0 1 10.6 4.3h2.8A1.4 1.4 0 0 1 14.8 5.8V8.1M3.5 12.8h17M8.2 11.4v2.8M15.8 11.4v2.8"/>' },
        'train': { glyph: '<rect x="6.4" y="3.8" width="11.2" height="12.1" rx="2.8"/><path d="M6.4 10.3h11.2M9.2 13.1h0M14.8 13.1h0M8.7 20.5l1.9-3.3M15.3 20.5l-1.9-3.3"/>' },
        'trash': { glyph: '<path d="M4.1 6.7h15.8M10 10.6v5.9M14 10.6v5.9M6.1 6.7l1 11.8a2 2 0 0 0 2 2h5.9a2 2 0 0 0 2-2l1-11.8M9 6.7V3.7h5.9v3"/>' },
        'tree': { glyph: '<path d="M12.1 3.6L7 10.6h2.8L5.6 16.6h13l-4.2-6h2.8ZM12.1 16.6v3.7"/>' },
        'trend-down': { glyph: '<path d="M3.2 7.2l5.6 5.6l3.8-3.8l7.4 7.4"/><path d="M14.4 16.6h5.6v-5.6"/>' },
        'trend-up': { glyph: '<path d="M3.2 16.8L8.8 11.3l3.8 3.8l7.4-7.4"/><path d="M14.4 7.4h5.6v5.6"/>' },
        'trophy': { glyph: '<path d="M7.9 4h8.4v5.2a4.1 4.1 0 0 1-8.4 0ZM7.9 6.1H4.7a3.2 3.2 0 0 0 3.2 4.1M16.2 6.1h3.2a3.2 3.2 0 0 1-3.2 4.1M12 13.4v4.1M7.9 20.8h8.4"/>' },
        'tv': { glyph: '<rect x="3.5" y="7.8" width="17" height="11.6" rx="1.8"/><path d="M8.4 4.3l3.6 3.6l3.6-3.6"/>' },
        'umbrella': { glyph: '<path d="M3.8 12.5a8.4 8.4 0 0 1 16.6 0ZM12.1 12.5v6a1.9 1.9 0 0 1-3.7 0M12.1 4.1v0"/>' },
        'undo': { glyph: '<path d="M9.2 14.2L4 8.9l5.2-5.2"/><path d="M4 8.9h11a5.8 5.8 0 0 1 0 11.5H11.3"/>' },
        'up': { glyph: '<path d="M3.7 16.1l8.3-8.3l8.3 8.3"/>' },
        'upload': { glyph: '<path d="M12 20.8V9.2M6.8 14.5l5.2-5.2l5.2 5.2M4.7 4h14.7"/>' },
        'user': { glyph: '<circle cx="12" cy="7.4" r="3.8"/><path d="M4.3 20.5c0-3.9 3.4-6.6 7.7-6.6s7.7 2.6 7.7 6.6"/>' },
        'user-check': { glyph: '<circle cx="9.2" cy="8.1" r="2.8"/><path d="M4 19c0-2.9 2.4-4.9 5.4-4.9s5.4 1.9 5.4 4.9M15.4 10.8l1.8 1.8l3.6-3.6"/>' },
        'user-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="3"/><path d="M6.6 18.3a6.5 6.5 0 0 1 10.8 0"/>' },
        'user-lock': { glyph: '<circle cx="9.8" cy="7.3" r="3.3"/><path d="M3.5 18.8c0-3.4 2.8-5.7 6.2-5.7c1.2 0 2.2 0.3 3.1 0.7"/><rect x="14.6" y="14.5" width="5.7" height="4.8" rx="1"/><path d="M16 14.5v-1.2a1.5 1.5 0 0 1 2.9 0v1.2"/>' },
        'user-minus': { glyph: '<circle cx="10.1" cy="8" r="3.3"/><path d="M4 19.3c0-3.3 2.7-5.7 6.1-5.7c1.1 0 2.2 0.3 3 0.7"/><path d="M15.1 17h5.7"/>' },
        'user-off': { glyph: '<circle cx="12" cy="8.2" r="3.5"/><path d="M5.1 20c0-3.6 3-5.9 6.9-5.9s6.9 2.3 6.9 5.9"/><path d="M3.7 3.7l16.7 16.7"/>' },
        'user-pen': { glyph: '<circle cx="9.8" cy="8" r="3.3"/><path d="M3.8 19.1c0-3.3 2.7-5.6 6-5.6c1.1 0 2.1 0.3 3 0.7"/><path d="M19.1 12.1l1.4 1.4l-4.7 4.7l-1.9 0.5l0.5-1.9Z"/>' },
        'user-tag': { glyph: '<circle cx="10" cy="7.6" r="3.3"/><path d="M3.8 18.9c0-3.3 2.8-5.6 6.1-5.6c1.1 0 2.2 0.3 3.1 0.7"/><path d="M14.2 14.2h3.7l2.4 2.4l-2.4 2.4h-3.7Z"/><path d="M16.1 16.5h0"/>' },
        'video': { glyph: '<rect x="3.4" y="6.4" width="12.3" height="11.3" rx="1.9"/><path d="M15.6 10.2l4.7-2.8v9.4l-4.7-2.8"/>' },
        'volume': { glyph: '<path d="M3.5 9.5h3.7L11.8 5.8v12.6l-4.7-3.7H3.5Z"/><path d="M15.5 9.5a3.7 3.7 0 0 1 0 5.2M18.1 6.9a7.3 7.3 0 0 1 0 10.5"/>' },
        'walk': { glyph: '<circle cx="12.3" cy="5.1" r="1.7"/><path d="M8.8 20.3l2.4-5.5l1.9 2.2V20.3M11 14.8l0.9-5.2l-2.7 1.4l-1.4 2.7M11.9 9.6l1.8 2.7l2.7 0.9"/>' },
        'wallet': { glyph: '<path d="M3.5 6.8A2.7 2.7 0 0 1 6.2 4.2H18.4v4.2M3.5 6.8V18a2.1 2.1 0 0 0 2.1 2.1h14.9V8.4H6.2A2.7 2.7 0 0 1 3.5 6.8Z"/><path d="M16.2 14.2h0"/>' },
        'wand': { glyph: '<path d="M3.7 20.3L13.9 10.1M12.1 8.3l3.6 3.6"/><path d="M17.9 3.7l0.9 2.3l2.3 0.9l-2.3 0.9l-0.9 2.3l-0.9-2.3l-2.3-0.9l2.3-0.9Z"/>' },
        'water': { glyph: '<path d="M3.5 10.2c2.1 0 2.1-1.8 4.3-1.8s2.1 1.8 4.2 1.8s2.1-1.8 4.3-1.8s2.1 1.8 4.2 1.8M3.5 15.6c2.1 0 2.1-1.8 4.3-1.8s2.1 1.8 4.2 1.8s2.1-1.8 4.3-1.8s2.1 1.8 4.2 1.8"/>' },
        'wave': { glyph: '<path d="M3.7 16.2c2.1 0 2.1-1.7 4.2-1.7s2.1 1.7 4.2 1.7s2.1-1.7 4.2-1.7s2.1 1.7 4.2 1.7"/><path d="M6.5 12.7A5.6 5.6 0 0 1 16.4 9.4c-1.9-0.4-3.5 0.3-4 2"/>' },
        'weight': { glyph: '<circle cx="12" cy="5.2" r="2"/><path d="M7.1 8.7h9.9l3 11.3H4.1Z"/>' },
        'wifi': { glyph: '<path d="M3.7 9.4a12.4 12.4 0 0 1 16.7 0M6.4 12.5a8.4 8.4 0 0 1 11.5 0M9.1 15.6a4.4 4.4 0 0 1 6.2 0M12.1 18.6h0"/>' },
        'wind': { glyph: '<path d="M3.5 9.9h10.4a2.8 2.8 0 1 0-2.8-2.8M3.5 13.7h14.2a2.8 2.8 0 1 1-2.8 2.8M3.5 17.5h6.6"/>' },
        'window': { glyph: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9h17"/>' },
        'window-restore': { glyph: '<rect x="3.5" y="8.5" width="12" height="11" rx="2"/><path d="M8.5 8.5v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/>' },
        'wizard': { glyph: '<path d="M3.6 20h16.7M6.3 20L9.9 9.1L15.7 3.3L14.1 10.1L17.8 20"/><path d="M8.4 15.4h7.3"/>' },
        'wrench': { glyph: '<path d="M14.6 3.6a5.2 5.2 0 0 0-4.6 7.3L3.7 17.3V20.3h3.1l6.4-6.4a5.2 5.2 0 0 0 7.3-4.6l-3.2 1.2l-2.5-2.5l1.2-3.2Z"/>' },
        'x-circle': { glyph: '<circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6M15 9l-6 6"/>' },
        'zap': { glyph: '<path d="M13.4 3.5L5.9 12.9h5.7l-0.9 7.6l7.6-9.4h-5.7Z"/>' },
    });
    // END generated ring solids
    // A product's solid: the solid drawing of the glyph that stands for it, on the same 24-unit grid as the line
    // drawings (4.231.0). Its .ln parts are lines inside the solid, drawn as strokes.
    // Names without a solid keep their line drawing (the brand "V", YouTube, logo, ...).
    const LN = ' fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--ovi-glyph,var(--text-primary,#e6edf7))"';
    function glyphMarkup(key, def, forSprite) {
        const solid = SOLID[key];
        if (!solid) return forSprite ? def.glyph : `<g class="ovi-glyph">${def.glyph}</g>`;
        const paint = forSprite ? ' fill="currentColor" stroke="none" style="fill:var(--ovi-glyph,var(--text-primary,#e6edf7))"' : '';
        return `<g class="ovi-glyph ovi-glyph--solid"${paint}>${solid.replace(/ class="ln"/g, ` class="ln"${LN}`)}</g>`;
    }

    function resolve(name) {
        const n = String(name || 'ov').toLowerCase();
        return registry[n] ? n : (registry[ALIASES[n]] ? ALIASES[n] : (FALLBACK[n] ? n : 'ov'));
    }

    const definition = (key) => registry[key] || FALLBACK[key];

    // The product drawing without its surrounding ring, for small labels. Use exactly the
    // same shape, solid variant and optical centre as the menu tile.
    function bareGlyph(name) {
        const key = resolve(name), def = definition(key), [dx, dy] = def.offset || OFFSETS[key] || [0, 0];
        return `<svg viewBox="${-dx} ${-dy} 24 24" aria-hidden="true">${glyphMarkup(key, def, false)}</svg>`;
    }
    /** Markup for one icon (usable server-side: no DOM needed). Glyph is scaled 24→22 and centred in the 48 box. */
    function svg(name, size) {
        const key = resolve(name); const def = definition(key);
        const off = def.offset || OFFSETS[key] || [0, 0];   // measured optical centring, see scripts/measure-icons.js
        const s = size ? ` width="${size}" height="${size}"` : '';
        return `<svg viewBox="0 0 48 48"${s} aria-hidden="true" focusable="false"><circle class="ovi-bg" cx="24" cy="24" r="21"/><circle class="ovi-ring" cx="24" cy="24" r="20"/><circle class="ovi-comet" cx="24" cy="24" r="20"/><path class="ovi-prog" d="M24 4a20 20 0 1 1 0 40a20 20 0 1 1 0-40"/><g transform="translate(${(13 + off[0] * .9167).toFixed(2)} ${(13 + off[1] * .9167).toFixed(2)}) scale(.9167)">${glyphMarkup(key, def, false)}</g></svg>`;
    }

    // ── Sprite mode (server-rendered lists) ──────────────────────────────────────────────
    // A page that shows 170 icons should not ship 170 copies of the same ring and glyph. sprite(names) emits each
    // icon once as a <symbol>; use(name) references it. Colours come from currentColor and inherited custom
    // properties, so a referenced icon is themed exactly like an inline one. Static by design (no comet, no
    // progress): pages use it for listings and keep the full inline icon where state or motion matters.
    function sprite(names) {
        const seen = new Set();
        const symbols = (names || []).map(resolve).filter(n => !seen.has(n) && seen.add(n)).map((key) => {
            const def = definition(key); const off = def.offset || OFFSETS[key] || [0, 0];
            return `<symbol id="ovi-${key}" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="currentColor" style="opacity:var(--ovi-plate,.1)"/><circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" stroke-width="2.4" style="opacity:var(--ovi-rim,.3)"/><g transform="translate(${(13 + off[0] * .9167).toFixed(2)} ${(13 + off[1] * .9167).toFixed(2)}) scale(.9167)" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--ovi-glyph,var(--text-primary,#e6edf7))">${glyphMarkup(key, def, true)}</g></symbol>`;
        }).join('');
        return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">${symbols}</svg>`;
    }
    function use(name, size) {
        const key = resolve(name);
        return `<span class="ov-icon" data-icon="${key}" data-ovi="${key}" data-fx="none" style="--ovi-size:${parseInt(size, 10) || 32}px" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><use href="#ovi-${key}"/></svg></span>`;
    }

    function applyProgress(el) {
        const raw = el.getAttribute('data-progress');
        const prog = el.querySelector('.ovi-prog');
        if (!prog) return;
        if (raw == null || raw === '') { prog.style.strokeDashoffset = ''; return; }
        const p = Math.max(0, Math.min(1, parseFloat(raw) || 0));
        prog.style.strokeDashoffset = String(125.7 * (1 - p));
    }

    // A folded block's icons (ov-fold-first.js, docs/fold.md) are filled as it opens, not before: its insides are not styled.
    const asleep = (el) => !!root.OVFold && typeof document !== 'undefined' && document.documentElement.hasAttribute('data-ov-folding') && !root.OVFold.isOpen(el);
    function mountOne(el) {
        if (asleep(el)) return;
        const name = resolve(el.getAttribute('data-icon'));
        if (el.getAttribute('data-ovi') === name) { applyProgress(el); return; }
        el.setAttribute('data-ovi', name);
        const size = parseInt(el.getAttribute('data-size'), 10);
        if (size) el.style.setProperty('--ovi-size', size + 'px');
        const def = definition(name);
        if (def.accent) el.style.setProperty('--ovi-accent', def.accent);
        if (def.fx && !el.hasAttribute('data-fx')) el.setAttribute('data-fx', def.fx);
        el.innerHTML = svg(name);
        if (!el.hasAttribute('role')) el.setAttribute('aria-hidden', 'true');
        applyProgress(el);
    }

    // The footer a server printed holds a letter where each site's mark goes (footer.js, placeGlyph): the marks are drawn in their place,
    // and nothing else is touched (somebody may have a group open or a link focused).
    function drawPlaces(rootEl) {
        rootEl.querySelectorAll('.ovf-glyph[data-ovf-pending]').forEach((el) => {
            if (asleep(el)) return;
            const mark = bareGlyph(el.dataset.icon);
            if (mark) { el.innerHTML = mark; el.removeAttribute('data-ovf-pending'); }
        });
    }
    function mount(rootEl) {
        const at = rootEl || document;
        at.querySelectorAll('.ov-appicon[data-icon]').forEach(fillApp); at.querySelectorAll('.ov-icon').forEach(mountOne); drawPlaces(at);
    }

    /** A site's (or an app's) steady hue: the same on every page and device (the menu's and Home's own). */
    function hue(id) { let x = 7; const t = String(id || 'ov'); let i = 0; while (i < t.length) { x = (x * 31 + t.charCodeAt(i)) % 360; i++; } return x; }
    /** 4.225.0 (design rule 142): an app icon, the same as the menu's and Home's: the app's own hue on a rounded square,
     * its glyph at 58% of it. In markup, <span class="ov-appicon" data-icon="live" data-size="64"></span>; or
     * OpenVibeIcons.app('live', { size: 64, label: 'Live' }). Without a label it is decoration (aria-hidden). */
    function fillApp(el) {
        const name = String(el.getAttribute('data-icon') || 'ov');
        if (el.getAttribute('data-ova') === name || asleep(el)) return;
        el.setAttribute('data-ova', name);
        el.style.setProperty('--ova-h', String(el.hasAttribute('data-hue') ? Number(el.getAttribute('data-hue')) % 360 : hue(name)));
        const size = parseInt(el.getAttribute('data-size'), 10);
        if (size) el.style.setProperty('--ova-size', `${size}px`);
        const label = el.getAttribute('data-label');
        if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); } else el.setAttribute('aria-hidden', 'true');
        el.textContent = '';
        const g = document.createElement('span'); g.className = 'ov-icon'; g.setAttribute('data-icon', name); g.setAttribute('data-fx', 'none');
        el.appendChild(g);
        mountOne(g);
    }
    /** 4.227.0: the same app icon as markup, for a page drawn on the server (no DOM needed): its hue and size inline and
     * its glyph already drawn, so ov-icons.js finds nothing to fill and nothing moves when it arrives. */
    function appHtml(site, { size = 56, label = '', hue: h = null } = {}) {
        const name = String(site || 'ov'); const key = resolve(name);
        const n = Math.min(Math.max(parseInt(size, 10) || 56, 12), 256);
        const e = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const given = h != null && h !== '' && Number.isFinite(Number(h));
        const hh = given ? Math.abs(Math.round(Number(h))) % 360 : hue(name);
        const a11y = label ? ` data-label="${e(label)}" role="img" aria-label="${e(label)}"` : ' aria-hidden="true"';
        return `<span class="ov-appicon" data-icon="${e(name)}" data-ova="${e(name)}" data-size="${n}"${given ? ` data-hue="${hh}"` : ''} style="--ova-h:${hh};--ova-size:${n}px"${a11y}>`
            + `<span class="ov-icon" data-icon="${key}" data-ovi="${key}" data-fx="none" aria-hidden="true">${svg(key)}</span></span>`;
    }
    function app(site, { size = 56, label = '', hue: h = null } = {}) {
        const el = document.createElement('span'); el.className = 'ov-appicon';
        el.setAttribute('data-icon', String(site || 'ov'));
        if (size) el.setAttribute('data-size', String(size));
        if (label) el.setAttribute('data-label', String(label));
        if (h != null) el.setAttribute('data-hue', String(h));
        fillApp(el);
        return el;
    }

    function set(el, patch) {
        if (!el || !patch) return;
        if (patch.icon) el.setAttribute('data-icon', patch.icon);
        if ('state' in patch) { if (patch.state) el.setAttribute('data-state', patch.state); else el.removeAttribute('data-state'); }
        if ('progress' in patch) { if (patch.progress == null) el.removeAttribute('data-progress'); else el.setAttribute('data-progress', String(patch.progress)); }
        mountOne(el);
    }

    function register(name, def) {
        if (!name || !def || !def.glyph) return;
        registry[String(name).toLowerCase()] = { glyph: def.glyph, fx: def.fx || null, accent: def.accent || null, offset: Array.isArray(def.offset) ? def.offset : null };
        if (typeof document !== 'undefined') document.querySelectorAll(`.ov-icon[data-icon="${name}"]`).forEach((el) => { el.removeAttribute('data-ovi'); mountOne(el); });
    }

    const api = { names: () => Object.keys(registry), register, mount, set, svg, bareGlyph, sprite, use, resolve, app, appHtml, hue, CSS, APP_CSS };
    root.OpenVibeIcons = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof document === 'undefined') return;

    function init() {
        cssLink('ov-icons-css', 'ov-icons.css', CSS_REV['ov-icons.css']);
        mount();
        document.addEventListener('ov-fold-open', (e) => mount(e.target));
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event === 'function') window.dispatchEvent(new Event('openvibe-icons-ready'));
        try {
            new MutationObserver((muts) => {
                for (const m of muts) {
                    if (m.type === 'attributes') {
                        if (m.target.classList && m.target.classList.contains('ov-appicon')) { m.target.removeAttribute('data-ova'); fillApp(m.target); continue; }
                        if (m.target.classList && m.target.classList.contains('ov-icon')) mountOne(m.target);
                        continue;
                    }
                    m.addedNodes.forEach((n) => {
                        if (n.nodeType !== 1) return;
                        if (n.classList.contains('ov-appicon') && n.hasAttribute('data-icon')) { fillApp(n); return; }
                        if (n.classList.contains('ov-icon')) { mountOne(n); return; }
                        if (n.matches && n.matches('.ovf-glyph[data-ovf-pending]')) { drawPlaces(n.parentNode || document); return; }
                        if (n.querySelector) { n.querySelectorAll('.ov-appicon[data-icon]').forEach(fillApp); n.querySelectorAll('.ov-icon').forEach(mountOne); drawPlaces(n); }
                    });
                }
            }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-icon', 'data-progress'] });
        } catch { /* */ }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
