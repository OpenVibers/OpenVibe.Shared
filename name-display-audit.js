'use strict';

// Static whole-tree check for direct handle expressions in visible HTML/DOM text.
// Attribute values are deliberately outside this check: addresses still use handles.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parse } = require('acorn');
const { Parser } = require('htmlparser2');
const HANDLE = /(?:^|_)(?:username|handle)$|Username$|Handle$/;
const DISPLAY = /(?:display_?name|displayUsername|ovAccountLabel|userLabel|personName|^who$|^name$)/i;
const property = n => n && (n.type === 'Identifier' ? n.name : n.value);
// A name that says it is the display spelling (displayUsername) is not a handle, even though it ends in one.
const handleName = name => typeof name === 'string' && !DISPLAY.test(name) && HANDLE.test(name);
// Whole-string transforms keep the full handle visible.
const SAME_TEXT = ['toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd', 'normalize'];
function children(node) {
    return Object.values(node).flatMap(v => Array.isArray(v) ? v : [v]).filter(v => v && typeof v.type === 'string');
}
function containsDisplay(node) {
    if (!node) return false;
    if (node.type === 'Identifier' && DISPLAY.test(node.name)) return true;
    if (node.type === 'MemberExpression') return DISPLAY.test(property(node.property) || '');
    return children(node).some(containsDisplay);
}
// Compare direct bindings only. In particular a.display_name and b.display_name
// are not interchangeable, even though their last property has the same name.
function reference(node) {
    if (node?.type === 'ChainExpression') return reference(node.expression);
    if (node?.type === 'Identifier') return [node.name];
    if (node?.type !== 'MemberExpression' || (node.computed && node.property.type !== 'Literal')) return null;
    const owner = reference(node.object);
    return owner && [...owner, String(property(node.property))];
}
function sameReference(a, b) {
    return a && b && a.length === b.length && a.every((part, i) => part === b[i]);
}
function displayFirst({ test, consequent, alternate }) {
    const guard = reference(test), shown = reference(consequent), fallback = reference(alternate);
    return sameReference(guard, shown) && DISPLAY.test(shown.at(-1)) && fallback && handleName(fallback.at(-1))
        && sameReference(shown.slice(0, -1), fallback.slice(0, -1));
}
function wholeSlice(receiver, [start, end]) {
    const omitted = arg => !arg || (arg.type === 'Identifier' && arg.name === 'undefined');
    if (!omitted(start) && !(start.type === 'Literal' && start.value === 0)) return false;
    if (omitted(end)) return true;
    return end.type === 'MemberExpression' && !end.computed && property(end.property) === 'length'
        && sameReference(reference(receiver), reference(end.object));
}
function bare(node) {
    if (!node) return false;
    if (node.type === 'Identifier') return handleName(node.name);
    if (node.type === 'MemberExpression') return handleName(property(node.property));
    // a && b shows b whenever it shows anything; a || b / a ?? b shows a first, b only without a display name.
    if (node.type === 'LogicalExpression' && node.operator === '&&') return bare(node.right);
    if (node.type === 'LogicalExpression') return containsDisplay(node.left) ? bare(node.left) : bare(node.left) || bare(node.right);
    if (node.type === 'BinaryExpression' && node.operator === '+' && children(node).some(n => n.type === 'Literal' && typeof n.value === 'string' && /<[a-z]/i.test(n.value))) return false;
    if (node.type === 'ConditionalExpression') return !displayFirst(node) && (bare(node.consequent) || bare(node.alternate));
    if (node.type === 'CallExpression') {
        if (DISPLAY.test(property(node.callee) || property(node.callee.property) || '')) return false;
        // Initials are not a full visible name; a whole handle in another case still is. URL encoders are attribute/identifier work.
        if (node.callee.type === 'MemberExpression' && ['slice', 'substring'].includes(property(node.callee.property)))
            return wholeSlice(node.callee.object, node.arguments) && bare(node.callee.object);
        if (node.callee.type === 'MemberExpression' && property(node.callee.property) === 'charAt') return false;
        if (node.callee.type === 'MemberExpression' && SAME_TEXT.includes(property(node.callee.property))) return bare(node.callee.object);
        const callee = property(node.callee) || property(node.callee.property) || '';
        return /^(?:esc|escape|escapeHtml|escapeHTML|_escapeHtml|String|raw|text)$/.test(callee) && node.arguments.some(bare);
    }
    if (node.type === 'TemplateLiteral') return node.quasis.some(q => /<[a-z]/i.test(q.value.raw)) ? false : node.expressions.some(bare);
    if (['ObjectExpression', 'ArrayExpression', 'ArrowFunctionExpression', 'FunctionExpression'].includes(node.type)) return false;
    return children(node).some(bare);
}

