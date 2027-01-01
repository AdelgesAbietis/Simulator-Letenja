// Airports: runway textures drawn on the way there, what of an airport is drawn at all, the heliports, the lights on a runway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, quality, three, index, scanNames, source } from './harness.mjs';

const THREE = await three();
const { src } = index();

// the code from the line that starts with `head` up to the line that starts with `tail` (both once in the game)
function part(head, tail) {
  const a = src.indexOf('\n' + head), b = src.indexOf('\n' + tail, a);
  assert.ok(a > 0 && b > a && src.indexOf('\n' + head, a + 1) < 0, head);
  return src.slice(a, b);
}

// A canvas that keeps its pixels: filled rectangles with the share of each pixel they cover, no turning (the two numbers of a
// runway are only noted), which is all runwayTexture() needs
function softCanvas() {
  let T = [1, 1, 0, 0]; const st = [];
  const cv = { width: 0, height: 0, px: null, texts: [], getContext: () => g };
  const g = {
    fillStyle: '', setTransform(a, b, c, d, e, f) { T = [a, d, e, f]; }, save() { st.push(T); }, restore() { T = st.pop(); }, rotate() {}, scale() {}, beginPath() {}, arc() {}, stroke() {},
    translate(x, y) { T = [T[0], T[1], T[2] + T[0] * x, T[3] + T[1] * y]; }, fillText(s) { cv.texts.push([s, T[3]]); },
    fillRect(x, y, w, h) {
      const W = cv.width, H = cv.height, P = (cv.px ??= new Float32Array(W * H * 3)), hex = /^#(..)(..)(..)$/.exec(g.fillStyle);
      const [r, gg, b, a] = hex ? [...hex.slice(1).map((v) => parseInt(v, 16)), 1] : g.fillStyle.match(/[\d.]+/g).map(Number);
      const x0 = Math.max(T[2] + T[0] * x, 0), x1 = Math.min(T[2] + T[0] * (x + w), W), y0 = Math.max(T[3] + T[1] * y, 0), y1 = Math.min(T[3] + T[1] * (y + h), H);
      for (let j = Math.floor(y0); j < y1; j++) for (let i = Math.floor(x0); i < x1; i++) {
        const q = a * (Math.min(j + 1, y1) - Math.max(j, y0)) * (Math.min(i + 1, x1) - Math.max(i, x0)), k = (j * W + i) * 3;
        P[k] += (r - P[k]) * q; P[k + 1] += (gg - P[k + 1]) * q; P[k + 2] += (b - P[k + 2]) * q;
      }
    },
  };
  return cv;
}
const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

// The airports as the game builds them, from the heliports to the lamps of the PAPI, with every texture upload noted. elev: the
// height the ground has everywhere. gfx: the graphics level
const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
function airports({ elev = 300, gfx = 'mid', make = softCanvas } = {}) {
  const ups = [], on = {}, added = [];
  const env = {
    THREE, D, ...quality(true, gfx), rwList: null, padList: null, groundH: () => elev, document: { createElement: make }, TU: { uDetW: { value: {} }, uSnow: {}, uSnowH: {} },
    renderer: { capabilities: { getMaxAnisotropy: () => 8 }, initTexture(t) { ups.push({ t, w: t.image.width, h: t.image.height }); } },
    canvas: { addEventListener(n, f) { on[n] = f; } }, scene: { add(...o) { added.push(...o); } }, snowTop() {},
  };
  const code = part('  const RW = D.runways.map(', "  await tick('Postavljam mesta"), names = scanNames(code);
  const fns = load(['clamp', 'mergeParts'], { THREE });
  const sim = new Function('__e', `"use strict"; let { ${Object.keys(env).join(', ')}, clamp, mergeParts } = __e;\n${code}\nreturn { ${names.join(', ')} };`)({ ...env, clamp: fns.clamp, mergeParts: fns.mergeParts });
  return { ...sim, ups, added, env, lost: () => on.webglcontextrestored(), rw: (icao) => sim.RW.find((r) => r.icao === icao), mid: (r, y = elev + 100) => new THREE.Vector3((r.ax + r.bx) / 2, y, (r.az + r.bz) / 2) };
}
const plain = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) });

