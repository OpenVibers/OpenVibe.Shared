/**
 * openvibe-shared/ov-compat.js — the browser's optional parts, safe on every browser (4.398.0; the owner, 12-11: "fix …
 * any other speech synthesis issues, or any other browser compatibility issues … maximized compatibility").
 *
 * 12-11: @thedonald's Android browser has no speech engine, and Live's go-live page called speechSynthesis bare: seven
 * streams ended in a second with "speechSynthesis is not defined". A sweep of every site found the same kind of call
 * elsewhere: desktop notifications (missing in iPhone Safari tabs; a constructor Android Chrome refuses), copy buttons with
 * no fallback where the Clipboard API is missing or refused (in-app browsers, older WebViews), crypto.randomUUID (older
 * Safari and WebViews), and speech that fails silently (no tap yet, Chrome's 15-second cut, an end that never comes).
 * Each call here works, or answers plainly that it cannot, on every browser. The navbar loads this file on every page;
 * a page that needs it before the navbar has run includes it itself (/shared/ov-compat.js).
 *
 *   OVCompat.can                       what this browser has: speech, recognition, notifications, share, wakeLock,
 *                                      vibrate, clipboard, pip, barcode, idle, media, offscreen, inApp
 *   OVCompat.copy(text)                → Promise<boolean>: the Clipboard API, else a hidden text box and the copy command
 *   OVCompat.uuid()                    → a v4 id: crypto.randomUUID, else getRandomValues
 *   OVCompat.idle(fn, timeout)         requestIdleCallback where there is one, else a short timeout
 *   OVCompat.inApp()                   the name of an app's built-in browser (Instagram, Facebook, TikTok …) or ''
 *   OVCompat.media(constraints)        → Promise<MediaStream>: getUserMedia, or an error that says what to do
 *   OVCompat.notifications             .supported, .permission ('granted'|'denied'|'default'|'unsupported'),
 *                                      .ask() → Promise<permission>, .show(title, options) → a notification or null
 *                                      (through the service worker where the page's constructor is refused)
 *   OVCompat.speech                    the one speech engine every site reads aloud with:
 *       .available                     the browser has one
 *       .unlocked                      a tap or key has let it speak (browsers refuse to speak before one)
 *       .speak(text, options)          → Promise<'done'|'cut'|'locked'|'unavailable'|'error'>; options: rate, pitch,
 *                                      volume (0..1), voice (a voice, its name, or its index in voices()), lang,
 *                                      maxWaitMs (the longest one piece may take before it is given up)
 *       .cancel()                      stops what is speaking and what waits
 *       .voices()                      → Promise<voices>: waits for the browser's list (at most 1.5 s)
 *       .chunks(text, max)             the pieces a text is spoken in (Chrome stops one utterance after about 15 s)
 *   'ov-speech-locked' (document)      once, when speak() was refused for want of a tap: a page can offer one
 */
