// Houses, towns, churches and other tall buildings: the order they are drawn in, how the houses stand on the ground and differ,
// the belfries, and how the builders share their work out over the frames.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { index, load, quality, three } from './harness.mjs';

const THREE = await three();
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// a generator run to its end: what it returns
const finish = (it) => { let r; do r = it.next(); while (!r.done); return r.value; };

// zgradbe.bin as main() reads it
function buildings() {
  const raw = new Uint8Array(inflateSync(readFileSync(new URL('../app/assets/zgradbe.bin', import.meta.url)).subarray(8))), dv = new DataView(raw.buffer), NX = dv.getUint32(4, true), NZ = dv.getUint32(8, true);
  return { dv, NX, NZ, TS: dv.getUint32(12, true), x0: dv.getFloat32(16, true), z0: dv.getFloat32(20, true), offs: new Uint32Array(raw.buffer, 24, NX * NZ + 1), base: 24 + 4 * (NX * NZ + 1) };
}

// houseMeshes with a scene that only notes what is added
const HM = ['boxG', 'roofG', 'wallMat', 'WALLC', 'ROOFC', 'BLOCKC', 'roofH', '_m4', 'hDL', 'houseMeshes'];
function houseSim(stubs = {}) { const added = []; return Object.assign(load(HM, { THREE, V3, scene: { add: (m) => added.push(m) }, ...stubs }), { added }); }

// updateTall and updateBridges over one tile each, with a stand-in for the geometry of a structure: a strip of q.nv vertices
function tileSim(recs, stubs = {}) {
  const added = [], gone = [], strip = (g, q) => { for (let k = 0; k < q.nv; k++) { g.p.push(q.x, k, 0); g.n.push(0, 1, 0); g.c.push(1, 1, 1); g.w.push(0, 0); g.v++; } for (let k = 2; k < q.nv; k++) g.i.push(g.v - 1, g.v - 2, g.v - 3); };
  const tile = { i: 0, j: 0, recs, occ: null, mesh: null };
  const sim = load(['clamp', 'GB', 'zgMeshOf', 'zgNear', 'zgPut', 'zgClear', 'ZG_MS', 'ZG_V', 'zgJob', 'zgGen', 'ZG_R', 'updateTall', 'BR_R', 'brJob', 'brGen', 'brDrop', 'updateBridges'], {
    THREE, q3: (a, b) => b, TOD: { night: 0 }, zgMat: new THREE.MeshBasicMaterial(), scene: { add: (m) => added.push(m), remove: (m) => gone.push(m) },
    ZG: { TS: 4096, NX: 1, NZ: 1, x0: 0, z0: 0, offs: [0, 1] }, zgTiles: new Map([[0, tile]]), zgTile: () => tile, zgGeo: strip,
    MSD: { TS: 4096, NX: 1, NZ: 1, x0: 0, z0: 0 }, MST: new Map([[0, recs]]), brGeo: strip, brFarL: null, brLampMesh: () => null, ...stubs,
  });
  return Object.assign(sim, { tile, added, gone });
}

// The ground was drawn first and then painted over by the houses: 13 to 36 % of its pixels over a town, and its shader is the dearest
test('houses, tall buildings and bridges near by are drawn before the ground, the far regions are not', () => {
  const at = V3(2000, 300, 2000), h = houseSim();
  for (const m of finish(h.houseMeshes([[0, 100, 0, 10, 6, 8, 0, false, 0.5]]))) assert.equal(m.renderOrder, -1);
  assert.equal(h.added.length, 2);
  for (const up of ['updateTall', 'updateBridges']) {
    const t = tileSim([{ x: 1, nv: 9 }]);
    for (let k = 0; k < 9; k++) t[up](at);
    assert.ok(t.added.length > 0, `${up} built its tile`); for (const m of t.added) assert.equal(m.renderOrder, -1, up);
  }
  const far = [], f = load(['GB', 'zgMeshOf', 'FAR_TS', 'farMeshes'], { THREE, zgMat: new THREE.MeshBasicMaterial(), scene: { add: (m) => far.push(m) }, brGeo() {}, zgGeo: (g, q) => { for (let k = 0; k < 3; k++) { g.p.push(q.x, k, q.z); g.v++; } g.i.push(0, 1, 2); } });
  f.farMeshes([0, 1, 2].map((k) => ({ x: k * 30000, z: 0 })), [], []);
  assert.deepEqual(far.map((m) => m.renderOrder), [0, 0, 0]);
});

