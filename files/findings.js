'use strict';
// openvibe-shared/files: personal data and secrets in a file. The model only ever says what, how many and where
// (a column, a line range, a JSON path); the values themselves never leave this module except covered.
// Every pattern has bounded repeats, so a 20 MB line costs a linear scan, not a backtracking storm.

const WHAT = ['email', 'ip', 'phone', 'card', 'key'];

const KEY = new RegExp([
    '\\bAKIA[0-9A-Z]{16}\\b',
    '\\bgh[pousr]_[A-Za-z0-9]{36,80}\\b',
    '\\bgithub_pat_[A-Za-z0-9_]{22,120}\\b',
    '\\bglpat-[A-Za-z0-9_-]{20,40}\\b',
    '\\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,200}\\b',
    '\\b[rs]k_live_[A-Za-z0-9]{16,120}\\b',
    '\\bxox[abprs]-[A-Za-z0-9-]{10,120}\\b',
    '\\bAIza[0-9A-Za-z_-]{35}\\b',
    '\\bnpm_[A-Za-z0-9]{36}\\b',
    '\\beyJ[A-Za-z0-9_-]{8,2000}\\.eyJ[A-Za-z0-9_-]{8,4000}\\.[A-Za-z0-9_-]{8,2000}',
].join('|'), 'g');
// password=…, "api_key": "…": only the value (group 1) is the finding.
const NAMED = /\b(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|client[_-]?secret|access[_-]?key)["']?\s{0,3}[:=]\s{0,3}["']?([^\s"',;]{8,200})/gid;
// A private key from its BEGIN line to its END line, at most 12,000 characters; one cut short is covered to where the text ends.
const PEM = /-----BEGIN (?:[A-Z]{1,12} )?PRIVATE KEY-----/g;
function* pems(s) {
    PEM.lastIndex = 0;
    let m, end = -2;
    while ((m = PEM.exec(s))) {
        const from = m.index + m[0].length;
        if (end !== -1 && end < from) end = s.indexOf('-----END ', from);
        const close = end < 0 ? -1 : s.indexOf('-----', end + 9);
        const last = end >= 0 && close >= 0 && close - end < 60 && close + 5 - m.index <= 12100 ? close + 5 : -1;
        if (last < 0) continue;
        yield [m.index, last];
        PEM.lastIndex = last;
    }
}
const PATTERNS = [
    { what: 'key', each: pems },
    { what: 'key', re: KEY },
    { what: 'key', re: NAMED, group: 1 },
    { what: 'email', each: emails },
    { what: 'card', re: /\b\d(?:[ -]?\d){12,18}\b/g, ok: luhnCard, digits: true },
    { what: 'ip', re: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b(?!\.\d)/g, digits: true },
    { what: 'ip', each: ip6 },
    { what: 'phone', re: /(?:\+\d{1,3}[ .-]?(?:\(\d{2,4}\)[ .-]?|\d{2,4}[ .-])|\(\d{2,4}\)[ .-]?|\b\d{2,4}[ .-])\d{3,4}[ .-]\d{2,4}\b(?![.-]\d)|\+\d{8,15}\b/g, ok: phoneOk, digits: true },
];

function luhnCard(v) {
    const d = v.replace(/\D/g, '');
    if (d.length < 13 || d.length > 19 || !/^[2-6]/.test(d) || /^(\d)\1+$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
        let x = d.charCodeAt(d.length - 1 - i) - 48;
        if (i % 2) { x *= 2; if (x > 9) x -= 9; }
        sum += x;
    }
    return sum % 10 === 0;
}
const digitAt = (s, i) => i >= 0 && i < s.length && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57;
const sepAt = (s, i) => i >= 0 && i < s.length && ' .-'.includes(s[i]);
function phoneOk(v, s, start, end) {
    // part of a longer run of digit groups (a card, an account number) is not a phone number
    if (s && ((sepAt(s, start - 1) && digitAt(s, start - 2)) || (sepAt(s, end) && digitAt(s, end + 1)))) return false;
    const d = v.replace(/\D/g, '');
    if (d.length < 8 || d.length > 15) return false;
    return !/^\d{4}[-.]\d{2}[-.]\d{2}$/.test(v.trim());   // a date, not a number to call
}

