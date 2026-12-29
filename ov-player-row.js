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
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined' || root.OVPlayerRow) return;
    const MORE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

    function fit(player) {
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
        let folded = [], frame = 0;

        const open = (on) => {
            menu.hidden = !on;
            more.setAttribute('aria-expanded', String(on));
            player.classList.toggle('is-more', on);
            if (on) { const b = menu.querySelector('button:not([disabled])'); if (b) b.focus(); }
        };
        // Least needed first; Play, the sound, Go live, Full screen and More are never folded.
        const order = () => {
            const tl = [...bar.querySelectorAll('.ovp-timeline .ovtl-btn')];   // Start, -10 s, Previous, Next, Catch up, Go live, Share
            const own = (s) => row.querySelector(s);
            const slot = row.querySelector('.ov-player-slot');
            return [tl[6], tl[0], tl[2], tl[3], tl[4], ...(slot ? [...slot.children].reverse() : []),
                own('.ov-player-pip'), own('.ov-player-speed'), own('.ov-player-cc'), own('.ov-player-ad'), tl[1]];
        };
        const shown = (b) => b && b.offsetWidth > 0;
        function lay() {
            frame = 0;
            for (const [b, mark] of folded.splice(0)) mark.replaceWith(b);
            const tl = bar.querySelector('.ovp-timeline'), on = !!tl && tl.parentNode === bar;
            player.classList.toggle('is-one-row', on);
            more.hidden = true;
            // Without the timeline in the row there is no More and no menu: the row is as it was.
            if (!on) { open(false); more.remove(); menu.remove(); if (seen) seen.takeRecords(); return; }
            if (!more.parentNode) {
                const full = row.querySelector('.ov-player-full');
                row.insertBefore(more, full && full.parentNode === row ? full : null);
                bar.appendChild(menu);
            }
            const play = row.querySelector('.ov-player-play');
            const items = () => [...bar.querySelectorAll('.ov-player-row button, .ovp-timeline .ovtl-btn')];
            // A second line: some control starts below where Play ends.
            const over = () => { const end = play.getBoundingClientRect().bottom - 1; return items().some((b) => shown(b) && b.getBoundingClientRect().top >= end); };
            const left = order().filter(shown);
            while (left.length && over()) {
                more.hidden = false;
                const b = left.shift(), mark = document.createComment('ov-player-row');
                b.replaceWith(mark);
                folded.push([b, mark]);
                menu.appendChild(b);
            }
            // In the menu in the row's order.
            folded.sort(([, a], [, b]) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
            for (const [b] of folded) menu.appendChild(b);
            if (!folded.length) open(false);
            if (seen) seen.takeRecords();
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
            for (const [b, mark] of folded.splice(0)) mark.replaceWith(b);
            more.remove();
            menu.remove();
            player.classList.remove('is-one-row', 'is-more');
        };
    }

    root.OVPlayerRow = { fit };
})(typeof window !== 'undefined' ? window : globalThis);
