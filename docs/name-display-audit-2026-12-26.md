# Display-name audit — 26 December 2026

## Scope and reproducibility

Inspected the fixed `origin/main` revisions below for all 76 distinct repositories under `~/openvibe/work`. Shared checkouts and duplicate worktrees were not edited. The audit combines a broad username/handle source search with the new direct-visible-expression guard and review of the relevant render/data paths. Line numbers below refer to those captured revisions, not the changed branches.

The guard understands direct JavaScript/EJS/HTML expressions, not arbitrary aliases or interprocedural data flow. Manual follow-through also checked aliases and identity projections in Video, OBS, activity cards, voice shares, layout authors and game players, as listed below. A zero-result repository means no additional defect found in this audit, not a proof about every possible rendering path.

## Changed repositories and additional data-path findings

| Repository | Change beyond or alongside the direct findings below |
| --- | --- |
| Shared | Correct only case in marked names from the existing equipped response; preserve text-node structure, text length, @, handles and hrefs. Export the reusable guard and document exact exceptions. |
| Network | Correct activity-card aliases; enrich equipped rows with public username/display_name; exclude anonymous, banned, deleted, merged and missing people; keep the single request/cache. |
| MediaHub / Video | Carry display_name through feed, live/category cards and identity lookup; keep itemInfo channel handles separate from display names, including playlist item rows. Adopt guard. |
| Live | Correct OBS raw-name aliases and generated Watch alert names as well as the direct findings; keep external relay names intact. Adopt guard. |
| Chat | Adopt guard; reviewed secondary/typed handle exceptions. |
| Community | Adopt guard; no exceptions or source defects found. |
| Surf | Keep separate data-sf-display-name and lowercase data-sf-channel for dynamic watch updates. |
| Watch | Carry display spelling from Live search document title to channel options without changing filters/addresses. |
| Fun | Match canonical owner/streamer subjects before applying live display data. |
| Connect | Correct consent byline. |
| Report | Reuse the existing display-first person helper. |
| Space | Correct official links seed; SDK already exposes display_name. |
| Actor | Keep display spelling in voice downloads, public shares and borrowed-voice bylines; keep profile addresses lowercase. |
| Bot | Keep display spelling in both panel and overlay layout-author data. |
| Games | Carry Network display_name into the player name without changing the account id or rank. |

## Intentional handles

- Typed mentions, account recovery/rename confirmations, and copyable channel/Git/site addresses keep their handles.
- Secondary @handles remain beside an already displayed name; admin, moderation and audit tables may identify accounts by handle.
- External service logins and character/bot mention identifiers are not OpenVibe display names.
- A few projections contain only a username; each is recorded below. They were not replaced with invented names. Marked person names can use the shared case-only safety net after rollout.
- Chat and Live commit exact expression exceptions with reasons. MediaHub and Community have empty exception lists. Unused or unexplained exceptions fail.

## Alias and identity-projection findings

| Repository and file | Disposition |
| --- | --- |
| Network `server/home/activity.js` | Fixed: short-video activity card names now prefer the already selected display_name; profile hrefs retain username. |
| Live `public/js/app-channel.js` | Fixed: generated Watch titles and accessible labels use the matching current channel display name; event_filter retains username. |
| Watch `server/http/pages.js` | Fixed: channel option, structured-data name and generated Watch title use the parsed display name; event filters retain username. |
| Actor `server/http/agent-pages.js` | Fixed: three voice-document author projections and the shared owner byline use viewer.displayName; shared/borrowed profile hrefs lowercase the case-only account label. Existing stored shares are unchanged until shared again. |
| Bot `server/web/routes.js` | Fixed: both arrangement author projections prefer viewer.name, already derived from display_name. |
| Games `apps/server/src/net/networkAuth.ts` | Fixed: retain optional display_name from Network and prefer it for the visible player name. Account ids and ranks are unchanged. |
| Sources `server/auth.js`, `server/merchant-auth.js`, `server/app.js` | Retained: auth.name is the handle, and merchant-auth separately restores display_name for pages and /auth/me. Existing merchant-pages tests assert alice/Alice separately. |
| Chat `public/web/chat.js` | Retained fallback: reply snapshots contain username only; there is no display field at hand. Typed mentions and secondary @handles are deliberate. |
| Live `public/js/chat.js` | Retained: _myChatIdentity.name from msg.username is an identity/TTS comparison value, not the rendered name. |
| Live `public/js/app.js` | Retained fallback: insights-by-channel receives a username argument without a display projection. |
| Fun `server/views/index.js`, `server/search.js` | Retained fallback: stored quest streamer and live-board summary projections only carry usernames; canonical live/owner objects are fixed where available. |
| OpenVibe-Git `server/http/api.js` | Retained: fallback commit-author metadata uses the signed-in account projection, which has only username. Repository namespaces remain handles. |
| OpenRestream migration labels | Retained: migration/admin labels identify external platform logins. |
| Shared avatar initials | Retained: a one-letter uppercase initial is not a full visible name. |

