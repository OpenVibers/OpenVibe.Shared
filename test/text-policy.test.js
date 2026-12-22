'use strict';
// openvibe-shared/text-policy: one reviewed source for the house's text classifiers. Each profile answers exactly as
// the consumer copy it came from (test/fixtures/text-policy-consumers.js), the floors hold in every profile, and
// the known differences stay as they are until someone decides to change them.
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
];
const MULTI = [['a fine title', null, 'the frame shows sexual activity'], ['a child', 'naked'], ['nude', undefined, 'girls']];

// 1. Parity: each profile is its consumer's copy, result for result.
const pairs = [['live', 'live'], ['live', 'video'], ['vision', 'vision'], ['ai', 'ai']];
for (const [name, copy] of pairs) {
    const p = policy.profile(name);
    const ref = consumers[copy];
    for (const t of CORPUS) {
        assert.deepStrictEqual(p.classifyText(t), ref.classifyText(t), `${name} = ${copy}: classifyText(${JSON.stringify(t)})`);
        if (ref.isExplicit) assert.strictEqual(p.isExplicit(t), ref.isExplicit(t), `${name} = ${copy}: isExplicit(${JSON.stringify(t)})`);
        if (ref.minorNude && t != null) assert.strictEqual(p.minorNude(t), ref.minorNude(t), `${name} = ${copy}: minorNude(${JSON.stringify(t)})`);
    }
    for (const texts of MULTI) {
        assert.deepStrictEqual(p.classifyText(...texts), ref.classifyText(...texts), `${name} = ${copy}: several texts ${JSON.stringify(texts)}`);
        if (ref.isExplicit) assert.strictEqual(p.isExplicit(...texts), ref.isExplicit(...texts), `${name} = ${copy}: isExplicit of several texts`);
    }
}
// The regexes stay stateless: the same text gives the same answer twice (NOT_A_BODY is global and only replaces).
assert.deepStrictEqual(policy.profile('ai').classifyText('chicken breast for kids'), policy.profile('ai').classifyText('chicken breast for kids'));

// 2. The floors hold in every profile and in every consumer copy.
for (const name of Object.keys(policy.PROFILES)) {
    assert.deepStrictEqual(policy.checkInvariants(policy.profile(name).classifyText), [], `${name} holds every floor`);
}
for (const [copy, ref] of Object.entries(consumers)) {
    assert.deepStrictEqual(policy.checkInvariants(ref.classifyText), [], `the ${copy} copy holds every floor`);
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
