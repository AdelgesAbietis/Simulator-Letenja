// Test harness: lets node:test call the simulator's own functions from app/assets/index.html.
//
// The game is one <script type="module">: an outer block with a few helpers and `async function main()`,
// which holds everything else as nested declarations, so nothing can be imported. The harness tokenizes
// the script, indexes the declarations made directly in the outer block and directly in main(), and
// compiles the ones a test asks for into a fresh function scope, with stubs for whatever else they use:
//
//   const sim = load(['ldScore', 'clamp'], { S: { ... }, settings: { ... } });
//   sim.ldScore(...);   // the simulator's own code, as it is in index.html
//   sim.S = { ... };    // loaded `let`s and all stubs are live bindings: read and assign them through sim
//
// Code that uses a name which is neither loaded nor stubbed throws a ReferenceError when it runs, which
// says what to add. Every load() returns fresh bindings, so tests do not share state.
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../app/assets/index.html', import.meta.url);
const THREE_URL = new URL('../app/assets/three.module.min.js', import.meta.url);

// ------------------------------------------------------------------ tokenizer
// Enough of JavaScript to find where statements start and end: comments, strings, template literals
// (with nested substitutions), regular expression literals, numbers, names and punctuators.
const KW_BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const NUM = /(?:0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)n?/y;
const NAME = /[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;
const SPACE = /[\t\v\f\r\p{Zs}]/u;
const BOM = 0xfeff;
const LINE_BREAK = /[\n\p{Zl}\p{Zp}]/u; // \n, line separator, paragraph separator
const isDigit = (c) => c >= '0' && c <= '9';

// After these tokens a `/` divides; after anything else it starts a regular expression.
function divisionAfter(t) {
  if (!t) return false;
  if (t.type === 'num' || t.type === 'str' || t.type === 'regex') return true;
  if (t.type === 'tmpl') return !t.open;
  if (t.type === 'name') return !KW_BEFORE_EXPR.has(t.value);
  return t.value === ')' || t.value === ']' || t.value === '++' || t.value === '--';
}

export function tokenize(src) {
  const toks = [], braces = [];
  const n = src.length;
  let i = 0, nl = false;
  const push = (type, start, end, extra) => { toks.push({ type, value: src.slice(start, end), start, end, nl, ...extra }); nl = false; };
  const fail = (what, at) => { throw new SyntaxError(`harness tokenizer: ${what} at offset ${at}`); };
  // the characters of a template literal from p (after ` or after the } that closes a substitution)
  const template = (start, p) => {
    for (;;) {
      if (p >= n) fail('unclosed template literal', start);
      const c = src[p];
      if (c === '\\') { p += 2; continue; }
      if (c === '`') { push('tmpl', start, p + 1, { open: false }); return p + 1; }
      if (c === '$' && src[p + 1] === '{') { push('tmpl', start, p + 2, { open: true }); braces.push('`'); return p + 2; }
      p++;
    }
  };
  while (i < n) {
    const c = src[i];
    if (LINE_BREAK.test(c)) { nl = true; i++; continue; }
    if (SPACE.test(c) || c.charCodeAt(0) === BOM) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) fail('unclosed comment', i);
      if (LINE_BREAK.test(src.slice(i, e))) nl = true;
      i = e + 2; continue;
    }
    if (c === '"' || c === "'") {
      let p = i + 1;
      for (; src[p] !== c; p++) {
        if (p >= n || src[p] === '\n') fail('unclosed string', i);
        if (src[p] === '\\') p += src[p + 1] === '\r' && src[p + 2] === '\n' ? 2 : 1;
      }
      push('str', i, p + 1); i = p + 1; continue;
    }
    if (c === '`') { i = template(i, i + 1); continue; }
    if (c === '}' && braces[braces.length - 1] === '`') { braces.pop(); i = template(i, i + 1); continue; }
    if (c === '/' && !divisionAfter(toks[toks.length - 1])) {
      let p = i + 1, cls = false;
      for (;;) {
        const d = src[p];
        if (p >= n || d === '\n') fail('unclosed regular expression', i);
        if (d === '\\') { p += 2; continue; }
        if (cls) { if (d === ']') cls = false; } else if (d === '[') cls = true; else if (d === '/') break;
        p++;
      }
      p++;
      while (p < n && /[A-Za-z]/.test(src[p])) p++;
      push('regex', i, p); i = p; continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) { NUM.lastIndex = i; NUM.test(src); push('num', i, NUM.lastIndex); i = NUM.lastIndex; continue; }
    NAME.lastIndex = i;
    if (NAME.test(src)) { push('name', i, NAME.lastIndex); i = NAME.lastIndex; continue; }
    let p = PUNCT.find((s) => src.startsWith(s, i));
    if (p === '?.' && isDigit(src[i + 2] || '')) p = undefined;
    const v = p || c;
    if (v === '{') braces.push('{');
    else if (v === '}' && braces.pop() !== '{') fail('unbalanced }', i);
    push('punct', i, i + v.length); i += v.length;
  }
  if (braces.length) fail('unclosed { or template substitution', n);
  return toks;
}

