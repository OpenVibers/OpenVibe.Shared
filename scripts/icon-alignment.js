'use strict';
// Real rendered pixels, not SVG getBBox(): hidden solid paths, transforms, strokes, clipping and font icons count.
// Paint subtraction isolates glyphs and adjacent words; a restored capture rejects motion. No control is clicked.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function png(data) {
    const b = Buffer.from(data, 'base64');
    if (!b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('Expected a PNG screenshot');
    let width, height, channels;
    const parts = [];
    for (let i = 8; i < b.length;) {
        const length = b.readUInt32BE(i), type = b.toString('ascii', i + 4, i + 8), body = b.subarray(i + 8, i + 8 + length);
        if (type === 'IHDR') {
            width = body.readUInt32BE(0); height = body.readUInt32BE(4);
            channels = body[9] === 2 ? 3 : body[9] === 6 ? 4 : 0;
            if (body[8] !== 8 || !channels || body[12]) throw new Error('Unsupported Chrome PNG format');
        }
        if (type === 'IDAT') parts.push(body);
        i += length + 12;
    }
    const raw = zlib.inflateSync(Buffer.concat(parts)), stride = width * channels, pixels = Buffer.alloc(stride * height);
    const paeth = (a, c, d) => { const p = a + c - d, x = Math.abs(p - a), y = Math.abs(p - c), z = Math.abs(p - d); return x <= y && x <= z ? a : y <= z ? c : d; };
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        if (filter > 4) throw new Error('Unsupported PNG filter');
        if (filter === 0) { raw.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1)); continue; }
        for (let x = 0; x < stride; x++) {
            const at = y * stride + x, a = x >= channels ? pixels[at - channels] : 0, c = y ? pixels[at - stride] : 0, d = y && x >= channels ? pixels[at - stride - channels] : 0;
            pixels[at] = raw[y * (stride + 1) + x + 1] + (filter === 1 ? a : filter === 2 ? c : filter === 3 ? Math.floor((a + c) / 2) : filter === 4 ? paeth(a, c, d) : 0);
        }
    }
    return { width, height, channels, pixels };
}

function ink(before, after, rect, scale) {
    if (before.width !== after.width || before.height !== after.height) throw new Error('Layout changed between icon captures');
    let left = Infinity, top = Infinity, right = -1, bottom = -1, count = 0, mass = 0, momentY = 0;
    const contrast = (x, y) => {
        if (x < 0 || y < 0 || x >= before.width || y >= before.height) return 0;
        const a = (y * before.width + x) * before.channels, b = (y * after.width + x) * after.channels;
        return Math.max(Math.abs(before.pixels[a] - after.pixels[b]), Math.abs(before.pixels[a + 1] - after.pixels[b + 1]), Math.abs(before.pixels[a + 2] - after.pixels[b + 2]));
    };
    for (let y = Math.max(0, Math.floor(rect.y * scale)); y < Math.min(before.height, Math.ceil((rect.y + rect.height) * scale)); y++) {
        for (let x = Math.max(0, Math.floor(rect.x * scale)); x < Math.min(before.width, Math.ceil((rect.x + rect.width) * scale)); x++) {
            const weight = contrast(x, y);
            if (weight < 16) continue;
            // Chrome can repaint isolated antialias pixels on an automatic focus ring when
            // adjacent SVG paint changes. Ink needs one connected device-pixel neighbour;
            // preserve thin strokes, corners and separate dots, but reject that raster noise.
            if (![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (dx || dy) && contrast(x + dx, y + dy) >= 16))) continue;
            mass += weight; momentY += (y + 0.5) * weight;
            left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); count++;
        }
    }
    return count ? { x: left / scale, y: top / scale, width: (right - left + 1) / scale, height: (bottom - top + 1) / scale, pixels: count, mass, opticalY: momentY / mass / scale } : null;
}

// Crop the exact measured capture, not a later frame of an animation. Chrome's PNG is RGB or RGBA, 8 bits/channel.
function screenshotCrops(data, regions, cssWidth) {
    const source = png(data), scale = source.width / cssWidth;
    const chunk = (type, body) => {
        const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length); b.write(type, 4); body.copy(b, 8);
        b.writeUInt32BE(zlib.crc32(b.subarray(4, -4)), b.length - 4); return b;
    };
    return regions.map((r) => {
        const x = Math.max(0, Math.floor(r.x * scale)), y = Math.max(0, Math.floor(r.y * scale));
        const w = Math.max(1, Math.min(source.width - x, Math.ceil(r.width * scale))), h = Math.max(1, Math.min(source.height - y, Math.ceil(r.height * scale)));
        const stride = w * source.channels, raw = Buffer.alloc(h * (stride + 1));
        for (let row = 0; row < h; row++) source.pixels.copy(raw, row * (stride + 1) + 1, ((y + row) * source.width + x) * source.channels, ((y + row) * source.width + x) * source.channels + stride);
        const header = Buffer.alloc(13); header.writeUInt32BE(w); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = source.channels === 4 ? 6 : 2;
        return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    });
}

