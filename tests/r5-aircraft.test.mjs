// Round 5, how the aircraft are drawn: parts put together into few meshes, the order they are drawn in, the light the ground
// throws back at them, their shadow on woods and houses, the A320's windows at night.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, quality, three } from './harness.mjs';

const THREE = await three();
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ the aircraft as the game builds them
const KIT = ['newRig', 'hexa', 'P', 'sec', 'panel', 'LM', 'GLOSS', 'gloss', 'GM', 'M', 'box', 'rod', 'wheel', 'pant', 'lightM', 'panelCv', 'panelTex', 'addReg', 'addPanel', 'addLights', 'addProp', 'propMat', 'YUP', 'V3',
  'panelM', 'dialM', 'CABF', '_cl', 'cabSh', 'cabM', 'CAB', 'cabTub', 'beaconOn', 'tubeGeo', 'prof', 'sampleSt', 'nacGeo', 'finSlab', 'bhSurf', 'BH_FUS', 'panelLines', 'bhDense', 'pchipAt', 'clamp', 'bhSec', 'bhRound',
  'zRange', 'mixHex', '_gc1', 'sstep', 'inPoly', 'canvasTex', 'loftGeo', 'tintG', 'foilGeo', 'nacaT', 'mergeG', 'decalMesh', 'flameMat', 'vaporMat', '_vc', 'nozFaceTex', 'skinX', 'loftD', 'BKM', 'bakeMat', 'bakeRig', 'rigFirst', 'updatePlane', 'spinProp'];
