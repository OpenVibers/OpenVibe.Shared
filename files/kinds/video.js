'use strict';
// Video: MP4, WebM, QuickTime, Matroska, AVI and others, from their first bytes.
const { av, part } = require('./media');
module.exports = { kind: 'video', sniff: (p) => (av(p.bytes)?.kind === 'video' ? 1 : 0), read: (p) => part(p, 'video') };
