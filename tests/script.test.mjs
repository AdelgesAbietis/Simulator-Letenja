// The game's module script checked as a whole, without running it. The other tests load functions one by one and never
// run main(): in 2.10 a statement at the top of main() read `PRG`, a const declared 13 lines further down, every test
// passed and the game stopped as it started ("Cannot access 'PRG' before initialization"). Two checks, both made by
// scan() in harness.mjs (its notes say what a call is taken to run):
//   A  every name the script uses is declared in a scope around the use, or is a global listed in GLOBALS;
//   B  nothing that runs while main() starts reads a let, const or class binding before its declaration has run.
// Then each check is shown to have teeth: the script is changed in a copy and the change must be caught.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, scan, source } from './harness.mjs';

// The globals of JavaScript and of the browser that the script uses. A name that is neither declared nor listed here
// fails check A. Before adding one make sure the script means the browser's: a bare `name`, `event`, `status` or
// `length` is far more often a slip than a wish for window.name. One the script no longer uses must be taken off.
const GLOBALS = new Set([
  'Array', 'DataView', 'Date', 'Error', 'Float32Array', 'Float64Array', 'Infinity', 'Int16Array', 'Int32Array', 'JSON', 'Map', 'Math', 'Number', 'Object', 'Promise', 'Set',
  'String', 'Uint16Array', 'Uint32Array', 'Uint8Array', 'undefined',
  'AbortSignal', 'Blob', 'DecompressionStream', 'DeviceMotionEvent', 'Path2D', 'Response', 'TextDecoder', 'URL', 'addEventListener', 'atob', 'clearTimeout', 'console',
  'devicePixelRatio', 'document', 'fetch', 'innerHeight', 'innerWidth', 'localStorage', 'location', 'matchMedia', 'navigator', 'performance', 'removeEventListener',
  'requestAnimationFrame', 'screen', 'setInterval', 'setTimeout', 'window',
]);
// Callees that keep a function handed to them instead of running it at the call. Any other callee is taken to run it
// at once, so a helper of the game's own that keeps its callback for later belongs in one of the two lists.
// OWN: the function runs later by itself (timers, promise callbacks), also while main() stands at an `await` with
// half of its declarations still to come. Followed from the await on.
// USER: the function waits for an event. Not followed, on purpose: the game sets up its handlers section by section,
// between the awaits that let the loading bar move, and what they reach is declared further down as a rule. Followed
// like timers (to see it, add 'addEventListener' to OWN), six handlers of 2.10 give 68 reads of later declarations:
// all of them under the loading screen, which takes every tap, or behind `if (state !== 'fly') return`, which no
// reading of the text can see, but for one that can happen (a key pressed while the game loads is handed to the
// keydown handler at the next await, and that reads `state`). And such a read throws inside the handler, once: it
// does not stop the game. (A handler set as el.onclick = ... is kept under that name and never followed either.)
const OWN = ['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask', 'then', 'catch', 'finally'];
const USER = ['addEventListener', 'removeEventListener'];
// Reads that check B would report and that cannot happen, each proven by reading the code: `reader` is the function
// whose own code holds the read, `name` what it reads, `code` the piece of that function the proof is about (to the
// letter and within one line, with the one read in it), and `holds` says whether the rest of the script still reads
// the way the proof needs. An entry lets off that one read and nothing else: another read of the name counts, in the
// rest of `reader` too, and also on a way that leads through `reader`. An entry that lets nothing off any more fails
// the test.
const NOT_EARLY = [
  // seedClouds(WX.ready ? S.pos : camera.position): WX.ready is set by wxAnchor() alone, which runs at a start
  // (placeStart), long after `S`; the wxApply() at the top of main() that sets the first weather comes before it
  { reader: 'wxApply', name: 'S', code: 'WX.ready ? S.pos : camera.position', holds: () => src.split('WX.ready =').length === 2 && source('wxAnchor').includes('WX.ready = true;') },
];
// Reads by code that runs by itself while main() waits, known and left as they are (real, but harmless): `via` is the
// callee that keeps the function, `kept` that function to the letter, `name` what it reads. To be taken off when the
// game no longer does it.
const KNOWN_WAITS = [
  // the menu clock is started in the time-of-day section and `state` is declared after the last await of main():
  // should loading take 20 s from there on, the callback throws ("Cannot access 'state' before initialization")
  // every 20 s until `state` is there, and nothing else happens
  { via: 'setInterval', name: 'state', kept: "() => { if (state === 'menu') todUI(); }" },
];

const { src, toks, lineAt, outer, main } = index();
const check = (text, tokens) => scan(text, { line0: lineAt(0), toks: tokens, own: OWN, user: USER, allow: NOT_EARLY });
const known = (x, e) => x.via === e.via && x.name === e.name && x.kept === e.kept;
let whole;
const game = () => (whole ??= check(src, toks));
const mainOf = (s) => s.fns.find((f) => f.name === 'main' && f.parent === s.root);
const uniq = (list) => [...new Set(list)];
const names = (list) => uniq(list.map((x) => x.name)).sort();
// for a message: one line for every name and reader (a function called from fifty places reads its const fifty times)
const lines = (list) => {
  const seen = new Map();
  for (const x of list) { const k = `${x.name} ${x.reader ?? x.line}`; if (seen.has(k)) seen.get(k).n++; else seen.set(k, { text: x.text || `${x.name} (line ${x.line})`, n: 1 }); }
  const out = [...seen.values()].map((x) => `  ${x.text}${x.n > 1 ? ` (and ${x.n - 1} more like it)` : ''}`);
  return out.slice(0, 40).join('\n') + (out.length > 40 ? `\n  ... and ${out.length - 40} more` : '');
};

