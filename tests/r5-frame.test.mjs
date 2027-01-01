// Frame time without a change of the picture (package "frame" of 2.13): the haze and the landing light are worked out only where
// they add something, a closed cloud deck is drawn before what it hides, the ground's corners are kept, the airframe's points are
// looked up only near the ground, the builders share one budget a frame and the displays take turns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { index, load, quality, three } from './harness.mjs';

const THREE = await three();

// The statements of main() that patch three's shader chunks, run on copies of three's tables (as shaderSetup() in render.test.mjs)
function chunks() {
  const { src, main } = index(), sim = load(['HZ', 'HZU', 'HZ_GLSL'], {});
  const T = { ...THREE, ShaderChunk: { ...THREE.ShaderChunk }, UniformsLib: { ...THREE.UniformsLib, fog: { ...THREE.UniformsLib.fog } },
    ShaderLib: Object.fromEntries(Object.entries(THREE.ShaderLib).map(([k, v]) => [k, { ...v, uniforms: { ...v.uniforms } }])) };
  const code = src.slice(main.byName.get('HZ_GLSL').to, main.byName.get('D').from), warned = [];
  new Function('THREE', 'HZ', 'HZU', 'HZ_GLSL', 'q3', 'setLoad', 'console', code)(T, sim.HZ, sim.HZU, sim.HZ_GLSL, quality(true).q3, () => {}, { warn: (m) => warned.push(m) });
  return { C: T.ShaderChunk, warned };
}
// the text between the brace at i and the one that closes it
function block(s, i) { let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) return s.slice(i + 1, k); } throw new Error('no end'); }

