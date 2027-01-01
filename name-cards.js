/**
 * openvibe-shared/name-cards.js — three names dealt as living cards (item 124, 12-31).
 *
 * A new person is dealt three names (names.deal on the server) like cards from a hand: each lands, settles and its
 * figure wakes up (name-art.js). Pressing one brings it forward, and the button says "I'm VelvetComet". Deal again
 * gathers them and deals three others; Type my own turns the middle card into a field whose picture follows every
 * letter. Closing keeps the first card, and the page says so before. A page loads OVNames and OVNameArt first, then this
 * file (window.OVNameCards); it links name-cards.css beside itself and shows nothing until that look is here.
 *
 *   OVNameCards.mount(el, {
 *     cards,        // [{ name, from: 'site'|'moment'|'any', family, site? }] from names.deal
 *     onPick,       // (name, { own, kept }) → the person is this name now
 *     onAgain,      // () → cards (or a Promise of them): three others
 *     onOwn,        // (name) → a name they typed and was free (onPick when absent)
 *     check,        // (name) → Promise<{ free, near: [names] }>: Type my own shows only with it
 *     suggested,    // { name, from: 'Google' }: the name their sign-in gave, seen only by them
 *     hello,        // the heading ("Pick your name")
 *   }) → { name(), close(), destroy() }
 *
 * At a narrow width (a phone, the 420 px sign-in popup) one card is in front and the other two peep out behind it,
 * swiped like a hand; from 720 px the three lie side by side. A radio group: arrows choose, Enter takes it.
 * html[data-ov-motion=off] deals without motion, Calm (reduced) lets the cards fade in where they lie.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'name-cards.css': 'd99462d5d491' };
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const SITES = { live: 'Live', music: 'Music', games: 'Games', food: 'Food', chat: 'Chat', blog: 'Blog', design: 'Design', cam: 'Cam',
        tours: 'Tours', codes: 'Codes', quest: 'Quest', wiki: 'Wiki', fun: 'Fun' };
    const MOMENTS = { newyear: 'New Year\'s', night: 'tonight\'s', morning: 'this morning\'s', evening: 'this evening\'s', winter: 'this winter\'s',
        spring: 'this spring\'s', summer: 'this summer\'s', autumn: 'this autumn\'s', rain: 'a rainy day\'s' };
    const WORD = /^[A-Za-z]{1,20}$/;
    // A username as the platform allows it (usernames.js, Network's NAME_RE): 3 to 24 letters, digits and _.
    const OWN_MAX = 24, OWN_OK = /^[A-Za-z0-9_]{3,24}$/;
    const DEAL_MS = 140, LAND_MS = 700;
    let mounted = 0;

    /** The one short line under a card: where its name comes from. */
    function line(card) {
        const c = card || {};
        if (c.from === 'site') {
            const site = typeof c.site === 'string' && WORD.test(c.site) ? c.site : SITES[c.family];
            if (site) return 'from OpenVibe.' + site;
        }
        if (c.from === 'moment' && MOMENTS[c.family]) return MOMENTS[c.family];
        return 'from anywhere';
    }
    /** A name as it is said: its two words apart (VelvetComet → "Velvet Comet"). */
    function spoken(name) {
        const r = root && root.OVNames && root.OVNames.read(name);
        return r ? r.first.word + ' ' + r.second.word : String(name || '');
    }
    const motion = () => {
        const m = document.documentElement.getAttribute('data-ov-motion');
        if (m === 'off') return 'off';
        return m === 'reduced' || (!m && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'calm' : 'full';
    };
    function cssLink() {
        const have = document.getElementById('ov-name-cards-css');
        if (have) return have;
        const l = document.createElement('link'); l.id = 'ov-name-cards-css'; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + 'name-cards.css?v=' + CSS_REV['name-cards.css'];
        document.head.appendChild(l);
        return l;
    }
    const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const button = (cls, text) => { const b = make('button', 'ovnc-btn ' + cls, text); b.type = 'button'; return b; };

    function mount(el, opts = {}) {
        if (!el || !(root && root.OVNameArt)) return null;
        const look = cssLink();
        const o = opts, art = root.OVNameArt, timers = new Set();
        const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
        let cards = [], chosen = 0, own = null, busy = false, asked = 0, dealt = 0, first = '';
        const box = make('section', 'ovnc'), hid = 'ovnc-hello-' + (++mounted);
        box.setAttribute('aria-labelledby', hid);
        const hello = make('h2', 'ovnc-hello', o.hello || 'Pick your name'); hello.id = hid;
        const hand = make('div', 'ovnc-hand');
        hand.setAttribute('role', 'radiogroup'); hand.setAttribute('aria-labelledby', hid);
        const status = make('p', 'ovnc-status'); status.setAttribute('aria-live', 'polite');
        const chips = make('div', 'ovnc-chips');
        const go = button('ovnc-go'), say = button('ovnc-say', 'Say it');
        say.insertAdjacentHTML('afterbegin', '<i data-ov-icon="volume" aria-hidden="true"></i>');
        const again = button('ovnc-again', 'Deal again'), mine = button('ovnc-own', 'Type my own');
        const acts = make('div', 'ovnc-acts'), more = make('div', 'ovnc-more'), keep = make('p', 'ovnc-keep');
        acts.append(go, say); more.append(again);
        if (typeof o.check === 'function') more.append(mine);
        if (!(root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function')) say.hidden = true;
        box.append(hello, hand, status, chips, acts, more);
        const s = o.suggested;
        if (s && typeof s.name === 'string' && OWN_OK.test(s.name)) {
            const p = make('p', 'ovnc-sign', 'Or use the name from ' + (WORD.test(s.from || '') ? s.from : 'your sign-in') + ': ');
            const use = button('ovnc-suggested', s.name);
            // Into the field, so they see its picture and whether it is free before it is theirs.
            use.addEventListener('click', () => {
                if (typeof o.check !== 'function') return pick(s.name, { own: true });
                if (!own) ownMode(true);
                own.value = s.name; typed();
            });
            p.append(use, make('small', 'ovnc-only', 'only you see this'));
            box.append(p);
        }
        box.append(keep);
        el.replaceChildren(box);

        const current = () => own ? own.value.trim() : (cards[chosen] || {}).name || '';
        function paint() {
            const n = hand.children.length;
            [...hand.children].forEach((c, i) => {
                const d = (i - chosen + n) % n, at = d === 0 ? 0 : d === 1 ? 1 : -1;
                c.dataset.pos = String(at);
                c.setAttribute('aria-checked', String(i === chosen));
                c.tabIndex = i === chosen ? 0 : -1;
            });
            const name = current(), free = !own || own.dataset.free === 'yes';
            go.textContent = name ? 'I\'m ' + name : 'Type a name';
            go.disabled = busy || !name || !free;
            say.setAttribute('aria-label', 'Say ' + (name || 'the name') + ' aloud');
            say.disabled = !name;
            mine.textContent = own ? 'Back to the cards' : 'Type my own';
            keep.textContent = first ? 'Closing this keeps ' + first + '.' : '';
        }
        function choose(i, focus) {
            if (own || !cards.length) return;
            chosen = (i + cards.length) % cards.length;
            paint();
            if (focus) hand.children[chosen].focus();
        }
        function card(c, i, m) {
            const e = make('div', 'ovnc-card');
            e.setAttribute('role', 'radio');
            e.style.setProperty('--i', String(i));
            e.style.setProperty('--len', String(Math.max(8, c.name.length)));
            const pic = make('div', 'ovnc-art'), name = make('div', 'ovnc-name', c.name), from = make('div', 'ovnc-from', line(c));
            e.setAttribute('aria-label', c.name + ', ' + line(c));
            e.append(pic, name, from);
            art.mount(pic, c.name, { size: 240, still: m !== 'off' });
            if (m !== 'off') {
                e.classList.add(m === 'calm' ? 'is-fading' : 'is-dealing');
                later(() => { e.classList.remove('is-dealing', 'is-fading'); e.classList.add('is-awake'); if (e.isConnected) art.mount(pic, c.name, { size: 240 }); }, LAND_MS + i * DEAL_MS);
            } else e.classList.add('is-awake');
            e._art = pic;
            return e;
        }
        function hold(list) {
            cards = (Array.isArray(list) ? list : []).filter((c) => c && typeof c.name === 'string' && OWN_OK.test(c.name)).slice(0, 3);
            first = cards[0] ? cards[0].name : '';
        }
        function deal(list) {
            hold(list);
            chosen = 0;
            const m = motion();
            hand.replaceChildren(...cards.map((c, i) => card(c, i, m)));
            paint();
        }
        function pick(name, how = {}) {
            if (!name) return;
            if (how.own && typeof o.onOwn === 'function' && !how.kept) o.onOwn(name);
            else if (typeof o.onPick === 'function') o.onPick(name, { own: !!how.own, kept: !!how.kept });
        }
        function ownMode(on) {
            if (on) {
                busy = false; hand.classList.remove('is-gathering');   // a deal on its way waits behind the field
                // No card was dealt: the field comes on a blank card of its own, so Type my own is never a dead button.
                if (!hand.children.length) { const b = card({ name: 'Your name' }, 0, 'off'); b.setAttribute('aria-label', 'Your own name'); hand.append(b); }
                chosen = Math.min(1, hand.children.length - 1);
                const mid = hand.children[chosen];
                own = make('input', 'ovnc-field');
                Object.assign(own, { type: 'text', autocomplete: 'username', spellcheck: false, maxLength: OWN_MAX, placeholder: 'Your name' });
                own.setAttribute('aria-label', 'Your own name'); own.setAttribute('autocapitalize', 'off');
                mid.querySelector('.ovnc-name').replaceWith(own);
                mid.querySelector('.ovnc-from').textContent = 'yours';
                mid.classList.add('is-own');
                own.addEventListener('input', typed);
                own.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) { e.preventDefault(); go.click(); } });
                own.focus();
                typed();
            } else {
                own = null; asked++;
                status.textContent = ''; chips.replaceChildren();
                deal(cards);
            }
            paint();
        }
        function typed() {
            const v = own.value.trim(), me = ++asked, mid = own.closest('.ovnc-card');
            art.mount(mid._art, v || 'Your name', { size: 240 });
            own.dataset.free = '';
            chips.replaceChildren();
            if (!v) status.textContent = '';
            else if (!OWN_OK.test(v)) status.textContent = 'Letters, digits and _, 3 to ' + OWN_MAX + ' of them';
            else {
                status.textContent = 'Looking…';
                Promise.resolve(o.check(v)).then((r) => {
                    if (me !== asked || !own) return;
                    own.dataset.free = r && r.free ? 'yes' : 'no';
                    status.textContent = r && r.free ? v + ' is free' : v + ' is taken. These are free:';
                    if (!(r && r.free)) chips.replaceChildren(...(Array.isArray(r && r.near) ? r.near : []).filter((n) => typeof n === 'string' && OWN_OK.test(n)).slice(0, 3).map((n) => {
                        const c = button('ovnc-chip', n);
                        c.addEventListener('click', () => { own.value = n; typed(); own.focus(); });
                        return c;
                    }));
                    paint();
                }, () => { if (me === asked && own) status.textContent = 'Could not look just now. Try again.'; });
            }
            paint();
        }
        async function dealAgain() {
            if (busy || typeof o.onAgain !== 'function') return;
            if (own) ownMode(false);
            const me = ++dealt;
            busy = true; paint();
            const m = motion();
            if (m === 'full') hand.classList.add('is-gathering');
            try {
                const [next] = await Promise.all([Promise.resolve(o.onAgain()), new Promise((ok) => m === 'full' ? later(ok, 320) : ok())]);
                if (me !== dealt) return;   // asked again meanwhile: only the newest three are held for this visit
                // Somebody types by now: the three wait behind the field. Back at the cards already: they are dealt.
                if (Array.isArray(next) && next.length) { if (own) hold(next); else deal(next); }
            } catch (e) {
                if (me !== dealt) return;
                if (!own) status.textContent = 'Could not deal just now. Try again.';
            }
            hand.classList.remove('is-gathering');
            busy = false; paint();
        }

        hand.addEventListener('click', (e) => {
            const c = e.target.closest('.ovnc-card');
            if (c && !own) choose([...hand.children].indexOf(c), true);
        });
        hand.addEventListener('keydown', (e) => {
            if (own || e.target === own) return;
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (step) { e.preventDefault(); choose(chosen + step, true); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go.click(); }
        });
        // A swipe across the hand brings the next card (or the one before) to the front.
        let x0 = null, swiped = false;
        hand.addEventListener('pointerdown', (e) => { x0 = e.isPrimary ? e.clientX : null; swiped = false; });
        hand.addEventListener('pointerup', (e) => {
            if (x0 == null || own) return;
            const dx = e.clientX - x0; x0 = null;
            if (Math.abs(dx) > 40) { swiped = true; choose(chosen + (dx < 0 ? 1 : -1), false); }
        });
        // The click a swipe may leave behind does not choose the card under the finger as well.
        hand.addEventListener('click', (e) => { if (swiped) { swiped = false; e.stopImmediatePropagation(); } }, true);
        go.addEventListener('click', () => pick(current(), { own: !!own }));
        say.addEventListener('click', () => {
            const u = new root.SpeechSynthesisUtterance(spoken(current()));
            u.lang = 'en';
            root.speechSynthesis.cancel(); root.speechSynthesis.speak(u);
        });
        again.addEventListener('click', dealAgain);
        mine.addEventListener('click', () => ownMode(!own));

        // Nothing is seen (and nothing dealt) before its look: the cards land once name-cards.css is here.
        let gone = false, started = false;
        first = ((Array.isArray(o.cards) ? o.cards : []).find((c) => c && typeof c.name === 'string' && OWN_OK.test(c.name)) || {}).name || '';
        const start = () => { if (started || gone) return; started = true; box.style.visibility = ''; deal(o.cards); };
        if (look.sheet) start();
        else {
            box.style.visibility = 'hidden';
            look.addEventListener('load', start, { once: true });
            look.addEventListener('error', start, { once: true });
        }
        const destroy = () => { gone = true; for (const t of timers) clearTimeout(t); timers.clear(); el.replaceChildren(); };
        return {
            name: current,
            /** The person closed the cards without choosing: they keep the first card they were dealt. */
            close() { if (gone) return null; const kept = first; destroy(); pick(kept, { kept: true }); return kept || null; },
            destroy,
        };
    }

    const api = { mount, line, spoken };
    if (root) root.OVNameCards = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
