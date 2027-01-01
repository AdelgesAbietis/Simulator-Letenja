// Regression tests for the aircraft models and their lights (glider, A320) and for the traffic on the ground and on the water.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allBlocks, index, load, quality, three } from './harness.mjs';

const THREE = await three();
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// a 2D canvas that draws nothing, for the registrations, the panel and the A320's windows
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
const document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
// what the aircraft models are built with
const KIT = ['newRig', 'hexa', 'P', 'sec', 'panel', 'LM', 'GLOSS', 'gloss', 'GM', 'M', 'box', 'rod', 'wheel', 'pant', 'lightM', 'panelCv', 'panelTex', 'addReg', 'addPanel', 'addLights', 'addProp', 'propMat', 'YUP', 'V3',
  'panelM', 'dialM', 'CABF', '_cl', 'cabSh', 'cabM', 'CAB', 'cabTub', 'beaconOn'];
const kit = () => ({ THREE, document, scene: { add() {} } });

// The statements of the block of ground and water traffic from the declaration of `from` up to the declaration of `to`,
// run with the names of `sim` (what load() returned) in scope; returns the value of `ret`. For code that is not a declaration.
function runBetween(from, to, sim, ret) {
  const { src, main } = index();
  const blk = allBlocks(main).find((b) => b.byName.has(from) && b.byName.has(to));
  const code = src.slice(blk.byName.get(from).from, blk.byName.get(to).from), names = Object.keys(sim);
  return new Function(...names, `"use strict";\n${code}\nreturn ${ret};`)(...names.map((n) => sim[n]));
}

// C5: the glider had no NAVP entry and got the Cessna's light positions, which float off its model
test("the glider's navigation lights, strobes, beacon and tail light glow on its own model", () => {
  const sim = load([...KIT, 'buildGlider', 'PLANES', 'NAVP', 'navSet', '_lv', 'DYN', 'glowPoints', 'updateLights', 'clamp', 'sstep'], {
    ...kit(), glowMat: new THREE.PointsMaterial(),
    buildCessna() {}, buildVirus() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {},
    GLOW: { uT: { value: 0 }, uScale: { value: 0 }, uMin: { value: 0 }, uVis: { value: 0 }, uRwy: { value: 0 } },
    renderer: { domElement: { height: 800 }, getPixelRatio: () => 1 }, camera: { fov: 60 }, wxVisAt: () => 30000, TOD: { night: 1 }, LMKF: [],
    updateStars() {}, updateStreetLights() {}, rig: null, AC: null, S: null, landOn: false, landL: { intensity: 0 }, settings: { traffic: false },
  });
  const R = sim.buildGlider();
  R.root.visible = true; R.root.updateMatrixWorld(true);
  sim.rig = R; sim.AC = sim.PLANES.find((p) => p.id === 'glider');
  sim.S = { crashed: false, ground: false, thr: 0, vel: V(0, 0, 0), agl: 1000, flap: 0, pos: V(0, 0, 0), q: new THREE.Quaternion(), ab: 0 };
  sim.updateLights(0.016, V(0, 5, 30));
  const D = sim.DYN, glows = [];
  for (let i = 0; i < D.n; i++) glows.push({ p: V(0, 0, 0).fromArray(D.p, i * 3), c: [...D.c.subarray(i * 3, i * 3 + 3)], kind: D.q[i * 4 + 1] });
  // the model: its tail end (largest z) and the end of its right wing (the corners at its largest x)
  const box = new THREE.Box3().setFromObject(R.ext), tip = new THREE.Box3(), v = V(0, 0, 0);
  R.ext.traverse((m) => {
    if (!m.isMesh) return;
    const a = m.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) if (v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).x > box.max.x - 1e-3) tip.expandByPoint(v);
  });
  const f = (p) => p.toArray().map((u) => u.toFixed(2)).join(', ');
  // red, green and the white strobes: just outside the wing tips, within the chord and the thickness of the tip
  const wing = glows.filter((g) => g.kind === 5 || (g.kind === 4 && g.c[2] < 0.5));
  assert.equal(wing.length, 4);
  for (const g of wing) {
    const x = Math.abs(g.p.x);
    assert.ok(x >= tip.max.x && x < tip.max.x + 0.1, `wing tip light at (${f(g.p)}), the wing tip ends at x ±${tip.max.x.toFixed(2)}`);
    assert.ok(g.p.y > tip.min.y - 0.02 && g.p.y < tip.max.y + 0.02 && g.p.z > tip.min.z && g.p.z < tip.max.z, `wing tip light at (${f(g.p)}), the tip spans y ${tip.min.y.toFixed(2)}..${tip.max.y.toFixed(2)}, z ${tip.min.z.toFixed(2)}..${tip.max.z.toFixed(2)}`);
  }
  // the red flashing beacon glows on the model's own beacon
  const beacon = glows.filter((g) => g.kind === 6), at = R.beacon.getWorldPosition(V(0, 0, 0));
  assert.equal(beacon.length, 1);
  assert.ok(beacon[0].p.distanceTo(at) < 0.02, `beacon glow at (${f(beacon[0].p)}), the model's beacon at (${f(at)})`);
  // the white tail light just behind the tail
  const tail = glows.filter((g) => g.kind === 4 && g.c[2] > 0.5);
  assert.equal(tail.length, 1);
  assert.ok(tail[0].p.z >= box.max.z && tail[0].p.z < box.max.z + 0.1, `tail light at (${f(tail[0].p)}), the tail ends at z ${box.max.z.toFixed(2)}`);
});

// D2: the A320 nose gear folded aft, though the comment (and the real aircraft) say forward
test('the A320 nose gear folds forward, towards the nose, when the gear comes up', () => {
  const sim = load([...KIT, 'buildAirliner', 'tubeGeo', 'prof', 'sampleSt', 'nacGeo', 'finSlab', 'updatePlane'], {
    ...kit(), rig: null, S: null, inp: { roll: 0, pitch: 0, yaw: 0 }, view: 0, sun: new THREE.DirectionalLight(), keyDir: V(0, 1, 0),
  });
  const R = (sim.rig = sim.buildAirliner());
  sim.S = { pos: V(0, 0, 0), q: new THREE.Quaternion(), prpm: 0, flap: 0, thr: 0, gearPos: 1 };
  const nose = new THREE.Box3().setFromObject(R.ext).min.z;   // the model's nose points to -z
  const legZ = (gearPos) => { sim.S.gearPos = gearPos; sim.updatePlane(0.016); R.root.updateMatrixWorld(true); return new THREE.Box3().setFromObject(R.gear.nose).getCenter(V(0, 0, 0)).z; };
  const down = legZ(1), half = legZ(0.5), up = legZ(0);
  assert.ok(half < down && up < half, `nose gear centre z ${down.toFixed(2)} (down), ${half.toFixed(2)} (half way), ${up.toFixed(2)} (up); the nose is at z ${nose.toFixed(2)}`);
});