// ------------------------------------------------------------------ the haze
test('the haze colour is worked out only where the haze has a share, and the share is known outside', () => {
  const f = chunks().C.fog_fragment, m = /if \((.*)\) \{\n/.exec(f); assert.ok(m, 'there is no branch');
  const inner = block(f, m.index + m[0].length - 2), outer = f.replace(inner, '');
  // the colour, its tone mapping, its sRGB and the mix are in the branch, in this order, and nothing of them is left outside
  const order = ['vec3 fogC = hzHaze(', '#ifdef TONE_MAPPING', 'fogC = toneMapping(fogC);', '#endif', 'fogC = linearToOutputTexel(vec4(fogC, 1.0)).rgb;', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, fogF);'].map((s) => inner.indexOf(s));
  assert.ok(order.every((k, i) => k >= 0 && (!i || k > order[i - 1])), `${order}`);
  assert.ok(!/fogC|gl_FragColor|hzHaze/.test(outer));
  // the night lights of the ground read fogFactor after the chunk; a texture read in a branch would have no derivatives
  assert.ok(/float fogFactor = fogF\.g;/.test(outer.slice(0, m.index)) && !/texture/.test(f));
  for (const [o, c] of ['{}', '()']) assert.equal(f.split(o).length, f.split(c).length);
  assert.equal(f.split('#if').length, f.split('#endif').length);
  // where the branch is not taken the share was exactly 0 in all three colours: hzFog() and the depth, run as JavaScript
  const on = new Function('fogF', 'max', `return ${m[1]};`), tau = new Function('fogD', 'fogNear', 'fogFar', 'fogX', 'abs', 'exp', 'max', `return ${/float fogTau = (.*);/.exec(f)[1]};`);
  const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const share = (d, fx, z) => { const t = tau(d, 1500, 52500, fx, Math.abs, Math.exp, Math.max), s = ss(48000, 60000, d), [r, g, b] = [-0.3, 0, 0.55].map((k) => Math.max(1 - Math.exp(-t * (1 + k * z)), s)); return { r, g, b }; };
  let near = 0;
  for (const z of [0, 0.5, 1]) for (const fx of [-3, -0.3, 0, 0.0005, 0.8]) for (const d of [0, 1, 300, 1499.9, 1500, 1501, 1600, 5000, 50000, 70000]) {
    const q = share(d, fx, z), zero = q.r === 0 && q.g === 0 && q.b === 0;
    assert.equal(on(q, Math.max), !zero, `${d} m`); assert.equal(zero, d <= 1500); if (zero) near++;
  }
  assert.ok(near > 50);
  // each colour alone opens it
  for (const q of [{ r: 1e-7, g: 0, b: 0 }, { r: 0, g: 1e-7, b: 0 }, { r: 0, g: 0, b: 1e-7 }]) assert.ok(on(q, Math.max));
});

// ------------------------------------------------------------------ the landing light while it is off
test('a spot light without colour is skipped in every lit material, and the light stays in the scene', () => {
  const { C, warned } = chunks(), now = C.lights_fragment_begin, was = THREE.ShaderChunk.lights_fragment_begin; assert.deepEqual(warned, []);
  const g = /if \( (max\( spotLight\.color.*) > 0\.0 \) \{\n/.exec(now); assert.ok(g, 'the guard is not in the chunk');
  const body = block(now, g.index + g[0].length - 2), loop = now.slice(now.indexOf('spotLight = spotLights[ i ];'), now.indexOf('#pragma unroll_loop_end', g.index));
  // all of the light's work is in the guard, its reading stands before it, and nothing else of three's text has changed
  assert.ok(body.includes('getSpotLightInfo( spotLight, geometryPosition, directLight );') && body.trim().endsWith('RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'));
  assert.equal(body.match(/RE_Direct\(/g).length, 1); assert.ok(!/directionalLight|pointLight|pragma/.test(body));
  assert.ok(loop.startsWith('spotLight = spotLights[ i ];') && loop.replace(body, '').split('RE_Direct').length === 1);
  const bare = now.replace(g[0].trimEnd() + body + '}', () => body.trim()).replace('\n\t\tdirectLight.color *= csSh;', '');
  assert.ok(bare.endsWith(was), 'three\'s own text is no longer whole');
  // the preprocessor lines inside the guard pair up, so it opens and closes on the same paths
  assert.equal(body.match(/^\s*#if/gm).length, body.match(/^\s*#endif/gm).length);
  // three unrolls the loop by a pattern that ends at the first } before its pragma: that is the loop's own brace still
  const un = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
  assert.ok(readFileSync(new URL('../app/assets/three.module.min.js', import.meta.url), 'utf8').includes(un.source), 'three.js unrolls its loops another way now');
  const flat = now.replace(/NUM_(SPOT|DIR|POINT|HEMI|RECT_AREA)_LIGHTS/g, '1').replace(un, (_, a, b, s) => s);
  assert.ok(!flat.includes('#pragma') && flat.split('{').length === flat.split('}').length && flat.includes('spotLight = spotLights[ i ];'));
  // any colour at all lights, none does not
  const on = new Function('spotLight', 'max', `return ${g[1]} > 0.0;`), c = (r, gr, b) => on({ color: { r, g: gr, b } }, Math.max);
  assert.ok(!c(0, 0, 0) && c(1e-6, 0, 0) && c(0, 1e-6, 0) && c(0, 0, 1e-6));
  // three hands the shader colour x intensity: 0 with the light off. It is made once and never leaves the scene
  const { src } = index(), L = new THREE.SpotLight(0xfff2dc, 0), k = L.color.clone().multiplyScalar(L.intensity); assert.ok(!c(k.r, k.g, k.b));
  assert.ok(src.includes('scene.add(landL, landL.target);') && !/landL\.visible|remove\(landL/.test(src));
});

// ------------------------------------------------------------------ the closed deck
// updateWeather() with the weather of a preset, its cover set to `cover`; the camera 300 m + y over the ground's reference
function deck(preset, cover) {
  const C = () => new THREE.Color(), V = (x, y, z) => new THREE.Vector3(x, y, z), cp = V(0, 500, 0);
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'lyIn', 'lyMat', 'lyTop', 'LYG', 'updateWeather', 'clamp', 'sstep'], {
    THREE, camera: { position: cp, far: 84000 }, performance: { now: () => 0 }, wxStep() {}, todStep() {}, todSky() {}, strike() {}, state: 'menu', boltT: 0, bolt: {}, CSI: 0, updatePrecip() {},
    TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1, day: 1, night: 0, warm: 0 }, keyDir: V(0, 1, 0), TOP: C(), HOR: C(), _wc: C(),
    scene: { background: C(), fog: { color: C() } }, sky: { material: { uniforms: { sunV: { value: 0 } } } }, sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() },
    csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } }, TU: { uSnow: {}, uSnowH: {} },
  });
  Object.assign(sim.WX.c, sim.wxTarget(sim.WXP[preset], 300)); if (cover != null) sim.WX.c.lyC = cover;
  sim.at = (y) => { cp.y = y; sim.updateWeather(0.016, cp); const f = (m) => ({ on: m.visible, solid: !m.material.transparent, order: m.renderOrder, fade: m.material.uniforms.uFade.value, cov: m.material.uniforms.uCov.value }); return { top: f(sim.lyTop), base: f(sim.lyBot) }; };
  return sim;
}
test('a closed deck is drawn solid, its top before the trees and the ground; with holes or while it dissolves it stays as it was', () => {
  const holes = (fs, cov) => new Function('uCov', `return !(${/uCov > ([0-9.]+) \? 1\.0/.exec(fs)[0].split('?')[0]});`)(cov);
  for (const preset of ['rain', 'storm', 'snow', 'fog']) {
    const sim = deck(preset), c = sim.WX.c, up = sim.at(c.lyTop + 500), m = sim.lyTop.material, v = m.version;
    assert.deepEqual([up.top.on, up.top.solid, up.top.order], [true, true, -1.5], preset);
    assert.ok(m.depthWrite && m.depthTest && sim.lyBot.material.depthWrite, 'what is drawn later is hidden by its depth');
    if (preset !== 'fog') { const lo = sim.at(c.lyBot - 200); assert.deepEqual([lo.base.on, lo.base.solid, lo.base.order], [true, true, 2], preset); }
    // all the way through the layer: solid only with no hole and no fade, and back in turn whenever that ends
    let solid = 0, soft = 0;
    for (let y = c.lyBot - 300; y < c.lyTop + 300; y += 1) for (const q of Object.values(sim.at(y))) if (q.on) {
      assert.equal(q.solid, q.fade === 1, `${preset}, ${y} m`); if (q.solid) solid++; else { soft++; assert.equal(q.order, 2); }
    }
    assert.ok(solid > 200 && soft > 5, `${solid} ${soft}`); assert.equal(m.version, v, 'nothing asks for a new program');
  }
  // the preset of 94 % and a live cover that closes: never solid where the shader (in single precision) still cuts holes
  const cl = deck('cloudy'), t = cl.at(cl.WX.c.lyTop + 500).top; assert.deepEqual([t.on, t.solid, t.order], [true, false, 2]);
  const sim = deck('rain'), fs = sim.lyTop.material.fragmentShader, y = sim.WX.c.lyTop + 500;
  for (let cov = 0.99; cov <= 1; cov += 1e-5) { sim.WX.c.lyC = cov; const q = sim.at(y).top; if (q.solid) assert.ok(!holes(fs, Math.fround(q.cov)), `cover ${cov}`); }
  sim.WX.c.lyC = 0.9951; assert.ok(sim.at(y).top.solid); sim.WX.c.lyC = 0.995; assert.ok(!sim.at(y).top.solid);
});

// ------------------------------------------------------------------ the corners of the ground's triangles
// The relief and land cover of app/assets/teren.bin, as the game unpacks them (realMap() in terrain.test.mjs)
let relief;
function realMap() {
  if (relief) return relief;
  const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8')), bin = readFileSync(new URL('../app/assets/teren.bin', import.meta.url));
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), n = dv.getUint32(4, true), SEC = {};
  for (let k = 0, o = 8; k < n; k++) { const L = dv.getUint32(o, true); SEC[D.sections[k]] = new Uint8Array(inflateSync(bin.subarray(o + 4, o + 4 + L))); o += 4 + L; }
  const W = D.w, H = D.h, NC = W * H, hgt = new Int16Array(NC), pl = SEC.hgt;
  for (let j = 0; j < H; j++) for (let i = 0, r = j * W; i < W; i++) {
    const k = r + i; let v = pl[k] | (pl[NC + k] << 8); if (v >= 32768) v -= 65536;
    if (i) v += hgt[k - 1];
    if (j) { v += hgt[k - W]; if (i) v -= hgt[k - W - 1]; }
    hgt[k] = v;
  }
  return relief = { W, H, CELL: D.cell, X0: D.x0, Z0: D.z0, hgt, LA: SEC.lcA, LB: SEC.lcB, LCc: SEC.lcC, LDw: SEC.lcD };
}
const LAND = ['ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'watAt', 'cropAt', 'urbAt', 'hash2', 'vn', 'clamp', 'leafH'];

test('the ground with its corners kept in a table is the ground without one, to the last bit', () => {
  const map = realMap(), { X0, Z0 } = map, sim = load([...LAND, 'LS', 'groundH', 'groundS'], map), plain = load(LAND, map);
  // the triangles as they were worked out before the table, each corner anew (2.12)
  const want = (x, z, o) => {
    const LS = 50, h = plain.leafH, fx = (x - X0) / LS, fz = (z - Z0) / LS, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, xa = X0 + i * LS, za = Z0 + j * LS;
    if ((i + j) & 1) {
      const ha = h(xa, za), hd = h(xa + LS, za + LS);
      if (tx >= tz) { const hb = h(xa + LS, za); o[0] = (hb - ha) / LS; o[1] = (hd - hb) / LS; return ha + (hb - ha) * tx + (hd - hb) * tz; }
      const hc = h(xa, za + LS); o[0] = (hd - hc) / LS; o[1] = (hc - ha) / LS; return ha + (hc - ha) * tz + (hd - hc) * tx;
    }
    const hb = h(xa + LS, za), hc = h(xa, za + LS);
    if (tx + tz <= 1) { const ha = h(xa, za); o[0] = (hb - ha) / LS; o[1] = (hc - ha) / LS; return ha + (hb - ha) * tx + (hc - ha) * tz; }
    const hd = h(xa + LS, za + LS); o[0] = (hd - hc) / LS; o[1] = (hd - hb) / LS;
    return hd + (hc - hd) * (1 - tx) + (hb - hd) * (1 - tz);
  };
  const a = [0, 0], b = [0, 0]; let n = 0, bad = 0, seed = 7;
  const r = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296), at = (x, z) => {
    const w = want(x, z, a), s = n & 1 ? [sim.groundH(x, z), sim.groundS(x, z, b)] : [sim.groundS(x, z, b), sim.groundH(x, z)]; n++;
    if (!Object.is(s[0], w) || !Object.is(s[1], w) || !Object.is(a[0], b[0]) || !Object.is(a[1], b[1])) bad++;
  };
  // all over the map and beyond its rim, and along straight flights with the points of an airframe round each place, crossing
  // their own tracks, so that corners are taken over by others and come back
  for (let k = 0; k < 60000; k++) at(X0 - 9000 + r() * (map.W * map.CELL + 18000), Z0 - 9000 + r() * (map.H * map.CELL + 18000));
  for (let f = 0; f < 40; f++) {
    let x = -60000 + r() * 30000, z = -20000 + r() * 30000; const q = r() * 6.283, c = Math.cos(q) * 40, s = Math.sin(q) * 40;
    for (let k = 0; k < 500; k++) { x += c; z += s; for (const [u, v] of [[0, 0], [18, 0], [-18, 0], [0, 19], [0, -19], [0, 0], [5, 5]]) at(x + u, z + v); }
  }
  for (let k = 0; k < 2000; k++) at(X0 + Math.floor(r() * 8000) * 50, Z0 + Math.floor(r() * 6000) * 50);   // on the corners themselves
  assert.ok(n > 200000); assert.equal(bad, 0, `${bad} of ${n} places differ`);
});