// Every hit in a string, in order, none overlapping: [{ what, start, end }]. Stops at max hits or when late.
// An earlier pattern wins a place (a key holds digits that look like a phone, a card's digits look like one too).
// A long text is read in 1 MB windows that overlap by 16 KB, so the clock is looked at between them.
const WINDOW = 1024 * 1024, OVERLAP = 16 * 1024;
function hits(text, late, max = 100000) {
    const s = String(text);
    const out = [];
    let lastEnd = 0;
    for (let from = 0; from < s.length && out.length < max; from += WINDOW) {
        if (from && late && late()) break;
        const w = s.slice(from, from + WINDOW + OVERLAP);
        const joined = from > 0 && /\w/.test(s[from - 1]);
        for (const h of windowHits(w, max - out.length)) {
            const start = h[0] + from, end = h[1] + from;
            if (start >= from + WINDOW || start < lastEnd || (joined && h[0] === 0)) continue;
            out.push({ what: h[2], start, end });
            lastEnd = end;
        }
    }
    return out;
}
function windowHits(s, max) {
    if (s.length < 7) return [];
    const digits = /\d/.test(s);
    const lists = [];
    let total = 0;
    for (const p of PATTERNS) {
        const mine = [];
        lists.push(mine);
        if (p.digits && !digits) continue;
        for (const [start, end] of p.each ? p.each(s) : matches(s, p.re, p.group)) {
            if (total >= max) break;
            if (p.ok && !p.ok(s.slice(start, end), s, start, end)) continue;
            if (lists.some((l) => l !== mine && overlaps(l, start, end))) continue;
            mine.push([start, end, p.what]);
            total++;
        }
        if (mine.length > 1) mine.sort((x, y) => x[0] - y[0]);
    }
    return lists.flat().sort((a, b) => a[0] - b[0]);
}
function* matches(s, re, group) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
        if (!m[0].length) { re.lastIndex++; continue; }
        yield group ? m.indices[group] : [m.index, m.index + m[0].length];
    }
}
// IPv6 found from each colon outwards over one run of hex digits and colons: linear on any input.
const hexColon = (c) => (c >= 48 && c <= 58) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const WORD = /[\w.]/;
const IP6 = /^(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?=(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}$)[0-9a-f:]*::[0-9a-f:]*)$/i;
function* ip6(s) {
    for (let at = s.indexOf(':'); at !== -1;) {
        let a = at, b = at;
        while (a > 0 && hexColon(s.charCodeAt(a - 1))) a--;
        while (b < s.length && hexColon(s.charCodeAt(b))) b++;
        const v = s.slice(a, b);
        if (b - a >= 6 && b - a <= 39 && !WORD.test(s[a - 1] || ' ') && !WORD.test(s[b] || ' ') && IP6.test(v)
            && !/:::/.test(v) && v.split('::').length <= 2 && (/[a-f]/i.test(v) || v.split(':').length > 4)) yield [a, b];
        at = s.indexOf(':', b);
    }
}
// E-mail addresses found from each @ outwards, also where the @ is written as %40 (a link), &#64; (HTML) or \\u0040 (JSON):
// linear on any input.
const LOCAL = /[A-Za-z0-9._%+-]/;
const DOMAIN = /[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}\b/y;
const AT = /@|%40|&#0{0,4}64;|&#x0{0,4}40;|&commat;|\\u0040/gi;
function* emails(s) {
    let last = 0, m;
    AT.lastIndex = 0;
    while ((m = AT.exec(s))) {
        const at = m.index, next = at + m[0].length;
        let a = at;
        while (a > Math.max(last, at - 64) && LOCAL.test(s[a - 1])) a--;
        // the letters of an escape (\\n, \\u00e4) belong to the text around the address, not to it
        if (a > 0 && s[a - 1] === '\\') a += /^u[0-9a-f]{4}/i.test(s.slice(a, a + 5)) ? 5 : 1;
        if (a >= at) continue;
        DOMAIN.lastIndex = next;
        const d = DOMAIN.exec(s);
        if (!d) continue;
        last = DOMAIN.lastIndex;
        yield [a, last];
        AT.lastIndex = last;
    }
}
// Sorted, non-overlapping [start, end] pairs: does one overlap [start, end)?
function overlaps(list, start, end) {
    let lo = 0, hi = list.length - 1, best = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid][0] < end) { best = mid; lo = mid + 1; } else hi = mid - 1; }
    return best >= 0 && list[best][1] > start;
}