// updatePlane only turned the legs: the models have no wheel wells, so the A320's folded main wheels hung up to a metre
// below the wing roots for the whole flight and the PC-9's nose wheel 0.2 m below its nose
test('retracted gear is not drawn (A320, PC-9); down or on its way it is, and fixed gear stays', () => {
  for (const build of ['buildAirliner', 'buildPC9']) {
    const sim = load([...KIT, build, 'tubeGeo', 'prof', 'sampleSt', 'nacGeo', 'finSlab', 'updatePlane', 'spinProp'], {
      ...kit(), state: 'fly', rig: null, S: null, inp: { roll: 0, pitch: 0, yaw: 0 }, view: 0,
    });
    const R = (sim.rig = sim[build]()), legs = [...R.gear.main, R.gear.nose];
    sim.S = { pos: V(0, 0, 0), q: new THREE.Quaternion(), prpm: 0, flap: 0, thr: 0, gearPos: 1 };
    assert.equal(R.gear.main.length, 2);
    // drawn means: the leg and everything above it up to the model's root is visible
    const drawn = (o) => { for (let p = o; p && p !== R.root; p = p.parent) if (!p.visible) return false; return true; };
    const at = (gearPos) => { sim.S.gearPos = gearPos; sim.updatePlane(0.016); return legs.map(drawn); };
    assert.deepEqual(at(1), [true, true, true], `${build}: gear down`);
    assert.deepEqual(at(0.5), [true, true, true], `${build}: gear half way`);
    assert.deepEqual(at(0.05), [true, true, true], `${build}: gear nearly up`);
    assert.deepEqual(at(0), [false, false, false], `${build}: gear up`);
    // every wheel and strut hangs on one of the three legs, so nothing of the gear is left in the picture
    for (const g of legs) assert.ok(g.children.length >= 2, `${build}: a leg with ${g.children.length} parts`);
    assert.deepEqual(at(0.5), [true, true, true], `${build}: gear on its way down again`);
    assert.deepEqual(at(1), [true, true, true], `${build}: gear down again`);
  }
  // the Cessna's fixed gear is no part of this: it has no legs that updatePlane could hide
  const sim = load([...KIT, 'buildCessna'], kit());
  assert.equal(sim.buildCessna().gear, null);
});

// The same on the built models of all four aircraft with a retractable gear, the fighters' main legs and nose doors included
test('all four retractable gears: up nothing is drawn or casts a shadow, half way and down all of it, down the tyres stand on the ground', () => {
  for (const [id, build] of [['pc9', 'buildPC9'], ['a320', 'buildAirliner'], ['ef', 'buildTyphoon'], ['gr', 'buildGripen']]) {
    const sim = skinSim(build, ['updatePlane', 'spinProp', 'PLANES'], {
      state: 'fly', view: 0, rig: null, inp: { roll: 0, pitch: 0, yaw: 0 }, WX: { c: { rain: 0, lyC: 0 } }, hemi: new THREE.HemisphereLight(), sun: new THREE.DirectionalLight(),
      S: { pos: V(0, 0, 0), q: new THREE.Quaternion(), prpm: 0, flap: 0, thr: 0, gearPos: 1, alpha: 0, ab: 0, cb: 0, mach: 0.3, nz: 1, crashed: false },
      ...Object.fromEntries(SKINS.filter((s) => s[1] !== build).map((s) => [s[1], () => {}])),
    });
    const R = (sim.rig = sim[build](false)), AC = sim.PLANES.find((p) => p.id === id), legs = [...R.gear.main, ...(R.mainG || []), R.gear.nose, ...(R.ndoor || [])];
    assert.ok(AC.retract, id); assert.equal(legs.length, id === 'gr' ? 5 : 3, id);
    const at = (g) => { sim.S.gearPos = g; sim.updatePlane(0.016); R.root.updateMatrixWorld(true); const l = []; for (const q of legs) q.traverseVisible((m) => { if (m.isMesh) l.push(m); }); return l; };
    const down = at(1), cast = down.filter((m) => m.castShadow).length;
    // the lamp on a fighter's nose leg is the only part without a shadow
    assert.ok(down.length >= 6 && cast >= down.length - 1, `${id}: ${cast} of ${down.length} parts cast`);
    const bottom = (leg) => new THREE.Box3().setFromObject(leg).min.y;
    for (const q of legs) if (!R.ndoor?.includes(q)) assert.ok(Math.abs(bottom(q) + AC.gear) < 0.02, `${id}: a wheel ends at ${bottom(q).toFixed(3)}, the ground is at ${-AC.gear}`);
    assert.deepEqual(at(0), [], `${id}: gear up`);
    for (const g of [0.05, 0.5, 1]) { const l = at(g); assert.deepEqual([l.length, l.filter((m) => m.castShadow).length], [down.length, cast], `${id}: gear at ${g}`); }
  }
});

// The red box on the fin blinked every 1.2 s, its glow every 1.208 s: the two flashes at one place drifted through each other
test("the beacon's red box is drawn exactly while its glow flashes", () => {
  // the glow: the line of the vertex shader (plain arithmetic), its clock and the phase that updateLights really hands over
  const { src } = index(), glsl = src.match(/k == 6\) \{[^}]*on = ([^;]+);/)[1];
  const glow = new Function('uT', 'gp', 'pow', 'max', 'sin', `return ${glsl};`);
  const sim = load(['updateLights', 'NAVP', 'navSet', '_lv', 'V3', 'DYN', 'glowPoints', 'clamp', 'sstep', 'beaconOn'], {
    THREE, scene: { add() {} }, glowMat: new THREE.PointsMaterial(), performance: { now: () => 5000e3 },
    GLOW: { uT: { value: 0 }, uScale: { value: 0 }, uMin: { value: 0 }, uVis: { value: 0 }, uRwy: { value: 0 } },
    renderer: { domElement: { height: 800 }, getPixelRatio: () => 1 }, camera: { fov: 60 }, wxVisAt: () => 30000, TOD: { night: 1 }, LMKF: [],
    updateStars() {}, updateStreetLights() {}, rig: { root: { visible: true } }, AC: { id: 'a320', jet: true, pts: [[0, 0, 5]] }, landOn: false, landL: { intensity: 0 }, settings: { traffic: false },
    S: { crashed: false, ground: false, thr: 0, vel: V(0, 0, 0), agl: 1000, flap: 0, pos: V(0, 0, 0), q: new THREE.Quaternion(), ab: 0 },
  });
  sim.updateLights(0.016, V(0, 5, 30));
  assert.equal(sim.GLOW.uT.value, 5000 % 3600);
  const D = sim.DYN, k = [...Array(D.n).keys()].filter((i) => D.q[i * 4 + 1] === 6); assert.equal(k.length, 1);
  const gp = { z: D.q[k[0] * 4 + 2] };
  let on = 0, flashes = 0, was = false; const N = 60000;
  for (let i = 0; i < N; i++) {   // ten minutes, over the hour at which the clock of the lights starts again
    const t = 3300 + i / 100, g = glow(t % 3600, gp, Math.pow, Math.max, Math.sin), b = sim.beaconOn(t);
    if (Math.abs(g - 0.25) > 1e-3) assert.equal(b, g > 0.25, `${t} s: glow ${g.toFixed(3)}`);
    if (b) on++; if (b && !was) flashes++; was = b;
  }
  assert.ok(Math.abs(flashes - 600 / 1.2083) < 3 && on / N > 0.15 && on / N < 0.25, `${flashes} flashes, lit ${((100 * on) / N).toFixed(0)} % of the time`);
  // and updatePlane puts it on the model, on the same clock
  let ms = 0, seen = 0; const p = propSim('buildCessna', false, { performance: { now: () => ms } });
  for (; ms < 3000; ms += 16) { p.updatePlane(0.016); assert.equal(p.rig.beacon.visible, sim.beaconOn(ms / 1000)); if (p.rig.beacon.visible) seen++; }
  assert.ok(seen > 20);
});