test('a corner is worked out once while the aircraft stays by it', () => {
  let n = 0; const sim = load(['LS', 'groundH', 'groundS'], { X0: -1000, Z0: -3000, leafH: (x, z) => { n++; return x * 0.01 + z * 0.02; } }), o = [0, 0];
  for (let k = 0; k < 1000; k++) { sim.groundH(-980 + (k % 9) * 20, -2970 + (k % 7) * 20); sim.groundS(-980 + (k % 9) * 20, -2970 + (k % 7) * 20, o); }
  assert.ok(n >= 12 && n <= 25, `${n} corners worked out for 2000 questions about 4 x 4 squares`);
  assert.ok(Math.abs(o[0] - 0.01) < 1e-9 && Math.abs(o[1] - 0.02) < 1e-9);
});

// ------------------------------------------------------------------ the airframe's points
test('the points of the airframe are looked up only within three wingspans of the ground, and what is hit there is hit as before', () => {
  const none = () => {}, V = (x, y, z) => new THREE.Vector3(x, y, z), ask = { n: 0 };
  const stubs = Object.fromEntries(['buildCessna', 'buildVirus', 'buildGlider', 'buildPC9', 'buildAirliner', 'buildTyphoon', 'buildGripen', 'buildBlackHawk'].map((k) => [k, none]));
  const { PLANES } = load(['PLANES'], stubs); assert.ok(PLANES.length >= 8);
  const S = { pos: V(0, 0, 0), vel: V(60, 0, 0), q: new THREE.Quaternion() }, r = V(0, 0, 0), u = V(0, 0, 0), f = V(0, 0, 0);
  let slope = 0, hit = null, seed = 5; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const sim = load(['contact', 'PTW', 'clamp'], { S, AC: null, _r: r, _u: u, _f: f, STEP: 1 / 120, LND: null, turb: { t: 0 }, basis() { r.set(1, 0, 0).applyQuaternion(S.q); u.set(0, 1, 0).applyQuaternion(S.q); f.set(0, 0, -1).applyQuaternion(S.q); },
    surface: (x) => { ask.n++; return { h: 100 + slope * x, water: false }; }, gearH: () => sim.AC.gear, rvAt: () => false, crash: (why) => { hit = why; }, touchdown() {}, heliWheels() {}, HW: { d: -1 }, ldLift: none });
  for (const ac of PLANES) {
    sim.AC = ac; slope = 0; S.q.identity();
    assert.ok(ac.span > 8, ac.id);
    const at = (agl) => { ask.n = 0; hit = null; S.pos.set(0, 100 + ac.gear + agl, 0); sim.contact(); return ask.n; };
    assert.equal(at(3 * ac.span + 0.1), 1, `${ac.id}: high up only the ground under the middle`);
    assert.equal(at(3 * ac.span - 0.1), 1 + ac.pts.length, `${ac.id}: lower down every point`); assert.equal(hit, null);
    // the slope the ground would need for a point to touch from higher up, whatever the attitude: steeper than 70 degrees
    const reach = Math.max(...ac.pts.map((p) => Math.hypot(...p))), A = 3 * ac.span + ac.gear;
    assert.ok(Math.atan(Math.sqrt(A * A - reach * reach) / reach) * 57.2958 > 70, `${ac.id}: ${reach}`);
    // on slopes up to 65 degrees, in every attitude, at any height: crashed exactly where a point is in the ground
    let hits = 0, free = 0;
    for (let k = 0; k < 3000; k++) {
      slope = Math.tan(rnd() * 1.134); S.q.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(); at(rnd() ** 2 * 6 * ac.span);
      const touch = ac.pts.some(([x, y, z]) => S.pos.y + r.y * x + u.y * y + f.y * z < 100 + slope * (S.pos.x + r.x * x + u.x * y + f.x * z) + 0.05);
      assert.equal(hit != null, touch, `${ac.id}, ${S.agl} m`); if (touch) hits++; else free++;
    }
    assert.ok(hits > 200 && free > 200, `${hits} ${free}`);
  }
});

