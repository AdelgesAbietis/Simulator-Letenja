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
//
// scan(text) reads a whole script instead, for what no function shows by itself: names declared nowhere
// and code that runs before the declarations it reads (see "the script as a whole" at the end, and
// tests/script.test.mjs).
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
// Short cuts for what nearly all of a script is made of (the script is tokenized once per test file, and once more for
// every changed copy tests/script.test.mjs checks): ASCII_ID says which ASCII characters may start a name (bit 1) and
// go on in one (bit 2), ALONE holds the punctuators that begin no longer one. Everything else takes the long way.
const ASCII_ID = new Uint8Array(128);
for (let c = 0; c < 128; c++) { const s = String.fromCharCode(c); ASCII_ID[c] = /[A-Za-z$_]/.test(s) ? 3 : /\d/.test(s) ? 2 : 0; }
const ALONE = '()[]{},;:~';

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
    if (c === ' ') { i++; continue; }
    if (c === '\n') { nl = true; i++; continue; }
    const cc = src.charCodeAt(i);
    if (cc < 128 && ASCII_ID[cc] & 1) {   // a plain ASCII name, unless a character beyond ASCII follows it
      let p = i + 1;
      while (p < n && ASCII_ID[src.charCodeAt(p)] & 2) p++;
      if (p >= n || src.charCodeAt(p) < 128) { push('name', i, p); i = p; continue; }
    }
    if (LINE_BREAK.test(c)) { nl = true; i++; continue; }
    if (SPACE.test(c) || c.charCodeAt(0) === BOM) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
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
    let p = ALONE.includes(c) ? undefined : PUNCT.find((s) => src.startsWith(s, i));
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
// { src, toks, outer, main, lineAt }: the module script, its tokens and its scopes (see scope()); lineAt(offset) is the
// line in index.html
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
  cached = { src, toks, outer, main: scope(toks, mainDecl.body, lineAt), lineAt };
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

// Stubs for code that reads the graphics level: isTouch, GQ and the game's own q3() for a phone (touch) or a desktop, at the
// level chosen in the menu ('auto' as it comes)
export function quality(touch, gfx = 'auto') {
  const { GQ, q3 } = load(['gfxLevel', 'GQ'], { isTouch: touch, settings: { gfx } });
  return { isTouch: touch, GQ, q3 };
}

// three.js as the game uses it (the copy in app/assets), loaded once
let threeP;
export const three = () => (threeP ??= import(THREE_URL.href));

// ------------------------------------------------------------------ the script as a whole
// load() compiles declarations one by one, so no unit test notices a name that is declared nowhere, or a const read by
// code that runs before the statement that declares it: either stops the game as it starts, with every unit test
// passing. scan() reads a whole script instead (the game's, or a changed copy of it): a walker over the tokens that
// knows statements, expressions, scopes and functions (it keeps no syntax tree) and reports
//   free    the references to names that no enclosing scope declares (the globals of the browser, and mistakes);
//   twice   the names declared twice in one scope;
//   early   the reads of a let, const or class binding that run before its declaration has run: in the code of the
//           function that declares it, or in a function called from that code before the declaration, itself or
//           through other functions;
//   waits   the same reads by code left to run by itself (a timer, a promise callback) while the function that
//           declares the binding stands at an await that comes before the declaration;
//   spared  the early reads that the caller has proven impossible (see `allow`).
// What a call runs is worked out from the text, on the careful side:
//   - f(...) runs the functions f may be: a function declaration, the function values of a const or let (also one
//     of several, as in a ? f : g, and the function another call returns);
//   - o.m(...) runs the functions kept under m in the object literals o may be (o.m = ... counts, and so does
//     Object.assign(o, { m() {} })), and if nothing is known of o, every function kept under a property named m
//     anywhere in the script (unless o is surely not the script's own, see foreign()). A callee that got its value
//     from such a property is the same: const c = o.m; c(), a pattern as in ({ m }) => m() or const { m } = o, a
//     function that returns o.m;
//   - o[k](...) runs every function that the object literals o may be keep, whatever its name (and so does o[k]
//     handed to a call, or kept in a variable that is called); if nothing is known of o, it runs every function kept
//     under any property anywhere in the script (unless o is surely not the script's);
//   - a tagged template calls its tag;
//   - a function handed to a call runs at that call (Array methods, new Promise and the game's own helpers do so),
//     unless the callee is named in `user` (it keeps the function for an event: never followed) or in `own` (it
//     runs the function later by itself: followed for waits only);
//   - a function in an array literal, or one whose value goes nowhere the walker follows, runs where it is written,
//     and the functions an object literal keeps run where it is handed to Object.values or Object.entries;
//   - the whole body of a generator or of an async function runs where the function is called;
//   - getters and setters never run, but for the getters of an object literal handed to a call (written out there,
//     or one that a variable or a function gives): they run at that call (Object.assign reads them), unless it is
//     one of Object.keys and the like, which read no properties (UNREAD).
// A function that is only stored (an event handler, frame()) reads nothing until something calls it. A read that a
// condition rules out at run time is still a read here.
// What the scan does not see:
//   - a loop is read once, from top to bottom (a timer set in a loop after an await of that loop is not followed);
//   - el.click() and dispatchEvent() do not run the handlers they set off;
//   - a property of an object nothing is known of that is handed to a call instead of being called, as in
//     list.forEach(o.cb): such a property is data nearly always (Array.isArray(settings.plan)), and looked up by
//     name it gave eleven false reports in the game of 2.10;
//   - a function called under the name of a parameter or of a loop variable that came out of something the scan
//     knows nothing of: Object.values(o) for an o that is no known literal, a Map, a Set, a list made elsewhere (the
//     functions of an array literal count where the literal stands);
//   - a getter that is read as a property (o.v, { ...o }) or belongs to an object that is no known literal where it
//     is handed over (JSON.stringify(window.__sim));
//   - a let or const declared under one `case` of a switch and read under another.
const RESERVED = new Set(('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with ' +
  'let static yield await implements interface package private protected public').split(' '));
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const BINARY_OPS = new Set(['+', '-', '*', '/', '%', '**', '<<', '>>', '>>>', '<', '>', '<=', '>=', '==', '!=', '===', '!==', '&', '|', '^']);
const PREFIX_OPS = new Set(['!', '~', '+', '-', '++', '--', '...']);
const HOISTED = new Set(['var', 'function', 'param', 'fname', 'catch']);   // kinds that may share a name in a function's scope
const UNREAD = new Set(['getOwnPropertyDescriptors', 'getOwnPropertyDescriptor', 'getOwnPropertyNames', 'keys', 'freeze']);   // Object.keys(o) and the like take an object and read none of its properties
const OPENED = new Set(['values', 'entries']);   // Object.values(o) and Object.entries(o) make a list of what it keeps
// What an expression may be, as far as calls go: { fnx: function } | { ref: reference } | { member: name, obj: ... } |
// { some: object } (o[k]: one of its properties, whichever) | { call: site } | { objlit: literal } | { cls: class } |
// { any: [one, other] } | NONE
const NONE = Object.freeze({});
const ofObject = (callee) => callee.obj !== undefined && callee.obj.ref !== undefined && !callee.obj.ref.b && callee.obj.ref.name === 'Object';   // Object.<something>, and Object is the global

