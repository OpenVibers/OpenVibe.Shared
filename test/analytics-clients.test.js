'use strict';
// analytics/clients (4.399.0): one reader of browsers for every site and Report. The old parser counted every iPhone as
// a Mac, Chrome and Firefox on an iPhone as Safari, Samsung Internet as Chrome, an Android tablet as a phone and every
// app's built-in browser as Chrome or Safari (the owner, 12-11: "country and browser and other metadata too for a more
// comprehensive analytics suite across all our websites").
const assert = require('assert');
const { clientOf, BROWSERS, SYSTEMS, DEVICES, APPS } = require('../analytics/clients');
const { parseUserAgent, uaClass } = require('../analytics/privacy');

const UA = {
    iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
    iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; en_US)',
    iphoneApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    ipad: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    androidChrome: 'Mozilla/5.0 (Linux; Android 16; V2454DA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    tiktok: 'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 trill_330004 BytedanceWebview/d8a21c6',
    facebook: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.40.108;]',
    webview: 'Mozilla/5.0 (Linux; Android 12; SM-A125F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.6045.163 Mobile Safari/537.36',
    winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70',
    macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0',
    linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
    chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    opera: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
    ie: 'Mozilla/5.0 (Windows NT 10.0; Trident/7.0; rv:11.0) like Gecko',
};
const c = (k) => { const x = clientOf(UA[k]); return `${x.browser} ${x.version} ${x.os} ${x.device}${x.app ? ` in ${x.app}` : ''}`; };
assert.strictEqual(c('iphoneSafari'), 'safari 18 ios phone', 'an iPhone is an iPhone, not a Mac');
assert.strictEqual(c('iphoneChrome'), 'chrome 131 ios phone', 'Chrome on an iPhone');
assert.strictEqual(c('iphoneFirefox'), 'firefox 133 ios phone');
assert.strictEqual(c('iphoneInstagram'), 'webview 18 ios phone in instagram', "Instagram's built-in browser");
assert.strictEqual(c('iphoneApp'), 'webview 17 ios phone', "an app's page on an iPhone");
assert.strictEqual(c('ipad'), 'safari 17 ipados tablet');
assert.strictEqual(c('androidChrome'), 'chrome 131 android phone', "@thedonald's Vivo");
assert.strictEqual(c('androidTablet'), 'chrome 130 android tablet', 'an Android tablet is not a phone');
assert.strictEqual(c('samsung'), 'samsung 26 android phone', 'Samsung Internet, not Chrome');
assert.strictEqual(c('tiktok'), 'webview 120 android phone in tiktok');
assert.strictEqual(c('facebook'), 'webview 131 android phone in facebook');
assert.strictEqual(c('webview'), 'webview 119 android phone');
assert.strictEqual(c('winChrome'), 'chrome 131 windows desktop');
assert.strictEqual(c('winEdge'), 'edge 131 windows desktop');
assert.strictEqual(c('macSafari'), 'safari 18 macos desktop');
assert.strictEqual(c('macFirefox'), 'firefox 133 macos desktop');
assert.strictEqual(c('linuxFirefox'), 'firefox 133 linux desktop');
assert.strictEqual(c('chromebook'), 'chrome 131 chromeos desktop');
assert.strictEqual(c('opera'), 'opera 115 windows desktop');
assert.strictEqual(c('ie'), 'ie 11 windows desktop');
assert.deepStrictEqual(clientOf(''), { browser: 'unknown', version: '', os: 'unknown', device: 'unknown', app: '' });
assert.deepStrictEqual(clientOf(null), { browser: 'unknown', version: '', os: 'unknown', device: 'unknown', app: '' });
// Every name has a label.
for (const k of Object.keys(UA)) {
    const x = clientOf(UA[k]);
    assert.ok(BROWSERS[x.browser] && SYSTEMS[x.os] && DEVICES[x.device] && (!x.app || APPS[x.app]), `labels for ${k}`);
}
// Every site's parseUserAgent reads the same way, with the stored names kept (mobile, ios) and the app named.
assert.deepStrictEqual(parseUserAgent(UA.iphoneSafari), { device: 'mobile', browser: 'safari', os: 'ios', version: '18', app: '' });
assert.deepStrictEqual(parseUserAgent(UA.ipad), { device: 'tablet', browser: 'safari', os: 'ios', version: '17', app: '' });
assert.strictEqual(parseUserAgent(UA.facebook).browser, 'facebook');
assert.strictEqual(uaClass(UA.samsung), 'samsung/android/mobile', 'the stored class');
assert.strictEqual(uaClass(UA.iphoneInstagram), 'instagram/ios/mobile');
assert.strictEqual(uaClass('instagram/ios/mobile'), 'instagram/ios/mobile', 'a class maps to itself');
console.log('analytics-clients: browsers, systems and devices read right, the same on every site');