// ------------------------------------------------------------------ one budget for the builders
const LIMITS = [3, 3, 3, 4, 3, 1.5, 3, 4, 2, 3];   // ground, near and far roads, tall buildings, bridges, net, trees, houses, mountain shadows, street lights (level 1)
test('the builders take their slices out of one budget a frame, and each still gets a fifth of its own', () => {
  const { SLICE, sliceDl } = load(['clamp'], { performance: { now: () => 1000 } });
  // outside a flight every one has its whole limit, as it always had
  assert.equal(SLICE.left, Infinity); assert.deepEqual(LIMITS.map((m) => sliceDl(m) - 1000), LIMITS); assert.equal(sliceDl(1e9), 1e9 + 1000); assert.equal(SLICE.left, Infinity);
  // one alone has its whole limit in flight too
  for (const m of LIMITS) { SLICE.left = 5; assert.equal(sliceDl(m), 1000 + m); }
  // all busy in one frame: 29.5 ms it was
  SLICE.left = 5; const got = LIMITS.map((m) => sliceDl(m) - 1000), sum = got.reduce((a, b) => a + b);
  assert.ok(Math.abs(got[0] - 3) < 1e-9 && Math.abs(got[1] - 2) < 1e-9, 'the first ones first'); got.forEach((g, k) => assert.ok(g >= LIMITS[k] / 5 - 1e-9 && g <= LIMITS[k] + 1e-9, `${g} of ${LIMITS[k]}`));
  assert.ok(sum > 5 && sum < 10.5, `${sum} ms`);
  assert.equal(sliceDl(2, 500), 500.4, 'from a time of its own');
});