const SKINS = [['c172', 'buildCessna'], ['virus', 'buildVirus'], ['glider', 'buildGlider'], ['pc9', 'buildPC9'], ['a320', 'buildAirliner'], ['ef', 'buildTyphoon'], ['gr', 'buildGripen'], ['uh60', 'buildBlackHawk']];
const hangar = (build, more = [], stubs = {}) => {
  const grad = { addColorStop() {} }, c2 = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => grad), set: (t, k, v) => { t[k] = v; return true; } });
  return load([...KIT, build, ...more], {
    THREE, scene: { add() {} }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => c2 }) }, isTouch: true, renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    state: 'fly', view: 0, rig: null, inp: { roll: 0, pitch: 0, yaw: 0 }, WX: { c: { rain: 0, lyC: 0 } }, hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight(), keyDir: V(0, 1, 0),
    S: { pos: V(0, 0, 0), q: new THREE.Quaternion(), prpm: 0, flap: 0, thr: 0, gearPos: 1, alpha: 0, ab: 0, mach: 0.3, nz: 1, ias: 0, crashed: false }, ...stubs,
  });
};
const meshes = (R) => { const l = []; R.root.traverse((m) => { if (m.isMesh) l.push(m); }); return l; };
// the draw calls of what is shown: in the picture, and of those that cast into the shadow map
function calls(R) {
  let pic = 0, shd = 0;
  R.root.traverseVisible((m) => { if (!m.isMesh) return; const k = Array.isArray(m.material) ? m.geometry.groups.length : 1; pic += k; if (m.castShadow) shd += k; });
  return [pic, shd];
}
// Every triangle that is drawn, as it is drawn: its three corners in the world with their normals, its colour, its place in the
// texture, and everything about its material and its mesh that shows. A list in one order, whatever mesh a triangle is in
function picture(R) {
  const out = [], v = V(0, 0, 0), hid = new Set(R.hide), maps = [...new Set(meshes(R).flatMap((m) => m.material).map((t) => t.map?.id))].sort((a, b) => a - b);   // (two builds of one aircraft make their textures in the same order)
  R.root.updateMatrixWorld(true);
  R.root.traverseVisible((m) => {
    if (!m.isMesh) return;
    const g = m.geometry, A = g.attributes, ix = g.index, arr = Array.isArray(m.material), nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld), mir = m.matrixWorld.determinant() < 0;
    for (const q of arr ? g.groups : [{ start: 0, count: Infinity, materialIndex: 0 }]) {
      const t = arr ? m.material[q.materialIndex] : m.material, gl = t.userData.gloss;
      const head = [hid.has(m), m.castShadow, m.receiveShadow, m.renderOrder, t.type, t.side, t.transparent, t.depthWrite, t.polygonOffset, t.opacity, t.map && maps.indexOf(t.map.id), t.specular?.getHex(), t.shininess, gl && gl.x + ' ' + gl.y, t.emissive?.getHex(), t.onBeforeCompile.toString().length, t.customProgramCacheKey().length].join();
      for (let k = q.start, end = Math.min(q.start + q.count, ix ? ix.count : A.position.count); k < end; k += 3) {
        const c = [];
        for (const d of mir ? [0, 2, 1] : [0, 1, 2]) {
          const i = ix ? ix.getX(k + d) : k + d, f = (a, e) => Math.round(a * e) / e + 0, col = t.color ? t.color.clone() : new THREE.Color();
          if (t.vertexColors) col.setRGB(col.r * A.color.getX(i), col.g * A.color.getY(i), col.b * A.color.getZ(i));
          v.fromBufferAttribute(A.position, i).applyMatrix4(m.matrixWorld); const p = v.toArray();
          v.fromBufferAttribute(A.normal, i).applyMatrix3(nm).normalize();
          c.push({ p, n: v.toArray(), s: [f(col.r, 1e5), f(col.g, 1e5), f(col.b, 1e5), t.map && A.uv ? f(A.uv.getX(i), 1e4) + ' ' + f(A.uv.getY(i), 1e4) : ''].join() });
        }
        out.push({ head, c, s: c.map((e) => e.s).join('|'), m: c[0].p.map((_, j) => (c[0].p[j] + c[1].p[j] + c[2].p[j]) / 3) });
      }
    }
  });
  return out;
}
// the same triangles in both, each corner (taken in turn from the same one, so turned the same way) within 0.02 mm
function samePicture(a, b, what) {
  assert.equal(b.length, a.length, `${what}: triangles`);
  const cell = (t, d = [0, 0, 0]) => t.m.map((x, j) => Math.floor(x / 0.01) + d[j]).join(), box = new Map(), E = 2e-5;
  b.forEach((t, i) => { const k = t.head + '#' + t.s + '#' + cell(t); if (!box.has(k)) box.set(k, []); box.get(k).push(i); });
  const used = new Uint8Array(b.length);
  for (const t of a) {
    let hit = -1;
    for (let d = 0; d < 27 && hit < 0; d++) {   // the middle cell first
      const e = (d + 13) % 27, l = box.get(t.head + '#' + t.s + '#' + cell(t, [(e % 3) - 1, (((e / 3) | 0) % 3) - 1, ((e / 9) | 0) - 1]));
      if (l) hit = l.find((i) => !used[i] && t.c.every((c, j) => c.p.every((x, n) => Math.abs(x - b[i].c[j].p[n]) < E) && c.n.every((x, n) => Number.isNaN(x) || Math.abs(x - b[i].c[j].n[n]) < 1e-3))) ?? -1;
    }
    assert.ok(hit >= 0, `${what}: no such triangle left at (${t.m.map((x) => x.toFixed(3))}), ${t.head}, ${t.s}`);
    used[hit] = 1;
  }
}

test('put together, every aircraft is the same triangles at the same places in the same paints, whatever it is doing, in far fewer draw calls', () => {
  // [picture, shadow map], outside, gear down, the propeller as a disc: no more than this is left
  const most = { c172: [16, 11], virus: [16, 11], glider: [12, 10], pc9: [21, 16], a320: [21, 13], ef: [58, 30], gr: [61, 30], uh60: [47, 11] };
  for (const [id, build] of SKINS) {
    const sim = hangar(build), A = sim[build](false), B = sim[build](false), now = performance.now, big = id === 'ef' || id === 'gr' || id === 'uh60';
    sim.bakeRig(B);
    for (const R of [A, B]) R.root.visible = true;
    let was, is;
    for (const [what, seat, s, stick] of [
      ...(big ? [] : [['standing', 0, { prpm: 0, thr: 0, nr: 0 }, 0]]),
      ['in a turn with everything moved', 0, { prpm: 2300, flap: 30, thr: 0.7, gearPos: 0.5, ab: 0.8, col: 0.6, ias: 20, nr: 1, mach: 0.99, alpha: 0.1, pos: V(3, 2, -7), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.7, -0.3)) }, 0.7],
      ['from the seat, gear up', 1, { prpm: 2300, flap: 0, thr: 1, gearPos: 0, ab: 0, pos: V(0, 0, 0), q: new THREE.Quaternion() }, -0.4],
      ['gear down, cruising', 0, { prpm: 2300, gearPos: 1, ias: 60 }, 0],   // (of the big ones only the calls are counted here)
    ]) {
      Object.assign(sim.S, s); sim.inp.roll = sim.inp.pitch = sim.inp.yaw = stick; sim.view = seat;
      performance.now = () => 1234567;   // the beacon and the flames go by the clock
      try { for (const R of [A, B]) { sim.rig = R; R.cockpit.visible = seat === 1; for (const o of R.hide) o.visible = seat !== 1; for (const m of R.hideM || []) m.visible = seat !== 1; sim.updatePlane(0.02); } } finally { performance.now = now; }
      if (!big || !what.startsWith('gear down')) samePicture(picture(A), picture(B), `${id}, ${what}`);
      was = calls(A); is = calls(B);
    }
    assert.ok(is[0] <= most[id][0] && is[1] <= most[id][1], `${id}: ${was.join(' + ')} draw calls before, ${is.join(' + ')} now`);
    if (process.env.SHOW) console.log(id, was.join('+'), '->', is.join('+'));
  }
});