// ------------------------------------------------------------------ runway textures
test('a runway gets its texture on the way there, one a call, the nearest first; the canvas is given back and the texture freed far away', () => {
  const a = airports({ make: plain }), { RW } = a, name = (r) => r.icao + r.ends[0].id, have = () => RW.filter((r) => r.tex).map(name);
  assert.equal(a.ups.length, 0, 'none is drawn at load'); a.updateAirports(new THREE.Vector3(3e5, 500, 3e5), 0.016); assert.equal(a.ups.length, 0);
  for (const r of RW) assert.ok(r.mesh.material.map && r.mesh.material.map.image.width === 1, 'a map from the start');
  const lj = a.rw('LJLJ'), at = new THREE.Vector3(lj.ax + lj.ux * 35, 380, lj.az + lj.uz * 35);
  a.updateAirports(at, 0.016);
  assert.deepEqual(have(), [name(lj)], 'the runway one stands on has its texture in the first picture');
  assert.ok(lj.mesh.material.map === lj.tex);
  assert.deepEqual([a.ups[0].w, a.ups[0].h], [256, 4096], 'uploaded before the canvas is emptied');
  assert.deepEqual([lj.tex.image.width, lj.tex.image.height], [0, 0]);
  for (let k = 0; k < 50; k++) a.updateAirports(at, 0.016);
  assert.equal(a.ups.length, 1, 'nothing more within the second');
  for (let k = 0; k < 20; k++) { const n = a.ups.length; a.updateAirports(at, 1); assert.ok(a.ups.length <= n + 1, 'one a call'); }
  const dist = (r, p) => { const t = Math.min(Math.max((p.x - r.ax) * r.ux + (p.z - r.az) * r.uz, 0), r.len); return Math.hypot(p.x - r.ax - r.ux * t, p.z - r.az - r.uz * t); };
  assert.deepEqual(have(), RW.filter((r) => dist(r, at) < 25000).map(name)); assert.ok(have().length > 1 && have().length < 8, `${have().length} near Brnik`);
  // on to Venice: a jump counts at once, what was near Brnik is freed, and each goes back to its blank
  let freed = 0; lj.tex.addEventListener('dispose', () => freed++);
  const ve = a.rw('LIPZ'); a.updateAirports(a.mid(ve), 0.016);
  assert.equal(freed, 1); assert.ok(lj.tex === null); assert.equal(lj.mesh.material.map.image.width, 1);
  assert.ok(have().length === 1 && have()[0].startsWith('LIPZ'));
});

test('a long runway has twice the pixels both ways, a short one what it had, with the same markings in metres', () => {
  const a = airports(), lj = a.rw('LJLJ');
  const size = (r) => { const q = airports({ make: plain }).runwayTexture(r).image; return [q.width, q.height]; };
  for (const r of a.RW) assert.deepEqual(size(r), r.len > 1500 ? [256, 4096] : [128, 2048], r.icao);
  const cv = a.runwayTexture(lj).image, at = (u, d) => cv.px[(Math.floor((1 - d / lj.len) * 4096) * 256 + Math.floor((u / lj.w) * 256)) * 3];
  assert.ok(at(1, 1000) > 200 && at(lj.w - 1, 1000) > 200, 'the edge lines'); assert.ok(at(lj.w / 2, 175) > 200 && at(lj.w / 2, 200) < 130, 'the dashes of the centre line');
  assert.ok(at(4, 20) > 200 && at(4, 40) < 130 && at(5.2, 20) < 130, 'the threshold bars');
  assert.deepEqual(cv.texts.map((t) => [t[0], Math.round(lj.len - (t[1] / 4096) * lj.len)]), [[lj.ends[0].id, 60], [lj.ends[1].id, Math.round(lj.len - 60)]]);
});