// ------------------------------------------------------------------ the walker itself, on small pieces of code
test('scan: names are told from keys, labels and text, and resolve through every kind of scope', () => {
  const free = (code) => names(scan(code).free);
  const cases = [
    ['f(); function f() { return g; } var g; h;', ['h']],                                           // hoisting
    ['{ const a = 1; let b = a; } a; b;', ['a', 'b']],                                              // blocks
    ['{ function f() {} } f();', ['f']],                                                            // a function declared in a block stays in it
    ['function f({ a, b: [c, ...d] }, e = a, ...g) { return a + c + d + e + g + b; }', ['b']],      // parameters: patterns, defaults, the rest
    ['const f = (a, { b }) => a + b + c; const g = async x => x + y;', ['c', 'y']],                 // arrow functions
    ['const f = function g() { return g; }; g;', ['g']],                                            // the name of a function expression
    ['try { t(); } catch (e) { e; } try {} catch {} e;', ['e', 't']],                               // catch
    ['for (let i = 0; i < n; i++) i; for (const k in o) k; for (const v of w) v; for (q of r) q; i;', ['i', 'n', 'o', 'q', 'r', 'w']],
    ['outer: for (;;) { inner: while (a) { continue outer; } break outer; }', ['a']],              // labels
    ['({ a: b, c, [d]: 1, e() { return f; }, get g() { return h; }, async *i() {}, "j": k }).l.m?.n;', ['b', 'c', 'd', 'f', 'h', 'k']],
    ['const t = `a${b}c${`d${e}`}f`; const glsl = `vec3 q = mix(u, v, w); // ${1}`;', ['b', 'e']],   // the text of a template is not code, ${...} is
    ['class A extends B { static s = C; #p = D; m(x) { return this.#p + x + E; } get q() { return F; } static { G; } } new A();', ['B', 'C', 'D', 'E', 'F', 'G']],
    ['a = b / c / d; e = /f/g.test(h);', ['a', 'b', 'c', 'd', 'e', 'h']],                           // division and a regular expression
    ['function f() { return arguments.length; } const g = () => arguments;', ['arguments']],
    ['function* g() { const x = yield; yield* h(x); } async function f() { for await (const x of y) await z(x); }', ['h', 'y', 'z']],
    ['switch (a) { case b: { let c; } default: c; }', ['a', 'b', 'c']],
    ['new A.B(c).d(e); new.target; import.meta.url; import("x");', ['A', 'c', 'e']],
    ['({ a, b = c } = d); [e, f] = [f, e];', ['a', 'b', 'c', 'd', 'e', 'f']],                       // assignment by pattern
    ['const f = (a) => ({ a, b: a ? c : d, ...e });', ['c', 'd', 'e']],
    ['let a = 1\nlet b = a\ndo a++\nwhile (a < 5)\nconst c = a\n+ b\nif (c) b = 2; else b = 3', []],    // statements with no semicolon
    ['typeof zz === "undefined" || zz;', ['zz']],
  ];
  for (const [code, want] of cases) assert.deepEqual(free(code), want, code);
  assert.deepEqual(names(scan('let a; { let a; } function f(b) { var b; function b() {} } let a; const c = 1, c = 2;').twice), ['a', 'c']);
  assert.deepEqual(scan('(function g() { let g; })(); const f = function h(h) { var h; };').twice, []);   // a function expression may declare its own name again
  assert.equal(scan('const a = 1;\n\nzz;', { line0: 300 }).free[0].line, 302);
  for (const bad of ['const a = ;', 'f(', 'a b', 'if (x) }', 'with (a) b;', 'const { a: } = b;']) assert.throws(() => scan(bad), /^SyntaxError: harness /, bad);
});