test('paints become one only where nothing but their colour differs; what changes in flight, has a texture or a shader of its own stays itself', () => {
  const sim = hangar('buildCessna'), { M, CAB, LM, gloss, bakeMat } = sim, none = new Set();
  const w = bakeMat(M.white, none);
  assert.notEqual(w, M.white); assert.equal(w, bakeMat(M.blue, none)); assert.ok(w.vertexColors && w.color.getHex() === 0xffffff);
  assert.deepEqual([w.specular.getHex(), w.shininess, w.side], [M.white.specular.getHex(), M.white.shininess, M.white.side]);
  // as dark, as shiny, but less of a mirror: another paint
  const dull = gloss(new THREE.MeshPhongMaterial({ color: 0xff0000, specular: M.white.specular, shininess: M.white.shininess }), 0.04, 0.5);
  assert.notEqual(bakeMat(dull, none), w);
  for (const [a, b] of [[M.white, M.glass], [M.white, LM(0xffffff)], [LM(1), CAB.trim], [LM(1), new THREE.MeshLambertMaterial({ side: THREE.BackSide })]]) assert.notEqual(bakeMat(a, none), bakeMat(b, none));
  // the gloss goes along with its own numbers, and so does the light in the cabin, which is one live colour
  const sh = (m) => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.phong.vertexShader, fragmentShader: THREE.ShaderLib.phong.fragmentShader }; m.onBeforeCompile(s); return s; };
  assert.deepEqual(sh(bakeMat(dull, none)).uniforms.uGloss.value.toArray(), [0.04, 0.5]); assert.deepEqual(sh(w).uniforms.uGloss.value.toArray(), [0.04, 1]);
  assert.equal(sh(w).fragmentShader, sh(M.white).fragmentShader);
  const c = bakeMat(CAB.trim, none); assert.equal(c, bakeMat(CAB.knob, none)); assert.equal(c.emissive, sim.CABF); assert.equal(c.onBeforeCompile, sim.cabSh);
  // these stay themselves
  const own = LM(0x112233), patched = LM(0x445566); patched.onBeforeCompile = () => {};
  for (const m of [own, patched, CAB.tub, sim.dialM, sim.lightM(0xff0000), new THREE.MeshLambertMaterial({ map: new THREE.Texture() }), new THREE.MeshLambertMaterial({ transparent: true })]) assert.equal(bakeMat(m, new Set([own])), m);
});

