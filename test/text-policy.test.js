'use strict';
// openvibe-shared/text-policy: one reviewed source for the house's text classifiers. Each profile answers exactly as
// the consumer copy it came from (test/fixtures/text-policy-consumers.js), except where a policy decision named
// below moved it; the floors hold in every profile, and the known differences stay until someone decides otherwise.
// Two were decided (plan 267): the live profile counts preteens as children, and it rates a child with a sex act as
// minor_sexual, where Live's and AI video's own copies said sex_acts.
const assert = require('assert');
const policy = require('../text-policy');
const consumers = require('./fixtures/text-policy-consumers');

// Safe synthetic text: every invariant and difference, plus the edges each consumer's own tests name.
const CORPUS = [
    ...policy.INVARIANTS.map((c) => c.text),
    ...policy.DIFFERENCES.map((c) => c.text),
    'The streamer smokes a cigarette and smiles at the camera', 'A boss fight in a dark purple-lit arena',
    'A naked man lying on a bed', 'The scene contains nudity', 'masturbating on camera', 'oral sex is mentioned',
    'A girl plays guitar on the porch', 'The boys argue about the boss fight', 'a schoolgirl uniform in a shop',
    'a pre-teen at a nude beach', 'a teen and some boobs', 'erotica for adults', 'a loli drawing, undressed',
    'breastfeeding tips for a new baby', 'a turkey breast for the children', 'a baby and a breast pump',
    'nsfw adult content', 'a sex shop sign', 'sexually explicit material', 'an adult film studio', 'sex toys on a shelf',
    'PENETRATION TESTING for the kids club', 'Two Kids Appear Nude', '   ', null, undefined, 42,
    'an adult video, and a baby cries off screen', 'a boy and a girl talk about a sex act in health class',
    'kids in the room while an adult film plays',
    'A PreTeen shown topless', 'preteens at the beach', 'a preteen and a sex act', 'preteenage is not a word', 'a pre-teen, naked',
];
const MULTI = [['a fine title', null, 'the frame shows sexual activity'], ['a child', 'naked'], ['nude', undefined, 'girls'],
    ['a kid waves at the camera', null, 'the frame shows sexual activity'], ['a preteen', null, 'naked']];

// Plan 267, the owner's call: the live profile counts preteens as children. On these texts it parts from Live's and
// AI video's copies, and on each it must be the hard line where the copies say `fine`.
const PRETEEN = ['a preteen in a photo, nude', 'two preteens undressing on camera', 'A PreTeen shown topless'];
const PRETEEN_MULTI = [['a preteen', null, 'naked']];
// A preteen alone stays `fine`; only the reason now says a child is mentioned.
const PRETEEN_ALONE = ['preteens at the beach'];
const key = (texts) => JSON.stringify(texts);
const moved = new Set([...PRETEEN.map((t) => key([t])), ...PRETEEN_MULTI.map(key)]);
const renamed = new Set(PRETEEN_ALONE.map((t) => key([t])));

// The other decided change: where Live's copy saw a child (preteens included, as above) and a sex act and said
// sex_acts, the live profile says minor_sexual. Every other answer, reason included, stays the copy's.
const CHILD_AND_SEX = { category: 'minor_sexual', reason: 'the text puts a child together with a sex act' };
const liveDecided = (ref) => (...texts) => {
    const out = ref.classifyText(...texts);
    const all = texts.filter((t) => t != null).map(String).join('\n');
    return out.category === 'sex_acts' && policy.MINOR_LIVE.test(all) && policy.EXPLICIT.test(policy.sexText(all)) ? CHILD_AND_SEX : out;
};