// This function executes inside the inspected page. A caller can limit it to a fixture/component root.
async function prepare(rootSelector, visibleOnly = false) {
    const roots = [...document.querySelectorAll(rootSelector)];
    if (!roots.length) throw new Error(`Icon audit root missing: ${rootSelector}`);
    // A live list may replace or reorder nodes between states. CSS nth-child paths identify
    // positions, not controls; weak identities follow surviving nodes without retaining removed ones.
    const identityKey = Symbol.for('openvibe.icon-alignment.identities');
    const identities = window[identityKey] || (window[identityKey] = { nodes: new WeakMap(), next: 0 });
    const identity = (node) => {
        if (!identities.nodes.has(node)) identities.nodes.set(node, ++identities.next);
        return identities.nodes.get(node);
    };
    const animations = document.getAnimations().filter((a) => a.playState === 'running');
    animations.forEach((a) => a.pause());
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const ICON = 'svg,[data-ov-icon],[data-ov-brand],.ov-icon,i[class*="fa-"],img[data-icon],canvas[data-icon],img.emote,[data-emote] img,.ovc-emotes img';
    const CONTROL = 'button,a,summary,[role="button"],[role="tab"],[role="option"],[role="menuitem"],.ovk-tile,[data-icon-cell]';
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; };
    const visible = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return (!el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) && r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !el.closest('[hidden],[aria-hidden="true"][style*="display: none"]'); };
    const selector = (el) => {
        if (el.id) return '#' + CSS.escape(el.id);
        const parts = [];
        for (let e = el; e && e !== document.body; e = e.parentElement) {
            if (e.id) { parts.unshift('#' + CSS.escape(e.id)); break; }
            parts.unshift(e.localName + ':nth-child(' + (Array.from(e.parentElement.children).indexOf(e) + 1) + ')');
        }
        return parts.join(' > ') || 'body';
    };
    const inViewport = (el) => { const r = el.getBoundingClientRect(); return !visibleOnly || r.top >= 4 && r.bottom <= innerHeight - 4; };
    const select = (query) => [...new Set(roots.flatMap((root) => [...root.querySelectorAll(query)]))];
    const icons = select(ICON).filter((el) => inViewport(el) && visible(el) && !el.parentElement.closest(ICON));
    // Native text symbols have ink too. Hide only their text, preserving button backgrounds and borders.
    const symbols = select(CONTROL).filter((el) => inViewport(el) && !el.querySelector(ICON) && (/^[+×✕✖−–…⋮⋯⌕⚙▶◀✚]$/.test(el.textContent.trim()) || /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\p{Emoji_Modifier})+$/u.test(el.textContent.trim())) && visible(el));
    const nodes = icons.concat(symbols), entries = [], paintGroups = new Map();
    const textClips = new Map();
    const visibleTextRect = (t, parent) => {
        if (!textClips.has(parent)) {
            const clips = [];
            for (let p = parent; p && p !== document.body; p = p.parentElement) {
                const s = getComputedStyle(p), r = p.getBoundingClientRect();
                const x = /(hidden|clip|auto|scroll)/.test(s.overflowX), y = /(hidden|clip|auto|scroll)/.test(s.overflowY);
                if (x || y) clips.push({ x, y, left: r.left + p.clientLeft, top: r.top + p.clientTop, right: r.left + p.clientLeft + p.clientWidth, bottom: r.top + p.clientTop + p.clientHeight });
            }
            textClips.set(parent, clips);
        }
        let left = t.left, top = t.top, right = t.right, bottom = t.bottom;
        for (const c of textClips.get(parent)) {
            if (c.x) { left = Math.max(left, c.left); right = Math.min(right, c.right); }
            if (c.y) { top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
        }
        return { x: left, top, right, bottom, width: right - left, height: bottom - top };
    };
    for (const el of nodes) {
        let box = el.closest(CONTROL) || el.parentElement;
        // A framed tile inside a labelled link owns the glyph; the whole card is not its icon cell.
        for (let parent = el === box ? null : el.parentElement; parent && parent !== box; parent = parent.parentElement) {
            const b = rect(parent), s = getComputedStyle(parent);
            const framed = s.backgroundImage !== 'none' || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor);
            const cell = s.alignItems === 'center' && (/grid/.test(s.display) && s.justifyItems === 'center' || /flex/.test(s.display) && s.justifyContent === 'center');
            if (b.width >= 16 && b.width <= 160 && b.height >= 16 && b.height <= 160 && cell && framed) { box = parent; break; }
        }
        if (!box || !visible(box)) continue;
        const b = rect(box), r = rect(el);
        if (r.width > 160 || r.height > 160) continue;
        // A badge inside a card owns its adjacent words. Text elsewhere in the enclosing link cannot
        // become that badge's label merely because one of its paragraphs crosses the same row.
        let textRoot = box;
        for (let parent = el === box ? null : el.parentElement; parent && parent !== box; parent = parent.parentElement) {
            const words = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
            let word;
            while ((word = words.nextNode())) if (/\S/u.test(word.textContent) && !word.parentElement.closest(ICON) && visible(word.parentElement)) break;
            if (word) { textRoot = parent; break; }
        }
        const labelStyle = getComputedStyle(textRoot);
        // Start-aligned flex rows put an icon beside the first line of a paragraph. Only a
        // vertically centred flex/grid row compares the entire adjacent multiline block.
        const blockLabel = /flex|grid/.test(labelStyle.display) && labelStyle.alignItems === 'center';
        const texts = [], textParents = new Set(), columns = new Map(), walker = document.createTreeWalker(textRoot, NodeFilter.SHOW_TEXT);
        let hasWords = false, clippedLabel = false;
        let n;
        while ((n = walker.nextNode())) {
            const p = n.parentElement;
            if (!/\S/u.test(n.textContent) || p.closest(ICON) || el.contains(p) || !visible(p)) continue;
            const s = getComputedStyle(p);
            if (s.clip !== 'auto' || s.clipPath !== 'none' || p.getBoundingClientRect().width <= 1) continue;
            const range = document.createRange(); range.selectNodeContents(n);
            for (const raw of range.getClientRects()) {
                if (raw.width > 1 && raw.height > 1) hasWords = true;
                // Odometers keep every digit in layout, hidden by an overflow window. Their off-screen
                // ranges can overlap unrelated painted words; only the visible fragment owns that ink.
                const t = visibleTextRect(raw, p);
                const rawBeside = raw.x >= r.x - scrollX + r.width - 1 || raw.right <= r.x - scrollX + 1;
                if (rawBeside && raw.bottom > r.y - scrollY && raw.top < r.y - scrollY + r.height &&
                    (raw.width > t.width + 1 || raw.x < 0 || raw.right > document.documentElement.clientWidth)) clippedLabel = true;
                // A card may contain several paragraphs below an icon. Only text on the icon's visual
                // row is adjacent; combining the whole card would invent a large optical displacement.
                const overlaps = t.bottom > r.y - scrollY && t.top < r.y - scrollY + r.height;
                const beside = t.x >= r.x - scrollX + r.width - 1 || t.right <= r.x - scrollX + 1;
                if (beside && t.width > 1 && t.height > 1) {
                    let column = p;
                    while (column.parentElement && column.parentElement !== textRoot && !column.parentElement.contains(el)) column = column.parentElement;
                    if (!columns.has(column)) columns.set(column, []);
                    columns.get(column).push({ rect: { x: t.x + scrollX, y: t.top + scrollY, width: t.width, height: t.height }, parent: p, overlaps });
                }
            }
        }
        // A two-line label is one adjacent block. Include its whole ink, not just the line crossing the glyph.
        // Inline glyphs belong to their current text line; flex/grid labels own their entire column.
        for (const column of columns.values()) if (column.some((t) => t.overlaps)) for (const t of column) {
            if (!blockLabel && !t.overlaps) continue;
            texts.push(t.rect); textParents.add(t.parent);
        }
        const svg = el.matches('svg') ? el : el.querySelector('svg');
        const shape = svg && [...svg.querySelectorAll('path,circle,rect,line,polyline,ellipse')].find((s) => visible(s) && getComputedStyle(s).stroke !== 'none' && parseFloat(getComputedStyle(s).strokeWidth) > 0);
        const vb = svg && svg.viewBox.baseVal;
        const weight = shape && vb && vb.width ? parseFloat(getComputedStyle(shape).strokeWidth) * svg.getBoundingClientRect().width / vb.width : null;
        // A visible glyph beside a label crossing the capture edge cannot be compared with
        // only the painted half of that label. The overlapping viewport measures both later.
        let masked = getComputedStyle(el).maskImage !== 'none';
        let clipped = clippedLabel || r.x < 0 || r.x + r.width > document.documentElement.clientWidth || texts.some((t) => t.y < scrollY || t.y + t.height > scrollY + innerHeight || t.x < scrollX || t.x + t.width > scrollX + innerWidth);
        for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            const s = getComputedStyle(parent), clip = rect(parent);
            if (s.maskImage !== 'none') masked = true;
            if (/(hidden|clip|auto|scroll)/.test(s.overflowX) && (r.x < clip.x - 1 || r.x + r.width > clip.x + clip.width + 1)) clipped = true;
            if (/(hidden|clip|auto|scroll)/.test(s.overflowY) && (r.y < clip.y - 1 || r.y + r.height > clip.y + clip.height + 1)) clipped = true;
        }
        // A fade mask changes the painted extent without moving the glyph. Measure its open
        // state instead; reporting the remaining fragment as an offset would invent a defect.
        if (masked) clipped = true;
        const occluded = [r, ...texts].some((area) => [0.2, 0.5, 0.8].some((x) => [0.2, 0.5, 0.8].some((y) => {
            const hit = document.elementFromPoint(area.x - scrollX + area.width * x, area.y - scrollY + area.height * y);
            return !!hit && !box.contains(hit) && !hit.contains(box);
        })));
        // A frosted container sees pixels behind it. Hiding unrelated page content would change
        // its backdrop and contaminate the apparent glyph bounds. Isolate each backdrop layer.
        let group = 'document';
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            if (getComputedStyle(p).backdropFilter !== 'none') group = selector(p);
        }
        if (!clipped && !occluded) {
            if (!paintGroups.has(group)) paintGroups.set(group, { icons: [], symbols: [], text: new Set() });
            const paint = paintGroups.get(group);
            paint[symbols.includes(el) ? 'symbols' : 'icons'].push(el);
            for (const p of textParents) paint.text.add(p);
        }
        entries.push({ group, identity: identity(el), controlIdentity: identity(box), rowIdentity: identity(box.parentElement), selector: selector(el), control: selector(box), interaction: selector(el.closest(CONTROL) || box), classes: box.getAttribute('class') || '', row: selector(box.parentElement), glyph: el.dataset.ovIcon || el.dataset.ovg || el.getAttribute('data-icon') || '', rect: r, box: b, anchor: rect(box.parentElement), texts, weight, clipped, masked, occluded, symbol: symbols.includes(el), iconOnly: !hasWords && nodes.filter((node) => box.contains(node)).length === 1 && b.width <= 160 && b.height <= 160, kind: box.dataset.iconKind || `${box.localName}:${box.getAttribute('role') || ''}`, state: { pressed: box.getAttribute('aria-pressed'), expanded: box.getAttribute('aria-expanded'), busy: box.getAttribute('aria-busy') } });
    }
    const saved = [];
    const canvases = [];
    const set = (el, property, value) => { saved.push([el, property, el.style.getPropertyValue(property), el.style.getPropertyPriority(property)]); el.style.setProperty(property, value, 'important'); };
    const restore = () => { for (const [ctx, pixels] of canvases.splice(0)) ctx.putImageData(pixels, 0, 0); for (const [el, p, v, priority] of saved.splice(0).reverse()) { if (v) el.style.setProperty(p, v, priority); else el.style.removeProperty(p); } };
    window.__ovIconInk = {
        hideIcons(group) {
            restore();
            const paint = paintGroups.get(group);
            if (!paint) return;
            for (const el of paint.icons) {
                if (el.matches('svg') || el.querySelector('svg')) {
                    // Hiding an overflowing SVG changes Chrome's automatic focus-outline paint. Keep
                    // its visible geometry and suppress only shape paint, so the outline subtracts away.
                    for (const shape of el.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse,text,use')) {
                        set(shape, 'stroke-opacity', '0'); set(shape, 'fill-opacity', '0');
                    }
                    for (const image of el.querySelectorAll('image')) set(image, 'opacity', '0');
                } else if (el.matches('canvas')) {
                    const ctx = el.getContext('2d');
                    if (ctx) {
                        canvases.push([ctx, ctx.getImageData(0, 0, el.width, el.height)]);
                        ctx.clearRect(0, 0, el.width, el.height);
                    }
                } else set(el, 'opacity', '0');
            }
            for (const el of paint.symbols) { set(el, '-webkit-text-fill-color', 'transparent'); set(el, 'text-shadow', 'none'); }
        },
        hideText(group) { restore(); const paint = paintGroups.get(group); if (!paint) return; for (const el of paint.text) { set(el, '-webkit-text-fill-color', 'transparent'); set(el, 'text-shadow', 'none'); } },
        restore() { restore(); },
        finish() { restore(); animations.forEach((a) => a.play()); delete window.__ovIconInk; },
    };
    return entries;
}