// ------------------------------------------------------------------ declarations
const isOpen = (t) => t.type === 'punct' && (t.value === '{' || t.value === '(' || t.value === '[');
const isClose = (t) => t.type === 'punct' && (t.value === '}' || t.value === ')' || t.value === ']');

// index of the token that closes the bracket opened by toks[k]
function matching(toks, k) {
  let d = 0;
  for (let j = k; j < toks.length; j++) {
    if (isOpen(toks[j])) d++;
    else if (isClose(toks[j]) && --d === 0) return j;
  }
  throw new SyntaxError(`harness: unbalanced bracket at offset ${toks[k].start}`);
}

// can this token end an expression (so that a line break after it may end the statement)?
function endsExpression(t) {
  if (t.type === 'num' || t.type === 'str' || t.type === 'regex') return true;
  if (t.type === 'tmpl') return !t.open;
  if (t.type === 'name') return !KW_BEFORE_EXPR.has(t.value);
  return t.value === ')' || t.value === ']' || t.value === '}' || t.value === '++' || t.value === '--';
}
// a token on a new line after an expression that cannot continue it: automatic semicolon insertion
const asiBefore = (t, prev) => t.nl && endsExpression(prev) && (t.type === 'num' || t.type === 'str' || (t.type === 'name' && !['in', 'instanceof', 'of'].includes(t.value)));

// The names bound by the destructuring pattern that starts at toks[k] (`{` or `[`), and the index of its
// closing bracket: { a, b: c, d = 1, e: { f }, ...g } binds a, c, d, f, g; [h, , i = 2, ...j] binds h, i, j.
function patternNames(toks, k) {
  const end = matching(toks, k), names = [], obj = toks[k].value === '{';
  const isP = (t, v) => t.type === 'punct' && t.value === v;
  const skip = (j) => (isOpen(toks[j]) ? matching(toks, j) + 1 : j + 1);
  for (let j = k + 1; j < end;) {
    let e = j;
    while (e < end && !isP(toks[e], ',')) e = skip(e);
    if (e > j) { // an element (not a hole)
      let s = j;
      if (isP(toks[s], '...')) s++;
      else if (obj) { // key: target, or a shorthand name (maybe with a default)
        let c = s;
        while (c < e && !isP(toks[c], ':') && !isP(toks[c], '=')) c = skip(c);
        if (c < e && isP(toks[c], ':')) s = c + 1;
      }
      if (isOpen(toks[s])) names.push(...patternNames(toks, s).names);
      else names.push(toks[s].value);
    }
    j = e + 1;
  }
  return { names, end };
}

// The declarations made directly in the token range [a, b): function declarations (also async and
// generators) and const/let/var statements, each { kind, names, from, to } with character offsets;
// and the bare block statements `{ ... }` in the range, as token indexes of their `{`.
function scanScope(toks, a, b) {
  const decls = [], blocks = [];
  let j = a;
  while (j < b) {
    const t = toks[j], prev = toks[j - 1];
    if (isOpen(t)) {
      if (t.value === '{' && (j === a || (prev.type === 'punct' && (prev.value === ';' || prev.value === '}')))) blocks.push(j);
      j = matching(toks, j) + 1; continue;
    }
    if (t.type === 'name' && (t.value === 'const' || t.value === 'let' || t.value === 'var')) {
      const names = [];
      let k = j + 1;
      for (;;) {
        if (isOpen(toks[k])) { const p = patternNames(toks, k); names.push(...p.names); k = p.end + 1; }
        else if (toks[k].type === 'name') names.push(toks[k++].value);
        else throw new SyntaxError(`harness: unexpected ${toks[k].value} in a declaration at offset ${toks[k].start}`);
        while (k < b) {
          const u = toks[k];
          if (isOpen(u)) { k = matching(toks, k) + 1; continue; }
          if ((u.type === 'punct' && (u.value === ',' || u.value === ';')) || asiBefore(u, toks[k - 1])) break;
          k++;
        }
        if (k < b && toks[k].value === ',' && toks[k].type === 'punct') { k++; continue; }
        break;
      }
      const last = k < b && toks[k].type === 'punct' && toks[k].value === ';' ? k : k - 1;
      decls.push({ kind: t.value, names, from: t.start, to: toks[last].end });
      j = last + 1; continue;
    }
    const isAsync = t.type === 'name' && t.value === 'async' && toks[j + 1]?.value === 'function' && !toks[j + 1].nl;
    const atStatement = j === a || (prev.type === 'punct' && (prev.value === ';' || prev.value === '}')) || (t.nl && endsExpression(prev));
    if (atStatement && t.type === 'name' && (t.value === 'function' || isAsync)) {
      let k = j + (isAsync ? 2 : 1);
      if (toks[k].value === '*') k++;
      const name = toks[k++].value;
      if (toks[k].value !== '(') throw new SyntaxError(`harness: expected ( after function ${name}`);
      k = matching(toks, k) + 1;
      if (toks[k].value !== '{') throw new SyntaxError(`harness: expected { in function ${name}`);
      const body = k;
      k = matching(toks, k);
      decls.push({ kind: 'function', names: [name], from: t.start, to: toks[k].end, body });
      j = k + 1; continue;
    }
    j++;
  }
  return { decls, blocks };
}

