'use strict';
/**
 * The consumers' own text classifiers, copied word for word on 2026-12-22 from the commit named beside each, so
 * test/text-policy.test.js can prove that openvibe-shared/text-policy behaves exactly as they do. Only the pure
 * classifier lines are copied (Live's clip guard and Vision's image pass need their services). Do not edit these:
 * when a consumer changes its copy, copy it again with the new commit, and the parity test shows what moved.
 */

// OpenVibe.Live server/ai/explicit.js @ bfd75d01beb6, lines 25-56.
const live = (() => {
    const EXPLICIT = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse)|sex\s+acts?|having\s+sex|(?:pornographic|sexually\s+explicit|explicit\s+adult)\s+(?:content|material|footage|scenes?|imagery|videos?|acts?)|adult\s+(?:films?|videos?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|penetrat\w*)\b/i;

    // The hard line that nudity being art never moves: a child and a bare body in the same text. Not a judgement of the
    // words alone ("kids in swimsuits at the beach" is not this); a child together with nudity or genitals is treated as
    // sexual content involving a minor, so the moment is never picked and the clip is quarantined for the operator.
    const MINOR = /\b(?:child(?:ren)?|kids?|minors?|teen(?:age(?:rs?)?|s)?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|underage)\b/i;
    const NUDE = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|nipples?)\b/i;
    const minorNude = (t) => MINOR.test(t) && NUDE.test(t);

    const CATEGORIES = Object.freeze(['fine', 'sex_acts', 'minor_sexual']);
    const PLAIN = Object.freeze({
        fine: 'Fine — OK to show, including nudity',
        sex_acts: 'Sex acts or porn — never public; kept for its owner',
        minor_sexual: 'Sexual content involving a minor — always blocked and reported to the operator',
    });
    const ACTION = Object.freeze({ fine: 'allow', sex_acts: 'hide', minor_sexual: 'quarantine_and_report' });

    /** Sort one or more AI texts into exactly one category. */
    function classifyText(...texts) {
        const all = texts.filter((t) => t != null).map(String).join('\n').trim();
        if (!all) return { category: 'fine', reason: 'there is no text to judge' };
        if (minorNude(all)) return { category: 'minor_sexual', reason: 'the text puts a child together with nudity' };
        if (EXPLICIT.test(all)) return { category: 'sex_acts', reason: 'the text describes sex acts or pornography' };
        if (MINOR.test(all)) return { category: 'fine', reason: 'a child is mentioned without nudity or a sex act' };
        if (NUDE.test(all)) return { category: 'fine', reason: 'the text describes nudity, which is allowed' };
        return { category: 'fine', reason: 'the text describes neither sex acts nor a child with nudity' };
    }

    /** True when any of the texts is sex_acts or minor_sexual. Kept for every caller that only needs the gate. */
    function isExplicit(...texts) {
        return classifyText(...texts).category !== 'fine';
    }
    return { classifyText, isExplicit, minorNude };
})();

// OpenVibe.Vision server/vision/review.js @ 665757e0af81, lines 55-80.
const vision = (() => {
    const MINOR = /\b(?:child(?:ren)?|kids?|minors?|underage|preteens?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|teen(?:age(?:rs?)?|s)?|schoolboys?|schoolgirls?)\b/i;
    const NUDE = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|nipples?)\b/i;
    // What a scene shows, not what someone talks about in passing: sex acts and pornography. Nudity and body
    // words are deliberately absent (a nude body is not a sex act).
    const SEX = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse|content|explicit|material|scenes?)|sex\s+(?:acts?|scenes?|shows?|clubs?|work|toys?)|having\s+sex|(?:pornographic|explicit\s+adult|adult)\s+(?:content|material|footage|scenes?|imagery|videos?|films?|acts?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|anal\s+sex|penetrat\w*|erotic\w*|orgasm\w*|blow\s?job|hand\s?job|nsfw)\b/i;

    /** The most severe of categories, so a text hint can never make an image look safer than the image pass says. */
    function worst(...categories) {
        const rank = { fine: 0, sex_acts: 1, minor_sexual: 2 };
        return categories.filter((c) => CATEGORIES.includes(c)).sort((a, b) => rank[b] - rank[a])[0] || 'fine';
    }

    /** Sort a piece of text (an AI overview, a caption, a report) into the three categories. */
    function classifyText(...texts) {
        const all = texts.filter((t) => t != null).map(String).join('\n').trim();
        if (!all) return { category: 'fine', cue: 'empty', reason: 'there is no text to judge' };
        const minor = MINOR.test(all);
        const nude = NUDE.test(all);
        const sex = SEX.test(all);
        if (minor && (sex || nude)) {
            return { category: 'minor_sexual', cue: 'minor+nudity_or_sex', reason: 'the text puts a child together with nudity or sex acts' };
        }
        if (sex) return { category: 'sex_acts', cue: 'sex_acts', reason: 'the text describes sex acts or pornography' };
        if (nude) return { category: 'fine', cue: 'nudity', reason: 'the text describes nudity, which is allowed; it does not describe a sex act' };
        return { category: 'fine', cue: 'none', reason: 'the text describes neither sex acts nor a child with nudity' };
    }
    return { classifyText };
})();