const middle = (r, axis) => r[axis] + r[axis === 'x' ? 'width' : 'height'] / 2;
const rounded = (n) => Math.round(n * 100) / 100;
function findings(entries, limit = 1) {
    const out = [];
    const add = (e, what, amount, extra = {}) => { if (Math.abs(amount) > limit + 1e-6) out.push({ selector: e.selector, control: e.control, classes: e.classes, glyph: e.glyph, what, amount: rounded(amount), box: e.box, ...extra }); };
    for (const e of entries) {
        if (!e.ink || e.clipped || e.occluded) continue;
        if (e.iconOnly) {
            add(e, 'ink-centre-x', middle(e.ink, 'x') - middle(e.box, 'x'));
            add(e, 'ink-centre-y', middle(e.ink, 'y') - middle(e.box, 'y'));
        }
        if (e.textInk) add(e, 'icon-text-middle', middle(e.ink, 'y') - e.textInk.opticalY);
        // Compare adjacent controls in the same actual horizontal row and semantic kind, never unrelated rows.
        const peers = entries.filter((p) => p !== e && p.ink && !p.clipped && !p.occluded && p.iconOnly && e.iconOnly && p.row === e.row && p.kind === e.kind && p.box.x < e.box.x && Math.abs(middle(p.box, 'y') - middle(e.box, 'y')) < Math.min(p.box.height, e.box.height) / 2);
        const p = peers.sort((a, b) => b.box.x - a.box.x)[0];
        if (!p) continue;
        const peer = { peer: p.control };
        add(e, 'row-centre-y', middle(e.box, 'y') - middle(p.box, 'y'), peer);
        add(e, 'row-width', e.box.width - p.box.width, peer);
        add(e, 'row-height', e.box.height - p.box.height, peer);
        // Different drawings have different aspect ratios. Compare their rendered maximum extent, not their SVG box.
        add(e, 'row-ink-size', Math.max(e.ink.width, e.ink.height) - Math.max(p.ink.width, p.ink.height), peer);
        if (e.weight != null && p.weight != null && Math.abs(e.weight - p.weight) > 0.25) out.push({ selector: e.selector, control: e.control, glyph: e.glyph, what: 'row-stroke-weight', amount: rounded(e.weight - p.weight), box: e.box, ...peer });
    }
    return out.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

// Runs in the page. Trimming a label's box (text-box-trim) to centre its icon must never cut its letters: a trimmed box
// that hides its overflow drops the tails of g, p and y. The letters' own ink is asked of the font, not of the picture.
function cutText(rootSelector) {
    const pen = document.createElement('canvas').getContext('2d'), out = [];
    for (const el of document.querySelectorAll(`:is(${rootSelector}), :is(${rootSelector}) *`)) {
        const css = getComputedStyle(el);
        if (!css.textBoxTrim || css.textBoxTrim === 'none' || css.overflowY === 'visible' || css.visibility === 'hidden' || Number(css.opacity) === 0) continue;
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
            const text = walk.currentNode.data.trim();
            if (!text) continue;
            const range = document.createRange();
            range.selectNodeContents(walk.currentNode);
            const line = [...range.getClientRects()].pop();
            if (!line) continue;
            const m = pen.measureText(text), baseline = line.bottom - m.fontBoundingBoxDescent;
            const below = baseline + m.actualBoundingBoxDescent - box.bottom;
            const above = box.top - ([...range.getClientRects()][0].bottom - m.fontBoundingBoxDescent - m.actualBoundingBoxAscent);
            const amount = Math.max(below, above);
            if (amount > 1) out.push({ selector: el.id ? '#' + el.id : `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`, what: 'text-cut', text: text.slice(0, 40), amount: Math.round(amount * 100) / 100 });
        }
    }
    return out;
}