test('scan: what a call runs, and what is left for later', () => {
  const early = (code) => names(scan(code, { own: OWN, user: USER }).early), waits = (code) => names(scan(code, { own: OWN, user: USER }).waits);
  const cases = [
    ['a; const a = 1;', ['a']],
    ['const a = a + 1; const f = () => f, g = () => h, h = 2;', ['a']],
    ['f(); const a = 1; function f() { return a; }', ['a']],                                        // a call before the declaration
    ['const a = 1; f(); function f() { return a; }', []],                                           // and one after it
    ['g(); const a = 1; function f() { return a; } function g() { f(); }', ['a']],                   // through another function
    ['const f = () => a; f(); const a = 1;', ['a']],
    ['const f = () => a; const a = 1; f();', []],                                                   // written before, run after
    ['const o = { m() { return a; }, n: () => b }; o.m(); const a = 1, b = 2; o.n();', ['a']],        // a method of an object literal, and not its neighbour
    ['const o = {}; o.m = () => a; o.m(); const a = 1;', ['a']],                                    // a property set afterwards
    ['function mk() { const r = {}; r.run = () => a; return r; } const o = mk(), run = o.run; run(); const a = 1;', ['a']],
    ['const o = { run: () => a, stop() {} }, { stop: halt, run } = o; halt(); run(); const a = 1;', ['a']],   // taken out of an object by a pattern
    ['function go(p) { p.run(); this.run(); } go(x); const a = 1; const q = { run: () => a };', ['a']],   // nothing known of p: by the name of the property
    ['const p = { run() {} }, q = { run: () => a }; p.run(); const a = 1;', []],                    // but not when p is known
    ['const s = new Lib.Scene(), pool = { add() { return a; } }; s.add(1); s.kids.add(2); Math.add(3); new Lib.Box().add(4); const a = 1;', []],   // nor when it is surely not the script's
    ['const s = new Lib.Scene(); s.tick = () => a; s.tick(); s.kids = x; s.kids.add(1); const pool = { add() { return b; } }; const a = 1, b = 2;', ['a', 'b']],   // unless the script put it there
    ['class A { m() { return a; } } const o = new A(); o.m(); window.go(); window.go = () => b; const a = 1, b = 2;', ['a', 'b']],
    ['[1].forEach(() => a); const a = 1;', ['a']],                                                  // a callback runs at the call
    ['list.map(f); const a = 1; function f() { return a; }', ['a']],
    ['(() => a)(); (function () { return b; })(); const a = 1, b = 2;', ['a', 'b']],
    ['const mk = () => () => a; const g = mk(); g(); const a = 1;', ['a']],                          // a function that a call returned
    ['const f = x ? () => a : y || (() => b); f(); const a = 1, b = 2;', ['a', 'b']],
    ['const f = g.bind(null); f(); h.call(null); const a = 1, b = 2; function g() { return a; } function h() { return b; }', ['a', 'b']],
    ['const L = { k: [0, () => a] }; const a = 1;', ['a']],                                         // held in an array: taken as run where it is written
    ['function* g() { yield a; } g(); async function f() { await 0; return b; } f(); const a = 1, b = 2;', ['a', 'b']],
    ['new A(); class A { constructor() { this.x = k; } } const k = 1;', ['A', 'k']],
    ['Object.assign(t, { get v() { return a; }, set v(x) { b; } }); const a = 1, b = 2;', ['a']],       // a getter of an object handed over is read there
    ['function f() { g(); const a = 1; function g() { return a; } }', ['a']],                         // in any function, not only at the top
    ['for (const x of xs) { use(); const y = x; function use() { return y; } }', ['y']],
    ['function walk(n) { if (n) walk(n - 1); const size = n, add = () => size; add(); }', []],       // every run of a function has its own
    ['const { a, b = a } = o; const { c = d } = o, d = 1;', ['d']],
    ['const a = new a.B(); a.go(); const b = new c.D(), c = new b.E(); b.go();', ['a', 'c']],            // made from themselves: reported, and the scan does not go round in circles
    // a function picked by a key that is worked out: any of those the table keeps
    ['const t = { x: () => a, y() { return b; }, n: 1 }; t[k](); const a = 1, b = 2;', ['a', 'b']],
    ['const t = { x: () => a }, u = { y: () => b }, v = { Z: class { constructor() { this.c = c; } } }; t?.["x"]?.(); for (const k in u) u[k].call(null); new v[k](); const a = 1, b = 2, c = 3;', ['a', 'b', 'c']],
    ['const t = { x: () => a }, f = t[k]; f(); const a = 1;', ['a']],                                // by way of a variable
    ['const t = { x: () => a }; list.forEach(t[k]); const a = 1;', ['a']],                           // handed to a call
    ['function run(t) { t[k](); } run(x); const a = 1; const o = { m: () => a };', ['a']],           // nothing known of t: any function kept anywhere
    ['const s = new Lib.Scene(), o = { m: () => a }; s.kids[0](); const a = 1; o.m();', []],          // unless it is surely not the script's
    ['const names = { x: "y" }, o = { size: () => a }; String(names[k]); Math.max(list[0], p.size); const a = 1; o.size();', []],   // data picked by a key and handed to a call runs nothing
    // a function taken out of an object nothing is known of: by the name of its property, however the callee got it
    ['function run({ cb }) { cb(); } run({ cb: () => a }); const a = 1;', ['a']],                    // a parameter that is a pattern
    ['const run = ({ on: { done }, cb: go = () => 0 }) => { done(); go(); }; run(x); const a = 1, b = 2; const o = { done: () => a, cb: () => b };', ['a', 'b']],
    ['function run(o) { const { cb, on: { done } } = o; cb(); done(); } run(x); const a = 1, b = 2; const p = { cb: () => a, done: () => b };', ['a', 'b']],
    ['function run(os) { for (const { cb } of os) cb(); } run(x); const a = 1; const p = { cb: () => a };', ['a']],
    ['function run(o) { let cb; ({ cb } = o); cb(); } run(x); const a = 1; const p = { cb: () => a };', ['a']],
    ['function run(o) { const c = o.cb, d = c || (() => 0); d(); } run(x); const a = 1; const p = { cb: () => a };', ['a']],   // kept in a variable, and in another
    ['function pick(o) { return o.cb; } pick(x)(); const a = 1; const p = { cb: () => a };', ['a']],   // returned by a function
    ['function run({ cb }) { cb(); } const p = { cb: () => a }, q = { cb() {} }; const a = 1; run(p);', []],   // and called after the declaration: nothing
    // what else calls: a tagged template its tag, Object.values what the table keeps (like a list), Object.assign sets methods
    ['const o = { g() { return b; } }; f`x${1}`; o.g`y`; const a = 1, b = 2; function f() { return a; }', ['a', 'b']],
    ['const t = { x: () => a, n: 1 }, u = { y: () => b }; Object.values(t); for (const [k, f] of Object.entries(u)) f(); const a = 1, b = 2;', ['a', 'b']],
    ['const t = { x: () => a }; Object.keys(t); const a = 1; Object.values(t);', []],
    ['const g = new Lib.Group(), pool = { add() { return b; } }; Object.assign(g, { tick() { return a; } }); g.add(); g.tick(); const a = 1, b = 2;', ['a']],
    ['const g = new Lib.Group(); Object.assign(g, { tick() { return a; } }); g.add(); const a = 1; g.tick();', []],
    // the getters of an object literal run where it is handed to a call, also by way of a variable or of a function
    ['const o = { get v() { return a; } }, mk = () => ({ get w() { return b; } }); JSON.stringify(o); use(mk()); const a = 1, b = 2;', ['a', 'b']],
    ['function keys(o) { return o.v; } keys({ get v() { return a; } }); const a = 1;', ['a']],          // a function of the script's own that is called keys is not Object.keys
    // code that only runs later
    ['addEventListener("x", () => a); el.onclick = () => a; removeEventListener("x", f); const a = 1; function f() { return a; }', []],
    ['const o = { get v() { return a; }, set v(x) { a; } }; o.v; o.v = 1; t.w = { get v() { return a; } }; const p = { ...o }; const a = 1;', []],
    ['Object.defineProperties(t, Object.getOwnPropertyDescriptors({ get v() { return a; } })); const o = { get w() { return a; } }; Object.keys(o); Object.freeze(o); const a = 1;', []],
    ['setTimeout(() => a, 0); p.then(() => a); requestAnimationFrame(f); const a = 1; function f() { return a; }', []],
    ['function run(o) { list.forEach(o.cb); return Array.isArray(o.plan); } run(x); const a = 1; const p = { cb: () => a, plan: () => a };', []],   // a property handed to a call is data as a rule: not looked up by name
  ];
  for (const [code, want] of cases) { assert.deepEqual(early(code), want, code); assert.deepEqual(waits(code), [], code); }
  // left to run by itself before an await: the declarations after the await are not there yet
  const later = [
    ['async function m() { setTimeout(() => a, 0); p.then(() => b).catch(() => c); addEventListener("x", () => d); await 0; const a = 1, b = 2, c = 3, d = 4; }', ['a', 'b', 'c']],
    ['async function m() { start(); await 0; const a = 1; function start() { setInterval(tick, 5); } function tick() { return a; } }', ['a']],
    ['async function m() { go(); await 0; const a = 1, b = 2; function go() { setTimeout(() => a, 0); setTimeout(() => b, 0); } }', ['a', 'b']],   // every timer by itself
    ['async function m() { const a = 1; setTimeout(() => a + b, 0); const b = await 0; }', ['b']],
    ['async function m() { await 0; setTimeout(() => a, 0); const a = 1; }', []],                    // no await in between
    ['async function m() { el.onclick = () => setTimeout(() => a, 0); await 0; const a = 1; }', []],   // the timer is the user's to start
  ];
  for (const [code, want] of later) { assert.deepEqual(waits(code), want, code); assert.deepEqual(early(code), [], code); }
  const [w] = scan('async function m() {\n  setInterval(function tick() { return late; }, 5);\n  await 0;\n  const late = 1;\n}', { own: OWN }).waits;
  assert.deepEqual([w.name, w.via, w.kept, w.at, w.wait, w.decl, w.line, w.by], ['late', 'setInterval', 'function tick() { return late; }', 2, 3, 4, 2, ['tick']]);
  const [e] = scan('go();\nconst late = 1;\nfunction go() { step(); }\nfunction step() {\n  return late;\n}').early;
  assert.deepEqual([e.name, e.at, e.decl, e.line, e.by, e.reader], ['late', 1, 2, 5, ['go', 'step'], 'step']);
  assert.equal(e.text, 'late is read on line 5 by go (line 3) -> step (line 4), run from line 1, before its declaration on line 2 has run');
  // a read proven impossible is let off (allow), and only that read: the same name read elsewhere on the way still counts
  const ok = { reader: 'ok', name: 'a', code: 'return a' };
  const let1 = scan('go(); both(); const a = 1; function ok() { return a; } function go() { ok(); } function both() { ok(); bad(); } function bad() { return a; }', { allow: [ok] });
  assert.deepEqual([let1.early.map((x) => x.by.join(' ')), let1.spared.map((x) => x.by.join(' '))], [['both bad'], ['go ok']]);
  const let2 = scan('async function m() { setTimeout(tick, 0); setTimeout(tock, 0); await 0; const a = 1; function ok() { return a; } function tick() { ok(); } function tock() { ok(); return a; } }', { own: OWN, allow: [ok] });
  assert.deepEqual([let2.waits.map((x) => x.by.join(' ')), let2.spared.map((x) => x.by.join(' '))], [['tock'], ['tick ok']]);
  // and so does another read of it in the same function: the entry names a piece of code, not a function
  const off = (code, allow) => { const s = scan(code, { allow: [allow] }); return [s.early.map((x) => x.line), s.spared.map((x) => x.line), s.refs.filter((r) => r.ok === allow).map((r) => s.line(r.tok))]; };
  const guarded = { reader: 'go', name: 'a', code: 'on ? a : 0' };
  assert.deepEqual(off('go();\nconst a = 1;\nfunction go() {\n  use(on ? a : 0);\n}', guarded), [[], [4], [4]]);
  assert.deepEqual(off('go();\nconst a = 1;\nfunction go() {\n  use(on ? a : 0);\n  a;\n}', guarded), [[5], [], [4]]);
  assert.deepEqual(off('go();\nconst a = 1;\nfunction go() {\n  use(on ? a : 0, a);\n}', guarded), [[4], [], [4]]);
  assert.deepEqual(off('go();\nconst a = 1;\nfunction go() {\n  const g = () => use(on ? a : 0);\n  g();\n}', guarded), [[4], [], []]);   // only in the reader's own code
  assert.deepEqual(off('go();\nother();\nconst a = 1;\nfunction go() {\n  use(on ? a : 0);\n}\nfunction other() {\n  use(on ? a : 0);\n}', guarded), [[8], [5], [5]]);   // nor the same words in another function
  assert.deepEqual(off('use(on ? a : 0);\na;\nconst a = 1;', { ...guarded, reader: 'the script' }), [[2], [1], [1]]);   // (reads in the code of the function that declares the name)
  assert.throws(() => scan('a; const a = 1;', { allow: [{ reader: 'the script', name: 'a' }] }), /must give the code/);
});

