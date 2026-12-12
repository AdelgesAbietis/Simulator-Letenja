// Regression tests for the aircraft models and their lights (glider, A320) and for the traffic on the ground and on the water.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allBlocks, index, load, three } from './harness.mjs';

const THREE = await three();
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// a 2D canvas that draws nothing, for the registrations, the panel and the A320's windows
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
const document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
// what the aircraft models are built with
const KIT = ['newRig', 'hexa', 'P', 'sec', 'panel', 'LM', 'M', 'box', 'rod', 'wheel', 'pant', 'lightM', 'panelCv', 'panelTex', 'addReg', 'addPanel', 'addLights', 'addProp', 'YUP', 'V3'];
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
// from afar stayed on screen, frozen, when the traffic was switched off or the live ships went away
const lifeSim = (settings, AIS) => {
  const sim = load(['lifeUpdate2', 'lifeFlush', 'updateShips', 'updateCars', 'updateTrains', 'aisRender', 'lPut', 'lPutS', 'shipBox', 'lLight', 'pingPong', 'MODELS',
    '_q', 'V', 'WH', 'LLN', 'llPts', 'llN', 'lifeOb', 'cars', 'trains', 'FER', 'ANCH', 'PLET', 'SHIP_R', '_so', 'BCELL', 'lJob'], {
    THREE, settings, AIS, aisOn: () => !!settings.ships, TOD: { night: 0 }, S: { pos: V(0, 300, 0) }, isTouch: false, glowMat: new THREE.PointsMaterial(),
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
  const settings = { life: true, ships: false }, sim = lifeSim(settings, { ships: new Map(), nearN: 0, last: 0 });
  sim.ANCH.push({ x: 3000, z: 0, kind: 'cargoA', sw: 0, dh: 0 });   // a ship at anchor 3 km away
  const cp = V(0, 11000, 0);
  sim.lifeUpdate2(0.016, cp, 11000);
  assert.deepEqual(shown(sim), ['cargoA:1']);
  settings.life = false;
  sim.lifeUpdate2(0.016, cp, 11000); sim.lifeUpdate2(0.016, cp, 11000);
  assert.deepEqual(shown(sim), []);
});

// D1
test('with the traffic off, the live ships go from the screen when they go away', () => {
  const ship = { has: true, K: { k: 'tanker', L: 180, B: 32, H: 33, sx: 1, sy: 1, sz: 1 }, dx: 5000, dz: 0, dh: 0, sp: 0 };
  const settings = { life: false, ships: true }, AIS = { ships: new Map([[1, ship]]), nearN: 1, last: 0 }, sim = lifeSim(settings, AIS);
  const cp = V(0, 300, 0);
  sim.lifeUpdate2(0.016, cp, 300);
  assert.deepEqual(shown(sim), ['tanker:1']);
  AIS.ships.clear();   // all timed out, or 'Ladje v živo' switched off (aisClear)
  sim.lifeUpdate2(0.016, cp, 300); sim.lifeUpdate2(0.016, cp, 300);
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