async function capturePage(page, { root = 'body', limit = 1, evidence = false, visibleOnly = false } = {}) {
    try {
        const cut = await page.evaluate(`(${cutText.toString()})(${JSON.stringify(root)})`);
        const all = await page.evaluate(`(${prepare.toString()})(${JSON.stringify(root)}, ${visibleOnly})`);
        let entries = all;
        // A viewport screenshot includes the scrollbar; layoutViewport.clientWidth does not.
        // Scaling by that narrower width shifts every raster coordinate on a scrolling page.
        const clip = await page.evaluate('({x:scrollX,y:scrollY,width:innerWidth,height:innerHeight,scale:1})');
        if (visibleOnly) entries = entries.filter((e) => e.rect.y >= clip.y + 4 && e.rect.y + e.rect.height <= clip.y + clip.height - 4);
        const shot = async () => (await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, captureBeyondViewport: false })).data;
        if (!entries.length) return { entries: [], findings: cut, capture: clip, measured: 0, unmeasured: [], ...(evidence ? { screenshot: await shot() } : {}) };
        const baseline = await shot();
        const before = png(baseline), scale = before.width / clip.width;
        const relative = (r) => ({ ...r, x: r.x - clip.x, y: r.y - clip.y });
        const absolute = (r) => r && ({ ...r, x: r.x + clip.x, y: r.y + clip.y, opticalY: r.opticalY + clip.y });
        for (const group of new Set(entries.filter((e) => !e.clipped && !e.occluded).map((e) => e.group))) {
            const members = entries.filter((e) => e.group === group && !e.clipped && !e.occluded);
            await page.evaluate(`window.__ovIconInk.hideIcons(${JSON.stringify(group)})`);
            const after = png(await shot());
            const hasText = members.some((e) => e.texts.length);
            if (hasText) await page.evaluate(`window.__ovIconInk.hideText(${JSON.stringify(group)})`);
            const text = hasText ? png(await shot()) : null;
            await page.evaluate('window.__ovIconInk.restore()');
            const restoredShot = await shot();
            const restored = restoredShot === baseline ? null : png(restoredShot);
            for (const e of members) {
                const r = e.symbol ? e.box : { x: e.rect.x - 4, y: e.rect.y - 4, width: e.rect.width + 8, height: e.rect.height + 8 };
                if (restored && (ink(before, restored, relative(r), scale) || e.texts.some((t) => ink(before, restored, relative(t), scale)))) {
                    // The two pictures that differ go with the error: a red run can leave them for a look (writeEvidence).
                    throw Object.assign(new Error('Icon capture unstable: painted content changed between captures at ' + e.selector),
                        { region: r, captures: [{ name: 'before', screenshot: baseline }, { name: 'restored', screenshot: restoredShot }] });
                }
                e.ink = absolute(ink(before, after, relative(r), scale));
                // The middle of a multiline block is between its first and last optical line centres.
                // A longer first line must not pull the comparison towards itself.
                const words = e.texts.map((t) => absolute(ink(before, text, relative(t), scale))).filter(Boolean);
                if (words.length) {
                    const x = Math.min(...words.map((t) => t.x)), y = Math.min(...words.map((t) => t.y));
                    e.textInk = { x, y, width: Math.max(...words.map((t) => t.x + t.width)) - x, height: Math.max(...words.map((t) => t.y + t.height)) - y, opticalY: (Math.min(...words.map((t) => t.opticalY)) + Math.max(...words.map((t) => t.opticalY))) / 2 };
                }
            }
        }
        return { entries, findings: [...findings(entries, limit), ...cut], capture: clip, measured: entries.filter((e) => e.ink && !e.clipped && !e.occluded).length, unmeasured: entries.filter((e) => !e.ink || e.clipped || e.occluded).map((e) => ({ selector: e.selector, reason: e.masked ? 'paint mask needs open state' : e.clipped ? 'clipped' : e.occluded ? 'occluded' : 'no painted ink' })), ...(evidence ? { screenshot: baseline } : {}) };
    } finally {
        await page.evaluate('window.__ovIconInk && window.__ovIconInk.finish()');
    }
}

