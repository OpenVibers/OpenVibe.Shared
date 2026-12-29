// OpenVibe — the "Trying <theme>" bar (4.41.0; moved out of theme-loader.js in 4.461.0 so every page's first paint
// does not carry it): loaded by theme-loader.js only when a theme is being tried (?ov-try=<catalog name> or a try
// active for this tab). It sits in the navbar's empty middle when that is wide enough, otherwise floats 12 px above
// whatever is fixed at the bottom; on a phone it tucks into a 44 px edge tab after about 6 s and a tap opens it again.
(function (root) {
    'use strict';

    let closeBar = null;
    const loader = function () { return root.OpenVibeThemeLoader; };
    const active = function () {
        const L = loader();
        return L && L.try && typeof L.try.info === 'function' ? L.try.info() : null;
    };
    function whenReady(fn) {
        if (typeof document === 'undefined') return;
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true }); else fn();
    }
    function tryBar() {
        if (closeBar) { closeBar(); closeBar = null; }
        const t = active();
        if (!t || typeof document === 'undefined' || !document.body || document.getElementById('ov-try-bar')) return;
        const current = function () {
            const L = loader();
            return !!(L && L.try && typeof L.try.current === 'function' && L.try.current() === t.id);
        };
        const bar = document.createElement('div');
        bar.id = 'ov-try-bar';
        bar.setAttribute('role', 'status');
        const LOOK = 'display:flex;align-items:center;gap:6px;max-width:calc(100vw - 24px);box-sizing:border-box;padding:4px 4px 4px 16px;border-radius:999px;border:1px solid var(--border-light,var(--border,#2c3d5c));background:var(--bg-card,#131c2e);color:var(--text-primary,#e6edf7);box-shadow:0 10px 30px rgba(0,0,0,.35);font:600 14px/1.3 var(--ov-font,system-ui,sans-serif)';
        bar.style.cssText = LOOK;
        const label = document.createElement('span');
        label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0';
        label.textContent = 'Trying ' + t.name;
        const btn = function (text, strong) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.style.cssText = 'flex:none;min-height:44px;padding:0 16px;border-radius:999px;cursor:pointer;font:inherit;' + (strong
                ? 'border:0;background:var(--accent-strong,var(--accent,#3b82f6));color:var(--on-accent-strong,#fff)'
                : 'border:1px solid var(--border-light,var(--border,#2c3d5c));background:transparent;color:inherit');
            return b;
        };
        const use = btn('Use it', true);
        const stop = btn('Stop', false);
        use.addEventListener('click', function () {
            const inNav = bar.getAttribute('data-place') === 'nav';
            const L = loader();
            L.try.stop(false);
            L.save(t.id, t.vars);
            const done = document.createElement('div');
            done.setAttribute('role', 'status');
            done.style.cssText = LOOK + ';padding:10px 18px';
            done.textContent = t.name + ' is your theme now, on every OpenVibe site.';
            placeTry(done, LOOK + ';padding:10px 18px', inNav);
            setTimeout(function () { done.remove(); }, 3500);
        });
        stop.addEventListener('click', function () { loader().try.stop(); });
        // 4.458.0 (notes #1874/#1876/#1877): floating, it covered page controls tryFloor cannot see; it tucks into an
        // edge tab a few seconds in, and a tap opens it again.
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.setAttribute('aria-label', 'Trying ' + t.name + ': open to use it or stop');
        const accent = (t.vars && (t.vars['--accent'] || t.vars['--accent-strong'])) || 'var(--accent,#3b82f6)';
        chip.style.cssText = 'display:none;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;background:transparent;cursor:pointer';
        const dot = document.createElement('span');
        dot.style.cssText = 'width:18px;height:18px;border-radius:50%;background:' + accent + ';box-shadow:0 0 0 2px var(--bg-primary,#0b0f17),0 0 0 3px var(--border-light,#2c3d5c)';
        chip.append(dot);
        bar.append(label, use, stop, chip);
        let tuckT = 0;
        const tuck = function (on) {
            if (on && bar.getAttribute('data-place') !== 'float') return;
            [label, use, stop].forEach(function (x) { x.style.display = on ? 'none' : ''; });
            chip.style.display = on ? 'inline-flex' : 'none';
            if (on) {
                bar.setAttribute('data-tucked', '');
                bar.style.cssText = LOOK + ';position:fixed;left:auto;right:0;top:58%;bottom:auto;margin:0;width:auto;padding:0;border-right:0;border-radius:999px 0 0 999px;z-index:2147483000';
            } else {
                bar.removeAttribute('data-tucked');
                bar.removeAttribute('data-place');
                placeTry(bar, LOOK, null);
            }
        };
        const later = function () {
            clearTimeout(tuckT);
            const ms = Number(root.__ovTryTuckMs) > 0 ? Number(root.__ovTryTuckMs) : 6000;
            tuckT = setTimeout(function () { if (current() && !bar.contains(document.activeElement)) tuck(true); }, ms);
        };
        chip.addEventListener('click', function () { tuck(false); later(); try { use.focus({ preventScroll: true }); } catch { /* */ } });
        bar.addEventListener('pointerdown', later);
        bar.addEventListener('focusin', later);
        // Plan 53 (UX-04): opened again from the tab, the bar stayed open over the page once a tap or Tab took focus
        // away from its buttons after the tuck time, and Escape did nothing. Focus leaving re-arms the tuck; Escape
        // tucks it now and gives focus back to the tab it was opened from.
        bar.addEventListener('focusout', function (e) { if (!bar.contains(e.relatedTarget)) later(); });
        bar.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || bar.hasAttribute('data-tucked') || bar.getAttribute('data-place') !== 'float') return;
            e.preventDefault();
            e.stopPropagation();
            clearTimeout(tuckT);
            tuck(true);
            try { chip.focus({ preventScroll: true }); } catch { /* */ }
        });
        placeTry(bar, LOOK, null);
        later();
        // Kept in place while trying: a resize, or a navbar drawn again (sign-in), moves it where it fits.
        const keep = setInterval(function () {
            if (!current()) clearInterval(keep);
            else placeTry(bar, LOOK, null);
        }, 1500);
        const onResize = function () { if (current()) placeTry(bar, LOOK, null); };
        root.addEventListener('resize', onResize);
        closeBar = function () {
            clearTimeout(tuckT);
            clearInterval(keep);
            root.removeEventListener('resize', onResize);
            if (bar.parentNode) bar.parentNode.removeChild(bar);
        };
    }
    // 4.442.0 (the owner, 12-15: "why so much empty/wasted space at the top of a lot of websites"): the bar takes no row of
    // its own (4.439.0's row under the navbar was 70 px). It sits in the navbar's empty middle when that is wide enough
    // (most desktop widths), centred over it without changing the navbar's layout; otherwise it floats at the bottom,
    // above a phone's app bar (floating at the top, it covered each page's first row on a phone). nav: true/false forces.
    function placeTry(el, look, nav) {
        if (el.hasAttribute('data-tucked')) return;   // 4.458.0: tucked at the edge until a tap opens it
        const sp = document.querySelector('nav.openvibe-navbar .openvibe-navbar-spacer');
        const small = function (on) { el.querySelectorAll('button').forEach(function (b) { b.style.minHeight = on ? '36px' : '44px'; }); };
        if (!el.isConnected) { el.style.cssText = look + ';position:fixed;visibility:hidden;top:0;left:0'; small(true); document.body.appendChild(el); }
        const w = el.offsetWidth;
        const room = sp && sp.offsetParent !== null ? sp.clientWidth : 0;
        const inNav = nav == null ? room >= w + 24 : nav && room > 0;
        const where = inNav ? 'nav' : 'float';
        if (where === 'nav' && el.getAttribute('data-place') === 'nav' && el.parentNode === sp) return;
        if (where === 'float' && el.getAttribute('data-place') === 'float' && el.parentNode === document.body) { el.style.bottom = tryFloor(el); return; }
        el.setAttribute('data-place', where);
        if (inNav) {
            sp.style.position = 'relative';
            small(true);
            el.style.cssText = look + ';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:max-content;padding:2px 2px 2px 14px;box-shadow:none;z-index:1';
            sp.appendChild(el);
        } else {
            small(false);
            el.style.cssText = look + ';position:fixed;left:0;right:0;top:auto;margin:0 auto;width:max-content;z-index:2147483000';
            document.body.appendChild(el);
            el.style.bottom = tryFloor(el);
        }
    }
    // 12 px above whatever is fixed along the screen's bottom edge (an app bar, a chat composer, a sticky sign-in): 4.428.0,
    // at the very bottom it lay over Chat's message field and a tap there landed on Use it.
    function tryFloor(el) {
        let top = innerHeight;
        [0.1, 0.5, 0.9].forEach(function (fx) {
            const stack = document.elementsFromPoint(innerWidth * fx, innerHeight - 3);
            for (let i = 0; i < stack.length; i++) {
                if (el.contains(stack[i])) continue;
                for (let a = stack[i]; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
                    const pos = getComputedStyle(a).position;
                    if (pos === 'fixed' || pos === 'sticky') { const r = a.getBoundingClientRect(); if (r.height < innerHeight / 2) top = Math.min(top, r.top); break; }
                }
            }
        });
        return top < innerHeight ? Math.round(innerHeight - top + 12) + 'px' : 'calc(env(safe-area-inset-bottom,0px) + 12px)';
    }

    root.OpenVibeThemeTry = function () { whenReady(tryBar); };
    // Stop (theme-loader.js stopTry) closes the bar and takes it off the page.
    root.__ovTryBarClose = function () { if (closeBar) { closeBar(); closeBar = null; } const bar = document.getElementById('ov-try-bar'); if (bar) bar.remove(); };
    root.OpenVibeThemeTry();
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
