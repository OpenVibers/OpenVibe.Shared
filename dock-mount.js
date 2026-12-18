// The Dock body inside a host sheet. Loaded only when mountInto is first used.
(function (root) {
    'use strict';
    const CSS_REV = { 'dock-mount.css': 'c1d6c0d027b5' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    function mount(host, first, bridge) {
        cssLink('ovdk-mount-styles', 'dock-mount.css', CSS_REV['dock-mount.css']);
        const wrap = document.createElement('section');
        wrap.className = 'ovdk ovdk-inline';
        wrap.setAttribute('aria-label', 'Dock panel');
        host.replaceChildren(wrap);
        bridge.start(wrap);
        let gone = false;
        const show = (tab) => { if (!gone) bridge.show(tab); };
        show(first);
        return { show, destroy() { if (gone) return; gone = true; bridge.end(); host.replaceChildren(); } };
    }
    root.OpenVibeDockMount = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