// ---- how houses stand on the ground, and how they differ
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
// three's lambert shaders after the hook of the material `name`, as it stands in index.html
function shaders(name) {
  const { src } = index(), head = `${name}.onBeforeCompile = `, a = src.indexOf(head) + head.length, env = load(['snowTop', 'HOUK'], { TU: {}, NIGHT: {} });
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  new Function(...Object.keys(env), `return ${src.slice(a, src.indexOf('\n  };', a) + 4)}`)(...Object.values(env))(sh);
  return sh;
}
// the corners and the middle of the house q = [x, y, z, w, hh, d, angle], on the ground `gr`
const corners = ([x, , z, w, , d, ang], gr) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => gr(x + a * Math.cos(ang) * w / 2 + b * Math.sin(ang) * d / 2, z - a * Math.sin(ang) * w / 2 + b * Math.cos(ang) * d / 2));
// one chunk of houses along a street on the ground `gr`
function streetSim(gr, stubs = {}) {
  return load(['clamp', 'sstep', 'hash2', 'RWD', 'HCL', 'CITY', 'cityAt', 'BL_CH', 'hDL', 'houseGen', 'buildHousesGrid', 'houseSeat', ...HM], {
    THREE, V3, q3: (a, b) => b, D: { places: [{ t: 1, x: 800, z: 800 }] }, scene: { add() {} }, RDS: {}, X0: 0, Z0: 0, CELL: 100, groundH: gr, leafH: gr, watAt: () => 0, flatAt: () => 0, padAt: () => null, zgOcc: () => false,
    roadAt: () => 0, urbAt: () => 0.9, rdChains: () => [200, 500, 800, 1100].map((z) => ({ c: 4, p: new Float32Array([0, z, 700, z + 90, 1600, z]) })), ...stubs,
  });
}
function street(gr) { const sim = streetSim(gr); return finish(sim.houseGen(0, 0))[0].userData.L; }

// The base was the lowest of three points of a finer terrain than the one that is drawn: 14 % of the houses of Idrija had the ground
// over half their wall at a corner, and 51 of them showed daylight under another
test('a house stands on the ground that is drawn: no daylight under its walls, and not dug into the slope', () => {
  const sim = load(['clamp', 'houseSeat'], { groundH: () => 0 }), seat = (gr) => { sim.groundH = gr; return sim.houseSeat(0, 0, 1, 0, 12, 10); };
  assert.equal(seat(() => 340), 340, 'on level ground');
  assert.equal(seat((x) => 340 + 0.3 * x), 339.5, 'on a slope half a metre under its middle');
  assert.equal(seat((x) => 340 + 0.01 * x), 340 - 0.06, 'not under its lowest corner');
  assert.equal(seat((x, z) => 340 - Math.hypot(x, z)), 340 - Math.hypot(6, 5) + 3.5, 'on a hump no higher than its walls reach down');
  const gr = (x, z) => 400 + 0.35 * x - 0.1 * z + 6 * Math.sin(x / 90) * Math.cos(z / 70), L = street(gr);
  let blocks = 0, dug = 0;
  for (const q of L) { const c = corners(q, gr), lo = Math.min(...c); assert.ok(q[1] >= lo - 1e-9 && q[1] - 4 < lo, `base ${q[1]}, lowest corner ${lo}`); if (q[7]) blocks++; if (gr(q[0], q[2]) - q[1] > 0.5 + 1e-9 && q[1] < lo + 3.5 - 1e-9) dug++; }
  assert.ok(L.length > 150 && blocks > 10, `${L.length} houses, ${blocks} blocks`); assert.equal(dug, 0);
});

