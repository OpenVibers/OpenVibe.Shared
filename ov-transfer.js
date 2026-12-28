/* openvibe-shared/ov-transfer — one transfer engine under every file field (12-12, the owner: "a more powerful, modular,
   versatile, multi-purpose, shared system … for special file related stuff … chunking … fast speeds and ETA … all file
   fields everywhere"; first for Space, whose deploys Cloudflare refused over 100 MB).

     const job = OVTransfer.send(files, {
         adapter: OVTransfer.pieces({ begin: '/sites/sit_…/deploys', base: '/uploads', headers: { 'X-OV-CSRF': token } }),
         onProgress: (p) => meter.update({ state: p.state, done: p.done, total: p.total, message: p.message }),
     });
     job.pause(); job.resume(); job.cancel();
     const result = await job.done;          // what the adapter's finish answered

   Adapters speak a server's protocol; every adapter gets the same layers:
     - parallel requests (4 by default), each retried on its own: network errors, timeouts, 408/425/429/5xx, 1-2-4-8-15 s
       with jitter, Retry-After honoured; anything else fails the job with the server's words. The form adapter's POSTs
       are retried only when they cannot have been saved (busy 408/425/429/503, or a drop before the last byte left).
     - byte-level progress (XHR upload events, so a 32 MiB part moves the bar as it goes, not at its end), a retried
       request takes its bytes back.
     - pause (no new request starts; the ones in flight finish), resume, cancel (requests aborted, the adapter told).
     - while sending: the screen kept awake (Wake Lock, where allowed) and a "leave this page?" prompt.
     - resume after a reload: an adapter that names an upload id keeps it under a fingerprint of the files (name, size,
       type, last modified; tus-js-client's idea) for a day; sending the same files again continues it.
   Adapters here:
     OVTransfer.pieces(o)  Space's deploys in pieces (the file list with sha256s first, then only what the server lacks:
                           small files together, large ones in numbered parts, at most 64 MiB a request; then finish).
     OVTransfer.parts(o)   one large file in numbered parts on any server (MediaHub videos, Media multipart).
     OVTransfer.form(o)    any upload endpoint, one file per request (multipart field `file`), for every other file field.
   And OVTransfer.untar(blob) reads a .tar / .tar.gz in the browser (DecompressionStream), so an archive can go as files.
  4.417.0: OVTransfer.receive(url, { onProgress }) reads a download into the page with the same meter (speed, time left)
  and picks a dropped download up where it stopped (Range + If-Range); OVTransfer.save(blob, name) saves it.
*/
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root && root.document) root.OVTransfer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var MiB = 1048576;
    var RETRY_MS = [1000, 2000, 4000, 8000, 15000];
    var RESUME_TTL = 23 * 3600 * 1000;

    function hex(buf) { return Array.from(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
    async function sha256(data) {
        var buf = data instanceof ArrayBuffer ? data : data && data.buffer && data.byteLength != null ? data : await data.arrayBuffer();
        return hex(await globalThis.crypto.subtle.digest('SHA-256', buf));
    }
    var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    function jitter(ms) { return Math.round(ms * (0.75 + Math.random() * 0.5)); }
    function retryable(status) { return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500; }

    /** A request with upload progress. -> { status, body (parsed JSON or text), headers(name) } */
    function request(o) {
        return new Promise(function (resolve, reject) {
            var x = new XMLHttpRequest();
            x.open(o.method || 'GET', o.url, true);
            x.withCredentials = o.credentials === 'include';
            x.timeout = o.timeoutMs || 0;
            Object.keys(o.headers || {}).forEach(function (k) { if (o.headers[k] != null) x.setRequestHeader(k, String(o.headers[k])); });
            var sentAll = false;   // every byte of the body went (its last progress event, or the upload's load)
            if (o.onUp && x.upload) {
                x.upload.onprogress = function (e) { if (e.lengthComputable && e.loaded >= e.total) sentAll = true; o.onUp(e.loaded); };
                x.upload.onload = function () { sentAll = true; };
            }
            var done = function (status) {
                var text = x.responseText || '', body = text;
                try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
                resolve({ status: status, body: body, sentAll: sentAll, header: function (n) { return x.getResponseHeader(n); } });
            };
            x.onload = function () { done(x.status); };
            x.onerror = function () { done(0); };
            x.ontimeout = function () { done(0); };
            x.onabort = function () { var e = new Error('cancelled'); e.code = 'transfer.cancelled'; reject(e); };
            if (o.signal) { if (o.signal.aborted) { x.abort(); return; } o.signal.addEventListener('abort', function () { x.abort(); }, { once: true }); }
            x.send(o.body == null ? null : o.body);
        });
    }

    /**
     * One request, retried while retrying can help; its bytes are counted with `count`, given back on a retry. A request
     * marked `once` (a POST that saves something: the form adapter's) goes again by itself only when it cannot have been
     * saved (the owner, audit 12-24): a busy answer (408/425/429/503) or a drop before its last byte left. Another 5xx, or
     * a drop after the whole body went, fails with `unconfirmed` set: it may have been saved, so the page asks first.
     */
    async function send(job, o) {
        for (var attempt = 0; ; attempt++) {
            await job.gate();
            var sent = 0;
            var r = await request(Object.assign({}, o, {
                signal: job.signal,
                timeoutMs: o.timeoutMs || Math.max(60000, Math.ceil((o.bytes || 0) / (96 * 1024)) * 1000),
                onUp: o.bytes ? function (n) { var d = Math.min(n, o.bytes) - sent; sent += d; job.count(d); } : null,
            }));
            if (r.status >= 200 && r.status < 300) { if (o.bytes && sent < o.bytes) job.count(o.bytes - sent); return r; }
            if (o.bytes) job.count(-sent);
            var unsure = !!o.once && retryable(r.status) && (r.status ? [408, 425, 429, 503].indexOf(r.status) < 0 : r.sentAll);
            if (unsure || !retryable(r.status) || attempt >= RETRY_MS.length || job.signal.aborted) {
                var b = r.body && typeof r.body === 'object' ? r.body : {};
                var said = b.detail || b.error || b.message || (r.status ? 'the server said ' + r.status : unsure ? 'the connection dropped after it was sent' : 'the connection dropped');
                var e = new Error(unsure ? said + ': it may have been saved' : said);
                e.status = r.status; e.code = b.code || (r.status ? 'http.' + r.status : 'transfer.network'); e.problem = b;
                if (unsure) e.unconfirmed = true;
                throw e;
            }
            var after = Number(r.header && r.header('Retry-After'));
            job.note(r.status ? 'The server is busy; trying again' : 'Connection dropped; trying again');
            await sleep(after > 0 ? Math.min(after * 1000, 60000) : jitter(RETRY_MS[attempt]));
        }
    }

    /** The same files (name, size, type, last modified) to the same place: one key (FNV-1a over the sorted signatures). */
    function fingerprint(files, key) {
        var s = (key || location.pathname) + '\n' + files.map(function (f) { return [f.path || f.name, f.size, f.type || '', f.lastModified || 0].join('|'); }).sort().join('\n');
        var h = 0x811c9dc5;
        for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
        return 'ovt:' + files.length + ':' + h.toString(36);
    }
    var store = {
        get: function (k) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && Date.now() - v.at < RESUME_TTL ? v.id : null; } catch (e) { return null; } },
        set: function (k, id) { try { localStorage.setItem(k, JSON.stringify({ id: id, at: Date.now() })); } catch (e) { /* private mode */ } },
        drop: function (k) { try { localStorage.removeItem(k); } catch (e) { /* */ } },
    };

    /**
     * Run a transfer. files: File/Blob objects (path: a folder upload's webkitRelativePath, else the name) or
     * { path, blob }. -> { done: Promise, pause(), resume(), cancel(), progress() }
     */
    function sendFiles(list, opts) {
        opts = opts || {};
        var files = Array.from(list || []).map(function (f) {
            var blob = f.blob || f;
            return { path: String(f.path || f.webkitRelativePath || f.name || 'file'), name: f.name || '', size: blob.size, type: blob.type || '', lastModified: f.lastModified || 0, blob: blob };
        });
        var ctrl = new AbortController();
        var paused = false, waiters = [], total = 0, done = 0, phase = 'preparing', message = '', filesDone = 0, filesTotal = files.length;
        var speed = 0, eta = null, lastT = 0, lastDone = 0, lock = null;
        var half = 2000;   // Uppy's filter: 2 s half-life for the speed and the time left
        var emit = function () {
            if (typeof opts.onProgress !== 'function') return;
            try { opts.onProgress({ state: paused ? 'paused' : phase === 'sending' ? 'sending' : phase === 'publishing' ? 'processing' : phase, phase: phase, done: done, total: total, speed: speed, eta: eta, files: filesTotal, filesDone: filesDone, message: message }); } catch (e) { /* the page's own */ }
        };
        var job = {
            signal: ctrl.signal,
            gate: function () { return paused ? new Promise(function (r) { waiters.push(r); }) : Promise.resolve(); },
            count: function (n) {
                done = Math.max(0, done + n);
                var now = performance.now();
                if (lastT && now > lastT) {
                    var dt = now - lastT, inst = Math.max(0, (done - lastDone) / dt * 1000), k = 1 - Math.pow(2, -dt / half);
                    speed = speed ? speed + (inst - speed) * k : inst;
                    var left = speed > 0 ? (total - done) / speed : null;
                    eta = left == null ? null : eta == null ? left : Math.max(0, eta - dt / 1000) + (left - Math.max(0, eta - dt / 1000)) * k;
                }
                lastT = now; lastDone = done;
                emit();
            },
            note: function (m) { message = m; emit(); },
            phase: function (p, m) { phase = p; message = m || ''; emit(); },
            total: function (n) { total = n; emit(); },
            fileDone: function () { filesDone++; emit(); },
        };
        var leave = function (e) { e.preventDefault(); e.returnValue = ''; return ''; };
        var awake = async function () { try { if (navigator.wakeLock && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; } };
        var key = opts.resumeKey === false ? null : fingerprint(files, opts.resumeKey);
        var adapter = opts.adapter;
        if (!adapter || typeof adapter.run !== 'function') throw new TypeError('OVTransfer.send: an adapter (OVTransfer.pieces or OVTransfer.form)');
        addEventListener('beforeunload', leave);
        awake();
        var promise = (async function () {
            try {
                var r = await adapter.run(files, job, {
                    concurrency: Math.max(1, Math.min(8, opts.concurrency || 4)),
                    resumeId: key ? store.get(key) : null,
                    remember: function (id) { if (key) store.set(key, id); },
                });
                if (key) store.drop(key);
                phase = 'done'; message = ''; emit();
                return r;
            } catch (err) {
                if (err && err.code !== 'transfer.cancelled') { phase = 'failed'; message = err.message; emit(); }
                throw err;
            } finally {
                removeEventListener('beforeunload', leave);
                if (lock) { try { lock.release(); } catch (e) { /* */ } lock = null; }
            }
        })();
        return {
            done: promise,
            pause: function () { paused = true; emit(); },
            resume: function () { paused = false; waiters.splice(0).forEach(function (r) { r(); }); emit(); },
            cancel: function () { ctrl.abort(); paused = false; waiters.splice(0).forEach(function (r) { r(); }); if (key) store.drop(key); if (adapter.cancel) adapter.cancel(); },
            progress: function () { return { phase: phase, done: done, total: total, speed: speed, eta: eta }; },
        };
    }

    /** Run tasks with at most n at once; the first failure stops new ones. */
    async function pool(tasks, n, signal) {
        var next = 0, failure = null;
        async function worker() {
            while (next < tasks.length && !failure && !signal.aborted) {
                var t = tasks[next++];
                try { await t(); } catch (e) { failure = failure || e; }
            }
        }
        var ws = []; for (var i = 0; i < Math.max(1, Math.min(n, tasks.length)); i++) ws.push(worker());
        await Promise.all(ws);
        if (failure) throw failure;
    }

    /**
     * Space's deploys in pieces. o: begin (URL of POST …/deploys), base (the uploads prefix: '/uploads' on the dashboard,
     * '/api/v1/uploads' on the API), headers (CSRF or Authorization), credentials, body (extra JSON fields for begin).
     */
    function pieces(o) {
        o = o || {};
        var current = null;
        var base = String(o.base || '/api/v1/uploads').replace(/\/+$/, '');
        var hdr = function (extra) { return Object.assign({}, o.headers || {}, extra || {}); };
        var json = function (method, url, payload, job, extra) {
            return send(job, Object.assign({ method: method, url: url, credentials: o.credentials, headers: hdr(payload === undefined ? {} : { 'Content-Type': 'application/json' }), body: payload === undefined ? null : JSON.stringify(payload) }, extra || {}));
        };
        function status(id, job) { return json('GET', base + '/' + encodeURIComponent(id), undefined, job); }
        return {
            cancel: function () { if (current) { try { var x = new XMLHttpRequest(); x.open('DELETE', base + '/' + encodeURIComponent(current), true); Object.keys(hdr()).forEach(function (k) { x.setRequestHeader(k, hdr()[k]); }); x.send(); } catch (e) { /* best effort */ } } },
            run: async function (files, job, env) {
                job.phase('hashing', 'Checking files');
                var bySha = new Map(), list = new Array(files.length), hashed = 0;
                await pool(files.map(function (f, i) {
                    return async function () {
                        var sha = await sha256(f.blob);
                        list[i] = { path: f.path, sha256: sha, size: f.size };
                        if (!bySha.has(sha)) bySha.set(sha, f);
                        hashed++; if (hashed % 10 === 0 || hashed === files.length) job.note('Checking files: ' + hashed + ' of ' + files.length);
                    };
                }), files.some(function (f) { return f.size > 64 * MiB; }) ? 1 : 2, job.signal);   // a big file is read whole to hash it: one at a time
                var upload = null;
                if (env.resumeId) {
                    try { var s = await status(env.resumeId, job); upload = s.body && s.body.upload; if (!upload || upload.state === 'cancelled' || upload.state === 'done') upload = null; } catch (e) { upload = null; }
                }
                if (!upload) {
                    job.phase('checking', 'Asking what is already there');
                    var r = await json('POST', o.begin, Object.assign({}, o.body || {}, { files: list }), job);
                    if (r.status === 201 || !(r.body && r.body.upload)) { job.total(0); return r.body; }   // nothing new to send
                    upload = r.body.upload;
                }
                current = upload.id;
                env.remember(upload.id);
                for (var round = 0; round < 4; round++) {
                    var missing = upload.required.filter(function (x) { return !x.done; });
                    var partBytes = upload.part_bytes, batchMax = Math.min(partBytes, 8 * MiB);
                    var left = missing.reduce(function (n, x) { return n + (x.parts ? x.size - Math.min(x.size, (x.parts_received || []).length * partBytes) : x.size); }, 0);
                    job.total(left); job.phase('sending', '');
                    var tasks = [], batch = [], inBatch = 0;
                    var flush = function () {
                        if (!batch.length) return;
                        var items = batch; batch = []; inBatch = 0;
                        tasks.push(async function () {
                            if (items.length === 1) {
                                await send(job, { method: 'PUT', url: base + '/' + current + '/files/' + items[0].sha256, credentials: o.credentials, headers: hdr({ 'Content-Type': 'application/octet-stream' }), body: bySha.get(items[0].sha256).blob, bytes: items[0].size });
                            } else {
                                var fd = new FormData();
                                items.forEach(function (x) { fd.append('file', bySha.get(x.sha256).blob, x.sha256); });
                                var bytes = items.reduce(function (n, x) { return n + x.size; }, 0);
                                await send(job, { method: 'POST', url: base + '/' + current + '/files', credentials: o.credentials, headers: hdr(), body: fd, bytes: bytes });
                            }
                            items.forEach(function () { job.fileDone(); });
                        });
                    };
                    missing.forEach(function (x) {
                        var f = bySha.get(x.sha256);
                        if (!f) return;
                        if (x.size > partBytes) {
                            var n = Math.ceil(x.size / partBytes), got = new Set(x.parts_received || []);
                            for (var i = 1; i <= n; i++) {
                                if (got.has(i)) continue;
                                (function (i) {
                                    var start = (i - 1) * partBytes, end = Math.min(x.size, start + partBytes);
                                    tasks.push(async function () {
                                        var slice = f.blob.slice(start, end);
                                        var partSha = await sha256(slice);
                                        await send(job, { method: 'PUT', url: base + '/' + current + '/files/' + x.sha256 + '/parts/' + i, credentials: o.credentials, headers: hdr({ 'Content-Type': 'application/octet-stream', 'X-OV-Part-SHA256': partSha }), body: slice, bytes: end - start });
                                        if (i === n) job.fileDone();
                                    });
                                })(i);
                            }
                        } else if (x.size > batchMax / 2) {
                            batch.push(x); flush();
                        } else {
                            if (batch.length >= 500 || inBatch + x.size > batchMax) flush();
                            batch.push(x); inBatch += x.size;
                        }
                    });
                    flush();
                    await pool(tasks, env.concurrency, job.signal);
                    job.phase('publishing', 'Publishing');
                    var fin;
                    try {
                        fin = await json('POST', base + '/' + current + '/finish', {}, job);
                    } catch (err) {
                        if (err.code === 'upload.incomplete' && round < 3) { upload = (await status(current, job)).body.upload; continue; }
                        throw err;
                    }
                    for (var wait = 0; fin.status === 202 || (fin.body && fin.body.upload && fin.body.upload.state !== 'done'); wait++) {
                        await sleep(Math.min(5000, 1000 + wait * 500));
                        fin = await status(current, job);
                        var u = fin.body && fin.body.upload;
                        if (u && u.state === 'open' && u.failure) { var e = new Error(u.failure.message || u.failure.code); e.code = u.failure.code; throw e; }
                        if (u && u.state === 'done') return { upload_id: current, deploy_id: u.deploy_id, redirect: o.redirect ? o.redirect(u.deploy_id) : null };
                    }
                    return fin.body;
                }
                var stuck = new Error('Some files kept going missing; try again'); stuck.code = 'upload.incomplete'; throw stuck;
            },
        };
    }

    /**
     * One large file in numbered parts, any server's (MediaHub's videos, Media's multipart): o.start(blob) and o.status(id)
     * -> { id, part_size, parts_expected?, parts_received: [n…] or a count, or missing: [n…] }, o.part(id, n) -> the URL a part is PUT to,
     * o.finish(id) -> the answer; o.headers, o.credentials for the parts. Several parts at once, each retried; a reload
     * resumes from o.status when the same file is sent again.
     */
    function parts(o) {
        o = o || {};
        return {
            run: async function (files, job, env) {
                if (files.length !== 1) throw new TypeError('OVTransfer.parts sends one file at a time');
                var f = files[0];
                var up = null;
                if (env.resumeId && typeof o.status === 'function') { try { up = await o.status(env.resumeId); } catch (e) { up = null; } }
                if (!up || !up.id) { job.phase('checking', 'Starting'); up = await o.start(f.blob); }
                env.remember(up.id);
                var size = Number(up.part_size), n = Number(up.parts_expected) || Math.max(1, Math.ceil(f.size / size));
                // What arrived: parts_received (numbers or a count), or the parts still `missing` (Media's and the drive's answer).
                var got = Array.isArray(up.missing)
                    ? new Set(Array.from({ length: n }, function (_, i) { return i + 1; }).filter(function (k) { return up.missing.map(Number).indexOf(k) < 0; }))
                    : new Set(Array.isArray(up.parts_received) ? up.parts_received.map(Number) : Array.from({ length: Number(up.parts_received) || 0 }, function (_, i) { return i + 1; }));
                var tasks = [], left = 0;
                for (var i = 1; i <= n; i++) {
                    if (got.has(i)) continue;
                    (function (i) {
                        var start = (i - 1) * size, end = Math.min(f.size, start + size);
                        left += end - start;
                        tasks.push(function () { return send(job, { method: o.method || 'PUT', url: o.part(up.id, i), credentials: o.credentials, headers: Object.assign({ 'Content-Type': 'application/octet-stream' }, o.headers || {}), body: f.blob.slice(start, end), bytes: end - start }); });
                    })(i);
                }
                job.total(left); job.phase('sending', '');
                await pool(tasks, Math.min(env.concurrency, o.concurrency || 3), job.signal);
                job.phase('publishing', o.finishing || 'Finishing');
                var r = await o.finish(up.id);
                job.fileDone();
                return r;
            },
        };
    }

    /** Any upload endpoint, one file a request (multipart `field`, plus `fields`). -> [each answer] */
    function form(o) {
        o = o || {};
        return {
            run: async function (files, job, env) {
                job.total(files.reduce(function (n, f) { return n + f.size; }, 0));
                job.phase('sending', '');
                var out = new Array(files.length);
                await pool(files.map(function (f, i) {
                    return async function () {
                        var fd = new FormData();
                        Object.keys(o.fields || {}).forEach(function (k) { fd.append(k, o.fields[k]); });
                        fd.append(o.field || 'file', f.blob, f.name || f.path);
                        var r = await send(job, { method: o.method || 'POST', url: typeof o.url === 'function' ? o.url(f) : o.url, credentials: o.credentials, headers: o.headers || {}, body: fd, bytes: f.size, once: !/^put$/i.test(o.method || 'POST') });
                        out[i] = r.body; job.fileDone();
                    };
                }), Math.min(env.concurrency, o.concurrency || 3), job.signal);
                return out;
            },
        };
    }

    /** A .tar or .tar.gz Blob -> [{ path, blob }] of its regular files (ustar, GNU long names, pax paths). */
    async function untar(blob) {
        var head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
        var data = blob;
        if (head[0] === 0x1f && head[1] === 0x8b) {
            if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot open .tar.gz files: send the folder instead');
            data = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
        }
        var buf = new Uint8Array(await data.arrayBuffer());
        var dec = new TextDecoder();
        var text = function (a, s, e) { var r = a.subarray(s, e); var z = r.indexOf(0); return dec.decode(z < 0 ? r : r.subarray(0, z)); };
        var out = [], off = 0, longName = null, paxPath = null;
        while (off + 512 <= buf.length) {
            var h = buf.subarray(off, off + 512);
            if (h.every(function (b) { return b === 0; })) break;
            var name = text(h, 0, 100), size = parseInt(text(h, 124, 136).trim() || '0', 8) || 0;
            var type = h[156] ? String.fromCharCode(h[156]) : '0', prefix = text(h, 345, 500);
            var body = buf.subarray(off + 512, off + 512 + size);
            off += 512 + Math.ceil(size / 512) * 512;
            if (type === 'L') { longName = text(body, 0, body.length); continue; }
            if (type === 'x') { var m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(dec.decode(body)); paxPath = m ? m[1] : null; continue; }
            if (type === 'g') continue;
            var full = paxPath || longName || (prefix ? prefix + '/' + name : name);
            paxPath = null; longName = null;
            if (type !== '0' && type !== '7') continue;
            var p = full.replace(/^(\.\/)+/, '');
            if (!p || /\/$/.test(p)) continue;
            out.push({ path: p, blob: new Blob([body.slice()]) });
        }
        var tops = new Set(out.map(function (f) { return f.path.split('/')[0]; }));
        if (tops.size === 1 && out.every(function (f) { return f.path.indexOf('/') > 0; })) {
            var top = Array.from(tops)[0];
            if (out.some(function (f) { return f.path === top + '/index.html'; })) out = out.map(function (f) { return { path: f.path.slice(top.length + 1), blob: f.blob }; });
        }
        return out;
    }

    /**
     * A download read into the page (a file to decrypt, unpack or show), with the same meter as sending: bytes, a
     * smoothed speed and time left (2 s half-life), the screen kept awake. A dropped connection resumes from the bytes
     * already here with Range + If-Range when the server allows it (Accept-Ranges, a strong ETag or Last-Modified, no
     * Content-Encoding); otherwise, or when the file changed meanwhile (the server answers 200), it starts over. Offline,
     * it waits for the connection. Busy answers (408/425/429/5xx) are retried 1, 2, 4, 8, 15 s apart (Retry-After first).
     * For files the browser can save on its own, a plain link is better: this holds the whole file in memory.
     *
     *   var job = OVTransfer.receive(url, { onProgress: function (p) { … p.done, p.total, p.speed, p.eta, p.state } });
     *   var blob = await job.done;   OVTransfer.save(blob, 'name.ext');
     */
    function receive(url, opts) {
        opts = opts || {};
        var ctrl = new AbortController();
        if (opts.signal) { if (opts.signal.aborted) ctrl.abort(); else opts.signal.addEventListener('abort', function () { ctrl.abort(); }, { once: true }); }
        var chunks = [], got = 0, total = 0, phase = 'waiting', message = '', speed = 0, eta = null, lastT = 0, lastDone = 0;
        var half = 2000, lock = null, validator = null, ranges = false, type = opts.type || '', attempt = 0, restarts = 0;
        var tries = opts.retries == null ? RETRY_MS.length : Math.max(0, opts.retries);
        var offlineWaits = 0;
        var emit = function () {
            if (typeof opts.onProgress !== 'function') return;
            try { opts.onProgress({ state: phase, phase: phase, done: got, total: total, speed: speed, eta: eta, message: message, attempt: attempt, restarts: restarts }); } catch (e) { /* the page's own error */ }
        };
        var count = function (n) {
            got += n;
            if (total && got > total) total = 0;   // a size that was not the body's (an encoded length): unknown from here
            var now = performance.now();
            if (lastT && now > lastT) {
                var dt = now - lastT, inst = Math.max(0, (got - lastDone) / dt * 1000), k = 1 - Math.pow(2, -dt / half);
                speed = speed ? speed + (inst - speed) * k : inst;
                var left = speed > 0 && total ? (total - got) / speed : null;
                eta = left == null ? null : eta == null ? left : Math.max(0, eta - dt / 1000) + (left - Math.max(0, eta - dt / 1000)) * k;
            }
            lastT = now; lastDone = got;
            emit();
        };
        var restart = function () { chunks = []; got = 0; lastDone = 0; lastT = 0; eta = null; restarts++; };
        var cancelled = function () { var e = new Error('cancelled'); e.code = 'transfer.cancelled'; return e; };
        // The wait before the next try. Offline (navigator.onLine false) it says so and does not use up a try, but it never
        // waits on the browser's word alone: a sandboxed or captive browser can say offline while the server answers
        // (CI's headless Chrome did, and hung here), so the backoff still ends it; coming back online ends it sooner.
        var pause = function (ms) {
            return new Promise(function (r) {
                var done = function () { clearTimeout(t); removeEventListener('online', done); r(); };
                var t = setTimeout(done, ms);
                addEventListener('online', done);
            });
        };
        var offline = function () { return typeof navigator !== 'undefined' && navigator.onLine === false; };
        var promise = (async function () {
            try { if (navigator.wakeLock && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; }
            try {
                for (;;) {
                    if (ctrl.signal.aborted) throw cancelled();
                    var headers = Object.assign({}, opts.headers || {});
                    var resuming = got > 0 && ranges;
                    if (got > 0 && !ranges) restart();
                    if (resuming) { headers.Range = 'bytes=' + got + '-'; if (validator) headers['If-Range'] = validator; }
                    var res = null, status = 0, retryAfter = 0, why = '';
                    try {
                        res = await fetch(url, { headers: headers, credentials: opts.credentials || 'same-origin', signal: ctrl.signal, cache: resuming ? 'no-store' : 'default' });
                        status = res.status;
                    } catch (e) { if (ctrl.signal.aborted) throw cancelled(); why = 'The connection dropped'; }
                    if (res && resuming && status === 416 && total && got >= total) break;
                    if (res && (status === 200 || status === 206)) {
                        if (status === 200 && got > 0) restart();   // sent whole again: the file changed, or ranges are off
                        if (status === 200) {
                            var encoded = (res.headers.get('content-encoding') || 'identity').toLowerCase() !== 'identity';
                            total = encoded ? 0 : Number(res.headers.get('content-length')) || 0;
                            var tag = res.headers.get('etag') || '';
                            validator = tag && !/^W\//.test(tag) ? tag : res.headers.get('last-modified') || null;
                            ranges = !encoded && !!validator && /bytes/i.test(res.headers.get('accept-ranges') || '');
                            if (!opts.type) type = res.headers.get('content-type') || type;
                        } else {
                            var cr = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
                            if (cr) total = Number(cr[1]);
                        }
                        phase = 'receiving'; message = ''; emit();
                        try {
                            var reader = res.body.getReader();
                            for (;;) {
                                var step = await reader.read();
                                if (step.done) break;
                                chunks.push(step.value); count(step.value.byteLength);
                            }
                            if (total && got < total) throw new Error('short');
                            break;
                        } catch (e) {
                            if (ctrl.signal.aborted) throw cancelled();
                            status = 0; why = 'The connection dropped';
                        }
                    } else if (res) {
                        retryAfter = Number(res.headers.get('retry-after')) || 0;
                        why = status === 429 || status === 503 ? 'The server is busy' : 'The server said ' + status;
                    }
                    if (!retryable(status) || attempt >= tries) {
                        var err = new Error(status ? why : 'The connection dropped and did not come back.');
                        err.status = status; err.code = status ? 'http.' + status : 'transfer.network';
                        throw err;
                    }
                    var wait = retryAfter > 0 ? Math.min(retryAfter * 1000, 60000) : jitter(RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
                    if (offline() && status === 0) { phase = 'paused'; message = 'Waiting for the connection'; offlineWaits++; if (offlineWaits > 40) attempt++; }
                    else { attempt++; phase = 'retrying'; message = why + (ranges && got ? '; picking up where it stopped' : '; trying again'); }
                    emit();
                    await pause(wait);
                }
                var blob = new Blob(chunks, { type: type });
                chunks = [];
                phase = 'done'; message = ''; eta = 0; emit();
                return blob;
            } catch (err) {
                if (err && err.code !== 'transfer.cancelled') { phase = 'failed'; message = err.message; emit(); }
                throw err;
            } finally {
                if (lock) { try { lock.release(); } catch (e) { /* */ } lock = null; }
            }
        })();
        return {
            done: promise,
            cancel: function () { ctrl.abort(); },
            progress: function () { return { phase: phase, done: got, total: total, speed: speed, eta: eta }; },
        };
    }

    /** Hand a Blob to the browser as a saved file (the link is let go a minute later). */
    function save(blob, name) {
        var href = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = href; a.download = String(name || 'download'); a.rel = 'noopener'; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(href); }, 60000);
    }

    return { send: sendFiles, receive: receive, save: save, pieces: pieces, parts: parts, form: form, untar: untar, sha256: sha256, request: request };
});