(function (root) {
    'use strict';
    if (!root || root.OVCompat) return;
    const nav = root.navigator || {};
    const doc = root.document || null;
    const fn = (v) => typeof v === 'function';

    // ── Small things ────────────────────────────────────────────────────────────────────────────────────────────────
    function uuid() {
        const c = root.crypto;
        try { if (c && fn(c.randomUUID)) return c.randomUUID(); } catch { /* not a secure page */ }
        const b = new Uint8Array(16);
        if (c && fn(c.getRandomValues)) c.getRandomValues(b);
        else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
        b[6] = (b[6] & 15) | 64;
        b[8] = (b[8] & 63) | 128;
        const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }

    function idle(cb, timeout = 1000) {
        if (fn(root.requestIdleCallback)) return root.requestIdleCallback(cb, { timeout });
        return root.setTimeout(() => cb({ didTimeout: true, timeRemaining: () => 0 }), Math.min(timeout, 50));
    }

    const IN_APP = [[/Instagram/i, 'Instagram'], [/FBAN|FBAV|FB_IAB/i, 'Facebook'], [/musical_ly|TikTok|BytedanceWebview/i, 'TikTok'],
        [/Snapchat/i, 'Snapchat'], [/Twitter|TwitterAndroid/i, 'X'], [/\bLine\//i, 'LINE'], [/LinkedInApp/i, 'LinkedIn'],
        [/Pinterest/i, 'Pinterest'], [/GSA\//i, 'Google app'], [/Discord/i, 'Discord'], [/; wv\)/, 'an app']];
    function inApp() {
        const ua = String(nav.userAgent || '');
        for (const [rx, name] of IN_APP) if (rx.test(ua)) return name;
        return '';
    }

    function legacyCopy(text) {
        if (!doc || !doc.body || !fn(doc.execCommand)) return false;
        const box = doc.createElement('textarea');
        box.value = text;
        box.setAttribute('readonly', '');
        box.setAttribute('aria-hidden', 'true');
        box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none';
        const active = doc.activeElement;
        doc.body.appendChild(box);
        box.select();
        try { box.setSelectionRange(0, text.length); } catch { /* an old browser */ }
        let ok = false;
        try { ok = !!doc.execCommand('copy'); } catch { ok = false; }
        box.remove();
        try { if (active && fn(active.focus)) active.focus({ preventScroll: true }); } catch { /* */ }
        return ok;
    }

    /** Copy words: the Clipboard API where the browser has it and allows it, else the copy command. */
    async function copy(text) {
        const s = text == null ? '' : String(text);
        const cb = nav.clipboard;
        if (cb && fn(cb.writeText) && root.isSecureContext !== false) {
            try { await cb.writeText(s); return true; } catch { /* refused: an embed without the permission, an old WebView */ }
        }
        return legacyCopy(s);
    }

    function media(constraints) {
        const md = nav.mediaDevices;
        if (md && fn(md.getUserMedia)) return md.getUserMedia(constraints);
        const app = inApp();
        const words = root.isSecureContext === false ? 'The camera and microphone need a secure page (https).'
            : app ? `${app === 'an app' ? 'This app' : app}'s built-in browser can't use the camera or microphone. Open the page in Chrome or Safari.`
                : "This browser can't use a camera or microphone. Try a current Chrome, Firefox, Edge or Safari.";
        const err = new Error(words);
        err.name = 'NotSupportedError';
        return Promise.reject(err);
    }

    // ── Notifications ───────────────────────────────────────────────────────────────────────────────────────────────
    const N = () => (fn(root.Notification) ? root.Notification : null);
    const notifications = {
        get supported() { return !!N(); },
        get permission() { const n = N(); return n ? String(n.permission || 'default') : 'unsupported'; },
        async ask() {
            const n = N();
            if (!n) return 'unsupported';
            if (n.permission !== 'default') return n.permission;
            try {
                // Older Safari takes a callback and returns nothing.
                const p = await new Promise((resolve) => { const r = n.requestPermission(resolve); if (r && fn(r.then)) r.then(resolve, () => resolve('default')); });
                return String(p || n.permission || 'default');
            } catch { return String(n.permission || 'default'); }
        },
        show(title, options) {
            const n = N();
            if (!n || n.permission !== 'granted') return null;
            try { return new n(title, options); } catch {
                // Android Chrome: "Illegal constructor. Use ServiceWorkerRegistration.showNotification()".
                try {
                    if (nav.serviceWorker && fn(nav.serviceWorker.getRegistration)) {
                        nav.serviceWorker.getRegistration().then((reg) => reg && reg.showNotification(title, options)).catch(() => {});
                    }
                } catch { /* */ }
                return null;
            }
        },
    };

    // ── Speech ──────────────────────────────────────────────────────────────────────────────────────────────────────
    const synth = () => (root.speechSynthesis && fn(root.speechSynthesis.speak) && fn(root.SpeechSynthesisUtterance) ? root.speechSynthesis : null);
    const MAX_PIECE = 180;   // about 12 s at rate 1: under the 15 s after which Chrome drops an utterance
    let unlocked = !!(nav.userActivation && nav.userActivation.hasBeenActive);
    let toldLocked = false;
    const waiting = [];      // { text, opts, resolve }
    let speaking = null;     // the item being read
    let gen = 0;             // bumped by cancel(): pieces of an older generation stop

    function chunks(text, max = MAX_PIECE) {
        const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!s) return [];
        const out = [];
        let rest = s;
        while (rest.length > max) {
            const part = rest.slice(0, max + 1);
            // The last sentence end, else the last comma or dash, else the last space, inside the limit.
            let cut = Math.max(part.lastIndexOf('. '), part.lastIndexOf('! '), part.lastIndexOf('? '), part.lastIndexOf('。'));
            if (cut < max * 0.4) cut = Math.max(cut, part.lastIndexOf(', '), part.lastIndexOf('; '), part.lastIndexOf(' – '), part.lastIndexOf(' - '));
            if (cut < max * 0.4) cut = part.lastIndexOf(' ');
            if (cut < 1) cut = max;
            out.push(rest.slice(0, cut + 1).trim());
            rest = rest.slice(cut + 1).trim();
        }
        if (rest) out.push(rest);
        return out;
    }

    let voiceList = null;
    function voices() {
        const s = synth();
        if (!s) return Promise.resolve([]);
        const now = () => { try { return s.getVoices() || []; } catch { return []; } };
        const have = now();
        if (have.length) { voiceList = have; return Promise.resolve(have); }
        return new Promise((resolve) => {
            let done = false;
            const finish = () => { if (done) return; done = true; voiceList = now(); resolve(voiceList); };
            try { s.addEventListener('voiceschanged', finish, { once: true }); } catch { /* */ }
            root.setTimeout(finish, 1500);
        });
    }

    function pickVoice(want, lang) {
        const list = voiceList || [];
        if (want && typeof want === 'object') return want;
        if (typeof want === 'number' || (typeof want === 'string' && /^\d+$/.test(want))) return list[Number(want)] || null;
        if (typeof want === 'string' && want) return list.find((v) => v.name === want || v.voiceURI === want) || null;
        if (lang) return list.find((v) => v.lang === lang) || list.find((v) => String(v.lang || '').startsWith(String(lang).slice(0, 2))) || null;
        return null;
    }

    function speakPiece(s, piece, opts, myGen) {
        return new Promise((resolve) => {
            if (myGen !== gen) { resolve('cut'); return; }
            let settled = false;
            const rate = Number(opts.rate) > 0 ? Number(opts.rate) : 1;
            // An end that never comes (some Android browsers, a voice that fails quietly) must not hold the queue for good.
            const wait = Number(opts.maxWaitMs) > 0 ? Number(opts.maxWaitMs) : Math.max(4000, (piece.length * 90) / rate + 3000);
            const end = (word) => {
                if (settled) return;
                settled = true;
                root.clearTimeout(timer);
                resolve(word);
            };
            const timer = root.setTimeout(() => { try { s.cancel(); } catch { /* */ } end('cut'); }, wait);
            let u;
            try {
                u = new root.SpeechSynthesisUtterance(piece);
                u.rate = Math.min(10, Math.max(0.1, rate));
                if (Number.isFinite(Number(opts.pitch))) u.pitch = Math.min(2, Math.max(0, Number(opts.pitch)));
                if (Number.isFinite(Number(opts.volume))) u.volume = Math.min(1, Math.max(0, Number(opts.volume)));
                const v = pickVoice(opts.voice, opts.lang);
                if (v) u.voice = v;
                if (opts.lang) u.lang = String(opts.lang);
                u.onend = () => end('done');
                u.onerror = (e) => {
                    const why = String((e && e.error) || '');
                    if (why === 'not-allowed') { unlocked = false; end('locked'); return; }
                    end(why === 'interrupted' || why === 'canceled' ? 'cut' : 'error');
                };
                s.speak(u);
                // Chrome can leave the engine paused after a tab was hidden: nothing would ever be read.
                try { if (s.paused) s.resume(); } catch { /* */ }
            } catch { end('error'); }
        });
    }

    async function readItem(item) {
        const s = synth();
        if (!s) return 'unavailable';
        if (!voiceList) await voices();
        const myGen = gen;
        let result = 'done';
        for (const piece of chunks(item.text)) {
            const r = await speakPiece(s, piece, item.opts, myGen);
            if (r !== 'done') { result = r; if (r !== 'cut' || myGen !== gen) break; }
            if (myGen !== gen) { result = 'cut'; break; }
        }
        return result;
    }

    async function pump() {
        if (speaking) return;
        while (waiting.length) {
            speaking = waiting.shift();
            let r;
            try { r = await readItem(speaking); } catch { r = 'error'; }
            speaking.resolve(r);
            if (r === 'locked') tellLocked();
        }
        speaking = null;
    }

    function tellLocked() {
        if (toldLocked || !doc) return;
        toldLocked = true;
        try { doc.dispatchEvent(new root.CustomEvent('ov-speech-locked')); } catch { /* */ }
    }

    function speak(text, opts = {}) {
        if (!synth()) return Promise.resolve('unavailable');
        if (!String(text == null ? '' : text).trim()) return Promise.resolve('done');
        // A browser that says whether the page has had a tap (Chrome, Safari 16.4+, Firefox) and says no: speaking now
        // would be refused, or on an iPhone would silently never start. One that cannot say tries.
        const act = nav.userActivation;
        if (!unlocked && act && !act.hasBeenActive) { tellLocked(); return Promise.resolve('locked'); }
        if (act && act.hasBeenActive) unlocked = true;
        return new Promise((resolve) => { waiting.push({ text, opts: opts || {}, resolve }); pump(); });
    }

    function cancel() {
        gen++;
        while (waiting.length) waiting.shift().resolve('cut');
        const s = synth();
        try { if (s) s.cancel(); } catch { /* */ }
    }

    // The first tap or key lets speech run (iPhone Safari and Chrome refuse speak() before one): an empty, silent
    // utterance inside that gesture opens the engine for the rest of the visit.
    function unlock() {
        if (unlocked) return;
        unlocked = true;
        const s = synth();
        if (!s) return;
        try { const u = new root.SpeechSynthesisUtterance(' '); u.volume = 0; s.speak(u); } catch { /* */ }
    }
    if (doc && fn(doc.addEventListener)) {
        for (const type of ['pointerdown', 'keydown', 'touchend']) doc.addEventListener(type, unlock, { capture: true, once: true, passive: true });
    }
    // A hidden tab: Chrome pauses the engine and may never resume it. On Android it can also be left "speaking" an
    // utterance that never plays, so every later one was cut silently (12-11, the owner live from a phone: "when I went
    // back to the tab after switching apps, I can't hear tts from chat anymore"): back in view, a busy engine starts over
    // (the piece it held is cut; the queue goes on).
    if (doc && fn(doc.addEventListener)) {
        doc.addEventListener('visibilitychange', () => {
            const s = synth();
            if (!s || doc.visibilityState !== 'visible') return;
            try { if (s.speaking || s.pending) s.cancel(); } catch { /* */ }
            try { if (s.paused || s.speaking === false) s.resume(); } catch { /* */ }
        });
    }

    const speech = {
        get available() { return !!synth(); },
        get unlocked() { return unlocked; },
        speak, cancel, voices, chunks,
    };

    const can = {
        get speech() { return !!synth(); },
        get recognition() { return fn(root.SpeechRecognition) || fn(root.webkitSpeechRecognition); },
        get notifications() { return !!N(); },
        get share() { return fn(nav.share); },
        get wakeLock() { return !!(nav.wakeLock && fn(nav.wakeLock.request)); },
        get vibrate() { return fn(nav.vibrate); },
        get clipboard() { return !!(nav.clipboard && fn(nav.clipboard.writeText)) || !!(doc && fn(doc.execCommand)); },
        get pip() { return !!(doc && doc.pictureInPictureEnabled); },
        get barcode() { return fn(root.BarcodeDetector); },
        get idle() { return fn(root.requestIdleCallback); },
        get media() { return !!(nav.mediaDevices && fn(nav.mediaDevices.getUserMedia)); },
        get offscreen() { return fn(root.OffscreenCanvas); },
        get inApp() { return inApp(); },
    };

    root.OVCompat = { can, copy, uuid, idle, inApp, media, notifications, speech, version: 1 };
    try { if (doc) doc.dispatchEvent(new root.CustomEvent('ov-compat-ready')); } catch { /* */ }
})(typeof window !== 'undefined' ? window : globalThis);
