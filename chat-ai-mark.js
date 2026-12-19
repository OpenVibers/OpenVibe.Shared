'use strict';
/* One AI viewer mark and Global room presentation contract, for Chat's authorized message DTOs.
 * This does not grant access to a room or infer a message's origin from anything a chatter typed. */

function isMessage(message) {
    return !!message && (message.source_platform === 'ai' || message.is_ai === true);
}

function html(message) {
    return isMessage(message)
        ? '<span class="chat-ai-badge" title="AI viewer message" role="img" aria-label="AI viewer message">AI</span>'
        : '';
}

const HANDLE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const SUBJECT = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
const supplied = (value) => value != null && value !== '' && value !== 0 && value !== '0';

function positiveId(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d{0,15}$/.test(value))) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

function classifyGlobalRoomOrigin(message) {
    if (!message || message.room_id || message.roomId) return null;
    const owner = positiveId(message.channel_user_id);
    const stream = positiveId(message.stream_id);
    const source = positiveId(message.source_stream_id);
    if ((supplied(message.channel_user_id) && !owner) || (supplied(message.stream_id) && !stream)
        || (supplied(message.source_stream_id) && !source) || (stream && source && stream !== source)) return null;
    if (message.is_global === true || message.is_global === 1) {
        // Ordinary Global WebSocket rows can carry its existing voice-call display tag, but
        // a room owner, channel projection or stream contradicts a standalone Global origin.
        const roomHint = [message.stream_channel, message.source_channel, message.stream_channel_subject].some(supplied);
        return !owner && !stream && !source && !roomHint && !isMessage(message) ? { kind: 'global' } : null;
    }
    if (message.is_global !== false && message.is_global !== 0) return null;
    if ((!owner && !stream && !source) || message.voice_channel_id || message.voiceChannelId) return null;

    // Chat projects the broadcaster's handle and subject from its channel, not from the sender.
    const handle = message.stream_channel;
    const subject = typeof message.stream_channel_subject === 'string' && SUBJECT.test(message.stream_channel_subject)
        ? message.stream_channel_subject : null;
    if (typeof handle !== 'string' || !HANDLE.test(handle)
        || (message.source_channel && (typeof message.source_channel !== 'string' || message.source_channel.toLowerCase() !== handle.toLowerCase()))
        || (!owner && !subject) || /^stream-\d+$/i.test(handle)) return null;
    const label = (typeof message.stream_channel_name === 'string' && message.stream_channel_name.trim().slice(0, 80)) || handle;
    return { kind: 'room', owner, subject, handle, label };
}

function canGroupRoomMessages(a, b) {
    if (!a || !b || a.kind !== 'room' || b.kind !== 'room') return false;
    if ((a.owner && b.owner && a.owner !== b.owner) || (a.subject && b.subject && a.subject !== b.subject)) return false;
    return !!((a.owner && a.owner === b.owner) || (a.subject && a.subject === b.subject));
}

/** Pass only authorized rows the reader may see; a collapsed preview never reads an AI body. */
function collapsedRoomPreview(messages) {
    if (!Array.isArray(messages)) return '';
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!m || isMessage(m) || m.is_deleted || m.deleted_at || m.is_filtered) continue;
        const raw = m.message || m.text;
        const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
        if (text) return text;
    }
    return '';
}

const api = Object.freeze({ isMessage, html, classifyGlobalRoomOrigin, canGroupRoomMessages, collapsedRoomPreview });
module.exports = api;