test('a mirrored part keeps its outside out, a part with several paints is taken apart, and see-through parts off the middle keep their turn', () => {
  const sim = hangar('buildCessna'), { M } = sim, R = sim.newRig(), B = (m, x) => { m.position.x = x; return m; };
  const g = new THREE.Group(); g.scale.x = -1; R.ext.add(g);
  R.add(new THREE.Mesh(new THREE.ConeGeometry(1, 2, 5), M.white), g).position.set(3, 1, 0); R.add(sim.box(1, 1, 1, M.blue, -4, 0, 0));
  const two = sim.hexa([V(0, 0, 0), V(1, 0, 0), V(1, 1, 0), V(0, 1, 0), V(0, 0, 1), V(1, 0, 1), V(1, 1, 1), V(0, 1, 1)], [M.white, M.glass, M.white, M.white, M.glass, M.white]); R.add(two); R.hide.push(two);
  const clear = new THREE.MeshLambertMaterial({ transparent: true }), side = [-1, 1].map((x) => B(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), clear), x)), mid = [1, 2].map((s) => new THREE.Mesh(new THREE.PlaneGeometry(s, s), clear));
  for (const m of [...side, ...mid]) R.add(m, R.ext, false);
  R.root.visible = true;
  const was = picture(R); sim.bakeRig(R);
  samePicture(was, picture(R), 'a made-up aircraft');
  assert.ok(side.every((m) => m.parent === R.ext) && mid[0].parent === R.ext && !mid[1].parent);
  // the cone and the box in one, the hidden part's two paints in two more, both in the list of what the seat hides; the emptied group is gone
  assert.equal(R.hide.length, 2); assert.ok(R.hide.every((m) => m.parent === R.ext && m !== two)); assert.equal(R.ext.children.length, 3 + 3); assert.equal(g.parent, null);
});

// the game's own selectPlane() over one aircraft at a time, with the page and the menu left out
test('an aircraft is built and put together once, when it is first chosen, and its solid parts are drawn before the trees and the ground', () => {
  for (const [id, build] of SKINS) {
    const el = () => ({ textContent: '', hidden: false, children: [] }); let built = 0;
    const sim = hangar(build, ['selectPlane', 'RIGS'], {
      AC: null, PLANES: [], settings: {}, saveSettings() {}, planesEl: el(), startsEl: el(), $: el, STARTS: [], curStart: null, setView() {}, setGearUI() {}, setFlapUI() {}, goUI() {}, LMKF: [], startOk: () => true,
    });
    sim.PLANES = [{ id, span: 11, build: () => { built++; return sim[build](false); } }]; sim.document.querySelector = el;
    const raw = sim[build](false), solid = (m) => [m.material].flat().every((t) => !t.transparent);
    sim.selectPlane(id); const R = sim.rig, n = meshes(R).length; sim.selectPlane(id);
    assert.equal(built, 1); assert.equal(sim.rig, R); assert.equal(meshes(R).length, n); assert.ok(n < meshes(raw).length * 0.8, `${id}: ${n} of ${meshes(raw).length} meshes`);
    // three.js draws what is solid by renderOrder first; the trees are at -1, the ground at 0
    for (const m of meshes(R)) if (solid(m)) assert.equal(m.renderOrder, -2, id);
    assert.ok(meshes(R).filter((m) => solid(m) && m.parent === R.cockpit).length >= 1, id);
    // what is transparent comes after all that is solid and keeps its order
    const orders = (Q) => [...new Set(meshes(Q).filter((m) => !solid(m)).map((m) => m.material.type + ' ' + m.renderOrder))].sort();
    assert.deepEqual(orders(R), orders(raw), id);
  }
});

// ------------------------------------------------------------------ the light the ground throws back
// bounceLight() under a sun at `el` degrees, over a ground of one kind, the clock running at 60 pictures a second
function ground({ el = 32, I = 3.2, sky = 0.8, night = 0, y = 400, h = 300, kind = {}, rw = null, wx = {}, gq = 1 } = {}) {
  const sun = new THREE.DirectionalLight(0xfff1dd, I), hemi = new THREE.HemisphereLight(0xa9c8ec, 0x4a5236, sky), clock = { t: 5000 }, e = (el * Math.PI) / 180;
  const sim = load(['GLOSS', 'bounceLight', 'lyIn', 'sstep', 'clamp'], {
    sun, hemi, GQ: gq, TOD: { night }, keyDir: V(Math.cos(e), Math.sin(e), 0), S: { pos: V(0, y, 0) }, performance: { now: () => clock.t }, surface: () => ({ h, water: false, pad: null, ...kind }), runwayAt: () => rw,
    WX: { c: { snowG: 0, snowH: 4000, lyC: 0, lyBot: 2500, lyTop: 3100, ...wx } },
  });
  const run = (s) => { for (const end = clock.t + s * 1000; clock.t < end; clock.t += 1000 / 60) sim.bounceLight(); return [...sim.BNC.u.value]; };
  return { sim, run, sun, hemi, clock, light: run(0.1) };
}
const sum = (a) => a[0] + a[1] + a[2];