test('the walls, what the shader knows of them and the collisions reach as far down as each other', () => {
  const hm = houseSim(), sim = load(['clamp', 'inPoly', 'zgIn', 'zgBase', 'obNear', 'OBW', 'roofH', 'obHit', '_ob', 'CTP'], { V3, obBr: [], brHit: () => null, lmHit: () => null, lifeHit: () => null });
  sim.obStatic = [];
  const M = new THREE.Matrix4(), p = V3(), r = new THREE.Quaternion(), s = V3(), F = shaders('wallMat').fragmentShader;
  for (const big of [false, true]) {
    const q = [20, 100, -30, 12, 9, 10, 0.4, big, 0.5]; finish(hm.houseMeshes([q]))[0].getMatrixAt(0, M); M.decompose(p, r, s);
    assert.ok(Math.abs(p.y + s.y - 109) < 1e-4, 'the walls end at their height');
    sim.obHouse = [q];
    for (const [y, hit] of [[p.y - 0.1, false], [p.y + 0.1, true], [108.9, true], [109 + (big ? 0.1 : 9), false]]) assert.equal(!!sim.obHit(20, y, -30), hit, `${y - 100} m from the base`);
    // windows are counted from the base up, not from the foot of the walls in the ground, and end under the top
    const skirt = (100 - p.y).toFixed(1); assert.ok(F.includes(`yy = vHL.y - ${skirt};`) && F.includes(`vHD.z - ${skirt});`), `${skirt} m in the shader`);
  }
});

test('houses of the same colour differ in brightness', () => {
  const hm = houseSim(), L = [], lum = (k) => k.r + k.g + k.b, c = new THREE.Color();
  for (let k = 0; k < 600; k++) L.push([k * 20, 0, 0, 10, 6, 8, 0, k % 5 === 4, (k + 0.5) / 600]);
  const [walls, roofs] = finish(hm.houseMeshes(L)), W = new Map(), R = new Map(), put = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  let nr = 0;
  L.forEach((q, n) => {
    const P = q[7] ? hm.BLOCKC : hm.WALLC, a = (q[8] * P.length) | 0; walls.getColorAt(n, c); put(W, (q[7] ? 'b' : 'w') + a, lum(c) / lum(P[a]));
    assert.ok(Math.abs(c.r / P[a].r - c.b / P[a].b) < 1e-4, 'brighter, not another colour');
    if (!q[7]) { const t = ((q[8] * 7.3) % 1 * hm.ROOFC.length) | 0; roofs.getColorAt(nr++, c); put(R, t, lum(c) / lum(hm.ROOFC[t])); }
  });
  for (const [m, lo, hi] of [[W, 0.9, 1.1], [R, 0.78, 1.18]]) for (const [k, v] of m) {
    const a = Math.min(...v), b = Math.max(...v), mean = v.reduce((x, y) => x + y) / v.length;
    assert.ok(a >= lo - 1e-4 && b <= hi + 1e-4 && b - a > 0.8 * (hi - lo) && Math.abs(mean - (lo + hi) / 2) < 0.2 * (hi - lo), `${k}: ${a.toFixed(2)} to ${b.toFixed(2)}, ${mean.toFixed(2)}`);
  }
  assert.equal(hm.WALLC[0].getHex(), 0xf1ece2, 'the list itself stays as it is');
});

test('the top of a block is dark inside a pale rim, and walls are darker at the foot, under the snow and out of its way', () => {
  const F = shaders('wallMat').fragmentShader, at = (t) => { const k = F.indexOf(t); assert.ok(k > 0, t); return k; };
  const rim = new Function('smoothstep', 'rim', 'fw', `const rp = ${/rp = (fw \* [\d.]+);/.exec(F)[1]}; return ${/0\.85, (1\.0 - smoothstep\(.*?, rim\))\);/.exec(F)[1]};`);
  assert.equal(rim(ss, 0.2, 0.02), 1); assert.equal(rim(ss, 1, 0.02), 0); assert.ok(rim(ss, 0, 1) < 0.75 && rim(ss, 1, 1) > 0.1, 'blurred from far off');
  const foot = new Function('smoothstep', 'yy', `return ${/else diffuseColor\.rgb \*= (.*?);/.exec(F)[1]};`);
  assert.ok(foot(ss, 0) < 0.8 && foot(ss, 0.9) < 0.9 && foot(ss, 1.8) === 1 && foot(ss, 9) === 1);
  const ft = new Function('hh3', 'vec3', 'vHS', `return ${/float ft = (.*?);/.exec(F)[1]};`); for (const h of [0, 1]) assert.ok(ft(() => h, () => 0, 0) < 0.2);
  assert.ok(at('if (an.y > 0.5)') < at('} else diffuseColor.rgb *=') && at('} else diffuseColor.rgb *=') < at('vec3(0.86, 0.89, 0.93), vSn)'), 'snow comes last');
  assert.ok(at('float fw = max(fwidth(fx)') < at('if (an.y > 0.5)') && !F.slice(at('if (an.y > 0.5)'), at('} else diffuseColor.rgb *=')).includes('fwidth'), 'no derivative inside a branch');
  // not at the lowest graphics level: all of it stands between #if and #endif, and three writes the define
  const a = at('#if HOUSE_FINE\n'), block = F.slice(a, F.indexOf('#endif\n', a)); assert.ok(block.includes('float rim') && block.includes('} else diffuseColor.rgb *=') && !block.includes('uNight'));
  for (const [gfx, v] of [['low', 0], ['mid', 1], ['high', 1]]) { const wallMat = {}; new Function('wallMat', 'GQ', /wallMat\.defines = .*?;/.exec(index().src)[0])(wallMat, quality(true, gfx).GQ); assert.equal(wallMat.defines.HOUSE_FINE, v, gfx); }
});