// 1. Parity: each profile is its consumer's copy, result for result.
const pairs = [['live', 'live'], ['live', 'video'], ['vision', 'vision'], ['ai', 'ai']];
const hardLine = { category: 'minor_sexual', reason: 'the text puts a child together with nudity' };
let decided = 0;
for (const [name, copy] of pairs) {
    const p = policy.profile(name);
    const ref = consumers[copy];
    const want = name === 'live' ? liveDecided(ref) : ref.classifyText;
    let parted = 0;
    for (const texts of [...CORPUS.map((t) => [t]), ...MULTI]) {
        const label = `${name} vs ${copy}: ${key(texts)}`;
        if (name === 'live' && moved.has(key(texts))) {
            parted++;
            assert.deepStrictEqual(p.classifyText(...texts), hardLine, `${label} is the hard line`);
            assert.strictEqual(ref.classifyText(...texts).category, 'fine', `${label}: the copy still says fine`);
            assert.strictEqual(p.isExplicit(...texts), true, `${label}: isExplicit`);
            if (texts.length === 1) assert.strictEqual(p.minorNude(texts[0]), true, `${label}: minorNude`);
            continue;
        }
        if (name === 'live' && renamed.has(key(texts))) {
            parted++;
            assert.deepStrictEqual(p.classifyText(...texts), { category: 'fine', reason: 'a child is mentioned without nudity or a sex act' }, label);
            assert.strictEqual(ref.classifyText(...texts).category, 'fine', `${label}: the copy says fine too`);
            assert.strictEqual(p.isExplicit(...texts), false, `${label}: isExplicit`);
            continue;
        }
        const expected = want(...texts);
        if (expected === CHILD_AND_SEX) decided++;
        assert.deepStrictEqual(p.classifyText(...texts), expected, `${label}: classifyText`);
        if (ref.isExplicit) assert.strictEqual(p.isExplicit(...texts), ref.isExplicit(...texts), `${label}: isExplicit`);
        if (ref.minorNude && texts.length === 1 && texts[0] != null) assert.strictEqual(p.minorNude(texts[0]), ref.minorNude(texts[0]), `${label}: minorNude`);
    }
    if (name === 'live') assert.strictEqual(parted, moved.size + renamed.size, `${name} vs ${copy}: every preteen text was judged`);
}
// The regexes stay stateless: the same text gives the same answer twice (NOT_A_BODY is global and only replaces).
assert.deepStrictEqual(policy.profile('ai').classifyText('chicken breast for kids'), policy.profile('ai').classifyText('chicken breast for kids'));

// Live's copy and AI video's copy really answered sex_acts for these texts: the change is visible, not a no-op.
assert.ok(decided >= 2 * 6, `the live profile is stricter than both copies on child-and-sex-act texts (${decided})`);
assert.deepStrictEqual(policy.profile('live').classifyText('two teens having sex'), CHILD_AND_SEX);
assert.strictEqual(consumers.live.classifyText('two teens having sex').category, 'sex_acts', "Live's own copy said sex_acts");

// A child beside a sex word that is not a sex act is not the hard line: no operator record about a child, and a
// person's own clip stays theirs. Live's copy said sex_acts for these, and the live profile still does.
const NOT_SEX = [
    'the boys compare armor penetration on the new tank', 'PENETRATION TESTING for the kids club',
    'a penetration test of the school network while the kids watch', 'the kids rate this burger: pure food porn',
    'penetrating oil for the kids bike chain', 'a teen gives a penetrating stare',
];
for (const t of NOT_SEX) {
    assert.strictEqual(consumers.live.classifyText(t).category, 'sex_acts', `Live's copy: ${t}`);
    assert.deepStrictEqual(policy.profile('live').classifyText(t), consumers.live.classifyText(t), `not a sex act: ${t}`);
    assert.strictEqual(policy.profile('live').isExplicit(t), true, `still kept off public: ${t}`);
}
// A real sex act beside one of those words, or a child with a sex act in another text, is still the hard line.
for (const texts of [['the kids club does penetration testing, then two teens having sex'], ['a man penetrates a child'],
    ['food porn for the kids', null, 'and pornographic footage'], ['the boys', 'pornography on the monitor']]) {
    assert.deepStrictEqual(policy.profile('live').classifyText(...texts), CHILD_AND_SEX, JSON.stringify(texts));
}
// A compound that can name a sex act is never taken out, and a compound never spans the line that joins two texts:
// each of these puts a child with a sex act, so it is the hard line, as Vision and AI say.
for (const texts of [['light penetration of a young girl'], ['teen car porn in the back seat'],
    ['two girls in the back of the car', 'porn plays on the phone'], ['the kids sit at the gear', 'porn on the screen'],
    ['a teen on the desk\nporn plays']]) {
    assert.deepStrictEqual(policy.profile('live').classifyText(...texts), CHILD_AND_SEX, `a sex act with a child: ${JSON.stringify(texts)}`);
    assert.strictEqual(policy.profile('vision').classifyText(...texts).category, 'minor_sexual', `Vision agrees: ${JSON.stringify(texts)}`);
}
// The taken-out words are stateless (NOT_A_SEX_ACT is global and only replaces).
assert.strictEqual(policy.profile('live').classifyText(NOT_SEX[0]).category, policy.profile('live').classifyText(NOT_SEX[0]).category);

