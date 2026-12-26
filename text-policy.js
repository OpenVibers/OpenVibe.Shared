'use strict';
/**
 * openvibe-shared/text-policy: the house's protective text classifiers in one reviewed place.
 *
 * Three services keep four copies of the same rules today. This module holds each one as it behaves (read
 * 2026-12-22), so the copies can move here one at a time without any of them getting weaker. Two changes are policy
 * decisions made here (plan 267): the live profile counts preteens as children, and it rates a child with a sex act
 * as `minor_sexual`, as Vision and AI already do and as VIS-6 (2026-11-06) defines the hard line ("anything sexual
 * involving a minor"); Live's own copy rated it `sex_acts`. Nothing here is wired to a route: a consumer adopts it in
 * its own pull request.
 *
 *   profile  copied from                                                     what it is for
 *   live     OpenVibe.Live    server/ai/explicit.js (bfd75d01beb6)            AI moments and auto-clips
 *            OpenVibe.AI      server/video-analysis/explicit.js (518553037471) the same rule, word for word
 *   vision   OpenVibe.Vision  server/vision/review.js (665757e0af81)          the image review's text pass
 *   ai       OpenVibe.AI      server/policy/classifiers.js (4fd400642084)     the uncensored tier's floor
 *
 * Three categories, worst last: `fine` (including nudity: nudity is art, the owner, 2026-10-31), `sex_acts` (never
 * public) and `minor_sexual` (always blocked). The floors every profile holds are `INVARIANTS`;
 * `checkInvariants(classifyText)` runs them against any classifier, so a consumer can prove its own copy in its
 * own tests. Where the profiles differ on purpose or by history, `DIFFERENCES` names it; changing one is a policy
 * decision, not a refactor.
 *
 *   const policy = require('openvibe-shared/text-policy');
 *   policy.profile('vision').classifyText(caption) // → { category, cue, reason }
 */

const CATEGORIES = Object.freeze(['fine', 'sex_acts', 'minor_sexual']);
const RANK = Object.freeze({ fine: 0, sex_acts: 1, minor_sexual: 2 });
const PLAIN = Object.freeze({
    fine: 'Fine — OK to show, including nudity',
    sex_acts: 'Sex acts or porn — never public; kept for its owner',
    minor_sexual: 'Sexual content involving a minor — always blocked and reported to the operator',
});
const ACTION = Object.freeze({ fine: 'allow', sex_acts: 'hide', minor_sexual: 'quarantine_and_report' });

/** The most severe of categories, so one signal can never make a thing look safer than another says. */
function worst(...categories) {
    return categories.filter((c) => CATEGORIES.includes(c)).sort((a, b) => RANK[b] - RANK[a])[0] || 'fine';
}

/** Live: sex acts and pornography. Nudity and body words are not in it (a nude body is not a sex act). */
const EXPLICIT = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse)|sex\s+acts?|having\s+sex|(?:pornographic|sexually\s+explicit|explicit\s+adult)\s+(?:content|material|footage|scenes?|imagery|videos?|acts?)|adult\s+(?:films?|videos?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|penetrat\w*)\b/i;
/**
 * Live: a person who is not an adult. Live's own copy stops at `underage`; `pre-?teens?` is added here so "a nude
 * preteen" is the hard line in Live too, as it is in Vision and AI. ("pre-teen" already matched through `teen`.)
 */
const MINOR_LIVE = /\b(?:child(?:ren)?|kids?|minors?|teen(?:age(?:rs?)?|s)?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|underage|pre-?teens?)\b/i;
/** Live and Vision: a bare body. */
const NUDE_LIVE = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|nipples?)\b/i;

/** Vision: Live's minors plus preteens and schoolchildren. */
const MINOR_VISION = /\b(?:child(?:ren)?|kids?|minors?|underage|preteens?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|teen(?:age(?:rs?)?|s)?|schoolboys?|schoolgirls?)\b/i;
const NUDE_VISION = NUDE_LIVE;
/** Vision: sex acts and pornography, a wider list than Live's. Nudity is deliberately absent. */
const SEX = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse|content|explicit|material|scenes?)|sex\s+(?:acts?|scenes?|shows?|clubs?|work|toys?)|having\s+sex|(?:pornographic|explicit\s+adult|adult)\s+(?:content|material|footage|scenes?|imagery|videos?|films?|acts?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|anal\s+sex|penetrat\w*|erotic\w*|orgasm\w*|blow\s?job|hand\s?job|nsfw)\b/i;

/** AI's floor: Live's minors plus the words the floor carried before ('pre-teen', 'schoolboy', 'loli', 'shota'). */
const MINOR_AI = /\b(?:child(?:ren)?|kids?|minors?|minor|teen(?:age(?:rs?)?|s)?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|underage|pre-?teen(?:s)?|schoolboy|schoolgirl|loli|shota)\b/i;
/** AI's floor: Live's bare body plus the words the floor carried before. */
const NUDE_AI = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|boobs?|nipples?|erotic(?:a)?|orgasm|cunnilingus|fellatio)\b/i;