// The blades were drawn up to 900 rpm, so at idle (650 rpm) they jumped 65 degrees a frame, a flickering cross; the propeller
// turned the wrong way and went on turning in pause, and from the seat there was none at all under power
const PROPS = [['buildCessna', false, 2, 0.95, 650], ['buildVirus', false, 2, 0.82, 1400 / 2.43], ['buildVirus', true, 3, 0.82, 418], ['buildPC9', false, 4, 1.2, 1200]];   // the idle (the Velis: at a tenth of its power)
const propSim = (build, el, stubs = {}) => {
  const sim = load([...KIT, build, 'updatePlane', 'spinProp', 'sstep', 'clamp'], {
    ...kit(), rig: null, S: null, inp: { roll: 0, pitch: 0, yaw: 0 }, view: 0, state: 'fly',
    hemi: new THREE.HemisphereLight(0xa9c8ec, 0x4a5236, 0.8), sun: new THREE.DirectionalLight(0xfff1dd, 3.2), ...stubs,
  });
  sim.rig = sim[build](el);
  sim.S = { pos: V(0, 0, 0), q: new THREE.Quaternion(), prpm: 0, flap: 0, thr: 0, gearPos: 1 };
  return sim;
};
test('a propeller at idle or faster is an even disc, also from the seat; slow or stopped it shows its blades', () => {
  for (const [build, el, n, , idle] of PROPS) {
    const sim = propSim(build, el), R = sim.rig, u = R.disc.material.uniforms, id = `${build} ${el}`;
    assert.equal(R.blades.children.length, n); assert.equal(u.uN.value, n);
    const at = (rpm, view = 0) => { sim.S.prpm = rpm; sim.view = view; sim.updatePlane(1 / 60); return [R.blades.visible, R.disc.visible]; };
    for (const view of [0, 1, 2]) {
      assert.deepEqual(at(0, view), [true, false], `${id}: stopped`);
      for (const rpm of [idle, 2400]) { assert.deepEqual(at(rpm, view), [false, true], `${id} at ${rpm}`); assert.ok(u.uG.value < 0.05 && u.uA.value >= 0.7, id); }
    }
    assert.ok(at(2400, 1) && u.uA.value < 1, 'thinner from the seat');
    // blades that are drawn move less than a sixth of the way to the next one in a 60th of a second, and the disc is there before they go
    for (let rpm = 0, was = true; rpm < 900; rpm += 1) {
      const [b, d] = at(rpm); assert.ok(b || d, 'nothing drawn'); assert.ok(was || !b, 'the blades came back'); was = b;
      if (b) assert.ok((rpm / 60 / 60) * n < 1 / 6, `${id}: blades drawn at ${rpm} rpm`);
      if (!b) assert.ok(u.uA.value === 1, `${id}: no full disc at ${rpm} rpm`);
    }
  }
});
test('the propeller turns clockwise seen from the seat, and not in pause or behind the map', () => {
  const sim = propSim('buildCessna'), R = sim.rig; sim.S.prpm = 60;
  const tip = () => { R.root.updateMatrixWorld(true); return R.blades.children[0].children[0].getWorldPosition(V(0, 0, 0)); };
  const a = tip(); sim.updatePlane(0.05); const b = tip();
  assert.ok(Math.abs(a.x) < 1e-9 && b.x > 0.1, 'the top blade goes to the right wing');   // the seat looks to -z: +x is on its right
  for (const [state, turns] of [['pause', false], ['map', false], ['menu', true], ['fly', true]]) {
    sim.state = state; sim.S.prpm = 2400; const z = R.prop.rotation.z; sim.updatePlane(0.016);
    assert.equal(R.prop.rotation.z !== z, turns, state); assert.ok(R.disc.visible, `${state}: the blur stays`);
  }
});
test("the propeller's disc: as dense as its blades cover, whatever the angle, thin at the rim, dark at night", () => {
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const [build, el, n, rad] of PROPS) {
    const sim = propSim(build, el), m = sim.rig.disc.material, u = m.uniforms; sim.S.prpm = 2400; sim.updatePlane(0.016);
    // GLSL cannot run in node: the two lines that make the density are plain arithmetic
    const code = m.fragmentShader.match(/float r = [\s\S]*?\* uA;/)[0].replace('length(vP)', 'r0').replaceAll('float ', 'let ');
    const f = new Function('r0', 'vG', 'uK', 'uRad', 'uG', 'uA', 'smoothstep', 'min', 'max', `${code} return a;`);
    const a = (q, vG = 0, uG = 0) => f(q * rad, vG, u.uK.value, u.uRad.value, uG, 1, ss, Math.min, Math.max);
    // half way out: 1.6 times the blades' chord (their boxes are 0.11 m wide) over the way round; round the ring the mean stays
    const cov = (1.6 * n * 0.11) / (2 * Math.PI * rad * 0.5);
    assert.ok(Math.abs(a(0.5) - cov) < 1e-9 && cov < 0.25, `${build}: ${a(0.5)}`);
    let mean = 0; for (let i = 0; i < 360; i++) mean += a(0.5, Math.cos((n * i * Math.PI) / 180), 1) / 360;
    assert.ok(Math.abs(mean - cov) < 1e-9);
    assert.ok(a(0.18) === 0 && a(1) === 0 && a(0.8) < a(0.5));
    for (let q = 0; q <= 1.001; q += 0.01) for (const g of [-1, 1]) assert.ok(a(q, g, 1) >= 0 && a(q, g, 1) <= 0.8);
    // the light: by day the blades are brighter than at night
    const day = luma(u.uL.value.toArray()); sim.sun.intensity = 0; sim.hemi.intensity = 0.12; sim.updatePlane(0.016);
    assert.ok(luma(u.uL.value.toArray()) < 0.1 * day);
    // one draw call (three draws other two-sided see-through materials twice), over the clouds, no shadow
    assert.ok(m.forceSinglePass && m.transparent && !m.depthWrite && sim.rig.disc.renderOrder === 8 && !sim.rig.disc.castShadow);
  }
});

// The Black Hawk's cabin lining, bulkheads and floor take shadows, as the skin does. Only the skin
// cast, and into the shadow map three draws the faces turned away from the light: the roof and the wall towards the sun
// were not in it, so the sun shone into the cabin through them
test("the Black Hawk's cabin is shaded by its own roof and walls: the lining and both bulkheads cast shadows", () => {
  const sim = load([...KIT, 'buildBlackHawk', 'bhSurf', 'BH_FUS', 'panelLines', 'bhDense', 'pchipAt', 'clamp', 'bhSec', 'bhRound', 'zRange', 'mixHex', '_gc1', 'sstep', 'inPoly',
    'canvasTex', 'loftGeo', 'tintG', 'foilGeo', 'nacaT'], { ...kit(), isTouch: false, renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, state: 'menu', S: { crashed: false } });
  const R = sim.buildBlackHawk(); R.root.updateMatrixWorld(true);
  const recv = [], cast = [];
  R.ext.traverse((o) => { if (o.isMesh && o.receiveShadow) recv.push(o); if (o.isMesh && o.castShadow) cast.push(o); });
  // the lining (drawn from inside), the bulkhead in front of the pedals, the one behind the cabin, and the floor
  assert.ok(recv.some((m) => m.geometry.type === 'PlaneGeometry' && m.material.color.getHex() === 0x2b2e2f), 'the floor');
  const lining = recv.find((m) => m.material.side === THREE.BackSide), bulkheads = recv.filter((m) => m.geometry.type === 'ShapeGeometry');
  assert.ok(lining && lining.castShadow, 'the lining casts');
  assert.deepEqual(bulkheads.map((m) => m.castShadow), [true, true], 'both bulkheads cast');
  // What is in the shadow map over the cabin floor: three's ray test keeps a material's side as the shadow pass does (of a
  // FrontSide skin the faces turned away from the light, of the BackSide lining those turned towards it). Straight up
  // from the floor behind the right seat there is the roof lining; the skin alone leaves the floor open to the sun
  const rc = new THREE.Raycaster(V(0.7, -0.8, -1.4), V(0, 1, 0), 0.03, 30);
  const above = (list) => rc.intersectObjects(list, false).map((h) => h.object);
  assert.ok(above(cast).includes(lining), 'no roof over the cabin floor in the shadow map');
  assert.equal(above(cast.filter((m) => m !== lining)).length, 0, 'the skin alone already shaded the floor: this test checks nothing');
});

