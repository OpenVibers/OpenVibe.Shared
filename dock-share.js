/**
 * openvibe-shared/dock-share.js: the Dock's "Send to…" (4.144.0). dock.js loads it the first time something is sent
 * from a page (OpenVibeDock.share, the share sheet's OpenVibe Chat), so the Dock that every signed-in page carries
 * stays small.
 *
 *   OpenVibeDockShare.bar({ draft, h, chatCall, open, cancel, host }) → the bar, drawn above the person's conversations
 *   OpenVibeDockShare.ready({ draft, h, panel, form, box, fit })    the text in a conversation's box, unsent, said so
 *
 * The bar says what is being sent and lets the person write to someone new by their OpenVibe name: Chat's
 * /api/dm/users/search finds them, POST /api/dm/conversations starts the conversation, both with the person's own
 * token (dock.js's chatCall). Nothing is sent from here: the message waits in the conversation's box until the person
 * presses Send there.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'dock-share.css': 'bf3737d075cb' };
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

    if (typeof document === 'undefined' || root.OpenVibeDockShare) return;

    function style(host) {
        cssLink('ovdk-share-styles', 'dock-share.css', CSS_REV['dock-share.css'], host && host.ownerDocument);
    }

    function bar(c) {
        const { draft, h, chatCall, open, cancel, host } = c;
        style(host);
        let busy = false;
        const el = h('div', 'ovdk-share');
        const top = h('div', 'ovdk-share-h');
        const x = h('button', 'ovdk-share-x', 'Cancel'); x.type = 'button';
        x.addEventListener('click', () => cancel());
        top.append(h('b', '', 'Send to…'), x);
        const what = h('p', 'ovdk-share-what', draft.title || draft.text); what.title = draft.text;
        const to = h('form', 'ovdk-to');
        const name = h('input'); name.type = 'text'; name.maxLength = 40; name.autocomplete = 'off'; name.spellcheck = false;
        name.placeholder = 'Someone new: their OpenVibe name'; name.setAttribute('aria-label', 'Their OpenVibe name');
        const next = h('button', 'ovdk-to-go', 'Next'); next.type = 'submit';
        const err = h('p', 'ovdk-err'); err.hidden = true;
        to.append(name, next);
        to.addEventListener('submit', async (e) => {
            e.preventDefault();
            const want = name.value.trim().replace(/^@/, '');
            if (!/^[A-Za-z0-9_]{3,24}$/.test(want) || busy) return;
            busy = true; next.disabled = true; err.hidden = true;
            try {
                const found = (await chatCall(`/api/dm/users/search?q=${encodeURIComponent(want)}`)).users || [];
                const exact = found.find((u) => String(u.username || '').toLowerCase() === want.toLowerCase());
                if (!exact) {
                    err.textContent = found.length ? `Nobody is called @${want}. Did you mean @${found[0].username}?` : `Nobody on OpenVibe is called @${want}.`;
                    err.hidden = false;
                    return;
                }
                const sub = exact.subject_id || exact.subject;
                if (sub && (typeof sub !== 'string' || !/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(sub))) throw new Error('Unknown account');
                if (!sub && exact.id == null) throw new Error('Unknown account');
                const made = await chatCall('/api/dm/conversations', { method: 'POST', body: JSON.stringify(sub ? { subject_ids: [sub] } : { user_ids: [exact.id] }) });
                const id = (made.conversation && made.conversation.id) || made.id;
                if (!id) throw new Error('no conversation');
                await open(id);
            } catch (z) {
                err.textContent = z.status === 429 ? 'Too many new conversations just now. Try again in a little while.' : z.status === 403 ? (z.message || 'You can’t start a conversation with them.') : 'That did not work. Try again.';
                err.hidden = false;
            } finally { busy = false; next.disabled = false; }
        });
        el.append(top, what, to, err);
        return el;
    }

    /** The conversation the person picked: the text in its box, and a line saying nothing is sent until they send it. */
    function ready({ draft, h, panel, form, box, fit }) {
        box.value = draft;
        const line = h('p', 'ovdk-ready', 'Ready to send: change it if you like, then press Send.');
        panel.insertBefore(line, form);
        box.addEventListener('input', () => line.remove(), { once: true });
        form.addEventListener('submit', () => line.remove(), { once: true });
        setTimeout(fit, 0);
    }

    root.OpenVibeDockShare = { bar, ready };
})(typeof window !== 'undefined' ? window : globalThis);