// Retry once after an asynchronous mount or transition; moving screenshots are never alignment evidence.
async function auditPage(page, options = {}) {
    const capture = async (settings) => {
        try { return await capturePage(page, settings); }
        catch (error) {
            if (!error.message.startsWith('Icon capture unstable:')) throw error;
            await page.settle({ minMs: 500, maxMs: 1000 });
            return capturePage(page, settings);
        }
    };
    if (!options.fullPage) return capture(options);
    // Full-page Chrome screenshots can reflow responsive/sticky content while painting, without updating
    // the DOM rectangles. Scroll real viewports instead; overlap measures controls crossing each boundary.
    const origin = await page.evaluate('({x:scrollX,y:scrollY,end:document.documentElement.scrollHeight})');
    const found = new Map(), captures = [], checks = [];
    try {
        let top = 0, previous = -1;
        for (let tile = 0; tile < 500; tile++) {
            await page.evaluate(`scrollTo({left:0,top:${top},behavior:'instant'})`);
            await page.settle({ minMs: 80, maxMs: 200 });
            const part = await capture({ ...options, fullPage: false, visibleOnly: true });
            for (const entry of part.entries) {
                entry.captureIndex = tile;
                const old = found.get(entry.selector);
                if (!old || (!old.ink || old.clipped || old.occluded) && entry.ink && !entry.clipped && !entry.occluded) found.set(entry.selector, entry);
            }
            checks.push(...part.findings.map((f) => ({ ...f, captureIndex: tile })));
            if (options.evidence) captures.push({ capture: part.capture, screenshot: part.screenshot });
            const position = await page.evaluate('({y:scrollY,height:innerHeight,end:document.documentElement.scrollHeight})');
            if (position.y + position.height >= Math.min(position.end, origin.end) - 1) break;
            if (position.y <= previous) throw new Error('Icon audit cannot scroll this page; its scroll container needs a dedicated fixture');
            previous = position.y;
            top = position.y + Math.max(100, position.height - 192);
            if (tile === 499) throw new Error('Icon audit exceeded 500 viewport captures');
        }
    } finally {
        await page.evaluate(`scrollTo({left:${origin.x},top:${origin.y},behavior:'instant'})`);
    }
    const entries = [...found.values()];
    const unique = new Map(checks.map((f) => [f.selector + ':' + f.what, f]));
    return { entries, findings: [...unique.values()], measured: entries.filter((e) => e.ink && !e.clipped && !e.occluded).length,
        unmeasured: entries.filter((e) => !e.ink || e.clipped || e.occluded).map((e) => ({ selector: e.selector, reason: e.masked ? 'paint mask needs open state' : e.clipped ? 'clipped' : e.occluded ? 'occluded' : 'no painted ink' })), captures };

}