// ------------------------------------------------------------------ the aircraft shades itself
const SKINS = [['c172', 'buildCessna', 14], ['virus', 'buildVirus', 14], ['glider', 'buildGlider', 14], ['pc9', 'buildPC9', 14], ['a320', 'buildAirliner', 26.85], ['ef', 'buildTyphoon', 14], ['gr', 'buildGripen', 14], ['uh60', 'buildBlackHawk', 14]];
const skinSim = (build, more = [], stubs = {}) => {
  const grad = { addColorStop() {} }, c2 = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => grad), set: (t, k, v) => { t[k] = v; return true; } });
  const fighter = build === 'buildTyphoon' || build === 'buildGripen';
  return load([...KIT, build, 'tubeGeo', 'prof', 'sampleSt', 'nacGeo', 'finSlab', 'bhSurf', 'BH_FUS', 'panelLines', 'bhDense', 'pchipAt', 'clamp', 'bhSec', 'bhRound', 'zRange', 'mixHex', '_gc1', 'sstep', 'inPoly',
    'canvasTex', 'loftGeo', 'tintG', 'foilGeo', 'nacaT', ...(fighter ? ['mergeG', 'decalMesh', 'flameMat', 'vaporMat', '_vc', 'nozFaceTex', 'skinX', 'loftD'] : []), ...more], {
    ...kit(), document: { createElement: () => ({ width: 0, height: 0, getContext: () => c2 }) }, isTouch: false, renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, state: 'menu', S: { crashed: false }, ...stubs,
  });
};
const skinRig = (build) => {
  const R = skinSim(build)[build](false);
  R.root.visible = true; if (R.disc) R.disc.visible = false; if (R.brk) for (const b of R.brk) b.scale.y = 0.01;
  return R;
};
const mats = (m) => [m.material].flat();
test('what casts a shadow takes one too, but for thin two-sided parts; markings take the skin\'s, clear glass, lights and cabins none', () => {
  for (const [id, build] of SKINS) {
    const R = skinRig(build); let body = 0, marks = 0;
    R.ext.traverse((m) => {
      if (!m.isMesh) return;
      const q = mats(m), two = q.some((k) => k.side === THREE.DoubleSide), what = `${id}: ${m.geometry.type} ${q[0].type} ${q[0].color?.getHexString()}`;
      if (two || q.some((k) => k.isShaderMaterial || k.isMeshBasicMaterial || (k.transparent && k.isMeshPhongMaterial))) return assert.ok(!m.receiveShadow, what);
      // the turning blades of the helicopter are thin and stay out
      if (m.castShadow && !(R.tblades && q[0].vertexColors && !q[0].map)) { assert.ok(m.receiveShadow, what); body++; }
      if (q[0].transparent) { assert.ok(m.receiveShadow && !m.castShadow, what); marks++; }
    });
    assert.ok(body >= 20 && marks >= 2, `${id}: ${body} parts, ${marks} markings`);
    R.cockpit.traverse((m) => assert.ok(!m.receiveShadow && !m.castShadow, `${id}: a part of the cabin in the shadow map`));
  }
});

// The shadow map as three makes it, in software: the triangles of the casting meshes that are turned away from the light (of
// two-sided ones all), the nearest depth per texel and the mesh it belongs to; lit(k, u, v) reads it at a point of triangle k with
// three's 17 taps, bias and normal bias. The receiver's side is worked out in 32 bits, as the vertex shader does.
const tris = (R, pick) => {
  const out = [], v = V(0, 0, 0), nm = new THREE.Matrix3();
  R.ext.traverse((m) => {
    if (!m.isMesh || !pick(m)) return;
    for (let p = m; p; p = p.parent) if (!p.visible) return;
    const { position: P, normal: N } = m.geometry.attributes, ix = m.geometry.index, n = ix ? ix.count : P.count, flip = m.matrixWorld.determinant() < 0; nm.getNormalMatrix(m.matrixWorld);
    for (let k = 0; k < n; k += 3) {
      const c = [0, 1, 2].map((q) => (ix ? ix.getX(k + q) : k + q)); if (flip) c.reverse();
      out.push({ id: m.id, side: mats(m)[0].side, p: c.map((i) => v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).toArray()), n: c.map((i) => v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray()) });
    }
  });
  return out;
};
const mapper = (e, az, el, normalBias, n = 1024) => {
  // far from the origin, at the edge of the map, where 32 bits are coarsest (16 mm)
  const r = (d) => (d * Math.PI) / 180, key = V(Math.sin(r(az)) * Math.cos(r(el)), Math.sin(r(el)), -Math.cos(r(az)) * Math.cos(r(el))), pos = V(170000.123, 500.4, -130000.77);
  const sun = new THREE.DirectionalLight(); { const c = sun.shadow.camera; c.left = c.bottom = -e; c.right = c.top = e; }
  load(['shadowReach', 'updateShadow'], { sun, S: { pos }, keyDir: key, groundH: () => 490 }).updateShadow();
  sun.updateMatrixWorld(true); sun.target.updateMatrixWorld(true); sun.shadow.updateMatrices(sun);
  const M = sun.shadow.matrix.elements, F = M.map(Math.fround), f = Math.fround, D = new Float64Array(n * n).fill(9), I = new Int32Array(n * n), range = sun.shadow.camera.far - 1;
  const at = (x, y, z, E, o) => [0, 1, 2].map((q) => o(o(o(o(E[q] * x) + o(E[q + 4] * y)) + o(E[q + 8] * z)) + E[q + 12])), L = key.toArray(), P = pos.toArray();
  const draw = (T) => {
    for (const t of T) {
      const [a, b, c] = t.p.map((p) => { const s = at(p[0] + P[0], p[1] + P[1], p[2] + P[2], M, (w) => w); return [s[0] * n, s[1] * n, s[2]]; }), w = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (!w || (t.side === THREE.FrontSide && w > 0) || (t.side === THREE.BackSide && w < 0)) continue;
      const lo = (q) => Math.max(0, Math.ceil(Math.min(a[q], b[q], c[q]) - 0.5)), hi = (q) => Math.min(n - 1, Math.floor(Math.max(a[q], b[q], c[q]) - 0.5));
      for (let j = lo(1), j1 = hi(1); j <= j1; j++) for (let i = lo(0), i1 = hi(0); i <= i1; i++) {
        const x = i + 0.5, y = j + 0.5, u = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / w, q = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / w, k = 1 - u - q;
        if (u >= 0 && q >= 0 && k >= 0) { const d = u * a[2] + q * b[2] + k * c[2]; if (d < D[j * n + i]) { D[j * n + i] = d; I[j * n + i] = t.id; } }
      }
    }
  };
  const TAPS = [[0, 0]]; for (const s of [1, 0.5]) for (const x of [-s, 0, s]) for (const y of [-s, 0, s]) if (x || y) TAPS.push([x, y]);
  assert.equal(TAPS.length, 17);
  // the share of light, and of the taps that are shaded from less than 10 cm away by the triangle's own mesh
  const look = (t, u, v) => {
    t.s ??= t.p.map((p, i) => at(...[0, 1, 2].map((q) => f(f(f(p[q]) + f(P[q])) + f(f(t.n[i][q]) * (t.side === THREE.BackSide ? -normalBias : normalBias)))), F, f));
    const k = 1 - u - v, s = [0, 1, 2].map((q) => t.s[0][q] * k + t.s[1][q] * u + t.s[2][q] * v), z = s[2] + sun.shadow.bias; let lit = 0, own = 0;
    for (const [x, y] of TAPS) { const c = Math.floor(s[1] * n + y) * n + Math.floor(s[0] * n + x); if (D[c] >= z) lit++; else if (I[c] === t.id && (s[2] - D[c]) * range < 0.1) own++; }
    return [lit / 17, own / 17];
  };
  return { draw, look, L };
};
const normalBias = Number(index().src.match(/sun\.shadow\.normalBias = ([\d.]+);/)[1]);

