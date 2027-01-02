'use strict';
// Subtitles: SRT and WebVTT cues, each with its start time.
const { num, clip } = require('../util');

const TIME = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})/;
const at = (h, m, s, ms) => `${String(Number(h || 0)).padStart(2, '0')}:${m}:${s}.${ms}`;

module.exports = {
    kind: 'subtitles',
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        if (/^\ufeff?WEBVTT(?:[ \t].*)?$/m.test(h.split('\n')[0])) return 0.95;
        if (/^\ufeff?\s*\d+\s*\r?\n\d{2}:\d{2}:\d{2},\d{3}\s*-->/.test(h)) return 0.9;
        return ['srt', 'vtt'].includes(p.ext) && TIME.test(h) ? 0.8 : 0;
    },
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const lines = [];
        let total = 0, last = null;
        for (const block of t.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
            const rows = block.split('\n');
            const i = rows.findIndex((r) => TIME.test(r));
            if (i < 0) continue;
            const m = TIME.exec(rows[i]);
            const text = rows.slice(i + 1).join('\n').replace(/<[^<>\n]{0,200}>/g, '').trim();
            total++;
            last = at(m[5], m[6], m[7], m[8]);
            if (lines.length < 1000) lines.push({ at: at(m[1], m[2], m[3], m[4]), text: clip(text, 500) });
            if ((total & 1023) === 0 && ctx.late()) break;
        }
        const vtt = /^\ufeff?WEBVTT/.test(t);
        return { kind: 'subtitles', mime: vtt ? 'text/vtt' : 'application/x-subrip', subtitles: { lines },
            cut: total > lines.length ? { shown: lines.length, total, of: 'lines' } : null,
            facts: [{ label: 'Lines', value: num(total) }, last ? { label: 'Until', value: last.replace(/\.\d+$/, '') } : null, { label: 'Format', value: vtt ? 'WebVTT' : 'SRT' }].filter(Boolean),
            text: clip(lines.map((l) => l.text).join('\n'), ctx.limits.text) };
    },
};
