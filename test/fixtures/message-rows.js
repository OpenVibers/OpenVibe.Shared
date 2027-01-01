'use strict';
// Thirty invented chat lines of every kind a room shows (no real person): long names, right-to-left words, links, code,
// emotes, an anon, a relayed line from each platform (and one from a platform no longer listed), ranks, replies, cards, edits, deleted and covered words, and
// hostile markup in every field. test/message-row.test.js and test/message-row-chrome.test.js draw them.
const EVIL = '<img src=x onerror=alert(1)>"\'><script>alert(2)</script>';
const at = (n) => `2026-12-30 18:${String(n).padStart(2, '0')}:00`;
const SUBJECT = 'usr_01JF0000000000000000000000';
const emotes = [
    { code: 'ovVibeHi', url: 'https://openvibe.media/o/med_01JF00000000000000000000E1', title: 'Hi' },
    { code: 'Kappa', url: '/api/emotes/img/kappa.png', title: 'Kappa' },
    { code: 'Bad', url: 'javascript:alert(1)', title: 'never drawn' },
    { code: 'Evil', url: 'https://x.test/" onerror="alert(1)', title: 'never drawn' },
];
const messages = [
    { id: 1, username: 'maple', subject: SUBJECT, created_at: at(1), message: 'Good evening, everyone' },
    { id: 2, username: 'averyveryverylongname_24', display_name: 'A Very Very Long Display Name That Goes On And On Past Any Phone Width', user_id: 7, role: 'constructor', source_platform: 'toString', created_at: at(2), message: 'Long name, short words' },
    { id: 3, username: 'noor', user_id: 8, created_at: at(3), message: 'مرحبا بالجميع، كيف حالكم الليلة؟' },
    { id: 4, display_name: 'שלום עליכם', username: 'shalom', user_id: 9, created_at: at(4), message: 'mixed עברית and English 123' },
    { id: 5, username: 'linker', user_id: 10, created_at: at(5), message: 'look https://openvibe.today/news?a=1&b=2 and http://example.test/path' },
    { id: 6, username: 'coder', user_id: 11, created_at: at(6), message: '`const a = b < c && d > e;` and ```<div class="x">``` stays words' },
    { id: 7, username: 'emoter', user_id: 12, created_at: at(7), message: 'ovVibeHi hello Kappa Kappa notKappa Bad Evil' },
    { id: 8, anon_id: 'anon-4821', created_at: at(8), message: 'just passing by' },
    { id: 9, username: '[Twitch] streamfan', source_platform: 'twitch', created_at: at(9), message: 'hi from Twitch' },
    { id: 10, username: 'kickfan', display_name: 'kickfan', source_platform: 'kick', created_at: at(10), message: 'hi from Kick' },
    { id: 11, username: '[YouTube] tuber', source_platform: 'yt', created_at: at(11), message: 'hi from YouTube' },
    { id: 12, username: 'tiktoker', source_platform: 'tiktok', created_at: at(12), message: 'hi from TikTok' },
    { id: 13, username: 'xposter', source_platform: 'x', created_at: at(13), message: 'hi from X' },
    { id: 14, username: 'fbfriend', source_platform: 'facebook', created_at: at(14), message: 'hi from Facebook' },
    { id: 15, username: 'discordian', source_platform: 'discord', created_at: at(15), message: 'hi from Discord' },
    { id: 16, username: '[RS] oldfan', source_platform: 'rs', created_at: at(16), message: 'hi from an older service' },
    { id: 17, username: 'boss', user_id: 1, role: 'admin', profile_color: '#e11d48', created_at: at(17), message: 'Staff here' },
    { id: 18, username: 'keeper', user_id: 2, user_role: 'global_mod', profile_color: '#22c55e', created_at: at(18), message: 'Mod here' },
    { id: 19, username: 'answerer', user_id: 13, created_at: at(19), message: 'yes, I agree', reply_to: { id: 1, username: 'maple', message: 'Good evening, everyone' } },
    { id: 20, username: 'late', user_id: 14, created_at: at(20), message: 'too late', reply_to: { id: 99, username: 'gone', removed: true } },
    { id: 21, username: 'sharer', user_id: 15, created_at: at(21), message: 'read this https://openvibe.today/a', embeds: [{ url: 'https://openvibe.today/a', title: 'A story on OpenVibe.Today', description: 'What happened', site_name: 'OpenVibe.Today' }] },
    { id: 22, username: 'fixer', user_id: 16, created_at: at(22), message: 'edited words', edited_at: '2026-12-30 18:23:00' },
    { id: 23, username: 'oops', user_id: 17, created_at: at(23), message: 'this was removed', is_deleted: 1 },
    { id: 24, username: 'private', user_id: 18, created_at: at(24), message: 'my address is ██████ and my name ██████, ok' },
    { id: 25, username: 'evil', display_name: EVIL, user_id: 19, profile_color: 'red;background:url(x)', role: EVIL, created_at: at(25), message: EVIL },
    { id: EVIL, username: EVIL, source_platform: EVIL, anon_id: EVIL, created_at: EVIL, message: `https://openvibe.today/${EVIL}`, reply_to: { username: EVIL, message: EVIL } },
    { id: 27, username: 'evilcard', user_id: 20, created_at: at(27), message: 'card', embeds: [{ url: 'javascript:alert(1)', title: EVIL }, { url: 'https://openvibe.today/b', title: EVIL, description: EVIL, image: 'https://x.test/a.png' }] },
    { id: 28, username: 'mentioner', user_id: 21, created_at: at(28), message: 'hey @maple and @nobody', mentions: [{ username: 'maple', subject_id: SUBJECT }] },
    { id: 29, username: 'emoji', user_id: 22, created_at: at(29), message: '🎉🎉 happy new year 🎆' },
    { id: 30, username: 'spaces', user_id: 23, timestamp: '2026-12-30T18:30:00Z', message: 'two  spaces\nand a new line' },
];
module.exports = { messages, emotes, EVIL };