// ------------------------------------------------------------------ the game's script
test('the script compiles as one piece, in strict mode as a module does', () => {
  // (the harness compiles it declaration by declaration and not in strict mode: a name declared twice in a scope, or
  // a word that only a module reserves, stops the whole script and shows in no piece of it)
  assert.doesNotThrow(() => new (async () => {}).constructor('"use strict";\n' + src));
  assert.deepEqual(game().twice, [], 'declared twice in one scope');
});

test('the scan sees the script the way the harness and the game do', () => {
  const s = game(), m = mainOf(s);
  assert.ok(s.fns.length > 500 && s.refs.length > 20000, `${s.fns.length} functions, ${s.refs.length} references`);
  // the same declarations at the top of main() as the harness's index, which finds them another way
  assert.deepEqual([...m.scope.names.values()].filter((b) => b.kind !== 'param').map((b) => b.name).sort(), [...main.byName.keys()].sort());
  // the start runs a good part of the game, but not the frame loop: frame() is only handed to requestAnimationFrame
  const runs = s.runs(m), frame = s.fns.find((f) => f.name === 'frame' && f.parent === m);
  assert.ok(runs.size > 300, `main() runs only ${runs.size} functions at once`);
  assert.ok(frame && !runs.has(frame), 'frame() must not count as run by the start');
  assert.ok(m.calls.some((c) => c.name === 'requestAnimationFrame' && c.own && c.own.has(frame)), 'main() hands frame() to requestAnimationFrame');
  assert.ok(m.awaits.length >= 5, 'main() waits for its data');
});