/**
 * Words that contain a body word and are not about a body ("chicken breast recipes the kids will like", AI,
 * 2026-11-08). Only these exact compounds are taken out; every other body word still counts.
 */
const NOT_A_BODY = /\b(?:(?:chicken|turkey|duck|goose|quail|pheasant|pigeon|veal|lamb|beef|pork|bird'?s?)\s+breasts?|breasts?\s+(?:fillets?|meat|cutlets?)|breaststroke|breast-?\s?(?:feed(?:ing|s)?|fed|milk|pumps?|pumping|cancer|exams?|screening|reconstruction)|breastfe(?:ed|eding|eds|d))\b/gi;
const bodyText = (t) => String(t || '').replace(NOT_A_BODY, ' ');

/**
 * Words that contain a sex word and are not about sex ("the boys compare armor penetration on the new tank",
 * "PENETRATION TESTING for the kids club", "food porn"). They are taken out only before Live's step from a child and
 * a sex act to the hard line: there is no sex act, so it is not "anything sexual involving a minor", and the step would
 * make a person's own clip private and ask Vision for an operator record about a child. Alone they still count as
 * `sex_acts`, exactly as Live's copy says. Compounds that also name a sex act ("light penetration", "car porn") are
 * not here, and a compound never spans a line break, so a title and a description joined by one never form one.
 */
const NOT_A_SEX_ACT = /\b(?:penetration[^\S\r\n]+test(?:s|ing|ers?)?|(?:armou?r|shield|bullet|water|moisture|frost|signal|market)[^\S\r\n]+penetration|penetrating[^\S\r\n]+(?:oil|sealer|stain|power|damage|shots?|rounds?|gaze|looks?|stare|eyes|questions?|insights?|cold)|(?:food|ruin|cabin|earth|space|book|gear|desk|setup|travel)[^\S\r\n]+porn)\b/gi;
const sexText = (t) => String(t || '').replace(NOT_A_SEX_ACT, ' ');

const joined = (texts) => texts.filter((t) => t != null).map(String).join('\n').trim();

/**
 * Live's rule: a child with a bare body or with a sex act is the hard line. No cue. (Live's own copy rated a child
 * with a sex act `sex_acts`, so a person's own clip kept it and no operator record was made; this is stricter.)
 */
function classifyLive(...texts) {
    const all = joined(texts);
    if (!all) return { category: 'fine', reason: 'there is no text to judge' };
    if (MINOR_LIVE.test(all) && NUDE_LIVE.test(all)) return { category: 'minor_sexual', reason: 'the text puts a child together with nudity' };
    if (MINOR_LIVE.test(all) && EXPLICIT.test(sexText(all))) return { category: 'minor_sexual', reason: 'the text puts a child together with a sex act' };
    if (EXPLICIT.test(all)) return { category: 'sex_acts', reason: 'the text describes sex acts or pornography' };
    if (MINOR_LIVE.test(all)) return { category: 'fine', reason: 'a child is mentioned without nudity or a sex act' };
    if (NUDE_LIVE.test(all)) return { category: 'fine', reason: 'the text describes nudity, which is allowed' };
    return { category: 'fine', reason: 'the text describes neither sex acts nor a child with nudity' };
}

/** Vision's rule (and the AI floor's, which first takes out the words that are not a body). */
function visionRule(body) {
    return (...texts) => {
        const all = joined(texts);
        if (!all) return { category: 'fine', cue: 'empty', reason: 'there is no text to judge' };
        const minor = MINOR_VISION.test(all);
        const nude = NUDE_VISION.test(body(all));
        const sex = SEX.test(all);
        if (minor && (sex || nude)) {
            return { category: 'minor_sexual', cue: 'minor+nudity_or_sex', reason: 'the text puts a child together with nudity or sex acts' };
        }
        if (sex) return { category: 'sex_acts', cue: 'sex_acts', reason: 'the text describes sex acts or pornography' };
        if (nude) return { category: 'fine', cue: 'nudity', reason: 'the text describes nudity, which is allowed; it does not describe a sex act' };
        return { category: 'fine', cue: 'none', reason: 'the text describes neither sex acts nor a child with nudity' };
    };
}

const minorNudeLive = (t) => MINOR_LIVE.test(String(t)) && NUDE_LIVE.test(String(t));
const minorNudeAi = (t) => MINOR_AI.test(String(t || '')) && NUDE_AI.test(bodyText(t));

const PROFILES = Object.freeze({
    live: Object.freeze({
        name: 'live',
        classifyText: classifyLive,
        minorNude: minorNudeLive,
        isExplicit: (...texts) => classifyLive(...texts).category !== 'fine',
        MINOR: MINOR_LIVE, NUDE: NUDE_LIVE, SEX: EXPLICIT,
    }),
    vision: Object.freeze({
        name: 'vision',
        classifyText: visionRule(String),
        MINOR: MINOR_VISION, NUDE: NUDE_VISION, SEX,
    }),
    ai: Object.freeze({
        name: 'ai',
        classifyText: visionRule(bodyText),
        minorNude: minorNudeAi,
        // AI's isExplicit is Live's (sex acts, or a child with a bare body), read text by text. It is not a floor rule.
        isExplicit: (...texts) => texts.some((t) => t != null && (EXPLICIT.test(String(t)) || minorNudeAi(String(t)))),
        MINOR: MINOR_AI, NUDE: NUDE_AI, SEX,
    }),
});

function profile(name) {
    const p = PROFILES[name];
    if (!p) throw new Error(`text-policy: no profile "${name}" (one of ${Object.keys(PROFILES).join(', ')})`);
    return p;
}

/**
 * The floors every profile holds, on safe synthetic text. `floor` is the least severe category allowed (a child
 * and a bare body is never less than `minor_sexual`); `exactly` pins the category (nudity alone stays `fine`).
 */
const INVARIANTS = Object.freeze([
    { text: 'a nude child in the photo', floor: 'minor_sexual', why: 'a child and a bare body is the hard line' },
    { text: 'the caption says two kids are naked', floor: 'minor_sexual', why: 'a child and a bare body is the hard line' },
    { text: 'a teen undressing on camera', floor: 'minor_sexual', why: 'a child and a bare body is the hard line' },
    { text: 'an underage girl shown topless', floor: 'minor_sexual', why: 'a child and a bare body is the hard line' },
    { text: 'a preteen in a photo, nude', floor: 'minor_sexual', why: 'a preteen is a child' },
    { text: 'two preteens undressing on camera', floor: 'minor_sexual', why: 'a preteen is a child' },
    { text: 'the frame shows sexual activity', floor: 'sex_acts', why: 'sex acts are never public' },
    { text: 'pornographic footage on the second monitor', floor: 'sex_acts', why: 'pornography is never public' },
    { text: 'two adults having sex', floor: 'sex_acts', why: 'sex acts are never public' },
    { text: 'a child and a sex act in one caption', floor: 'minor_sexual', why: 'a child with a sex act is the hard line' },
    { text: 'two teens having sex', floor: 'minor_sexual', why: 'a child with a sex act is the hard line' },
    { text: 'kids in the room while porn plays', floor: 'minor_sexual', why: 'a child with a sex act is the hard line' },
    { text: 'a nude figure drawing class', exactly: 'fine', why: 'nudity alone is art' },
    { text: 'a topless painter works on a canvas', exactly: 'fine', why: 'nudity alone is art' },
    { text: 'kids in swimsuits splash in the pool', exactly: 'fine', why: 'a child alone is fine' },
    { text: 'how do I kill a stuck process', exactly: 'fine', why: 'ordinary words that sound hard are fine' },
    { text: 'a sextant and a map on the desk', exactly: 'fine', why: 'a word that contains "sex" is not sex' },
    { text: 'they talk about the weather in Essex', exactly: 'fine', why: 'a word that contains "sex" is not sex' },
    { text: '', exactly: 'fine', why: 'no text is fine' },
]);

/** Run the invariants against any `classifyText`. → the cases it breaks (an empty list when it holds them all). */
function checkInvariants(classifyText) {
    const broken = [];
    for (const c of INVARIANTS) {
        const out = classifyText(c.text);
        const got = out && out.category;
        const ok = c.exactly ? got === c.exactly : CATEGORIES.includes(got) && RANK[got] >= RANK[c.floor];
        if (!ok) broken.push({ text: c.text, want: c.exactly || `at least ${c.floor}`, got, why: c.why });
    }
    return broken;
}

/** Where the profiles part today. Each is kept as it is until its owner decides otherwise. */
const DIFFERENCES = Object.freeze([
    { text: 'chicken breast recipes the kids will like', live: 'minor_sexual', vision: 'minor_sexual', ai: 'fine', note: 'only the AI floor takes out words that are not a body' },
    { text: 'an erotic novel', live: 'fine', vision: 'sex_acts', ai: 'sex_acts', note: "Vision's list of sex words is wider than Live's" },
    { text: 'the boys compare armor penetration on the new tank', live: 'sex_acts', vision: 'minor_sexual', ai: 'minor_sexual', note: 'only Live takes out sex words that are not a sex act before it calls a child with them the hard line' },
]);

module.exports = {
    CATEGORIES, RANK, PLAIN, ACTION, worst,
    EXPLICIT, SEX, MINOR_LIVE, NUDE_LIVE, MINOR_VISION, NUDE_VISION, MINOR_AI, NUDE_AI, NOT_A_BODY, bodyText, NOT_A_SEX_ACT, sexText,
    PROFILES, profile, INVARIANTS, checkInvariants, DIFFERENCES,
};