// A builder run with sliceDl() replaced: it notes the limit asked for and gives `ms` ms on a clock that moves on 1 ms at every look
function builder(names, stubs, run, ms) {
  let t = 0, n = 0; const asked = [], now = () => ++t;
  const sim = load(names, { ...quality(true), clamp: (v, a, b) => Math.min(Math.max(v, a), b), performance: { now }, sliceDl: (lim, at = now()) => { asked.push(lim); return at + ms; }, ...stubs(() => { n++; }) });
  const got = run(sim); return { asked, n, t, got };
}
test('every builder that works in slices asks for its deadline at the start of a slice and stops there', () => {
  const list = (f) => Array.from({ length: 100 }, f), p = { x: 50, y: 300, z: 50 }, MAP = { X0: 0, Z0: 0, W: 400, H: 400, CELL: 100 }, sstep = () => 0;
  // the generators: the pieces of work in their first slice. One that took no notice of the deadline would do them all
  for (const [what, lim, ...a] of [
    ['tall buildings', 4, ['ZG_MS', 'ZG_V', 'zgGen'], (one) => ({ GB: () => ({}), zgGeo: one }), (s) => s.zgGen(list(() => ({})))],
    ['bridges', 3, ['BR_R', 'ZG_V', 'brGen'], (one) => ({ GB: () => ({}), brGeo: one }), (s) => s.brGen(list(() => ({})))],
    ['street lights', 3, ['SL_R', 'slGen'], (one) => ({ RDS: { TS: 2048, NX: 9, NZ: 9, x0: 0, z0: 0 }, RWD: [[6]], hsh21: () => 0, rdCache: { get: () => list(() => ({ get c() { one(); return 0; }, p: [0, 0] })) }, rdDecode() {} }), (s) => s.slGen(0, 0)],
    ['mountain shadows', 2, ['TS_MS', 'tshGen'], (one) => ({ ...MAP, TSH: { n: 24, H: [], S: [], d: [], p: {}, t: {} }, mips: [null, { w: 1, h: 1, a: [0] }], tsSweep: one, tsPack() {} }), (s) => s.tshGen(0, 0, 1, 0, 1)],
  ]) {
    const go = (ms) => builder(a[0], a[1], (s) => { const it = a[2](s); it.next(); return it; }, ms), one = go(0.5), two = go(1.5);
    assert.deepEqual([one.n, two.n], [1, 2], what); assert.deepEqual(one.asked, [lim], what);
    const all = builder(a[0], a[1], (s) => { const it = a[2](s); let k = 1; while (!it.next().done) k++; return k; }, 0.5);
    assert.ok(all.asked.length === all.got && all.asked.every((m) => m === lim), `${what}: ${all.asked.length} deadlines for ${all.got} slices`);
  }
  // those whose generator reads a deadline kept outside it
  const job = { it: { next: () => ({ done: false }) } };
  const trees = builder(['tDL', 'updateTrees'], () => ({ ...MAP, sstep, TREE_CH: 500, TREE_R: 400, TREE_V: 400, treeEye: [0, 0], treeChunks: new Map(), TRU: { r: {}, k: {} }, treeGen() {} }), (s) => { s.tJob = job; s.updateTrees(p, 100, 0); return s.tDL; }, 7);
  assert.deepEqual([trees.asked, trees.got], [[12], 8]);
  const houses = builder(['hDL', 'hJob', 'updateHouses'], () => ({ ...MAP, sstep, BL_CH: 500, BL_B: 400, BL_R: 400, houses: new Map([1, 2, 3, 4].map((k) => [-k, { cx: 0, cz: 0, ims: [] }])), TU: { uHouR: {}, uHouK: {} }, houseGen() {} }), (s) => { s.hJob = job; s.updateHouses(p, 100, 0); return s.hDL; }, 7);
  assert.deepEqual([houses.asked, houses.got], [[4], 8]);
  const Ly = { tile: 512, job: job, B: { dl: 0 } }, roads = builder(['rdUpdate'], () => ({ RDS: {} }), (s) => { s.rdUpdate(Ly, 0, 0, 3); return Ly.B.dl; }, 7);
  assert.deepEqual([roads.asked, roads.got], [[3], 8]);
  const ground = builder(['frameNo', 'drawn', 'nJob', 'NT', 'updateTerrain'], () => ({ TOPL: 8, getNode: () => ({ mesh: { visible: true } }), selectNode() {}, nodes: new Map() }), (s) => { s.nJob = { next: () => ({ done: false }) }; s.updateTerrain(p, 3); return s.NT.dl; }, 7);
  assert.deepEqual([ground.asked, ground.got], [[3], 8]);
  const net = (ms) => builder(['lifeUpdate2', 'lJob'], (one) => ({ one, settings: {}, state: 'fly', LIM: {}, llN: 0, lifeOb: [], TOD: { night: 0 }, LN: { cx: 0, cz: 0, edges: [1] }, updateCars() {}, updateTrains() {}, updateShips() {}, lifeFlush() {} }), (s) => { s.lJob = { next: () => { s.one(); return { done: false }; } }; s.lifeUpdate2(0.016, p, 100); }, ms);
  assert.deepEqual([net(1.5).asked, net(1.5).n, net(4.5).n], [[1.5], 1, 4]);
});

