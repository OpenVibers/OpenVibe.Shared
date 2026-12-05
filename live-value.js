'use strict';
/**
 * openvibe-shared/live-value — live readings that do not jump, on the server and on the page (4.365.0; the owner,
 * 2026-12-05: "the battery can report retarded numbers … hit the motor and it voltage spikes and it's like 20% … a
 * modular system people can use … latency, same thing … animate smooth, not so jaggedy").
 *
 * Node or browser (window.OVLiveValue):
 *   const s = createSmoother({ window: 9, k: 3, floor: 0.04, alpha: 0.2, maxDropPerMin: 0.03 });
 *   s.push(value, atMs) → the smoothed value: a Hampel filter (a reading over k scaled MADs, and the floor, from the
 *   recent median is a spike: the median stands for it), then an exponential average, then an optional rate limit.
 *   s.reset() starts again (a device that says what happened: "battery full").
 *   batterySmoother() — the battery's settings (spikes over 4 points ignored, falls at most 3 points a minute).
 *   createLatency({ window: 15 }).push(ms) → { median, p95 }.
 * Browser only:
 *   tween(el, to, draw, { ms: 500 }) — eases a number shown in `el` to `to` (draw(v) writes it), with a short glow class
 *   `ov-lv-changed` on a real change; at once under Motion off (html[data-ov-motion="off"]) or reduced motion.
 */
(function (root) {
    const median = (xs) => {
        const a = [...xs].sort((x, y) => x - y);
        const m = a.length >> 1;
        return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
    };

    function createSmoother({ window = 9, k = 3, floor = 0, alpha = 0.25, step = 0, maxDropPerMin = Infinity, maxRisePerMin = Infinity } = {}) {
        let recent = [];
        let value = null;
        let at = null;
        return {
            get value() { return value; },
            reset() { recent = []; value = null; at = null; },
            push(raw, now = Date.now()) {
                const v = Number(raw);
                if (!Number.isFinite(v)) return value;
                recent.push(v);
                if (recent.length > window) recent.shift();
                let x = v;
                if (recent.length >= 3) {
                    const med = median(recent);
                    const mad = 1.4826 * median(recent.map((r) => Math.abs(r - med)));
                    if (Math.abs(v - med) > Math.max(k * mad, floor)) x = med;
                }
                let next = value == null ? x : value + alpha * (x - value);
                if (value != null && at != null) {
                    const mins = Math.max(0, now - at) / 60000;
                    next = Math.max(value - maxDropPerMin * mins, Math.min(value + maxRisePerMin * mins, next));
                }
                value = next;
                at = now;
                return step ? Math.round(value / step) * step : value;
            },
        };
    }

    const batterySmoother = () => createSmoother({ window: 9, k: 3, floor: 0.04, alpha: 0.2, maxDropPerMin: 0.03, maxRisePerMin: 0.2 });

    function createLatency({ window = 15 } = {}) {
        let recent = [];
        return {
            reset() { recent = []; },
            push(ms) {
                const v = Number(ms);
                if (Number.isFinite(v) && v >= 0) { recent.push(v); if (recent.length > window) recent.shift(); }
                if (!recent.length) return { median: null, p95: null };
                const a = [...recent].sort((x, y) => x - y);
                return { median: Math.round(median(a)), p95: Math.round(a[Math.min(a.length - 1, Math.ceil(a.length * 0.95) - 1)]) };
            },
        };
    }

    function tween(el, to, draw, { ms = 500 } = {}) {
        const from = el._ovLvFrom;
        el._ovLvFrom = to;
        if (el._ovLvRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(el._ovLvRaf);
        const doc = typeof document !== 'undefined' ? document : null;
        const still = !doc || !doc.documentElement || (doc.documentElement.dataset && doc.documentElement.dataset.ovMotion === 'off')
            || typeof requestAnimationFrame !== 'function'
            || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (from == null || still || Math.abs(to - from) < 1e-9) { draw(to); return; }
        if (el.classList && Math.abs(to - from) / Math.max(1, Math.abs(from)) > 0.02) {
            el.classList.remove('ov-lv-changed'); void el.offsetWidth; el.classList.add('ov-lv-changed');
        }
        const t0 = performance.now();
        const stepFn = (t) => {
            const f = Math.min(1, (t - t0) / ms), e = 1 - (1 - f) ** 3;
            draw(from + (to - from) * e);
            el._ovLvRaf = f < 1 ? requestAnimationFrame(stepFn) : 0;
        };
        el._ovLvRaf = requestAnimationFrame(stepFn);
    }

    const api = { createSmoother, batterySmoother, createLatency, tween, median };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OVLiveValue = api;
    if (typeof document !== 'undefined' && !document.getElementById('ov-lv-style')) {
        const st = document.createElement('style');
        st.id = 'ov-lv-style';
        st.textContent = '.ov-lv-changed{animation:ov-lv-pulse .6s ease-out}@keyframes ov-lv-pulse{from{text-shadow:0 0 10px color-mix(in srgb,var(--accent,#4f7cff) 70%,transparent)}to{text-shadow:none}}html[data-ov-motion="off"] .ov-lv-changed{animation:none}';
        (document.head || document.documentElement).appendChild(st);
    }
})(typeof window !== 'undefined' ? window : globalThis);