test('no sunlit skin shades itself (stripes), at any height of the sun, with the shadow map of a phone', () => {
  assert.equal(normalBias, 0.03, 'the shadow on the ground is as it was');
  for (const [id, build, e] of SKINS) {
    const R = skinRig(build); R.root.updateMatrixWorld(true);
    const cast = tris(R, (m) => m.castShadow), recv = tris(R, (m) => m.receiveShadow && m.castShadow);
    const area = recv.map(({ p: [a, b, c] }) => V(...b).sub(V(...a)).cross(V(...c).sub(V(...a))).length()), step = area.reduce((a, b) => a + b, 0) / 15000;
    for (const [az, el] of [[95, 2], [20, 8], [250, 15], [140, 32], [300, 60], [200, 85]]) {
      const map = mapper(e, az, el, normalBias); map.draw(cast); for (const t of recv) t.s = null;
      let acc = 0, sum = 0, own = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      recv.forEach((t, k) => { for (acc += area[k]; acc > step; acc -= step) {
        let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const n = [0, 1, 2].map((q) => t.n[0][q] * (1 - u - v) + t.n[1][q] * u + t.n[2][q] * v), d = ((n[0] * map.L[0] + n[1] * map.L[1] + n[2] * map.L[2]) / Math.hypot(...n)) * (t.side === THREE.BackSide ? -1 : 1);
        if (d > 0) { sum += d; own += d * map.look(t, u, v)[1]; }
      } });
      assert.ok(sum > 1000 && own / sum < 0.003, `${id}, sun ${el} deg: ${((100 * own) / sum).toFixed(2)} % of the sunlit skin shades itself`);
    }
  }
});

test('the wing shades the cabin of the Cessna, the fuselage the wing of the A320, the fin the tailplane; the tops stay in the sun', () => {
  const spot = (build, e, az, el, from) => {   // the light on the skin where a ray from outside meets it
    const R = skinRig(build); R.root.updateMatrixWorld(true); const map = mapper(e, az, el, normalBias); map.draw(tris(R, (m) => m.castShadow));
    return from.map(([o, d]) => {
      const list = []; R.ext.traverse((m) => { if (m.isMesh && m.visible && !mats(m)[0].transparent && !mats(m)[0].isMeshBasicMaterial) list.push(m); });
      const h = new THREE.Raycaster(V(...o), V(...d).normalize()).intersectObjects(list, false)[0], n = h.face.normal.clone().transformDirection(h.object.matrixWorld).toArray(), p = h.point.toArray();
      assert.ok(n[0] * map.L[0] + n[1] * map.L[1] + n[2] * map.L[2] > 0.05, `the skin at (${p.map((q) => q.toFixed(2))}) is turned away from the sun`);
      return h.object.receiveShadow ? map.look({ id: h.object.id, side: 0, p: [p, p, p], n: [n, n, n] }, 0, 0)[0] : 1;
    });
  };
  // the sun on the right at 50 degrees: the door under the wing, the tail boom behind it, the top of the wing
  assert.deepEqual(spot('buildCessna', 14, 90, 50, [[[3, 0.2, -0.2], [-1, 0, 0]], [[3, 0.15, 3], [-1, 0, 0]], [[2, 5, -0.7], [0, -1, 0]]]), [0, 1, 1]);
  // a low sun on the right: the left wing lies behind the fuselage, the left tailplane behind the fin; the right ones do not
  assert.deepEqual(spot('buildAirliner', 26.85, 90, 20, [[[-4, 9, 0], [0, -1, 0]], [[-2, 9, 16.6], [0, -1, 0]], [[4, 9, 0], [0, -1, 0]], [[2, 9, 16.6], [0, -1, 0]]]), [0, 0, 1, 1]);
});

// The cabins were painted 0x24272b and lit by the hemisphere alone, and what the neutral tone mapping leaves of a radiance below
// 0.01 is black: the pillars, the panel and all below it came out at 0 to 12 of 255 by day
const LIGHTS = {   // hemisphere (colour, strength), key light (colour, strength), exposure, night: rows of TKC; the overcast as updateWeather makes it
  day: [0xa9c8ec, 0.8, 0xfff1dd, 3.2, 0.9, 0], overcast: [0xdde0e3, 1.03, 0xfff1dd, 0.48, 0.9, 0], night: [0x3c4a6c, 0.12, 0xff7a3a, 0, 1.6, 1],
};
const CABINS = [['buildCessna', 'c172'], ['buildVirus', 'virus'], ['buildVirus', 'velis', true], ['buildGlider', 'glider'], ['buildPC9', 'pc9'], ['buildAirliner', 'a320']];
const cabinSim = (build, light) => {
  const [hc, hi, sc, si, expo, night] = LIGHTS[light];
  return load([...KIT, build, 'cabinLight', 'panelDim', ...(build === 'buildAirliner' ? ['tubeGeo', 'prof', 'sampleSt', 'nacGeo', 'finSlab'] : [])], {
    ...kit(), hemi: { color: new THREE.Color(hc), groundColor: new THREE.Color(0x4a5236), intensity: hi }, sun: { color: new THREE.Color(sc), intensity: si },
    renderer: { toneMappingExposure: expo }, TOD: { night },
  });
};
// a colour on screen, 0 to 255: three's neutral tone mapping below its compression (its offset goes by night, see TM_AT), then sRGB
const onScreen = (c, expo) => {
  const e = c.map((v) => v * expo), x = Math.min(...e), o = (x < 0.08 ? x - 6.25 * x * x : 0.04) * (1 - Math.min(Math.max((expo - 1) / 0.6, 0), 1));
  return e.map((v) => 255 * Math.min(1, new THREE.Color(v - o, 0, 0).convertLinearToSRGB().r));
};
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('the cabins are not black by day, in the sun or under an overcast, and dark at night', () => {
  const nm = new THREE.Matrix3(), n = V(0, 0, 0);
  for (const [build, id, el] of CABINS) for (const light in LIGHTS) {
    const sim = cabinSim(build, light), R = sim[build](el), { hemi, renderer: { toneMappingExposure: expo } } = sim;
    sim.cabinLight(); R.root.updateMatrixWorld(true);
    let seen = 0;
    R.cockpit.traverse((m) => {
      if (!m.isMesh || m.material.isMeshBasicMaterial) return;
      const a = m.geometry.attributes, q = m.material;
      assert.equal(q.emissive, sim.CABF, `${id}: a part of the cabin without the light of the cabin (${q.color.getHexString()})`);
      for (let i = 0; i < a.position.count; i++) {
        // the side away from the sun: the sky, the ground and the light in the cabin, at every corner
        n.fromBufferAttribute(a.normal, i).applyMatrix3(nm.getNormalMatrix(m.matrixWorld)).normalize(); if (q.side === THREE.BackSide) n.negate();
        const w = 0.5 * n.y + 0.5, ao = a.color ? a.color.getX(i) : 1;
        const c = ['r', 'g', 'b'].map((k) => q.color[k] * ao * (((hemi.groundColor[k] * (1 - w) + hemi.color[k] * w) * hemi.intensity) / Math.PI + q.emissive[k]));
        const l = luma(onScreen(c, expo)); seen++;
        if (light === 'night') assert.ok(l < 20, `${id}, night: ${q.color.getHexString()} shows at ${l.toFixed(0)} of 255`);
        // the foot of the tub and the control grips may be darker than the rest
        else assert.ok(l > (ao < 1 || q === sim.CAB.knob ? 12 : 25), `${id}, ${light}: ${q.color.getHexString()} shows at ${l.toFixed(0)} of 255`);
      }
    });
    assert.ok(seen > 100, id);
  }
  // the paints: the glare shield the darkest, so that it does not mirror in the windscreen, then the panel, then the trim
  const { CAB } = cabinSim('buildCessna', 'day'), l = (m) => luma(m.color.toArray());
  assert.ok(l(CAB.shield) < 0.6 * l(CAB.panel) && l(CAB.shield) < 0.7 * l(CAB.blue) && l(CAB.panel) < 0.6 * l(CAB.trim));
});