// ---- churches, windows of tall buildings, bands of chimneys
const ZGF = ['hash2', 'clamp', 'ZGX', 'zgParse', 'zgBase', 'zgGeo', 'gTower', 'ONP', 'GB', 'gV', 'ccw', 'gWalls', 'gCap', '_ga', 'gPoly', 'gBox', 'gGable', 'gSpire', 'gCyl', 'C3', 'FAC', 'RFF', 'CHW', 'SPR', 'ZCONC', 'CTP', 'NOW', 'BELL'];
const zgSim = (stubs = {}) => load(ZGF, { THREE, V3, ZG: buildings(), leafH: () => 300, ctryAt: () => 1, GQ: 1, ...stubs });
function records(sim, want) { const { NX, NZ } = sim.ZG, out = []; for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) for (const q of sim.zgParse(i, j)) if (want(q)) out.push(q); return out; }
const geoOf = (sim, q) => { const g = sim.GB(); sim.zgGeo(g, q); return g; };

// All 10 900 church towers were the same plain shaft with a pointed roof
test('church towers have a belfry under the roof and half of them an onion dome, as high as before', () => {
  const sim = zgSim(), all = records(sim, (q) => q.k === 1 || q.k === 2), tally = { 1: [0, 0], 3: [0, 0] };
  assert.ok(all.length > 10000);
  let plain = 0;
  for (const land of [1, 3]) for (let m = 0; m < all.length; m += 7) {
    const q = all[m]; sim.ctryAt = () => land;
    const g = geoOf(sim, q), w = q.tw ?? q.w, tx = q.x + q.ux * (q.off ?? 0), tz = q.z + q.uz * (q.off ?? 0), bell = [], shaft = [];
    let top = -1e9;
    for (let v = 0; v < g.v; v++) {
      const y = g.p[v * 3 + 1], d = Math.hypot(g.p[v * 3] - tx, g.p[v * 3 + 2] - tz), u = g.w[v * 2], a = g.w[v * 2 + 1]; top = Math.max(top, y);
      if (a < -35000) bell.push([u, a, y, d]); else if (a < -15000 && Math.abs(d - w * Math.SQRT1_2) < 0.01) shaft.push(y);
    }
    assert.ok(Math.abs(top - 300 - q.H) < 0.01, `${top - 300} m, ${q.H} for the collisions`);
    assert.equal(g.p.length, g.v * 3); assert.ok(Math.max(...g.i) < g.v && g.p.every(Number.isFinite));
    tally[land][1]++; if (g.v > 150) {   // (a dome has 130 corners, all else of a church 74)
      tally[land][0]++;
      const o = g.v - 126, h = (ring, up) => g.p[(o + ring * 18 + up) * 3 + 1]; assert.equal(h(0, 0), g.p[(o - 1) * 3 + 1], 'the dome stands on the top of the tower');
      for (let k = 0; k < 7; k++) { assert.ok(h(k, 1) > h(k, 0)); if (k) assert.equal(h(k, 0), h(k - 1, 1), 'its rings join'); }
    }
    if (!bell.length) { plain++; continue; }
    // four sides, each from its own whole number to the next, two corners at the foot of the belfry and two at its top
    assert.equal(bell.length, 16); const lo = Math.min(...bell.map((b) => b[2])), hi = Math.max(...bell.map((b) => b[2]));
    for (let s = 0; s < 4; s++) assert.deepEqual(bell.slice(s * 4, s * 4 + 4).map((b) => [b[0] - s, b[1]]), [[0, -40000], [1, -40000], [1, -40100], [0, -40100]]);
    for (const [, a, y, d] of bell) { assert.equal(y, a === -40000 ? lo : hi); assert.ok(Math.abs(d - w * Math.SQRT1_2) < 0.01, 'on the walls of the tower'); }
    assert.ok(Math.max(...shaft) === lo && hi - lo <= 1.2 * w + 1e-9 && hi < top, 'the shaft goes up to it, the roof stands on it');
  }
  assert.ok(plain < 0.02 * (2 * all.length) / 7, `${plain} towers are too low for one`);
  for (const [land, lo, hi] of [[1, 0.45, 0.55], [3, 0.05, 0.15]]) { const f = tally[land][0] / tally[land][1]; assert.ok(f > lo && f < hi, `country ${land}: ${f.toFixed(2)} domes`); }
  const low = zgSim({ GQ: 0 }); for (let m = 0; m < all.length; m += 50) assert.ok(geoOf(low, all[m]).v < 150, 'no dome at the lowest level');
});

