'use strict';
/**
 * openvibe-shared/analytics/clients — what a person's browser is, from its user agent (4.399.0; the owner, 12-11:
 * "country and browser and other metadata too for a more comprehensive analytics suite across all our websites and
 * services"). Every site's analytics (privacy.parseUserAgent, uaClass) and Report's traffic of every site read browsers
 * the same way, here.
 *
 * The parser this replaces counted every iPhone as a Mac (an iPhone's agent says "like Mac OS X" and macOS was asked
 * first), Chrome and Firefox on an iPhone as Safari, Samsung Internet as Chrome, an Android tablet as a phone, and every
 * app's built-in browser (Instagram, Facebook, TikTok …) as Chrome or Safari, and kept no versions.
 *
 *   clientOf(ua) → { browser, version, os, device, app }
 *     browser  chrome | safari | firefox | edge | samsung | opera | yandex | ucbrowser | webview | ie | other | unknown
 *     version  the browser's major version ('131'), or '' when it does not say
 *     os       ios | ipados | android | windows | macos | chromeos | linux | other | unknown
 *     device   phone | tablet | desktop | unknown
 *     app      the app whose built-in browser it is (instagram, facebook, tiktok, snapchat, x, linkedin, discord, line,
 *              wechat, google, pinterest, reddit, telegram), or ''
 *   BROWSERS, SYSTEMS, DEVICES, APPS   the names, for labels: { chrome: 'Chrome', … }
 */

const APPS = [
    [/Instagram/i, 'instagram'], [/FBAN|FBAV|FB_IAB|FBIOS|\[FB/i, 'facebook'], [/musical_ly|TikTok|BytedanceWebview|trill_/i, 'tiktok'],
    [/Snapchat/i, 'snapchat'], [/TwitterAndroid|Twitter for i/i, 'x'], [/LinkedInApp/i, 'linkedin'], [/Discord/i, 'discord'],
    [/\bLine\/\d/, 'line'], [/MicroMessenger/i, 'wechat'], [/\bGSA\/\d/, 'google'], [/Pinterest/i, 'pinterest'], [/\bReddit\//i, 'reddit'],
    [/Telegram/i, 'telegram'],
];

// First match wins: the specific Chromium browsers before Chrome, Chrome before Safari (Chrome's agent says Safari too).
const FAMILIES = [
    ['edge', /\bEdg(?:e|A|iOS)?\/(\d+)/],
    ['opera', /\bOPR\/(\d+)|\bOPiOS\/(\d+)|\bOPT\/(\d+)|\bOpera\/(\d+)/],
    ['samsung', /\bSamsungBrowser\/(\d+)/],
    ['yandex', /\bYaBrowser\/(\d+)/],
    ['ucbrowser', /\bUCBrowser\/(\d+)/],
    ['firefox', /\bFxiOS\/(\d+)|\bFirefox\/(\d+)/],
    ['chrome', /\bCriOS\/(\d+)/],
    ['ie', /\bMSIE (\d+)|Trident\/.*\brv:(\d+)/],
];

const first = (m) => (m ? (m.slice(1).find((x) => x != null) || '') : '');

function osOf(ua) {
    if (/\b(iPhone|iPod)\b/.test(ua)) return 'ios';
    if (/\biPad\b/.test(ua)) return 'ipados';
    if (/\bAndroid\b/.test(ua)) return 'android';
    if (/\bCrOS\b/.test(ua)) return 'chromeos';
    if (/\bWindows\b/.test(ua)) return 'windows';
    if (/\bMacintosh\b|\bMac OS X\b/.test(ua)) return 'macos';
    if (/\bLinux\b|\bX11\b/.test(ua)) return 'linux';
    return 'other';
}

function deviceOf(ua, os) {
    if (os === 'ios') return 'phone';
    if (os === 'ipados' || /\b(Tablet|Kindle|Silk|PlayBook)\b/i.test(ua)) return 'tablet';
    if (os === 'android') return /\bMobile\b/.test(ua) ? 'phone' : 'tablet';
    if (/\bMobi|Windows Phone/i.test(ua)) return 'phone';
    return 'desktop';
}

const MAX_UA_LENGTH = 512;

function clientOf(ua) {
    const s = ua == null ? '' : String(ua).slice(0, MAX_UA_LENGTH);
    if (!s.trim()) return { browser: 'unknown', version: '', os: 'unknown', device: 'unknown', app: '' };
    const os = osOf(s);
    const device = deviceOf(s, os);
    const appHit = APPS.find(([rx]) => rx.test(s));
    const app = appHit ? appHit[1] : '';
    for (const [name, rx] of FAMILIES) {
        const m = rx.exec(s);
        if (m) return { browser: name, version: first(m), os, device, app };
    }
    // Chromium: Android's WebView (an app's page) says "; wv)"; otherwise Chrome.
    const chrome = /\b(?:Chrome|Chromium)\/(\d+)/.exec(s);
    if (chrome) return { browser: /; wv\)/.test(s) ? 'webview' : 'chrome', version: chrome[1], os, device, app };
    // Safari says Version/…; an iPhone app's page (WKWebView) has AppleWebKit without Safari's own words.
    const safari = /\bVersion\/(\d+)[\d.]*(?: Mobile\/\S+)? Safari\//.exec(s);
    if (safari) return { browser: 'safari', version: safari[1], os, device, app };
    if (/AppleWebKit\//.test(s) && (os === 'ios' || os === 'ipados')) {
        const v = /\bOS (\d+)[_\d]* like Mac OS X/.exec(s);
        return { browser: 'webview', version: v ? v[1] : '', os, device, app };
    }
    return { browser: 'other', version: '', os, device, app };
}

const BROWSERS = Object.freeze({ chrome: 'Chrome', safari: 'Safari', firefox: 'Firefox', edge: 'Edge', samsung: 'Samsung Internet', opera: 'Opera',
    yandex: 'Yandex', ucbrowser: 'UC Browser', webview: 'App web view', ie: 'Internet Explorer', other: 'Other', unknown: 'Unknown' });
const SYSTEMS = Object.freeze({ ios: 'iOS', ipados: 'iPadOS', android: 'Android', windows: 'Windows', macos: 'macOS', chromeos: 'ChromeOS', linux: 'Linux',
    other: 'Other', unknown: 'Unknown' });
const DEVICES = Object.freeze({ phone: 'Phone', tablet: 'Tablet', desktop: 'Computer', unknown: 'Unknown' });
const APP_NAMES = Object.freeze({ instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', snapchat: 'Snapchat', x: 'X', linkedin: 'LinkedIn',
    discord: 'Discord', line: 'LINE', wechat: 'WeChat', google: 'Google app', pinterest: 'Pinterest', reddit: 'Reddit', telegram: 'Telegram' });

module.exports = { clientOf, BROWSERS, SYSTEMS, DEVICES, APPS: APP_NAMES };
