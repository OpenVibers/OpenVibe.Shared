'use strict';
// Feed-shaped public synthetic rows; metadata beyond feed.item@1 is marked
// here only to exercise already-supplied, optional presentation facts.
const at = (i) => new Date(Date.UTC(2026, 11, 26, 12, 0) - i * 60000).toISOString();
const thumb = (key, ratio = 16/9, extra = {}) => ({ thumb: `https://feed-pictures.test/${key}.svg`, ratio, ...extra });
const row = (i, kind, site, title, text, extra = {}) => ({ id:`f:${site}:${kind}:${i}`, kind, site, site_name:site[0].toUpperCase()+site.slice(1),
    title, text, url:`https://openvibe.${site==='media-hub'?'media':site}/example/${i}`, at:at(i), actor:{ name:'Fixture author', avatar:null }, counts:{views:3}, ...extra });
const group = (n, start) => ({ count:n, items:Array.from({length:Math.min(n,4)}, (_,i)=>({ id:`f:pics:picture:${start+i}`, url:`https://openvibe.pics/p/${start+i}`, title:`Picture ${start+i}`, media:thumb(`grid-${start+i}`, [0.75,1.4,1,1.8][i]) })) });
const items = [
 row(1,'wiki','wiki','Wiki: Example / Bright page','A real page excerpt about a bright blue bird.',{media:thumb('wiki'),read_minutes:4,source_sites:['wiki','news']}),
 row(2,'news','news','News brief','A plain excerpt says what happened, without fetching a page.',{media:thumb('news')}),
 row(3,'update','blog','A blog entry','First lines of the blog itself.',{media:thumb('blog')}),
 row(4,'live','live','A live stream','', {live_now:true,media:thumb('live',16/9,{preview:'https://feed-pictures.test/live.mp4'}),counts:{viewers:12,views:20}}),
 row(5,'video','live','A recording','A recording excerpt.',{media:thumb('video',16/9,{preview:'https://feed-pictures.test/recording.mp4',length:96})}),
 row(6,'clip','live','A clip','A clip excerpt.',{media:thumb('clip',16/9,{preview:'https://feed-pictures.test/clip.mp4',length:22})}),
 row(7,'pic','pics','A portrait','A photograph of a bird.',{media:thumb('portrait',0.6)}),
 row(8,'pic','pics','Two pictures','',{group:group(2,80)}),
 row(9,'pic','pics','Three pictures','',{group:group(3,90)}),
 row(10,'pic','pics','Five pictures','',{group:group(5,100)}),
 row(11,'post','community','A thread','A real post <b>as text</b> not markup.',{latest_reply:{by:'Fixture reply author',text:'Newest reply <script>not a script</script>'}}),
 row(12,'chat','chat','A chat message','A real chat line from the author.',{latest_reply:{by:'Fixture second author',text:'Newest chat reply.'}}),
 row(13,'game','games','A new game','A level reached in the game.',{score:42,media:thumb('game')}),
 row(14,'tool','tools','A useful tool','Converts a table to a file.'),
 row(15,'deal','deals','A deal','A red chair on sale.',{price:{amount:8,currency:'USD'},store:'Fixture store'}),
 row(16,'paste','codes','A small paste','function demo() { return 1; }',{language:'JavaScript'}),
 row(17,'track','music','A track','The track title and artist.',{media:{length:42}}),
 row(18,'place','places','A place','The museum is on a hill.',{location_label:'Seattle'}),
 row(19,'avatar','network','A profile picture','New avatar.',{media:thumb('avatar',1)}),
 row(20,'quest','quest','A badge','Finished a quest.',{media:thumb('badge',1)}),
 row(21,'link','community','An outside link','One line about the link.',{url:'https://news.example.test/story',media:thumb('outside')}),
 row(22,'wiki','wiki','No picture','Only text, not a frame.'),
 row(23,'unknown-kind','network','Unknown kind','The plain fallback remains.'),
 row(24,'wiki','wiki','Follower card','Existing follower-visible excerpt.',{visibility:'followers',read_minutes:99,latest_reply:{by:'not for expansion',text:'NEW PRIVATE REPLY'}}),
 row(25,'video','live','Explicit card','Existing text.',{explicit:true,media:thumb('explicit',16/9,{preview:'https://feed-pictures.test/explicit.mp4'})}),
 row(26,'update','blog','Post without cover','No picture means no hole.'),
];
// Original silent synthetic colour video, 120×68, one second, generated with ffmpeg.
const silentVideo = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAK+EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggKo7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDNEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIxcoCyoDtXLecgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QF9eEA4JCwgXi6gUSagQJVsIRVuYEBElTDZ0B/c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS43LjEwM3Nz2mPAi2PFiMXKAsqA7Vy3Z8ilRaOHRU5DT0RFUkSHmExhdmM2MS4xOS4xMDEgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnVA+ueBAKOvgQAAgIJJg0IAB3AENgA4JBwYSgAAMGAAAHyp///FUZ//4GQf//8uRlgyUpwkLACjlIEAZACGAECSnABQAAADYAAAWP9ao5SBAMgAhgBAkpwATuAAA2AAAFj/WqOUgQEsAIYAQJKcAFAAAANgAABY/1qjlIEBkACGAECSnABNQAADYAAAWP9ao5SBAfQAhgBAkpwAUAAAA2AAAFj/WqOUgQJYAIYAQJKcAE7gAANgAABY/1qjlIECvACGAECSnABQAAADYAAAWP9ao5SBAyAAhgBAkpwASiAAA2AAAFj/WqOUgQOEAIYAQJKcAFAAAANgAABY/1ocU7trkbuPs4EAt4r3gQHxggGo8IED', 'base64');
module.exports = { items, thumb, row, silentVideo };