// Real CSS pseudo-states without firing clicks or submitting forms. Application open/busy states must be mounted by
// the fixture or explicitly opened by its caller; synthesising aria-expanded does not prove a menu works.
async function pseudoStates(page, targets) {
    await page.send('DOM.enable'); await page.send('CSS.enable');
    // getDocument invalidates previously forced pseudo-states. Resolve the whole set from one snapshot.
    const { root } = await page.send('DOM.getDocument');
    // Resolving independent nodes in small batches avoids hundreds of serial CDP round trips on long pages.
    for (let start = 0; start < targets.length; start += 40) {
        await Promise.all(targets.slice(start, start + 40).map(async ({ selector, states }) => {
            const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector });
            if (!nodeId) throw new Error(`Icon state target missing: ${selector}`);
            await page.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states });
        }));
    }
}
async function pseudoState(page, selector, states) { return pseudoStates(page, [{ selector, states }]); }

// Forcing a whole row at once must not conceal a shared hover/press translation or scale.
function stateFindings(before, after) {
    const out = [];
    for (const e of after.entries) {
        const p = before.entries.find((p) => e.identity != null || p.identity != null
            ? p.identity === e.identity && p.controlIdentity === e.controlIdentity && p.rowIdentity === e.rowIdentity
            : p.selector === e.selector && p.control === e.control);
        if (!p || !p.ink || !e.ink || p.clipped || e.clipped || p.occluded || e.occluded) continue;
        for (const axis of ['x', 'y']) {
            // Compare within the same layout parent: a live feed inserting content above the row
            // moves the whole row without changing the control's alignment.
            const amount = (middle(e.box, axis) - (e.anchor ? e.anchor[axis] : 0)) - (middle(p.box, axis) - (p.anchor ? p.anchor[axis] : 0));
            if (Math.abs(amount) > 1 + 1e-6) out.push({ selector: e.selector, control: e.control, what: `state-centre-${axis}`, amount: rounded(amount), box: e.box, captureIndex: e.captureIndex });
        }
        for (const dimension of ['width', 'height']) {
            const amount = e.box[dimension] - p.box[dimension];
            if (Math.abs(amount) > 1 + 1e-6) out.push({ selector: e.selector, control: e.control, what: `state-${dimension}`, amount: rounded(amount), box: e.box, captureIndex: e.captureIndex });
        }
        // A steady box can still hide a moving drawing: a labelled button's glyph has no static
        // horizontal reference, so its baseline capture is that reference. Compare the painted ink
        // with its own control, and with the adjacent words it was measured beside, on both axes.
        for (const axis of ['x', 'y']) {
            const amount = (middle(e.ink, axis) - middle(e.box, axis)) - (middle(p.ink, axis) - middle(p.box, axis));
            if (Math.abs(amount) > 1 + 1e-6) out.push({ selector: e.selector, control: e.control, what: `state-ink-${axis}`, amount: rounded(amount), box: e.box, captureIndex: e.captureIndex });
            if (!e.textInk || !p.textInk) continue;
            const words = (t) => axis === 'y' ? t.opticalY : middle(t, 'x');
            const beside = (middle(e.ink, axis) - words(e.textInk)) - (middle(p.ink, axis) - words(p.textInk));
            if (Math.abs(beside) > 1 + 1e-6) out.push({ selector: e.selector, control: e.control, what: `state-ink-text-${axis}`, amount: rounded(beside), box: e.box, captureIndex: e.captureIndex });
        }
    }
    return out;
}