test('the texel a far runway has is the mean colour of its texture, so the change is not seen', () => {
  const a = airports();
  for (const [icao, tol] of [['LJLJ', 5], ['LIPH', 5], ['LJPT', 2], ['LJBO', 2]]) {
    const r = a.rw(icao), px = a.runwayTexture(r).image.px, m = [0, 0, 0], one = r.mesh.material.map.image.data;
    for (let k = 0; k < px.length; k++) m[k % 3] += lin(px[k]) / (px.length / 3);
    for (let c = 0; c < 3; c++) { const v = 255 * (1.055 * m[c] ** (1 / 2.4) - 0.055); assert.ok(Math.abs(v - one[c]) <= tol, `${icao}: ${v.toFixed(0)} drawn, ${one[c]} blank`); }
    assert.equal(r.mesh.material.map.colorSpace, THREE.SRGBColorSpace);
  }
});

test('after a lost graphics context the runways are drawn again, the nearest in the next picture', () => {
  const a = airports({ make: plain }), lj = a.rw('LJLJ'), at = a.mid(lj);
  for (let k = 0; k < 10; k++) a.updateAirports(at, 1);
  const n = a.ups.length, old = lj.tex; a.updateAirports(at, 0.016); assert.equal(a.ups.length, n);
  a.lost();
  assert.ok(a.RW.every((r) => r.tex === null && r.mesh.material.map.image.width === 1), 'no map with an empty canvas is left');
  a.updateAirports(at, 0.016);
  assert.equal(a.ups.length, n + 1); assert.ok(lj.tex && lj.tex !== old && a.ups[n].w === 256);
  for (let k = 0; k < 10; k++) a.updateAirports(at, 1);
  assert.equal(a.ups.length, 2 * n);
});

test('the asphalt has a grain from one more read, even on average, weaker on the paint and gone at 160 m; the lowest level has none', () => {
  const a = airports({ make: plain }), r = a.rw('LJLJ'), sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  r.mesh.material.onBeforeCompile(sh);
  assert.ok(sh.uniforms.uDetW === a.env.TU.uDetW); assert.deepEqual(sh.uniforms.uRwS.value.toArray(), [r.w, r.len]);
  assert.equal(sh.fragmentShader.match(/texture2D/g).length, 1); assert.ok(sh.fragmentShader.includes('uniform sampler2D uDetW; uniform vec2 uRwS;'));
  // one program for all of them: three.js tells patched materials apart by the text of the patch
  assert.equal(new Set(a.RW.map((q) => q.mesh.material.customProgramCacheKey())).size, 1);
  // the gain as the shader works it out, over the texture that the game makes
  const det = load(['detailTex2', 'hash2', 'clamp'], { THREE, renderer: a.env.renderer }), E = det.detailTex2().userData.wave.image.data;
  const sm = (x, y, v) => { const t = Math.min(Math.max((v - x) / (y - x), 0), 1); return t * t * (3 - 2 * t); };
  const k = new Function('smoothstep', 'gnD', 'diffuseColor', `return ${/float gnK = (.*);/.exec(sh.fragmentShader)[1]};`), f = new Function('gnT', 'gnK', `return ${/diffuseColor\.rgb \*= (.*);/.exec(sh.fragmentShader)[1]};`);
  const K = (d, g) => k(sm, d, { g });
  assert.equal(K(10, 0.1), 1); assert.ok(Math.abs(K(10, 0.9) - 0.3) < 1e-9); assert.equal(K(160, 0.1), 0);
  let sum = 0, sq = 0, lo = 9, hi = 0; const n = E.length / 4;
  for (let i = 0; i < E.length; i += 4) { const v = f({ r: E[i] / 255, g: E[i + 1] / 255, b: E[i + 2] / 255 }, 1); sum += v; sq += v * v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const mean = sum / n, dev = Math.sqrt(sq / n - mean * mean);
  assert.ok(Math.abs(mean - 1) < 0.005 && dev > 0.05 && dev < 0.13 && lo > 0.4 && hi < 1.6, `mean ${mean.toFixed(3)}, spread ${dev.toFixed(3)}, ${lo.toFixed(2)} to ${hi.toFixed(2)}`);
  const low = airports({ make: plain, gfx: 'low' }).rw('LJLJ').mesh.material;
  assert.ok(low.onBeforeCompile === THREE.Material.prototype.onBeforeCompile);
});

test('every picture asks for it, with the camera where it is drawn from', () => {
  const f = source('frame'), at = ['updateCamera(dt);', 'updateAirports(camera.position, dt);', 'renderer.render(scene, camera);'].map((s) => f.indexOf(s));
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], `${at}`);
});

