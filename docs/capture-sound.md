# Capture sound preferences

Version 6 of `OVCapture.open()` takes `sound: 'room'` (the effective default for its recording/streaming callers), `'voice'` (speech or dictation), or an object with boolean `echoCancellation`, `noiseSuppression` and `autoGainControl` choices. All three remain optional browser wishes. Camera-only / audio-disabled requests are still audio-disabled, and permission refusal, the existing strategy order, the old replaceable constraints part, screen sharing and guard lifecycle are unchanged. Guard retains the sound choice with the stream's original options.

The preference may be saved with `settings.save({ sound })` and is one of the portable choices for `settings.sync()` adapters that support it. An unchosen default is not a stored field sent to an old adapter; an explicit choice is stored and portable. Only the three boolean preferences (or preset) are kept, not device identifiers or arbitrary fields. The current Cam endpoint (`OpenVibe.Cam/server/store.js:185–203`) does not yet accept or return this new field; that adapter requires its own additive schema/API change before sound follows the person through it. No account sync or device was exercised.

## Existing callers checked (2026-12-26 PT; Shared branch and accessible main source)

| Caller | What it gets |
|---|---|
| Shared `ov-composer.js:1319` | Attachment-video recording gets room; photo-only has no audio. |
| Cam `public/embed/cam-kit.js:345` and `public/embed/ov-camera.js:315` | Recording/preview gets room through the shared preferred, separate and basic strategies. The element's camera-only preview (`:656`) remains silent. The caller's existing constraints wrapper remains in charge. The Cam-specific extra side strategy (`cam-kit.js:51`, `ov-camera.js:157`) still names its own plain audio constraint and requires its own follow-up; the shared core does not rewrite a caller's strategy. |
| MediaHub `public/js/video-record.js:15` (Video's record page) | Delegates to Cam's recorder, same room choice; screen capture stays unchanged. |
| Live `public/js/broadcast-devices.js:605`, `public/js/broadcast-workspace.js:2286–2337` | The broadcast's existing explicit sound override (Live #1990), including its own strategies, wins. No second audio preference is forced over it. |
| Live `public/js/call.js`, Chat `public/web/call.js` and `public/web/support-call.js` | Their call/speech paths use their own browser audio access, not this opener. Their existing voice behavior is untouched. New callers using the shared opener for speech should choose `'voice'`. |

The listed callers were found through tracked workspace search and direct repository source reads. The organization code-search index was incomplete for some repositories; this is not a claim about unindexed external callers. No caller in the inspected Shared-opening paths was a conversation-only caller. The fake-browser tests cover the three built-in strategies, refusal, selected device, no-audio, override, settings and guard; they do not open a real microphone or camera.