// A tally: add(what, place) many times, then list() gives the model's findings.
function tally() {
    const by = new Map();
    return {
        add(what, place) {
            let t = by.get(what);
            if (!t) by.set(what, t = { count: 0, places: [] });
            t.count++;
            if (t.places[t.places.length - 1] !== place) t.places.push(place);
        },
        list() {
            return WHAT.filter((w) => by.has(w)).map((w) => {
                const t = by.get(w);
                const lines = t.places.every((p) => typeof p === 'number');
                return { what: w, count: t.count, where: lines ? ranges(t.places) : [...new Set(t.places)].slice(0, 20) };
            });
        },
    };
}
// Line numbers to "L3", "L5-9": at most 20 ranges, the last one closing the rest.
function ranges(nums) {
    const out = [];
    for (const n of nums) {
        const last = out[out.length - 1];
        if (last && n <= last[1] + 1) last[1] = Math.max(last[1], n);
        else out.push([n, n]);
    }
    if (out.length > 20) { out[19][1] = out[out.length - 1][1]; out.length = 20; }
    return out.map(([a, b]) => a === b ? `L${a}` : `L${a}-${b}`);
}

// Findings of a whole text, by line.
function inText(text, late) {
    const t = tally();
    const found = hits(text, late);
    if (!found.length) return [];
    let line = 1, at = 0;
    for (const h of found) {
        for (let i = text.indexOf('\n', at); i !== -1 && i < h.start; i = text.indexOf('\n', i + 1)) { line++; at = i + 1; }
        t.add(h.what, line);
    }
    return t.list();
}

// The covered look of one value: a•••@g•••.com, 203.0.•.•, •••• •••• •••• 4242, +•• ••• ••• ••12, ghp_•••.
function mask(what, v) {
    if (what === 'email') {
        AT.lastIndex = 0;
        const at = AT.exec(v);
        const [local, domain] = [v.slice(0, at.index), v.slice(at.index + at[0].length)];
        const tld = domain.slice(domain.lastIndexOf('.'));
        return `${local[0]}•••@${domain[0]}•••${tld}`;
    }
    if (what === 'ip') return v.includes('.') ? v.split('.').map((p, i) => i < 2 ? p : '•').join('.') : `${v.split(':')[0]}:•••`;
    if (what === 'card' || what === 'phone') {
        const keep = what === 'card' ? 4 : 2;
        let digits = v.replace(/\D/g, '').length;
        return v.replace(/\d/g, (d) => (digits-- > keep ? '•' : d));
    }
    const pem = /^(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)$/.exec(v);
    if (pem) return `${pem[1]}\n•••\n${pem[2]}`;
    const prefix = /^(AKIA|gh[pousr]_|github_pat_|glpat-|sk-(?:proj-|ant-)?|[rs]k_live_|xox[abprs]-|AIza|npm_|eyJ)/i.exec(v);
    return `${prefix ? prefix[1] : ''}•••`;
}

// The text with its hits covered, and how many of each.
function coverText(text, whats, late) {
    const want = new Set(whats && whats.length ? whats : WHAT);
    const found = hits(text, late, Infinity).filter((h) => want.has(h.what));
    const counts = {};
    let out = '', at = 0;
    for (const h of found) {
        out += text.slice(at, h.start) + mask(h.what, text.slice(h.start, h.end));
        at = h.end;
        counts[h.what] = (counts[h.what] || 0) + 1;
    }
    return { text: out + text.slice(at), covered: WHAT.filter((w) => counts[w]).map((w) => ({ what: w, count: counts[w] })) };
}

module.exports = { WHAT, hits, tally, inText, mask, coverText, luhnCard };