// ------------------------------------------------------------------ what of an airport is drawn
// all meshes of the airports and the platforms of the heliports, and which of them are drawn with the camera at p (after the picture that draws all)
const meshes = (a) => [...a.aptGroup.children, ...a.added.filter((o) => o.isMesh && Array.isArray(o.material))];
const shown = (a, p) => { a.updateAirports(new THREE.Vector3(9e5, 500, 9e5), 1); a.updateAirports(new THREE.Vector3(8e5, 500, 9e5), 1); a.updateAirports(p, 0.016); return meshes(a).filter((m) => m.visible); };

test('the first picture draws every airport, seen or not, so that no shader is made in flight; the second only what is near', () => {
  const a = airports({ make: plain }), all = meshes(a), p = a.mid(a.rw('LJLJ'));
  a.updateAirports(p, 0.016);
  assert.ok(all.every((m) => m.visible && !m.frustumCulled));
  a.updateAirports(p, 0.016);
  const n = all.filter((m) => m.visible).length;
  assert.ok(n > 5 && n < 30 && all.length > 200, `${n} of ${all.length}`); assert.ok(all.every((m) => m.frustumCulled));
});

test('hangars and towers are drawn up to 15 km, from high up to 30 km, runways up to 40 km, and the choice is made once a second', () => {
  const a = airports({ make: plain }), lj = a.rw('LJLJ'), c = a.mid(lj), G = a.aptGroup.children, k = G.indexOf(lj.mesh), own = G.slice(k + 1, k + 9), dir = new THREE.Vector3(0, 0, 1);
  assert.ok(own.every((m) => m.geometry.type !== 'BufferGeometry' && Math.hypot(m.position.x - c.x, m.position.z - c.z) < 1000), 'three hangars with their roofs and the tower');
  const see = (d, y) => { const vis = new Set(shown(a, c.clone().addScaledVector(dir, d).setY(300 + y))); return [vis.has(lj.mesh), own.filter((m) => vis.has(m)).length]; };
  assert.deepEqual(see(12000, 200), [true, 8]); assert.deepEqual(see(17000, 200), [true, 0]); assert.deepEqual(see(17000, 2500), [true, 8]);
  assert.deepEqual(see(28500, 9000), [true, 8]); assert.deepEqual(see(32000, 11000), [true, 0]); assert.deepEqual(see(39000, 200), [true, 0]); assert.deepEqual(see(43000, 11000), [false, 0]);
  // flying towards it at 250 m/s, a picture is never more than a second behind
  shown(a, c.clone().addScaledVector(dir, 17000)); let sets = 0, was = own[0].visible;
  for (let d = 17000; d > 13000; d -= 250 / 60) { a.updateAirports(c.clone().addScaledVector(dir, d), 1 / 60); if (own[0].visible !== was) { was = own[0].visible; sets++; assert.ok(d > 14000, `${d}`); } }
  assert.equal(sets, 1);
});

test('no more than a few airport meshes are drawn anywhere over the country, and a building that is not drawn is still hit', () => {
  const a = airports({ make: plain }); let sum = 0, max = 0, n = 0;
  for (let x = -120000; x <= 120000; x += 20000) for (let z = -60000; z <= 60000; z += 20000) { const k = shown(a, new THREE.Vector3(x, 900, z)).length; sum += k; n++; max = Math.max(max, k); }
  assert.ok(sum / n < 8 && max < 24, `mean ${(sum / n).toFixed(1)}, most ${max}`);
  const hit = (show) => {
    for (const m of a.aptGroup.children) m.visible = show; a.aptGroup.updateMatrixWorld(true);
    const V3 = () => new THREE.Vector3(), sim = load(['clamp', 'inPoly', 'zgIn', 'zgBase', 'obNear', 'OBW', 'obCollect', 'roofH', 'obHit', '_ob', 'CTP'], { THREE, V3, aptGroup: a.aptGroup, LIVE: new Map(), ZG: null, houses: new Map(), brCollect: () => {}, obBr: [], brHit: () => null, lmHit: () => null, lifeHit: () => null });
    sim.obCollect(V3()); const box = a.aptGroup.children.find((m) => m.geometry.type === 'BoxGeometry').position;
    return [sim.obStatic.length, sim.obHit(box.x, box.y, box.z), sim.obHit(box.x + 300, box.y, box.z)];
  };
  assert.deepEqual(hit(false), hit(true)); assert.equal(hit(false)[1], 'Zadel si letališko stavbo.');
});

