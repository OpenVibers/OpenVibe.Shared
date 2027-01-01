/*!
 * ov-speak.js — words read aloud, the same way on every OpenVibe site (4.308.0; the owner, 2026-11-17: "There should be
 * a feature for the sessions and codes and actor and etc where it will read out it's messages using text to speech if
 * configured"). A session (ov-session.js: Vibe, Codes, Actor, rooms) reads its agents' new answers when the person turns
 * it on; any page may read any text on demand.
 *
 * Voices, chosen by the person, kept on this device:
 *   device    this browser's own voices (speechSynthesis): free, at once, and nothing leaves the device
 *   openvibe  OpenVibe's natural voices (Google, Polly) through the Frame's POST /speech, charged by the character to
 *             the person's own AI allowance, then their Balance
 *   machine   a voice on the person's own computer (their OpenVibe Link: Piper, Kokoro) through the Frame's own
 *             POST /speech/machine, free (plan 141). Off unless the page asks (configure({ machine: true })), and
 *             offered only when that computer says it can answer (GET /speech/machine). Its own address, so a Frame
 *             without it answers 404: never the paid /speech, never another voice in its place.
 *
 *   OpenVibeSpeak.prefs()               → { on, engine: 'device'|'openvibe'|'machine', voice, rate, volume }
 *                                       (volume 0.1–1, 1 by default: how loud the words are, on either voice)
 *   OpenVibeSpeak.save(partial)         → the prefs, saved (and an 'ov-speak-prefs' event on window)
 *   OpenVibeSpeak.configure({ base, headers, machine })   where the Frame is, how to sign a request, own computer on
 *   OpenVibeSpeak.machine()             → Promise<{ name, voices } | null>: the person's computer, when it can read
 *   OpenVibeSpeak.say(text, { who, headers })   queue words (markdown, code and links made speakable; `who` read
 *                                       first; `headers`, the sign-in they arrived under, read only as that person;
 *                                       the sign-in now when not given)
 *   OpenVibeSpeak.stop()                stop and empty the queue
 *   OpenVibeSpeak.speaking()            is it reading now
 *   OpenVibeSpeak.on(fn)                fn({ speaking, error }) on every change; returns an off()
 *   OpenVibeSpeak.deviceVoices()        this browser's voices, the person's language first
 *   OpenVibeSpeak.VOICES                OpenVibe's voices: [{ id, name, line }]
 *   OpenVibeSpeak.speakable(markdown)   the words as they are read
 */
