'use strict';
// Pure rendering checks. No routing, credentials, or requests.
const assert = require('node:assert/strict');
const { searchMarkdown } = require('../agent-layer');

const row = (scope, ok, extra = {}) => ({ scope, ok, ...extra });
const report = (scopes, explain) => searchMarkdown('example', [],
    explain === undefined ? { results: [] } : { results: [], route: { explain } }, { scopes });
const scenarios = [
    ['legacy response without scope receipts', report(['network', 'web']),
        [/did not confirm which scopes ran/, /Not reported by Search: network, web/], [/No public passages matched/]],
    ['empty receipt list with private scope', report(['mine'], []),
        [/did not confirm which scopes ran/, /Not reported by Search: mine/], [/mine matched nothing/, /Sign in/]],
    ['incomplete receipt', report(['network', 'web'], [row('network', undefined)]),
        [/did not confirm which scopes ran/, /Not reported by Search: network, web/], [/No public passages matched/]],
    ['unnamed receipt', report(['network'], [row(undefined, true)]),
        [/did not confirm which scopes ran/, /Not reported by Search: network/], [/No public passages matched/]],
    ['verified public empty', report(['network'], [row('network', true, { count: 0 })]),
        [/No public passages matched this query/], [/Not reported/, /did not confirm/]],
    ['verified public empty, personal unknown', report(['network', 'mine'], [row('network', true, { count: 0 })]),
        [/No public passages matched this query/, /Not reported by Search: mine/],
        [/only public, published pages are searchable/, /mine matched nothing/]],
    ['verified personal empty', report(['mine'], [row('mine', true, { count: 0 })]),
        [/mine matched nothing/], [/No public passages matched/, /Not reported/]],
    ['verified public and personal empty', report(['mine', 'network'], [row('network', true), row('mine', true)]),
        [/the searched scopes \(mine, network\) matched nothing/], [/No public passages matched/, /Not reported/]],
    ['explicit sign-in refusal', report(['mine'], [row('mine', false, { skipped: 'sign-in required' })]),
        [/sign-in required/, /Sign in to search/], [/mine matched nothing/, /Not reported/]],
    ['unindexed', report(['images'], [row('images', false, { skipped: 'not indexed yet' })]),
        [/not indexed yet/], [/No public passages matched/, /Not reported/]],
    ['reported failure, another scope unknown', report(['network', 'web'], [row('web', false)]),
        [/web failed/, /Not reported by Search: network/], [/No public passages matched/]],
];

for (const [name, rendered, includes, excludes] of scenarios) {
    for (const pattern of includes) assert.match(rendered, pattern, name);
    for (const pattern of excludes) assert.doesNotMatch(rendered, pattern, name);
}
console.log(`search status wording: ${scenarios.length} inert scenarios passed`);
