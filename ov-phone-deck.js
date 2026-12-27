/* Opt-in layout picker. The product owns its controls, catalog and authenticated layouts client.
 * Nothing here enrolls a device, subscribes to its state or invokes one of its controls. */
(function (root) {
    'use strict';
    if (!root || !root.document || root.OVPhoneDeck) return;
    const choices = { big: 'Big targets', contrast: 'High contrast', calm: 'Reduced motion' };
    const layouts = '/api/v1/me/layouts';
    function mount(host, { catalog: currentCatalog, post, muteId = 'mute' }) {
        const doc = host.ownerDocument;
        const el = (tag, text) => {
            const node = doc.createElement(tag);
            if (text !== undefined) node.textContent = text;
            return node;
        };
        const panel = el('section'), title = el('h2', 'Phone deck');
        panel.className = 'ov-phone-deck';
        panel.setAttribute('aria-label', 'Phone deck');
        const label = el('label', 'Layout preset'), select = el('select');
        for (const [key, text] of Object.entries(choices)) {
            const opt = el('option', text); opt.value = key; select.append(opt);
        }
        label.append(select);
        const sample = el('section'), cards = el('div');
        sample.setAttribute('aria-label', 'Sample controls');
        sample.append(el('p', 'Sample controls only. Your device is not connected to this preview.'), cards);
        cards.className = 'ov-phone-deck-cards';
        cards.tabIndex = 0;
        cards.setAttribute('role', 'region');
        cards.setAttribute('aria-label', 'Scroll sample controls');
        const activate = el('button', 'Use this layout'), status = el('p');
        activate.type = 'button';
        status.setAttribute('role', 'status');
        panel.append(title, label, sample, activate, status);
        host.append(panel);
        let draft, savedId, stamp, busy = false, closed = false;
        const catalogNow = () => typeof currentCatalog === 'function' ? currentCatalog() : currentCatalog;
        function preview() {
            draft = null; savedId = null;
            activate.disabled = true;
            cards.replaceChildren();
            const cat = catalogNow(), core = root.OVArrangeCore;
            const mute = cat && Array.isArray(cat.parts) && cat.parts.find(p => p.id === muteId);
            if (!core || !cat || !Array.isArray(cat.devices) || !cat.devices.includes('phone') || !mute || !mute.pressed) {
                status.textContent = 'This catalog does not offer a phone layout with Mute.'; return;
            }
            const layout = core.applyDefaults(cat, 'phone'), preset = select.value;
            layout.name = 'Phone deck: ' + choices[preset];
            const columns = cat.grid?.columns?.phone || 4, cell = cat.grid?.cell_px?.phone || 44;
            // Mute owns the first row; no other part can displace or overlap it.
            layout.parts.sort((a, b) => Number(b.id === muteId) - Number(a.id === muteId));
            let y = 0;
            for (const part of layout.parts) {
                const p = cat.parts.find(row => row.id === part.id);
                const h = Math.max(part.place.h, preset === 'big' && p.pressed ? Math.ceil(64 / cell) : 1);
                part.place = { x: 0, y, w: columns, h }; y += h;
                if (preset === 'contrast' && p.styles?.tints?.includes('text') && cat.theme_tokens?.includes('text')) part.style.tint = 'text';
            }
            const check = core.validate(cat, layout);
            if (!check.ok) { status.textContent = check.reasons.join(' '); return; }
            panel.dataset.preset = preset;
            for (const part of layout.parts) {
                const p = cat.parts.find(row => row.id === part.id);
                const card = el('div', p.name);
                card.dataset.part = p.id;
                if (p.id === muteId) card.className = 'ov-phone-deck-mute';
                card.style.minHeight = Math.max(44, part.place.h * cell) + 'px';
                cards.append(card);
            }
            stamp = JSON.stringify(cat); draft = layout;
            activate.disabled = typeof post !== 'function';
            status.textContent = activate.disabled ? 'Preview only. Sign in to use this layout.' : 'Preview ready. Your current layout has not changed.';
        }
        select.addEventListener('change', preview);
        activate.addEventListener('click', async () => {
            if (busy || !draft || !post) return;
            const same = () => !closed && JSON.stringify(catalogNow()) === stamp;
            if (!same()) { preview(); status.textContent = 'The controls changed. Check the new preview first.'; return; }
            busy = true; activate.disabled = true; select.disabled = true;
            try {
                const catalog = JSON.parse(stamp);
                if (!savedId) {
                    const saved = await post(layouts, { catalog, layout: draft });
                    if (closed) return;
                    if (!saved || !/^lay_[0-9A-HJKMNP-TV-Z]{26}$/.test(saved.id || '') || saved.active !== false ||
                        saved.surface !== draft.surface || saved.surface_version !== draft.surface_version || saved.device !== 'phone') {
                        throw new Error('Save was not confirmed.');
                    }
                    savedId = saved.id;
                }
                if (!same()) { preview(); status.textContent = 'The controls changed. Check the new preview first.'; return; }
                const answer = await post(layouts + '/' + savedId + '/activate', { catalog });
                if (closed) return;
                if (!same()) { preview(); status.textContent = 'The catalog changed. Check your current layout before trying again.'; return; }
                if (!answer || answer.id !== savedId || answer.active !== true) throw new Error('Activation was not confirmed.');
                status.textContent = 'Your phone layout is active.'; draft = null;
            } catch (_) {
                if (!closed) status.textContent = 'The layout change was not confirmed. Try again.';
            } finally {
                busy = false;
                if (!closed) { select.disabled = false; activate.disabled = !draft || !post; }
            }
        });
        preview();
        return { destroy() { closed = true; panel.remove(); } };
    }
    // Opt in only on a product's existing deck. Keep every real control, name, listener,
    // binding and visibility decision; this hook changes presentation, not device access.
    function present(deck, { catalog, layout, muteId = 'mute' }) {
        const preset = Object.keys(choices).find(k => layout && layout.name === 'Phone deck: ' + choices[k]);
        const mute = Array.from(deck.children).find(n => n.dataset.ovPart === muteId);
        const entry = layout && Array.isArray(layout.parts) && layout.parts.find(p => p.id === muteId);
        if (!preset || !mute || mute.hidden || !entry || entry.visible !== true || !catalog ||
            layout.device !== 'phone' || !root.OVArrangeCore?.validate(catalog, layout).ok) return null;
        deck.classList.add('ov-phone-deck-active'); deck.dataset.phoneDeckPreset = preset;
        mute.classList.add('ov-phone-deck-active-mute');
        return () => {
            deck.classList.remove('ov-phone-deck-active'); delete deck.dataset.phoneDeckPreset;
            mute.classList.remove('ov-phone-deck-active-mute');
        };
    }
    root.OVPhoneDeck = { mount, present };
})(typeof window !== 'undefined' ? window : null);