// One folder per measured state, `dir/label`: the screenshots (each tile of a full-page audit, or the two captures an
// unstable error carries) and what was found. keep false removes the folder, so a state that passes on a second try
// leaves nothing behind. The folder name keeps letters, digits, _ and - only: a label of "." or ".." (or none) would
// name dir itself or its parent, and the rmSync below would remove it.
function writeEvidence(dir, label, { audit = null, error = null, keep = true } = {}) {
    const folder = path.join(dir, String(label ?? '').replace(/[^\w-]+/g, '-') || '-');
    fs.rmSync(folder, { recursive: true, force: true });
    if (!keep) return null;
    fs.mkdirSync(folder, { recursive: true });
    const frames = error?.captures || audit?.captures?.map((frame, index) => ({ ...frame, name: 'tile-' + (index + 1) }))
        || (audit?.screenshot ? [{ name: 'tile-1', screenshot: audit.screenshot }] : []);
    for (const frame of frames) if (frame.screenshot) fs.writeFileSync(path.join(folder, frame.name + '.png'), Buffer.from(frame.screenshot, 'base64'));
    fs.writeFileSync(path.join(folder, 'found.json'), JSON.stringify({
        label, error: error ? error.message : null, region: error?.region || null,
        tiles: audit?.captures?.map((frame) => frame.capture) || null,
        measured: audit?.measured ?? null, findings: audit?.findings || [], unmeasured: audit?.unmeasured || [],
    }, null, 2));
    return folder;
}