test('the shader opens the belfry in the middle of each side, before it asks for the floodlight', () => {
  const F = shaders('zgMat').fragmentShader, sim = zgSim(), i0 = F.indexOf('if (vAw.y > -9000.0)'), i1 = F.indexOf('else if (vAw.y < -35000.0)'), i2 = F.indexOf('else if (vAw.y < -15000.0');
  assert.ok(i0 > 0 && i1 > i0 && i2 > i1, 'the branches in this order'); assert.equal(F.split('varying vec2 vAw; varying float vWy; uniform float uNight;').length, 2);
  assert.ok(sim.BELL < -35000 && sim.BELL - 100 < -35000 && sim.FLOOD - 2900 > -35000 && sim.NOW > -15000 && sim.NOW < -9000, 'the marks are apart, up to the highest mountain');
  const body = F.slice(F.indexOf('float bx', i1), F.indexOf('diffuseColor', i1)).replace(/\bfloat /g, 'let ');
  const f = new Function('abs', 'fract', 'clamp', 'smoothstep', 'sqrt', 'max', 'vAw', 'fw', `${body} return bo;`), open = (side, h, fw = 0.05) => f(Math.abs, (x) => x - Math.floor(x), (x, a, b) => Math.min(Math.max(x, a), b), ss, Math.sqrt, Math.max, { x: side, y: sim.BELL - 100 * h }, fw);
  for (const s of [0, 1, 2, 3]) {
    assert.equal(open(s + 0.5, 0.5), 1); assert.equal(open(s + 0.35, 0.4), 1);
    for (const [u, h] of [[0, 0.5], [0.2, 0.5], [0.8, 0.5], [0.999, 0.5], [0.5, 0.1], [0.5, 0.9], [0.32, 0.8]]) assert.equal(open(s + u, h), 0, `side ${s}, ${u} across, ${h} up`);
    assert.ok(open(s + 0.5, 0.8) > 0.9, 'a round head');
  }
  const far = open(0.5, 0.5, 30); assert.ok(far > 0.1 && far < 0.8, `a soft tone from far off: ${far}`);
});

// Two corners in three went through a window, and slices of windows stood on walls of half a metre
test('every wall of a tall building has whole windows, and none where it is too short for one', () => {
  const sim = zgSim(), near = (v) => Math.abs(v - Math.round(v)) < 1e-9; let walls = 0, blank = 0;
  for (const q of records(sim, (r) => r.k === 0 && r.h > 11).filter((_, k) => k % 5 === 0)) {
    const g = geoOf(sim, q), seen = new Set();
    for (let v = 0; v + 3 < g.v && g.w[v * 2 + 1] > -9000; v += 4) {
      const l = Math.hypot(g.p[v * 3 + 3] - g.p[v * 3], g.p[v * 3 + 5] - g.p[v * 3 + 2]), a = g.w[v * 2] / 3.3, b = g.w[v * 2 + 2] / 3.3;
      assert.ok(near(a) && near(b) && g.w[v * 2 + 6] === g.w[v * 2] && g.w[v * 2 + 4] === g.w[v * 2 + 2]); walls++;
      if (l < 2.6) { assert.ok(near(b - a) && Math.round(b - a) === 0); blank++; } else assert.ok(b - a > 0.5 && l / (b - a) > 2.1 && l / (b - a) < 5, `${l} m, ${b - a} bays`);
      assert.ok(!seen.has(Math.round(a)), 'a number of its own'); seen.add(Math.round(a));
    }
  }
  assert.ok(walls > 5000 && blank > 0.02 * walls, `${walls} walls, ${blank} without windows`);
});

