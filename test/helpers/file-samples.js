'use strict';
// One small file of every kind the reader knows, made here from bytes (no binary fixtures in git), and a zip
// writer for the XLSX and archive tests. test/files-read.test.js and test/files-fixtures.test.js use them.
const zlib = require('zlib');

function zipOf(files, opts = {}) {
    const locals = [], central = [];
    let offset = 0;
    for (const f of files) {
        const name = Buffer.from(f.name, 'utf8');
        const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
        const packed = f.packed || (f.store ? raw : zlib.deflateRawSync(raw, { level: 0 }));   // level 0: the same bytes in every Node, so a fixture's size never moves
        const method = f.store ? 0 : 8;
        const size = f.size === undefined ? raw.length : f.size;
        const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
        const flags = 0x800 | (f.locked ? 1 : 0);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc >>> 0, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(size >>> 0, 22); local.writeUInt16LE(name.length, 26);
        locals.push(local, name, packed);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(flags, 8); c.writeUInt16LE(method, 10);
        c.writeUInt32LE(crc >>> 0, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(size >>> 0, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
        central.push(c, name);
        offset += 30 + name.length + packed.length;
    }
    const cd = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Math.min(files.length, 0xffff), 8); end.writeUInt16LE(opts.total === undefined ? files.length : opts.total, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cd, end]);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// sheets: [{ name, rows: [[cell…]] }]; a cell is a string (shared), a number, or { v, s } with a style index.
function xlsxOf(sheets, opts = {}) {
    const strings = [];
    const si = (s) => { let i = strings.indexOf(s); if (i < 0) { i = strings.length; strings.push(s); } return i; };
    const col = (i) => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
    const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
        const ref = `${col(ci)}${ri + 1}`;
        if (c === null || c === undefined) return '';
        if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
        if (typeof c === 'object' && c.f) return `<c r="${ref}"${c.s ? ` s="${c.s}"` : ''}><f>${esc(c.f)}</f><v>${c.v}</v></c>`;
        if (typeof c === 'object') return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
        return `<c r="${ref}" t="s"><v>${si(c)}</v></c>`;
    }).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const files = [
        { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
        { name: 'xl/workbook.xml', data: `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
        { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>` },
        { name: 'xl/styles.xml', data: '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/><xf numFmtId="164"/></cellXfs></styleSheet>' },
    ];
    sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: opts.sheetData && opts.sheetData[i] ? opts.sheetData[i] : sheetXml(s.rows), packed: opts.packed && opts.packed[i], size: opts.sizes && opts.sizes[i] }));
    files.push({ name: 'xl/sharedStrings.xml', data: `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>` });
    return zipOf(files);
}

function be32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }
function box(type, ...parts) { const body = Buffer.concat(parts); return Buffer.concat([be32(8 + body.length), Buffer.from(type, 'latin1'), body]); }
function mp4() {
    const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(83500, 16);
    const tkhd = Buffer.alloc(84); tkhd.writeUInt32BE(1280 * 65536, 76); tkhd.writeUInt32BE(720 * 65536, 80);
    const hdlr = Buffer.alloc(24); hdlr.write('vide', 8, 'latin1');
    return Buffer.concat([box('ftyp', Buffer.from('isom\0\0\x02\0isomiso2avc1mp41', 'latin1')), box('moov', box('mvhd', mvhd), box('trak', box('tkhd', tkhd), box('mdia', box('hdlr', hdlr))))]);
}
function wav(seconds = 2) {
    const rate = 8000, data = Buffer.alloc(rate * seconds, 128);
    const h = Buffer.alloc(44);
    h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8, 'latin1'); h.write('fmt ', 12, 'latin1'); h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34);
    h.write('data', 36, 'latin1'); h.writeUInt32LE(data.length, 40);
    return Buffer.concat([h, data]);
}
function png(w, h) {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
    const chunk = (type, body) => Buffer.concat([be32(body.length), Buffer.from(type, 'latin1'), body, be32(0)]);
    return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', ihdr), chunk('IEND', Buffer.alloc(0))]);
}
function ttf(name) {
    const nameStr = Buffer.from(name, 'utf16le').swap16();
    const nameTable = Buffer.alloc(6 + 12);
    nameTable.writeUInt16BE(0, 0); nameTable.writeUInt16BE(1, 2); nameTable.writeUInt16BE(18, 4);
    nameTable.writeUInt16BE(3, 6); nameTable.writeUInt16BE(1, 8); nameTable.writeUInt16BE(0x409, 10); nameTable.writeUInt16BE(4, 12); nameTable.writeUInt16BE(nameStr.length, 14); nameTable.writeUInt16BE(0, 16);
    const maxp = Buffer.alloc(6); maxp.writeUInt32BE(0x00005000, 0); maxp.writeUInt16BE(321, 4);
    const tables = [['cmap', Buffer.alloc(4)], ['head', Buffer.alloc(54)], ['maxp', maxp], ['name', Buffer.concat([nameTable, nameStr])]];
    const dir = Buffer.alloc(12 + tables.length * 16);
    dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(tables.length, 4);
    let off = dir.length;
    const bodies = [];
    tables.forEach(([tag, body], i) => { dir.write(tag, 12 + i * 16, 'latin1'); dir.writeUInt32BE(off, 12 + i * 16 + 8); dir.writeUInt32BE(body.length, 12 + i * 16 + 12); bodies.push(body); off += body.length; });
    return Buffer.concat([dir, ...bodies]);
}
function stl(triangles) {
    const b = Buffer.alloc(84 + triangles * 50);
    b.write('openvibe sample', 0, 'latin1'); b.writeUInt32LE(triangles, 80);
    return b;
}

