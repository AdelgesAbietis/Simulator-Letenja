// Checks the harness itself: if it cuts index.html at the wrong places, every other test is meaningless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allBlocks, index, load, source, three, tokenize } from './harness.mjs';

const AsyncFunction = (async () => {}).constructor;
const compiles = (code, what) => assert.doesNotThrow(() => new AsyncFunction(code), what);

test('tokenizer: regular expressions, division and nested template literals', () => {
  const kinds = (s) => tokenize(s).map((t) => t.type + ':' + t.value);
  assert.deepEqual(kinds('a / b / c'), ['name:a', 'punct:/', 'name:b', 'punct:/', 'name:c']);
  assert.deepEqual(kinds('x = /[/]}/g.test(s)').slice(0, 3), ['name:x', 'punct:=', 'regex:/[/]}/g']);
  assert.deepEqual(kinds('return /a/'), ['name:return', 'regex:/a/']);
  const t = tokenize('`a${ {b: `c${d}`}.b }e` + 1');
  assert.equal(t[t.length - 1].value, '1');
  assert.deepEqual(t.filter((u) => u.type === 'tmpl').map((u) => u.value), ['`a${', '`c${', '}`', '}e`']);
});

test('tokenizer: the short cuts for plain names and single punctuators change nothing', () => {
  // names with letters beyond ASCII (inside, at the start, at the end), odd spaces and line breaks, a comment with no line after it
  const t = tokenize('aé = ñ1 + b$_2;\u00a0c\u2028dž(x?.y, .5) // end');
  assert.deepEqual(t.map((u) => u.type + ':' + u.value), ['name:aé', 'punct:=', 'name:ñ1', 'punct:+', 'name:b$_2', 'punct:;', 'name:c', 'name:dž', 'punct:(', 'name:x', 'punct:?.', 'name:y', 'punct:,', 'num:.5', 'punct:)']);
  assert.deepEqual(t.filter((u) => u.nl).map((u) => u.value), ['dž']);
  assert.deepEqual(t.map((u) => [u.start, u.end]).slice(0, 3), [[0, 2], [3, 4], [5, 7]]);
  // and the whole script: every token is where it says, none overlaps, and what lies between is space or a comment
  const { src, toks } = index();
  let p = 0;
  for (const u of toks) {
    assert.ok(u.start >= p && u.end > u.start && src.slice(u.start, u.end) === u.value, `token at offset ${u.start}`);
    const gap = src.slice(p, u.start);
    if (gap.trim() !== '' && !/^\s*(\/\/[^\n]*\s*|\/\*[^]*?\*\/\s*)+$/.test(gap)) assert.fail(`not space or a comment before offset ${u.start}: ${JSON.stringify(gap.slice(0, 60))}`);
    p = u.end;
  }
  assert.equal(src.slice(p).trim(), '');
});

test('destructuring declarations bind the right names', async () => {
  const { scanNames } = await import('./harness.mjs');
  assert.deepEqual(scanNames('const { a, b: c, d = 1, e: { f }, [k]: m, ...g } = o, [h, , i = 2, ...j] = p, n = q ? 1 : 2;'), ['a', 'c', 'd', 'f', 'm', 'g', 'h', 'i', 'j', 'n']);
});

test('every declaration found in main(), its blocks and the outer block compiles on its own', () => {
  const { src, outer, main } = index();
  assert.ok(main.decls.length > 300, `only ${main.decls.length} declarations in main()`);
  assert.ok(allBlocks(main).length >= 10, 'the bare blocks inside main()');
  for (const sc of [outer, main, ...allBlocks(main)]) {
    for (const d of sc.decls) compiles(src.slice(d.from, d.to), `${d.names.join(', ')} (line ${d.line})`);
  }
});

test('the code between the declarations compiles too, so no statement was cut in two', () => {
  const { src, outer, main } = index();
  for (const sc of [outer, main, ...allBlocks(main)]) {
    let p = sc.from;
    for (const d of sc.decls) { compiles(src.slice(p, d.from), `code before line ${d.line}`); p = d.to; }
    compiles(src.slice(p, sc.to), 'code after the last declaration');
  }
});

test('finds the declarations the tests use', () => {
  const { outer, main } = index();
  for (const n of ['clamp', 'lerp', 'sstep', 'fmt', 'hash2', 'settings', 'main', 'boot']) assert.ok(outer.byName.has(n), n);
  for (const n of ['S', 'groundH', 'airStep', 'groundStep', 'step', 'ldScore', 'apStep', 'planTick', 'wxWindAt', 'toLL', 'misTick']) assert.ok(main.byName.has(n), n);
  assert.match(source('clamp'), /^const clamp = /);
  assert.match(source('lifeGeo'), /^function lifeGeo\(/); // declared in the block of ground and water traffic
});

test('load() runs the simulator code with live bindings and stubs', async () => {
  const sim = load(['clamp', 'lerp', 'sstep']);
  assert.equal(sim.clamp(5, 0, 1), 1);
  assert.equal(sim.lerp(0, 10, 0.25), 2.5);
  assert.equal(sim.sstep(0, 1, 0.5), 0.5);
  const s = load(['hash2'], { extra: 1 });
  s.extra = 2;
  assert.equal(s.extra, 2);
  assert.throws(() => load(['clamp'], { clamp: () => 0 }), /both loaded and stubbed/);
  assert.throws(() => load(['noSuchThing']), /no declaration named noSuchThing/);
  const THREE = await three();
  assert.equal(new THREE.Vector3(3, 4, 0).length(), 5);
});