test('A: every name is declared where it is used, or is a known global', () => {
  const unknown = game().free.filter((f) => !GLOBALS.has(f.name));
  assert.equal(unknown.length, 0, `not declared in any scope around the use (misspelt? declared in another block? if it is a global of the browser, add it to GLOBALS in tests/script.test.mjs):\n${lines(unknown)}`);
  const used = new Set(game().free.map((f) => f.name));
  assert.deepEqual([...GLOBALS].filter((g) => !used.has(g)), [], 'listed in GLOBALS but no longer used by the script: take them off the list');
});

test('B: nothing that runs while main() starts reads a declaration that has not run yet', () => {
  const { early, spared, refs, line } = game(), waits = game().waits.filter((e) => !KNOWN_WAITS.some((x) => known(x, e)));
  const gone = NOT_EARLY.filter((x) => !refs.some((r) => r.ok === x)).map((x) => `\n(NOT_EARLY lets off ${x.name} read by ${x.reader} in "${x.code}", and ${x.reader} no longer has those words: if they were only rewritten, read the code again and put the new words in the entry)`).join('');
  assert.equal(early.length, 0, `read before the declaration has run, which stops the game with "Cannot access ... before initialization" (move the declaration up or the call down; if a condition makes the read impossible, add it to NOT_EARLY in tests/script.test.mjs and say why):\n${lines(early)}${gone}`);
  assert.equal(waits.length, 0, `read by a timer or a promise callback that can run while the function still waits, before the declaration (declare it before the await, or set the timer after it):\n${lines(waits)}`);
  for (const x of NOT_EARLY) {
    const off = refs.filter((r) => r.ok === x);   // the reads this entry lets off: the one it was proven for
    assert.equal(off.length, 1, `NOT_EARLY lists ${x.name} read by ${x.reader} in "${x.code}": that must be one read in the own code of ${x.reader}, and it is ${off.length} (has the code changed? read it again)`);
    assert.ok(spared.some((e) => x.reader === e.reader && x.name === e.name && e.line === line(off[0].tok)), `NOT_EARLY lists ${x.name} read by ${x.reader}, which the check would no longer report: take it off the list`);
    assert.ok(x.holds(), `NOT_EARLY lists ${x.name} read by ${x.reader} as impossible, but the code it was proven on has changed: read it again`);
  }
  for (const x of KNOWN_WAITS) assert.ok(game().waits.some((e) => known(x, e)), `KNOWN_WAITS lists ${x.name} read through ${x.via}, which the check no longer reports: take it off the list`);
});

// ------------------------------------------------------------------ teeth: a changed copy of the script must be caught
// [offset, text] puts text in at an offset of the script, [offset, end, text] replaces. No change adds a line, so the
// line numbers stay those of index.html
const changed = (...edits) => { let t = src; for (const [a, b, c] of edits.sort((x, y) => y[0] - x[0])) t = c === undefined ? t.slice(0, a) + b + t.slice(a) : t.slice(0, a) + c + t.slice(b); return check(t); };
const TOP = { off: main.from, line: main.line };   // where main()'s own code begins: just inside its body
// The last const at the top of main() that a function declared in main() reads in its own code, and that function
// (_xq and poseAhead() in 2.10; whatever the game looks like, something is declared last)
let late;
const lateOne = () => {
  if (late) return late;
  const s = game(), m = mainOf(s);
  const consts = [...m.scope.names.values()].filter((b) => b.kind === 'const').sort((x, y) => y.tok - x.tok);
  for (const b of consts) {
    const f = s.fns.find((g) => g.parent === m && g.kind === 'function' && m.scope.names.get(g.name)?.kind === 'function' && g.refs.some((r) => r.b === b));
    if (f) return (late = { name: b.name, decl: s.line(b.tok), fn: f.name });
  }
  throw new Error('no const at the top of main() is read by a function declared there');
};
// The getters in the statements at the top of main() that only hand on a let or const declared further down: the
// handles of window.__sim for what comes after them (PRG in 2.10)
const lateGetters = () => { const m = mainOf(game()); return game().fns.filter((f) => f.kind === 'accessor' && f.parent === m && f.refs.length === 1 && f.refs[0].name === f.name && f.refs[0].b?.fn === m && f.refs[0].b.ready > f.to); };

