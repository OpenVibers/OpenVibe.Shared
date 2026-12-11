'use strict';
// 4.397.0 (the owner, 12-11: "separate bot traffic from humans … detecting different bot types, Google bots or OpenAI"):
// every site's analytics sorts requests with the shared list (analytics/agents.js, moved from Report), so a kind of bot
// is recorded, and the crawlers the old list missed (PerplexityBot, Meta's AI crawler, OAI-SearchBot …) are not people.
const assert = require('assert');
const privacy = require('../analytics/privacy');
const agents = require('../analytics/agents');
const kind = (ua) => { const r = privacy.classifyRequest({ headers: { 'user-agent': ua }, path: '/' }); return r.isBot ? `${r.botType}:${r.botName}` : 'person'; };

assert.strictEqual(kind('Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)'), 'ai_crawler:GPTBot');
assert.strictEqual(kind('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)'), 'ai_crawler:PerplexityBot');
assert.strictEqual(kind('meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)'), 'ai_crawler:Meta AI crawler');
assert.strictEqual(kind('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)'), 'ai_assistant:ChatGPT-User');
assert.strictEqual(kind('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), 'search:Googlebot');
assert.strictEqual(kind('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'), 'preview:Facebook preview');
assert.strictEqual(kind('curl/8.5.0'), 'script:curl');
assert.strictEqual(kind(''), 'no_useragent:null');
assert.strictEqual(kind('Mozilla/5.0 (Linux; Android 16; V2454DA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), 'person');
assert.strictEqual(kind('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'), 'person');
// Every kind a site records is one Report names, and fits the analytics bot family's shape.
for (const [, who] of agents.ROWS) {
    assert.ok(agents.WHO[who], `a kind Report names: ${who}`);
    assert.ok(/^[a-z0-9_]{1,32}$/.test(who), `a bot family name: ${who}`);
}
assert.strictEqual(require('../analytics').agents, agents, 'openvibe-shared/analytics exports the list');
console.log('analytics-bot-kinds: one list of bots for every site; the crawlers the old list missed are bots');
