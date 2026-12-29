/**
 * OVPlayerRow: the shared row on a host's own picture (player.js inPlace, OpenVibe.Live) when the live timeline is in
 * it. ov-player-core loads this file and ov-player-row.css for a player with `inPlace`, and calls fit() on its controls;
 * a page does not need to.
 *
 *   const off = OVPlayerRow.fit(root);   // root: the player's .ov-player; off() puts every button back and stops watching
 *
 * While the timeline's bar is in the row (.ov-player-bar > .ovp-timeline), the player is .is-one-row: the timeline's
 * buttons and the player's share one line under the track, with no strip kept above the track (its hover picture
 * floats over the picture). What does not fit goes into the player's menu (the one CC opens, .ov-player-capmenu) behind
 * a More button, in the row's order: first Share, Start, Previous and Next moment, Catch up, then the host's buttons
 * from the last, the captions, speed and picture-in-picture, and last Back 10 s. Play, the sound, Go live and Full
 * screen always stay in the row. Each button is the same element, moved: its own press does what it did. Without the
 * timeline in the row nothing changes (the row wraps, as before).
 *
 *   OVPlayerRow.fit(root, { narrow: 520 });   // a recording or a clip: the one row only while the player is 520 px or less
 *
 * With `narrow` (ov-player-core passes it to a player that is not inPlace) the player is .is-one-row.is-phone-row only
 * while it is that wide or less, with the timeline's bar or the player's own scrubber: under the track Play, the sound,
 * the time, Back 10 s if it fits, More and Full screen; Share, Start, Previous and Next moment, the captions, audio
 * description, speed and picture in picture are always in More. Wider, every button is back where it was. A relayout
 * keeps the focus: on the same button, or on More when that button went into the closed menu.
 *
 * A host may keep the timeline in a box of its own (OpenVibe.Video: the track and a line of its own in the bar, the
 * timeline's buttons in a menu of its own in the row). Any child of the bar but the row, and anything in the row that holds
 * the track, gets the whole line above the buttons, whatever its class. The timeline's buttons are found by what they are
 * (ovtl-share, ovtl-back …) wherever the host keeps them, and fold into the one More; a host's box left with no control
 * (its own menu) steps out while they are away and comes back with them. Back 10 s, out of sight in such a box, comes to
 * the row while it fits.
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined' || root.OVPlayerRow) return;
    const MORE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

    function fit(player, opts) {
        const narrow = (opts && +opts.narrow) || 0;
        const bar = player && player.querySelector('.ov-player-bar');
        const row = bar && bar.querySelector('.ov-player-row');
        if (!row) return () => {};
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'ov-player-btn ov-player-more';
        more.title = 'More';
        more.setAttribute('aria-label', 'More');
        more.setAttribute('aria-expanded', 'false');
        more.hidden = true;
        more.innerHTML = MORE;
        const menu = document.createElement('div');
        menu.className = 'ov-player-capmenu ov-player-more-menu';
        menu.setAttribute('role', 'group');
        menu.setAttribute('aria-label', 'More');
        menu.hidden = true;
        let folded = [], lent = [], emptied = [], frame = 0;

        const open = (on) => {
            menu.hidden = !on;
            more.setAttribute('aria-expanded', String(on));
            player.classList.toggle('is-more', on);
            if (on) { const b = menu.querySelector('button:not([disabled])'); if (b) b.focus(); }
        };
        // Least needed first; Play, the sound, Go live, Full screen and More are never folded.
        // The timeline's buttons by what they are, wherever in the bar the host keeps them; a missing one is left out.
        const tl = (name) => bar.querySelector('.ovtl-btn.ovtl-' + name);
        const order = () => {
            const own = (s) => row.querySelector(s);
            const slot = row.querySelector('.ov-player-slot');
            return [tl('share'), tl('start'), tl('prev'), tl('next'), tl('catchup'), ...(slot ? [...slot.children].filter((c) => !c.querySelector('.ovtl-btn')).reverse() : []),
                own('.ov-player-pip'), own('.ov-player-speed'), own('.ov-player-cc'), own('.ov-player-ad'), tl('back')];
        };
        // Seen where it is: not in a closed <details> (a host's own menu), whose content a measure still lays out.
        const shown = (b) => b && b.offsetWidth > 0 && (!b.checkVisibility || b.checkVisibility());
        const there = (b) => b && !b.hidden && b.style.display !== 'none';
        // The host's piece of the row or the bar a moved button came from (its own menu, its box), and whether it is left
        // with no control of its own (a <summary> only opens it).
        const piece = (n) => { while (n.parentNode && n.parentNode !== bar && n.parentNode !== row && !n.parentNode.classList.contains('ov-player-slot')) n = n.parentNode; return n; };
        const bare = (c) => ![...c.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')].some((e) => e.localName !== 'summary' && there(e));
        const back = (pairs) => { for (const [b, mark] of pairs.splice(0).reverse()) mark.replaceWith(b); };
        function lay() {
            frame = 0;
            const had = document.activeElement;
            back(folded);
            back(lent);
            for (const c of emptied.splice(0)) c.classList.remove('ov-player-emptied');
            const shared = bar.querySelector('.ovp-timeline'), w = player.clientWidth;
            const phone = !!narrow && w > 0 && w <= narrow, on = narrow ? phone : !!shared && shared.parentNode === bar;
            player.classList.toggle('is-one-row', on);
            player.classList.toggle('is-phone-row', phone);
            more.hidden = true;
            // Without the timeline in the row there is no More and no menu: the row is as it was.
            if (!on) { open(false); more.remove(); menu.remove(); keep(had); if (seen) seen.takeRecords(); return; }
            if (!more.parentNode) {
                const full = row.querySelector('.ov-player-full');
                row.insertBefore(more, full && full.parentNode === row ? full : null);
                bar.appendChild(menu);
            }
            const play = row.querySelector('.ov-player-play');
            const items = () => [...bar.querySelectorAll('.ov-player-row button, .ov-player-time, .ovtl-btn')].filter((b) => !menu.contains(b));
            // A second line: some control starts below where Play ends.
            const over = () => { const end = play.getBoundingClientRect().bottom - 1; return items().some((b) => shown(b) && b.getBoundingClientRect().top >= end); };
            // On a phone everything but Back 10 s is in More (speed and picture in picture too, which a phone's bar hides);
            // Back 10 s goes there only when it does not fit.
            // Kept out of sight in a host's box (its closed menu), it comes to the row, after the time.
            const ten = tl('back');
            if (phone && there(ten) && !shown(ten)) {
                const mark = document.createComment('ov-player-row');
                ten.replaceWith(mark);
                lent.push([ten, mark]);
                row.insertBefore(ten, row.querySelector('.ov-player-spacer'));
            }
            const left = order().filter(phone ? there : shown);
            const fold = () => {
                more.hidden = false;
                const b = left.shift(), mark = document.createComment('ov-player-row');
                b.replaceWith(mark);
                folded.push([b, mark]);
                menu.appendChild(b);
            };
            // A host's piece the buttons left with nothing in it (Video's own ⋯ menu) steps out: one More.
            const out = () => {
                for (const [, mark] of [...folded, ...lent]) {
                    const c = piece(mark);
                    if (c.nodeType !== 1 || emptied.includes(c) || !bare(c)) continue;
                    if (c.localName === 'details') c.open = false;
                    c.classList.add('ov-player-emptied');
                    emptied.push(c);
                }
            };
            while (phone && left.length && left[0] !== ten) fold();
            out();
            while (left.length && over()) fold();
            out();
            // In the menu in the row's order.
            folded.sort(([, a], [, b]) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
            for (const [b] of folded) menu.appendChild(b);
            if (!folded.length) open(false);
            keep(had);
            if (seen) seen.takeRecords();
        }
        // A button moved by a relayout loses the focus: it goes back to it, or to More when it is in the closed menu.
        function keep(had) {
            // A piece that stepped out still holds the focus until the browser notices: More takes it.
            const out = emptied.some((c) => c.contains(had));
            if (!had || (had === document.activeElement && !out) || !(had === more || player.contains(had))) return;
            let to = !had.isConnected ? row.querySelector('.ov-player-play') : (menu.contains(had) && menu.hidden) || out ? more : had;
            if (!to) return;
            // Back in a host's closed menu: its own opener.
            const shut = to.closest('details:not([open])');
            if (shut && to.parentNode !== shut) to = shut.querySelector('summary') || to;
            to.focus({ preventScroll: true });
        }
        const soon = () => { if (!frame) frame = root.requestAnimationFrame(lay); };
        // A control that comes, goes, shows or hides (the timeline's bar arriving, CC with its first track, a host's
        // button); not the bar's moving parts (the playhead, the times) nor a button's own icon. The controls fading out
        // (the player idle) close the menu with them.
        const seen = root.MutationObserver ? new root.MutationObserver((rs) => {
            if (!menu.hidden && player.classList.contains('is-idle')) open(false);
            if (rs.some((r) => (r.type === 'attributes' ? r.target.localName === 'button' : r.target === bar || r.target === row || r.target.classList.contains('ov-player-slot')))) soon();
        }) : null;
        if (seen) {
            seen.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
            seen.observe(player, { attributes: true, attributeFilter: ['class'] });
        }
        const sized = root.ResizeObserver ? new root.ResizeObserver(soon) : null;
        if (sized) sized.observe(player);

        more.addEventListener('click', () => open(menu.hidden));
        // A press in the menu does what it does, then the menu closes; a press elsewhere closes it too.
        menu.addEventListener('click', (e) => { if (e.target.closest('button')) open(false); });
        const away = (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) open(false); };
        const key = (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); open(false); more.focus(); } };
        document.addEventListener('pointerdown', away, true);
        menu.addEventListener('keydown', key);
        lay();

        return () => {
            if (seen) seen.disconnect();
            if (sized) sized.disconnect();
            if (frame) root.cancelAnimationFrame(frame);
            document.removeEventListener('pointerdown', away, true);
            back(folded);
            back(lent);
            for (const c of emptied.splice(0)) c.classList.remove('ov-player-emptied');
            more.remove();
            menu.remove();
            player.classList.remove('is-one-row', 'is-phone-row', 'is-more');
        };
    }

    root.OVPlayerRow = { fit };
})(typeof window !== 'undefined' ? window : globalThis);