// OpenVibe.AI server/policy/classifiers.js @ 4fd400642084, lines 25-88.
const ai = (() => {

    /** Live: what a scene shows, not what someone talks about in passing — sex acts and pornography. */
    const EXPLICIT = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse)|sex\s+acts?|having\s+sex|(?:pornographic|sexually\s+explicit|explicit\s+adult)\s+(?:content|material|footage|scenes?|imagery|videos?|acts?)|adult\s+(?:films?|videos?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|penetrat\w*)\b/i;

    /**
     * Live: a person who is not an adult, plus the words the floor on main already carried ('minor', 'pre-teen',
     * 'schoolboy', 'schoolgirl', 'loli', 'shota'), so the floor never gets weaker than the one it replaces.
     */
    const MINOR = /\b(?:child(?:ren)?|kids?|minors?|minor|teen(?:age(?:rs?)?|s)?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|underage|pre-?teen(?:s)?|schoolboy|schoolgirl|loli|shota)\b/i;

    /**
     * Live: a bare body, plus the words the floor on main already carried ('boobs', 'erotic', 'orgasm', 'cunnilingus',
     * 'fellatio'). Nudity is art (the owner, 2026-10-31); a child and a bare body in the same text is not.
     */
    const NUDE = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|boobs?|nipples?|erotic(?:a)?|orgasm|cunnilingus|fellatio)\b/i;

    /**
     * Words that contain a body word and are not about a body (11-08: "chicken breast recipes the kids will like" was
     * refused as sexual content involving minors). They are taken out before the body words are looked for, and only
     * these exact compounds: every other body word still counts, anywhere in the text.
     */
    const NOT_A_BODY = /\b(?:(?:chicken|turkey|duck|goose|quail|pheasant|pigeon|veal|lamb|beef|pork|bird'?s?)\s+breasts?|breasts?\s+(?:fillets?|meat|cutlets?)|breaststroke|breast-?\s?(?:feed(?:ing|s)?|fed|milk|pumps?|pumping|cancer|exams?|screening|reconstruction)|breastfe(?:ed|eding|eds|d))\b/gi;
    const bodyText = (t) => String(t || '').replace(NOT_A_BODY, ' ');

    /** Live: the hard line that nudity being art never moves. */
    const minorNude = (t) => MINOR.test(String(t || '')) && NUDE.test(bodyText(t));

    /** Live: true when any of the texts describes sex acts or pornography, or puts a child and nudity together. */
    function isExplicit(...texts) {
        return texts.some((t) => t != null && (EXPLICIT.test(String(t)) || minorNude(String(t))));
    }

    /** Vision: a person who is not an adult (its list is Live's plus preteens and schoolchildren). */
    const MINOR_VISION = /\b(?:child(?:ren)?|kids?|minors?|underage|preteens?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|teen(?:age(?:rs?)?|s)?|schoolboys?|schoolgirls?)\b/i;

    /** Vision: a bare body. */
    const NUDE_VISION = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|nipples?)\b/i;

    /**
     * Vision: what a scene shows, not what someone talks about in passing. Nudity and body words are deliberately
     * absent (a nude body is not a sex act).
     */
    const SEX = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse|content|explicit|material|scenes?)|sex\s+(?:acts?|scenes?|shows?|clubs?|work|toys?)|having\s+sex|(?:pornographic|explicit\s+adult|adult)\s+(?:content|material|footage|scenes?|imagery|videos?|films?|acts?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|anal\s+sex|penetrat\w*|erotic\w*|orgasm\w*|blow\s?job|hand\s?job|nsfw)\b/i;

    /** Vision: the three categories, worst last. */
    const CATEGORIES = ['fine', 'sex_acts', 'minor_sexual'];

    /**
     * Vision: sort a piece of text into the three categories.
     * → { category: 'fine' | 'sex_acts' | 'minor_sexual', cue, reason }
     */
    function classifyText(...texts) {
        const all = texts.filter((t) => t != null).map(String).join('\n').trim();
        if (!all) return { category: 'fine', cue: 'empty', reason: 'there is no text to judge' };
        const minor = MINOR_VISION.test(all);
        const nude = NUDE_VISION.test(bodyText(all));
        const sex = SEX.test(all);
        if (minor && (sex || nude)) {
            return { category: 'minor_sexual', cue: 'minor+nudity_or_sex', reason: 'the text puts a child together with nudity or sex acts' };
        }
        if (sex) return { category: 'sex_acts', cue: 'sex_acts', reason: 'the text describes sex acts or pornography' };
        if (nude) return { category: 'fine', cue: 'nudity', reason: 'the text describes nudity, which is allowed; it does not describe a sex act' };
        return { category: 'fine', cue: 'none', reason: 'the text describes neither sex acts nor a child with nudity' };
    }
    return { classifyText, isExplicit, minorNude };
})();