## Every direct-expression finding

### OpenVibe-Git

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/ci.js:40` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/ci.js:86` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:158` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:160` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:282` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:296` | row.owner_username | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:371` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:383` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:424` | esc(row.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:436` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:442` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:449` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:457` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:458` | esc(c.username) | Retained: contributor handle is secondary to the display name. |
| `server/views/index.js:466` | esc(row.full_name &#124;&#124; &#96;${row.owner_username}/${row.name}&#96;) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/index.js:482` | esc(profile.username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |
| `server/views/review.js:27` | esc(r.owner_username) | Retained: Git owner/repository namespace or account namespace; must match the address people clone/type. |

### OpenVibe.AI

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/console/views.js:205` | staff.username ? &#96;@${staff.username} &#96; : '' | Retained: staff console or billing audit identifies the operator account. |

### OpenVibe.Billing

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/console/views.js:121` | staff.username ? &#96;@${staff.username}&#96; : '' | Retained: staff console or billing audit identifies the operator account. |
| `server/console/views.js:332` | r.actor_username ? &#96;@${r.actor_username} &#96; : '' | Retained: staff console or billing audit identifies the operator account. |

### OpenVibe.Blog

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/render/editor.js:28` | b.handle | Retained: blog handle is a site namespace/address, not a person name. |
| `server/render/editor.js:101` | blog.handle | Retained: blog handle is a site namespace/address, not a person name. |
| `server/render/editor.js:395` | p && p.username ? &#96;@${p.username}&#96; : m.subject | Retained: secondary member handle beside the name. |

### OpenVibe.Bot

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `public/panel.js:1875` | p.name ? (p.username ? &#96;${p.name} (@${p.username})&#96; : p.name) : 'Someone' | Retained: secondary account handle follows the display name. |
| `server/onvif/index.js:274` | esc(username) | Retained: ONVIF camera login username, not an OpenVibe person. |
| `server/web/render.js:824` | esc(p.username) | Retained: secondary account handle follows the display name. |

### OpenVibe.Cam

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:352` | g.viewer_username ? &#96;@${esc(g.viewer_username)}&#96; : &#96;&lt;code&gt;${esc(g.viewer_subject)}&lt;/code&gt;&#96; | Retained: private-wall access-control table identifies the viewer account. |
| `server/views/index.js:365` | owner ? 'Your private wall' : &#96;Shared by ${c.owner_username ? &#96;@${esc(c.owner_username)}&#96; : 'the owner'}&#96; | Retained fallback: stored wall-share projection has owner_username only; no display name is at hand. |

### OpenVibe.Chat

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `public/web/chat.js:194` | String(person.display_name &#124;&#124; username) + (username ? ' · @' + username : '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `public/web/chat.js:238` | username ? '@' + username : '' | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/inbox-pages.js:369` | esc(m.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/pages.js:696` | esc(r.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/pages.js:748` | esc(person.username) | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/pages.js:752` | esc(b.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/pages.js:1755` | esc(m.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/pages.js:1771` | esc(a.handle) | Retained: AI @handle is a mention trigger that the person types; its display name is shown separately. |
| `server/web/pages.js:1778` | esc(a.handle) | Retained: AI @handle is a mention trigger that the person types; its display name is shown separately. |
| `server/web/pages.js:1782` | esc(ais[0] ? ais[0].handle : 'pantry') | Retained: AI @handle is a mention trigger that the person types; its display name is shown separately. |
| `server/web/pages.js:1783` | esc(a.handle) | Retained: AI @handle is a mention trigger that the person types; its display name is shown separately. |
| `server/web/pages.js:2098` | esc(owner.username) | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/server-pages.js:673` | esc(p.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/server-pages.js:674` | esc(p.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |
| `server/web/shell.js:129` | esc(f.username &#124;&#124; '') | Retained: Secondary @handle beside the person display name, used to distinguish accounts and type mentions. |

### OpenVibe.Connect

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:154` | esc(handle) | Retained: newly created Connect handle forms its public address. |
| `server/views/index.js:349` | x.username ? &#96;@${esc(x.username)}&#96; : 'a person' | Retained fallback: saved authorization projection has username only. |
| `server/views/index.js:363` | viewer.username ? &#96;@${esc(viewer.username)}&#96; : 'you' | Fixed: consent uses the signed-in display name before username. |
| `server/views/index.js:421` | v.username ? &#96;@${esc(v.username)}&#96; : 'someone' | Retained fallback: visit-log projection records username only. |
| `server/views/index.js:481` | viewer && viewer.username ? &#96;@${esc(viewer.username)}&#96; : 'this account' | Retained: denied-access message identifies the handle used in the allow-list. |
| `server/views/index.js:550` | esc(r.owner_username) | Retained: admin listing identifies the owner account. |

### OpenVibe.Exchange

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/companion-groups.js:17` | esc(c.handle) | Retained: character @handle is a mention/address identifier; character display name is separate. |
| `server/views/companions.js:49` | esc(card.handle) | Retained: character @handle is a mention/address identifier; character display name is separate. |
| `server/views/companions.js:112` | esc(card.handle) | Retained: character @handle is a mention/address identifier; character display name is separate. |
| `server/views/companions.js:255` | locked ? stillLocked(true, lock) + '&lt;p class="ex-muted"&gt;The notes and the chats of this character are sealed with your keys. They are opened in your browser ... | No defect: nested conditional HTML includes attributes; guard now examines its inner visible expressions separately. |

### OpenVibe.Extensions

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `browser/shared/dock-share.js:63` | found.length ? &#96;Nobody is called @${want}. Did you mean @${found[0].username}?&#96; : &#96;Nobody on OpenVibe is called @${want}.&#96; | Retained: bundled shared typed-handle suggestion/mention identifier. Refresh the bundle through the normal Shared release workflow. |
| `browser/shared/ov-composer.js:378` | trig && trig.kind === 'at' ? (it.sub &#124;&#124; (it.handle ? &#96;@${it.handle}&#96; : '')) : it.hint &#124;&#124; '' | Retained: bundled shared typed-handle suggestion/mention identifier. Refresh the bundle through the normal Shared release workflow. |

### OpenVibe.Fun

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:65` | q.streamer_username ? &#96;@${esc(q.streamer_username)} on Live&#96; : '' | Retained fallback: quest card has only stored streamer_username. |
| `server/views/index.js:264` | owner?.username ? &#96; @${esc(owner.username)}&#96; : ' on Live' | Fixed: watch CTA uses the verified board-owner byline. |
| `server/views/index.js:298` | esc(q.streamer_username) | Fixed: quest byline uses live display spelling only for the matching canonical subject. |
| `server/views/index.js:334` | esc(b.live_username) | Retained fallback: board listing has only stored live_username. |

### OpenVibe.Live

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `public/js/agent-stream.js:439` | &#96;${entry.control} by @${entry.by.handle} (${entry.by.role}) · ${when.toLocaleString()}&#96; | Retained: Control-history audit identifies the actor by the recorded handle. |
| `public/js/ai-viewers.js:194` | esc(r.bot_username) | Retained: Operator diagnostic identifies the bot account by its login. |
| `public/js/app-channel.js:1273` | '@' + ch.username | Retained: Secondary @handle sits beside the display name; the site-ban result identifies an admin target. |
| `public/js/app-channel.js:1351` | '@' + ch.username | Retained: Secondary @handle sits beside the display name; the site-ban result identifies an admin target. |
| `public/js/app-channel.js:1469` | esc(username) | Fixed: channel analytics carries display spelling captured for this channel. |
| `public/js/app-channel.js:5230` | esc(username) | Retained: Secondary @handle sits beside the display name; the site-ban result identifies an admin target. |
| `public/js/app-home.js:3702` | esc(s.username) | Retained: Secondary @handle is shown only when it differs from the display name. |
| `public/js/app.js:1844` | &#96;@${u.username}'s channel&#96; | Fixed: suggested channel button uses display spelling. |
| `public/js/app.js:1848` | &#96;Channels live at OpenVibe.Live/@name. Looking for @${u.username}?&#96; | Fixed: suggested-channel explanation uses display spelling. |
| `public/js/app.js:2852` | currentUser?.username &#124;&#124; 'username' | Retained: Example channel URL must retain its lowercase address. |
| `public/js/broadcast-workspace.js:570` | esc(currentUser?.username &#124;&#124; '') | Retained: Channel URL prefix or external restream account identifier, not an OpenVibe display name. |
| `public/js/broadcast-workspace.js:5673` | st.username ? ' as ' + esc(st.username) : '' | Retained: Channel URL prefix or external restream account identifier, not an OpenVibe display name. |
| `public/js/broadcast-workspace.js:5687` | st.username ? ' as ' + esc(st.username) : '' | Retained: Channel URL prefix or external restream account identifier, not an OpenVibe display name. |
| `public/js/broadcast.js:1044` | currentUser.username | Retained: Broadcast setup confirms the account handle used in the channel address. |
| `public/js/chat-shared.js:361` | esc(d.username) | Fixed: official chat context prefers display_name/displayName. |
| `public/js/chat-shared.js:391` | esc(externalUsername) | Retained: External relay identity, anonymous identifier, or secondary @handle below the display name. |
| `public/js/chat-shared.js:423` | esc(username) | Retained: External relay identity, anonymous identifier, or secondary @handle below the display name. |
| `public/js/chat-shared.js:482` | esc(username) | Retained: External relay identity, anonymous identifier, or secondary @handle below the display name. |
| `public/js/chat.js:1172` | esc(msg.reply_to.username &#124;&#124; 'unknown') | Fixed: reply preview prefers display spelling. |
| `public/js/chat.js:2718` | esc(msg.username) | Fixed: chatting-as status prefers display spelling. |
| `public/js/chat.js:2725` | esc(msg.username) | Fixed: chatting-as status prefers display spelling. |
| `public/js/chat.js:2748` | esc(msg.username) | Fixed: chatting-as status prefers display spelling. |
| `public/js/chat.js:6200` | esc(user.username) | Retained: Moderation tools show account/alternate identifiers and the username being filtered in chat logs. |
| `public/js/chat.js:6252` | esc(alt.username) | Retained: Moderation tools show account/alternate identifiers and the username being filtered in chat logs. |
| `public/js/chat.js:6323` | alt.username ? '@' + esc(alt.username) : 'Anonymous' | Retained: Moderation tools show account/alternate identifiers and the username being filtered in chat logs. |
| `public/js/chat.js:6518` | username ? &#96; — ${esc(username)}&#96; : '' | Retained: Moderation tools show account/alternate identifiers and the username being filtered in chat logs. |
| `public/js/dashboard-moderation.js:88` | esc(moderator.username) | Retained: Secondary moderator handle or moderation-history account identifier. |
| `public/js/dashboard-moderation.js:426` | esc(m.username &#124;&#124; 'Anonymous') | Retained: Secondary moderator handle or moderation-history account identifier. |
| `public/js/guides-live.js:257` | esc(oauth.username &#124;&#124; name) | Retained: External OAuth identity or full channel URL to copy. |
| `public/js/guides-live.js:264` | esc(oauth.username &#124;&#124; name) | Retained: External OAuth identity or full channel URL to copy. |
| `public/js/guides-live.js:318` | esc(u.username &#124;&#124; '') | Retained: External OAuth identity or full channel URL to copy. |
| `public/js/messenger.js:542` | esc(u.username) | Retained: Secondary @handle beside the display name in the person result. |
| `public/js/opencoins.js:262` | esc(msg.username &#124;&#124; 'Someone') | Fixed: redemption notification prefers display spelling. |
| `public/js/powerchat.js:47` | esc(st.username &#124;&#124; 'your account') | Retained: External Powerchat account identifier. |
| `public/js/powerchat.js:135` | username ? ' as &lt;strong&gt;' + esc(username) + '&lt;/strong&gt;' : '' | Retained: external Powerchat account identifier; nested HTML is checked separately. |
| `public/js/powerchat.js:135` | esc(username) | Retained: External Powerchat account identifier. |
| `public/js/vibes.js:9` | username ? username : 'this channel' | Fixed: subscription modal accepts the matching channel display name. |
| `public/kiosk.html:737` | esc("@" + (s.username&#124;&#124;s.display_name&#124;&#124;"OpenVibe.Live")) | Fixed: kiosk card prefers display_name. |
| `server/seo/pages.js:534` | esc(&#96;${name} (${handle})&#96;) | Retained: Search description intentionally includes display name followed by the channel handle. |

### OpenVibe.MediaHub

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/http/pages.js:979` | share.owner_username | Fixed: file-share byline uses identity display spelling after canonical owner matching. |
| `server/http/pages.js:995` | share.owner_username | Fixed: folder-share byline uses identity display spelling after canonical owner matching. |
| `server/http/pages.js:1126` | it.row.owner_username ? &#96;@${it.row.owner_username}&#96; : it.row.owner | Retained: operator listing uses a code element with dynamic attributes; guard now recognizes that code region. |
| `server/video/pages.js:1239` | username | Fixed: channel search row displays name and retains lowercase username in address/identity. |
| `server/video/pages.js:3244` | username | Fixed: person page heading, title, share label and follow tooltip use the resolved display name. |
| `server/video/pages.js:3330` | ownerUsername | Fixed: playlist owner byline uses display spelling only after canonical owner matching. |

### OpenVibe.Network

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `public/js/admin/ai.js:150` | esc(k.username&#124;&#124;('#'+k.user_id)) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:218` | esc(p.username ? '@' + p.username : '') | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:275` | esc(r.username&#124;&#124;('#'+r.user_id)) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:279` | esc(c.username) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:327` | esc(u.username) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:348` | esc(d.user.username) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/ai.js:1273` | '@' + p.username | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/moderation.js:258` | esc(m.username) | Retained admin identifier; explicitly marked data-ov-handle so decoration preserves it. |
| `public/js/admin/moderation.js:807` | esc(ch.username) | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/users.js:37` | esc(u.username) | Retained admin identifier; explicitly marked data-ov-handle so decoration preserves it. |
| `public/js/admin/users.js:121` | 'Manage @' + username | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/admin/users.js:149` | date(row.changed_at) + ' · ' + row.change_type + ': @' + row.old_username + ' → @' + row.new_username | Retained: admin account identity, rename history or diagnostic table. |
| `public/js/login.js:446` | escapeHtml(account.username) | Retained: login/recovery account handle identifies the account being selected or recovered. |
| `public/js/login.js:1296` | &#96;Choose a new password for @${data.username}.&#96; | Retained: login/recovery account handle identifies the account being selected or recovered. |
| `public/js/my/profile.js:235` | user.is_anon ? &#96;Anonymous identity${user.anon_number ? ' · #' + user.anon_number : ''}&#96; : '@' + user.username | Retained: secondary handle alongside the display name or account identity setting. |
| `public/js/my/profile.js:548` | a.is_anon ? 'Anonymous #' + (a.anon_number &#124;&#124; '?') : '@' + esc(username) | Retained: secondary handle alongside the display name or account identity setting. |
| `public/js/my/security.js:730` | &#96;${b.username ? '@' + b.username + ' · ' : ''}blocked ${b.blocked_at ? new Date(b.blocked_at).toLocaleDateString() : 'recently'}&#96; | Retained: secondary handle alongside the display name or account identity setting. |
| `public/js/my/security.js:760` | &#96;Unblocked ${b.username ? '@' + b.username : 'that account'}.&#96; | Fixed: unblock confirmation uses the available display name. |
| `public/js/my/username.js:93` | 'Type your username, ' + username + ', to confirm' | Retained: typed confirmation or rename/restore handle must match the account identifier. |
| `public/js/my/username.js:151` | '@' + held.username + (held.expires_at ? ' until ' + when(held.expires_at) : ' with no expiry') + (held.suppress_redirect ? ' (redirect off)' : '') | Retained: typed confirmation or rename/restore handle must match the account identifier. |
| `public/js/my/username.js:157` | 'Restore @' + recovery.username + ' by ' + when(recovery.expires_at) | Retained: typed confirmation or rename/restore handle must match the account identifier. |
| `server/notifications/email-service.js:402` | this._escapeHtml(username &#124;&#124; 'there') | Retained fallback: queued notification payload supplies username only. |
| `server/profile/public.js:735` | named ? &#96; · ${handle}&#96; : '' | Retained: secondary handle alongside the display name or account identity setting. |
| `server/profile/public.js:1001` | esc(u.username) | Retained: secondary handle alongside the display name or account identity setting. |

### OpenVibe.Report

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:1001` | esc(u.username &#124;&#124; '') | Fixed: recap byline uses the existing display-first who(user) helper. |
| `server/views/index.js:1022` | esc(username) | Retained fallback: channel render receives only a username. |
| `server/views/index.js:1732` | esc(username) | Retained: displayed full channel address. |

### OpenVibe.Services

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/http/portal.js:279` | m.username | Retained: secondary member handle beside the display name. |

### OpenVibe.Shared

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `dock-share.js:62` | found.length ? &#96;Nobody is called @${want}. Did you mean @${found[0].username}?&#96; : &#96;Nobody on OpenVibe is called @${want}.&#96; | Retained: share recipient suggestion tells the person which @handle to type. |
| `navbar.js:2936` | isAnon ? &#96;Anonymous #${u.anon_number &#124;&#124; '?'}&#96; : '@' + escapeHtml(u.username &#124;&#124; '') | Retained: secondary navbar account handle beneath the display name. |
| `ov-composer.js:776` | trig && trig.kind === 'at' ? (it.sub &#124;&#124; (it.handle ? &#96;@${it.handle}&#96; : '')) : it.hint &#124;&#124; '' | Retained: composer mention picker supplies a typed @handle. |
| `user-card.js:210` | escapeHtml(l.service_username &#124;&#124; l.service) | Retained: linked external-service account identifier. |
| `user-card.js:260` | escapeHtml(user.username) | Retained: secondary profile-card handle below the display name. |

### OpenVibe.Space

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `seeds/official-spaces/links.html:91` | '@' + OV.user.username | Fixed: seed sign-in label uses OV.user.display_name. Apply seed --revise when deploying to existing official spaces. |

### OpenVibe.Surf

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:216` | esc(first.channel.username) | Fixed: first watch card uses channel.display_name. |
| `server/views/index.js:226` | it.channel && it.channel.username ? &#96;@${esc(it.channel.username)} · &#96; : '' | Fixed: up-next card uses channel.display_name. |
| `server/views/index.js:245` | esc(it.channel.username) | Fixed: soon card uses channel.display_name. |

### OpenVibe.Tips

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/web/pages.js:173` | esc(c.handle) | Retained: secondary creator handle beside the display name. |

### OpenVibe.Today

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/views/index.js:301` | esc(username) | Retained fallback: channel render receives only a username. |

### OpenVibe.VIP

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/web/pages.js:140` | esc(c.username) | Retained: secondary creator handle beside the display name. |
| `server/web/pages.js:304` | esc(creator.username) | Retained: secondary creator handle beside the display name. |

### OpenVibe.Watch

| File and original line | Expression | Disposition |
| --- | --- | --- |
| `server/http/pages.js:679` | c.username | Fixed: live-channel option uses the display name extracted from the Live search title. |

## Browser and test evidence

Before: real `/usr/bin/google-chrome` on production `https://openvibe.video/` and `/@alex`, dark/frost and light/daylight, at 390 and 1280 px. The reported cards rendered `@alex`.

After: the same Chrome executable on the changed local MediaHub server with its test identity/feed fixtures, `/` and `/@streamer`, the same two themes and widths. All eight responses were 200, with no JavaScript errors or horizontal overflow; visible names were `@Streamer` and card hrefs remained `/@streamer`. These are local fixture checks, not a production deployment. Fixture avatars/thumbnails are unavailable, and the loopback hostname gives the Frame a Network label; neither is a display-name assertion. MediaHub’s `docs/name-display-proof.md` preserves screenshots and JSON measurements.

Shared’s real-Chrome regression also checks dynamic `@alex` → `@Alex` together with equipment. DOM tests cover nested markup/listeners, unchanged hrefs and handles, length and case restrictions, cache reuse, stale identity responses and request failure. Network tests cover public projection exclusions and one cached upstream request. Source tests cover Video home/person HTML, Surf watch updates, Watch search mapping, verified Fun ownership, Connect consent, Report recap, Space seeds, Network activity cards, Bot layout authors, Actor voice shares and Games player names. Consumer guards are run against this Shared worktree via `OV_SHARED_NAME_AUDIT_ROOT`; their currently pinned release does not yet export this guard. The full suites are left to pipeline verify as required by `ov test`.

## Release order and remaining operational work

1. Review/merge and deploy Network’s public equipped response first.
2. Review/merge Shared and publish a new immutable Shared release using the normal library release workflow. This job does not bump a version or create a tag.
3. Pin that release in consumers (including the four guard adopters), then merge/deploy the consumer changes. Until that pin round, their guard tests require the explicit local Shared override and CI may fail on the missing export. Source-rendering fixes themselves are backward compatible.
4. For Space, run `node scripts/seed-official-spaces.js --revise` through the normal deployment procedure to update already-published official seeds. No seed or production deployment was run by this job.
5. Refresh packaged/bundled Shared copies through their normal release/build workflows. No PR is merged or service deployed here.

## Captured origin/main revisions

| Repository | Revision | Direct findings |
| --- | --- | --- |
| AFResume | `d632abaf6c561a42cad3206730f7dba22edebabc` | 0 |
| OpenRestream | `794ad44e21d3c04978e0de69033e22586f631458` | 0 |
| OpenVibe-Git | `a50a01aebdcaa18cf52a19f7203a9624b48c9c7a` | 17 |
| OpenVibe.AI | `fab171aab1acb483b6049cf73365ce05246cba91` | 1 |
| OpenVibe.Actor | `eab8ec47e9c8c6791aaf4b1e2e091874b44fba81` | 0 |
| OpenVibe.Bench | `c838da63519e867e2bd91cc70ca506d1025dca32` | 0 |
| OpenVibe.Billing | `9eed90f65aa8d901b3604c9e2c7ea378f5aaeb88` | 2 |
| OpenVibe.Blog | `3a98a9c7e0f0d697744bff2fcb1acf83dd4b144c` | 3 |
| OpenVibe.Bot | `67ffe0220d6e797f4ff1f8a6d9a5e85128fbdcdb` | 3 |
| OpenVibe.BreakRoomSimulator | `419accdcd5af012b49d0cb3b434ae378b53462ec` | 0 |
| OpenVibe.Cam | `b73d36e7080be9187c85aef86b7cc5d1e2ff20f8` | 2 |
| OpenVibe.Casino | `0e47ba5b6aa4aa459ccdc979d0f4670a257e92f2` | 0 |
| OpenVibe.Chat | `b036c723d884867a914b72e7df8a23af108cdbef` | 15 |
| OpenVibe.Codes | `5b4bad7e9f5749752260b6967842dc1e1e735d98` | 0 |
| OpenVibe.Community | `bfcd505769805e2a51e4f5ae044d54e50a360ce5` | 0 |
| OpenVibe.Compare | `474a79269ac467379a03decd8acdc6f553045582` | 0 |
| OpenVibe.Computer | `359258e348c5f811ed6e8505ed55f0e80ff78b98` | 0 |
| OpenVibe.Connect | `6489017ff6c4444c04f76cbe3c142d5437d686a2` | 6 |
| OpenVibe.Contracts | `2176f02a0b11c2de39c3fa955e6c9038d63c073c` | 0 |
| OpenVibe.Coupons | `b2b7df99fb6684eae452dd3d72f9478eb259fe66` | 0 |
| OpenVibe.Deals | `4b7560a9ada5afac9da38c810fe4eb51037651f5` | 0 |
| OpenVibe.Design | `2c20431f026e31f2c0d9971726dea1f114f99de1` | 0 |
| OpenVibe.Directory | `87175b301949a57fba063f71045f6ea34a94b2b7` | 0 |
| OpenVibe.Domains | `eb4acaf3c26af4b8a74caddf31a0c762fd03e0e3` | 0 |
| OpenVibe.Events | `6eaee9ea5fc635c50d4f3e6362b31ce5e0adccc3` | 0 |
| OpenVibe.Examples | `5e853cfb72cfdd8e3f0cfd2c36a8fdffc13086da` | 0 |
| OpenVibe.Exchange | `1e28fbf3ee87aa6befdee1b6c1ef4dd71234bfc3` | 4 |
| OpenVibe.Extensions | `3809010548f86a8c8e8d464c2c883608a5b65e85` | 2 |
| OpenVibe.Finance | `41f9437d00575918288e65b5c85ed37efb16051e` | 0 |
| OpenVibe.Food | `2e5d23e706698f4e476ba233141bc40a2a528acf` | 0 |
| OpenVibe.Fun | `6ea7c58f6795b3eb389bc561bad8eccbcedc8cfb` | 4 |
| OpenVibe.Games | `6a4e9cd5d1f38b6c70c574921b0e485efc6b5c5c` | 0 |
| OpenVibe.Help | `b9893f6a591b545af3b327eb8f451c38f2eaf6f9` | 0 |
| OpenVibe.Host | `25b9391e10acb08770388b435bf1c8883bb20f44` | 0 |
| OpenVibe.Inventory | `3f764f0e897b377cd84838a74d7cbcbda5c087bd` | 0 |
| OpenVibe.Link | `39d41c23dde93faae68043425861b4591a6fa27c` | 0 |
| OpenVibe.Live | `40f46c59f3554c2faa0da434a8c4d248c8cf75dd` | 39 |
| OpenVibe.Locker | `cbe0a4eba4ee5177068a77789603087be9528aca` | 0 |
| OpenVibe.Mail | `3cdc2db20d814daf170678a081bf8d7cdfdb6d27` | 0 |
| OpenVibe.Markets | `6833ae2d70aae20067d8e86707cad0a03e0abca7` | 0 |
| OpenVibe.Media | `31906b98d1ede6a3e8d2ffbc20ebbe77481dcad0` | 0 |
| OpenVibe.MediaHub | `d1250a03ba052d0a5d4988ddf95c749f4cbaf09c` | 6 |
| OpenVibe.Meme | `911e7a2ceced388de6c712255fa9322ae5779440` | 0 |
| OpenVibe.Network | `5fc404966ac128acc9120c940d4044c2bb9cf2d1` | 24 |
| OpenVibe.News | `4f4d2ccd40264cc91d8a571ade5e16b193b63222` | 0 |
| OpenVibe.Play | `e1e7b0a03b52907da0a91bb79ca37b835bf1f00b` | 0 |
| OpenVibe.Publishing | `05610b134f458255d5fceeaf287d2432ee0c3fb8` | 0 |
| OpenVibe.Quest | `1aa29d64df4a613c47f73d81745f6acda142a9a9` | 0 |
| OpenVibe.Rent | `dc6da34b6bc6d1e6fbe35ea9ac3b7acf8ab31920` | 0 |
| OpenVibe.Report | `a72d7329462af5281cdcfb8cd16f0017aecabd76` | 3 |
| OpenVibe.Reviews | `102c242354451d2bd8b50aa8303438019d892995` | 0 |
| OpenVibe.Run | `32ba8a2dea4823afa210e02e2bcd920450c5938e` | 0 |
| OpenVibe.SDK | `9ef61b8550390957336e999d64af2890f2f609f1` | 0 |
| OpenVibe.Search | `c85f826d73d938d43229b7be2dddece2959ba887` | 0 |
| OpenVibe.Services | `9328ade227624562cf9f33110287d8ed9792a899` | 1 |
| OpenVibe.Shared | `a3a6456b59f92ce6414b94193ccef4226bdf9285` | 5 |
| OpenVibe.Shoes | `a19dc12927a2fe9a9fbe057bd6ca9876983c889c` | 0 |
| OpenVibe.Sites | `4b8a99bcfe2f7a96247084035d74df03b7c09aa3` | 0 |
| OpenVibe.Sources | `fc2e947004d45faa376092b042f66f4aef17a29d` | 0 |
| OpenVibe.Space | `7f92c21db7eec24051d759b47eda83f97e0ce991` | 1 |
| OpenVibe.Studio | `1a960179db5143b317009d4b7022c9b32720468b` | 0 |
| OpenVibe.Surf | `bc067ea3bef2b98223750ec17b8b80b7eb253268` | 3 |
| OpenVibe.Tips | `50d9e9c1134d3f790ff15416d823ada448d5add4` | 1 |
| OpenVibe.Today | `a64830e066972ca7d0c90455162ab3ce36885978` | 1 |
| OpenVibe.Tools | `153430c0c8f068384a8d8264dbd25d2dca94a101` | 0 |
| OpenVibe.Tours | `5faed693e0a3d70d403a8fa5b4fdea5b3283a43b` | 0 |
| OpenVibe.Trade | `5ad6785ca2140b0bc0e0097ab9936d06f65be304` | 0 |
| OpenVibe.VIP | `4f7279e59df8551c749b53f44f917a7055d59cb2` | 2 |
| OpenVibe.Vision | `6caf2ec229d156a33afed3f9a40abf26debcb697` | 0 |
| OpenVibe.Watch | `6437f4adc71a5a2506bbe515cbc1a302740bb73f` | 1 |
| OpenVibe.Wiki | `ce2d6a90e7c170a4074aa8d9c8b759d53c86a88f` | 0 |
| OpenVibe.Work | `73238e971c07b2b1cb126feb706c9b04bfbd9d73` | 0 |
| OpenVibe.Zone | `28039dbe753cee4f57f1b2b64a805c1905324624` | 0 |
| OpenVibers | `d522d0021f5448bd4c547f1014bb809ff7bfbe8b` | 0 |
| Source.OpenVibe.Games | `9cf52752d3f1a42ef876e034158e4d82bdea80a0` | 0 |
| openvibe-agents | `d113cf2fd3657fa3caffb1743c5de9dd5f63b98b` | 0 |

Total: 76 repositories, 146 direct-expression findings, plus the manual data-path findings listed above. Fifteen repositories have review PRs. Actor and Watch worktrees started from newer origin/main revisions than the initial scan (8bb3d3bb and 2c65d434); their affected paths were checked again before editing.