test('frame() hands out the budget in flight, and the whole limits while it does not fly, after a start and after a jump', () => {
  // (the frames of this test are 20 ms long: a frame longer than a sixtieth of a second gets as much more, up to twice)
  for (const [gfx, ms] of [['low', 4 * (0.02 * 60)], ['mid', 8 * (0.02 * 60)], ['high', 8 * (0.02 * 60)]]) {
    let fail = false; const V = (x, y, z) => new THREE.Vector3(x, y, z), none = () => {}, seen = [], S = { pos: V(0, 500, 0), vel: V(0, 0, -60), q: new THREE.Quaternion(), w: V(0, 0, 0), ground: false, crashed: false };
    const sim = load(['frame', 'poseAhead', 'poseBack', '_xp', '_dq', 'V3', 'STEP', 'acc', 'clamp', 'PRG', 'prGovern', 'idleMs'], {
      THREE, S, performance: { now: () => 0 }, settings: { start: null }, window: {}, requestAnimationFrame: none, padFrame: none, ...quality(true, gfx), buildOn: none, readKeys: none, bounds: none, MIS: {}, misTick: none, engineRpm: none, step: none,
      updateBoom: none, boom: null, updateAirports: none, updatePlane: none, updateShadow: none, updateCamera: none, drawHud: none, updateTerrain: () => seen.push(sim.SLICE.left), camera: { position: V(0, 0, 0) }, updateWorld() { if (fail) throw new Error('x'); }, tshUpdate: none, updateSea: none,
      updateTraffic: none, updateLights: none, updateFx: none, view: 0, cabinLight: none, updateHUD: none, sfx: { update: none }, scene: {}, pr: 1, renderer: { render: none, getContext: none, setPixelRatio: none },
    });
    let t = 0; const run = (sec) => { seen.length = 0; for (let k = 0; k < sec * 50; k++) { sim.frame(t += 20); assert.equal(sim.SLICE.left, Infinity, 'outside the frame there is no budget'); } return new Set(seen); };
    assert.deepEqual([...run(0.5)], [Infinity], 'in the menu');
    sim.state = 'fly'; assert.deepEqual([...run(7.5)], [Infinity], 'the first seconds of a flight'); run(1); assert.deepEqual([...run(5)], [ms], gfx);
    S.pos.x += 4000; run(0.1); assert.equal(seen[1], Infinity, 'after a jump'); assert.deepEqual([...run(7)], [Infinity]); run(1); assert.deepEqual([...run(2)], [ms]);
    fail = true; assert.throws(() => sim.frame(t += 20)); assert.equal(sim.SLICE.left, Infinity); fail = false;
    sim.state = 'pause'; assert.deepEqual([...run(1)], [Infinity]);
  }
});