// line0: the line the text starts on; toks: its tokens if they are at hand; own, user: see above (names of callees);
// allow: reads proven impossible, each { reader, name, code }: the reads of `name` inside the piece of text `code` (to
// the letter: the statement or the expression the proof is about), where that stands in the own code of a function
// called `reader`. They are left out of `early` and `waits` and listed in `spared`, and their references are marked
// (refs[k].ok). A read of the same name anywhere else still counts: in the rest of `reader` too, and also when it is
// reached through `reader`.
export function scan(src, { line0 = 1, toks = tokenize(src), own = [], user = [], allow = [] } = {}) {
  own = new Set(own); user = new Set(user);
  const n = toks.length, match = new Int32Array(n);
  { const st = [];
    for (let k = 0; k < n; k++) {
      if (isOpen(toks[k])) st.push(k);
      else if (isClose(toks[k]) && st.length) { const o = st.pop(); match[o] = k; match[k] = o; }
    } }
  const breaks = [];
  for (let p = src.indexOf('\n'); p >= 0; p = src.indexOf('\n', p + 1)) breaks.push(p);
  const line = (k) => {   // the line of token k
    const off = k < n ? toks[k].start : src.length;
    let lo = 0, hi = breaks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (breaks[m] < off) lo = m + 1; else hi = m; }
    return lo + line0;
  };
  let i = 0;
  const P = (k, v) => { const t = toks[k]; return t !== undefined && t.type === 'punct' && t.value === v; };
  const N = (k, v) => { const t = toks[k]; return t !== undefined && t.type === 'name' && t.value === v; };
  const fail = (what, k = i) => { const t = toks[Math.min(k, n - 1)]; throw new SyntaxError(`harness scan: ${what} on line ${line(k)}${t ? ' (' + src.slice(t.start, t.start + 40).replace(/\s+/g, ' ') + ')' : ''}`); };
  const expect = (v) => { if (!P(i, v)) fail(`expected ${v}`); i++; };

  // A function: its references, calls, awaits and returned values are those of its own code, not of the functions
  // written inside it. lo, hi: the let/const/class bindings declared inside it are lets[lo] to lets[hi - 1].
  // A scope: { parent, names, fn (the function whose code it is part of), isFn (its outermost scope) }.
  // A binding: { name, kind, tok, fn, ready (the token after its declaration: a let, const or class cannot be read
  // before), idx (its place in lets, or -1), vals (what was assigned to it), patEnd (the end of its pattern, if any) }.
  const fns = [], refs = [], binds = [], lets = [], twice = [], stores = [], sets = [], objs = [], props = new Map(), setKeys = new Set();
  const newScope = (parent, f, isFn) => ({ parent, names: new Map(), fn: f, isFn });
  let fn = null, sc = null;
  const newFn = (o) => { const f = { id: fns.length, parent: fn, name: '', kind: 'function', async: false, gen: false, arrow: false, from: i, to: 0, lo: lets.length, hi: 0, scope: null, refs: [], calls: [], awaits: [], returns: [], going: false, ...o }; fns.push(f); return f; };
  const root = newFn({ kind: 'script', name: 'the script' });
  fn = root; sc = root.scope = newScope(null, root, true);
  function declare(k, kind) {
    const t = toks[k];
    if (t === undefined || t.type !== 'name' || RESERVED.has(t.value)) fail('expected a name to declare', k);
    let s = sc;
    if (kind === 'var') while (!s.isFn) s = s.parent;
    const old = s.names.get(t.value);
    if (old && !(s.isFn && HOISTED.has(old.kind) && HOISTED.has(kind))) twice.push({ name: t.value, line: line(k), first: line(old.tok) });
    const b = { name: t.value, kind, tok: k, fn: s.fn, ready: -1, idx: -1, vals: [], patEnd: -1, fv: null, ov: null, busy: false, going: false };
    if (kind === 'let' || kind === 'const' || kind === 'class') { b.idx = lets.length; lets.push(b); b.ready = Infinity; }
    binds.push(b); s.names.set(t.value, b);
    return b;
  }
  const ref = (k) => { const r = { name: toks[k].value, tok: k, scope: sc, fn, b: null, ok: null }; refs.push(r); fn.refs.push(r); return r; };   // b: its binding, once all are known; ok: the entry of `allow` that lets it off, if one does
  const any = (a, b) => (a === NONE ? b : b === NONE ? a : { any: [a, b] });
  const called = (d, name) => { if (d.fnx && !d.fnx.name) d.fnx.name = name; };
  const keep = (name, d) => { if (d === NONE) return; let a = props.get(name); if (!a) props.set(name, (a = [])); a.push(d); };
  // ({ a, b: c } = d): a is d.a and c is d.b, as with the names of a pattern in a declaration
  const apart = (lit, d) => { for (const [key, t] of lit.props) { if (t.ref) stores.push({ ref: t.ref, d: { member: key, obj: d } }); else if (t.objlit) apart(t.objlit, NONE); } };

  // ---- patterns and declarations
  // a name, [a, , b = 1, ...c] or { a, b: c, d = 1, [k]: e, ...f } at toks[i]: decl(k, key, deep) for every name it
  // binds, key being the property that a { ... } takes the name from, and deep saying that this { ... } lies inside
  // another pattern (so that nothing is known of the object it takes apart)
  function pattern(decl, deep = false) {
    if (P(i, '[')) {
      i++;
      while (!P(i, ']')) {
        if (P(i, ',')) { i++; continue; }
        if (P(i, '...')) i++;
        pattern(decl, true);
        if (P(i, '=')) { i++; assign(); }
        if (P(i, ',')) i++; else break;
      }
      expect(']');
    } else if (P(i, '{')) {
      i++;
      while (!P(i, '}')) {
        if (P(i, '...')) { i++; decl(i); i++; }
        else {
          if (P(i, '[')) { i++; assign(); expect(']'); expect(':'); pattern(decl, true); }
          else if (P(i + 1, ':')) {
            const t = toks[i]; i += 2;
            if (isOpen(toks[i])) pattern(decl, true); else { decl(i, t.type === 'str' ? t.value.slice(1, -1) : t.value, deep); i++; }
          } else { decl(i, toks[i].value, deep); i++; }
          if (P(i, '=')) { i++; assign(); }
        }
        if (P(i, ',')) i++; else break;
      }
      expect('}');
    } else { decl(i); i++; }
  }
  // after const, let or var; in the head of a for it returns true for `x of ...` and `x in ...`
  function declarators(kind, inFor) {
    for (;;) {
      const made = [], keys = [], deeps = [], simple = toks[i] !== undefined && toks[i].type === 'name';
      pattern((k, key, deep) => { made.push(declare(k, kind)); keys.push(key); deeps.push(deep); });
      const patEnd = i;
      const taken = (d) => made.forEach((b, k) => { if (keys[k] !== undefined) b.vals.push({ member: keys[k], obj: deeps[k] ? NONE : d }); });   // const { a, b: c } = d: a is d.a and c is d.b
      if (inFor && (N(i, 'of') || N(i, 'in'))) {
        if (toks[i++].value === 'of') assign(); else expression();
        for (const b of made) if (b.idx >= 0) b.ready = i;
        taken(NONE);
        return true;
      }
      let d = NONE;
      if (P(i, '=')) { i++; d = assign(); }
      for (const b of made) { if (b.idx >= 0) b.ready = i; if (!simple) b.patEnd = patEnd; }
      if (!simple) taken(d);
      else if (d !== NONE) { called(d, made[0].name); made[0].vals.push(d); }
      if (P(i, ',')) { i++; continue; }
      return false;
    }
  }

  // ---- functions and classes
  // toks[i] is the ( of the parameters, or the one bare parameter of an arrow function
  function func(o, nameTok = -1) {
    const f = newFn(o), oFn = fn, oSc = sc;
    fn = f;
    if (nameTok >= 0) { sc = newScope(oSc, f, false); declare(nameTok, 'fname').vals.push({ fnx: f }); }   // a function expression's own name: around its scope, so that the body may declare the name again
    sc = f.scope = newScope(sc, f, true);
    if (f.arrow && !P(i, '(')) { declare(i, 'param'); i++; }
    else {
      expect('(');
      while (!P(i, ')')) {
        if (P(i, '...')) i++;
        pattern((k, key) => { const b = declare(k, 'param'); if (key !== undefined) b.vals.push({ member: key, obj: NONE }); });   // ({ cb }) => cb(): whatever is handed in under cb
        if (P(i, '=')) { i++; assign(); }
        if (P(i, ',')) i++; else break;
      }
      expect(')');
    }
    if (f.arrow) {
      expect('=>');
      if (P(i, '{')) body(); else f.returns.push(assign());
    } else body();
    f.to = i; f.hi = lets.length;
    fn = oFn; sc = oSc;
    return f;
  }
  function body() { expect('{'); while (!P(i, '}')) statement(); i++; }
  function functionExpr() {   // at `function` or `async function`
    const from = i, isAsync = N(i, 'async');
    i += isAsync ? 2 : 1;
    const gen = P(i, '*'); if (gen) i++;
    const nameTok = P(i, '(') ? -1 : i++;
    return { fnx: func({ async: isAsync, gen, from, name: nameTok >= 0 ? toks[nameTok].value : '' }, nameTok) };
  }
  function functionDecl() {
    const from = i, isAsync = N(i, 'async');
    i += isAsync ? 2 : 1;
    const gen = P(i, '*'); if (gen) i++;
    const b = declare(i, 'function'); i++;
    b.vals.push({ fnx: func({ async: isAsync, gen, from, name: b.name }) });
  }
  function arrow(isAsync) { const from = i; if (isAsync) i++; return { fnx: func({ kind: 'arrow', arrow: true, async: isAsync, from }) }; }
  // a class after its name: `extends` and the body. Calling it runs the constructor and the field initialisers;
  // the methods are kept under their names like those of an object literal
  function classRest(name) {
    const cls = { ctors: [] }, start = i;
    if (N(i, 'extends')) { i++; operand(); }
    expect('{');
    while (!P(i, '}')) {
      if (P(i, ';')) { i++; continue; }
      const word = (w) => N(i, w) && !P(i + 1, '(') && !P(i + 1, '=') && !P(i + 1, ';') && !P(i + 1, '}');
      let isStatic = false, isAsync = false, gen = false, acc = false;
      if (word('static')) { isStatic = true; i++; if (P(i, '{')) { block(); continue; } }
      if (word('async') && !toks[i + 1].nl) { isAsync = true; i++; }
      if (P(i, '*')) { gen = true; i++; }
      if (word('get') || word('set')) { acc = true; i++; }
      const from = i; let key = null;
      if (P(i, '[')) { i++; assign(); expect(']'); }
      else { if (P(i, '#')) i++; const t = toks[i++]; if (t === undefined) fail('unexpected end of the script'); key = t.type === 'str' ? t.value.slice(1, -1) : t.value; }
      const nm = (name || 'class') + '.' + (key || '[...]');
      if (P(i, '(')) {
        const f = func({ kind: acc ? 'accessor' : 'method', async: isAsync, gen, from, name: nm });
        if (key === 'constructor' && !isStatic) cls.ctors.push(f); else if (!acc && key) keep(key, { fnx: f });
      } else {
        if (P(i, '=')) {
          i++;
          if (isStatic) assign();
          else { const f = newFn({ kind: 'field', from, name: nm }), oFn = fn, oSc = sc; fn = f; sc = f.scope = newScope(oSc, f, true); assign(); f.to = i; f.hi = lets.length; fn = oFn; sc = oSc; cls.ctors.push(f); }
        }
        if (P(i, ';')) i++;
      }
    }
    i++;
    if (!cls.ctors.length) { const f = newFn({ kind: 'method', from: start, name: (name || 'class') + '.constructor' }); f.to = i; f.hi = f.lo; cls.ctors.push(f); }   // so that a class always has something to run
    return cls;
  }

  // ---- expressions (each returns what the expression may be, see NONE)
  function expression() { let d = assign(); while (P(i, ',')) { i++; d = assign(); } return d; }
  // one expression without a comma at its top; binary operators are taken as they come (their precedence changes
  // nothing here)
  function assign() {
    const left = operand();
    let t = toks[i];
    if (t === undefined) return left;
    if (t.type === 'punct' && ASSIGN_OPS.has(t.value)) {
      const op = t.value; i++;
      const right = assign();
      if (left.member !== undefined) setKeys.add(left.member);
      if (right !== NONE && (op === '=' || op === '||=' || op === '??=' || op === '&&=')) {
        if (left.ref) { called(right, left.ref.name); stores.push({ ref: left.ref, d: right }); }
        else if (left.member !== undefined) { called(right, left.member); keep(left.member, right); sets.push({ obj: left.obj, key: left.member, d: right }); }
      }
      if (op === '=' && left.objlit) apart(left.objlit, right);
      return op === '=' ? right : NONE;
    }
    let d = left;
    for (;;) {
      t = toks[i];
      if (t === undefined) return d;
      if (t.type === 'punct') {
        const v = t.value;
        if (v === '?') { i++; const a = assign(); expect(':'); return any(a, assign()); }
        if (v === '&&' || v === '||' || v === '??') { i++; d = any(d, operand()); continue; }
        if (BINARY_OPS.has(v)) { i++; operand(); d = NONE; continue; }
      } else if (t.type === 'name' && (t.value === 'in' || t.value === 'instanceof')) { i++; operand(); d = NONE; continue; }
      return d;
    }
  }
  const startsExpr = (k) => { const t = toks[k]; return t !== undefined && !t.nl && !(t.type === 'punct' && ')]},;:'.includes(t.value)) && !(t.type === 'tmpl' && t.value[0] === '}'); };
  // prefix operators, then a primary expression with what follows it (members, calls, ++)
  function operand() {
    const t = toks[i];
    if (t === undefined) fail('unexpected end of the script');
    if (t.type === 'punct') {
      if (PREFIX_OPS.has(t.value)) { i++; operand(); return NONE; }
      if (t.value === '(' && P(match[i] + 1, '=>')) return arrow(false);
    } else if (t.type === 'name') {
      const v = t.value;
      if (v === 'await') { const k = i++; operand(); fn.awaits.push({ tok: k, end: i }); return NONE; }
      if (v === 'typeof' || v === 'void' || v === 'delete') { i++; operand(); return NONE; }
      if (v === 'yield') { i++; if (P(i, '*')) i++; if (startsExpr(i)) assign(); return NONE; }
      if (v === 'new') return postfix(newExpr());
      if (v === 'async' && toks[i + 1] !== undefined && !toks[i + 1].nl && ((P(i + 1, '(') && P(match[i + 1] + 1, '=>')) || (toks[i + 1].type === 'name' && P(i + 2, '=>')))) return arrow(true);
      if (P(i + 1, '=>')) return arrow(false);
    }
    return postfix(primary());
  }
  function primary() {
    const t = toks[i];
    if (t.type === 'num' || t.type === 'str' || t.type === 'regex') { i++; return NONE; }
    if (t.type === 'tmpl') { template(); return NONE; }
    if (t.type === 'punct') {
      if (t.value === '(') { i++; const d = expression(); expect(')'); return d; }
      if (t.value === '[') {   // what an array holds: whoever gets the array may call it, so it counts as called here
        const site = { tok: i, fn, callee: NONE, args: [], isNew: false, tg: null, imm: null, own: null, list: true };
        i++;
        while (!P(i, ']')) { if (P(i, ',')) { i++; continue; } const d = assign(); if (d !== NONE) site.args.push(d); if (P(i, ',')) i++; else break; }
        expect(']');
        if (site.args.length) fn.calls.push(site);
        return NONE;
      }
      if (t.value === '{') return objectLiteral();
      fail(`unexpected ${t.value}`);
    }
    const v = t.value;
    if (v === 'function' || (v === 'async' && N(i + 1, 'function') && !toks[i + 1].nl)) return functionExpr();
    if (v === 'class') {
      i++;
      const oSc = sc; sc = newScope(oSc, fn, false);
      let name = '';
      if (toks[i] !== undefined && toks[i].type === 'name' && !N(i, 'extends')) { name = toks[i].value; declare(i, 'fname'); i++; }
      const cls = classRest(name); sc = oSc;
      return { cls };
    }
    if (v === 'this' || v === 'null' || v === 'true' || v === 'false' || v === 'super' || v === 'import') { i++; return NONE; }
    if (RESERVED.has(v)) fail(`unexpected ${v}`);
    return { ref: ref(i++) };
  }
  function template() {
    if (toks[i].value[0] !== '`') fail('unexpected end of a template substitution');
    let t = toks[i++];
    while (t.open) { expression(); t = toks[i++]; if (t === undefined || t.type !== 'tmpl' || t.value[0] !== '}') fail('expected the rest of a template literal', i - 1); }
  }
  function objectLiteral() {
    const lit = { props: new Map(), pf: new Map(), po: new Map(), self: null, gets: [] }; lit.self = new Set([lit]); objs.push(lit);
    const put = (key, d) => { if (key === null || d === NONE) return; called(d, key); lit.props.set(key, lit.props.has(key) ? any(lit.props.get(key), d) : d); keep(key, d); };
    const endsKey = (k) => P(k, ',') || P(k, ':') || P(k, '(') || P(k, '}') || P(k, '=');
    i++;
    while (!P(i, '}')) {
      if (P(i, '...')) { i++; assign(); }
      else {
        let isAsync = false, gen = false, acc = false; const from = i;
        if (N(i, 'async') && !endsKey(i + 1)) { isAsync = true; i++; }
        if (P(i, '*')) { gen = true; i++; }
        const isGet = N(i, 'get');
        if ((isGet || N(i, 'set')) && !endsKey(i + 1)) { acc = true; i++; }
        const kt = i; let key = null;
        if (P(i, '[')) { i++; assign(); expect(']'); }
        else { const t = toks[i++]; if (t === undefined || (t.type !== 'name' && t.type !== 'str' && t.type !== 'num')) fail('expected a property key', kt); key = t.type === 'str' ? t.value.slice(1, -1) : t.value; }
        if (P(i, '(')) { const f = func({ kind: acc ? 'accessor' : 'method', async: isAsync, gen, from, name: key || '[...]' }); if (!acc) put(key, { fnx: f }); else if (isGet) lit.gets.push(f); }
        else if (P(i, ':')) { i++; put(key, assign()); }
        else {   // { a }: the key is a reference too ({ a = 1 } in a destructuring assignment)
          if (toks[kt].type !== 'name' || RESERVED.has(toks[kt].value)) fail('expected : after a property key', kt);
          const r = ref(kt);
          if (P(i, '=')) { i++; assign(); }
          put(key, { ref: r });
        }
      }
      if (P(i, ',')) i++; else break;
    }
    expect('}');
    return { objlit: lit };
  }
  function postfix(d) {
    for (;;) {
      const t = toks[i];
      if (t === undefined) return d;
      if (t.type === 'punct') {
        const v = t.value;
        if (v === '.' || v === '?.') {
          i++;
          if (v === '?.' && P(i, '(')) { d = { call: callArgs(d, false) }; continue; }
          if (v === '?.' && P(i, '[')) { i++; expression(); expect(']'); d = { some: d }; continue; }
          if (P(i, '#')) i++;
          const m = toks[i];
          if (m === undefined || m.type !== 'name') fail('expected a property name');
          i++; d = { member: m.value, obj: d }; continue;
        }
        if (v === '[') { i++; expression(); expect(']'); d = { some: d }; continue; }
        if (v === '(') { d = { call: callArgs(d, false) }; continue; }
        if ((v === '++' || v === '--') && !t.nl) { i++; d = NONE; continue; }
        return d;
      }
      if (t.type === 'tmpl' && t.value[0] === '`') {   // a tagged template calls its tag
        const site = { tok: i, fn, callee: d, args: [], isNew: false, tg: null, imm: null, own: null };
        template(); fn.calls.push(site); d = { call: site }; continue;
      }
      return d;
    }
  }
  // a call site: { tok, fn, callee, args, isNew } and, once the names are linked, tg (the functions the callee may be),
  // imm (what runs at the call: tg and the functions among the arguments) and own (functions it keeps to run later)
  function callArgs(callee, isNew) {
    const site = { tok: i, fn, callee, args: [], isNew, tg: null, imm: null, own: null };
    i++;
    while (!P(i, ')')) { site.args.push(assign()); if (P(i, ',')) i++; else break; }
    expect(')');
    fn.calls.push(site);
    // Object.assign(o, { m() {} }): what a literal written out there keeps is set on o, as by o.m = ...
    if (callee.member === 'assign') for (let k = 1; k < site.args.length; k++) { const lit = site.args[k].objlit; if (lit) for (const [key, d] of lit.props) { setKeys.add(key); sets.push({ obj: site.args[0], key, d }); } }
    return site;
  }
  function newExpr() {
    i++;
    if (P(i, '.')) { i += 2; return NONE; }   // new.target
    let d = N(i, 'new') ? newExpr() : primary();
    for (;;) {
      if (P(i, '.')) { i++; if (toks[i] === undefined) fail('expected a property name'); d = { member: toks[i++].value, obj: d }; }
      else if (P(i, '[')) { i++; expression(); expect(']'); d = { some: d }; }
      else break;
    }
    if (P(i, '(')) return { call: callArgs(d, true) };
    const site = { tok: i - 1, fn, callee: d, args: [], isNew: true, tg: null, imm: null, own: null };
    fn.calls.push(site);
    return { call: site };
  }

  // ---- statements
  function semi() {   // the end of a statement: a semicolon, or one that JavaScript puts in by itself
    if (P(i, ';')) { i++; return; }
    const t = toks[i];
    if (t === undefined || t.nl || P(i, '}')) return;
    fail(`unexpected ${t.value}`);
  }
  function block() { const o = sc; sc = newScope(o, fn, false); body(); sc = o; }
  function parenExpr() { expect('('); expression(); expect(')'); }
  function statement() {
    const t = toks[i];
    if (t === undefined) fail('unexpected end of the script');
    if (t.type === 'punct') {
      if (t.value === '{') return block();
      if (t.value === ';') { i++; return; }
    } else if (t.type === 'name') {
      switch (t.value) {
        case 'const': case 'let': case 'var': i++; declarators(t.value, false); return semi();
        case 'function': return functionDecl();
        case 'async': if (N(i + 1, 'function') && !toks[i + 1].nl) return functionDecl(); break;
        case 'class': { i++; const b = declare(i, 'class'); i++; b.vals.push({ cls: classRest(b.name) }); b.ready = i; return; }
        case 'if': i++; parenExpr(); statement(); if (N(i, 'else')) { i++; statement(); } return;
        case 'for': return forStatement();
        case 'while': i++; parenExpr(); return statement();
        case 'do': i++; statement(); if (!N(i, 'while')) fail('expected while'); i++; parenExpr(); if (P(i, ';')) i++; return;
        case 'return': i++; if (!(P(i, ';') || P(i, '}') || toks[i] === undefined || toks[i].nl)) fn.returns.push(expression()); return semi();
        case 'throw': i++; expression(); return semi();
        case 'break': case 'continue': i++; if (toks[i] !== undefined && toks[i].type === 'name' && !toks[i].nl && !RESERVED.has(toks[i].value)) i++; return semi();
        case 'debugger': i++; return semi();
        case 'try': {
          i++; block();
          if (N(i, 'catch')) { i++; const o = sc; sc = newScope(o, fn, false); if (P(i, '(')) { i++; pattern((k) => declare(k, 'catch')); expect(')'); } body(); sc = o; }
          if (N(i, 'finally')) { i++; block(); }
          return;
        }
        case 'switch': {
          i++; parenExpr(); expect('{');
          const o = sc; sc = newScope(o, fn, false);
          while (!P(i, '}')) {
            if (N(i, 'case')) { i++; expression(); expect(':'); }
            else if (N(i, 'default')) { i++; expect(':'); }
            else statement();
          }
          i++; sc = o; return;
        }
        case 'with': case 'export': fail(`${t.value} is not supported`); break;
        case 'import': if (!P(i + 1, '(') && !P(i + 1, '.')) fail('import declarations are not supported'); break;
        default: if (!RESERVED.has(t.value) && P(i + 1, ':')) { i += 2; return statement(); }   // a label
      }
    }
    expression(); semi();
  }
  function forStatement() {
    i++;
    if (N(i, 'await')) { fn.awaits.push({ tok: i, end: i + 1 }); i++; }
    expect('(');
    const o = sc; sc = newScope(o, fn, false);
    const rest = () => { expect(';'); if (!P(i, ';')) expression(); expect(';'); if (!P(i, ')')) expression(); };
    if (N(i, 'const') || N(i, 'let') || N(i, 'var')) { const kind = toks[i++].value; if (!declarators(kind, true)) rest(); }
    else if (P(i, ';')) rest();
    else { expression(); if (N(i, 'of')) { i++; assign(); } else if (!P(i, ')')) rest(); }   // (`k in o` was read as an expression)
    expect(')');
    statement();
    sc = o;
  }
  while (i < n) statement();
  root.to = n; root.hi = lets.length;

  // ---- names: every reference to the declaration it sees
  const free = [];
  for (const r of refs) {
    for (let s = r.scope; s; s = s.parent) { const b = s.names.get(r.name); if (b) { r.b = b; break; } }
    if (r.b) continue;
    if (r.name === 'arguments') { let f = r.fn; while (f.arrow) f = f.parent; if (f !== root) continue; }
    free.push({ name: r.name, line: line(r.tok) });
  }
  for (const x of allow) {   // an entry lets off the references that stand inside the piece of code it names, no others
    if (!x.code || !x.code.includes(x.name)) throw new Error(`harness scan: the allow entry for ${x.name} read by ${x.reader} must give the code that holds the read`);
    for (const f of fns) {
      if (f.name !== x.reader || f.to <= f.from) continue;
      const end = toks[f.to - 1].end;
      for (let p = src.indexOf(x.code, toks[f.from].start), q; p >= 0 && (q = p + x.code.length) <= end; p = src.indexOf(x.code, p + 1)) {
        for (const r of f.refs) if (r.name === x.name && toks[r.tok].start >= p && toks[r.tok].end <= q) r.ok = x;
      }
    }
  }
  for (const s of stores) if (s.ref.b) s.ref.b.vals.push(s.d);

  // ---- values: the functions (fv, pf, rv) and the object literals (ov, po, ro) that a binding, a property of a
  // literal and the result of a function may be; byName[m]: the functions kept under a property m anywhere; bySet[m]:
  // those of them put there by `o.m = ...` on an object that is no known literal
  const byName = new Map(), bySet = new Map();
  let named = false;   // may a property nothing is known of stand for every function kept under its name?
  const addAll = (s, out) => { if (s) for (const x of s) out.add(x); };
  const objsOf = (d) => {   // the object literals d may be: a set (not to be changed) or null
    if (d.objlit) return d.objlit.self;
    if (d.ref) return d.ref.b ? d.ref.b.ov : null;
    if (d === NONE) return null;
    const out = new Set(); ov(d, out);
    return out.size ? out : null;
  };
  // Is the object d surely none of the script's own: a global, something made with `new` from a class that is not the
  // script's (three.js, the browser), or a property of such a thing that the script never sets? Then its methods are
  // not those of the script's object literals, whatever they are called (scene.add is not the add of the game's pools)
  const foreign = (d) => {
    if (d.ref) {
      const b = d.ref.b;
      if (!b) return !['window', 'globalThis', 'self'].includes(d.ref.name);
      if (b.kind !== 'const' || b.vals.length !== 1 || b.busy) return false;   // (busy: a const that is made from itself, as in const a = new a.B())
      b.busy = true;
      const is = foreign(b.vals[0]);
      b.busy = false;
      return is;
    }
    if (d.member !== undefined) return !setKeys.has(d.member) && foreign(d.obj);
    return d.call !== undefined && d.call.isNew && targets(d.call).size === 0;
  };
  function ov(d, out) {
    if (d.objlit) out.add(d.objlit);
    else if (d.any) { ov(d.any[0], out); ov(d.any[1], out); }
    else if (d.ref) { if (d.ref.b) addAll(d.ref.b.ov, out); }
    else if (d.member !== undefined) { const t = objsOf(d.obj); if (t) for (const o of t) addAll(o.po.get(d.member), out); }
    else if (d.call && !d.call.isNew) for (const f of targets(d.call)) addAll(f.ro, out);
  }
  // asCallee: the value is called. Then a property of an object nothing is known of stands for every function kept
  // under its name, also when the callee got it by way of a variable (const c = o.cb; c()), of a pattern
  // (({ cb }) => cb()) or of what a function returns
  function fv(d, out, asCallee) {
    if (d.fnx) out.add(d.fnx);
    else if (d.cls) for (const f of d.cls.ctors) out.add(f);
    else if (d.any) { fv(d.any[0], out, asCallee); fv(d.any[1], out, asCallee); }
    else if (d.ref) {
      const b = d.ref.b;
      if (!b) return;
      addAll(b.fv, out);
      if (asCallee && named && b.vals.length && !b.going) { b.going = true; for (const v of b.vals) fv(v, out, true); b.going = false; }
    } else if (d.member !== undefined) {
      const t = objsOf(d.obj); let hit = false;
      if (t) for (const o of t) { const s = o.pf.get(d.member); if (s && s.size) { hit = true; addAll(s, out); } }
      if (!hit && asCallee && named) addAll((foreign(d.obj) ? bySet : byName).get(d.member), out);
    } else if (d.some) {   // o[k]: any function o keeps, and if none is known and it is called, any function kept anywhere
      const t = objsOf(d.some); let hit = false;
      if (t) for (const o of t) for (const s of o.pf.values()) if (s.size) { hit = true; addAll(s, out); }
      if (!hit && asCallee && named) for (const s of (foreign(d.some) ? bySet : byName).values()) addAll(s, out);
    } else if (d.call && !d.call.isNew) {
      if (d.call.callee.member === 'bind') fv(d.call.callee.obj, out, asCallee);
      else for (const f of targets(d.call)) { addAll(f.rv, out); if (asCallee && named && !f.going) { f.going = true; for (const r of f.returns) fv(r, out, true); f.going = false; } }
    }
  }
  // the functions the callee of a call may be (f.call(...) and f.apply(...) call f)
  function targets(site) { const c = site.callee; fv(c.member === 'call' || c.member === 'apply' ? c.obj : c, site.tg || (site.tg = new Set()), true); return site.tg; }
  const vars = binds.filter((b) => b.vals.length);
  for (const b of vars) { b.fv = new Set(); b.ov = new Set(); }
  for (const o of objs) for (const k of o.props.keys()) { o.pf.set(k, new Set()); o.po.set(k, new Set()); }
  for (const f of fns) { f.rv = new Set(); f.ro = new Set(); }
  for (const name of props.keys()) byName.set(name, new Set());
  const settle = () => {   // all sets only grow: again and again until none does
    for (let total = -1; ;) {
      let m = 0;
      for (const b of vars) { for (const d of b.vals) { fv(d, b.fv, false); ov(d, b.ov); } m += b.fv.size + b.ov.size; }
      for (const o of objs) for (const [k, d] of o.props) { fv(d, o.pf.get(k), false); ov(d, o.po.get(k)); }
      for (const st of sets) {   // o.key = value: every literal o may be gets the property
        const t = objsOf(st.obj);
        if (t && t.size) for (const o of t) { if (!o.pf.has(st.key)) { o.pf.set(st.key, new Set()); o.po.set(st.key, new Set()); } fv(st.d, o.pf.get(st.key), false); ov(st.d, o.po.get(st.key)); }
        else if (named) { if (!bySet.has(st.key)) bySet.set(st.key, new Set()); fv(st.d, bySet.get(st.key), false); }
      }
      for (const o of objs) { for (const s of o.pf.values()) m += s.size; for (const s of o.po.values()) m += s.size; }
      for (const [name, ds] of props) { const s = byName.get(name); for (const d of ds) fv(d, s, false); m += s.size; }
      for (const s of bySet.values()) m += s.size;
      for (const f of fns) { for (const d of f.returns) { fv(d, f.rv, false); ov(d, f.ro); } m += f.rv.size + f.ro.size; }
      if (m === total) return;
      total = m;
    }
  };
  settle(); named = true; settle();   // first what is known for sure, so that a known property is never looked up by name

  // ---- calls: what each runs at once (imm) and what it keeps to run later by itself (own)
  const used = new Set();
  for (const f of fns) for (const s of f.calls) {
    const tg = targets(s), c = s.callee, args = new Set();
    s.name = c.ref ? c.ref.name : c.member;
    for (const d of s.args) fv(d, args, false);
    s.imm = tg;
    if (args.size) {
      addAll(args, used);
      if (own.has(s.name)) s.own = args;
      else if (!user.has(s.name)) { s.imm = new Set(tg); addAll(args, s.imm); }
    }
    if (c.fnx) used.add(c.fnx);
    // an object literal handed to a call: the callee may read its properties there and then, which runs its getters
    // (Object.assign does: handles for window.__sim that are declared further down must go in by their descriptors),
    // and Object.values or Object.entries hand out the functions it keeps, for whoever gets the list to call
    const more = (list) => { if (s.imm === tg) s.imm = new Set(tg); addAll(list, s.imm); };
    if (!s.list && !(UNREAD.has(s.name) && ofObject(c))) for (const d of s.args) {
      const t = objsOf(d);
      if (t) for (const o of t) { if (o.gets.length) more(o.gets); if (OPENED.has(s.name)) for (const kept of o.pf.values()) more(kept); }
    }
  }
  for (const b of vars) addAll(b.fv, used);
  for (const o of objs) for (const s of o.pf.values()) addAll(s, used);
  for (const s of byName.values()) addAll(s, used);
  for (const f of fns) addAll(f.rv, used);
  // a function whose value went nowhere known runs where it is written
  for (const f of fns) if (f.parent && !used.has(f) && f.kind !== 'accessor') f.parent.calls.push({ tok: f.from, fn: f.parent, callee: NONE, args: [], isNew: false, tg: null, imm: new Set([f]), own: null, name: undefined });

  // ---- order. acc[f]: the let/const/class bindings declared outside f that running f may touch, itself or through
  // what it runs at once; accL[f]: the same with what it leaves to run later by itself. One bit a binding.
  const W = (lets.length + 31) >> 5;
  for (const f of fns) {
    f.acc = new Uint32Array(W);
    for (const r of f.refs) { const b = r.b; if (b && b.idx >= 0 && (b.idx < f.lo || b.idx >= f.hi)) f.acc[b.idx >> 5] |= 1 << (b.idx & 31); }
    f.accL = f.acc.slice();
    const out = new Set(), later = new Map();
    for (const s of f.calls) { for (const g of s.imm) if (g !== f) out.add(g); if (s.own) for (const g of s.own) if (!later.has(g)) later.set(g, s); }
    f.out = [...out];
    f.outL = [...new Set([...out, ...later.keys()])].filter((g) => g !== f);
    f.keeps = later;   // the functions left to run later when f runs, each with the call that keeps it (below: also by what f runs at once)
  }
  const spread = (key, edges) => {
    // callees before callers, so that the sets settle in a round or two
    const seen = new Uint8Array(fns.length), seq = [];
    const go = (f) => { seen[f.id] = 1; for (const g of f[edges]) if (!seen[g.id]) go(g); seq.push(f); };
    for (const f of fns) if (!seen[f.id]) go(f);
    for (let changed = true; changed;) {
      changed = false;
      for (const f of seq) {
        const a = f[key];
        for (const g of f[edges]) {
          const c = g[key];
          for (let x = 0; x < W; x++) {
            let add = c[x] & ~a[x];
            if (!add) continue;
            // but not the bindings declared inside f: they are f's own business, and every run of f has its own
            const base = x << 5;
            if (base + 32 > f.lo && base < f.hi) for (let bit = 0; bit < 32; bit++) { const id = base + bit; if (id >= f.lo && id < f.hi) add &= ~(1 << bit); }
            if (add) { a[x] |= add; changed = true; }
          }
        }
      }
    }
  };
  spread('acc', 'out'); spread('accL', 'outL');
  for (let changed = true; changed;) {
    changed = false;
    for (const f of fns) for (const g of f.out) for (const [k, site] of g.keeps) if (!f.keeps.has(k)) { f.keeps.set(k, site); changed = true; }
  }
  const has = (set, b) => (set[b.idx >> 5] >>> (b.idx & 31)) & 1;
  const label = (f) => `${f.kind === 'accessor' ? 'the getter of ' : ''}${f.name || (f.arrow ? 'an arrow function' : 'a function')} (line ${line(f.from)})`;
  // how g comes to touch b: the functions on the way and the reference at the end. A read that is not allowed is
  // looked for everywhere g leads to; only if there is none, an allowed one is given (ok: true)
  function chain(g, b, key, edges) {
    const seen = new Set(), path = [];
    let spare = null;
    const go = (f) => {
      if (seen.has(f) || !has(f[key], b)) return null;
      seen.add(f); path.push(f);
      for (const r of f.refs) if (r.b === b) { if (!r.ok) return r; spare ??= { path: [...path], ref: r, ok: true }; }
      for (const h of f[edges]) { const r = go(h); if (r) return r; }
      path.pop(); return null;
    };
    const r = go(g);
    return r ? { path: [...path], ref: r, ok: false } : spare || { path: [g], ref: null, ok: false };
  }
  // the bindings of f in a set that are not ready at token p (orAt: nor at it)
  function pending(f, set, p, orAt) {
    const out = [];
    for (let x = f.lo >> 5; x <= (f.hi - 1) >> 5; x++) {
      for (let m = set[x]; m; m &= m - 1) {
        const b = lets[(x << 5) + 31 - Math.clz32(m & -m)];
        if (b !== undefined && b.fn === f && (orAt ? b.ready >= p : b.ready > p)) out.push(b);
      }
    }
    return out;
  }
  // A finding: { name, decl (the line of the declaration), in (the function that declares it), at (the line of the
  // statement that sets the read off), line (the line of the read), by (the names of the functions from there to the
  // read), reader (the last of them: its own code holds the read), text (all of it in words) }; in waits also via
  // (the callee that keeps the function for later), kept (the text of that function) and wait (the line of the await)
  const early = [], waits = [], spared = [];
  const text = (f) => src.slice(toks[f.from].start, toks[f.to - 1].end);
  const note = (list, f, b, at, c, how, more) => list.push({
    name: b.name, decl: line(b.tok), in: f.name, at: line(at), line: c.ref ? line(c.ref.tok) : 0, by: c.path.map((g) => g.name), reader: c.path[c.path.length - 1].name, ...more,
    text: `${b.name} is read on line ${c.ref ? line(c.ref.tok) : '?'} by ${c.path.map(label).join(' -> ')}, ${how}, before its declaration on line ${line(b.tok)} has run`,
  });
  for (const f of fns) {
    if (f.lo === f.hi) continue;
    for (const r of f.refs) {   // in the function's own code (a default inside a pattern may read the names bound before it)
      const b = r.b;
      if (b && b.idx >= 0 && b.fn === f && r.tok < b.ready && !(b.patEnd >= 0 && r.tok > b.tok && r.tok < b.patEnd)) (r.ok ? spared : early).push({ name: b.name, decl: line(b.tok), in: f.name, at: line(r.tok), line: line(r.tok), by: [], reader: f.name, text: `${b.name} is read on line ${line(r.tok)}, before its declaration on line ${line(b.tok)} has run` });
    }
    const stops = [...f.awaits].sort((x, y) => x.end - y.end);
    for (const s of f.calls) {
      for (const g of s.imm) for (const b of pending(f, g.acc, s.tok, false)) { const c = chain(g, b, 'acc', 'out'); note(c.ok ? spared : early, f, b, s.tok, c, `run from line ${line(s.tok)}`, {}); }
      const a = stops.find((x) => x.end > s.tok);   // the first await that f comes to after this call
      if (!a) continue;
      // what this call leaves to run later: by itself, or by what it runs at once
      const kept = new Map(s.own ? [...s.own].map((k) => [k, s]) : []);
      for (const g of s.imm) for (const [k, site] of g.keeps) if (!kept.has(k)) kept.set(k, site);
      for (const [k, site] of kept) for (const b of pending(f, k.accL, a.end, true)) {
        const c = chain(k, b, 'accL', 'outL');
        note(c.ok ? spared : waits, f, b, s.tok, c, `left to run later by ${site.name} from line ${line(s.tok)} and free to do so while ${f.name || 'the function'} waits on line ${line(a.tok)}`, { via: site.name, kept: text(k), wait: line(a.tok) });
      }
    }
  }
  // the functions that run at once when f does (f itself among them)
  const runs = (f, out = new Set()) => { if (!out.has(f)) { out.add(f); for (const g of f.out) runs(g, out); } return out; };
  return { src, toks, line, fns, root, refs, binds, free, twice, early, waits, spared, runs };
}