function auditSource(source, file = 'source.js') {
    if (/\.(?:html|ejs)$/.test(file)) {
        const findings = [];
        // EJS expressions are HTML text only when their placeholder lands outside an attribute.
        const expressions = [];
        const markup = source.replace(/<%([=-])([\s\S]*?)%>/g, (whole, kind, expression, offset) => {
            expressions.push({ expression, line: source.slice(0, offset).split('\n').length });
            return `OVNAMEEXPR${expressions.length - 1}END`;
        }).replace(/<%[\s\S]*?%>/g, '');
        const stack = [];
        new Parser({
            onopentag(name, attrs) { stack.push(Object.hasOwn(attrs, 'data-ov-handle') || ['script', 'style', 'code', 'pre', 'textarea'].includes(name)); },
            onclosetag() { stack.pop(); },
            ontext(text) {
                if (stack.some(Boolean)) return;
                for (const m of text.matchAll(/OVNAMEEXPR(\d+)END/g)) {
                    const e = expressions[Number(m[1])];
                    const wrapped = 'html`<span>${' + e.expression + '}</span>`';
                    findings.push(...auditSource(wrapped, file + '.js').map(f => ({ ...f, file, line: e.line })));
                }
            },
        }, { decodeEntities: false }).end(markup);
        for (const m of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
            if (/\bsrc\s*=|\btype\s*=\s*["'](?:application\/json|application\/ld\+json|importmap)/i.test(m[1])) continue;
            const line = source.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1;
            findings.push(...auditSource(m[2], file + '.js').map(f => ({ ...f, file, line: f.line + line })));
        }
        return findings;
    }
    let tree;
    try { tree = parse(source, { ecmaVersion: 'latest', sourceType: /(?:^|\n)\s*(?:import |export )/.test(source) ? 'module' : 'script', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, locations: true }); }
    catch (error) { return [{ file, line: error.loc.line, expression: '', reason: `Cannot audit syntax: ${error.message}` }]; }
    const found = [];
    const report = node => {
        const expression = source.slice(node.start, node.end);
        if (!found.some(f => f.offset === node.start)) found.push({ file, line: node.loc.start.line, expression, offset: node.start, reason: 'Visible name uses a bare handle; prefer its display name.' });
    };
    function inspect(markup, expressions) {
        if (!/<[a-z][\s\S]*>/i.test(markup)) return;
        const stack = [];
        const parser = new Parser({
            onopentag(name, attrs) { stack.push({ name, handle: Object.hasOwn(attrs, 'data-ov-handle') || ['script', 'style', 'code', 'pre', 'textarea'].includes(name.replace(/ovnameexpr\d+end/g, '')) }); },
            onclosetag() { stack.pop(); },
            ontext(text) {
                if (stack.some(s => s.handle)) return;
                for (const m of text.matchAll(/OVNAMEEXPR(\d+)END/g)) {
                    const expression = expressions[Number(m[1])];
                    if (bare(expression)) report(expression);
                }
            },
        }, { decodeEntities: false });
        parser.end(markup);
    }
    function visit(node, parent) {
        if (node.type === 'TemplateLiteral') {
            inspect(node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? `OVNAMEEXPR${i}END` : '')).join(''), node.expressions);
        }
        if (node.type === 'BinaryExpression' && node.operator === '+' && !(parent && parent.type === 'BinaryExpression' && parent.operator === '+')) {
            const expressions = [];
            function part(n) {
                if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
                if (n.type === 'BinaryExpression' && n.operator === '+') return part(n.left) + part(n.right);
                expressions.push(n); return `OVNAMEEXPR${expressions.length - 1}END`;
            }
            inspect(part(node), expressions);
        }
        if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression'
            && ['textContent', 'innerText'].includes(property(node.left.property)) && bare(node.right)) report(node.right);
        for (const child of children(node)) visit(child, node);
    }
    visit(tree);
    return found.map(({ offset, ...finding }) => finding);
}

function auditTree(root, { ref, exceptions = [] } = {}) {
    const args = ref ? ['ls-tree', '-r', '--name-only', '-z', ref] : ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
    const files = execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\0');
    const findings = [];
    for (const file of new Set(files)) {
        if (!/\.(?:[cm]?js|html|ejs)$/.test(file) || /(?:^|\/)(?:node_modules|test|tests|fixtures|vendor|dist|generated|coverage|docs|scripts)(?:\/|$)/.test(file) || /\.(?:test|spec)\./.test(file)) continue;
        const source = ref ? execFileSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }) : fs.readFileSync(path.join(root, file), 'utf8');
        findings.push(...auditSource(source, file));
    }
    const used = new Set();
    const failures = findings.filter(f => {
        const i = exceptions.findIndex(e => e.file === f.file && e.expression === f.expression && typeof e.reason === 'string' && e.reason.trim());
        if (i < 0) return true;
        used.add(i); return false;
    });
    exceptions.forEach((e, i) => {
        if (!used.has(i)) failures.push({ file: e.file, line: 1, expression: e.expression, reason: 'Unused or unexplained name-audit exception; remove it.' });
    });
    return failures;
}

module.exports = { auditSource, auditTree };