test("the cabin's light is multiplied by the paint in three's own Lambert shader", () => {
  const sh = { fragmentShader: THREE.ShaderLib.lambert.fragmentShader }, at = (t) => sh.fragmentShader.indexOf(t);
  load(['cabSh'], {}).cabSh(sh);
  const k = at('totalEmissiveRadiance *= diffuseColor.rgb;');
  assert.ok(at('totalEmissiveRadiance = emissive;') > 0 && k > at('totalEmissiveRadiance = emissive;'), 'after the emissive colour is set');
  assert.ok(k > at('#include <color_fragment>') && k < at('#include <lights_fragment_begin>'), "after the corners' colours, before the lights");
});

test('the instruments keep the level of the day at every exposure and are dimmed at night', () => {
  const { panelDim } = load(['panelDim'], {});
  assert.equal(panelDim(0.9, 0), 1);
  assert.ok(Math.abs(panelDim(1.6, 1) - 0.28125) < 1e-9);
  for (const [e, n] of [[0.8, 0], [0.94, 0.2], [1.12, 0.6], [1.3, 0.95], [1.6, 1]]) assert.ok(panelDim(e, n) <= 1 && panelDim(e, n) * e <= 0.9 + 1e-9, `exposure ${e}`);
  // on the panels of all aircraft: the displays that fill it and the round dials
  const sim = cabinSim('buildCessna', 'night'); sim.cabinLight();
  for (const m of [sim.panelM, sim.dialM]) assert.ok(Math.abs(m.color.r - 0.28125) < 1e-9 && m.map === sim.panelTex);
  assert.ok(!sim.panelTex.generateMipmaps && sim.panelTex.minFilter === THREE.LinearFilter, 'a panel without mipmaps');
});

test('between the round dials the panel canvas is clear, so that the lit panel behind it shows', () => {
  for (const id of ['c172', 'glider']) {
    const calls = [], pg = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => { calls.push([k, ...a]); }), set: (t, k, v) => { t[k] = v; return true; } });
    const sim = load(['drawPanel', 'dial', 'ticks', 'needle', 'label', 'PLANES', 'clamp', 'fmt'], {
      THREE, pg, panelTex: {}, basis() {}, heading: () => 0, conv: 0, _r: V(1, 0, 0), _u: V(0, 1, 0), _f: V(0, 0, -1), AC: null, S: { ias: 40, pos: V(0, 500, 0), vel: V(0, 0, -40), ball: 0, te: 0, rpm: 2300, thr: 0.6 },
      buildCessna() {}, buildVirus() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    });
    sim.AC = sim.PLANES.find((p) => p.id === id); sim.drawPanel();
    assert.deepEqual(calls[0], ['clearRect', 0, 0, 1024, 300], id);
    assert.ok(!calls.some(([k, , , w, h]) => k === 'fillRect' && w >= 1024 && h >= 300), `${id}: the whole canvas painted over`);
    assert.equal(sim.panelTex.needsUpdate, true);
  }
  const sim = cabinSim('buildCessna', 'day'), R = sim.buildCessna(), face = R.cockpit.children.find((m) => m.material.map === sim.panelTex);
  assert.ok(face.material.transparent, 'the clear parts of the canvas are see-through');
});

// D4: on motorways and expressways the lorry range (r < 0.17) hid the bus range (r < 0.025), so no bus was ever made there
test('buses run on motorways and expressways too, where lorries stay at about one vehicle in six', () => {
  const sim = load(['carMake', 'lrnd', 'rng', 'CARC', 'TRKC', 'BUSC', 'LC'], { THREE });
  const share = (cl) => {
    const n = { car: 0, truck: 0, bus: 0 }, N = 20000;
    for (let i = 0; i < N; i++) n[sim.carMake({ cl, ow: 0, L: 1000 }, 0, 1).kind]++;
    return { truck: n.truck / N, bus: n.bus / N };
  };
  for (const cl of [0, 1, 2, 3, 4, 15]) {
    const s = share(cl);
    assert.ok(s.bus > 0.02 && s.bus < 0.03, `road class ${cl}: ${(s.bus * 100).toFixed(2)} % buses`);
    if (cl <= 1) assert.ok(s.truck > 0.15 && s.truck < 0.19, `road class ${cl}: ${(s.truck * 100).toFixed(2)} % lorries`);
    else assert.equal(s.truck, 0, `road class ${cl}: lorries only on motorways and expressways`);
  }
});

// D1: with the traffic off, the meshes were hidden only when cars, trains, lights or obstacles were left; ships seen by day
// from afar stayed on screen, frozen, when the traffic was switched off
const lifeSim = (settings) => {
  const sim = load(['lifeUpdate2', 'lifeFlush', 'updateShips', 'updateCars', 'updateTrains', 'lPut', 'shipBox', 'lLight', 'pingPong', 'MODELS',
    '_q', 'V', 'WH', 'LLN', 'llPts', 'llN', 'lifeOb', 'cars', 'trains', 'FER', 'ANCH', 'PLET', 'SHIP_R', '_so', 'lAtXZ', 'BCELL', 'lJob', 'sstep', 'clamp'], {
    THREE, settings, TOD: { night: 0 }, S: { pos: V(0, 300, 0) }, ...quality(false), glowMat: new THREE.PointsMaterial(),
    turb: { wind: V(0, 0, 0) }, bCell: () => [], state: 'fly', LIM: {},
  });
  // the instanced meshes, one per model, as the block makes them
  for (const k in sim.MODELS) {
    const n = sim.MODELS[k][0], m = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), n);
    m.count = 0; m.visible = false; m.setColorAt(0, sim.WH);
    sim.LIM[k] = { m, n, i: 0 };
  }
  return sim;
};
const shown = (sim) => Object.entries(sim.LIM).filter(([, M]) => M.m.visible || M.m.count).map(([k, M]) => `${k}:${M.m.count}`);

// D1
test('switching the ground and water traffic off hides the ships drawn before, also high up by day', () => {
  const settings = { life: true }, sim = lifeSim(settings);
  sim.ANCH.push({ x: 3000, z: 0, kind: 'cargoA', sw: 0, dh: 0 });   // a ship at anchor 3 km away
  const cp = V(0, 11000, 0);
  sim.lifeUpdate2(0.016, cp, 11000);
  assert.deepEqual(shown(sim), ['cargoA:1']);
  settings.life = false;
  sim.lifeUpdate2(0.016, cp, 11000); sim.lifeUpdate2(0.016, cp, 11000);
  assert.deepEqual(shown(sim), []);
});