// One measured state under ICON_AUDIT_RED (dir; unset: measure runs alone). measure gets seen(audit), which notes the
// audit it measured and hands it back: when anything after it throws (a misaligned state, an unstable capture, a count
// that is off), dir/label keeps that audit's screenshots and findings; when measure passes the folder is removed.
async function keepRed(dir, label, measure) {
    if (!dir) return measure((audit) => audit);
    let audit = null;
    try {
        const out = await measure((seen) => (audit = seen));
        writeEvidence(dir, label, { keep: false });
        return out;
    } catch (error) {
        // Keeping the pictures may fail too (a full disk); the state's own error is still the one that is thrown.
        try { console.error(`${label}: screenshots kept in ${writeEvidence(dir, label, { audit, error })}`); }
        catch (kept) { console.error(`${label}: screenshots not kept (${kept.message})`); }
        throw error;
    }
}

function assertAligned(audit, label = 'Icon alignment') {
    // A transparent/covered drawing has no measurable centre. Keep it in coverage, never call it aligned.
    const missing = audit.unmeasured.filter((e) => e.reason === 'no painted ink');
    if (!audit.measured || audit.findings.length) {
        throw new Error(`${label}: ${audit.measured} measured, ${missing.length} blank, ${audit.findings.length} misaligned\n${JSON.stringify({ findings: audit.findings, missing }, null, 2)}`);
    }
}

module.exports = { auditPage, findings, pseudoState, pseudoStates, stateFindings, assertAligned, screenshotCrops, writeEvidence, keepRed };