// Group producers copy the first child's target and use the unfiltered size for the headline.
function mixedPictures(kind, order = 'last') {
    const site = {avatar:'network', banner:'network', pic:'pics', meme:'meme'}[kind];
    // This producer flags every child (the public ones too); networkRun below is Network's own shape, with no flag.
    const child = (key) => ({ id:`f:${site}:${kind}:${key}`, title:`${key} image`, url:`https://openvibe.${site}/example/${key}`, media:thumb(key), visibility:'public' });
    const held = child('withheld-marker');
    if (kind === 'avatar') held.visibility = 'followers';
    if (kind === 'banner') held.media.explicit = true;
    if (kind === 'pic') held.unlisted = true;
    if (kind === 'meme') held.audience = 'owner';
    const safe = ['first','second','third'].map(child);
    const members = order === 'only' ? [held] : order === 'one' ? [held,safe[0]] : order === 'absent' ? safe : order === 'first' ? [held,...safe] : [...safe,held];
    return {...row(99,kind,site,`Posted ${members.length} pictures`,''),
        id:members[0].id, url:members[0].url, media:members[0].media, title:`Posted ${members.length} pictures`, counts:{people:members.length},
        group:{count:members.length,items:members}};
}
module.exports.mixedPictures = mixedPictures;

// A run exactly as OpenVibe.Network folds and serializes it (server/feed/card.js at 5666487e: foldCards keeps the
// first card's fields and maps each folded card through groupItem, which keeps id, url, title, media and views only).
// The fold takes a person's cards whatever their visibility; a followers-only card says so on itself, never in the run.
function networkRun(kind, n, { followers = [n - 1], preview = false } = {}) {
    const site = {avatar:'network', banner:'network', pic:'pics', meme:'meme', video:'live', clip:'live'}[kind];
    const cards = Array.from({ length:n }, (_, i) => ({ ...row(200 + i, kind, site, `${kind} ${i + 1}`, ''),
        media:thumb(followers.includes(i) ? `followers-only-${i}` : `run-public-${i}`, 1, preview ? { preview:`https://feed-pictures.test/${followers.includes(i) ? 'followers-only' : 'run-public'}-${i}.mp4`, length:20 } : {}),
        ...(followers.includes(i) ? { visibility:'followers' } : {}) }));
    const groupItem = (card) => ({ id:card.id, url:card.url, title:card.title, media:card.media, views:card.counts.views });
    return { ...cards[0], title:`Fixture author added ${n} ${kind}s`, text:'', group:{ count:n, items:cards.slice(0, 20).map(groupItem), views:3 * n },
        counts:{ ...cards[0].counts, people:n } };
}
module.exports.networkRun = networkRun;
