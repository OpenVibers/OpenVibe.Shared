'use strict';

// A focused copy check, not a source-code rename. An entry is a filename or
// { path, text, format? }, where format can be html, markdown, js, css or text.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { parseDocument } = require('htmlparser2');
const { tokenizer } = require('acorn');

const WORD = /\bguests?\b/gi;
const ORDINARY = ['guest post', 'guest posts', 'guest on a show', 'guest on the show', 'guest speaker', 'guest speakers'];
const ATTR = /^(?:title|alt|placeholder|aria-label|aria-description|aria-valuetext|aria-roledescription|data-ov-tip(?:-sub)?)$/i;
const mask = (text) => text.replace(/[^\n]/g, ' ');
const literal = (s) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&');
const lineOf = (text, offset) => 1 + (text.slice(0, offset).match(/\n/g) || []).length;

function findGuestWords(entries, { allow = [], ignoreSource = () => false } = {}) {
    const found = [];
    const phrases = new RegExp('\\b(?:' + [...ORDINARY, ...allow].filter(Boolean).map(literal).join('|') + ')\\b', 'gi');
    for (const entry of entries) {
        const { path, text, format } = typeof entry === 'string' ? {
            path: entry, text: fs.readFileSync(entry, 'utf8'),
        } : entry;
        const type = format || (/\.html?$/i.test(path) ? 'html' : /\.(?:md|mdx)$/i.test(path) ? 'markdown' : /\.(?:[cm]?js)$/i.test(path) ? 'js' : /\.css$/i.test(path) ? 'css' : 'text');
        const check = (words, line, field) => {
            const copy = words.replace(phrases, mask);
            for (const match of copy.matchAll(WORD)) found.push({ path, line: line + lineOf(copy, match.index) - 1, field, word: match[0] });
        };
        const html = (markup, line) => {
            const visit = (node) => {
                if (['script', 'style', 'code', 'pre'].includes(node.name)) return;
                const first = line + lineOf(markup, node.startIndex || 0) - 1;
                if (node.type === 'text') check(node.data, first);
                for (const [name, value] of Object.entries(node.attribs || {})) {
                    if (ATTR.test(name) || (name === 'value' && /^(button|submit|reset)$/i.test(node.attribs.type || ''))) check(value, first, name);
                }
                for (const child of node.children || []) visit(child);
            };
            visit(parseDocument(markup, { withStartIndices: true }));
        };
        if (type === 'html') html(text, 1);
        else if (type === 'markdown') {
            // Code, comments and link addresses are not labels. Keep the link's words.
            const visible = text.replace(/<!--[\s\S]*?-->|(?:^|\n)\x60\x60\x60[^\n]*\n[\s\S]*?(?:\n\x60\x60\x60[^\n]*|$)|(\x60+)[^\n]*?\1|\]\([^)]+\)/g, mask);
            html(visible, 1);
        } else if (type === 'js') {
            // Inspect only literal copy, never comments, names or object field identifiers.
            for (const tok of tokenizer(text, { ecmaVersion: 'latest', locations: true, allowHashBang: true })) {
                if (!['string', 'template'].includes(tok.type.label) || typeof tok.value !== 'string' || !/\bguests?\b/i.test(tok.value)) continue;
                if (ignoreSource({ path, value: tok.value, line: tok.loc.start.line, source: text.split('\n')[tok.loc.start.line - 1] })) continue;
                // URLs, paths, dotted error codes, hyphenated selectors and persisted tokens are not prose.
                if (!/\s/.test(tok.value.trim()) && /^(?:[\w:/@.#?=-]+[-/.:_][\w:/@.#?=-]+)$/.test(tok.value.trim())) continue;
                html(tok.value, tok.loc.start.line);
            }
        } else if (type === 'css') {
            const css = text.replace(/\/\*[\s\S]*?\*\//g, mask);
            for (const match of css.matchAll(/\bcontent\s*:\s*(["'])(.*?)\1/g)) check(match[2], lineOf(css, match.index), 'content');
        } else check(text, 1);
    }
    return found;
}

function assertSaysAnon(entries, options) {
    const found = findGuestWords(entries, options);
    assert.equal(found.length, 0, 'Use anon/anons in signed-out copy:\n' + found.map((f) =>
        f.path + ':' + f.line + (f.field ? ' (' + f.field + ')' : '') + ' ' + f.word).join('\n'));
}

module.exports = { findGuestWords, assertSaysAnon };
