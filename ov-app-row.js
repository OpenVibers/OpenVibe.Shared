(function () {
    'use strict';
    if (typeof window === 'undefined' || window.OVAppRow) return;
    const mounted = new Map();
    const wrap = (value, count) => ((value % count) + count) % count;

    function mount(row) {
        if (mounted.has(row)) return mounted.get(row);
        const view = row.querySelector('.ov-row-view');
        const track = row.querySelector('.ov-row-track');
        const caption = row.querySelector('.ov-row-description span');
        const apps = Array.from(track.children);
        const count = apps.length;
        if (!count) return;
        const scope = new AbortController();
        const on = (node, event, fn, options) => node.addEventListener(event, fn, { ...options, signal: scope.signal });
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let off, calm, visible = false, focused = false;
        let step = 0, width = 0, padding = 0, cells = [], lit = [];
        let position = 0, target = null, pointer = null, blockClick = false;
        let resume = 0, raf = 0, timer = 0, wheelTimer = 0, last = 0, active = -1;

        // Position is measured in apps. Only the two nearest tiles change size or cast light.
        // The physical strip has enough tail and head copies to cover the view at both ends.
        function paint() {
            if (!step) return;
            const center = padding + wrap(position, count);
            track.style.transform = 'translate3d(' + (width / 2 - (center + .5) * step) + 'px,0,0)';
            const left = Math.floor(center);
            const near = [left, left + 1];
            for (const index of lit) {
                if (!near.includes(index)) {
                    cells[index].tile.style.transform = '';
                    cells[index].glow.style.opacity = '';
                }
            }
            for (const index of near) {
                const weight = 1 - Math.abs(center - index);
                cells[index].tile.style.transform = 'scale(' + (1 + weight * (calm ? .12 : .28)) + ')';
                cells[index].glow.style.opacity = weight;
            }
            lit = near;
            const next = wrap(Math.round(position), count);
            if (next !== active) {
                active = next;
                caption.textContent = apps[next].dataset.desc;
            }
        }

        function size() {
            const newWidth = view.clientWidth;
            const newStep = apps[0].offsetWidth;
            if (!newStep || (newStep === step && newWidth === width)) return;
            width = newWidth;
            step = newStep;
            const needed = Math.ceil(width / (2 * step)) + 1;
            if (needed !== padding) {
                for (const index of lit) {
                    cells[index].tile.style.transform = '';
                    cells[index].glow.style.opacity = '';
                }
                lit = [];
                track.querySelectorAll('a[aria-hidden]').forEach((a) => a.remove());
                const copy = (index) => {
                    const link = apps[wrap(index, count)].cloneNode(true);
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
                    tile: a.querySelector('.ov-row-tile'), glow: a.querySelector('.ov-row-glow'),
                }));
            }
            paint();
        }

        function stop() {
            cancelAnimationFrame(raf);
            clearTimeout(timer);
            last = raf = timer = 0;
        }
        function schedule() {
            if (raf || pointer || !visible || document.hidden || !step) return;
            if (target === null) {
                if (off || focused) return;
                const wait = resume - performance.now();
                if (wait > 0) {
                    clearTimeout(timer);
                    timer = setTimeout(schedule, wait + 1);
                    return;
                }
            }
            raf = requestAnimationFrame(tick);
        }
        function tick(time) {
            raf = 0;
            const elapsed = last ? Math.min(time - last, 48) : 0;
            last = time;
            if (target !== null) {
                position += (target - position) * (1 - Math.exp(-elapsed / 105));
                if (Math.abs(target - position) * step < .35) {
                    position = target;
                    target = null;
                }
            } else {
                position += elapsed * (calm ? .009 : .024) / step;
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
            off = motion.matches || level === 'off';
            calm = !off && level === 'reduced';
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
            if (pointer || !e.isPrimary || e.button !== 0) return;
            clearTimeout(wheelTimer);
            hold();
            target = null;
            blockClick = false;
            pointer = { id: e.pointerId, start: e.clientX, x: e.clientX, time: e.timeStamp, speed: 0, dragged: false };
            // Capture on the original link so a tap retains the browser's native link activation.
            e.target.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        on(view, 'pointermove', (e) => {
            if (!pointer || pointer.id !== e.pointerId) return;
            if (!pointer.dragged && Math.abs(e.clientX - pointer.start) < 5) return;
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
        on(view, 'dragstart', (e) => e.preventDefault());
        on(view, 'wheel', (e) => {
            if (e.ctrlKey || pointer) return;
            const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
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
        on(row, 'focusin', (e) => {
            const link = e.target.closest('.ov-row-app');
            if (!link) return;
            const index = wrap(Array.prototype.indexOf.call(track.children, link) - padding, count);
            if (link !== apps[index]) { apps[index].focus({ preventScroll: true }); return; }
            clearTimeout(wheelTimer);
            stop();
            focused = true;
            position = index;
            target = null;
            paint();
        });
        on(row, 'focusout', (e) => {
            if (row.contains(e.relatedTarget)) return;
            focused = false;
            hold();
            schedule();
        });
        on(row, 'keydown', (e) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
            e.preventDefault();
            apps[wrap(active + (e.key === 'ArrowLeft' ? -1 : 1), count)].focus({ preventScroll: true });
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
        on(document, 'visibilitychange', () => { stop(); schedule(); });
        const initialFocus = apps.indexOf(document.activeElement);
        if (initialFocus >= 0) {
            position = initialFocus;
            focused = true;
        }
        view.scrollLeft = 0;
        row.dataset.mounted = '';
        size();
        settings();
        resize.observe(view);
        intersection.observe(row);

        function unmount() {
            scope.abort();
            stop();
            clearTimeout(wheelTimer);
            resize.disconnect();
            intersection.disconnect();
            preferences.disconnect();
            track.querySelectorAll('a[aria-hidden]').forEach((a) => a.remove());
            apps.forEach((a) => {
                a.querySelector('.ov-row-tile').style.transform = '';
                a.querySelector('.ov-row-glow').style.opacity = '';
            });
            track.style.transform = '';
            caption.textContent = apps[0].dataset.desc;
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
