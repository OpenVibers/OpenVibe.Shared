'use strict';
// Anything else: its size, and what it is when its first bytes say so. Never opened or run.
const { size } = require('../util');

const KNOWN = [
    ['MZ', 'Windows program', 'application/vnd.microsoft.portable-executable'], ['\x7fELF', 'Linux program', 'application/x-elf'],
    ['\xcf\xfa\xed\xfe', 'Mac program', 'application/x-mach-binary'], ['\0asm', 'WebAssembly', 'application/wasm'],
    ['SQLite format 3\0', 'SQLite database', 'application/vnd.sqlite3'], ['\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 'Office file (old format)', 'application/x-ole-storage'],
    ['7z\xbc\xaf\x27\x1c', '7-Zip archive', 'application/x-7z-compressed'], ['Rar!\x1a\x07', 'RAR archive', 'application/vnd.rar'],
    ['BZh', 'Bzip2', 'application/x-bzip2'], ['\xfd7zXZ\0', 'XZ', 'application/x-xz'], ['\x28\xb5\x2f\xfd', 'Zstandard', 'application/zstd'],
];

module.exports = {
    kind: 'binary',
    sniff: () => 0.01,
    read(p) {
        const k = KNOWN.find(([sig]) => p.starts(sig));
        const locked = k && k[1].startsWith('Office') && p.bytes.includes(Buffer.from('EncryptionInfo', 'utf16le'));
        return { kind: 'binary', mime: k ? k[2] : (p.mime || 'application/octet-stream'),
            facts: [k ? { label: 'Type', value: k[1] } : null, { label: 'Size', value: size(p.size) }].filter(Boolean),
            text: `${k ? k[1] : 'File'}, ${size(p.size)}.`,
            problem: locked ? 'This file is locked with a password.' : 'What is inside this file cannot be shown.' };
    },
};