// A scope: { decls, byName, blocks, from, to, line }, where blocks are the scopes of the bare
// `{ ... }` blocks in it (recursively).
function scope(toks, open, lineAt) {
  const close = matching(toks, open);
  const { decls, blocks } = scanScope(toks, open + 1, close);
  const byName = new Map();
  for (const d of decls) {
    d.line = lineAt(d.from);
    for (const nm of d.names) {
      if (byName.has(nm)) throw new SyntaxError(`harness: ${nm} is declared twice in one scope`);
      byName.set(nm, d);
    }
  }
  return { decls, byName, blocks: blocks.map((k) => scope(toks, k, lineAt)), from: toks[open].end, to: toks[close].start, line: lineAt(toks[open].start) };
}

const allBlocks = (sc) => sc.blocks.flatMap((b) => [b, ...allBlocks(b)]);

// the names declared by the statements of a piece of code (for the harness's own tests)
export const scanNames = (code) => { const t = tokenize(code); return scanScope(t, 0, t.length).decls.flatMap((d) => d.names); };

// The declaration of `name`: directly in main(), else in the outer block, else in a bare block inside
// main() (there it must be unique, or be picked with `name@line`, the line of its declaration).
function find(name) {
  const { main, outer } = index();
  const [nm, at] = name.split('@');
  if (!at && main.byName.has(nm)) return main.byName.get(nm);
  if (!at && outer.byName.has(nm)) return outer.byName.get(nm);
  const hits = allBlocks(main).map((b) => b.byName.get(nm)).filter((d) => d && (!at || d.line === +at));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new Error(`harness: ${nm} is declared in several blocks (lines ${hits.map((d) => d.line).join(', ')}); ask for ${nm}@<line>`);
  throw new Error(`harness: no declaration named ${name} in main(), its blocks or the outer block`);
}

let cached;
// { src, outer, main, lineAt }: the module script and its scopes (see scope()); lineAt(offset) is the line in index.html
export function index() {
  if (cached) return cached;
  const html = readFileSync(HTML_URL, 'utf8');
  const tag = '<script type="module">';
  const a = html.indexOf(tag) + tag.length, b = html.indexOf('</script>', a);
  if (a < tag.length || b < 0) throw new Error('harness: no <script type="module"> in index.html');
  const src = html.slice(a, b), toks = tokenize(src);
  // line in index.html of an offset in src
  const breaks = [];
  for (let p = html.indexOf('\n'); p >= 0; p = html.indexOf('\n', p + 1)) breaks.push(p);
  const lineAt = (off) => {
    let lo = 0, hi = breaks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (breaks[m] < a + off) lo = m + 1; else hi = m; }
    return lo + 1;
  };
  const first = toks.findIndex((t) => t.type === 'punct' && t.value === '{');
  const outer = scope(toks, first, lineAt);
  const mainDecl = outer.byName.get('main');
  if (!mainDecl || mainDecl.kind !== 'function') throw new Error('harness: no function main() in the outer block');
  cached = { src, outer, main: scope(toks, mainDecl.body, lineAt), lineAt };
  return cached;
}

// the source text of a declaration, e.g. for a quick look while writing a test
export const source = (name) => { const d = find(name); return index().src.slice(d.from, d.to); };

export { allBlocks };

// Compile the declarations of `names` (see find()) into a fresh strict-mode scope where every key of
// `stubs` is a `let` binding. Returns an object with a live getter (and, except for const, a setter) for
// every declared and stubbed name.
export function load(names, stubs = {}) {
  const { src } = index();
  const picked = new Set(names.map(find));
  const decls = [...picked].sort((x, y) => (x.line - y.line) || (x.from - y.from));
  const declared = decls.flatMap((d) => d.names.map((nm) => [nm, d.kind]));
  const stubNames = Object.keys(stubs);
  for (const [nm] of declared) if (stubNames.includes(nm)) throw new Error(`harness: ${nm} is both loaded and stubbed`);
  const access = (nm, ro) => `get ${nm}() { return ${nm}; },${ro ? '' : ` set ${nm}(v) { ${nm} = v; },`}`;
  const body = [
    '"use strict";',
    stubNames.length ? `let { ${stubNames.join(', ')} } = __stubs;` : '',
    ...decls.map((d) => src.slice(d.from, d.to)),
    'return {',
    ...declared.map(([nm, kind]) => access(nm, kind === 'const')),
    ...stubNames.map((nm) => access(nm, false)),
    '};',
  ].join('\n');
  return new Function('__stubs', body)(stubs);
}

// three.js as the game uses it (the copy in app/assets), loaded once
let threeP;
export const three = () => (threeP ??= import(THREE_URL.href));