// ------------------------------------------------------------------ work in turn
test('the readouts, the small map and the panel come in frames of their own, ten times a second each', () => {
  const hud = (view) => {
    const log = [], el = () => ({ style: {}, textContent: '' }), none = () => {};
    const sim = load(['hudT', 'updateHUD', 'clamp', 'fmt'], {
      view, S: { vel: new THREE.Vector3(0, 0, -50), pos: { x: 0, y: 500, z: 0 }, agl: 200, thr: 0.5, ias: 50, ground: false, crashed: false }, AC: { gear: 1, vne: 90 }, RD: new Proxy({}, { get: (o, k) => (o[k] ??= el()) }),
      hudSpeed: () => { log.push('read'); return 50; }, heading: () => 0, conv: 0, turb: { wind: { x: 0, z: 0 } }, stallW: () => false, X0: -1e5, XM: 1e5, Z0: -1e5, ZM: 1e5, $: el, document: { body: { classList: { toggle: none } } }, state: 'fly',
      drawMini() { log.push('map'); }, tgtCard() { log.push('card'); }, drawPanel() { log.push('panel'); }, terrAhead: none, settings: {}, fInt: none, flapIdx: none,
    });
    return { sim, run: (dt, n) => Array.from({ length: n }, () => { log.length = 0; sim.updateHUD(dt); return log.join(' '); }) };
  };
  // 60 frames a second from the seat: never two of them in one frame; the order is readouts, map, panel
  const seat = hud(1).run(1 / 60, 600), kinds = new Set(seat), count = (a, s) => a.filter((x) => x.split(' ').includes(s)).length;
  assert.deepEqual([...kinds].sort(), ['', 'map card', 'panel', 'read']);
  for (const s of ['read', 'map', 'panel']) assert.ok(count(seat, s) >= 85 && count(seat, s) <= 101, `${s}: ${count(seat, s)} in 10 s`);
  const k = seat.indexOf('read'); assert.deepEqual(seat.slice(k, k + 4), ['read', 'map card', 'panel', '']);
  // from outside no panel; when the view changes the panel comes with its next turn
  const out = hud(0); assert.equal(count(out.run(1 / 60, 600), 'panel'), 0); out.sim.view = 1; assert.equal(count(out.run(1 / 60, 9), 'panel'), 1);
  // on a slow phone (20 frames a second, and the longest step frame() lets through) nothing is left out: each as often as the readouts
  for (const dt of [1 / 30, 0.05, 0.07, 0.2]) { const a = hud(1).run(dt, 300), n = count(a, 'read'); assert.ok(n >= 70 && Math.abs(count(a, 'map') - n) <= 1 && Math.abs(count(a, 'panel') - n) <= 1, `${dt}: ${n}, ${count(a, 'map')}, ${count(a, 'panel')}`); }
});