// D3: the water level of a route was taken at its midpoint only, so a lake or river route with a dry midpoint sailed at sea
// level, under the ground; a route that never touches water on the grid (the canals of Venice) stays at sea level
test('a ferry route with a dry midpoint takes the level of the water along it, and the sea when there is none', () => {
  // four straight routes along x (the first point, then the step to the second)
  const LAD = { f: [[0, 0, 1000, 0], [10000, 0, 3000, 0], [20000, 0, 600, 0], [30000, 0, 5000, 0]], a: [] };
  const surface = (x) => {
    if (x < 5000) return Math.abs(x - 500) < 30 ? { h: 91.5, water: false } : { h: 92, water: true };   // a lake at 92 m, a sandbank in the middle
    if (x < 15000) return x > 11545 && x < 11580 ? { h: 287, water: true } : { h: 288 + Math.abs(x - 11562) / 300, water: false };   // a river on the grid for 35 m only
    if (x < 25000) return { h: 4, water: false };   // a canal through a town, too narrow for the grid
    return Math.abs(x - 32500) < 40 ? { h: -0.2, water: false } : { h: 0, water: true };   // the sea, a sandbank in the middle
  };
  const sim = load(['lEdge', 'lAtXZ', '_hz', 'clamp', 'strSeed'], { LAD, surface, LMG: [] });
  const FER = runBetween('FER', 'ANCH', sim, 'FER');
  assert.deepEqual(FER.map((F) => [Math.round(F.e.L), F.kind, F.wl]), [[1000, 'bus2', 92], [3000, 'bus2', 287], [600, 'bus2', 0], [5000, 'ferry', 0]]);
});

// Every vehicle at night was one white and one red point, both seen from all sides: pink pairs, no white and red streams, and no
// light on the road. Lamps now shine the way they point, and the dipped beam lies on the asphalt ahead when seen from above
test('at night cars and trains are white from ahead and red from behind, and from above they light the road', () => {
  const lights = (kind, cam) => {
    const sim = load(['updateCars', 'updateTrains', 'lLight', 'llN', 'LLN', 'llPts', 'llPos', 'llCol', 'llGp', 'cars', 'trains', 'lEdge', 'lAtXZ', 'lAt', '_hz', '_lo', '_ta', '_tb', 'trainAt', 'cand', 'carSpeed', 'CAR_V', 'CAR_DEN', 'CAR_OFF',
      'CAR_R', 'CAR_MAX', 'TRN_R', 'TRN_MAX', 'CC', 'RC', 'LN', 'nKey', 'endXZ', 'cpx', 'cpz', 'clamp', 'sstep'], {
      THREE, scene: { add() {} }, glowMat: new THREE.PointsMaterial(), ...quality(false), S: { pos: V(0, 1e5, 0) }, lifeOb: [], LIM: {}, lPut() {}, groundH: () => 100, brProf() {}, carNew: () => null, trainNew: () => null, carOut: () => null,
    });
    // one line along +x with one car, or a train of a locomotive and two coaches, near x = 0
    const train = kind === 'train', e = sim.lEdge(1, new Float32Array([-2000, 0, 2000, 0]), train ? 13 : 0, null);
    e.ow = 1; sim.LN.edges.push(e); sim.LN.ver = 1; sim.cpx = cam.x; sim.cpz = cam.z;
    if (train) sim.trains.push({ path: [{ e, dir: 1, sIn: 0, s: 2010 }], v: 0, pass: true, n: 2, carL: 26.6, len: 72.8, over: 0 });
    else sim.cars.push({ e, s: 2000, dir: 1, kind, vf: 1, lane: 1, col: null });
    sim[train ? 'updateTrains' : 'updateCars'](0, cam, true, true);
    return [...Array(sim.llN).keys()].map((k) => ({ p: V(0, 0, 0).fromArray(sim.llPos, k * 3), c: [...sim.llCol.subarray(k * 3, k * 3 + 3)], size: +sim.llGp[k * 4].toFixed(2) }));
  };
  const red = (l) => l.c[1] < 0.3 * l.c[0], head = (l) => !red(l) && (l.size === 2.2 || l.size === 2.6), pool = (l) => l.size === 7;
  for (const kind of ['car', 'truck', 'bus', 'train']) {
    const ahead = lights(kind, V(500, 130, 0)), behind = lights(kind, V(-500, 130, 0)), up = lights(kind, V(0, 600, 0));
    assert.ok(ahead.some((l) => head(l) && l.c[0] > 0.95) && !ahead.some(red), `${kind} from ahead: ${JSON.stringify(ahead)}`);
    assert.ok(behind.some((l) => red(l) && l.c[0] > 0.95) && !behind.some(head), `${kind} from behind: ${JSON.stringify(behind)}`);
    assert.ok(up.filter((l) => head(l) || red(l)).every((l) => l.c[0] < 0.3), `${kind} from above: ${JSON.stringify(up)}`);
    if (kind === 'train') { const r = behind.find(red); assert.ok(r.p.x < -60 && r.p.x > -66, `the tail light at ${r.p.x}`); continue; }
    // the pool: ahead of the nose, over the road, on the line of sight to the asphalt; along the road it does not wash the red out
    const q = up.filter(pool); assert.equal(q.length, 1, kind);
    assert.ok(q[0].c[0] > 0.35 && q[0].p.x > 10 && q[0].p.x < 20 && q[0].p.y > 100 && q[0].p.y < 106, JSON.stringify(q[0]));
    for (const l of [...ahead, ...behind].filter(pool)) assert.ok(l.c[0] < 0.05, `${kind}: a pool of ${l.c[0]} at a glancing angle`);
  }
});

// The pilot's head moves with the load (camHead): from where the eye can get to, up to 2.6 cm up (a push), 4.6 cm down (over 9 g, with
// the shake of the stall) and 2 cm to the side, the way back to its seat is clear and nothing comes nearer than the near plane (8 cm)
test('wherever the load moves the pilot\'s head, it stays inside the cabin of every type', () => {
  const none = () => {}, { PLANES } = load(['PLANES'], { buildCessna: none, buildVirus: none, buildGlider: none, buildPC9: none, buildAirliner: none, buildTyphoon: none, buildGripen: none, buildBlackHawk: none });
  for (const [id, build] of SKINS) {
    const R = skinRig(build), eye = V(...PLANES.find((p) => p.id === id).eye), T = [], v = V(0, 0, 0), c = V(0, 0, 0);
    R.cockpit.visible = true; for (const o of R.hide) o.visible = false; if (R.hideM) for (const m of R.hideM) m.visible = false;
    R.root.updateMatrixWorld(true);
    R.root.traverse((m) => {
      if (!m.isMesh || mats(m).every((q) => !q.visible)) return;
      for (let p = m; p; p = p.parent) if (!p.visible) return;
      const P = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : P.count;
      for (let k = 0; k < n; k += 3) T.push(new THREE.Triangle(...[0, 1, 2].map((q) => v.fromBufferAttribute(P, ix ? ix.getX(k + q) : k + q).applyMatrix4(m.matrixWorld).clone())));
    });
    for (const [x, y] of [[0, 0], [-0.02, -0.046], [0.02, -0.046], [-0.02, 0.026], [0.02, 0.026]]) {
      const e = eye.clone().add(V(x, y, 0)); let d = 9;
      for (const t of T) { t.closestPointToPoint(e, c); const x = c.distanceTo(e); if (x < d) d = x; }   // (not a number for a triangle without an area)
      assert.ok(d > 0.1, id + ', head at ' + x + ', ' + y + ': ' + d.toFixed(3) + ' m to the nearest wall');
    }
  }
});

test('the tyres smoke where the main wheels of the models stand', () => {
  const { PLANES } = load(['PLANES'], { buildCessna() {}, buildVirus() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {} });
  for (const [id, build] of SKINS) {
    const p = PLANES.find((q) => q.id === id); if (id === 'uh60') { assert.equal(p.mw, undefined); continue; }
    const R = skinRig(build), at = []; R.root.updateMatrixWorld(true);
    R.root.traverse((m) => { if (m.geometry?.type === 'CylinderGeometry' && m.material.color?.getHex() === 0x18191b) at.push(new THREE.Vector3().setFromMatrixPosition(m.matrixWorld)); });
    const [x, z] = p.mw, near = at.filter((w) => Math.abs(Math.abs(w.x) - x) < 0.45 && Math.abs(w.z - z) < 0.05);
    assert.ok(near.length >= (x ? 2 : 1), `${id}: the wheels stand at ${at.map((w) => `${w.x.toFixed(2)}/${w.z.toFixed(2)}`).join(', ')}, smoke at ${x}/${z}`);
  }
});