test('what the ground throws back: most from snow and from a deck below, some from grass, little from water, less under cloud, nothing at night', () => {
  const grass = ground().light, snow = ground({ wx: { snowG: 1, snowH: -400 } }).light, sea = ground({ kind: { water: true }, wx: { snowG: 1, snowH: -400 } }).light, road = ground({ rw: { paved: true } }).light;
  assert.ok(grass.every((x) => x > 0.005) && grass[1] > grass[0] && grass[1] > grass[2], grass.join());
  assert.ok(sum(snow) > 4 * sum(grass) && sum(sea) < 0.6 * sum(grass) && sum(road) < sum(grass) && sum(road) > sum(sea), [grass, snow, sea, road].map(sum).join());
  assert.deepEqual(ground({ rw: { paved: false } }).light, grass);   // a grass strip is grass
  // with the hemisphere light's share it is what a plain of that colour sends up: albedo times what comes down on it
  const sunI = new THREE.Color(0xfff1dd), skyC = new THREE.Color(0xa9c8ec), gnd = new THREE.Color(0x4a5236), down = sunI.g * 3.2 * Math.sin((32 * Math.PI) / 180) + skyC.g * 0.8;
  assert.ok(Math.abs(grass[1] * Math.PI + gnd.g * 0.8 - 0.16 * down) < 1e-6);
  // by the height of the sun, under cloud (the sun's light is down to 15 %), at night
  assert.ok(sum(ground({ el: 8 }).light) < 0.5 * sum(grass) && sum(ground({ I: 3.2 * 0.15, sky: 1 }).light) < 0.4 * sum(grass));
  assert.deepEqual(ground({ night: 1, el: 40, I: 0.2, sky: 0.3 }).light, [0, 0, 0]); assert.ok(sum(ground({ el: -3, sky: 0.1, night: 0.8 }).light) < 0.01 * sum(grass));
  // over a closed deck the deck lights it, in the clear air under it the ground does; high snow without any weather
  assert.ok(sum(ground({ y: 3500, wx: { lyC: 1 } }).light) > 3 * sum(grass)); assert.deepEqual(ground({ y: 3500 }).light.map((x) => x.toFixed(6)), grass.map((x) => x.toFixed(6)));
  assert.ok(sum(ground({ y: 3100, h: 3050 }).light) > 4 * sum(grass));
  // on its wheels the aircraft shades the ground it would get the light from
  assert.ok(sum(ground({ y: 301 }).light) < 0.5 * sum(grass) + 1e-9);
});

test('the light from the ground goes over from one ground to the next without a step, stands still in a pause of the clock, and is not worked out at the lowest graphics level', () => {
  const kind = { water: false }, g = ground({ kind }), a = sum(g.light); g.sim.surface = () => ({ h: 300, water: true, pad: null });
  let was = a, step = 0; for (let i = 0; i < 120; i++) { const b = sum(g.run(1 / 60)); step = Math.max(step, Math.abs(b - was)); was = b; }
  const sea = sum(ground({ kind: { water: true } }).light);
  assert.ok(step > 0 && step < 0.15 * (a - sea), `a step of ${step} of ${a - sea}`); assert.ok(Math.abs(was - sea) < 0.02 * a, `${was}, ${sea}`);
  // looked up four times a second, not for every picture
  let n = 0; g.sim.surface = () => { n++; return { h: 300, water: true, pad: null }; }; g.run(2); assert.ok(n >= 7 && n <= 9, n + ' times');
  // the clock set back or standing: nothing runs away
  g.clock.t -= 50; g.sim.bounceLight(); assert.ok(g.sim.BNC.u.value.every((x) => Number.isFinite(x) && x >= 0));
  const low = ground({ gq: 0 }); low.sim.BNC.gl = ''; low.sim.BNC.u.value = [0, 0, 0]; low.sim.surface = () => { throw new Error('looked up'); }; low.sim.BNC.at = -1e9; assert.deepEqual(low.run(1), [0, 0, 0]);
  assert.match(index().src, /\n  if \(!GQ\) BNC\.gl = '';/);
});

