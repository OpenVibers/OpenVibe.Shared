'use strict';
// Audio: MP3, AAC, M4A, Ogg, Opus, WAV, FLAC, AIFF, MIDI, from their first bytes.
const { av, part } = require('./media');
module.exports = { kind: 'audio', sniff: (p) => (av(p.bytes)?.kind === 'audio' ? 1 : 0), read: (p) => part(p, 'audio') };