(function (root) {
    'use strict';
    if (root.OpenVibeSpeak) return;
    const KEY = 'ov:speak';
    const DEFAULTS = { on: false, engine: 'device', voice: '', rate: 1, volume: 1 };
    // Never 0: a person who wants silence turns reading off, so a voice that is on is always heard.
    const loud = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0.1, n)) : 1; };
    // OpenVibe's voices (OpenVibe.AI server/providers/speech.js ids; WaveNet and Neural are the natural ones).
    const VOICES = [
        { id: 'gc_wave_queen', name: 'Wave Queen', line: 'Warm, American' },
        { id: 'gc_wave_daddy', name: 'Wave Daddy', line: 'Calm, American' },
        { id: 'gc_wave_brit', name: 'Wave Brit', line: 'Clear, British' },
        { id: 'gc_podcast_girl', name: 'Podcast', line: 'Bright, American' },
        { id: 'gc_news_anchor', name: 'News Anchor', line: 'Steady, American' },
        { id: 'gc_lady_london', name: 'Lady London', line: 'Crisp, British' },
    ];
    let cfg = { base: null, headers: () => ({}), machine: false };
    const ENGINES = ['device', 'openvibe', 'machine'];
    const queue = [];
    let busy = false, stopped = 0, audio = null, lastError = null;
    const listeners = new Set();
    const tell = () => { for (const fn of listeners) { try { fn({ speaking: busy, error: lastError }); } catch { /* a listener's own fault */ } } };

    function prefs() {
        try { const p = { ...DEFAULTS, ...JSON.parse(root.localStorage.getItem(KEY) || '{}') }; p.volume = loud(p.volume); return p; } catch { return { ...DEFAULTS }; }
    }
    function save(partial) {
        const was = prefs();
        const next = { ...was, ...(partial || {}) };
        next.rate = Math.min(2, Math.max(0.5, Number(next.rate) || 1));
        next.engine = ENGINES.includes(next.engine) ? next.engine : 'device';
        next.volume = loud(next.volume);
        try { root.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* no storage: this page only */ }
        // Off, or another voice chosen: what was being read stops, so no word goes on to the voice left behind.
        if (!next.on || next.engine !== was.engine) stop();
        else if (audio) audio.volume = next.volume; // an OpenVibe voice reading now changes at once
        try { root.dispatchEvent(new CustomEvent('ov-speak-prefs', { detail: next })); } catch { /* old browser */ }
        return next;
    }
    function configure(o) { cfg = { ...cfg, ...(o || {}) }; cfg.machine = cfg.machine === true; }
    const signed = () => (typeof cfg.headers === 'function' ? cfg.headers() : cfg.headers || {}) || {};
    // Whose words these are: the sign-in a request carries. Words are read for the person signed in
    // when they were queued, and only while that person is still the one signed in. The person is the token's account:
    // its subject_id (the usr_… person a Network token names, as ov-composer.js reads it) first, else its sub or id, so
    // a token renewed mid-answer (the navbar refreshes it at expiry) goes on reading as them, and another account never
    // does, even where two accounts' tokens share a sub; a token that names no one is compared whole.
    const auth = (h) => { const k = Object.keys(h || {}).find((x) => x.toLowerCase() === 'authorization'); return k && typeof h[k] === 'string' ? h[k].trim() : ''; };
    const claim = (v) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
    const signer = (h = signed()) => {
        const a = auth(h);
        try {
            const p = JSON.parse(atob(a.replace(/^Bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
            if (p && claim(p.subject_id)) return `s:${claim(p.subject_id)}`;
            if (p && claim(p.sub || p.id)) return `u:${claim(p.sub || p.id)}`;
        } catch { /* not a JWT */ }
        return a;
    };
    const signedIn = (h) => auth(h) !== '';
    const SWITCHED = 'The sign-in changed: reading stopped';

    // The person's own computer, as the Frame says it is now: { name, voices: [{ id, name, line }] } or null. Asked once
    // at a time; an answer for another Frame or another sign-in (the account changed while it waited) is null, and so is
    // anything that is not a clear yes (a 404, an error, a malformed answer): the choice then stays hidden.
    let asking = null;
    const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    function machineFrom(j) {
        if (!j || j.ok !== true) return null;
        const name = text(j.name, 60) || 'Your computer';
        const voices = (Array.isArray(j.voices) ? j.voices : []).filter((v) => v && text(v.id, 80) && text(v.name, 60)).slice(0, 12)
            .map((v) => ({ id: text(v.id, 80), name: text(v.name, 60), line: text(v.line, 80) }));
        return { name, voices };
    }
    function machine() {
        // Signed out: nothing is asked (the Frame would only say no), and the choice stays hidden.
        if (!cfg.machine || !cfg.base || !signedIn(signed())) return Promise.resolve(null);
        const key = `${cfg.base}\n${JSON.stringify(signed())}`;
        if (asking && asking.key === key) return asking.job;
        const mine = { key };
        mine.job = fetch(`${cfg.base}/speech/machine`, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json', ...signed() } })
            .then((r) => (r.ok ? r.json() : null)).then(machineFrom, () => null)
            .then((m) => (cfg.machine && `${cfg.base}\n${JSON.stringify(signed())}` === key ? m : null))
            .finally(() => { if (asking === mine) asking = null; });
        asking = mine;
        return mine.job;
    }
    const deviceOk = () => typeof root.speechSynthesis !== 'undefined' && typeof root.SpeechSynthesisUtterance === 'function';

    /** Markdown made speakable: code is not read, a link is its words, a bare address is "a link", marks go. */
    function speakable(md) {
        return String(md == null ? '' : md)
            .replace(/```[\s\S]*?```/g, ' (code) ')
            .replace(/`([^`]{1,60})`/g, '$1').replace(/`[^`]*`/g, ' (code) ')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
            .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, '$1')
            .replace(/https?:\/\/\S+/g, 'a link')
            .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*>\s?/gm, '')
            .replace(/\|/g, ', ').replace(/[*_~]{1,3}([^*_~\n]+)[*_~]{1,3}/g, '$1')
            .replace(/\[(?:E|S)\d+\]/g, '')
            .replace(/\s+/g, ' ').trim()
            .slice(0, 6000);
    }
    /** Pieces a voice reads well: whole sentences, at most about 220 characters (a long utterance stalls in Chrome). */
    function pieces(text) {
        const out = [];
        let cur = '';
        for (const s of String(text).match(/[^.!?…]+[.!?…]*\s*/g) || []) {
            if ((cur + s).length > 220 && cur) { out.push(cur.trim()); cur = ''; }
            if (s.length > 220) { for (let i = 0; i < s.length; i += 200) out.push(s.slice(i, i + 200).trim()); continue; }
            cur += s;
        }
        if (cur.trim()) out.push(cur.trim());
        return out.filter(Boolean);
    }

    function deviceVoices() {
        if (!deviceOk()) return [];
        const lang = String((root.navigator && root.navigator.language) || 'en').slice(0, 2).toLowerCase();
        return root.speechSynthesis.getVoices().map((v) => ({ id: v.name, name: v.name.replace(/\s*\(.*\)$/, ''), line: `${v.lang}${v.localService ? '' : ' · online'}`, lang: v.lang }))
            .sort((a, b) => Number(!a.lang.toLowerCase().startsWith(lang)) - Number(!b.lang.toLowerCase().startsWith(lang)) || a.name.localeCompare(b.name));
    }

    function sayDevice(piece, p, ticket) {
        return new Promise((done) => {
            const u = new root.SpeechSynthesisUtterance(piece);
            const v = p.voice && root.speechSynthesis.getVoices().find((x) => x.name === p.voice);
            if (v) { u.voice = v; u.lang = v.lang; }
            u.rate = p.rate;
            u.volume = prefs().volume;
            let ended = false;
            const end = () => { if (!ended) { ended = true; done(); } };
            u.onend = end; u.onerror = end;
            if (ticket !== stopped) return end();
            root.speechSynthesis.speak(u);
            // A voice that never says it ended (some engines): move on after a generous time.
            setTimeout(end, Math.max(4000, piece.length * 120 / p.rate));
        });
    }
    async function fetchVoice(piece, p, as) {
        const own = p.engine === 'machine';
        if (!cfg.base) throw new Error(own ? 'Your computer\'s voice needs the Frame' : 'OpenVibe voices need the Frame');
        // Checked again before every piece: a page that has not turned it on never sends words to a computer.
        if (own && !cfg.machine) throw new Error('Your computer\'s voice is not on here: choose another voice');
        // And signed in, as the person the words were queued for: signed out, nothing is sent; another sign-in since
        // (an account switched mid-answer) never gets the rest of the last person's words, on their computer or their bill.
        const h = signed();
        if (!signedIn(h)) throw new Error(own ? 'Sign in to use your computer\'s voice' : 'Sign in to hear OpenVibe voices');
        if (signer(h) !== as) throw new Error(SWITCHED);
        const r = await fetch(`${cfg.base}${own ? '/speech/machine' : '/speech'}`, {
            method: 'POST', credentials: 'omit',
            headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg', ...h },
            body: JSON.stringify({ text: piece, voice: own ? text(p.voice, 80) : p.voice && VOICES.some((x) => x.id === p.voice) ? p.voice : VOICES[0].id, speed: p.rate }),
        });
        if (!r.ok) {
            const j = await r.json().catch(() => null);
            throw new Error((j && (j.error && (j.error.message || j.error))) || (own ? 'Your computer did not answer: choose another voice'
                : r.status === 402 ? 'Your free AI is used up: OpenVibe voices need your Vibes' : `The voice did not answer (${r.status})`));
        }
        return URL.createObjectURL(await r.blob());
    }
    function play(url, ticket) {
        return new Promise((done) => {
            if (ticket !== stopped) { URL.revokeObjectURL(url); return done(); }
            audio = new Audio(url);
            audio.volume = prefs().volume; // read as each piece starts: a change mid-answer holds
            const end = () => { URL.revokeObjectURL(url); audio = null; done(); };
            audio.onended = end; audio.onerror = end;
            audio.play().catch(end);
        });
    }

    async function pump() {
        if (busy) return;
        busy = true; lastError = null; tell();
        const ticket = stopped;
        try {
            while (queue.length && ticket === stopped) {
                const { text, as } = queue.shift();
                const p = prefs();
                const parts = pieces(text);
                if (p.engine === 'openvibe' || p.engine === 'machine') {
                    // The next piece is fetched while this one plays: no gap between sentences.
                    let next = parts.length ? fetchVoice(parts[0], p, as) : null;
                    for (let i = 0; i < parts.length && ticket === stopped; i++) {
                        const url = await next;
                        // Another sign-in while this piece was on its way: it is not played to them.
                        if (signer() !== as) { URL.revokeObjectURL(url); throw new Error(SWITCHED); }
                        // Stopped, or another voice chosen, while this piece was on its way: no further piece is sent
                        // (to the paid voice or to the computer left behind).
                        next = i + 1 < parts.length && ticket === stopped ? fetchVoice(parts[i + 1], p, as) : null;
                        await play(url, ticket);
                    }
                    if (next) next.then((u) => URL.revokeObjectURL(u), () => {});
                } else if (deviceOk()) {
                    for (const piece of parts) {
                        if (ticket !== stopped) break;
                        if (signer() !== as) throw new Error(SWITCHED);
                        await sayDevice(piece, p, ticket);
                    }
                } else throw new Error('This browser cannot read aloud: choose OpenVibe voices');
            }
        } catch (err) {
            // A late failure of a reading already stopped (Stop, Try it, another voice) is not said, and does not empty
            // the queue the reading after it now owns.
            // Another sign-in: the last person's words go, and words queued since for the person signed in now stay
            // theirs and are read next (as them); any other failure empties the queue.
            if (ticket === stopped) {
                lastError = (err && err.message) || 'Reading aloud stopped';
                const now = err && err.message === SWITCHED ? signer() : null;
                const keep = now === null ? [] : queue.filter((q) => q.as === now);
                queue.length = 0;
                queue.push(...keep);
            }
        } finally {
            // stop() already said it ended; a newer reading may be on now, and stays "speaking" (its Stop still works).
            if (ticket === stopped) { busy = false; tell(); if (queue.length) pump(); }
        }
    }

    function say(text, { who = '', headers } = {}) {
        const words = speakable(text);
        if (!words) return;
        // Whose words: the sign-in they arrived under when the caller says so (an answer that finished before this file
        // loaded, or before a switch), so a sign-in since never has them sent or read as its own.
        const h = typeof headers === 'function' ? headers() : headers;
        queue.push({ text: who ? `${who}: ${words}` : words, as: signer(h && typeof h === 'object' ? h : signed()) });
        pump();
    }
    function stop() {
        stopped += 1;
        queue.length = 0;
        try { if (deviceOk()) root.speechSynthesis.cancel(); } catch { /* nothing to stop */ }
        if (audio) { try { audio.pause(); } catch { /* gone */ } audio = null; }
        if (busy) { busy = false; tell(); }
    }

    root.OpenVibeSpeak = { prefs, save, configure, say, stop, speaking: () => busy, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, deviceVoices, machine, deviceOk, VOICES, speakable, pieces };
})(typeof window !== 'undefined' ? window : globalThis);