// ------------------------------------------------------------------ glossy paint and glass
// a glossy material's shader, as three hands it to onBeforeCompile
const glossed = (mat) => { const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.phong.vertexShader, fragmentShader: THREE.ShaderLib.phong.fragmentShader }; mat.onBeforeCompile(sh); return sh; };

test("the gloss goes into three's own Phong shader once, with each material's own strength and one program for all of them", () => {
  const { M, gloss } = load([...KIT], kit()), sh = glossed(M.white), fs = sh.fragmentShader, n = (t) => fs.split(t).length - 1;
  assert.deepEqual([n('hzSky('), n('#include <opaque_fragment>'), n('uniform vec2 uGloss;'), n('#include <common>')], [1, 1, 1, 1]);
  // after the light has been summed and before it is written out; the names it takes from three are there by then
  const at = (t) => { assert.ok(fs.includes(t), t); return fs.indexOf(t); };
  assert.ok(at('#include <lights_fragment_begin>') < at('vec3 outgoingLight =') && at('vec3 outgoingLight =') < at('hzSky(') && at('hzSky(') < at('#include <opaque_fragment>') && at('uniform vec2 uGloss;') < at('void main()'));
  const C = THREE.ShaderChunk;
  assert.ok(/vec3 geometryNormal = normal;/.test(C.lights_fragment_begin) && /vec3 geometryViewDir =/.test(C.lights_fragment_begin) && /vec3 inverseTransformDirection\(/.test(C.common) && /struct HemisphereLight \{[^}]*vec3 groundColor;/.test(C.lights_pars_begin));
  assert.equal((fs.match(/#if/g) || []).length, (fs.match(/#endif/g) || []).length);
  const own = gloss(new THREE.MeshPhongMaterial(), 0.03, 0.5);
  assert.deepEqual(glossed(own).uniforms.uGloss.value.toArray(), [0.03, 0.5]); assert.deepEqual(sh.uniforms.uGloss.value.toArray(), [0.04, 1]);
  assert.equal(glossed(M.white).uniforms.uGloss, sh.uniforms.uGloss); assert.notEqual(glossed(M.blue).uniforms.uGloss, sh.uniforms.uGloss);
  assert.equal(own.customProgramCacheKey(), M.white.customProgramCacheKey()); assert.notEqual(own.customProgramCacheKey(), new THREE.MeshPhongMaterial().customProgramCacheKey());
});

test('a clear coat mirrors 4 % of the sky seen straight on and all of it at a grazing look, matt paint half as much, glass more and never over the whole', () => {
  const { GLOSS } = load(['GLOSS']), line = /float gF = (.*);/.exec(GLOSS)[1];
  assert.match(GLOSS, /float gX = 1\.0 - saturate\(dot\(geometryNormal, geometryViewDir\)\), gX2 = gX \* gX;/);
  const F = (nv, x, y) => new Function('uGloss', 'gX', 'gX2', 'min', `return ${line};`)({ x, y }, 1 - nv, (1 - nv) ** 2, Math.min);
  assert.ok(Math.abs(F(1, 0.04, 1) - 0.04) < 1e-12 && Math.abs(F(0, 0.04, 1) - 1) < 1e-12);
  assert.ok(F(0.2, 0.04, 1) > 0.3 && F(0.2, 0.04, 1) < 0.4); assert.ok(F(0.7, 0.04, 1) < 0.05);
  assert.ok(Math.abs(F(0, 0.03, 0.5) - 0.5) < 1e-12 && F(1, 0.08, 1.4) > 0.1 && F(0, 0.08, 1.4) === 1);
});

test('the paint and the windows of the light aircraft and the airliner are glossy, the fighters\' greys faintly; tyres, cabins and the Black Hawk are not', () => {
  const g = (k) => /uGloss/.test(k.onBeforeCompile.toString());
  for (const [id, build] of SKINS) {
    const R = skinRig(build), seen = new Map();
    R.ext.traverse((m) => { if (m.isMesh) for (const k of mats(m)) seen.set(k, (seen.get(k) || 0) + 1); });
    const shiny = [...seen.keys()].filter(g), f = shiny.map((k) => glossed(k).uniforms.uGloss.value.toArray());
    R.cockpit.traverse((m) => { if (m.isMesh) for (const k of mats(m)) assert.ok(!g(k), `${id}: gloss in the cabin`); });
    for (const k of seen.keys()) if (k.color?.getHex() === 0x18191b) assert.ok(!g(k), `${id}: glossy tyres`);
    if (id === 'uh60') { assert.equal(shiny.length, 0); continue; }
    if (id === 'ef' || id === 'gr') { assert.ok(shiny.length >= 3 && f.every(([, k]) => k === 0.5), `${id}: ${f}`); continue; }
    assert.ok(shiny.length >= 3 && f.some(([a]) => a === 0.08) && f.some(([a, k]) => a === 0.04 && k === 1), `${id}: ${f}`);
    for (const k of shiny) assert.ok(k.isMeshPhongMaterial && k.shininess >= 60 && !k.transparent);
  }
});

// The live ships (AIS) are gone with their service; the game's own ships shared lPut, shipBox, lLight and the models with them.
// Their models, places and boxes must be as they were: a ferry on its route, a cargo ship at anchor head to wind, a sailing boat
test('the ferries, the ships at anchor and the boats sail on without the live ships', () => {
  const settings = { life: true }, sim = lifeSim(settings), cp = V(0, 300, 0);
  assert.deepEqual(Object.keys(sim.LIM).slice(6), ['ferry', 'bus2', 'cargoA', 'cargoB', 'cargoC', 'boat', 'sail', 'row', 'pletna']);
  const { lEdge } = load(['lEdge'], {});
  sim.FER.push({ e: lEdge(0, new Float32Array([-2000, 100, 2000, 100]), 99, null), wl: 0, kind: 'ferry', v: 6.5, ph: 0.22, dwell: 120, x0: -2000, x1: 2000, z0: 100, z1: 100 });
  sim.ANCH.push({ x: 200, z: 0, kind: 'cargoB', sw: 0, dh: 0 });
  sim.bCell = (i, j) => (i === 0 && j === 0 ? [{ ax: 100, az: 200, bx: 100, bz: 900, len: 700, kind: 'sail', wl: 0, v: 3, ph: 0, col: null }] : []);
  sim.lClock = 0; sim.lifeUpdate2(0.016, cp, 4000);   // too high above the ground for cars and trains
  assert.deepEqual(shown(sim), ['ferry:1', 'cargoB:1', 'sail:1']);
  assert.deepEqual(sim.lifeOb.map((o) => [o.msg, o.hl, o.hw, o.y0, o.y1]), [['Zadel si trajekt.', 40, 8.5, -2, 17.5], ['Zadel si tovorno ladjo.', 95, 15, -2, 35], ['Zadel si čoln.', 5, 1.7, -1, 14.5]]);
  assert.equal(sim.llN, 0, 'no lights by day');
  for (const [k, n] of [['position', 3], ['color', 3], ['gp', 4]]) sim.llPts.geometry.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n), n));
  sim.TOD = { night: 1 }; sim.lifeUpdate2(0.016, cp, 4000);
  assert.equal(sim.llN, 3 + 12 + 2 + 6 + 1, 'lights of the ferry, the ship at anchor and the boat');
  settings.life = false; sim.lifeUpdate2(0.016, cp, 4000);
  assert.deepEqual([shown(sim), sim.lifeOb.length, sim.llPts.visible], [[], 0, false], 'all of it off with the switch, at night too');
});