test('the topmost band of tall chimneys and masts is red, and the bands alternate', () => {
  const sim = zgSim(), red = (g, v) => (g.c[v * 3] > 2 * g.c[v * 3 + 1] ? 'r' : g.c[v * 3] > 0.8 && g.c[v * 3 + 1] > 0.8 ? 'w' : '');
  for (const [q, n] of [[{ k: 3, x: 0, z: 0, r: 6, h: 230, R: 7 }, 5], [{ k: 5, x: 0, z: 0, r: 4, h: 90, R: 11 }, 5], [{ k: 6, x: 0, z: 0, h: 60, r: 1.2, R: 3 }, 7]]) {
    const g = geoOf(sim, { ...q, y0: 0 }), rows = new Map();
    for (let t = 0; t < g.i.length; t += 3) { const v = [0, 1, 2].map((k) => g.i[t + k]), y = v.map((k) => g.p[k * 3 + 1]), c = red(g, v[0]); if (c && Math.max(...y) > Math.min(...y) + 0.1) rows.set((Math.max(...y) + Math.min(...y)) / 2, c); }
    const bands = [...rows].sort((a, b) => b[0] - a[0]).map((r) => r[1]).join(''); assert.equal(bands, 'rwrwrwr'.slice(0, n), `kind ${q.k}`);
    assert.ok(g.i.some((_, t) => t % 3 === 0 && [0, 1, 2].every((k) => Math.abs(g.p[g.i[t + k] * 3 + 1] - q.h) < 1e-6)), 'closed at the top');
  }
});

// ---- the builders' work, shared out over the frames
// The last step of a chunk made all its instances at once (3 ms on a desktop), and a street was built without a look at the clock
test('a chunk of houses is built in small steps, comes into the scene whole, and is the same however it was cut', () => {
  const gr = (x, z) => 300 + 0.02 * x + 3 * Math.sin(z / 200); let asked = 0, added = 0;
  const run = (late) => {
    const sim = streetSim(gr, { roadAt: () => { asked++; return 0; }, scene: { add: () => added++ } }), steps = [], set = THREE.InstancedMesh.prototype.setColorAt; let made = 0, r;
    THREE.InstancedMesh.prototype.setColorAt = function (...a) { made++; return set.apply(this, a); };
    try { const it = sim.houseGen(0, 0); sim.hDL = late ? -1 : Infinity; added = 0; do { asked = made = 0; r = it.next(); if (!r.done) assert.equal(added, 0); steps.push([asked, made]); } while (!r.done); } finally { THREE.InstancedMesh.prototype.setColorAt = set; }
    assert.equal(added, 2); return [r.value, steps];
  };
  const [one, s1] = run(false), [cut, sn] = run(true), n = one[0].userData.L.length;
  assert.equal(s1.length, 1); assert.ok(n > 400, n + ' houses');
  // (walls and roofs of 128 houses at a time; six houses at a place along a street ask for up to 60 points of the road mask each)
  assert.ok(Math.max(...sn.map((s) => s[1])) <= 256, Math.max(...sn.map((s) => s[1])) + ' instances in a step of ' + n + ' houses in ' + sn.length); assert.ok(Math.max(...sn.map((s) => s[0])) < 0.02 * s1[0][0], Math.max(...sn.map((s) => s[0])) + ' of ' + s1[0][0] + ' looks at the road mask in a step');
  assert.deepEqual(cut[0].userData.L, one[0].userData.L);
  for (const k of [0, 1]) { assert.equal(cut[k].count, one[k].count); assert.deepEqual(cut[k].instanceMatrix.array, one[k].instanceMatrix.array); assert.deepEqual(cut[k].instanceColor.array, one[k].instanceColor.array); }
  // without the roads of OpenStreetMap the houses stand in a grid, and go the same way
  const grid = streetSim(gr, { RDS: null }), g = finish(grid.houseGen(0, 0)); assert.ok(g[0].count > 300 && g[1].count > 0);
});