test('the clouds over the thermals are not worked out in the frame that works out the shadows of the clouds', () => {
  let now = 1e6, done = []; const p = { x: 800, y: 1000, z: 800 };
  const sim = load(['cl', 'updateClouds', 'cluT', 'TH', 'thAge', 'thLife', 'thSun', 'updateThermals', 'wxWindAt', '_thm', 'turb', 'V3', 'clamp', 'sstep', 'rng'], {
    THREE, X0: 0, Z0: 0, conv: 0, NCL: 0, NTH: 64, CS_A: 0, THP: 5, TSP: 3, PUFF: 6, SPP: 4, csT: 0, cshT: 0, cshX: 0, cshZ: 0, csSort() {}, cshUpdate() { done.push('shadows'); }, csMesh: {}, csCloud() {}, csOff() { done.push('thermals'); }, csFade() {}, setCluster() {}, thCell: () => null,
    performance: { now: () => now }, WX: { c: { cu: 0.35, cuB: 2000, cuS: 1, lyC: 0, rain: 0, snow: 0, storm: 0, snowG: 0, we: 0, wn: -3 }, ref: 300 }, TOD: { el: 50, az: 250 },
  });
  const go = (dt) => { now += dt * 1000; done = []; sim.updateClouds(p); sim.updateThermals(dt, p); return done.join(' '); };
  assert.equal(go(1 / 60), 'shadows thermals', 'at a new place both are there at once');
  const f = Array.from({ length: 1200 }, () => go(1 / 60)), n = (s) => f.filter((x) => x === s).length;
  assert.equal(n('shadows thermals'), 0); assert.ok(n('shadows') >= 38 && n('thermals') >= 37, `${n('shadows')} and ${n('thermals')} in 20 s`);
  p.x += 5000; assert.equal(go(1 / 60), 'shadows thermals', 'after a jump too');
});

test('of the buffers of the cars, the trains and their lights only the part in use is sent', () => {
  const sim = load(['lifeFlush', 'lLight', 'LLN', 'llN', 'llPts'], { THREE, scene: { add() {} }, glowMat: new THREE.PointsMaterial(), LIM: {} });
  new Function('llGeo', 'llPos', 'llCol', 'llGp', 'THREE', /llGeo\.setAttribute\('position'.*/.exec(index().src)[0])(sim.llGeo, sim.llPos, sim.llCol, sim.llGp, THREE);   // the game's own line
  for (const [k, i] of [['car', 7], ['bus', 0], ['train', 40]]) { const m = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 40); m.setColorAt(0, new THREE.Color()); sim.LIM[k] = { m, n: 40, i }; }
  const ranges = (a) => a.updateRanges.map((r) => [r.start, r.count]), { car, bus, train } = sim.LIM, g = sim.llPts.geometry.attributes;
  for (let k = 0; k < 5; k++) sim.lLight(k, 2, 3, 1, 1, 1, 2);
  // every frame, also where nobody took the ranges of the last one (a mesh out of view): one range, from the start
  for (let n = 1; n <= 3; n++) {
    const v = car.m.instanceMatrix.version; sim.lifeFlush(true);
    assert.deepEqual([ranges(car.m.instanceMatrix), ranges(car.m.instanceColor), car.m.count, car.m.visible], [[[0, 112]], [[0, 21]], 7, true]); assert.equal(car.m.instanceMatrix.version, v + 1);
    assert.deepEqual([ranges(train.m.instanceMatrix), ranges(train.m.instanceColor)], [[[0, 640]], [[0, 120]]]);
    assert.deepEqual([ranges(bus.m.instanceMatrix), bus.m.visible], [[], false]);
    assert.deepEqual([ranges(g.position), ranges(g.color), ranges(g.gp)], [[[0, 15]], [[0, 15]], [[0, 20]]]);
  }
  car.i = 9; sim.lifeFlush(false); assert.deepEqual(ranges(car.m.instanceMatrix), [[0, 144]]); assert.equal(sim.llPts.visible, false);
  // three sends start and count as numbers of the array, and the whole buffer when it makes it
  assert.ok(readFileSync(new URL('../app/assets/three.module.min.js', import.meta.url), 'utf8').includes('.BYTES_PER_ELEMENT,r,n.start,n.count)'));
});