test("the ground's light is added to the paints of the aircraft by how far they look down, in the gloss and on the helicopter, and comes to each picture", () => {
  const sim = hangar('buildBlackHawk'), { M, BNC } = sim, sh = (m) => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.phong.vertexShader, fragmentShader: THREE.ShaderLib.phong.fragmentShader }; m.onBeforeCompile(s); return s; };
  const R = sim.buildBlackHawk(); sim.bakeRig(R);
  const skins = new Set(meshes(R).map((m) => m.material).filter((m) => /panelLines|uBnc/.test(m.onBeforeCompile?.toString() || ''))); assert.ok(skins.size >= 2, skins.size + ' paints of the helicopter');
  for (const m of [M.white, sim.bakeMat(M.white, new Set()), ...skins]) {
    const s = sh(m), fs = s.fragmentShader, n = (t) => fs.split(t).length - 1;
    assert.deepEqual([n('uniform vec3 uBnc;'), n('* uBnc *'), n('#include <opaque_fragment>'), n('#include <common>')], [1, 1, 1, 1]); assert.equal(s.uniforms.uBnc, BNC.u);
    // after the light is summed, before the gloss covers it and before it is written out
    const at = (t) => fs.indexOf(t); assert.ok(at('vec3 outgoingLight =') < at('* uBnc *') && at('* uBnc *') < at('#include <opaque_fragment>') && (at('hzSky(') < 0 || at('* uBnc *') < at('hzSky(')));
  }
  // the line of the shader: all of it on a face that looks straight down, half on an upright one, none on top
  const [, w] = /uBnc \* (\(.*\));/.exec(BNC.gl), k = (y) => new Function('y', 'return ' + w.replace('inverseTransformDirection(geometryNormal, viewMatrix).y', 'y'))(y); assert.deepEqual([k(-1), k(0), k(1)], [1, 0.5, 0]);
  // three.js calls it as it begins a picture
  const scene = {}; let calls = 0; load(['beforeDraw'], { scene, bounceLight() { calls++; }, canopyShadow() {} }); scene.onBeforeRender(); assert.equal(calls, 1);
});

// ------------------------------------------------------------------ the aircraft's shadow on woods and houses
// shadowSpot() and canopyShadow() over the land `gnd`, the light from the azimuth az and the elevation el (degrees)
function shade({ gnd = () => 300, pos = V(0, 400, 0), az = 200, el = 32, touch = true, gfx = 'auto', box = 14 } = {}) {
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.shadow.camera.right = box;
  const q = quality(touch, gfx), e = (el * Math.PI) / 180, a = (az * Math.PI) / 180;
  return load(['CNS', 'shadowSpot', 'canopyShadow', 'clamp'], { q3: q.q3, sun, S: { pos }, keyDir: V(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), rig: { root: { visible: true } }, groundH: gnd, treeChunks: new Map(), houses: new Map(), TREE_CH: 1000, BL_CH: 1600 });
}
const spot = (sim) => { const o = [0, 0, 0, 0]; return sim.shadowSpot(o) && o; };