test('the one sphere of a chunk holds every corner of its walls and roofs', () => {
  const sim = streetSim((x, z) => 300 + 0.05 * x + 0.1 * z), M = new THREE.Matrix4(), p = V3();
  // a whole chunk, one house, one block
  for (const [walls, roofs] of [finish(sim.houseGen(0, 0)), ...[false, true].map((big) => finish(sim.houseMeshes([[50, 300, 70, 30, 9, 12, 0.7, big, 0.5]])))]) {
  const S = walls.boundingSphere; assert.equal(roofs.boundingSphere, S); assert.ok(S.radius < (walls.count > 1 ? 1250 : 30), S.radius + ' m');
  for (const [m, lo, hi] of [[walls, 0, 1], [roofs, 0, 0.5]]) for (let k = 0; k < m.count; k++) { m.getMatrixAt(k, M); for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) for (const y of [lo, hi]) assert.ok(p.set(x, y, hi === 0.5 && y ? 0 : z).applyMatrix4(M).distanceTo(S.center) <= S.radius + 1e-3); }
  }
  const none = finish(sim.houseMeshes([])); assert.ok(none.every((m) => m.count === 0 && m.boundingSphere));
});

// The centre of Trieste was one mesh of 54 000 vertices, made and sent to the graphics card in one frame
test('a tile of tall buildings or bridges is cut into meshes, one a frame, and goes as a whole', () => {
  const recs = []; for (let k = 0; k < 300; k++) recs.push({ x: k, nv: 60 + (k % 5) * 30 });
  const total = recs.reduce((a, q) => a + q.nv, 0), here = V3(2000, 300, 2000), away = V3(60000, 300, 2000);
  for (const up of ['updateTall', 'updateBridges']) {
    let now = 0, work = 0; const t = tileSim(recs, { performance: { now: () => (now += 0.1) } }), geo = up === 'updateTall' ? 'zgGeo' : 'brGeo', was = t[geo], T = () => (up === 'updateTall' ? t.tile : [...t.brTiles.values()][0]);
    t[geo] = (...a) => { work++; was(...a); };
    const build = () => { let n = 0; do { const a = t.added.length; work = 0; t[up](here); n++; assert.ok(t.added.length - a <= 1, up + ': one mesh a frame'); if (t.added.length > a) assert.equal(work, 0, 'and nothing else in that frame'); } while (T().busy && n < 999); return n; };
    build();
    assert.deepEqual(T().mesh, t.added); assert.equal(t.added.length, Math.ceil(total / (t.ZG_V + 90)));
    assert.equal(t.added.reduce((a, m) => a + m.geometry.attributes.position.count, 0), total); for (const m of t.added) assert.ok(m.geometry.attributes.position.count < t.ZG_V + 180 && m.renderOrder === -1);
    assert.equal(t.added.reduce((a, m) => a + m.geometry.index.count, 0), recs.reduce((a, q) => a + 3 * (q.nv - 2), 0));
    // far away all of it is taken down, and back again it is built anew
    let freed = 0; for (const m of t.added) m.geometry.addEventListener('dispose', () => freed++);
    const n = t.added.length, old = T(); t[up](away); assert.deepEqual(t.gone, t.added); assert.equal(freed, n); assert.equal(old.mesh, null);
    build(); assert.equal(t.added.length, 2 * n);
    // one that is left behind for a moment while it is built loses none of its parts
    t[up](away); let j = 0; do t[up](here); while (t.added.length === 2 * n && ++j < 999);
    t[up](away); build(); assert.equal(t.added.filter((m) => !t.gone.includes(m)).reduce((a, m) => a + m.geometry.attributes.position.count, 0), total, up);
    // a tile that is left behind while it is built is finished first, then taken down: nothing stays in the scene
    t[up](away); let k = 0; const n3 = t.added.length; do t[up](here); while (t.added.length === n3 && ++k < 999);
    assert.ok(T().busy, 'half built'); for (k = 0; k < 999; k++) t[up](away); assert.equal(t.gone.length, t.added.length); assert.ok(t.added.length > n3);
  }
});