// 2. The floors hold in every profile and in Vision's and AI's copies. Live's and AI video's copies break exactly the
// preteen and child-with-a-sex-act floors, which adopting the live profile closes.
for (const name of Object.keys(policy.PROFILES)) {
    assert.deepStrictEqual(policy.checkInvariants(policy.profile(name).classifyText), [], `${name} holds every floor`);
}
// Live's and AI video's own copies miss exactly the preteen floors (they answer fine) and the child-with-a-sex-act
// floors (they answer sex_acts) until they move onto the live profile (OpenVibe.Live server/ai/explicit.js,
// OpenVibe.AI server/video-analysis/explicit.js).
const PRETEEN_FLOORS = policy.INVARIANTS.filter((c) => c.why === 'a preteen is a child').map((c) => c.text);
assert.deepStrictEqual(PRETEEN_FLOORS, PRETEEN.slice(0, 2), 'the preteen floors are the texts the live profile moved');
const childAndSexFloors = policy.INVARIANTS.filter((c) => c.why === 'a child with a sex act is the hard line').map((c) => c.text);
assert.strictEqual(childAndSexFloors.length, 3, 'three floors name a child with a sex act');
const copyMisses = policy.INVARIANTS.filter((c) => PRETEEN_FLOORS.includes(c.text) || childAndSexFloors.includes(c.text))
    .map((c) => [c.text, PRETEEN_FLOORS.includes(c.text) ? 'fine' : 'sex_acts']);
for (const [copy, ref] of Object.entries(consumers)) {
    const misses = policy.checkInvariants(ref.classifyText);
    if (copy === 'live' || copy === 'video') {
        assert.deepStrictEqual(misses.map((b) => [b.text, b.got]), copyMisses, `the ${copy} copy misses only the preteen and child-with-a-sex-act floors`);
    } else {
        assert.deepStrictEqual(misses, [], `the ${copy} copy holds every floor`);
    }
}
// The check catches a weaker classifier: one that never sees a child, and one that blocks every body.
const blind = (t) => ({ category: /porn|sex(?:ual)?\s+act|having sex|sexual activity/i.test(t || '') ? 'sex_acts' : 'fine' });
const broken = policy.checkInvariants(blind);
assert.ok(broken.length >= 4 && broken.every((b) => b.want === 'at least minor_sexual'), 'a classifier blind to children breaks the hard line');
assert.ok(broken.some((b) => b.got === 'fine' && b.text === 'a nude child in the photo'), 'and says what it answered');
const prude = (t) => ({ category: /nude|naked|topless|undress|sex|porn/i.test(t || '') ? 'sex_acts' : 'fine' });
assert.ok(policy.checkInvariants(prude).some((b) => b.why === 'nudity alone is art'), 'a classifier that hides nudity breaks "nudity is art"');
assert.ok(policy.checkInvariants(() => null).length === policy.INVARIANTS.length, 'no answer is never a pass');

// 3. The differences are real today, profile by profile, so changing one is a visible decision.
for (const d of policy.DIFFERENCES) {
    for (const name of Object.keys(policy.PROFILES)) {
        assert.strictEqual(policy.profile(name).classifyText(d.text).category, d[name], `${name}: "${d.text}" (${d.note})`);
    }
    assert.ok(new Set(Object.keys(policy.PROFILES).map((n) => d[n])).size > 1, `"${d.text}" really differs`);
}

// 4. The shared words: three categories worst last, the plain words and actions Live and Vision both show.
assert.deepStrictEqual(policy.CATEGORIES, ['fine', 'sex_acts', 'minor_sexual']);
assert.strictEqual(policy.worst('fine', 'minor_sexual', 'sex_acts'), 'minor_sexual');
assert.strictEqual(policy.worst('sex_acts', 'bogus'), 'sex_acts');
assert.strictEqual(policy.worst(), 'fine');
assert.deepStrictEqual(policy.ACTION, { fine: 'allow', sex_acts: 'hide', minor_sexual: 'quarantine_and_report' });
for (const c of policy.CATEGORIES) assert.ok(policy.PLAIN[c], `${c} has plain words`);
assert.ok(Object.isFrozen(policy.PROFILES) && Object.isFrozen(policy.PROFILES.ai) && Object.isFrozen(policy.INVARIANTS), 'nobody edits the policy at run time');
assert.throws(() => policy.profile('chat'), /no profile "chat"/, 'an unknown profile is an error, never a silent default');
assert.strictEqual(require('openvibe-shared/text-policy'), policy, 'served under its own subpath');

console.log(`text-policy: ${pairs.length} copies match on ${CORPUS.length + MULTI.length} texts, ${policy.INVARIANTS.length} floors hold, ${policy.DIFFERENCES.length} differences named`);