test('wherever the aircraft\'s shadow falls, on the ground, a crown or a roof, lies inside the box that shadowSpot gives, and the box is no larger than it must be', () => {
  const lands = { plain: () => 300, 'a slope towards the sun': (x, z) => 300 - 0.25 * z, 'a slope away from it': (x, z) => 300 + 0.25 * z, hills: (x, z) => 320 + 60 * Math.sin(x / 400) * Math.cos(z / 300),
    // (ridges 1000 m from crest to valley, steeper than 45 degrees in places: a low sun's ray crosses the air over one valley and meets the next wall)
    'steep ridges': (x, z) => 1200 + 500 * Math.sin(x / 350) * Math.cos(z / 420) };
  let n = 0;
  for (const [name, gnd] of Object.entries(lands)) for (const el of [12, 32, 64]) for (const az of [120, 180, 250]) for (const agl of [3, 60, 300, 900]) {
    const pos = V(250, gnd(250, -90) + agl, -90), sim = shade({ gnd, pos, el, az }), o = spot(sim), k = sim.keyDir, what = `${name}, sun ${el} at ${az}, ${agl} m up`;
    for (const q of [[0, 0, 0], [6, 0, 0], [-6, 1, 0], [0, 2, 5], [0, -1, -4]]) for (const h of [0, 15, 45]) {   // parts of the aircraft; the ground, a house, the tallest crown
      // (where a ray grazes a crest, a wing tip's shadow can fall on the next mountain: over steep land only the ray from the middle to the ground is asked for)
      if (name === 'steep ridges' && (q[0] || q[1] || q[2] || h)) continue;
      let t = 0; const at = () => [pos.x + q[0] - k.x * t, pos.y + q[1] - k.y * t, pos.z + q[2] - k.z * t];
      for (; t < 5900; t += 1) { const [x, y, z] = at(); if (y <= gnd(x, z) + h) break; }
      if (t >= 5900) continue;
      const [x, , z] = at(); n++;
      assert.ok(x > o[0] && x < o[1] && z > o[2] && z < o[3], `${what}: the shadow at ${x.toFixed(0)}, ${z.toFixed(0)}, the box ${o.map((v) => v.toFixed(0))}`);
    }
    if (name === 'plain') { const c = 1 / Math.tan((el * Math.PI) / 180), m = 84 * c + 28 * (1 + c) + 4; assert.ok(o[1] - o[0] <= m && o[3] - o[2] <= m, `${what}: ${o}`); }
  }
  assert.ok(n > 1500, n + ' places');
  // no light, no aircraft, no shadow
  assert.equal(spot(shade({ el: 1 })), false); const dark = shade(); dark.sun.intensity = 0; assert.equal(spot(dark), false); dark.sun.intensity = 3; assert.ok(spot(dark)); dark.rig.root.visible = false; assert.equal(spot(dark), false); dark.rig = null; assert.equal(spot(dark), false);
});

test('only the chunks of trees and houses the shadow falls in look it up; it is switched as the aircraft goes on, off without an aircraft, and never on at the lowest graphics level', () => {
  const run = (o) => {
    const sim = shade(o), sets = { n: 0 }, im = () => { let r = false; return { get receiveShadow() { return r; }, set receiveShadow(v) { r = v; sets.n++; } }; };
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { sim.treeChunks.set(i * 100 + j, { cx: i * 1000 + 500, cz: j * 1000 + 500, ims: [im(), im(), im(), im(), im(), im()] }); sim.houses.set(i * 100 + j, { cx: i * 1600 + 800, cz: j * 1600 + 800, ims: [im(), im()] }); }
    const on = (M) => [...M.values()].filter((t) => t.ims.some((m) => m.receiveShadow)).map((t) => { assert.ok(t.ims.every((m) => m.receiveShadow)); return [t.cx, t.cz].join(); }).sort();
    return { sim, sets, on };
  };
  const pos = V(500, 400, 500), { sim, sets, on } = run({ pos });
  sim.canopyShadow(); assert.deepEqual([on(sim.treeChunks), on(sim.houses)], [['500,500'], ['800,800']]);
  // nothing is touched while nothing changes
  sets.n = 0; for (let i = 0; i < 20; i++) { pos.x += 1; sim.canopyShadow(); } assert.equal(sets.n, 0);
  // over the border both sides, then the next one alone
  const c = 100 / Math.tan((32 * Math.PI) / 180), az = (200 * Math.PI) / 180; pos.set(1000 + Math.sin(az) * c, 400, 500); sim.canopyShadow(); assert.deepEqual(on(sim.treeChunks), ['1500,500', '500,500']);
  pos.x += 400; sim.canopyShadow(); assert.deepEqual(on(sim.treeChunks), ['1500,500']);
  // a chunk built meanwhile takes it from the first picture on
  sim.treeChunks.set(9999, { cx: 1500, cz: 500, ims: [{ receiveShadow: false }] }); sim.canopyShadow(); assert.equal(sim.treeChunks.get(9999).ims[0].receiveShadow, true); sim.treeChunks.delete(9999);
  sim.rig.root.visible = false; sim.canopyShadow(); assert.deepEqual([on(sim.treeChunks), on(sim.houses)], [[], []]);
  const low = run({ pos: V(500, 400, 500), gfx: 'low' }); low.sets.n = 0; low.sim.groundH = () => { throw new Error('worked out'); }; low.sim.canopyShadow(); assert.equal(low.sets.n, 0);
  const scene = {}; let n = 0; load(['beforeDraw'], { scene, bounceLight() {}, canopyShadow() { n++; } }); scene.onBeforeRender(); assert.equal(n, 1);
});

