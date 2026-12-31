(function () {
    'use strict';
    if (typeof window === 'undefined' || window.OVAppRow) return;
    const mounted = new Map();
    const wrap = (value, count) => ((value % count) + count) % count;
    // One app rests in the middle, then the row glides to the next (2026-12-26, the owner: "better separation with the one in
    // focus and make it bigger … so its not all smashed next to eachother", "this shit gets stuck"): it drifted without a stop,
    // so two apps stood equally large side by side half of the time, and a stop left it between two.
    const REST = 2800, GLIDE = 900, REACH = 4;
    // A home at rest does nothing (heroes-hold-still, #1318; openvibe.live at rest, 12-28: the row stepped on without end,
    // 370 restyles of its tiles and a layout every step in 8 s). It steps on by itself only while someone is there: the
    // first seconds after opening, or a pointer, touch, scroll, wheel or key in the last AWAKE ms, the footer's signs. (A
    // moving pointer is read as mousemove: a pointermove listener on the window let Chrome drop the row's drag capture.)
    const AWAKE = 8000, SIGNS = ['mousemove', 'pointerdown', 'touchstart', 'wheel', 'scroll', 'keydown'];
    const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const aside = (d) => d * Math.exp(-d * d / 3.2) * 1.367;   // how far the apps beside the middle one make room: 1 at the first, .78 at the second, gone after the fourth

    function mount(row) {
        if (mounted.has(row)) return mounted.get(row);
        const view = row.querySelector('.ov-row-view');
        const track = row.querySelector('.ov-row-track');
        const captions = Array.from(row.querySelectorAll('.ov-row-copy'));
        const halos = Array.from(row.querySelectorAll('.ov-row-halo'));
        let currentCaption = 0, arrival = null;
        const apps = Array.from(track.children);
        const count = apps.length;
        // Every app's words are written once, all in one place; a step only shows another. Words rewritten every step
        // changed the page's text, and each change woke the frame's watchers (bottom.js measured the whole page again).
        const copies = apps.map((app, i) => {
            const copy = captions[i] || captions[0].parentNode.appendChild(captions[1].cloneNode(true));
            if (copy.firstElementChild.textContent !== app.textContent) copy.firstElementChild.textContent = app.textContent;
            if (copy.lastElementChild.textContent !== app.dataset.desc) copy.lastElementChild.textContent = app.dataset.desc || '';
            return copy;
        });
        const colors = apps.map((app) => app.style.getPropertyValue('--row-color'));
        const haloColors = [];
        if (!count) return;
        const scope = new AbortController();
        const on = (node, event, fn, options) => node.addEventListener(event, fn, { ...options, signal: scope.signal });
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const pause = row.querySelector('[data-row="pause"]');
        let off, calm, paused = false, visible = false, focused = false, over = false;
        let step = 0, width = 0, padding = 0, cells = [], lit = [];
        let drift = null, position = 0, target = null, pointer = null, blockClick = false;
        let resume = 0, raf = 0, timer = 0, wheelTimer = 0, last = 0, active = -1;
        // here: the last sign of a person. kept: the last glide's animations, which hold where it ended, so a row at rest
        // writes nothing (each glide's end used to write an inline style on every tile it had moved).
        let here = performance.now(), kept = [];
        const awake = () => performance.now() - here < AWAKE;

        function resetCell(cell) {
            cell.link.removeAttribute('data-near');
            cell.tile.style.transform = '';
            cell.tile.style.opacity = '';
            cell.name.style.opacity = '';
            cell.name.style.transform = '';
        }

        function words(index) {
            const previous = copies[currentCaption], next = copies[index];
            currentCaption = index;
            if (previous === next) return;
            previous.removeAttribute('data-current');
            previous.setAttribute('aria-hidden', 'true');
            next.removeAttribute('aria-hidden');
            next.setAttribute('data-current', '');
        }

        // Recolour a stationary light only when it changes app. Between apps the two
        // prepainted gradients crossfade. Use unwrapped indices for parity across the seam.
        function light(index, opacity, change) {
            const slot = wrap(index, 2);
            const halo = halos[slot];
            const color = colors[wrap(index, count)];
            if (haloColors[slot] !== color) {
                haloColors[slot] = color;
                halo.style.setProperty('--row-color', color);
            }
            draw(halo, (t) => ({ opacity: opacity + change * t }));
        }

        // Drag and snap draw the current frame. A glide to the next app is given to Chrome whole,
        // as compositor keyframes, so it runs without JS.
        function draw(node, sample, segments = 20) {
            if (!drift) { Object.assign(node.style, sample(0)); return; }
            const frames = Array.from({ length: segments + 1 }, (_, i) => sample(ease(i / segments)));
            const animation = node.animate(frames, { duration: drift.duration, fill: 'both' });
            drift.animations.push(animation);
        }

        function paint(travel = 0) {
            if (!step) return;
            kept.forEach((animation) => animation.cancel());   // what follows draws the same pose anew, in the same frame
            kept = [];
            const center = padding + wrap(position, count);
            // A tile past the row's edge is not seen, so it is not moved: it waits there in the pose of the apps far out.
            const reach = Math.min(REACH, width / 2 / step + .5);
            draw(track, (t) => ({ transform: 'translate3d(' + (width / 2 - (center + travel * t + .5) * step) + 'px,0,0)' }));
            const near = [];
            for (let i = Math.max(0, Math.ceil(center - reach)); i <= Math.min(cells.length - 1, center + travel + reach); i++) {
                const cell = cells[i];
                if (!lit.includes(i)) cell.link.setAttribute('data-near', '');
                const away = (t) => i - center - t * travel, distance = (t) => Math.abs(away(t));
                draw(cell.tile, (t) => {
                    const d = distance(t);
                    const weight = Math.exp(-d * d * 1.5);
                    const scale = .9 + weight * (calm ? .4 : .64);
                    // A projected scale keeps the SVG on its painted layer during a manual snap too.
                    const depth = 400 - 400 / scale;
                    return { transform: 'translate(' + (aside(away(t)) * step * .24) + 'px,' + (-weight * 8) + 'px) perspective(400px) translateZ(' + depth + 'px)',
                        opacity: .72 + .28 * weight };
                });
                draw(cell.name, (t) => ({ transform: 'translateX(' + (aside(away(t)) * step * .24) + 'px)', opacity: Math.min(1, Math.max(0, (distance(t) - .5) * 2.5)) }));
                near.push(i);
            }
            for (const i of lit) if (!near.includes(i)) resetCell(cells[i]);
            lit = near;
            const floor = Math.floor(position);
            const fraction = position - floor;
            light(floor, 1 - fraction, -travel);
            light(floor + 1, fraction, travel);

            const next = wrap(Math.round(position + travel), count);   // the words change as the glide begins
            if (next !== active) {
                if (arrival) arrival.removeAttribute('data-arriving');
                if (active >= 0 && !calm && !off) {
                    arrival = cells[Math.round(center + travel)].link;
                    arrival.style.setProperty('--row-wait', travel ? (GLIDE * .55) + 'ms' : '0ms');
                    arrival.setAttribute('data-arriving', '');
                }
                if (active >= 0 || next !== 0) words(next);
                active = next;
            }
        }

        function size() {
            const newWidth = view.clientWidth;
            const newStep = apps[0].offsetWidth;
            if (!newStep || (newStep === step && newWidth === width)) return;
            stop();
            width = newWidth;
            step = newStep;
            // A row in its first pose (ov-app-row.css) has --row-k apps on the left already: as many copies, so nothing moves.
            const needed = Math.max(Math.ceil(width / (2 * step)) + 1, parseInt(getComputedStyle(row).getPropertyValue('--row-k'), 10) || 0);
            if (needed !== padding) {
                lit.forEach((i) => resetCell(cells[i]));
                lit = [];
                track.querySelectorAll('a[aria-hidden]').forEach((a) => a.remove());
                const copy = (index) => {
                    const link = apps[wrap(index, count)].cloneNode(true);
                    link.removeAttribute('data-arriving');
                    link.setAttribute('aria-hidden', 'true');
                    link.tabIndex = -1;
                    return link;
                };
                for (let i = 1; i <= needed; i++) {
                    track.prepend(copy(-i));
                    track.append(copy(i - 1));
                }
                padding = needed;
                cells = Array.from(track.children, (a) => ({
                    link: a, tile: a.querySelector('.ov-row-tile'), name: a.querySelector('.ov-row-name'),
                }));
            }
            paint();
        }

        function stop() {
            if (drift) {
                const { animations, travel, duration } = drift;
                position += travel * ease(Math.min(1, animations[0].currentTime / duration));
                drift = null;
                animations[0].onfinish = null;
                animations.forEach((animation) => animation.cancel());
                paint();
            }
            cancelAnimationFrame(raf);
            clearTimeout(timer);
            last = raf = timer = 0;
        }
        function schedule() {
            if (raf || drift || pointer || !visible || document.hidden || !step) return;
            if (target === null) {
                const between = Math.abs(position - Math.round(position)) > .001;
                if (off || paused || focused || over) {
                    if (!between || off) return;
                    target = Math.round(position);   // never left standing between two
                } else {
                    // Nobody there: it stays on the app it shows (a glide under way has finished first), with no timer set.
                    if (timer || !awake() && !between) return;
                    const wait = resume - performance.now();
                    if (wait > 0) {
                        if (between || resume - here < AWAKE) timer = setTimeout(() => { timer = 0; schedule(); }, wait + 1);
                        return;
                    }
                    const travel = Math.floor(position + 1.001) - position;
                    drift = { travel, duration: GLIDE * (calm ? 1.4 : 1) * Math.max(.4, travel), animations: [] };
                    paint(travel);
                    // At the end the glide's own last frame stays: nothing is cancelled or written until the next move.
                    drift.animations[0].onfinish = () => {
                        position = Math.round(position + drift.travel);
                        kept = drift.animations;
                        drift = null;
                        resume = performance.now() + REST * (calm ? 1.6 : 1);
                        schedule();
                    };
                    return;
                }
            }
            raf = requestAnimationFrame(tick);
        }
        function tick(time) {
            raf = 0;
            const elapsed = last ? Math.min(time - last, 48) : 0;
            last = time;
            position += (target - position) * (1 - Math.exp(-elapsed / 105));
            if (Math.abs(target - position) * step < .35) {
                position = target;
                target = null;
                resume = Math.max(resume, performance.now() + REST);
            }
            paint();
            schedule();
            if (!raf) last = 0;
        }
        function hold() {
            stop();
            resume = performance.now() + 4000;
        }
        function snap(to) {
            target = Math.round(to);
            if (off) {
                position = target;
                target = null;
                paint();
            }
            schedule();
        }
        function settings() {
            const level = document.documentElement.dataset.ovMotion;
            // The device's own setting decides for Auto only: a person who chose Full or Calm gets it.
            off = level === 'off';
            calm = level === 'reduced' || (level !== 'full' && !off && motion.matches);
            row.toggleAttribute('data-fade', !off);
            if ((off || calm) && arrival) arrival.removeAttribute('data-arriving');
            stop();
            if (off && target !== null) position = target;
            if (off) target = null;
            paint();
            schedule();
        }
        function releaseFocus() {
            if (focused && row.contains(document.activeElement)) document.activeElement.blur();
        }
        on(view, 'pointerdown', (e) => {
            if (pointer && !e.isPrimary) finish({ pointerId: pointer.id, type: 'pinch' });   // a second finger: this is a pinch
            if (pointer || !e.isPrimary || e.button !== 0) return;
            clearTimeout(wheelTimer);
            hold();
            target = null;
            blockClick = false;
            pointer = { id: e.pointerId, start: e.clientX, top: e.clientY, x: e.clientX, time: e.timeStamp, speed: 0, dragged: false };
            // Capture on the original link so a tap retains the browser's native link activation.
            e.target.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        on(view, 'pointermove', (e) => {
            if (!pointer || pointer.id !== e.pointerId) return;
            if (!pointer.dragged) {
                const across = Math.abs(e.clientX - pointer.start), along = Math.abs(e.clientY - pointer.top);
                if (e.pointerType === 'mouse') { if (across < 5) return; } else {
                    // A finger's direction is read where browsers read it (about 15 px): one that slips sideways and
                    // then goes up or down is scrolling the page, and the row has not moved.
                    if (Math.hypot(across, along) < 16) return;
                    if (along >= across) { finish(e); return; }
                    pointer.x += Math.sign(e.clientX - pointer.start) * Math.min(16, across);   // no jump, nothing lost
                }
            }
            if (!pointer.dragged) releaseFocus();
            pointer.dragged = true;
            const distance = pointer.x - e.clientX;
            const dt = Math.max(8, e.timeStamp - pointer.time);
            pointer.speed = Math.max(-1.6, Math.min(1.6, distance / dt));
            pointer.x = e.clientX;
            pointer.time = e.timeStamp;
            position += distance / step;
            paint();
        });
        function finish(e) {
            if (!pointer || pointer.id !== e.pointerId) return;
            const drag = pointer;
            pointer = null;
            hold();
            if (drag.dragged) {
                blockClick = true;
                const speed = e.type === 'pointerup' && e.timeStamp - drag.time < 90 && !off ? drag.speed : 0;
                snap(position + speed * 180 / step);
            } else schedule();
        }
        on(view, 'pointerup', finish);
        on(view, 'pointercancel', finish);
        on(view, 'lostpointercapture', finish);
        on(view, 'click', (e) => {
            if (blockClick && e.detail) {
                e.preventDefault();
                e.stopImmediatePropagation();
                blockClick = false;
            }
        }, { capture: true });
        // Under a mouse the row stands still, so what one is about to press does not walk away.
        on(view, 'pointerenter', (e) => { if (e.pointerType !== 'mouse') return; over = true; });
        on(view, 'pointerleave', (e) => { if (e.pointerType !== 'mouse') return; over = false; resume = Math.max(resume, performance.now() + 1200); schedule(); });
        on(view, 'dragstart', (e) => e.preventDefault());
        on(view, 'wheel', (e) => {
            if (e.ctrlKey || pointer) return;
            const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
            if (!sideways && !e.shiftKey) return;
            const delta = sideways ? e.deltaX : e.deltaY;
            if (!delta) return;
            e.preventDefault();
            releaseFocus();
            hold();
            target = null;
            position += delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1) / step;
            paint();
            clearTimeout(wheelTimer);
            wheelTimer = setTimeout(() => snap(position), 120);
        }, { passive: false });
        on(row, 'click', (e) => {
            const button = e.target.closest('.ov-row-button');
            if (!button) return;
            if (button === pause) {
                paused = !paused;
                pause.setAttribute('aria-pressed', String(paused));
                stop();
                resume = 0;
                schedule();
                return;
            }
            const from = target === null ? position : target;
            hold();
            // One whole app from the one in the middle, however far between two the drift has come.
            snap(Math.round(from) + (button.dataset.row === 'back' ? -1 : 1));
        });
        on(row, 'focusin', (e) => {
            const link = e.target.closest('.ov-row-app');
            if (!link) return;
            const index = wrap(Array.prototype.indexOf.call(track.children, link) - padding, count);
            if (link !== apps[index]) { apps[index].focus({ preventScroll: true }); return; }
            clearTimeout(wheelTimer);
            stop();
            focused = true;
            snap(position + wrap(index - position + count / 2, count) - count / 2);
        });
        on(row, 'focusout', (e) => {
            if (row.contains(e.relatedTarget) && e.relatedTarget.closest('.ov-row-app')) return;
            focused = false;
            hold();
            schedule();
        });
        on(row, 'keydown', (e) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey || !apps.includes(document.activeElement)) return;
            e.preventDefault();
            apps[wrap(apps.indexOf(document.activeElement) + (e.key === 'ArrowLeft' ? -1 : 1), count)].focus({ preventScroll: true });
        });
        const resize = new ResizeObserver(() => { size(); schedule(); });
        const intersection = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            stop();
            schedule();
        });
        const preferences = new MutationObserver(settings);
        preferences.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ov-motion'] });
        on(motion, 'change', settings);
        on(document, 'visibilitychange', () => { if (!document.hidden) here = performance.now(); stop(); schedule(); });
        // The first sign of a person sets it going again at once (a step that is due starts now).
        const wake = () => { here = performance.now(); if (!timer && !raf && !drift) schedule(); };
        for (const sign of SIGNS) on(window, sign, wake, { capture: true, passive: true });
        const initialFocus = apps.indexOf(document.activeElement);
        if (initialFocus >= 0) {
            position = initialFocus;
            focused = true;
        }
        resume = performance.now() + REST;
        view.scrollLeft = 0;
        row.dataset.mounted = '';
        size();
        settings();
        resize.observe(view);
        intersection.observe(row);

        function unmount() {
            scope.abort();
            stop();
            kept.forEach((animation) => animation.cancel());
            clearTimeout(wheelTimer);
            resize.disconnect();
            intersection.disconnect();
            preferences.disconnect();
            track.querySelectorAll('a[aria-hidden]').forEach((a) => a.remove());
            lit.forEach((i) => resetCell(cells[i]));
            if (arrival) arrival.removeAttribute('data-arriving');
            track.style.transform = '';
            apps.forEach((app) => app.style.removeProperty('--row-wait'));
            halos.forEach((halo) => { halo.style.opacity = ''; });
            words(0);   // the server's first words, and its empty second slot, for a later mount
            copies.slice(captions.length).forEach((copy) => copy.remove());
            if (count > 1) captions[1].firstElementChild.textContent = captions[1].lastElementChild.textContent = '';
            row.removeAttribute('data-fade');
            if (pause) pause.removeAttribute('aria-pressed');
            // Released, the row scrolls natively: its first pose (ov-app-row.css, until data-mounted) would clip it again.
            row.removeAttribute('data-pose');
            delete row.dataset.mounted;
            mounted.delete(row);
        }
        mounted.set(row, unmount);
        return unmount;
    }
    function scan() {
        for (const [row, dispose] of mounted) if (!row.isConnected) dispose();
        document.querySelectorAll('.ov-app-row').forEach(mount);
    }
    window.OVAppRow = { mount };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, { once: true });
    else scan();
    document.addEventListener('ov:boost:load', scan);
})();
