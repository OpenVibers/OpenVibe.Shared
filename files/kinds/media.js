'use strict';
// What image, video and audio files say about themselves in their first bytes: format, size, length, and whether
// a browser plays them. Shared by the three kinds; nothing is decoded and no address is looked up.
const { num, size } = require('../util');

// MP4 and its family: boxes, walked with their sizes checked.
function* boxes(b, from, to) {
    let at = from;
    while (at + 8 <= to) {
        let len = b.readUInt32BE(at);
        const type = b.toString('latin1', at + 4, at + 8);
        let head = 8;
        if (len === 1 && at + 16 <= to) { len = Number(b.readBigUInt64BE(at + 8)); head = 16; } else if (len === 0) len = to - at;
        if (len < head || at + len > to) { yield { type, start: at + head, end: to }; return; }
        yield { type, start: at + head, end: at + len };
        at += len;
    }
}
function mp4(b) {
    const out = { seconds: null, width: null, height: null, video: false, audio: false };
    for (const top of boxes(b, 0, b.length)) {
        if (top.type !== 'moov') continue;
        for (const x of boxes(b, top.start, top.end)) {
            if (x.type === 'mvhd' && x.end - x.start >= 32) {
                const v1 = b[x.start] === 1;
                const scale = b.readUInt32BE(x.start + (v1 ? 20 : 12));
                const dur = v1 ? Number(b.readBigUInt64BE(x.start + 24)) : b.readUInt32BE(x.start + 16);
                if (scale) out.seconds = Math.round(dur / scale * 1000) / 1000;
            }
            if (x.type === 'trak') for (const t of boxes(b, x.start, x.end)) {
                if (t.type === 'tkhd' && t.end - t.start >= 84) {
                    const v1 = b[t.start] === 1;
                    const w = b.readUInt32BE(t.start + (v1 ? 88 : 76)) / 65536, h = b.readUInt32BE(t.start + (v1 ? 92 : 80)) / 65536;
                    if (w && h && !out.width) { out.width = Math.round(w); out.height = Math.round(h); }
                }
                if (t.type === 'mdia') for (const m of boxes(b, t.start, t.end)) if (m.type === 'hdlr' && m.end - m.start >= 12) {
                    const h = b.toString('latin1', m.start + 8, m.start + 12);
                    if (h === 'vide') out.video = true;
                    if (h === 'soun') out.audio = true;
                }
            }
        }
    }
    return out;
}
const brand = (b) => (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp' ? b.toString('latin1', 8, 12).trim() : null);
function riff(b, form) { return b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === form; }
function wav(b) {
    let at = 12, rate = 0, data = 0;
    while (at + 8 <= b.length) {
        const id = b.toString('latin1', at, at + 4), len = b.readUInt32LE(at + 4);
        if (id === 'fmt ' && at + 16 <= b.length) rate = b.readUInt32LE(at + 16);
        if (id === 'data') { data = len; break; }
        at += 8 + len + (len & 1);
    }
    return rate && data ? Math.round(data / rate * 1000) / 1000 : null;
}
function flac(b) {
    if (b.length < 42) return null;
    const rate = (b[18] << 12) | (b[19] << 4) | (b[20] >> 4);
    const samples = (b[21] & 0x0f) * 2 ** 32 + b.readUInt32BE(22);
    return rate && samples ? Math.round(samples / rate * 1000) / 1000 : null;
}
function ebml(b) {
    const head = b.toString('latin1', 0, 64);
    return head.includes('webm') ? 'webm' : 'matroska';
}
// MPEG audio without an ID3 tag: a valid frame header, and another one where the first frame ends.
const RATES = [[11025, 12000, 8000], null, [22050, 24000, 16000], [44100, 48000, 32000]];
const KBPS = { 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 0: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
function frame(b, at) {
    if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return 0;
    const version = (b[at + 1] >> 3) & 3, layer = (b[at + 1] >> 1) & 3, rate = (b[at + 2] >> 2) & 3, bits = b[at + 2] >> 4;
    if (version === 1 || layer !== 1 || rate === 3 || bits === 0 || bits === 15) return 0;
    const kbps = (version === 3 ? KBPS[3] : KBPS[0])[bits];
    return Math.floor((version === 3 ? 144 : 72) * kbps * 1000 / RATES[version][rate]) + ((b[at + 2] >> 1) & 1);
}
function mp3Frames(b) { const n = frame(b, 0); return n > 0 && (frame(b, n) > 0 || b.length < n + 4); }
const adtsNext = (b) => { const len = ((b[3] & 3) << 11) | (b[4] << 3) | (b[5] >> 5); return len > 7 && (len + 2 > b.length || (b[len] === 0xff && (b[len + 1] & 0xf6) === 0xf0)); };
function clock(s) {
    if (s === null || s === undefined) return null;
    const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

// { kind: 'video'|'audio', format, mime, playable, seconds, width, height } or null.
function av(b) {
    const br = brand(b);
    if (br) {
        if (/^(avif|avis|heic|heix|heim|heis|mif1|msf1)$/.test(br)) return null;
        const m = mp4(b);
        const audioOnly = /^M4[AB]/.test(br) || (m.audio && !m.video);
        const qt = br === 'qt';
        return { kind: audioOnly ? 'audio' : 'video', format: qt ? 'QuickTime' : audioOnly ? 'M4A' : br.startsWith('3g') ? '3GP' : 'MP4', mime: qt ? 'video/quicktime' : audioOnly ? 'audio/mp4' : 'video/mp4', playable: !qt && !br.startsWith('3g'), ...m };
    }
    if (b.length >= 4 && b.readUInt32BE(0) === 0x1a45dfa3) { const w = ebml(b) === 'webm'; return { kind: 'video', format: w ? 'WebM' : 'Matroska', mime: w ? 'video/webm' : 'video/x-matroska', playable: w }; }
    if (riff(b, 'AVI ')) return { kind: 'video', format: 'AVI', mime: 'video/x-msvideo', playable: false };
    if (b.length >= 3 && b.toString('latin1', 0, 3) === 'FLV') return { kind: 'video', format: 'Flash video', mime: 'video/x-flv', playable: false };
    if (b.length >= 16 && b.readUInt32BE(0) === 0x3026b275) return { kind: 'video', format: 'Windows Media', mime: 'video/x-ms-asf', playable: false };
    if (b.length >= 4 && b.toString('latin1', 0, 4) === 'OggS') {
        const h = b.toString('latin1', 0, 200);
        if (h.includes('theora')) return { kind: 'video', format: 'Ogg video', mime: 'video/ogg', playable: true };
        return { kind: 'audio', format: h.includes('OpusHead') ? 'Opus' : 'Ogg Vorbis', mime: h.includes('OpusHead') ? 'audio/opus' : 'audio/ogg', playable: true };
    }
    if (riff(b, 'WAVE')) return { kind: 'audio', format: 'WAV', mime: 'audio/wav', playable: true, seconds: wav(b) };
    if (b.length >= 4 && b.toString('latin1', 0, 4) === 'fLaC') return { kind: 'audio', format: 'FLAC', mime: 'audio/flac', playable: true, seconds: flac(b) };
    if (b.length >= 3 && b.toString('latin1', 0, 3) === 'ID3') return { kind: 'audio', format: 'MP3', mime: 'audio/mpeg', playable: true };
    if (b.length >= 7 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0 && ((b[2] >> 2) & 0x0f) < 13 && adtsNext(b)) return { kind: 'audio', format: 'AAC', mime: 'audio/aac', playable: true };
    if (mp3Frames(b)) return { kind: 'audio', format: 'MP3', mime: 'audio/mpeg', playable: true };
    if (b.length >= 12 && b.toString('latin1', 0, 4) === 'FORM' && /^AIF[FC]$/.test(b.toString('latin1', 8, 12))) return { kind: 'audio', format: 'AIFF', mime: 'audio/aiff', playable: false };
    if (b.length >= 4 && b.toString('latin1', 0, 4) === 'MThd') return { kind: 'audio', format: 'MIDI', mime: 'audio/midi', playable: false };
    return null;
}
function part(p, kind) {
    const a = av(p.bytes);
    if (!a || a.kind !== kind) return null;
    const media = { url: null, poster: null, width: a.width || null, height: a.height || null, seconds: a.seconds || null, playable: a.playable };
    const words = [a.format, a.seconds ? clock(a.seconds) : null, a.width ? `${a.width} × ${a.height}` : null].filter(Boolean).join(', ');
    return { kind, mime: a.mime, media,
        facts: [{ label: 'Format', value: a.format }, a.seconds ? { label: 'Length', value: clock(a.seconds) } : null, a.width ? { label: 'Size', value: `${num(a.width)} × ${num(a.height)}` } : null,
            { label: 'File', value: size(p.size) }, a.playable ? null : { label: 'Plays', value: 'After download' }].filter(Boolean),
        text: `${kind === 'video' ? 'Video' : 'Audio'}: ${words}.`,
        problem: a.playable ? null : `Browsers do not play ${a.format} files; download it to play it.` };
}

module.exports = { av, part, brand, clock };
