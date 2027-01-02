/* Shared OpenVibe upload UI. Sites supply their upload(file, {onProgress}) transport. */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root && root.document) root.OVUpload = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    function size(bytes) {
        if (!Number.isFinite(bytes)) return '0 B';
        if (bytes < 1024) return Math.round(bytes) + ' B';
        var unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
        return (bytes / Math.pow(1024, unit)).toFixed(1) + ' ' + ['B', 'KB', 'MB', 'GB'][unit];
    }
    function timeLeft(seconds) {
        if (!Number.isFinite(seconds)) return 'Estimating time left';
        if (seconds < 5) return 'Almost done';
        if (seconds < 60) return 'About ' + Math.ceil(seconds / 5) * 5 + ' sec left';
        if (seconds < 3600) return 'About ' + Math.ceil(seconds / 60) + ' min left';
        return 'About ' + Math.ceil(seconds / 3600) + ' hr left';
    }
    // SubtleCrypto has no streaming digest API. Read in slices to keep file access responsive,
    // then hash only modest files so hashing cannot become an unbounded pre-upload cost.
    async function sha256(file, maxBytes) {
        if (!globalThis.crypto || !globalThis.crypto.subtle || file.size > (maxBytes || 32 * 1024 * 1024)) return null;
        var sampleSize = Math.min(file.size, 1024 * 1024);
        var t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        var sample = await file.slice(0, sampleSize).arrayBuffer();
        await globalThis.crypto.subtle.digest('SHA-256', sample);
        var measuredMs = Math.max(1, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        var uploadMbps = typeof navigator !== 'undefined' && navigator.connection && Number(navigator.connection.downlink) > 0
            ? Number(navigator.connection.downlink) : 10;
        var estimatedHashMs = (file.size / Math.max(1, sampleSize)) * measuredMs + 4;
        var estimatedUploadMs = 600 + (file.size / (uploadMbps * 125000)) * 1000;
        if (estimatedHashMs > estimatedUploadMs) return null;
        var chunks = [], size = 0, step = 1024 * 1024;
        for (var at = 0; at < file.size; at += step) {
            var part = await file.slice(at, Math.min(file.size, at + step)).arrayBuffer();
            chunks.push(part); size += part.byteLength;
        }
        var all = new Uint8Array(size), offset = 0;
        chunks.forEach(function (part) { all.set(new Uint8Array(part), offset); offset += part.byteLength; });
        var digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', all));
        return Array.from(digest, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    }
    // Seconds are smoothed by measured bytes per second, not the last network burst.
    function rate(previous, deltaBytes, deltaSeconds, alpha) {
        if (deltaBytes <= 0 || deltaSeconds <= 0) return previous || 0;
        var sample = deltaBytes / deltaSeconds;
        return previous > 0 ? (alpha || 0.25) * sample + (1 - (alpha || 0.25)) * previous : sample;
    }
    // Line icons (constants, never data): upload, a file, close.
    var ICON_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0-4.5 4.5M12 4l4.5 4.5"/><path d="M4 14v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/></svg>';
    var ICON_FILE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
    var ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    // "2026-11-10T08:14:00Z" → "10 Nov 2026": the day a person would say, the same in every locale's tests.
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function day(value) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
        return m && MONTHS[Number(m[2]) - 1] ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : (value ? String(value) : 'an earlier day');
    }
    function node(tag, className, text) {
        var el = document.createElement(tag);
        if (className) el.className = className;
        if (text != null) el.textContent = text;
        return el;
    }
    function progress(el, options) {
        options = options || {};
        el.classList.add('ov-progress');
        if (options.compact) el.classList.add('ov-progress--row');
        var label = node('span', 'ov-progress__label', 'Waiting');
        var percent = node('strong', 'ov-progress__percent', '0%');
        var heading = node('div', 'ov-progress__heading');
        heading.append(label, percent);
        var track = node('div', 'ov-progress__track');
        track.setAttribute('role', 'progressbar');
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100');
        var fill = node('div', 'ov-progress__fill');
        track.append(fill);
        var detail = node('p', 'ov-progress__detail', 'Ready when you are');
        var retry = node('button', 'ov-progress__retry', 'Retry');
        retry.type = 'button'; retry.hidden = true;
        retry.addEventListener('click', function () { if (options.onRetry) options.onRetry(); });
        // 4.416.0 (with ov-transfer): a transfer that can wait offers Pause and Resume while it sends.
        var hold = node('button', 'ov-progress__retry ov-progress__hold', 'Pause');
        hold.type = 'button'; hold.hidden = true;
        hold.addEventListener('click', function () { if (options.onPause) options.onPause(current.state !== 'paused'); });
        el.replaceChildren(heading, track, detail, retry, hold);
        var current = { state: 'waiting', done: 0, total: 0, rate: 0, at: 0, lastBytes: 0, message: '', files: 0, filesDone: 0 };
        // 4.417.0: the same meter for a download (OVTransfer.receive): its words say so; 'receiving' moves like 'sending'.
        var down = options.direction === 'down';
        function render() {
            var state = current.state;
            var pct = current.total ? Math.min(100, Math.floor(current.done / current.total * 100)) : 0;
            el.dataset.state = state;
            label.textContent = (down ? { waiting: 'Waiting', sending: 'Downloading', retrying: 'Reconnecting', paused: 'Paused: no connection', done: 'Downloaded', failed: 'Download failed' }
                : { waiting: 'Waiting', sending: 'Uploading', retrying: 'Reconnecting', paused: 'Paused: no connection', processing: 'Processing: making it playable', done: 'Uploaded', failed: 'Upload failed' })[state] || state;
            if (options.labels && options.labels[state]) label.textContent = options.labels[state];
            if (state === 'done') percent.innerHTML = '<svg class="ov-progress__check" viewBox="0 0 24 24" role="img" aria-label="Done"><path d="M4 12l5 5L20 6"/></svg>';
            else percent.textContent = pct + '%';
            fill.style.width = (state === 'done' ? 100 : pct) + '%';
            track.setAttribute('aria-valuenow', String(pct));
            track.setAttribute('aria-valuetext', label.textContent + ', ' + pct + '%');
            var meta = current.total ? size(current.done) + ' of ' + size(current.total) : '';
            var count = current.files > 1 ? current.filesDone + ' of ' + current.files + ' files' : '';
            if (state === 'sending') detail.textContent = [count, meta, current.rate ? size(current.rate) + '/s' : '', timeLeft((current.total - current.done) / current.rate)].filter(Boolean).join(' · ');
            else if (state === 'paused') detail.textContent = current.message || (down ? 'Your download resumes when the connection returns.' : 'Your upload resumes when the connection returns.');
            else if (state === 'retrying') detail.textContent = [current.message, meta].filter(Boolean).join(' · ');
            else if (state === 'processing') detail.textContent = current.message || 'Finishing your file';
            else if (state === 'failed') detail.textContent = current.message || (down ? 'The download did not finish.' : 'The upload did not go through.');
            else if (state === 'done') detail.textContent = current.message || (down ? 'Saved.' : 'Your file is ready.');
            else detail.textContent = meta || 'Ready when you are';
            retry.hidden = state !== 'failed';
            hold.hidden = !options.onPause || (state !== 'sending' && state !== 'paused');
            hold.textContent = state === 'paused' ? 'Resume' : 'Pause';
        }
        function update(next) {
            next = next || {};
            var now = Date.now();
            var done = Math.max(0, Number(next.done == null ? current.done : next.done) || 0);
            var total = Math.max(0, Number(next.total == null ? current.total : next.total) || 0);
            if (done > current.lastBytes && current.at) current.rate = rate(current.rate, done - current.lastBytes, (now - current.at) / 1000);
            if (done !== current.lastBytes) { current.lastBytes = done; current.at = now; }
            current.done = done; current.total = total;
            if (next.state) current.state = next.state === 'receiving' ? 'sending' : next.state;
            if (next.message !== undefined) current.message = next.message;
            if (next.files != null) current.files = Math.max(0, Number(next.files) || 0);
            if (next.filesDone != null) current.filesDone = Math.max(0, Number(next.filesDone) || 0);
            render();
        }
        var timer = typeof window === 'undefined' ? null : window.setInterval(function () {
            if (current.state !== 'sending') return;
            if (Date.now() - current.at > 5000) current.rate *= 0.65;
            render();
        }, 1000);
        render();
        return { update: update, destroy: function () { if (timer) clearInterval(timer); } };
    }
    // A picker retires its old row when it is removed or replaced. Detached but current rows still work.
    var retiredRows = new WeakSet();
    async function preflight(file, lookup, row, callbacks, maxBytes) {
        if (typeof lookup !== 'function' || retiredRows.has(row)) return null;
        var hash = await sha256(file, maxBytes);
        if (!hash || retiredRows.has(row)) return null;
        var existing = await lookup(file, hash);
        if (!existing || retiredRows.has(row)) return null;
        var target = existing.object || existing;
        var actions = node('div', 'ov-upload__duplicate-actions');
        var note = node('p', 'ov-upload__duplicate-note', 'You already uploaded this on ' + day(target.date || target.created_at) + '.');
        var open = node('a', 'ovk-btn ovk-btn--quiet', 'Open it'); open.href = target.address || target.url || '#';
        var use = node('button', 'ovk-btn ovk-btn--quiet', 'Use that one'); use.type = 'button';
        use.addEventListener('click', function () { if (!retiredRows.has(row) && callbacks && callbacks.onUse) callbacks.onUse(target); });
        var again = node('button', 'ovk-btn ovk-btn--quiet', 'Upload again'); again.type = 'button';
        again.addEventListener('click', function () { if (retiredRows.has(row)) return; actions.remove(); if (callbacks && callbacks.onAgain) callbacks.onAgain(); });
        actions.append(note, open, use, again); row.append(actions);
        row.dispatchEvent(new CustomEvent('ov-upload:duplicate', { detail: { file: file, existing: target } }));
        if (retiredRows.has(row)) return null;
        if (callbacks && callbacks.onDuplicate) callbacks.onDuplicate(target);
        return target;
    }
    function picker(root, options) {
        options = options || {};
        var input = node('input', 'ov-upload__input');
        input.type = 'file'; input.accept = options.accept || ''; input.multiple = !!options.multiple;
        input.setAttribute('aria-label', options.label || 'Choose a file');
        var card = node('button', 'ov-upload__picker');
        card.type = 'button';
        card.innerHTML = '<span class="ov-upload__icon" aria-hidden="true">' + ICON_UP + '</span><strong></strong><span class="ov-upload__drop">or drop ' + (options.multiple ? 'them' : 'it') + ' here</span>';
        card.querySelector('strong').textContent = options.label || 'Choose a file';
        card.addEventListener('click', function () { input.click(); });
        var rows = node('div', 'ov-upload__rows');
        root.classList.add('ov-upload'); root.append(input, card, rows);
        var discardSingle = null;
        function add(files) {
            if (!options.multiple && files.length && discardSingle) discardSingle();
            Array.prototype.forEach.call(options.multiple ? files : Array.prototype.slice.call(files, 0, 1), function (file) {
                var row = node('div', 'ov-upload__row');
                var preview = node('div', 'ov-upload__preview'); preview.innerHTML = ICON_FILE;
                if (file.type.indexOf('image/') === 0 || file.type.indexOf('video/') === 0) {
                    var url = URL.createObjectURL(file);
                    var media = node(file.type.indexOf('image/') === 0 ? 'img' : 'video');
                    media.src = url; media.muted = true; media.preload = 'metadata'; media.setAttribute('aria-hidden', 'true');
                    media.addEventListener('loadeddata', function () { if (media.tagName === 'VIDEO') media.currentTime = Math.min(0.1, media.duration || 0); }, { once: true });
                    row.addEventListener('remove', function () { URL.revokeObjectURL(url); });
                    preview.replaceChildren(media);
                }
                var text = node('div', 'ov-upload__file');
                text.append(node('strong', '', file.name), node('small', '', size(file.size)));
                var remove = node('button', 'ov-upload__remove'); remove.type = 'button'; remove.innerHTML = ICON_X;
                remove.setAttribute('aria-label', 'Remove ' + file.name); remove.title = 'Remove';
                function discard() {
                    if (retiredRows.has(row)) return;
                    retiredRows.add(row);
                    if (discardSingle === discard) discardSingle = null;
                    row.dispatchEvent(new Event('remove')); row.remove();
                    if (options.onRemove) options.onRemove(file);
                }
                remove.addEventListener('click', discard);
                if (!options.multiple) discardSingle = discard;
                row.append(preview, text, remove); rows.append(row);
                if (options.onFile) options.onFile(file, row);
            });
        }
        input.addEventListener('change', function () { add(input.files); input.value = ''; });
        root.addEventListener('dragover', function (e) { e.preventDefault(); root.classList.add('is-dragging'); });
        root.addEventListener('dragleave', function () { root.classList.remove('is-dragging'); });
        root.addEventListener('drop', function (e) { e.preventDefault(); root.classList.remove('is-dragging'); if (e.dataTransfer && e.dataTransfer.files) add(e.dataTransfer.files); });
        return { input: input, add: add, rows: rows };
    }
    function queue(root, options) {
        options = options || {};
        if (typeof options.upload !== 'function') throw new TypeError('OVUpload.queue: upload(file, {onProgress, signal}) is required');
        var pickRoot = node('div');
        var totalRoot = node('div', 'ov-upload__total');
        totalRoot.hidden = true;
        root.append(pickRoot);
        var items = [], active = 0;
        var total = progress(totalRoot);
        function refresh() {
            var bytes = items.reduce(function (n, item) { return n + item.file.size; }, 0);
            var done = items.reduce(function (n, item) { return n + item.done; }, 0);
            var state = items.some(function (item) { return item.state === 'sending'; }) ? 'sending'
                : items.some(function (item) { return item.state === 'failed'; }) ? 'failed'
                    : items.length && items.every(function (item) { return item.state === 'done' || item.state === 'duplicate'; }) ? 'done' : 'waiting';
            total.update({ done: done, total: bytes, state: state, message: state === 'failed' ? 'A file needs a retry.' : '' });
            totalRoot.hidden = items.length < 2;
        }
        function pump() {
            while (active < (options.concurrency || 3)) {
                var item = items.find(function (x) { return x.state === 'waiting'; });
                if (!item) break;
                item.state = 'checking'; active++;
                item.meter.update({ state: 'sending', done: item.done, total: item.file.size }); refresh();
                (function (entry) {
                    entry.controller = new AbortController();
                    Promise.resolve().then(async function () {
                        if (options.checkDuplicate && !entry.keepBoth) {
                            var hash = await sha256(entry.file, options.hashLimitBytes);
                            if (hash) {
                                var existing = await options.checkDuplicate(entry.file, hash);
                                entry.sha256 = hash;
                                if (existing) {
                                    existing = existing.object || existing;
                                    entry.state = 'duplicate'; entry.duplicate = existing;
                                    entry.meter.update({ state: 'done', done: entry.file.size, total: entry.file.size, message: 'You already uploaded this on ' + day(existing.date || existing.created_at) + '.' });
                                    entry.duplicateActions = duplicateActions(entry, existing);
                                    if (options.onDuplicate) options.onDuplicate(entry.file, existing);
                                    root.dispatchEvent(new CustomEvent('ov-upload:duplicate', { detail: { file: entry.file, existing: existing } }));
                                    refresh(); return { __duplicate: true };
                                }
                            }
                        }
                        return options.upload(entry.file, {
                        signal: entry.controller.signal,
                        keepBoth: !!entry.keepBoth,
                        sha256: entry.sha256 || null,
                        onProgress: function (value) {
                            entry.done = Math.max(0, Math.min(entry.file.size, Number(value.uploadedBytes == null ? value.done : value.uploadedBytes) || 0));
                            entry.meter.update({ state: 'sending', done: entry.done, total: entry.file.size }); refresh();
                        }
                    }); }).then(function (result) {
                        if (entry.removed) return;
                        if (result && result.__duplicate) return;
                        entry.done = entry.file.size; entry.state = 'done';
                        entry.meter.update({ state: 'done', done: entry.done, total: entry.file.size });
                        if (options.onDone) options.onDone(entry.file, result);
                    }).catch(function (error) {
                        if (entry.removed) return;
                        entry.state = 'failed';
                        entry.meter.update({ state: 'failed', message: error && error.message || 'The upload did not go through.' });
                    }).finally(function () { active--; refresh(); pump(); });
                })(item);
            }
        }
        function duplicateActions(entry, existing) {
            var actions = node('div', 'ov-upload__duplicate-actions');
            var open = node('a', 'ovk-btn ovk-btn--quiet', 'Open it'); open.href = existing.url || existing.address || '#';
            open.addEventListener('click', function () { if (options.onOpenDuplicate) options.onOpenDuplicate(entry.file, existing); });
            var use = node('button', 'ovk-btn ovk-btn--quiet', 'Use that one'); use.type = 'button';
            use.addEventListener('click', function () { entry.done = entry.file.size; entry.state = 'done'; entry.meter.update({ state: 'done', done: entry.done, total: entry.file.size, message: 'Using the picture you already uploaded.' }); refresh(); if (options.onDone) options.onDone(entry.file, existing); root.dispatchEvent(new CustomEvent('ov-upload:done', { detail: { file: entry.file, result: existing, duplicate: true } })); });
            var again = node('button', 'ovk-btn ovk-btn--quiet', 'Upload again'); again.type = 'button';
            again.addEventListener('click', function () { entry.keepBoth = true; entry.state = 'waiting'; entry.meter.update({ state: 'waiting', done: 0, total: entry.file.size, message: '' }); actions.remove(); entry.duplicate = null; pump(); });
            actions.append(open, use, again); entry.row.append(actions); return actions;
        }
        var pick = picker(pickRoot, {
            label: options.label, accept: options.accept, multiple: options.multiple !== false,
            onFile: function (file, row) {
                var meterRoot = node('div', 'ov-upload__meter'); row.append(meterRoot); row.classList.add('has-meter');
                var item = { file: file, row: row, meterRoot: meterRoot, done: 0, state: 'waiting' };
                item.meter = progress(meterRoot, { compact: true, onRetry: function () { item.state = 'waiting'; pump(); } });
                items.push(item); refresh(); pump();
            },
            onRemove: function (file) {
                var item = items.find(function (x) { return x.file === file; });
                if (!item) return;
                item.removed = true;
                if (item.controller) item.controller.abort();
                item.meter.destroy(); item.meterRoot.remove();
                items.splice(items.indexOf(item), 1); refresh();
            }
        });
        pick.rows.before(totalRoot);   // the total sits between the picker and the files
        return { picker: pick, total: total, items: items };
    }
    /**
     * 4.417.0: a plain upload form, better. `OVUpload.enhance(form)` (every `form[data-ov-upload]` on load) sends the
     * same fields the browser would (FormData, the pressed button included) with a meter under the form: bytes, speed,
     * time left, the screen kept awake and "leave this page?" while it goes. A busy server (408/425/429/503) or a
     * connection that dropped before the whole form was sent is retried 1, 2, 4, 8, 15 s apart, Retry-After first.
     * Another 5xx, or a drop after every byte went, may come after the server saved it (the owner, audit 12-24): a POST
     * is not sent again by itself then; the meter says it may have been saved and offers Retry. Then it ends where a
     * normal submit would:
     * a redirect is followed (the page the server sent you to), an HTML answer replaces the page, a JSON answer is an
     * `ov-upload:done` event on the form (and `{ redirect }` or `{ location }` is followed). No file chosen: the form
     * submits as it always did. Without JavaScript nothing changes. Behind Cloudflare a request stays under 100 MB:
     * bigger files need a pieces or parts endpoint (OVTransfer).
     */
    var RETRY = [1000, 2000, 4000, 8000, 15000];
    var SELF = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    /** The meter's look, linked from beside this file once (as ov-share.js does) unless the page already has it. */
    function styled() {
        if (!SELF || document.querySelector('link[rel="stylesheet"][href*="ov-upload.css"]')) return;
        var ln = document.createElement('link');
        ln.rel = 'stylesheet'; ln.href = SELF.replace(/ov-upload\.js(\?[^#]*)?.*$/, 'ov-upload.css$1');
        document.head.appendChild(ln);
    }
    function enhance(form, options) {
        if (!form || form.__ovUpload) return null;
        options = options || {};
        form.__ovUpload = true;
        styled();
        var busy = false, meterRoot = null, meter = null, submitter = null;
        form.addEventListener('click', function (e) { var b = e.target && e.target.closest && e.target.closest('button, input[type=submit]'); if (b && b.form === form) submitter = b; });
        form.addEventListener('submit', function (e) {
            if (busy) { e.preventDefault(); return; }
            var files = Array.prototype.slice.call(form.querySelectorAll('input[type=file]')).reduce(function (n, i) { return n + (i.files ? i.files.length : 0); }, 0);
            if (!files || typeof XMLHttpRequest === 'undefined' || typeof FormData === 'undefined') return;   // nothing to carry: the browser's own submit
            e.preventDefault();
            var by = e.submitter || submitter;
            var data;
            try { data = by ? new FormData(form, by) : new FormData(form); } catch (err) { data = new FormData(form); if (by && by.name) data.append(by.name, by.value || ''); }
            var total = 0;
            data.forEach(function (v) { if (v && typeof v === 'object' && 'size' in v) total += v.size; });
            if (!meterRoot) {
                meterRoot = node('div', 'ov-upload-form__meter');
                meterRoot.setAttribute('aria-live', 'polite');
                (options.meterAfter || form.querySelector('[type=submit], button:not([type=button])') || form.lastElementChild || form).after(meterRoot);
                meter = progress(meterRoot, { compact: true, labels: { processing: 'Sent' }, onRetry: function () { form.requestSubmit ? form.requestSubmit(by || undefined) : form.submit(); } });
            }
            var action = form.getAttribute('action') ? form.action : location.href;
            var method = (form.getAttribute('method') || 'post').toUpperCase();
            busy = true;
            if (by) by.disabled = true;
            var leave = function (ev) { ev.preventDefault(); ev.returnValue = ''; return ''; };
            addEventListener('beforeunload', leave);
            var lock = null;
            try { if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(function (l) { lock = l; }, function () {}); } catch (err) { /* */ }
            var finish = function () {
                busy = false; if (by) by.disabled = false;
                removeEventListener('beforeunload', leave);
                if (lock) { try { lock.release(); } catch (err) { /* */ } lock = null; }
            };
            meter.update({ state: 'sending', done: 0, total: total, message: '' });
            (function attempt(n) {
                var x = new XMLHttpRequest(), sentAll = false;
                x.open(method, action, true);
                x.upload.onprogress = function (ev) { if (ev.lengthComputable && ev.loaded >= ev.total) sentAll = true; meter.update({ state: 'sending', done: Math.min(ev.loaded, total || ev.loaded), total: total || ev.total }); };
                x.upload.onload = function () { sentAll = true; };
                var again = function (why, after, status) {
                    // Only what cannot have been saved goes again by itself: a GET, a busy answer, or a form that never all left.
                    var unsure = method !== 'GET' && (status ? [408, 425, 429, 503].indexOf(status) < 0 : sentAll);
                    if (unsure) { finish(); meter.update({ state: 'failed', message: why + ' It may have been saved: check before you send it again.' }); return; }
                    if (n >= RETRY.length) { finish(); meter.update({ state: 'failed', message: why + ' Try again.' }); return; }
                    var ms = after > 0 ? Math.min(after * 1000, 60000) : Math.round(RETRY[n] * (0.75 + Math.random() * 0.5));
                    meter.update({ state: 'retrying', done: 0, message: why + ' Trying again in ' + Math.ceil(ms / 1000) + ' s' });
                    setTimeout(function () { attempt(n + 1); }, ms);
                };
                x.onerror = function () { again('The connection dropped.', 0); };
                x.ontimeout = function () { again('The connection timed out.', 0); };
                x.onload = function () {
                    var st = x.status, type = (x.getResponseHeader('content-type') || '').toLowerCase();
                    if (st === 0) return again('The connection dropped.', 0);
                    if (st === 408 || st === 425 || st === 429 || st >= 500) return again(st === 429 || st === 503 ? 'The server is busy.' : 'The server said ' + st + '.', Number(x.getResponseHeader('retry-after')) || 0, st);
                    meter.update({ state: 'processing', done: total, total: total, message: 'Sent; opening the result' });
                    var final = x.responseURL || action;
                    var redirected = final && final.split('#')[0] !== action.split('#')[0];
                    if (type.indexOf('json') !== -1) {
                        var body = null; try { body = JSON.parse(x.responseText); } catch (err) { body = null; }
                        finish();
                        if (st >= 400) { meter.update({ state: 'failed', message: (body && (body.detail || body.error || body.message)) || 'The upload was refused (' + st + ').' }); return; }
                        meter.update({ state: 'done', message: '' });
                        form.dispatchEvent(new CustomEvent('ov-upload:done', { bubbles: true, detail: { status: st, body: body } }));
                        var next = body && (body.redirect || body.location);
                        if (next && typeof next === 'string' && new URL(next, location.href).origin === location.origin) location.assign(next);
                        return;
                    }
                    if (st >= 400) {
                        // Refused: stay on the form with the file still chosen, the server's own words in the meter.
                        var said = '';
                        try {
                            var doc = new DOMParser().parseFromString(x.responseText || '', 'text/html');
                            var el = doc.querySelector('[role=alert], .error, .problem, .notice, main h1, h1') || doc.querySelector('title');
                            said = el ? el.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
                        } catch (err) { said = ''; }
                        finish();
                        meter.update({ state: 'failed', message: said || 'The upload was refused (' + st + ').' });
                        return;
                    }
                    removeEventListener('beforeunload', leave);
                    if (redirected && method === 'POST') { location.assign(final); return; }
                    // The answer is the next page (as a normal submit would show it).
                    try { if (method === 'POST' && final) history.replaceState(null, '', final); } catch (err) { /* */ }
                    document.open(); document.write(x.responseText); document.close();
                };
                x.send(method === 'GET' ? null : data);
            })(0);
        });
        return { form: form };
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        var auto = function () { Array.prototype.forEach.call(document.querySelectorAll('form[data-ov-upload]'), function (f) { enhance(f); }); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto); else auto();
    }

        return { progress: progress, picker: picker, queue: queue, preflight: preflight, rate: rate, timeLeft: timeLeft, size: size, sha256: sha256, enhance: enhance };
});