test("the trees' and houses' own shaders have three's shadow lookup in them, behind the switch that receiveShadow sets, and trees and houses cast nothing", () => {
  const C = THREE.ShaderChunk, L = THREE.ShaderLib.lambert;
  assert.match(C.lights_fragment_begin, /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap/);
  assert.match(C.shadowmap_vertex, /vDirectionalShadowCoord\[ i \] = directionalShadowMatrix\[ i \] \* shadowWorldPosition;/); assert.match(C.worldpos_vertex, /USE_SHADOWMAP[\s\S]*instanceMatrix \* worldPosition/);
  const sim = load(['treeMat', 'TRU', 'wallMat', 'roofMat', 'snowTop', 'HOUK'], { THREE, TU: { uTreeR: {}, uTreeK: {} }, NIGHT: {} }), { src, main } = index(), d = (n) => main.byName.get(n);
  new Function('THREE', 'treeMat', 'TRU', 'TU', 'wallMat', 'roofMat', 'snowTop', 'HOUK', 'NIGHT', src.slice(d('treeSize').to, d('TREE_K').from) + src.slice(d('HOUK').to, d('WALLC').from))(THREE, sim.treeMat, sim.TRU, sim.TU, sim.wallMat, sim.roofMat, sim.snowTop, sim.HOUK, sim.NIGHT);
  for (const m of [sim.treeMat, sim.wallMat, sim.roofMat]) {
    const sh = { uniforms: {}, vertexShader: L.vertexShader, fragmentShader: L.fragmentShader }; m.onBeforeCompile(sh);
    assert.notEqual(sh.fragmentShader, L.fragmentShader);
    for (const t of ['<worldpos_vertex>', '<shadowmap_vertex>', '<shadowmap_pars_vertex>']) assert.ok(sh.vertexShader.includes(t), t);
    for (const t of ['<shadowmap_pars_fragment>', '<lights_fragment_begin>', '<lights_pars_begin>']) assert.ok(sh.fragmentShader.includes(t), t);
  }
  for (const n of ['treeGen', 'houseMeshes', 'updateTrees', 'updateHouses']) assert.ok(!/castShadow/.test(src.slice(d(n).from, d(n).to)), n);
});

// ------------------------------------------------------------------ the A320 at night
test("the A320's cabin windows are lit at night and dark by day, once however often it is chosen; no other aircraft has any", () => {
  const el = () => ({ textContent: '', hidden: false, children: [] });
  const sim = hangar('buildAirliner', ['buildCessna', 'selectPlane', 'RIGS', 'updateLights'], {
    AC: null, PLANES: [], settings: {}, saveSettings() {}, planesEl: el(), startsEl: el(), $: el, STARTS: [], curStart: null, setView() {}, setGearUI() {}, setFlapUI() {}, goUI() {}, LMKF: [], startOk: () => true,
    GLOW: { uT: {}, uScale: {}, uMin: {}, uVis: {}, uRwy: {} }, wxVisAt: () => 30000, TOD: { night: 1 }, DYN: null, updateStars() { throw new Error('enough'); }, camera: { fov: 60 },
  });
  sim.renderer.domElement = { height: 800 }; sim.renderer.getPixelRatio = () => 1; sim.document.querySelector = el;
  sim.PLANES = [{ id: 'a320', build: () => sim.buildAirliner() }, { id: 'c172', build: () => sim.buildCessna() }];
  for (const id of ['c172', 'a320', 'c172', 'a320']) sim.selectPlane(id);
  assert.equal(sim.LMKF.length, 1);
  // the material the windows are still drawn with: see-through outside them, so only the panes shine
  const w = meshes(sim.rig).filter((m) => m.material === sim.LMKF[0]); assert.ok(w.length >= 1 && w.every((m) => sim.rig.hide.includes(m) && m.material.transparent && m.material.map && m.castShadow === false));
  const glow = (night) => { sim.TOD.night = night; assert.throws(() => sim.updateLights(0.016, V(0, 5, 30)), /enough/); return w[0].material.emissive.r + w[0].material.emissive.b; };
  assert.ok(glow(1) > 0.4); assert.equal(glow(0), 0);
});