test('teeth, A: a misspelt name deep inside, a name declared nowhere and a declaration that went missing', () => {
  const s = game(), m = mainOf(s);
  // the most deeply nested reference to something declared in main() or around it, with its last letter doubled
  const depth = (f) => { let d = 0; for (; f.parent; f = f.parent) d++; return d; };
  const taken = new Set([...s.binds.map((b) => b.name), ...GLOBALS]);
  const deep = s.refs.filter((r) => r.b && (r.b.fn === m || r.b.fn === s.root) && !taken.has(r.name + r.name.at(-1))).reduce((a, r) => (depth(r.fn) > depth(a.fn) ? r : a));
  assert.ok(depth(deep.fn) >= 4, `the deepest reference is only ${depth(deep.fn)} functions deep`);
  const slip = deep.name + deep.name.at(-1);
  // a const at the top of main() that loses its declaration (the name there gets a tail) while its uses stay
  const uses = new Map();
  for (const r of s.refs) if (r.b && r.b.kind === 'const' && m.scope.names.get(r.name) === r.b && !outer.byName.has(r.name)) uses.set(r.b, [...(uses.get(r.b) || []), r]);
  const [gone, left] = [...uses].find(([b, list]) => list.length >= 3 && b.name !== deep.name);
  const copy = changed([toks[deep.tok].start, toks[deep.tok].end, slip], [TOP.off, ' if (zzNowhere) zzNeither = 1;'], [toks[gone.tok].end, 'ZzGone']);
  const free = copy.free.filter((f) => !GLOBALS.has(f.name));
  assert.ok(free.some((f) => f.name === slip && f.line === s.line(deep.tok)), `${deep.name} misspelt as ${slip} on line ${s.line(deep.tok)}, ${depth(deep.fn)} functions deep, was not noticed`);
  assert.ok(free.some((f) => f.name === 'zzNowhere' && f.line === TOP.line) && free.some((f) => f.name === 'zzNeither' && f.line === TOP.line), 'names declared nowhere, used at the top of main(), were not noticed');
  assert.deepEqual(free.filter((f) => f.name === gone.name).map((f) => f.line), left.map((r) => s.line(r.tok)), `the uses of ${gone.name}, whose declaration went missing`);
  assert.deepEqual(names(free), [gone.name, slip, 'zzNeither', 'zzNowhere'].sort(), 'and nothing else');
});

// One copy for all of check B. At the very top of main(), before anything is declared:
//   - the function that reads the last const is called: straight, through a function, through an arrow function kept
//     in a const, through a callback, through a method and through a getter that Object.assign reads; then out of a
//     table by a key that is worked out, and as an option that the callee takes out of its argument, by a pattern
//     in its parameters or into a variable first;
//   - it is also handed to a timer, to an event and to a const, and called by a getter that nothing reads;
//   - for every read that NOT_EARLY lets off: its reader is called by a function that does nothing else, and by one
//     that goes on to a function which reads the same name; for every read in KNOWN_WAITS: one more timer reads the
//     same name.
// The first call that main() makes gets the last const as a property { NAME } of an argument, and every getter of
// lateGetters() becomes a plain property: that was the bug of 2.10, `PRG` among the properties of an object in a
// statement above `const PRG`.
let copyB;
const copy = () => {
  if (copyB) return copyB;
  const s = game(), m = mainOf(s), { name, fn } = lateOne();
  const first = Math.min(...m.calls.filter((c) => c.name !== undefined && c.args.length).map((c) => c.tok));
  copyB = changed(
    [TOP.off, ` ${fn}(); zzVia(); function zzVia() { ${fn}(); } const zzArrow = () => ${fn}(); zzArrow(); [0].forEach(function zzEach() { ${fn}(); }); const zzObj = { zzMethod() { ${fn}(); } }; zzObj.zzMethod();` +
      ` Object.assign({}, { get zzGet() { return ${fn}(); } }); Object.defineProperties({}, Object.getOwnPropertyDescriptors({ get zzLazy() { return ${fn}(); } }));` +
      ` const zzTable = { zzKey() { ${fn}(); } }; zzTable['zz' + 'Key'](); (function zzTake({ zzCb }) { zzCb(); })({ zzCb() { ${fn}(); } }); (function zzAlias(zzO) { const zzC = zzO.zzOn; zzC(); })({ zzOn() { ${fn}(); } });` +
      ` setTimeout(function zzTimer() { ${fn}(); }, 0); addEventListener('zz', function zzEvent() { ${fn}(); }); const zzKept = function zzStored() { ${fn}(); };` +
      NOT_EARLY.map((x, k) => ` zzOnly${k}(); function zzOnly${k}() { ${x.reader}(); } zzBoth${k}(); function zzBoth${k}() { ${x.reader}(); zzReads${k}(); } function zzReads${k}() { return ${x.name}; }`).join('') +
      KNOWN_WAITS.map((x, k) => ` setInterval(function zzClock${k}() { return ${x.name}; }, 5);`).join('')],
    [toks[first].end, `{ ${name} }, `],
    ...lateGetters().map((f) => [toks[f.from].start, toks[f.to - 1].end, f.name]),
  );
  copyB.first = s.line(first);
  return copyB;
};
const by = (list, name, ...path) => list.filter((e) => e.name === name && e.by.join() === path.join());

test('teeth, B: the PRG case, a later const read in an earlier statement at the top of main()', () => {
  const { name, decl } = lateOne(), c = copy();
  const hit = c.early.filter((e) => e.name === name && e.by.length === 0);
  assert.deepEqual(hit.map((e) => [e.at, e.decl, e.in]), [[c.first, decl, 'main']], `${name} (declared on line ${decl}) read on line ${c.first}`);
  assert.equal(hit[0].text, `${name} is read on line ${c.first}, before its declaration on line ${decl} has run`);
  for (const f of lateGetters()) {
    const at = game().line(f.from), found = c.early.filter((e) => e.name === f.name && e.by.length === 0);
    assert.deepEqual(found.map((e) => e.at), [at], `${f.name}, a handle of window.__sim that is declared further down, written as a plain property on line ${at}`);
  }
});