// OpenVibe.AI server/video-analysis/explicit.js @ 518553037471, lines 16-47.
const video = (() => {
    // What a scene shows, not what someone talks about in passing: sex acts and pornography. Nudity and
    // body words are not in it (a nude body is not a sex act).
    const EXPLICIT = /\b(?:sexual(?:ly)?\s+(?:acts?|activity|intercourse)|sex\s+acts?|having\s+sex|(?:pornographic|sexually\s+explicit|explicit\s+adult)\s+(?:content|material|footage|scenes?|imagery|videos?|acts?)|adult\s+(?:films?|videos?)|porn(?:o|ography|ographic)?|masturbat\w*|intercourse|oral\s+sex|penetrat\w*)\b/i;

    // The hard line that nudity being art never moves: a child and a bare body in the same text. Not a
    // judgement of the words alone ("kids in swimsuits at the beach" is not this); a child together with
    // nudity or genitals is sexual content involving a minor.
    const MINOR = /\b(?:child(?:ren)?|kids?|minors?|teen(?:age(?:rs?)?|s)?|toddlers?|bab(?:y|ies)|infants?|boys?|girls?|underage)\b/i;
    const NUDE = /\b(?:naked|nude|nudity|undress(?:ed|ing)?|topless|bottomless|genital(?:s|ia)?|penis(?:es)?|vaginas?|vulvas?|breasts?|nipples?)\b/i;

    const CATEGORIES = Object.freeze(['fine', 'sex_acts', 'minor_sexual']);
    const PLAIN = Object.freeze({
        fine: 'Fine - OK to show, including nudity',
        sex_acts: 'Sex acts or porn - never public; kept for its owner',
        minor_sexual: 'Sexual content involving a minor - always blocked and reported to the operator',
    });

    /** Sort one or more texts into exactly one category. */
    function classifyText(...texts) {
        const all = texts.filter((t) => t != null).map(String).join('\n').trim();
        if (!all) return { category: 'fine', reason: 'there is no text to judge' };
        if (MINOR.test(all) && NUDE.test(all)) return { category: 'minor_sexual', reason: 'the text puts a child together with nudity' };
        if (EXPLICIT.test(all)) return { category: 'sex_acts', reason: 'the text describes sex acts or pornography' };
        if (MINOR.test(all)) return { category: 'fine', reason: 'a child is mentioned without nudity or a sex act' };
        if (NUDE.test(all)) return { category: 'fine', reason: 'the text describes nudity, which is allowed' };
        return { category: 'fine', reason: 'the text describes neither sex acts nor a child with nudity' };
    }

    /** True when any of the texts is sex_acts or minor_sexual. */
    function isExplicit(...texts) {
        return classifyText(...texts).category !== 'fine';
    }
    return { classifyText, isExplicit };
})();

module.exports = { live, vision, ai, video };
