'use strict';
// Calendars (ICS): events with their start, end, title and place. Reminders and attachments are not followed.
const { num, clip } = require('../util');

function iso(v) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(v || '').trim());
    if (!m) return null;
    return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] || ''}` : `${m[1]}-${m[2]}-${m[3]}`;
}
const unescape = (s) => s.replace(/\\([\\;,nN])/g, (x, c) => (c === 'n' || c === 'N' ? '\n' : c));

module.exports = {
    kind: 'calendar',
    sniff: (p) => { const h = p.textHead(); return h !== null && /^\ufeff?\s*BEGIN:VCALENDAR/i.test(h) ? 0.95 : 0; },
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const lines = t.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
        const events = [];
        let ev = null, total = 0, name = null, n = 0;
        for (const line of lines) {
            if ((++n & 4095) === 0 && ctx.late()) break;
            const c = line.indexOf(':');
            if (c < 0) continue;
            const key = line.slice(0, c).split(';')[0].toUpperCase(), val = line.slice(c + 1);
            if (key === 'BEGIN' && val.trim().toUpperCase() === 'VEVENT') ev = { at: null, end: null, title: null, place: null };
            else if (key === 'END' && val.trim().toUpperCase() === 'VEVENT' && ev) { total++; if (events.length < 500) events.push(ev); ev = null; }
            else if (ev && key === 'DTSTART') ev.at = iso(val);
            else if (ev && key === 'DTEND') ev.end = iso(val);
            else if (ev && key === 'SUMMARY') ev.title = clip(unescape(val), 300);
            else if (ev && key === 'LOCATION') ev.place = clip(unescape(val), 300);
            else if (!ev && key === 'X-WR-CALNAME') name = clip(unescape(val), 200);
        }
        events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
        const first = events[0] && events[0].at, last = events.length ? events[events.length - 1].at : null;
        return { kind: 'calendar', mime: 'text/calendar', title: name, calendar: { events },
            cut: total > events.length ? { shown: events.length, total, of: 'entries' } : null,
            facts: [{ label: 'Events', value: num(total) }, first ? { label: 'First', value: first.slice(0, 10) } : null, last ? { label: 'Last', value: last.slice(0, 10) } : null].filter(Boolean),
            text: clip(`Calendar${name ? ` ${name}` : ''}: ${num(total)} events.\n${events.slice(0, 100).map((e) => `${e.at || ''} ${e.title || ''}${e.place ? ` (${e.place})` : ''}`).join('\n')}`, ctx.limits.text) };
    },
};