// ------------------------------------------------------------------ heliports
test('a heliport is three draw calls: the side, the top and twelve lamps in one mesh, which is drawn up to 3 km', () => {
  const a = airports({ make: plain }), pads = a.added.filter((o) => o.isMesh && Array.isArray(o.material)), lamps = a.added.filter((o) => o.isMesh && !o.isInstancedMesh && o.material.isMeshBasicMaterial);
  assert.deepEqual([pads.length, lamps.length], [3, 3]);
  for (const [i, p] of a.PADS.entries()) {
    const g = pads[i].geometry, pos = g.attributes.position, ids = g.groups.flatMap((q) => [...g.index.array.slice(q.start, q.start + q.count)].map((v) => [q.materialIndex, pos.getY(v), g.attributes.normal.getY(v)]));
    assert.equal(g.groups.length, 2); assert.ok(pads[i].material.length === 2 && pads[i].material[1].map);
    const top = pos.getY(0); assert.ok(ids.filter((q) => q[0] === 1).every((q) => q[1] === top && q[2] === 1) && ids.some((q) => q[0] === 1), 'the picture is on the top'); assert.ok(ids.every((q) => q[2] > -0.5), 'no bottom');
    // the lamps: 30 cm wide and 18 cm high, standing on the platform every 30 degrees, 45 cm inside its edge
    const l = lamps[i], q = l.geometry.attributes.position, seen = new Set(); assert.equal(q.count, 12 * 36);
    for (let k = 0; k < q.count; k++) {
      const x = q.getX(k) + l.position.x - p.x, z = q.getZ(k) + l.position.z - p.z, y = q.getY(k) + l.position.y - p.h, n = Math.round(Math.atan2(z, x) / (Math.PI / 6));
      assert.ok(Math.abs(x - Math.cos(n * Math.PI / 6) * (p.r - 0.45)) < 0.151 && Math.abs(z - Math.sin(n * Math.PI / 6) * (p.r - 0.45)) < 0.151 && y > -1e-6 && y < 0.1801); seen.add((n + 12) % 12);
    }
    assert.equal(seen.size, 12);
    const at = (d) => { const vis = shown(a, new THREE.Vector3(p.x + d, p.h + 100, p.z)); return [vis.includes(pads[i]), l.visible]; };
    assert.deepEqual(at(2900), [true, true]); assert.deepEqual(at(3100), [true, false]); assert.deepEqual(at(14900), [true, false]); assert.deepEqual(at(15100), [false, false]);
  }
});

