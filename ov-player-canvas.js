/**
 * OVPlayerCanvas: a host's <canvas> picture (JSMpeg, OpenVibe.Live) dressed as the one player's media, so player.js and
 * the other parts drive it like a <video>. The picture is the host's; play, pause, volume and mute go to its functions.
 *
 *   OVPlayer.create(box, { preset: 'live', canvas: { play, pause, volume, mute, paused }, controls: { player: { inPlace: true, live: true } } });
 *   // create() loads this file and calls these; a page does not need to:
 *   OVPlayerCanvas.stand(canvas, hooks);   // play(), pause(), paused, volume, muted, ... on the canvas, events as a <video> fires them
 *   OVPlayerCanvas.unstand(canvas);        // every one of them taken off again: the canvas as the host had it
 *
 * hooks.volume(v) gets 0..1 and hooks.mute(on) a boolean, each only when it changes; hooks.paused (a function or a
 * boolean, default false: JSMpeg plays as it connects) says how it starts. A hooks.play that throws, or returns a promise
 * that rejects, leaves the canvas paused and play() rejected, so the bar never shows Pause over a stopped picture. A live picture has no length, no seek and
 * one speed: currentTime stays 0, duration is Infinity, playbackRate is 1. Anything but a <canvas> is left alone.
 */
(function (root) {
    'use strict';
    const OWN = ['__ovStand', 'paused', 'ended', 'seeking', 'duration', 'currentTime', 'readyState', 'buffered', 'error', 'controls',
        'videoWidth', 'videoHeight', 'disablePictureInPicture', 'volume', 'muted', 'playbackRate', 'defaultPlaybackRate', 'play', 'pause', 'load'];
    const EMPTY = Object.freeze({ length: 0, start: () => 0, end: () => 0 });

    function stand(c, hooks = {}) {
        if (!c || c.localName !== 'canvas' || c.__ovStand) return c;
        const say = (name, e) => { try { root.console.warn(`OVPlayerCanvas: ${name}: ${e && e.message}`); } catch { /* no console */ } };
        const call = (name, ...a) => { try { if (typeof hooks[name] === 'function') hooks[name](...a); } catch (e) { say(name, e); } };
        const fire = (...types) => types.forEach((t) => c.dispatchEvent(new root.Event(t)));
        let paused = typeof hooks.paused === 'function' ? !!hooks.paused() : !!hooks.paused, volume = 1, muted = false;
        const val = (value) => ({ value, configurable: true, writable: true });
        const acc = (get, set = () => {}) => ({ get, set, configurable: true });
        Object.defineProperties(c, {
            __ovStand: val(true), ended: val(false), seeking: val(false), duration: val(Infinity), error: val(null), controls: val(false),
            buffered: val(EMPTY), disablePictureInPicture: val(true), readyState: acc(() => 4),
            paused: acc(() => paused), currentTime: acc(() => 0), playbackRate: acc(() => 1), defaultPlaybackRate: acc(() => 1),
            videoWidth: acc(() => c.width), videoHeight: acc(() => c.height),
            volume: acc(() => volume, (v) => { v = Math.min(1, Math.max(0, +v || 0)); if (v === volume) return; volume = v; call('volume', v); fire('volumechange'); }),
            muted: acc(() => muted, (m) => { m = !!m; if (m === muted) return; muted = m; call('mute', m); fire('volumechange'); }),
            play: val(() => {
                if (!paused) return Promise.resolve();
                let r;
                try { r = typeof hooks.play === 'function' ? hooks.play() : undefined; } catch (e) { say('play', e); return Promise.reject(e); }
                paused = false;
                fire('play');
                if (!r || typeof r.then !== 'function') { fire('playing'); return Promise.resolve(); }
                // A host's play that answers later: playing once it does; a refusal leaves the picture paused, as a <video> does.
                return Promise.resolve(r).then(() => { if (!paused) fire('playing'); }, (e) => { say('play', e); if (!paused) { paused = true; fire('pause'); } throw e; });
            }),
            pause: val(() => { if (!paused) { paused = true; call('pause'); fire('pause'); } }),
            load: val(() => {}),
        });
        return c;
    }

    function unstand(c) {
        if (!c || !c.__ovStand) return c;
        for (const k of OWN) delete c[k];
        return c;
    }

    root.OVPlayerCanvas = { stand, unstand };
})(typeof window !== 'undefined' ? window : globalThis);
