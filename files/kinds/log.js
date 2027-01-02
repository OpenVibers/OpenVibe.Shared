'use strict';
// Logs: lines that start with a time or name a level. The levels are counted.
const { num, size, clip } = require('../util');
const { body } = require('./text');

const STAMP = /^\s*[[(]?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\d{2}\/\w{3}\/\d{4}:\d{2}|[A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2}|\d{2}:\d{2}:\d{2}[.,]\d{3}|\d{10,13}\b)/;
const LEVEL = /\b(FATAL|CRIT(?:ICAL)?|ERROR|ERR|WARN(?:ING)?|INFO|NOTICE|DEBUG|TRACE)\b|\blevel=(fatal|error|warn(?:ing)?|info|debug)\b/;
const GROUP = { FATAL: 'error', CRIT: 'error', CRITICAL: 'error', ERROR: 'error', ERR: 'error', WARN: 'warn', WARNING: 'warn', INFO: 'info', NOTICE: 'info' };

function sample(t) { return t.slice(0, 16384).split('\n').filter((l) => l.trim()).slice(0, 60); }

module.exports = {
    kind: 'log',
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        const s = sample(h);
        if (!s.length) return 0;
        const hits = s.filter((l) => STAMP.test(l) || LEVEL.test(l)).length / s.length;
        if (p.ext === 'log') return Math.max(0.6, hits > 0.5 ? 0.8 : 0.6);
        return hits >= 0.6 && s.length >= 3 ? 0.7 : 0;
    },
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const levels = { error: 0, warn: 0, info: 0 };
        const re = new RegExp(LEVEL.source, 'g');
        let at = 0, n = 0;
        while (at < t.length) {
            const nl = t.indexOf('\n', at);
            const line = t.slice(at, nl < 0 ? t.length : Math.min(nl, at + 400));
            re.lastIndex = 0;
            const m = re.exec(line);
            const g = m && GROUP[(m[1] || m[2]).toUpperCase()];
            if (g) levels[g]++;
            if (nl < 0) break;
            at = nl + 1;
            if ((++n & 4095) === 0 && ctx.late()) break;
        }
        const b = body(t, 'log', ctx);
        b.code.levels = levels;
        return { kind: 'log', mime: 'text/plain', code: b.code, cut: b.cut,
            facts: [{ label: 'Lines', value: num(b.lineCount) }, { label: 'Errors', value: num(levels.error) }, { label: 'Warnings', value: num(levels.warn) }, { label: 'Size', value: size(p.size) }],
            text: clip(t, ctx.limits.text) };
    },
};