// ------------------------------------------------------------------ lights on the runway
// gl_Position.z of a light of the glow shader, from its own lines: kind, flag (gp.w), its size on the screen, and how high over and
// how far before the camera it is. P: the projection matrix, sc: pixels per unit at distance 1
function lightZ(P, sc, { kind = 0, w = 1, size, h, dist }) {
  const vs = /vertexShader: `([^`]*)`/.exec(src.slice(src.indexOf('const glowMat = new THREE.ShaderMaterial({')))[1];
  const m = /gl_Position = projectionMatrix \* mv;\n([\s\S]*?)\n  if \(vA < 0\.003\)/.exec(vs.replace(/\r/g, ''))[1].replace(/\/\/.*/g, '').replace(/float (\w+ =)/g, 'const $1');
  const col = [0, 1, 2, 3].map((c) => P.elements.slice(c * 4, c * 4 + 4)), gl_Position = { z: -P.elements[10] * dist + P.elements[14] };
  new Function('gl_Position', 'projectionMatrix', 'k', 'gp', 'gl_PointSize', 'dist', 'uScale', 'cameraPosition', 'position', 'max', 'min', 'abs', m)(gl_Position, col, kind, { w }, size, dist, sc, { y: h }, { y: 0 }, Math.max, Math.min, Math.abs);
  return gl_Position.z;
}

test('a light on the runway is nearer than the surface all over its size, from the last metres to 3 km out; a hill 450 m before it hides it', () => {
  for (const [rows, near, pr] of [[618, 1, 1.5], [618, 0.08, 1.5], [1080, 1, 2]]) {
    const P = new THREE.PerspectiveCamera(62, 2, near, 80000).projectionMatrix, sc = rows / 2 / Math.tan((31 * Math.PI) / 180), ndc = (z, w) => z / w, plain = (d) => ndc(-P.elements[10] * d + P.elements[14], d);
    for (const [g, up] of [[3.2, 0.33], [1.8, 0.03]]) for (const dist of [60, 100, 200, 400, 800, 1500, 3000]) {
      const eye = dist * Math.tan((3 * Math.PI) / 180) + 3, px = (g * sc) / dist, size = Math.min(40, Math.max(1.7 * pr, px > 8 ? 8 + (px - 8) * 0.3 : px)), h = eye - up;
      const z = ndc(lightZ(P, sc, { size, h, dist }), dist);
      // the runway under the lowest row of the light, with the two rows polygonOffset gives it
      const row = (h / dist) * sc + size / 2, zr = plain((eye * sc) / row) - 2 * (plain((eye * sc) / row) - plain((eye * sc) / (row + 1)));
      const depth = 2 ** -23;
      assert.ok(z <= zr + depth, `${dist} m, near ${near}: ${z} behind ${zr}`);
      assert.ok(z < 1 && z > plain(Math.max(dist - 451, dist * 0.6)), `${dist} m: pulled too far`);
      // not for another light, nor for one of another kind that has something in gp.w
      for (const o of [{ w: 0 }, { kind: 2, w: 0.9 }, { kind: 1, w: 1 }]) assert.equal(ndc(lightZ(P, sc, { size, h, dist, ...o }), dist), plain(dist));
    }
    // low over the ground and far away, where the sum asks for kilometres, no more than 450 m either
    for (const dist of [1000, 5000, 20000]) assert.ok(ndc(lightZ(P, sc, { size: 2.55, h: 5, dist }), dist) >= plain(dist - 450) - 1e-12);
  }
});

test('just the threshold bars and the centre line have the flag, and they are the lights that lie on a runway', () => {
  const a = airports({ make: plain }), sim = load(['glowPoints'], { THREE, glowMat: new THREE.Material(), scene: { add() {} } });
  const code = part('  const LST = glowPoints(', '  // red obstruction lights'), L = new Function('glowPoints', 'RW', 'groundH', 'papiList', `"use strict";${code}\nreturn LST;`)(sim.glowPoints, a.RW, () => 300, a.papiList);
  let on = 0, off = 0;
  for (let i = 0; i < L.n; i++) {
    const [x, , z] = L.p.slice(i * 3, i * 3 + 3), [, kind, , w] = L.q.slice(i * 4, i * 4 + 4), v = new THREE.Vector3(x, 0, z);
    if (kind !== 0) continue;
    const lies = a.RW.some((r) => { const al = (v.x - r.ax) * r.ux + (v.z - r.az) * r.uz, lat = (v.x - r.ax) * r.uz - (v.z - r.az) * r.ux; return r.paved && al > -1.1 && al < r.len + 1.1 && Math.abs(lat) < r.w / 2 + 0.2; });
    assert.equal(w === 1, lies, `${x.toFixed(0)}, ${z.toFixed(0)}`); if (lies) on++; else off++;
  }
  assert.ok(on > 1500 && off > 1500, `${on} on, ${off} beside`);
});