test('teeth, B: an early call of a function that reads a later const: straight, through other functions, a callback, a method, a getter, a table, an option', () => {
  const { name, decl, fn } = lateOne(), c = copy();
  for (const path of [[fn], ['zzVia', fn], ['zzArrow', fn], ['zzEach', fn], ['zzMethod', fn], ['zzGet', fn], ['zzKey', fn], ['zzTake', 'zzCb', fn], ['zzAlias', 'zzOn', fn]]) {
    const hit = by(c.early, name, ...path);
    assert.ok(hit.length === 1 && hit[0].at === TOP.line && hit[0].decl === decl && hit[0].reader === fn, `${name} (line ${decl}) read by ${path.join(' -> ')}, called on line ${TOP.line}: ${JSON.stringify(hit)}`);
  }
  assert.equal(game().early.filter((e) => e.name === name).length, 0, 'and the script as it is has none of them');
});

test('teeth, B: a timer set before an await is caught; an event handler, a function that is only kept and a getter nobody reads are left alone', () => {
  const { name, fn } = lateOne(), c = copy(), s = game();
  const wait = s.line(mainOf(s).awaits.reduce((a, b) => (b.end < a.end ? b : a)).tok);   // the first await main() comes to
  const hit = by(c.waits, name, 'zzTimer', fn);
  assert.ok(hit.length === 1 && hit[0].via === 'setTimeout' && hit[0].at === TOP.line && hit[0].wait === wait, `${name} read by a timer set before the await on line ${wait}: ${JSON.stringify(hit)}`);
  for (const list of [c.early, c.waits]) for (const who of ['zzEvent', 'zzStored', 'zzLazy']) assert.equal(list.filter((e) => e.by.includes(who)).length, 0, `${who} only runs later`);
  assert.equal(c.early.filter((e) => e.by.includes('zzTimer')).length, 0, 'a timer does not run at once');
});

test('teeth, B: the two lists let off what was proven or is known, and nothing else', () => {
  const c = copy(), s = game();
  NOT_EARLY.forEach((x, k) => {
    assert.equal(by(c.spared, x.name, `zzOnly${k}`, x.reader).length, 1, `${x.name} read by ${x.reader} is let off`);
    assert.equal(c.early.filter((e) => e.name === x.name && e.by[0] === `zzOnly${k}`).length, 0, `${x.name} read by ${x.reader} is let off`);
    assert.equal(by(c.early, x.name, `zzBoth${k}`, `zzReads${k}`).length, 1, `${x.name} read by another function that runs after ${x.reader} must be caught`);
  });
  // one more read of the same name in the reader itself, outside the piece of code that was proven (in a copy of its
  // own: there the reader's every call is caught)
  const more = NOT_EARLY.map((x) => {
    const f = s.fns.find((g) => g.refs.some((r) => r.ok === x));
    assert.ok(f, `NOT_EARLY lets off no read of ${x.name} in ${x.reader} (see check B)`);
    const end = toks[f.to - 1];
    assert.equal(end.value, '}', `${x.reader} is expected to have its body in braces`);
    return { x, at: s.line(f.to - 1), edit: [end.start, `${x.name}; `] };
  });
  const second = changed(...more.map((m) => m.edit));
  for (const { x, at } of more) {
    assert.ok(second.early.some((e) => e.name === x.name && e.reader === x.reader && e.line === at), `one more read of ${x.name} in ${x.reader} itself, put in on line ${at}, must be caught`);
    assert.equal(second.refs.filter((r) => r.ok === x).length, 1, `and the read of ${x.name} in "${x.code}" is still the only one let off`);
  }
  KNOWN_WAITS.forEach((x, k) => {
    const hit = by(c.waits, x.name, `zzClock${k}`);
    assert.ok(hit.length === 1 && hit[0].via === 'setInterval' && !KNOWN_WAITS.some((y) => known(y, hit[0])), `${x.name} read by another timer must be caught: ${JSON.stringify(hit)}`);
  });
});

// ------------------------------------------------------------------ sources, licences and links
const file = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const page = () => file('app/assets/index.html');
const readme = () => file('README.md');
const flat = (t) => t.replace(/\s+/g, ' ').trim();
// what a reader sees of a piece of the page, with single spaces
const seen = (h) => flat(h.replace(/<br>|<\/(?:p|h\d|b|summary)>/g, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&amp;/g, '&'));
const dialog = () => { const h = page(), a = h.indexOf('id="dSrc"'); assert.ok(a > 0, 'the dialog is in the page'); return h.slice(h.lastIndexOf('<div', a), h.indexOf('id="srcOk"', a)); };
const readmeSources = () => { const r = readme(), a = r.indexOf('## Viri in licence'); assert.ok(a > 0); return r.slice(a); };
const licence = (id) => { const d = dialog(), a = d.indexOf('id="' + id + '"'); assert.ok(a > 0, id); return seen(d.slice(d.indexOf('>', a) + 1, d.indexOf('</div>', a))); };