const SAMPLES = {
    table: () => ({ name: 'signups.csv', bytes: Buffer.from('name,email,plan,amount,joined\nAnn Lee,ann@example.com,pro,12.50,2027-01-02\nBo Kim,bo@example.org,free,0,2027-01-03\nCy Ray,,pro,12.50,2027-01-05\nDee Fox,dee@example.net,team,40,2027-01-09\n') }),
    tree: () => ({ name: 'settings.json', bytes: Buffer.from(JSON.stringify({ site: 'OpenVibe.Blog', theme: { mode: 'dark', accent: 210 }, owners: [{ name: 'Ann', contact: 'ann@example.com' }, { name: 'Bo' }], beta: true }, null, 2)) }),
    markdown: () => ({ name: 'guide.md', bytes: Buffer.from('# Start here\n\nA short guide to the **files** on OpenVibe.\n\n## Drop a file\n\n- It reads what is inside.\n- It shows the useful part.\n\n## Cite one row\n\nWrite `[[file:med_1#R12|row twelve]]`.\n') }),
    code: () => ({ name: 'hello.py', bytes: Buffer.from('#!/usr/bin/env python3\n"""Say hello."""\n\ndef hello(name):\n    return f"Hello, {name}!"\n\nif __name__ == "__main__":\n    print(hello("OpenVibe"))\n') }),
    log: () => ({ name: 'server.log', bytes: Buffer.from('2027-01-02T10:00:00Z INFO started on port 8080\n2027-01-02T10:00:04Z WARN slow answer from db (812 ms)\n2027-01-02T10:00:09Z ERROR request failed from 203.0.113.7\n2027-01-02T10:00:10Z INFO retry ok\n') }),
    text: () => ({ name: 'notes.txt', bytes: Buffer.from('Things to bring\n\nA charger, the blue notebook and two pens.\nCall the venue before noon.\n') }),
    diff: () => ({ name: 'fix.diff', bytes: Buffer.from('diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -1,3 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n module.exports = { a, b };\n') }),
    archive: () => ({ name: 'site.zip', bytes: zipOf([{ name: 'index.html', data: '<h1>Hi</h1>' }, { name: 'css/site.css', data: 'body{margin:0}' }, { name: 'img/', data: '', store: true }]) }),
    notebook: () => ({ name: 'analysis.ipynb', bytes: Buffer.from(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { language: 'python', name: 'python3' } }, cells: [
        { cell_type: 'markdown', source: ['# Sign-ups\n', 'Counted by day.'] },
        { cell_type: 'code', source: ['rows = 4\n', 'print(rows)'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['4\n'] }] },
    ] })) }),
    subtitles: () => ({ name: 'talk.srt', bytes: Buffer.from('1\n00:00:01,000 --> 00:00:03,500\nHello and welcome.\n\n2\n00:00:04,000 --> 00:00:06,000\n<i>Today: files.</i>\n') }),
    calendar: () => ({ name: 'meetups.ics', bytes: Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Meetups\r\nBEGIN:VEVENT\r\nDTSTART:20270115T180000Z\r\nDTEND:20270115T200000Z\r\nSUMMARY:Files night\r\nLOCATION:Room 2\\, upstairs\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270201\r\nSUMMARY:Open day\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n') }),
    geo: () => ({ name: 'stops.geojson', bytes: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [
        { type: 'Feature', properties: { name: 'North' }, geometry: { type: 'Point', coordinates: [13.4, 52.52] } },
        { type: 'Feature', properties: { name: 'Line' }, geometry: { type: 'LineString', coordinates: [[13.3, 52.5], [13.5, 52.6]] } },
    ] })) }),
    pdf: () => ({ name: 'report.pdf', bytes: Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n4 0 obj << /Type /Page /Parent 2 0 R >> endobj\n5 0 obj << /Title (Incident report \\(January\\)) >> endobj\ntrailer << /Root 1 0 R /Info 5 0 R >>\n%%EOF\n', 'latin1') }),
    image: () => ({ name: 'shot.png', bytes: png(800, 600) }),
    video: () => ({ name: 'clip.mp4', bytes: mp4() }),
    audio: () => ({ name: 'beep.wav', bytes: wav(2) }),
    font: () => ({ name: 'face.ttf', bytes: ttf('OpenVibe Sample') }),
    model3d: () => ({ name: 'cube.stl', bytes: stl(12) }),
    binary: () => ({ name: 'blob.bin', bytes: Buffer.from([0x00, 0x9f, 0x13, 0x07, 0xfe, 0x00, 0x01, 0x42, 0x88, 0x00, 0x7f, 0x00]) }),
};

module.exports = { SAMPLES, zipOf, xlsxOf };