test('the game loads its script library from its own files only', () => {
  const imports = [...src.matchAll(/\bimport\s*\(([^\n]*)/g)].map((m) => m[1]);
  assert.equal(imports.length, 1, 'one import in the script');
  assert.ok(imports[0].startsWith("new URL('three.module.min.js', location.href).href)"), imports[0]);
  assert.doesNotMatch(page(), /jsdelivr|unpkg|cdnjs|<script[^>]*\ssrc=/);
  assert.doesNotMatch(/if \(!THREE\) return fail\('([^']*)'\)/.exec(src)[1], /povezav|internet/i, 'the message does not send the player to check the connection');
});

test('every link in the page is https and opens outside the game', () => {
  const links = [...page().matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);
  assert.ok(links.length >= 10, links.length + ' links');
  for (const a of links) {
    assert.match(a, /\shref="https:\/\/[^"]+"/, a);
    assert.match(a, /\starget="_blank"/, a);
    assert.match(a, /\srel="noopener noreferrer"/, a);
  }
  // the app: its page stays on the game's host, and only an https link goes to the phone's browser
  const java = file('app/src/si/cessna/sim/MainActivity.java'), a = java.indexOf('shouldOverrideUrlLoading('), body = java.slice(a, java.indexOf('});', a));
  assert.match(body, /if \(HOST\.equals\(u\.getHost\(\)\)\) return false;/);
  assert.match(body, /if \("https"\.equals\(u\.getScheme\(\)\)\) try \{ startActivity\(new Intent\(Intent\.ACTION_VIEW, u\)\); \} catch \(Exception e\) \{ \}\s*return true;/);
});

test('the dialog and the README name the same sources, with the notices their licences ask for', () => {
  const d = dialog(), r = readmeSources();
  const urls = (t, re) => [...new Set([...t.matchAll(re)].map((m) => m[1]))].sort();
  assert.deepEqual(urls(d, /href="([^"]+)"/g), urls(r, /\]\((https?:[^)]+)\)/g), 'the same links');
  const td = seen(d), tr = flat(r.replace(/\]\([^)]*\)/g, '').replace(/[[\]\x60]/g, ''));
  for (const s of [
    'Copernicus DEM GLO-90, © DLR e.V. 2010-2014 in © Airbus Defence and Space GmbH 2014-2018',
    'produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-90.',
    'idarski model krošenj DMK 2023-2025 in gozdni sestoji: Zavod za gozdove Slovenije (javni podatki)',
    '© ESA WorldCover project 2021 / vsebuje spremenjene podatke Copernicus Sentinel (2021), ki jih je obdelal konzorcij ESA WorldCover (CC BY 4.0)',
    '© sodelavci OpenStreetMap, prek Overture Maps', 'roads.bin', 'zgradbe.bin', 'mostovi.bin', 'ladje.json', 'OurAirports (javna domena)', 'Natural Earth (javna domena)',
    'Weather data by Open-Meteo.com (CC BY 4.0)', 'adsb.lol (ODbL 1.0) in adsb.fi (samo za osebno nekomercialno rabo)',
    'Contains information from adsb.lol, which is made available here under the Open Database License (ODbL)',
    'three.js 0.170', 'Barlow in Barlow Semi Condensed: SIL Open Font License 1.1',
  ]) { assert.ok(td.includes(s), 'dialog: ' + s); assert.ok(tr.includes(s), 'README: ' + s); }
  // named also where they are chosen
  assert.match(page(), /id="oTraffic"[^\n]*adsb\.lol[^\n]*adsb\.fi/);
  assert.match(source('WXD'), /live: '[^']*Open-Meteo\.com/);
});

test('the licences of what is shipped are in the dialog in full', () => {
  const mit = file('LICENSE'), cr = /^ \* (Copyright .*)$/m.exec(file('app/assets/three.module.min.js').slice(0, 300))[1];
  assert.equal(licence('licGame'), flat(mit));
  // the library's own LICENSE file, word for word, with the years and the authors of the header of the file that is shipped
  assert.match(cr, /^Copyright \d{4}-\d{4} Three\.js Authors$/);
  assert.equal(licence('licThree'), flat(mit.replace(/^MIT License$/m, 'The MIT License').replace(/^Copyright .*$/m, cr.replace('Copyright ', 'Copyright © ').replace('Three.js Authors', 'three.js authors'))));
  const ofl = licence('licFont');
  // as in the OFL.txt that comes with the fonts, its older address included
  assert.ok(ofl.startsWith('Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow) This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is copied below, and is also available with a FAQ at: http://scripts.sil.org/OFL ---'));
  let at = 0;   // every part is there, in order
  for (const s of ['SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007', 'PREAMBLE The goals', 'DEFINITIONS "Font Software"', '"Reserved Font Name"', '"Original Version"', '"Modified Version"', '"Author"',
    'PERMISSION & CONDITIONS Permission is hereby granted', '1) Neither', '2) Original or Modified', '3) No Modified Version', '4) The name(s)', '5) The Font Software', 'TERMINATION This license becomes null and void',
    'DISCLAIMER THE FONT SOFTWARE IS PROVIDED "AS IS"', 'OTHER DEALINGS IN THE FONT SOFTWARE.']) { const k = ofl.indexOf(s, at); assert.ok(k >= at, s); at = k + s.length; }
  assert.equal(at, ofl.length, 'and nothing after it');
});

test('no en or em dash in the page and the README', () => {
  for (const [name, t] of [['index.html', page()], ['README.md', readme()]])
    t.split('\n').forEach((l, i) => { const k = l.search(/[\u2013\u2014]|&[nm]dash;|\\u201[34]/); assert.ok(k < 0, name + ':' + (i + 1) + ': ' + l.slice(Math.max(0, k - 30), k + 30)); });
});

// The app tells the page once that there is a game pad. A new choice under Grafika loads the page anew, and the new page was never told
test('a page loaded anew is told of the game pad again', () => {
  assert.match(source('gfxSet'), /location\.reload\(\)/);
  assert.match(source('padPoll'), /pad\.bridge/); assert.match(page(), /window\.__padOn = \(\) => \{ pad\.bridge = true; \};/);
  const java = file('app/src/si/cessna/sim/MainActivity.java'), a = java.indexOf('setWebViewClient('), client = java.slice(a, java.indexOf('\n        });', a));
  assert.match(client, /@Override public void onPageStarted\(WebView v, String url, Bitmap icon\) \{ padNew\(\); \}/);
  assert.match(client, /@Override public void onPageFinished\(WebView v, String url\) \{ padNew\(\); \}/);
  assert.match(java, /void padNew\(\) \{ synchronized \(pad\) \{ pad\.told = false; pad\.pressed = 0; \} \}/);
});

test('the number of airports in the menu and in the README is the number in the game', () => {
  const n = new Set(JSON.parse(file('app/assets/teren.json')).runways.map((r) => r.icao)).size;
  assert.ok(page().includes('Kvarnerja. ' + n + ' letališč,'), 'menu: ' + n); assert.ok(readme().includes('\n- ' + n + ' letališč,'), 'README: ' + n);
});
