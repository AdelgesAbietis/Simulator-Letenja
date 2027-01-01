// Rendering: the aircraft's shadow (its depth range and bias), the pose that is drawn between two physics steps, the
// shadows that mountains cast (the sweep, its texture, its part of the shader and its updates), the sun's disc and the
// water (sea state, glitter, the terrain shader's water block), the overcast, the moon's light and the fog round them,
// and the governor of the pixel ratio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, quality, three } from './harness.mjs';

const THREE = await three();
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rad = (deg) => (deg * Math.PI) / 180;
// the light's direction for a sun at azimuth az and elevation el (degrees), as main() builds sunDir
const light = (az, el) => V(Math.sin(rad(az)) * Math.cos(rad(el)), Math.sin(rad(el)), -Math.cos(rad(az)) * Math.cos(rad(el))).normalize();

// ------------------------------------------------------------------ the aircraft's shadow
// updateShadow() with a real three.js light over flat ground at height `gnd`; e is the half size of the shadow box that
// selectPlane() sets (14 m, or 0.75 of the span). Returns the light and at(p): a world point in the shadow map, x and y
// from 0 to 1 across the box and z its depth, 0 at the near plane and 1 at the far plane, which is what three compares
// after adding shadow.bias.
function shadowRig({ e = 14, pos, key, gnd = 0 }) {
  const sun = new THREE.DirectionalLight();
  { const c = sun.shadow.camera; c.left = c.bottom = -e; c.right = c.top = e; c.updateProjectionMatrix(); }
  const sim = load(['shadowReach', 'updateShadow'], { sun, S: { pos }, keyDir: key, groundH: () => gnd });
  sim.updateShadow();
  sun.updateMatrixWorld(true); sun.target.updateMatrixWorld(true); sun.shadow.updateMatrices(sun);
  const at = (p) => p.clone().applyMatrix4(sun.shadow.matrix);
  return { sim, sun, at, range: sun.shadow.camera.far - sun.shadow.camera.near };
}

// The bias used to be -0.0004 of a 8990 m depth range: 3.6 m along the ray, so at the day preset (sun 32 degrees up)
// nothing lower than 1.9 m above the ground threw a shadow on it
test('the shadow bias is a few centimetres along the light ray, on the ground and at height, by day and at dawn', () => {
  for (const e of [14, 26.85]) for (const el of [1.5, 12, 32, 60, 88]) for (const h of [1.25, 4, 30, 300, 2500]) {
    const key = light(245, el), { sun, at, range } = shadowRig({ e, pos: V(41000, 400 + h, -63000), key, gnd: 400 });
    const metres = -sun.shadow.bias * range;
    assert.ok(metres > 0.02 && metres < 0.04, `e ${e}, sun ${el} deg, ${h} m up: the bias is ${metres.toFixed(3)} m along the ray`);
    // one metre along the ray is 1 / range in the depth three compares: the bias really is in that unit
    const a = V(41000, 400 + h, -63000), dz = at(a.clone().addScaledVector(key, -1)).z - at(a).z;
    assert.ok(Math.abs(dz * range - 1) < 1e-6, `one metre down the ray changes the depth by ${dz}, expected ${1 / range}`);
  }
});

test('the ground just under a tyre is in its shadow, the ground between the tyre and the light is not', () => {
  // three's test (shadowmap_pars_fragment): lit when depth(receiver) + bias <= depth(caster); the receiver is first moved
  // normalBias (0.03 m) along its normal, which is straight up for level ground
  for (const el of [12, 32, 60]) {
    const key = light(245, el), pos = V(-18000, 301.25, 22000), { sun, at } = shadowRig({ pos, key, gnd: 300 });
    const shaded = (caster, ground) => at(ground.clone().add(V(0, sun.shadow.normalBias, 0))).z + sun.shadow.bias > at(caster).z;
    // the underside of a tyre 6 cm above the ground, and the ground where the ray through it lands
    const tyre = V(-18000.9, 300.06, 22000.4), under = tyre.clone().addScaledVector(key, -0.06 / key.y);
    assert.ok(shaded(tyre, under), `sun ${el} deg: the ground under a tyre 6 cm up is lit`);
    // the ground up-light of the tyre is nearer the light than the tyre: never in its shadow
    assert.ok(!shaded(tyre, tyre.clone().addScaledVector(key, 0.5).setY(300)), `sun ${el} deg: ground between the light and the tyre is shaded`);
  }
});

test('the shadow box holds the whole aircraft and the place where its shadow lands', () => {
  const inside = (p, what) => assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1 && p.z > 0 && p.z < 1, `${what}: (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(4)}) is outside the shadow box`);
  // [half size of the box, height of the origin on the wheels, highest part above the origin, longest reach from the origin]
  const TYPES = { c172: [14, 1.25, 1.6, 5.6], a320: [26.85, 3.7, 8.1, 19.5], uh60: [14, 1.6, 3.6, 12] };
  for (const [id, [e, gear, top, reach]] of Object.entries(TYPES)) for (const el of [1.5, 5, 32, 60, 89]) for (const h of [0, 2, 40, 800]) {
    const key = light(110, el), pos = V(7000, 250 + gear + h, 9000), { at } = shadowRig({ e, pos, key, gnd: 250 }), tag = `${id}, sun ${el} deg, ${h} m up`;
    // the aircraft itself: its origin, its highest part, and its ends towards and away from the light
    inside(at(pos), `${tag}, origin`);
    inside(at(pos.clone().add(V(0, top, 0))), `${tag}, top`);
    inside(at(pos.clone().addScaledVector(key, reach)), `${tag}, end towards the light`);
    inside(at(pos.clone().addScaledVector(key, -reach)), `${tag}, end away from the light`);
    // where the shadows of the origin and of the highest part fall on level ground, if that is nearer than the 6 km limit
    for (const up of [0, top]) {
      const s = (gear + h + up) / key.y;
      if (s < 5500) inside(at(pos.clone().add(V(0, up, 0)).addScaledVector(key, -s)), `${tag}, shadow of the point ${up} m above the origin, ${s.toFixed(0)} m down the ray`);
    }
  }
});

test('the depth the shadow needs stays finite and short: a light at or below the horizon, an aircraft under the ground', () => {
  const { shadowReach } = load(['shadowReach']);
  for (const sy of [0, -0.05, 1e-9]) for (const agl of [-20, 0, 1, 5000]) {
    const r = shadowReach(14, agl, sy);
    assert.ok(Number.isFinite(r) && r > 0 && r <= 6000, `shadowReach(14, ${agl}, ${sy}) = ${r}`);
  }
  // standing on the wheels in daylight the range is a couple of hundred metres, not kilometres
  assert.ok(shadowReach(14, 1.25, Math.sin(rad(32))) < 200);
  assert.ok(shadowReach(26.85, 3.7, Math.sin(rad(32))) < 250);
});

// ------------------------------------------------------------------ the pose that is drawn
// frame() with the game's own poseAhead(), poseBack() and clock variables. Everything else it calls is a stub; those that
// draw note the pose they were given. step() is the flight's integrator in small: position by the velocity, attitude
// turned by the body rates, as step() and heliAtt() do it. `phys` is the same flight stepped on its own, never drawn.
function loop({ vel = V(3, -1.5, -70), w = V(0, 0, 0), ground = false, isTouch = true } = {}) {
  const S = { pos: V(1200, 500, -3400), vel, q: new THREE.Quaternion(), w, ground, crashed: false };
  const phys = { pos: S.pos.clone(), q: S.q.clone() }, log = { steps: 0, frames: [], dts: [], fail: null, built: 0, pads: 0 };
  const turn = (q, dt) => { const a = S.w.length() * dt; if (a > 1e-9) q.multiply(new THREE.Quaternion().setFromAxisAngle(S.w.clone().normalize(), a)).normalize(); };
  let cur = [];
  const note = (name) => (dt) => { if (log.fail === name) throw new Error(`${name} failed`); cur.push({ name, pos: S.pos.clone(), q: S.q.clone() }); if (name === 'updateWorld') log.dts.push(dt); };
  const sim = load(['frame', 'poseAhead', 'poseBack', '_xp', '_dq', 'V3', 'STEP', 'acc', 'clamp', 'PRG', 'prGovern', 'idleMs'], {
    THREE, S, performance: { now: () => 0 }, settings: { start: null }, window: {}, requestAnimationFrame() {},
    padFrame() { log.pads++; }, ...quality(isTouch), buildOn() { log.built++; }, readKeys() {}, bounds() {}, MIS: { on: null }, misTick() {}, engineRpm() {},
    step(dt) { log.steps++; for (const o of [S, phys]) { o.pos.addScaledVector(S.vel, dt); turn(o.q, dt); } },
    updateAirports() {},
    updateBoom() {}, boom: null, updatePlane: note('updatePlane'), updateShadow: note('updateShadow'), updateCamera: note('updateCamera'), drawHud: note('drawHud'),
    updateTerrain() {}, camera: { position: V(0, 0, 0) }, updateWorld: note('updateWorld'), tshUpdate() {}, updateSea() {}, updateTraffic: note('updateTraffic'),
    updateLights: note('updateLights'), updateFx: note('updateFx'), view: 1, cabinLight: note('cabinLight'), updateHUD: note('updateHUD'), sfx: { update() {} }, scene: {}, pr: 1,
    renderer: { render() { note('render')(); log.frames.push(cur); cur = []; }, getContext: () => ({ finish() {} }), setPixelRatio() {} },
  });
  // the pose the picture of frame i was rendered with
  const drawn = (i = log.frames.length - 1) => log.frames[i].find((c) => c.name === 'render');
  // the flight itself is exactly the stepped one: nothing of the drawn pose is left in it
  const untouched = (what) => { assert.deepEqual(S.pos.toArray(), phys.pos.toArray(), `${what}: the flight's position`); assert.deepEqual(S.q.toArray(), phys.q.toArray(), `${what}: the flight's attitude`); };
  return { sim, S, phys, log, drawn, untouched };
}
// frame times in ms: n frames of `ms` each, each off by up to +-jit of a frame (a fixed pseudo-random sequence)
function times(n, ms, jit = 0) {
  const out = []; let t = 0, r = 12345;
  for (let i = 0; i < n; i++) { r = (Math.imul(r, 1103515245) + 12345) >>> 0; t += ms * (1 + jit * (r / 2147483648 - 1)); out.push(t); }
  return out;
}

// The flight was drawn as it stood after its last whole 1/120 s step: on a 90 Hz screen it moved 1, 1 and 2 steps in
// successive frames (0.75, 0.75 and 1.5 times the right distance), and at 60 Hz a frame a little early or late gave a hitch
test('what is drawn moves by speed x frame time in every frame, at any refresh rate, while the flight keeps its whole steps', () => {
  for (const [what, ts] of [['90 Hz', times(300, 1000 / 90)], ['60 Hz with jitter', times(300, 1000 / 60, 0.02)], ['144 Hz', times(400, 1000 / 144)], ['45 fps, uneven', times(200, 1000 / 45, 0.15)], ['75 Hz', times(300, 1000 / 75)]]) {
    const { sim, S, log, drawn, untouched } = loop(), p0 = S.pos.clone();
    sim.state = 'fly';
    let steps = 0, uneven = 0, worst = 0;
    ts.forEach((t, i) => {
      const before = log.steps;
      sim.frame(t);
      untouched(`${what}, frame ${i}`);
      // the picture is the flight at this frame's own time
      const want = p0.clone().addScaledVector(S.vel, t / 1000), err = drawn(i).pos.distanceTo(want);
      worst = Math.max(worst, err);
      if (i && log.steps - before !== steps) uneven++;
      steps = log.steps - before;
    });
    assert.ok(worst < 1e-8, `${what}: the drawn position is up to ${worst} m from where the flight is at the frame's time`);
    // the test is worth something only if the steps per frame did vary (they do at every rate here)
    assert.ok(uneven > 5, `${what}: the number of steps per frame changed only ${uneven} times`);
    for (let i = 1; i < ts.length; i++) {
      const d = drawn(i).pos.distanceTo(drawn(i - 1).pos), right = (S.vel.length() * (ts[i] - ts[i - 1])) / 1000;
      assert.ok(Math.abs(d - right) < 1e-8, `${what}, frame ${i}: moved ${d} m, the frame's time is worth ${right} m`);
    }
  }
});

test('a steady roll is drawn turning by the same angle every frame', () => {
  const { sim, log, drawn, untouched } = loop({ w: V(0.05, 0, -Math.PI / 2) }), ts = times(240, 1000 / 90), rate = Math.hypot(0.05, Math.PI / 2);
  sim.state = 'fly';
  for (const t of ts) sim.frame(t);
  untouched('rolling');
  for (let i = 1; i < ts.length; i++) {
    const a = drawn(i - 1).q.angleTo(drawn(i).q), right = rate / 90;
    assert.ok(Math.abs(a - right) < 1e-7, `frame ${i}: the picture turned ${a} rad, the frame's time is worth ${right} rad`);
  }
  assert.ok(log.steps > 300);
});

test('the pose carried forward: 90 degrees a second of roll for 1/240 s is 0.375 degrees, and poseBack puts the flight back exactly', () => {
  const S = { pos: V(10.1, 20.2, 30.3), vel: V(40, -5, -60), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 1.1, -0.4, 'YXZ')), w: V(0, 0, -Math.PI / 2), ground: false };
  const sim = load(['poseAhead', 'poseBack', '_xp', '_dq', 'V3'], { THREE, S }), p0 = S.pos.toArray(), q0 = S.q.clone();
  sim.poseAhead(1 / 240);
  assert.ok(Math.abs(THREE.MathUtils.radToDeg(q0.angleTo(S.q)) - 0.375) < 1e-6, `turned ${THREE.MathUtils.radToDeg(q0.angleTo(S.q))} degrees`);
  // about the aircraft's own long axis: the nose still points the same way
  const nose = (q) => V(0, 0, -1).applyQuaternion(q);
  assert.ok(nose(S.q).distanceTo(nose(q0)) < 1e-12);
  assert.ok(S.pos.distanceTo(V(10.1 + 40 / 240, 20.2 - 5 / 240, 30.3 - 60 / 240)) < 1e-12);
  sim.poseBack();
  assert.deepEqual(S.pos.toArray(), p0);
  assert.deepEqual(S.q.toArray(), q0.toArray());
  // on the wheels the ground keeps the height, whatever is left of a vertical speed
  S.ground = true; S.vel.set(30, 0.25, -10); S.w.set(0, 0, 0);
  sim.poseAhead(0.008);
  assert.equal(S.pos.y, 20.2);
  assert.ok(Math.abs(S.pos.x - (10.1 + 0.24)) < 1e-12 && Math.abs(S.pos.z - (30.3 - 0.08)) < 1e-12);
  assert.deepEqual(S.q.toArray(), q0.toArray());
});

test('everything that draws is given the same pose: the aircraft, its shadow, the camera, the HUD and the lights', () => {
  const { sim, log } = loop({ w: V(0.3, -0.2, 1.1) });
  sim.state = 'fly';
  for (const t of times(60, 1000 / 90)) sim.frame(t);
  for (const calls of log.frames) {
    const names = calls.map((c) => c.name), k = (n) => names.indexOf(n);
    for (const n of ['updatePlane', 'updateShadow', 'updateCamera', 'drawHud', 'updateWorld', 'updateTraffic', 'updateLights', 'updateFx', 'cabinLight', 'updateHUD', 'render']) assert.ok(k(n) >= 0, `${n} was not called`);
    // the shadow's light is placed after the aircraft and before the picture is rendered
    assert.ok(k('updatePlane') < k('updateShadow') && k('updateShadow') < k('render'), names.join(' '));
    for (const c of calls) { assert.deepEqual(c.pos.toArray(), calls[0].pos.toArray(), c.name); assert.deepEqual(c.q.toArray(), calls[0].q.toArray(), c.name); }
  }
});

test('paused, the flight stands as it was last drawn; in the menu and after a crash it is drawn as it is', () => {
  const { sim, S, log, drawn, untouched } = loop({ w: V(0, 0.2, 0.6) }), ts = times(40, 1000 / 90);
  sim.state = 'fly';
  for (const t of ts) sim.frame(t);
  const lastFlown = drawn(), steps = log.steps;
  assert.ok(sim.acc > 1e-4 && lastFlown.pos.distanceTo(S.pos) > 1e-3, 'the last frame was drawn ahead of the last step');
  for (const st of ['pause', 'map']) {
    sim.state = st;
    for (let k = 1; k <= 3; k++) sim.frame(ts[ts.length - 1] + k * 11);
    assert.deepEqual(drawn().pos.toArray(), lastFlown.pos.toArray(), `${st}: the picture moved`);
    assert.deepEqual(drawn().q.toArray(), lastFlown.q.toArray(), `${st}: the picture turned`);
    assert.equal(log.steps, steps);
    untouched(st);
  }
  // a pause that began inside the stepping loop leaves more than a step undone: that is not carried forward
  sim.state = 'pause'; sim.acc = 0.03; sim.frame(9000);
  assert.deepEqual(drawn().pos.toArray(), S.pos.toArray());
  sim.acc = 0.004;
  sim.state = 'menu'; sim.frame(9011);
  assert.deepEqual(drawn().pos.toArray(), S.pos.toArray(), 'menu');
  sim.state = 'crash'; S.crashed = true; sim.frame(9022);
  assert.deepEqual(drawn().pos.toArray(), S.pos.toArray(), 'crash');
  // the switch for comparing on screen
  S.crashed = false; sim.state = 'pause'; sim.window.__noEx = true; sim.frame(9033);
  assert.deepEqual(drawn().pos.toArray(), S.pos.toArray(), '__noEx');
  untouched('after all that');
});

test('a part of the drawing that fails does not leave the flight moved', () => {
  const { sim, log, untouched } = loop();
  sim.state = 'fly';
  for (const t of times(10, 1000 / 90)) sim.frame(t);
  for (const name of ['updatePlane', 'updateCamera', 'updateWorld', 'updateLights', 'updateFx', 'render']) {
    log.fail = name;
    assert.throws(() => sim.frame(sim.last + 11), new RegExp(`${name} failed`));
    untouched(`after ${name} failed`);
  }
});

// begin(), resume() and restart() set `last` from performance.now() inside an input handler, which is later than the time
// the next animation frame is called with: that frame ran with a negative time step
test('a frame whose time is before the clock that was last set runs with a time step of zero', () => {
  const { sim, log, untouched } = loop();
  sim.state = 'fly'; sim.acc = 0.004; sim.last = 5000;
  sim.frame(4990);
  assert.equal(log.dts.at(-1), 0);
  assert.equal(sim.acc, 0.004);
  assert.equal(log.steps, 0);
  assert.equal(sim.last, 4990);
  untouched('no step ran');
  // and a long frame is still cut to 50 ms
  sim.frame(4990 + 400);
  assert.equal(log.dts.at(-1), 0.05);
});

// ------------------------------------------------------------------ mountains cast shadows
const sweepSim = () => load(['tsSweep', 'tsPack', 'tsStrength', 'clamp', 'sstep']);
// the horizontal unit vector towards a light at azimuth az (degrees from north, which is -z; east is +x)
const toLight = (az) => [Math.sin(rad(az)), -Math.cos(rad(az))];
// the ceiling of a height field h(i, j) on n x n cells of `cell` metres, for a light at azimuth az and elevation el
function ceiling(n, cell, h, az, el) {
  const H = new Float32Array(n * n), S = new Float32Array(n * n), [lx, lz] = toLight(az);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = h(i, j);
  sweepSim().tsSweep(H, S, n, cell, lx, lz, Math.tan(rad(el)));
  // ground and ceiling at a point in metres from the window's corner (the cell that holds it)
  const at = (A) => (x, z) => A[Math.floor(z / cell) * n + Math.floor(x / cell)];
  return { H, S, lx, lz, ground: at(H), ceil: at(S) };
}
const AZ9 = [0, 45, 90, 135, 180, 225, 270, 315, 30];   // the eight compass points and an oblique one

// Terrain did not shade terrain at all: only the aircraft had a shadow
test('a table mountain on a plain shades the ground behind it as far as its height / tan(elevation), and nothing else', () => {
  const n = 128, cell = 200, mid = (n * cell) / 2, hgt = 600;
  for (const az of AZ9) for (const el of [8, 20]) {
    // a square mesa 6.2 km wide in the middle of the window
    const c = ceiling(n, cell, (i, j) => (Math.abs(i - 63.5) < 15.6 && Math.abs(j - 63.5) < 15.6 ? hgt : 0), az, el), len = hgt / Math.tan(rad(el)), tag = `light from ${az} deg, ${el} deg up`;
    // along the ray through the mesa's middle: where it leaves the mesa on the side away from the light
    const edge = 15.5 * cell / Math.max(Math.abs(c.lx), Math.abs(c.lz)), shaded = (d) => c.ceil(mid - c.lx * (edge + d), mid - c.lz * (edge + d)) > 0;
    for (const d of [300, len / 2, len - 450]) assert.ok(shaded(d), `${tag}: the ground ${d.toFixed(0)} m behind the mesa is lit, its shadow is ${len.toFixed(0)} m long`);
    for (const d of [len + 450, len + 1500]) if (edge + d < mid - 600) assert.ok(!shaded(d), `${tag}: the ground ${d.toFixed(0)} m behind the mesa is in shadow, the shadow is ${len.toFixed(0)} m long`);
    // in front of it (towards the light) and beside it the ground is lit, and so is the mesa's own top
    for (const d of [300, 2000, 5000]) assert.ok(c.ceil(mid + c.lx * (edge + d), mid + c.lz * (edge + d)) < 0, `${tag}: shadow ${d} m in front of the mesa`);
    for (const side of [-1, 1]) assert.ok(c.ceil(mid - c.lz * side * 5200 - c.lx * 200, mid + c.lx * side * 5200 - c.lz * 200) < 0, `${tag}: shadow beside the mesa`);
    assert.ok(c.ceil(mid, mid) < hgt && c.ground(mid, mid) === hgt, `${tag}: the top of the mesa is in shadow`);
  }
});

test('a plain has no shadow, and neither have hills that are less steep than the sun is high', () => {
  for (const az of AZ9) {
    const flat = ceiling(64, 200, () => 300, az, 2);
    assert.ok(flat.S.every((v, k) => v < flat.H[k] - 5), `light from ${az} deg: a plain in shadow`);
    // slopes of up to 9 % under a sun 10 degrees up (tan = 17.6 %)
    const hills = ceiling(64, 200, (i, j) => 500 + 120 * Math.sin(i / 6.5) * Math.cos(j / 5.2), az, 10);
    assert.ok(hills.S.every((v, k) => v < hills.H[k]), `light from ${az} deg: gentle hills in shadow`);
  }
});

test('on rough ground the swept ceiling agrees with a march along the ray from every cell', () => {
  // ridges and peaks of up to 1.4 km on a 200 m grid, like a piece of the Alps
  const n = 96, cell = 200, h = (i, j) => 900 + 520 * Math.sin(i / 7.3 + 1) * Math.cos(j / 9.1) + 300 * Math.sin((i + 2 * j) / 5.7) + 180 * Math.cos((3 * i - j) / 4.3);
  const Hc = (H, x, z) => {   // bilinear between cell centres, the edge cells repeated
    const fx = x / cell - 0.5, fz = z / cell - 0.5, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, c = (v) => Math.min(Math.max(v, 0), n - 1);
    const a = H[c(j) * n + c(i)], b = H[c(j) * n + c(i + 1)], d = H[c(j + 1) * n + c(i)], e = H[c(j + 1) * n + c(i + 1)];
    return a + (b - a) * tx + (d - a) * tz + (a - b - d + e) * tx * tz;
  };
  for (const [az, el] of [[116, 4], [30, 10], [200, 10], [245, 25], [315, 6]]) {
    const c = ceiling(n, cell, h, az, el), tan = Math.tan(rad(el));
    let differ = 0, cells = 0, shaded = 0;
    for (let j = 10; j < n - 10; j++) for (let i = 10; i < n - 10; i++) {
      const x = (i + 0.5) * cell, z = (j + 0.5) * cell;
      let top = -1e4;
      for (let d = 50; ; d += 50) { const px = x + c.lx * d, pz = z + c.lz * d; if (px < 0 || pz < 0 || px > n * cell || pz > n * cell) break; top = Math.max(top, Hc(c.H, px, pz) - d * tan); }
      const k = j * n + i;
      cells++; if (c.H[k] < top) shaded++; if ((c.H[k] < top) !== (c.H[k] < c.S[k])) differ++;
    }
    assert.ok(shaded / cells > 0.05, `light from ${az} deg, ${el} deg up: only ${((100 * shaded) / cells).toFixed(1)} % of the ground is in shadow`);
    assert.ok(differ / cells < 0.04, `light from ${az} deg, ${el} deg up: ${((100 * differ) / cells).toFixed(1)} % of the cells differ from the march (${((100 * shaded) / cells).toFixed(0)} % are in shadow)`);
  }
});

test('the sweep can be done a few lines at a time', () => {
  const n = 64, h = (i, j) => 400 + 300 * Math.sin(i / 3.1) * Math.cos(j / 4.4), sim = sweepSim();
  for (const az of [20, 110, 200, 290]) {
    const whole = ceiling(n, 200, h, az, 7), S = new Float32Array(n * n).fill(123);
    for (let a = 0; a < n; a += 5) sim.tsSweep(whole.H, S, n, 200, whole.lx, whole.lz, Math.tan(rad(7)), a, Math.min(a + 5, n));
    assert.deepEqual(S, whole.S);
  }
});

// The statements of main() that set up the shared uniforms and patch three's shader chunks (from after HZ_GLSL up to the
// first fetch), run on copies of three's chunk and shader tables so that nothing leaks into other tests. Returns the copies
// and the cloud-shadow and terrain-shadow objects.
function shaderSetup(isTouch = false) {
  const { src, main } = index(), sim = load(['HZ', 'HZU', 'HZ_GLSL'], {});
  const T = { ...THREE, ShaderChunk: { ...THREE.ShaderChunk }, UniformsLib: { ...THREE.UniformsLib, fog: { ...THREE.UniformsLib.fog } },
    ShaderLib: Object.fromEntries(Object.entries(THREE.ShaderLib).map(([k, v]) => [k, { ...v, uniforms: { ...v.uniforms } }])) };
  const code = src.slice(main.byName.get('HZ_GLSL').to, main.byName.get('D').from);
  const out = new Function('THREE', 'HZ', 'HZU', 'HZ_GLSL', 'q3', 'setLoad', `${code}\nreturn { CSH, TSH };`)(T, sim.HZ, sim.HZU, sim.HZ_GLSL, quality(isTouch).q3, () => {});
  // the patch stands in front of three's own lights_fragment_begin; `lights` is what follows it
  const begin = T.ShaderChunk.lights_fragment_begin, cut = begin.indexOf(THREE.ShaderChunk.lights_fragment_begin.slice(0, 80));
  return { T, HZU: sim.HZU, ...out, patch: begin.slice(0, cut), lights: begin.slice(cut) };
}
const smoothstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

// GLSL cannot run in node: the text of the patch is checked, and its two arithmetic lines are evaluated as JavaScript
test('the shadow term of every lit material: the cloud shadows as they were, the terrain shadows after them, one scaling of the sun\'s light alone', () => {
  const { T, HZU, CSH, TSH, patch, lights } = shaderSetup();
  const count = (re) => (patch.match(re) || []).length;
  // the cloud term is untouched, the terrain term follows it
  assert.ok(patch.includes('float csSh = 1.0;'));
  assert.ok(patch.includes('vec2 q = (csW.xz + hzSun.xz / hzSun.y * (csP.w - csW.y) - csP.xy) * csP.z;'));
  assert.ok(patch.includes('csSh = 1.0 - texture2D(csT, q).r * csQ.x * smoothstep(0.03, 0.12, hzSun.y);'));
  assert.ok(patch.indexOf('texture2D(tsT') > patch.indexOf('texture2D(csT'));
  // The product of both dims the directional light (the sun or the moon) as it is read, once, before its own shadow map
  // and before it is summed. It scaled the whole of the direct light at the end: the landing light's beam with it, cut by
  // up to 62 % on the ground in a mountain's shadow at sunrise and sunset
  const at = 'getDirectionalLightInfo( directionalLight, directLight );', orig = THREE.ShaderChunk.lights_fragment_begin;
  assert.equal(orig.split(at).length, 2, 'three.js: the line the patch hangs on is no longer there exactly once');
  // (the spot light's work stands in a guard of its own: tests/r5-frame.test.mjs)
  const plain = lights.replace(/if \( max\( spotLight\.color[^\n]*\{\n\t\t([^]*?RE_Direct\([^;]*;)\n\t\t\}/, '$1');
  assert.equal(plain, orig.replace(at, at + '\n\t\tdirectLight.color *= csSh;'));
  assert.ok(lights.indexOf('directLight.color *= csSh;') < lights.indexOf('getShadow( directionalShadowMap'));
  assert.ok(lights.indexOf('directLight.color *= csSh;') > lights.indexOf('getSpotLightInfo') && lights.indexOf('getSpotLightInfo') > 0, 'the spot lights are summed before it and are not scaled');
  assert.equal((T.ShaderChunk.lights_fragment_begin.match(/\*= csSh;/g) || []).length, 1);
  assert.ok(!/reflectedLight/.test(patch) && !/csSh/.test(T.ShaderChunk.lights_fragment_end));
  assert.equal(T.ShaderChunk.lights_fragment_end, THREE.ShaderChunk.lights_fragment_end);
  // the terrain shadow is read where the square is, by world x and z, and not at all at strength 0
  assert.ok(patch.includes('if (tsP.w > 0.0) {'));
  assert.ok(patch.includes('vec2 tq = (csW.xz - tsP.xy) * tsP.z, tf = abs(tq - 0.5) * 2.0;'));
  assert.ok(patch.includes('vec2 te = texture2D(tsT, tq).rg;'));
  assert.equal(count(/texture2D\(/g), 2, 'one read of the cloud shadows, one of the terrain shadows');
  // well-formed as far as text can tell: brackets pair up, the preprocessor lines too, every statement line ends properly
  for (const [o, c] of ['{}', '()']) assert.equal(patch.split(o).length, patch.split(c).length, `${o} and ${c} do not pair up`);
  assert.equal(count(/^#ifdef /gm), 1); assert.equal(count(/^#endif/gm), 1);
  for (const ln of patch.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))) assert.ok(/[;{}]$/.test(ln), `this line of the patch ends oddly: ${ln}`);
  // every uniform the patch uses is declared with the fog (the patch is inside USE_FOG too) and handed to every shader that has fog
  const pars = T.ShaderChunk.fog_pars_fragment;
  for (const [type, name] of [['sampler2D', 'csT'], ['vec4', 'csP'], ['vec4', 'csQ'], ['sampler2D', 'tsT'], ['vec4', 'tsP'], ['vec3', 'hzSun']]) {
    assert.ok(pars.includes(`uniform ${type} ${name};`), `fog_pars_fragment does not declare ${type} ${name}`);
    assert.ok(new RegExp(`\\b${name}\\b`).test(patch), `${name} is not used`);
  }
  for (const id of patch.match(/\b(?:ts|cs|hz)[A-Z]\w*/g)) assert.ok(new RegExp(`\\b(?:uniform \\w+|float|vec3) ${id}\\b`).test(pars + patch), `${id} is not declared`);
  let fogged = 0;
  for (const [k, sh] of Object.entries(T.ShaderLib)) if (sh.fragmentShader.includes('<fog_fragment>')) { fogged++; for (const u of ['csT', 'csP', 'csQ', 'tsT', 'tsP']) assert.equal(sh.uniforms[u], HZU[u], `ShaderLib.${k} lacks ${u}`); }
  assert.ok(fogged >= 8);
  assert.equal(T.UniformsLib.fog.tsT.value, TSH.t); assert.equal(T.UniformsLib.fog.tsP.value, TSH.p);
  for (const k of ['lambert', 'phong', 'standard']) {
    const f = T.ShaderLib[k].fragmentShader;
    assert.ok(f.includes('<lights_fragment_begin>') && f.indexOf('<fog_pars_fragment>') > 0 && f.indexOf('<fog_pars_fragment>') < f.indexOf('<lights_fragment_begin>'), `${k}: the fog's uniforms must be declared before the lights`);
  }
  // the texture: two bytes a cell, filtered, no mipmaps, and not cloned for each material (see CSH)
  assert.equal(TSH.n, 256); assert.equal(shaderSetup(true).TSH.n, 192);
  assert.equal(TSH.t.format, THREE.RGFormat); assert.equal(TSH.t.type, THREE.UnsignedByteType);
  assert.equal(TSH.t.magFilter, THREE.LinearFilter); assert.equal(TSH.t.minFilter, THREE.LinearFilter); assert.equal(TSH.t.generateMipmaps, false);
  assert.equal(TSH.t.isTexture, false); assert.equal(TSH.t.image.data, TSH.d); assert.equal(TSH.d.length, 256 * 256 * 2);
  assert.equal(TSH.p.w, 0, 'no shadows are read before the first sweep');
  assert.equal(CSH.t.isTexture, false);
});

test('the ceiling survives its two bytes to within 0.07 m, and the shader lights what is above it and darkens what is below', () => {
  const { patch } = shaderSetup(), sim = sweepSim();
  // float tH = <expression of te>; and csSh *= <expression of tsP, tm, tH, csW>;
  const decode = new Function('te', `return ${/float tH = (.*);/.exec(patch)[1]};`);
  const shade = new Function('tsP', 'tm', 'tH', 'csW', 'smoothstep', `return ${/csSh \*= (.*);/.exec(patch)[1]};`);
  const S = Float32Array.from([-1e4, -500, -499.9, -3.3, 0, 0.06, 127.94, 811.5, 2864, 3798.2, 7691.8, 9000]), D = new Uint8Array(S.length * 2);
  sim.tsPack(S, D);
  // the sampler gives each byte as 0..1
  const back = (k) => decode({ r: D[k * 2] / 255, g: D[k * 2 + 1] / 255 });
  S.forEach((v, k) => assert.ok(Math.abs(back(k) - Math.min(Math.max(v, -500), 7691.875)) < 0.07, `${v} m came back as ${back(k)} m`));
  // filtered half way between two cells it is half way between their ceilings, also across a step of the high byte
  sim.tsPack(Float32Array.from([-468.125, -468]), D);
  assert.ok(Math.abs(decode({ r: (D[0] + D[2]) / 510, g: (D[1] + D[3]) / 510 }) + 468.0625) < 1e-6);
  const lit = (y, tH, w = 1, tm = 0) => shade({ w }, tm, tH, { y }, smoothstep);
  assert.equal(lit(1000, 980), 1);            // 20 m above the ceiling: in the sun
  assert.equal(lit(1000, 1020), 0);           // 20 m under it: in shadow
  assert.ok(lit(1000, 1004) > 0.4 && lit(1000, 1004) < 0.6);
  assert.ok(lit(1000, 995) > lit(1000, 1005));
  assert.equal(lit(1000, 1020, 0.5), 0.5);    // at half strength half the light is left
  assert.equal(lit(1000, 1020, 0), 1);
  assert.equal(lit(1000, 1020, 1, 1), 1);     // at the rim of the square there is no shadow, and it comes in gently
  assert.equal(lit(1000, 1020, 1, 0.85), 0);
  assert.ok(lit(1000, 1020, 1, 0.93) > 0.3 && lit(1000, 1020, 1, 0.93) < 0.7);
  // the sea under an untouched first line (no ceiling at all) is lit
  assert.equal(lit(0, back(0)), 1);
});

test('terrain shadows are full for a low sun, fade out above 30 degrees and are off at night', () => {
  const { tsStrength } = sweepSim(), s = (el) => tsStrength(Math.sin(rad(el)));
  for (const el of [-40, -3, 0]) assert.equal(s(el), 0, `sun ${el} deg`);
  for (const el of [1.8, 5, 15, 29.9]) assert.equal(s(el), 1, `sun ${el} deg`);
  assert.ok(s(1.5) > 0.9 && s(0.5) > 0 && s(0.5) < 0.3);     // the dawn preset is 1.5 degrees
  assert.ok(s(32) > 0.8 && s(32) < 1);                         // the day preset
  assert.ok(s(36) < s(32) && s(36) > 0);
  for (const el of [41, 60, 90]) assert.equal(s(el), 0, `sun ${el} deg`);
});

// tshUpdate() with the game's own sweep over a made-up 200 m level of the pyramid (a 40 x 30 km map of ridges), a square of
// 64 cells and a clock that every reading moves on by `tick` ms: with 0.9 ms a slice ends after a few lines
function shadowSim(tick = 0.9) {
  let now = 0;
  const w = 200, h = 150, a = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) a[j * w + i] = 600 + 500 * Math.sin(i / 6.1) * Math.cos(j / 7.7) + 200 * Math.sin((i + j) / 3.3);
  const n = 64, TSH = { n, c: 200, p: { x: 0, y: 0, z: 0, w: 0 }, ok: false, cx: 0, cz: 0, lx: 0, ly: 0, lz: 0, H: new Float32Array(n * n), S: new Float32Array(n * n), d: new Uint8Array(n * n * 2), t: { needsUpdate: false } };
  const sim = load(['tsSweep', 'tsPack', 'tsStrength', 'TS_MS', 'tshJob', 'tshGen', 'tshUpdate', 'clamp', 'sstep'], {
    TSH, HZ: { sun: { x: 0, y: -0.5, z: 0 } }, mips: [null, { w, h, a }], X0: -20000, Z0: -15000, window: {}, performance: { now: () => (now += tick) },
  });
  const sunAt = (az, el) => { const d = light(az, el); Object.assign(sim.HZ.sun, { x: d.x, y: d.y, z: d.z }); };
  // call tshUpdate until no sweep is running (at most `max` frames); the number of frames it took
  const settle = (cp, max = 500) => { let f = 0; do { sim.tshUpdate(cp); f++; } while (sim.tshJob && f < max); return f; };
  return { sim, TSH, map: { w, h, a }, sunAt, settle };
}

test('the terrain shadows are swept a slice a frame and shown in one step; nothing is done at night', () => {
  const { sim, TSH, map, sunAt, settle } = shadowSim(), cp = { x: 1234, y: 900, z: -2345 };
  // night: no sweep, nothing shown
  sunAt(0, -40);
  for (let k = 0; k < 5; k++) sim.tshUpdate(cp);
  assert.equal(sim.tshJob, null); assert.equal(TSH.p.w, 0); assert.equal(TSH.t.needsUpdate, false); assert.ok(TSH.d.every((v) => v === 0));
  // the sun 10 degrees up in the south-east: a sweep starts, and until it is in nothing changes on screen
  sunAt(135, 10);
  sim.tshUpdate(cp);
  assert.ok(sim.tshJob, 'a sweep is under way');
  let frames = 1;
  while (sim.tshJob) {
    assert.equal(TSH.p.w, 0, 'no shadows are shown before the sweep is in'); assert.equal(TSH.t.needsUpdate, false); assert.equal(TSH.p.z, 0);
    sim.tshUpdate(cp); frames++;
    assert.ok(frames < 400);
  }
  assert.ok(frames > 4, `the sweep took ${frames} frames with a clock that allows two readings a slice`);
  assert.equal(TSH.ok, true); assert.equal(TSH.t.needsUpdate, true); assert.equal(TSH.p.w, 1);
  // the square: 64 cells of 200 m with the camera in the middle, on the grid of the 200 m level
  assert.equal(TSH.p.z, 1 / 12800);
  assert.ok(Math.abs(TSH.p.x + 6400 - cp.x) <= 100 && Math.abs(TSH.p.y + 6400 - cp.z) <= 100, `corner (${TSH.p.x}, ${TSH.p.y})`);
  assert.equal((TSH.p.x + 20000) % 200, 0); assert.equal((TSH.p.y + 15000) % 200, 0);
  // texel (i, j) is the cell of the level at that place: the shader's coordinate of its middle is (i + 0.5) / n
  const i0 = (TSH.p.x + 20000) / 200, j0 = (TSH.p.y + 15000) / 200;
  for (const [i, j] of [[0, 0], [63, 0], [17, 40], [63, 63]]) {
    assert.equal(TSH.H[j * 64 + i], map.a[(j0 + j) * map.w + i0 + i]);
    const x = -20000 + (i0 + i + 0.5) * 200;
    assert.ok(Math.abs((x - TSH.p.x) * TSH.p.z - (i + 0.5) / 64) < 1e-12);
  }
  // sliced or not, the result is the same: the bytes are those of one sweep of that square
  const S = new Float32Array(64 * 64), D = new Uint8Array(64 * 64 * 2), [lx, lz] = toLight(135);
  sim.tsSweep(TSH.H, S, 64, 200, lx, lz, Math.tan(rad(10))); sim.tsPack(S, D);
  let worst = 0; for (let k = 0; k < D.length; k += 2) worst = Math.max(worst, Math.abs((TSH.d[k] * 256 + TSH.d[k + 1]) - (D[k] * 256 + D[k + 1])));
  assert.ok(worst <= 1, `the sliced sweep is ${worst / 8} m off a whole one`);
  assert.ok(S.some((v, k) => v > TSH.H[k]) && S.some((v, k) => v < TSH.H[k]), 'some of the square is in shadow and some is not');
  // nothing more to do while the camera and the sun stay
  TSH.t.needsUpdate = false;
  for (let k = 0; k < 10; k++) sim.tshUpdate({ x: cp.x + 100 * k, y: 900, z: cp.z });
  assert.equal(sim.tshJob, null); assert.equal(TSH.t.needsUpdate, false);
  // night again: off at once
  sunAt(135, -5); sim.tshUpdate(cp);
  assert.equal(TSH.p.w, 0); assert.equal(TSH.ok, false);
  // and the switch for comparing on screen
  sunAt(135, 10); settle(cp); assert.equal(TSH.p.w, 1);
  sim.window.__noTs = true; sim.tshUpdate(cp); assert.equal(TSH.p.w, 0);
});

test('the square of terrain shadows follows the camera and the sun', () => {
  const { sim, TSH, sunAt, settle } = shadowSim(), cp = { x: 0, y: 900, z: 0 };
  sunAt(135, 10); settle(cp);
  const x0 = TSH.p.x, y0 = TSH.p.y;
  // 2.9 km from the middle of the square: it stays; 3.2 km: a new one, the old one shown until the new one is in
  sim.tshUpdate({ x: 2900, y: 900, z: -2900 }); assert.equal(sim.tshJob, null);
  const far = { x: 3200, y: 900, z: 450 };
  sim.tshUpdate(far); assert.ok(sim.tshJob);
  while (sim.tshJob) { assert.equal(TSH.p.x, x0); assert.equal(TSH.p.w, 1, 'the old square is shown meanwhile'); sim.tshUpdate(far); }
  assert.equal(TSH.p.x, x0 + 3200); assert.equal(TSH.p.y, y0 + 400); assert.equal(TSH.p.w, 1);
  // the sun moves on by 0.2 degrees: nothing; by 0.3: a new sweep, the old shadows stay on screen meanwhile
  sunAt(135, 10.2); sim.tshUpdate(far); assert.equal(sim.tshJob, null);
  sunAt(135, 10.3); sim.tshUpdate(far); assert.ok(sim.tshJob);
  assert.equal(TSH.p.w, 1);
  settle(far);
  assert.ok(Math.abs(TSH.ly - Math.sin(rad(10.3))) < 1e-9);
  // the time of day is changed: the sun jumps 60 degrees. The old shadows would be wrong, so none are shown until the sweep is in
  sunAt(195, 25); sim.tshUpdate(far);
  assert.ok(sim.tshJob); assert.equal(TSH.p.w, 0);
  settle(far); assert.equal(TSH.p.w, 1);
  // at the edge of the map the square hangs over it: the cells beyond repeat the edge, and every ceiling is a number
  const corner = { x: -20000, y: 900, z: -15000 };
  settle(corner); settle(corner);
  assert.equal(TSH.p.x, -20000 - 6400);
  assert.ok(TSH.S.every((v) => Number.isFinite(v)) && TSH.H.every((v) => Number.isFinite(v)));
  assert.equal(TSH.H[0], TSH.H[31 * 64 + 31]);   // 6.4 km outside the corner: the corner cell itself
});

// ------------------------------------------------------------------ the sun's disc and the sky dome
// the sky dome as main() builds it, with the statements that follow its declaration (draw order, into the scene)
function skyDome() {
  const { src, main } = index(), added = [];
  const sim = load(['sky'], { THREE, HZU: {}, HZ_GLSL: '', sunDir: V(0, 0.5, -0.8) });
  const d = main.byName.get('sky'), next = main.decls.find((x) => x.from >= d.to);
  new Function('sky', 'scene', src.slice(d.to, next.from))(sim.sky, { add: (o) => added.push(o) });
  return { sky: sim.sky, added, fs: sim.sky.material.fragmentShader };
}

// The sun was `sunC * pow(s, 1500.0) * 9.0`: no disc, white for 3 degrees round its centre, and at sunset it faded out
// where it stood. GLSL cannot run in node, so the two scalar lines of the new term are evaluated as JavaScript
test("the sun is a disc of the moon's size with a darker limb inside an aureole, and it sets behind the horizon", () => {
  const { sky, fs } = skyDome();
  assert.ok(!fs.includes('pow(s, 1500.0)'), 'the old blob is still there');
  assert.ok(/uniform vec3 sunP;/.test(fs) && sky.material.uniforms.sunP.value.isVector3);
  // the same radius as the moon's disc, which divides by it
  assert.ok(fs.includes('const float R2 = 0.0095 * 0.0095;') && fs.includes('/ 0.0095;'));
  assert.ok(fs.includes('vec3 dd = d - sunD; dd.y *= 1.0 + sunP.z; float t2 = dot(dd, dd);'));
  const disc = new Function('t2', 'R2', 'y', 'smoothstep', 'sqrt', 'max', `return ${/float disc = (.*);/.exec(fs)[1]};`);
  const gain = new Function('disc', 't2', 'sunP', 'exp', `return ${/c \+= sunC \* sunV \* (\(disc.*\));/.exec(fs)[1]};`);
  const R = 0.0095, R2 = R * R, D = (ang, y = 0.3) => disc(ang * ang, R2, y, smoothstep, Math.sqrt, Math.max);
  assert.equal(D(0), 1);
  assert.ok(D(0.5 * R) > 0.9 && D(0.5 * R) < 1, 'half way out it is a little darker');
  assert.ok(D(0.8 * R) > 0.75 && D(0.8 * R) < D(0.5 * R), 'and darker still towards the limb');
  assert.ok(D(0.93 * R) > 0.15 && D(0.93 * R) < 0.6, 'the limb is a soft edge');
  assert.equal(D(R), 0); assert.equal(D(1.5 * R), 0); assert.equal(D(3 * R), 0);
  // below the horizon there is no disc: the part of it under y = 0 is cut off
  assert.equal(D(0, -0.002), 0); assert.equal(D(0, 0.003), 1); assert.ok(D(0, 0) > 0.2 && D(0, 0) < 0.5);
  // by day (disc gain 16, aureole 4) the disc is far brighter than the sky beside it, and the aureole is gone 6 degrees out
  const day = { x: 16, y: 4 }, B = (ang, p) => gain(D(ang), ang * ang, p, Math.exp);
  assert.ok(B(0, day) > 19 && B(1.1 * R, day) < 4 && B(1.1 * R, day) > 3);
  assert.ok(B(rad(6), day) < 0.002);
  // the old blob was above 1 out to 3.1 degrees; the aureole is above 1 out to 2.5 degrees at most
  assert.ok(B(rad(2.4), day) > 1 && B(rad(2.6), day) < 1);
  // at dawn (see sunLook) the disc still stands out of its aureole: twice as bright as the sky next to its limb
  const dawn = { x: 2.45, y: 1.29 };
  assert.ok(B(0.5 * R, dawn) > 2 * B(1.1 * R, dawn));
});

test('the sun is dim, red-gold and flattened at the horizon, bright and round high up', () => {
  const { sunLook } = load(['sunLook', 'sstep', 'lerp', 'clamp']), at = (el) => sunLook(el, V(0, 0, 0)).toArray();
  assert.deepEqual(at(-5), [2, 1.2, 0.2]); assert.deepEqual(at(0), [2, 1.2, 0.2]);
  assert.deepEqual(at(14), [16, 4, 0]); assert.deepEqual(at(60), [16, 4, 0]);
  // in between everything changes steadily, in small steps; no flattening from 6 degrees up
  let prev = at(-5);
  for (let el = -4.9; el <= 30; el += 0.1) {
    const v = at(el);
    assert.ok(v[0] >= prev[0] && v[1] >= prev[1] && v[2] <= prev[2], `not monotonic at ${el.toFixed(1)} deg`);
    assert.ok(v[0] - prev[0] < 0.25 && v[1] - prev[1] < 0.05 && prev[2] - v[2] < 0.01, `a jump at ${el.toFixed(1)} deg`);
    if (el >= 6) assert.equal(v[2], 0);
    prev = v;
  }
  // todStep hands it to the dome: the dawn preset (sun 1.5 degrees up) and the day preset (32 degrees)
  const C = () => new THREE.Color();
  const sim = load(['todStep', 'TOD', 'TKC', 'TODP', 'todTarget', 'sunLook', 'clamp', 'lerp', 'sstep', 'C3', 'angTo', 'dirOf', 'moonDir', 'V3'], {
    THREE, conv: 0, sunDir: V(0, 0, 0), keyDir: V(0, 0, 0), sun: { color: C() }, TU: { uSpecC: { value: C() }, uLt: { value: 0 }, uKy: { value: 1 } },
    sky: { material: { uniforms: { sunC: { value: C() }, sunP: { value: V(0, 0, 0) } } } }, renderer: {}, NIGHT: { value: 0 }, settings: { tod: 'dawn' }, todOver: null, S: {},
  });
  sim.todStep(0.016);
  const p = sim.sky.material.uniforms.sunP.value, c = sim.sky.material.uniforms.sunC.value;
  assert.ok(Math.abs(sim.TOD.el - 1.5) < 1e-9);
  assert.ok(p.x > 2.2 && p.x < 2.8 && p.y > 1.2 && p.y < 1.4 && p.z > 0.15 && p.z < 0.19, `dawn: ${p.toArray()}`);
  assert.ok(c.r > 0.9 && c.g < 0.4 && c.b < 0.15, `the dawn sun is #${c.getHexString()}`);
  sim.settings.tod = 'day'; sim.TOD.tgt = null; sim.TOD.snap = true; sim.todStep(0.016);
  assert.deepEqual(p.toArray(), [16, 4, 0]);
});

// The dome was drawn first (renderOrder -10), so its shader ran on every pixel, also those the terrain and the cockpit
// then covered
test('the sky dome is drawn after everything else that is opaque, and nothing that must come after it is opaque', () => {
  const { sky, added } = skyDome(), src = index().src;
  assert.deepEqual(added, [sky]);
  assert.equal(sky.material.transparent, false); assert.equal(sky.material.depthWrite, false); assert.equal(sky.material.depthTest, true);
  assert.ok(sky.material.vertexShader.includes('gl_Position = p.xyww;'), 'the dome is not at the far plane');
  // after every other draw order in the game
  const orders = [...src.matchAll(/renderOrder = (-?\d+)/g)].map((m) => +m[1]);
  assert.ok(orders.length > 15 && orders.filter((o) => o === 1000).length === 1 && Math.max(...orders) === 1000, `draw orders: ${orders.join(' ')}`);
  assert.equal(sky.renderOrder, 1000);
  // what does not write depth would be painted over by the dome if it were opaque: stars, clouds, light points, glass,
  // decals. Each such material must be transparent (three draws those after all opaque ones); the dome is the one exception
  const noDepth = src.split('\n').filter((l) => /depthWrite: false/.test(l));
  assert.ok(noDepth.length > 15);
  const opaque = noDepth.filter((l) => !/transparent: true/.test(l));
  assert.equal(opaque.length, 1, `materials without depth write that are not transparent:\n${opaque.map((l) => l.trim().slice(0, 140)).join('\n')}`);
  assert.ok(/side: THREE\.BackSide, depthWrite: false, fog: false/.test(opaque[0]), 'the one opaque material without depth write is not the sky dome');
  assert.ok(!/depthTest: false|depthWrite = false|depthTest = false/.test(src), 'a material set up in a way this test does not read');
});

// ------------------------------------------------------------------ water
// The terrain material as main() sets it up: the detail textures (made for real, with a canvas that only keeps its pixels),
// TU, and the fragment shader that tMat.onBeforeCompile makes of three's Lambert shader. `water` is the block that shades
// water, `detail` the pixels of the detail map.
let terrainMat;
async function terrain() {
  if (terrainMat) return terrainMat;
  const { src, main } = index();
  let img = null;
  const ctx = { createImageData: (w, h) => (img = { data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  const sim = load(['detailTex', 'detailTex2', 'NIGHT', 'TU', 'tMat', 'hash2', 'clamp'], {
    THREE, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }, renderer: { capabilities: { getMaxAnisotropy: () => 8 } },
    keyDir: V(0, 1, 0), TOP: new THREE.Color(), HOR: new THREE.Color(),
  });
  const code = src.slice(main.byName.get('tMat').to, main.byName.get('NQ').from);
  await new (Object.getPrototypeOf(async () => {}).constructor)('TU', 'tMat', 'detailTex2', 'tick', code)(sim.TU, sim.tMat, sim.detailTex2, async () => {});
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  sim.tMat.onBeforeCompile(sh);
  const fs = sh.fragmentShader, a = fs.indexOf('float wm = smoothstep(0.44, 0.56, vLC.x)'), b = fs.indexOf('#include <opaque_fragment>', a);
  assert.ok(a > 0 && b > a, 'the water block was not found');
  return (terrainMat = { sim, sh, fs, water: fs.slice(a, b), detail: img.data, TU: sim.TU });
}
// the game's updateSea() over the real wave table, with a wind of `spd` m/s (at height) blowing from `from` degrees
async function seaSim(spd, from, gst = 0) {
  const { TU } = await terrain(), to = rad(from + 180);
  const sim = load(['seaState', 'foamLevel', '_sd', 'updateSea', 'wxWindAt', 'clamp'], {
    WX: { c: { we: Math.sin(to) * spd, wn: Math.cos(to) * spd, gst } }, conv: 0, _wv: V(0, 0, 0), TOD: { keyI: 3.2 }, sun: { intensity: 3.2 },
    TU: { uSea: { value: new THREE.Vector4() }, uWv: { value: V(0, 0, 1) }, uDet: TU.uDet },
  });
  return sim;
}
const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, unit = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };

// The water normal took six reads of the detail map (two layers, each with two more for its slopes). Roads, the detail
// layers and the shadow terms are read before the water block and are not its business
test('water is shaded from two reads of the wave texture, and clouds and mountains still shade its glitter', async () => {
  const { sh, fs, water, TU } = await terrain();
  const reads = water.match(/texture2D\(\s*(\w+)/g);
  assert.deepEqual(reads, ['texture2D(uDetW', 'texture2D(uDetW'], `the water block reads: ${reads}`);
  // every insertion of onBeforeCompile took (a renamed #include would be skipped without a word)
  for (const mark of ['uniform sampler2D uDetW;', 'uniform vec4 uSea; uniform vec3 uWv;', 'float rdM = 0.0;', 'bumpW *= 1.0 - smoothstep(0.3, 0.6, vLC.x);', 'reflectedLight.indirectDiffuse *= aoT;', 'gl_FragColor.rgb += nEmis * (1.0 - fogFactor * 0.6);']) {
    assert.equal(fs.split(mark).length, 2, `${mark} is in the terrain shader ${fs.split(mark).length - 1} times`);
  }
  assert.ok(sh.vertexShader.includes('attribute vec4 lc;') && sh.vertexShader.includes('vLC = lc;'));
  // the uniforms it needs are handed over, the wave texture repeats and has mipmaps
  assert.ok(sh.uniforms.uSea.value.isVector4 && sh.uniforms.uWv.value.isVector3);
  const wt = sh.uniforms.uDetW.value;
  assert.equal(wt, TU.uDet.value.userData.wave); assert.equal(wt.wrapS, THREE.RepeatWrapping); assert.equal(wt.generateMipmaps, true); assert.equal(wt.image.data.length, 256 * 256 * 4);
  // samplers of the terrain's own: 7 here, with three's map and shadow map and the two shadow textures of the fog chunk 11 of 16
  assert.equal(fs.match(/uniform sampler2D \w+;/g).length, 7);
  // the sun's light on the water and its glitter are scaled by csSh (cloud shadows times terrain shadows), the glitter also
  // by the weather (uWv.z) and only for a light above the horizon
  assert.ok(water.includes('float lt = (0.55 + 0.6 * max(uSun.y, 0.0) * uKy) * uLt * (0.65 + 0.35 * csSh);'));
  assert.ok(water.includes('vec3 wc = deep * lt + sky * fr * 0.95 + uSpecC * sp * csSh;'));
  assert.ok(water.includes('if (uSun.y > 0.0 && uWv.z > 0.0) {') && /\bsp = min\(.*, 30\.0\) \* uWv\.z;/.test(water));
  // white water only at sea level
  assert.ok(water.includes('sk = 1.0 - smoothstep(3.0, 12.0, vWP.y)') && water.includes('max(cap, surf) * sk'));
  // brackets pair up (the slice starts inside the block's opening brace and ends after its closing one)
  assert.equal(water.split('(').length, water.split(')').length); assert.equal(water.split('{').length + 1, water.split('}').length);
});

// Beyond 3 to 6 km the ground's normal comes from the relief texture. Its decoding in the shader is evaluated as JavaScript
// (one component), and the order matters: the relief replaces the mesh's normal, then the bumps of crowns and rock go on top
test('the terrain shader takes the far normal from the relief texture, before the bumps, and uses it for the snow too', async () => {
  const { fs } = await terrain(), { src } = index();
  assert.equal(fs.split('texture2D(uRel,').length, 2, 'the relief is read once');
  assert.ok(fs.includes('uniform sampler2D uRel; uniform vec4 uRelP; uniform vec2 uRelD;'));
  assert.ok(fs.includes('float rlW = smoothstep(uRelD.x, uRelD.y, distance(cameraPosition, vWP));'));
  const m = /if \(rlW > 0\.0\) \{ vec2 rl = \(texture2D\(uRel, \(vWP\.xz - uRelP\.xy\) \* uRelP\.zw\)\.rg (\* [\d.]+ - [\d.]+)\) \/ ([\d.]+); rlN = vec3\(rl\.x, sqrt\(max\(1\.0 - dot\(rl, rl\), 0\.0\)\), rl\.y\); \}/.exec(fs);
  assert.ok(m, 'the relief is decoded in another way than this test reads');
  const dec = new Function('t', `return (t ${m[1]}) / ${m[2]};`);
  assert.ok(Math.abs(dec(128 / 255)) < 1e-9 && Math.abs(dec(1 / 255) + 1) < 1e-9 && Math.abs(dec(1) - 1) < 1e-9);
  const use = 'if (rlW > 0.0) normal = normalize(mix(normal, (viewMatrix * vec4(rlN, 0.0)).xyz, rlW));';
  const at = ['float rlW =', 'smoothstep(0.5, 0.78, mix(normalize(vWN).y, rlN.y, rlW))', '#include <normal_fragment_maps>', use, 'normal = normalize(normal + (viewMatrix * vec4(bumpW.x', '#include <lights_fragment_begin>'].map((t) => fs.indexOf(t));
  assert.ok(at.every((p, k) => p > (k ? at[k - 1] : 0)), `order in the shader: ${at}`);
  // set up before the terrain's material is made, with the texture's bytes let go once they are on the graphics card
  assert.ok(/renderer\.initTexture\(tex\); tex\.image\.data = null;\s+Object\.assign\(TU, \{ uRel: /.test(src));
  // done before the first level that is coarser than the grid: L2 begins at SPLIT times the size of an L2 node, 6.4 km
  const d = /uRelD: \{ value: new THREE\.Vector2\((\d+), (\d+)\) \}/.exec(src), { LEAF } = load(['LEAF']);
  assert.ok(+d[1] >= 1.5 * LEAF && +d[2] > +d[1] && +d[2] <= 4 * LEAF);
});

// The waves moved along two fixed vectors with the clock, whatever the wind. As in the test of the cloud deck: each layer's
// texture coordinate is a linear expression of P (world x, z) and uWv, so a component at a time it is plain arithmetic
test('both layers of waves drift with the wind, faster in more of it, and the offset wraps without a jump', async () => {
  const { water } = await terrain();
  const coords = [...water.matchAll(/texture2D\(uDetW, (.*?)\)\.rgb/g)].map((m) => m[1]);
  assert.equal(coords.length, 2);
  // component k (0: x, 1: z) of a coordinate as a function of that component of P and of uWv
  const comp = (e, k) => new Function('P', 'uWv', `return ${e.replace(/uWv\.xy/g, 'uWv').replace(/vec2\(([^,]+), ([^)]+)\)/g, (m, a, b) => (k ? b : a))};`);
  // where the point of the pattern that has coordinate 0.25 is, for an offset
  const where = (e, off) => [0, 1].map((k) => { const f = comp(e, k), a = f(0, off[k]), s = f(1, off[k]) - a; return (0.25 - a) / s; });
  for (const [spd, from] of [[3, 240], [10, 30], [22, 135]]) {
    const sim = await seaSim(spd, from), to = sim.wxWindAt(5, 0, V(0, 0, 0)), U = 0.7 * spd, dir = [to.x / Math.hypot(to.x, to.z), to.z / Math.hypot(to.x, to.z)];
    const off = () => [sim.TU.uWv.value.x, sim.TU.uWv.value.y], o0 = off();
    for (let k = 0; k < 600; k++) sim.updateSea(1 / 60);
    const o1 = off();
    coords.forEach((e, n) => {
      const p0 = where(e, o0), p1 = where(e, o1), mv = [p1[0] - p0[0], p1[1] - p0[1]], along = mv[0] * dir[0] + mv[1] * dir[1], across = mv[0] * dir[1] - mv[1] * dir[0];
      const want = (0.5 + 0.2 * U) * 10 * (n ? 1.4 : 1);
      assert.ok(Math.abs(along - want) < 1e-6 && Math.abs(across) < 1e-6, `wind ${spd} m/s from ${from} deg, layer ${n + 1}: moved ${along.toFixed(2)} m along the wind and ${across.toFixed(2)} m across it in 10 s, expected ${want.toFixed(2)} m`);
    });
  }
  // the offset is kept under 9690 m: there both layers have moved a whole number of tiles
  for (const e of coords) for (const k of [0, 1]) { const f = comp(e, k), d = f(1234.5, 9690) - f(1234.5, 0); assert.ok(Math.abs(d - Math.round(d)) < 1e-9, `a jump of ${d} tiles at the wrap`); }
  const sim = await seaSim(22, 135);
  for (let k = 0; k < 60 * 60 * 6; k++) sim.updateSea(1 / 20);
  assert.ok(Math.abs(sim.TU.uWv.value.x) < 9690 && Math.abs(sim.TU.uWv.value.y) < 9690);
  // in a calm the water still moves a little, the way the last wind blew
  const calm = await seaSim(0, 0), c0 = calm.TU.uWv.value.clone();
  for (let k = 0; k < 60; k++) calm.updateSea(1 / 60);
  assert.ok(Math.abs(Math.hypot(calm.TU.uWv.value.x - c0.x, calm.TU.uWv.value.y - c0.y) - 0.5) < 1e-9);
});

test('the sea state follows the wind: slope and steepness of the waves and the share of whitecaps', async () => {
  const { TU, detail } = await terrain(), sim = await seaSim(0, 0), st = (U, g = 0) => sim.seaState(U, g, { x: 0, y: 0, z: 0, w: 0 });
  assert.ok(Math.abs(st(0).x - 0.003) < 1e-12 && Math.abs(st(10).x - 0.0542) < 1e-12);     // Cox and Munk
  assert.equal(st(0).y, 0.5); assert.equal(st(4).y, 1.5); assert.equal(st(30).y, 3);
  assert.equal(st(0).w, 0); assert.ok(st(5).w < 0.002 && st(5).w > 0.0005, `whitecaps at 5 m/s: ${st(5).w}`); assert.ok(Math.abs(st(10).w - 0.01) < 0.002, `at 10 m/s: ${st(10).w}`);
  assert.ok(st(10, 12).w > st(10).w); assert.equal(st(40).w, 0.15);
  for (let U = 0.5; U <= 40; U += 0.5) assert.ok(st(U).w >= st(U - 0.5).w && st(U).x > st(U - 0.5).x && st(U).y >= st(U - 0.5).y);
  // the level for a share: of the mean heights of two unrelated texels of the wave texture, about that share lies above it
  const W = TU.uDet.value.userData.wave.image.data, N = 65536;
  for (const p of [0.004, 0.0145, 0.05, 0.15]) {
    const lv = sim.foamLevel(p); let over = 0;
    for (let k = 0; k < N; k++) if ((W[k * 4] + W[((k * 25173 + 13849) & 65535) * 4]) / 510 > lv) over++;
    assert.ok(Math.abs(over / N / p - 1) < 0.2, `asked for ${(100 * p).toFixed(2)} % of the sea white, the level ${lv.toFixed(3)} gives ${((100 * over) / N).toFixed(2)} %`);
  }
  assert.ok(sim.foamLevel(0) >= sim.foamLevel(0.001) && sim.foamLevel(0.15) < sim.foamLevel(0.01));
  // water that was calm stays calm. The old normal was 5 times the difference of the detail map over two texels, summed
  // over the two layers, in any weather; the new one is (g - 0.502) of the wave texture times uSea.y, halved inland
  const px = (A, x, y) => A[((y & 255) * 256 + (x & 255)) * 4] / 255;
  let o2 = 0, n2 = 0;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { o2 += (5 * (px(detail, x + 2, y) - px(detail, x, y))) ** 2; n2 += (W[(y * 256 + x) * 4 + 1] / 255 - 0.502) ** 2; }
  const was = Math.sqrt(o2 / N), now = (U, lk) => st(U).y * lk * Math.sqrt(n2 / N);
  assert.ok(now(2.1, 0.5) < 0.35 * was, `a lake in the clear preset's wind: slope ${now(2.1, 0.5).toFixed(4)}, it was ${was.toFixed(4)}`);
  assert.ok(now(2.1, 1) < 0.7 * was && now(0, 1) < 0.35 * was, 'the sea in a light wind is rougher than it was');
  assert.ok(now(7, 1) > 1.1 * was && now(7, 1) < 1.5 * was, `the sea in the storm preset: ${(now(7, 1) / was).toFixed(2)} of what it was`);
  // one sea state a frame goes to the shader, with the level for its share of whitecaps
  const storm = await seaSim(10, 260, 12);
  storm.updateSea(1 / 60);
  const u = storm.TU.uSea.value;
  assert.ok(Math.abs(u.x - (0.003 + 0.00512 * 7)) < 1e-9 && Math.abs(u.y - 2.25) < 1e-6 && u.w > 0.01 && u.w < 0.02 && u.z === storm.foamLevel(u.w));
});

test('the glitter: a small bright image of the sun on calm water, a wide dimmer one in wind, none under an overcast', async () => {
  const { water } = await terrain();
  const m2f = new Function('uSea', 'lk', 'fade', `return ${/float m2 = (.*);/.exec(water)[1]};`);
  // the term is worked out under `if (uSun.y > 0.0 && uWv.z > 0.0)`, and is 0 otherwise
  const spe = new Function('t2', 'm2', 'n2', 'V', 'Hh', 'N', 'uWv', 'exp', 'pow', 'max', 'min', 'dot', 'clamp', `return ${/\bsp = (min.*);/.exec(water)[1]};`);
  const spf = (t2, m2, n2, Vv, Hh, N, uSun, uWv) => (uSun.y > 0 && uWv.z > 0 ? spe(t2, m2, n2, Vv, Hh, N, uWv, Math.exp, Math.pow, Math.max, Math.min, dot3, (x, a, b) => Math.min(Math.max(x, a), b)) : 0);
  // flat water, the sun `el` degrees up in the +x direction, seen `dep` degrees below the horizon and `az` degrees to the side
  // of the sun's direction; U the wind at 10 m, lk 0.5 inland, fade 1 near the camera; sunlight `z` of 1 is clear weather
  const sp = (U, el, dep, { az = 0, lk = 1, fade = 1, z = 1 } = {}) => {
    const N = { x: 0, y: 1, z: 0 }, S = unit(Math.cos(rad(el)), Math.sin(rad(el)), 0), Vv = unit(-Math.cos(rad(dep)) * Math.cos(rad(az)), Math.sin(rad(dep)), -Math.cos(rad(dep)) * Math.sin(rad(az)));
    const Hh = unit(Vv.x + S.x, Vv.y + S.y, Vv.z + S.z), nh = Math.max(dot3(N, Hh), 1e-3), n2 = nh * nh;
    return spf((1 - n2) / n2, m2f({ x: 0.003 + 0.00512 * U }, lk, fade), n2, Vv, Hh, N, S, { z });
  };
  // by day (sun 32 degrees): a lake in a light wind about as bright at the mirror point as the old highlight (6), the sea
  // in a storm far dimmer there but brighter 15 degrees off it
  assert.ok(sp(2.1, 32, 32, { lk: 0.5 }) > 5 && sp(2.1, 32, 32, { lk: 0.5 }) < 9, `lake: ${sp(2.1, 32, 32, { lk: 0.5 })}`);
  assert.ok(sp(7, 32, 32) > 0.8 && sp(7, 32, 32) < 2);
  assert.ok(sp(7, 32, 47) > 5 * sp(2.1, 32, 47, { lk: 0.5 }));
  assert.ok(sp(0.7, 32, 32, { lk: 0.5 }) > sp(2.1, 32, 32, { lk: 0.5 }), 'calmer water gives a brighter image');
  // a low sun over a breezy sea far away (fade 0, wind 3 m/s): a long path of light, strongest towards the horizon
  assert.ok(Math.abs(sp(3, 15, 15, { fade: 0 }) - 3 * 4.01) < 0.1, `at the mirror point ${sp(3, 15, 15, { fade: 0 })}`);
  assert.ok(sp(3, 15, 2, { fade: 0 }) > 25 && sp(3, 15, 30, { fade: 0 }) > 1 && sp(3, 15, 30, { fade: 0 }) < 1.3);
  assert.ok(sp(3, 15, 15, { fade: 0, az: 25 }) < 0.3 * sp(3, 15, 15, { fade: 0 }), 'the path is narrow sideways');
  // never above 30 (no fireflies), nothing from a light under the horizon or behind an overcast
  let top = 0;
  for (const U of [0, 2, 8, 20]) for (const el of [0.5, 5, 20, 60]) for (let dep = 0.5; dep < 90; dep += 1.5) for (const lk of [0.5, 1]) for (const fade of [0, 1]) { const v = sp(U, el, dep, { lk, fade }); assert.ok(Number.isFinite(v) && v >= 0); top = Math.max(top, v); }
  assert.equal(top, 30);
  assert.equal(sp(3, -2, 5), 0); assert.equal(sp(3, 15, 15, { z: 0 }), 0);
  assert.ok(Math.abs(sp(3, 15, 15, { z: 0.5 }) / sp(3, 15, 15) - 0.5) < 1e-9);
  // what the weather lets through: all of it in the clear, nothing where the sun's light is down to the 15 % of an overcast
  for (const [share, want] of [[1, 1], [0.15, 0], [0.1, 0], [0.575, 0.5]]) {
    const sim = await seaSim(3, 240); sim.sun.intensity = 3.2 * share; sim.updateSea(1 / 60);
    assert.ok(Math.abs(sim.TU.uWv.value.z - want) < 1e-9, `sun at ${share} of its strength: glitter ${sim.TU.uWv.value.z}`);
  }
  const night = await seaSim(3, 240); night.TOD.keyI = 0; night.sun.intensity = 0; night.updateSea(1 / 60);
  assert.equal(night.TU.uWv.value.z, 0);
});

// ------------------------------------------------------------------ the overcast, the fog and the moon's light
// updateWorld() with the real updateWeather(), wxVisAt() and deck planes in a weather preset over ground at 300 m; the
// rest of what they call is inert. at(y) puts the camera at height y and runs a frame; it returns what is drawn there.
function deckSim(preset, far = 84000) {
  const C = () => new THREE.Color();
  const camera = { position: { x: 0, y: 500, z: 0 }, far, updateProjectionMatrix() {} };
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'wxVisAt', 'lyIn', 'lyMat', 'lyTop', 'LYG', 'updateWeather', 'updateWorld', 'worldT', 'clamp', 'sstep'], {
    THREE, conv: 0, camera, performance: { now: () => 0 }, todStep() {}, todSky() {}, strike() {}, state: 'menu', boltT: 0, bolt: {}, CSI: 0,
    TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1, day: 1, night: 0, warm: 0 }, keyDir: V(0, 1, 0), TOP: C(), HOR: C(), _wc: C(), _wv: V(0, 0, 0),
    scene: { background: C(), fog: { color: C(), near: 0, far: 20000 } }, sky: { position: { copy() {} }, material: { uniforms: { sunV: { value: 0 } } } },
    sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() }, csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } },
    TU: { uSnow: {}, uSnowH: {}, uT: {} }, updatePrecip() {},
    S: { pos: V(0, 0, 0), vel: V(0, 0, 0) }, surface: () => ({ h: 300 }), renderer: { getPixelRatio: () => 1 },
    labels: [], settings: { labels: false }, papiList: [], papi: { instanceColor: {} }, HZK: { h: 1700, vis: 0.75, near: 1500, clean: 1 }, HZ: { p: {}, q: {} },
    updateClouds() {}, updateRoads() {}, updateTall() {}, updateBridges() {}, updateThermals() {}, updateLife() {}, updateTrees() {}, updateHouses() {},
  });
  const t = sim.wxTarget(sim.WXP[preset], 300); sim.WX.t = t; Object.assign(sim.WX.c, t); sim.WX.ref = 300;
  const fogLines = shaderSetup().T.ShaderChunk.fog_fragment;
  const tau = new Function('fogD', 'fogNear', 'fogFar', 'fogX', 'abs', 'exp', 'max', `return ${/float fogTau = (.*);/.exec(fogLines)[1]};`);
  sim.at = (y) => {
    camera.position.y = y; sim.updateWorld(0.016);
    const u = sim.lyTop.material.uniforms, f = sim.scene.fog, d = y - 300;
    // how much of the ground straight below the fog hides: the fog chunk's optical depth for a ray of d metres straight down
    const hidden = 1 - Math.exp(-tau(d, f.near, f.far, -d / sim.HZ.p.x, Math.abs, Math.exp, Math.max));
    return { top: sim.lyTop.visible ? u.uFade.value : 0, base: sim.lyBot.visible ? sim.lyBot.material.uniforms.uFade.value : 0, fogFar: f.far, hidden, vis: sim.wxVisAt(y) };
  };
  return sim;
}

// wxVisAt mixed 1000 km (above the deck) and 150 m (inside) as they are, from 40 m under the top, where the deck planes were
// already switched off: in the rain preset 165 km of visibility 1 m under the top, 17 km 20 m under it, under 2 km only 30 m
// down. For 25 m of height the overcast was gone and the ground in view, then all went white within 10 m
test('sinking into an overcast or climbing out of it: the deck is drawn until the mist hides the ground, at no height is there neither', () => {
  for (const preset of ['rain', 'storm', 'snow', 'cloudy']) {
    const sim = deckSim(preset), c = sim.WX.c, v = (d) => sim.wxVisAt(c.lyTop + d);
    assert.ok(v(0) < 500 && v(-10) < 250 && Math.abs(v(60) / (c.vis * Math.pow(1e6 / c.vis, c.lyC)) - 1) < 1e-9, `${preset}: visibility ${v(0).toFixed(0)} m at the top, ${v(-10).toFixed(0)} m 10 m inside`);
    for (let d = 60; d > -40; d -= 0.5) assert.ok(v(d - 0.5) <= v(d) * (1 + 1e-12), `${preset}: visibility rises going down at ${d} m over the top`);
    for (let d = -60; d < 40; d += 0.5) assert.ok(sim.wxVisAt(c.lyBot + d + 0.5) <= sim.wxVisAt(c.lyBot + d) * (1 + 1e-12), `${preset}: visibility rises going up at ${d} m over the base`);
    // down through the top, looking at the ground straight below: what the top plane (its alpha, where there is cloud) and
    // the fog together hide of it. It was nothing at all for 25 m; a solid deck hides it all the way, the broken one of
    // the cloudy preset (94 % cover, the thinnest) at least three quarters of it
    let least = 1, where = 0, gone = null;
    for (let d = 80; d >= -80; d -= 0.25) {
      const a = sim.at(c.lyTop + d), h = 1 - (1 - a.top * c.lyC) * (1 - a.hidden);
      if (h < least) { least = h; where = d; }
      if (a.top === 0 && gone == null) gone = d;
    }
    // (with the visibility inside the cloudy preset's layer mixed as plain numbers, 1.9 km, it was 48 % there)
    assert.ok(least > (c.lyC > 0.99 ? 0.99 : 0.75), `${preset}: ${where} m over the deck top the deck and the fog hide only ${(100 * least).toFixed(0)} % of the ground`);
    assert.ok(gone > 0 && gone < 20, `${preset}: the top plane is gone from ${gone} m over the top`);
    // far above and far below the layer nothing has changed
    assert.equal(sim.at(c.lyTop + 500).top, 1); assert.equal(sim.at(c.lyBot - 300).base, 1);
    assert.ok(Math.abs(sim.wxVisAt(c.lyBot - 300) - c.vis) < 1e-6 && Math.abs(sim.wxVisAt((c.lyBot + c.lyTop) / 2) / Math.exp(Math.log(c.vis) + (Math.log(c.visIn) - Math.log(c.vis)) * c.lyC) - 1) < 1e-9);
  }
  // valley fog: at its top the visibility is that of the fog
  const fog = deckSim('fog');
  assert.ok(fog.wxVisAt(fog.WX.c.lyTop) <= 1.1 * fog.WX.c.visIn);
});

// The fog's scale height switched from that of the haze to none where `even` passed 0.5: at the base of the rain deck the
// fog was a fifth nearer from one frame to the next
test('the fog thickens without a step through the base and the top of a deck', () => {
  for (const preset of ['rain', 'cloudy', 'storm']) {
    const sim = deckSim(preset), c = sim.WX.c;
    for (const [what, y0] of [['base', c.lyBot], ['top', c.lyTop]]) {
      // in steps of 5 mm, to tell a jump from a steep slope (the mist closes in fast over a deck top: 2 % in 5 mm at most)
      let prev = sim.at(y0 - 30).fogFar, worst = 1;
      for (let k = 1; k <= 12000; k++) { const f = sim.at(y0 - 30 + k * 0.005).fogFar; worst = Math.max(worst, f / prev, prev / f); prev = f; }
      assert.ok(worst < 1.02, `${preset}: the fog distance changes by ${((worst - 1) * 100).toFixed(1)} % within 5 mm of height near the ${what}`);
    }
  }
});

// The haze had one share for all three colours. hzFog() of the shared shader text, evaluated as JavaScript: a share for red,
// green and blue at the optical depth tau and the distance d; q as HZ.q
function hazeShare(tau, d, q) {
  const { HZ_GLSL } = load(['HZ_GLSL']), m = /vec3 hzFog\(float tau, float d\) \{ return max\(1\.0 - exp\(-tau \* \(1\.0 \+ vec3\(([^)]*)\) \* hzQ\.z\)\), vec3\(smoothstep\(hzQ\.x, hzQ\.y, d\)\)\); \}/.exec(HZ_GLSL);
  assert.ok(m, 'hzFog is not worded as this test reads it');
  return m[1].split(',').map((k) => Math.max(1 - Math.exp(-tau * (1 + Number(k) * q.z)), smoothstep(q.x, q.y, d)));
}
test('clean air hides blue sooner than red, fog and rain all colours alike, and everything takes its haze from one place', () => {
  const q = (z) => ({ x: 64000, y: 80000, z });
  for (const tau of [0, 0.1, 0.5, 1, 2, 4]) {
    const old = 1 - Math.exp(-tau), [r, g, b] = hazeShare(tau, 20000, q(1));
    assert.ok(Math.abs(g - old) < 1e-12, 'green, and with it the night lights, is as it was');
    if (tau) assert.ok(r < g && g < b, `tau ${tau}: ${[r, g, b]}`);
    for (const f of hazeShare(tau, 20000, q(0))) assert.ok(Math.abs(f - old) < 1e-12, 'drops: no colour');
    for (const z of [0, 0.5, 1]) assert.deepEqual(hazeShare(tau, 80000, q(z)), [1, 1, 1], 'closed in front of the far plane in all colours');
  }
  // a dark forest and snow 15 km off under a noon sky, as shown on the screen (0 to 255): the forest turns blue, the snow
  // is warmer than it was, and neither leaves the range between its own colour and the sky's
  const sky = [177, 206, 234], tau = 0.78, one = hazeShare(tau, 15000, q(0)), three3 = hazeShare(tau, 15000, q(1));
  const mix = (c, F) => c.map((v, i) => v + (sky[i] - v) * F[i]);
  const forest = [mix([48, 60, 30], one), mix([48, 60, 30], three3)], snow = [mix([212, 215, 220], one), mix([212, 215, 220], three3)];
  assert.ok(forest[0][2] - forest[0][0] < 40 && forest[1][2] - forest[1][0] > 60, `forest ${forest}`);
  assert.ok(snow[1][0] > snow[0][0] + 2, `snow ${snow}`);
  // by night the haze is no brighter than the sky behind it: no blue glow in the dark
  [0, 6, 6].forEach((v, i) => { const n = [1, 16, 41][i]; assert.ok(v + (n - v) * three3[i] <= n); });
  // the fog chunk (terrain, water, trees, houses, aircraft, deck) and the cumulus shader both use it, and neither has a share of its own
  const chunk = shaderSetup().T.ShaderChunk.fog_fragment, { src } = index(), cs = src.slice(src.indexOf('const csMat = '), src.indexOf('const csMesh = '));
  for (const s of ['vec3 fogF = hzFog(fogTau, fogD);', 'float fogFactor = fogF.g;', 'mix(gl_FragColor.rgb, fogC, fogF);']) assert.ok(chunk.includes(s), s);
  assert.ok(cs.includes('vG = hzFog(fogTau, fogD);') && cs.includes('.rgb, vG);') && !cs.includes('vF.a'));
  for (const v of ['varying vec3 vF;', 'varying vec3 vG;']) assert.equal(cs.split(v).length, 3, `${v} in both stages`);
  assert.equal(src.split('smoothstep(hzQ.x, hzQ.y').length, 2, 'one place works out the share');
});

test('the air is clean on a clear day and above an overcast, not in cloud, fog, rain or snow, and changes without a step', () => {
  const z = (preset, y) => { const s = deckSim(preset); s.at(y); return s.HZ.q.z; };
  assert.equal(z('clear', 400), 1); assert.equal(z('clear', 11000), 1);
  for (const p of ['rain', 'storm', 'snow', 'fog']) assert.equal(z(p, 400), 0, p);
  const sim = deckSim('cloudy'), c = sim.WX.c, at = (y) => { sim.at(y); return sim.HZ.q.z; };
  assert.ok(at(c.lyBot - 300) > 0.5 && at(c.lyBot - 300) < 1);
  assert.ok(at((c.lyBot + c.lyTop) / 2) < 1e-9); assert.equal(at(c.lyTop + 500), 1);
  for (let y = c.lyBot - 100, prev = at(y); y < c.lyTop + 100; y += 0.02) { const v = at(y); assert.ok(Math.abs(v - prev) < 0.006, `${prev} to ${v} at ${y} m`); prev = v; }
});

// The deck planes were 180 km wide whatever the height. From 10 km up the camera sees 190 km and there is no fog above the
// deck: its edge, 90 km away, lay 4.9 degrees under the horizon with sunlit land beyond it
test('the overcast reaches as far as the camera sees', () => {
  const high = deckSim('cloudy', 193500), c = high.WX.c, top = high.lyTop;
  high.at(10000);
  assert.ok(top.visible && top.position.y === c.lyTop);
  assert.ok(top.scale.x / 2 >= 193500 && top.scale.z / 2 >= 193500, `the deck reaches ${top.scale.x / 2000} km, the camera sees 193.5 km`);
  // low down, under the deck, it is as it was: 90 km each way
  const low = deckSim('cloudy', 60000); low.at(600);
  assert.ok(low.lyBot.visible); assert.equal(low.lyBot.scale.x, 180000);
});

// todStep made the moon the key light where the test `el > -3` failed: at full strength in one frame, and never when the
// dusk preset (sun at -3 degrees) was chosen in flight, because the eased elevation stops at -2.999999999999984
test('moonlight comes in as the sun goes down, and the dusk preset has it however it was reached', () => {
  const C = () => new THREE.Color();
  const tod = () => load(['todStep', 'TOD', 'TKC', 'TODP', 'todTarget', 'sunLook', 'clamp', 'lerp', 'sstep', 'C3', 'angTo', 'dirOf', 'moonDir', 'V3'], {
    THREE, conv: 0, sunDir: V(0, 0, 0), keyDir: V(0, 0, 0), sun: { color: C() }, TU: { uSpecC: { value: C() }, uLt: { value: 0 }, uKy: { value: 1 } },
    sky: { material: { uniforms: { sunC: { value: C() }, sunP: { value: V(0, 0, 0) } } } }, renderer: {}, NIGHT: { value: 0 }, settings: { tod: 'day' }, todOver: null, S: {},
  });
  // the sun from 1 degree up to 8 degrees down, a full moon 30 degrees up
  const sim = tod(); let prev = null, worst = 0, glit = 0, pg = null, body = 0, pb = null;
  const at = (el) => { sim.TOD.tgt = { az: 250, el, maz: 100, mel: 30, mil: 1 }; sim.TOD.clk = 10; sim.TOD.snap = true; sim.todStep(0.016); return sim.TOD.keyI; };
  for (let el = 1; el >= -8; el -= 0.05) {
    // wb: the water's own brightness as the terrain shader takes it from the key light's height (its line `float lt = ...`)
    const k = at(el), g = sim.TU.uSpecC.value.r, wb = (0.55 + 0.6 * Math.max(sim.keyDir.y, 0) * sim.TU.uKy.value) * sim.TU.uLt.value;
    if (prev != null) { worst = Math.max(worst, Math.abs(k - prev)); glit = Math.max(glit, Math.abs(g - pg)); body = Math.max(body, wb / pb, pb / wb); }
    prev = k; pg = g; pb = wb;
  }
  assert.ok(worst < 0.03, `the key light steps by ${worst.toFixed(3)} between elevations 0.05 degrees apart`);
  assert.ok(glit < 0.03, `the glitter's colour steps by ${glit.toFixed(3)}`);
  // the moon stands 30 degrees up the moment it takes over: taken as it is, its height made the water 1.5 times brighter in
  // that one frame. It comes in with the moon's light
  assert.ok(body < 1.05, `the water's brightness steps by a factor of ${body.toFixed(2)}`);
  at(5); assert.equal(sim.TU.uKy.value, 1); at(-0.6); assert.ok(sim.TU.uKy.value < 0.01); at(-3); assert.equal(sim.TU.uKy.value, 1);
  // steady states are as they were: sunlight above the horizon, the full moon's light from -3 degrees down, none between
  // the two when there is no moon
  assert.ok(at(5) > 1 && sim.keyDir.y > 0 && Math.abs(at(-0.5)) < 1e-9);
  assert.ok(Math.abs(at(-3) - 0.3) < 0.01 && sim.keyDir.y > 0.4, `full moon at -3 degrees: ${at(-3)}`); assert.ok(Math.abs(at(-20) - 0.3) < 0.01);
  assert.ok(at(-1.75) > 0.1 && at(-1.75) < 0.2, 'half way the moon is half in');
  sim.TOD.tgt = { az: 250, el: -6, maz: 100, mel: -20, mil: 1 }; sim.TOD.clk = 10; sim.TOD.snap = true; sim.todStep(0.016);
  assert.equal(sim.TOD.keyI, 0);
  // the dusk preset from the menu (snapped) and from the pause menu (eased down from day)
  const a = tod(); a.settings.tod = 'dusk'; a.TOD.snap = true; a.todStep(0.016);
  const b = tod(); b.TOD.snap = true; b.todStep(0.016); b.settings.tod = 'dusk'; b.TOD.tgt = null; for (let k = 0; k < 60 * 120; k++) b.todStep(1 / 60);
  assert.ok(a.TOD.keyI > 0.15 && a.keyDir.y > 0, 'the snapped dusk has moonlight');
  assert.ok(Math.abs(b.TOD.keyI / a.TOD.keyI - 1) < 0.01 && b.keyDir.distanceTo(a.keyDir) < 1e-6, `eased: key light ${b.TOD.keyI}, snapped: ${a.TOD.keyI}`);
});

// GLSL leaves smoothstep(a, b, x) undefined where a >= b. Three shaders relied on it: the snowflake (since redrawn
// without one), the star and the approach flasher went from 1 to 0 by handing the edges over reversed
test('no shader calls smoothstep with its first edge at or above its second', () => {
  const src = index().src, calls = [...src.matchAll(/smoothstep\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,/g)];
  assert.ok(calls.length > 40, `only ${calls.length} calls with two numbers were found`);
  const bad = calls.filter((m) => +m[1] >= +m[2]).map((m) => src.slice(m.index, m.index + 60).replace(/\s+/g, ' '));
  assert.deepEqual(bad, []);
  // the two that are left, turned round: 1 at the centre of a star and at the start of a flash, 0 at the rim and after it
  for (const [text, x0, x1] of [['1.0 - smoothstep(0.05, 0.5, length(gl_PointCoord - 0.5))', 0.02, 0.5], ['1.0 - smoothstep(0.0, 0.07, fract(uT * 2.0 - gp.z))', 0, 0.07]]) {
    assert.ok(src.includes(text), `${text} is not in the script`);
    const f = new Function('smoothstep', 'x', `return ${text.replace(/, [^,]*\)$/, ', x)')};`);
    assert.equal(f(smoothstep, x0), 1); assert.equal(f(smoothstep, x1), 0);
  }
});

// ------------------------------------------------------------------ the pixel ratio follows the frame rate
// The game's prGovern() on a device whose frame time (ms) at pixel ratio pr and time t (s) is ms(pr, t); cap is the ratio
// it starts with (1.5 on a phone). run(seconds) flies on and notes every change of the ratio as [time, ratio].
function governor(ms, cap = 1.5, gfx = 'auto') {
  const { PRG, prGovern } = load(['PRG', 'prGovern'], { ...quality(true, gfx), pr: cap });
  const g = { PRG, t: 0, changes: [], flying: true, jump: false };
  g.run = (seconds) => {
    for (const end = g.t + seconds; g.t < end;) {
      const dt = Math.min(ms(PRG.pr, g.t) / 1000, 0.1), was = PRG.pr, r = prGovern(PRG, dt, g.flying, g.jump);
      g.t += dt; g.jump = false;
      assert.equal(r !== 0, PRG.pr !== was, 'the return value says whether the ratio changed');
      // never under 1 (0.75 at the low graphics level) nor over what it started with, and in steps of an eighth from there
      assert.ok(PRG.pr >= Math.min(gfx === 'low' ? 0.75 : 1, cap) && PRG.pr <= cap && Math.abs((cap - PRG.pr) * 8 - Math.round((cap - PRG.pr) * 8)) < 1e-9, `ratio ${PRG.pr} at ${g.t.toFixed(1)} s`);
      if (r) g.changes.push([+g.t.toFixed(1), PRG.pr]);
    }
    return g;
  };
  return g;
}
// a phone whose graphics chip is the limit: 8 ms of work that does not depend on the picture, and `k` ms for each unit of
// pixel ratio squared
const gpu = (k) => (pr) => 8 + k * pr * pr;

// The ratio was lowered only under 22 fps (and in the menu too), and never raised again
test('the pixel ratio comes down when the frame rate is under 38 a second and goes back up when the load is gone', () => {
  // 35 ms a frame at 1.5 (29 fps), 26.8 ms at 1.25 (37 fps), 20 ms at 1 (50 fps): two steps down, then it stays
  const a = governor(gpu(12)).run(120);
  assert.deepEqual(a.changes.map((c) => c[1]), [1.25, 1]);
  assert.ok(a.changes[0][0] > 27 && a.changes[0][0] < 31, `the first step came after ${a.changes[0][0]} s (8 s are not judged, then 20 s of slow frames)`);
  assert.ok(a.changes[1][0] - a.changes[0][0] > 8 && a.changes[1][0] - a.changes[0][0] < 11, 'a step that helped: the next after 3 s of judging and 6 s more');
  // under 24 fps it does not wait that long (10 fps here: a third of the time)
  const v = governor(gpu(40)).run(60);
  assert.ok(v.changes[0][0] > 14 && v.changes[0][0] < 17 && v.PRG.pr === 1);
  // 25 fps would not have moved the old governor at all (it needed frames of 45 ms)
  assert.ok(gpu(12)(1.5) < 45);
  // the load goes (a lighter scene): an eighth back every 15 s of running over 52 fps, up to where it started
  let k = 12;
  const b = governor((pr) => 8 + k * pr * pr).run(60);
  assert.equal(b.PRG.pr, 1);
  k = 4; b.changes.length = 0; b.run(120);
  assert.deepEqual(b.changes.map((c) => c[1]), [1.125, 1.25, 1.375, 1.5]);
  for (let i = 1; i < b.changes.length; i++) assert.ok(b.changes[i][0] - b.changes[i - 1][0] > 14.9);
  b.changes.length = 0; b.run(600);
  assert.deepEqual(b.changes, [], 'at the top it stays');
  // a frame rate between 38 and 52 fps moves nothing, either way (50 fps at 1.25 here)
  const c = governor(() => 20); c.PRG.pr = 1.25; c.run(600);
  assert.deepEqual(c.changes, []);
});

test('the pixel ratio does not swing: a raise that has to be taken back is tried again ever more rarely, and for good once it holds', () => {
  // a display that shows 60 frames a second up to a ratio of 1.25 and 30 above it (the next frame is missed)
  let lim = 1.25;
  const g = governor((pr) => (pr <= lim ? 16.7 : 33.3)).run(3600);
  // down to 1.25; after 15 good seconds a try at 1.375, taken back alone after 6 slow ones; the next try waits 30 s, then
  // 60, 120 ... up to 8 minutes: an hour has about eleven tries, and the picture is at 1.25 all but a fortieth of the time
  assert.deepEqual(g.changes.slice(0, 5).map((c) => c[1]), [1.25, 1.375, 1.25, 1.375, 1.25]);
  const ups = g.changes.filter((c) => c[1] === 1.375).map((c) => c[0]);
  assert.ok(ups.length >= 8 && ups.length <= 12, `${ups.length} tries in an hour`);
  for (let i = 2; i < ups.length; i++) {
    const gap = ups[i] - ups[i - 1], before = ups[i - 1] - ups[i - 2];
    assert.ok(gap > 0.98 * before && gap < 495 && (i > 5 || gap > 1.7 * before), `the tries thin out, to one in 8 minutes: ${ups}`);
  }
  assert.equal(g.PRG.pr, 1.25);
  let high = 0;
  for (let i = 1; i < g.changes.length; i++) if (g.changes[i - 1][1] > 1.25) high += g.changes[i][0] - g.changes[i - 1][0];
  assert.ok(high < 0.025 * 3600, `${high.toFixed(0)} s of the hour above what the display takes`);
  // no ratio is given up for good (it was: one raise taken back capped the picture for the rest of the session). The
  // limit goes away: the next try holds, and two minutes later the wait is short again and the full picture is back
  lim = 9; g.changes.length = 0; g.run(2100);
  assert.deepEqual(g.changes.map((c) => c[1]), [1.375, 1.5]);
  assert.ok(g.changes[0][0] - 3600 < 495, 'the try comes within 8 minutes');
  assert.ok(g.changes[1][0] - g.changes[0][0] > 100 && g.changes[1][0] - g.changes[0][0] < 140, 'a raise that held for two minutes sets the wait back');
  // a load on the picture that comes and goes by the minute: the ratio follows it less and less (it swung with every turn)
  const sw = governor((pr, t) => 8 + (t % 120 < 60 ? 12 : 4) * pr * pr).run(7200), n1 = sw.changes.filter((c) => c[0] < 1800).length, n2 = sw.changes.filter((c) => c[0] > 5400).length;
  assert.ok(n2 < n1 && sw.changes.length < 130, `${n1} changes in the first half hour, ${n2} in the last, ${sw.changes.length} in two hours (it was 108 an hour)`);
  // a load that sits just between two steps: every sequence of frame times ends in a steady ratio
  for (const k of [3, 5, 6.5, 7, 8, 9, 10, 11, 14, 20, 40]) {
    const h = governor(gpu(k)).run(3600), late = h.changes.filter((c) => c[0] > 300);
    assert.deepEqual(late, [], `load ${k}: the ratio still changed after five minutes: ${JSON.stringify(h.changes)}`);
    assert.ok(h.changes.length <= 6, `load ${k}: ${h.changes.length} changes`);
  }
});

test('a step down that does not help is undone: a browser held at 30 fps or a slow processor keeps the full picture', () => {
  // 33 ms a frame whatever the ratio
  const g = governor(() => 33.3).run(3600);
  assert.equal(g.PRG.pr, 1.5);
  // each try is a step down taken back 3 s later; the tries come after 2, 4, 8 ... minutes: five in the first hour
  assert.ok(g.changes.length >= 2 && g.changes.length <= 10 && g.changes.length % 2 === 0, `${g.changes.length} changes`);
  for (let i = 0; i < g.changes.length; i += 2) {
    assert.deepEqual([g.changes[i][1], g.changes[i + 1][1]], [1.25, 1.5], 'a try, taken back');
    assert.ok(g.changes[i + 1][0] - g.changes[i][0] > 2.9 && g.changes[i + 1][0] - g.changes[i][0] < 3.3);
    if (i >= 4) assert.ok(g.changes[i][0] - g.changes[i - 2][0] > 1.8 * (g.changes[i - 2][0] - g.changes[i - 4][0]), 'the tries thin out');
  }
  // the processor is the limit only now and then (20 s slow, 20 s fast, for an hour): no pair of steps for every spell
  const h = governor((pr, t) => (t % 40 < 20 ? 33.3 : 12)).run(3600);
  assert.ok(h.changes.length <= 12, `${h.changes.length} changes in an hour of slow spells`);
  assert.equal(h.PRG.pr, 1.5);
  // where lowering does help a little under a cap it is kept: 30 ms at 1.5, 24 ms below
  const j = governor((pr) => (pr > 1.3 ? 30 : 24)).run(600);
  assert.deepEqual(j.changes.map((c) => c[1]), [1.25]);
});

// The first governor of this kind took every slow spell of 2.5 s for the picture's fault. On a phone that runs at 60 fps
// at any ratio, with spells of 3 s at 30 fps that have nothing to do with the resolution (a cumulus flown through, a town
// loading), it walked the ratio down and, taking a spell after a raise for the raise failing, capped it there for good:
// spells every 40 s left the picture at 1.125 after half an hour, with 88 changes of the ratio
test('slow spells of a few seconds that are not the picture\'s fault do not move the pixel ratio', () => {
  // [seconds slow, seconds between the starts of two spells]
  for (const [on, gap] of [[3, 40], [3, 90], [7, 60], [8, 30], [10, 40], [20, 40]]) {
    const g = governor((pr, t) => (t % gap < on ? 33.3 : 16.7)).run(3600);
    assert.deepEqual(g.changes, [], `spells of ${on} s every ${gap} s`);
    assert.equal(g.PRG.pr, 1.5);
  }
  // at random, three minutes apart on average, for two hours
  for (const seed of [1, 2, 3, 4]) {
    let r = seed * 7919, until = 0, next = 60;
    const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
    const g = governor((pr, t) => { if (t >= next) { until = t + 3; next = t + 3 + 20 + rnd() * 320; } return t < until ? 33.3 : 16.7; }).run(7200);
    assert.deepEqual(g.changes, [], `seed ${seed}`);
  }
  // two spells close together are still not six seconds of running slow
  const two = governor((pr, t) => (t % 60 < 3 || (t % 60 > 5 && t % 60 < 8) ? 33.3 : 16.7)).run(1800);
  assert.deepEqual(two.changes, []);
});

// A phone whose frames take 10 ms plus 20 ms for the pixels of ratio 1.5: 33 fps at 1.5, 42 at 1.25. The step down to
// 1.25 was judged by the last half second before the check: a second of ground loading there (6 ms more a frame) had it
// undone, and with the rule that a new step needs 5 s over 52 fps, which this phone never has, it stayed at 33 fps for good
test('a step down is judged over the whole three seconds, and a phone that is never fast can still step down', () => {
  const phone = (pr) => 10 + 20 * (pr / 1.5) ** 2;
  const a = governor(phone).run(3600);
  assert.deepEqual(a.changes.map((c) => c[1]), [1.25]);
  // the same with 1.1 s of slower frames that end where the check falls
  let step = 1e9;
  const b = governor((pr, t) => { if (pr < 1.5 && step > 1e8) step = t; return phone(pr) + (t > step + 1.9 && t < step + 3.0 ? 6 : 0); }).run(3600);
  assert.deepEqual(b.changes.map((c) => c[1]), [1.25], JSON.stringify(b.changes));
  assert.ok(1000 / phone(b.PRG.pr) > 41);
  // and a spell that does undo a step (the whole three seconds slow) only delays the next try: the lock runs out
  let t1 = 1e9;
  const c = governor((pr, t) => { if (pr < 1.5 && t1 > 1e8) t1 = t; return t < t1 + 4 ? 33.3 : phone(pr); }).run(600);
  assert.deepEqual(c.changes.map((x) => x[1]), [1.25, 1.5, 1.25]);
  assert.ok(c.changes[2][0] - c.changes[1][0] > 119 && c.changes[2][0] - c.changes[1][0] < 135, 'two minutes later it tries again, and now it helps');
});

test('the menu, a pause, the seconds after a start or a jump and single long frames do not move the pixel ratio', () => {
  // not flying: 100 ms frames for a minute
  const m = governor(() => 100); m.flying = false; m.run(60);
  assert.deepEqual(m.changes, []); assert.equal(m.PRG.slow, 0);
  // a start: the first 8 s are not judged, however slow (the ground is loading); then the flight runs well
  let t0 = 0;
  const s = governor((pr, t) => (t - t0 < 7.5 ? 90 : 14));
  s.run(60); assert.deepEqual(s.changes, []);
  // the same after a pause and after a jump of the aircraft in flight
  s.flying = false; s.run(5); s.flying = true; t0 = s.t; s.run(60); assert.deepEqual(s.changes, []);
  t0 = s.t; s.jump = true; s.run(60); assert.deepEqual(s.changes, []);
  // a frame of 100 ms every two seconds in a flight at 60 fps (a terrain tile is built): nothing
  let n = 0;
  const h = governor(() => (++n % 120 === 0 ? 100 : 16.7)).run(600);
  assert.deepEqual(h.changes, []);
  // but slow without a pause, it does come down after the 8 s
  const z = governor(gpu(12)); z.jump = true; z.run(40);
  assert.equal(z.changes.length >= 1 && z.changes[0][1], 1.25);
});

test('the pixel ratio stays between 1 and what it started with, whatever the frame times', () => {
  let r = 99;
  const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
  for (const cap of [1, 1.25, 1.5, 2, 0.8]) {
    // frame times that wander between 8 and 90 ms, with and without a link to the ratio; governor() checks every frame
    let lvl = 20;
    const g = governor((pr, t) => { if (rnd() < 0.002) lvl = 8 + rnd() * 60; return lvl * (0.6 + 0.4 * pr * rnd()) + (rnd() < 0.01 ? 60 : 0); }, cap);
    for (let k = 0; k < 40; k++) { g.flying = rnd() > 0.2; g.jump = rnd() > 0.7; g.run(60); }
    assert.ok(g.PRG.pr <= cap && g.PRG.pr >= Math.min(1, cap) && g.PRG.max === cap);
    if (cap <= 1) assert.deepEqual(g.changes, [], `a ratio of ${cap} cannot go anywhere`);
  }
  // frame(): it hands the real frame time over (the clamped time step would hide every frame under 20 fps), and sets the
  // renderer's ratio when the governor changes it
  const set = [], { sim } = loop();
  sim.renderer.setPixelRatio = (v) => set.push(v);
  sim.PRG.pr = sim.PRG.max = sim.PRG.prev = 1.5;
  sim.state = 'fly';
  let t = 0;
  for (let k = 0; k < 600; k++) sim.frame((t += 16.7));          // 8 s that are not judged, then a little of a good flight
  for (let k = 0; k < 110; k++) sim.frame((t += 80));            // then 12 fps for nine seconds
  assert.ok(sim.PRG.ft > 0.07, `the governor saw frames of ${(sim.PRG.ft * 1000).toFixed(0)} ms`);
  assert.deepEqual(set.slice(0, 1), [1.25]);
});

// ------------------------------------------------------------------ rain and snow
// GLSL cannot run in node, and the drops exist only in their vertex shader. This runs the text of such a shader: plain
// statements with float, vec2..4 and mat3, no branches or loops. It is as strict as GLSL ES 3.0 about what this shader could
// get wrong: a number without a point is an int and does not mix with floats, vectors of different sizes do not mix, a name
// is declared before it is used, a division by zero, smoothstep with its edges reversed and a root of a negative number
// throw. glsl(src) returns run(values), which returns all variables after main(). more: functions of the test's own.
function glsl(src, more = {}) {
  const toks = src.match(/\d+\.\d*|\d+|[A-Za-z_]\w*|[-+*/]=|[<>=]=|[-+*/<>=?:;,.(){}]/g); let i = 0;
  const eat = (t) => { if (toks[i] !== t) throw new SyntaxError(`expected ${t}, found ${toks.slice(i, i + 6).join(' ')}`); i++; };
  const TY = ['float', 'vec2', 'vec3', 'vec4', 'mat3'], size = (v) => (typeof v === 'number' ? 1 : v.length), need = (ok, what) => { if (!ok) throw new TypeError(what); };
  const each = (f, ...v) => { if (typeof v[0] === 'number' && typeof v[1] !== 'object') return f(...v); const n = Math.max(...v.map(size)); need(v.every((u) => size(u) === n || size(u) === 1), 'sizes do not match'); return n === 1 ? f(...v) : Array.from({ length: n }, (_, k) => f(...v.map((u) => (size(u) === 1 ? u : u[k])))); };
  const dot = (a, b) => { need(size(a) === size(b), 'dot'); return a.reduce((s, x, k) => s + x * b[k], 0); };
  const mul = (a, b) => { const n = Math.sqrt(size(a)); if (n <= 2) return times(a, b); need(size(b) === n, 'matrix * vector'); return b.map((_, r) => b.reduce((s, x, c) => s + a[c * n + r] * x, 0)); };
  const FN = {
    mod: (a, b) => each((x, y) => x - y * Math.floor(x / y), a, b), length: (a) => Math.hypot(...a), dot, min: (a, b) => each(Math.min, a, b), max: (a, b) => each(Math.max, a, b),
    clamp: (x, a, b) => each((u, l, h) => Math.min(Math.max(u, l), h), x, a, b), mix: (a, b, k) => each((x, y, t) => x + (y - x) * t, a, b, k),
    smoothstep: (a, b, x) => { need(a < b, 'smoothstep edges'); return smoothstep(a, b, x); }, sqrt: (x) => { need(x >= 0, 'root of a negative number'); return Math.sqrt(x); }, sin: Math.sin, cos: Math.cos,
    cross: (a, b) => { need(size(a) === 3 && size(b) === 3, 'cross'); return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; },
    mat3: (m) => { need(size(m) === 16, 'mat3'); return [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => m[k]); }, float: (x) => x,
    ...Object.fromEntries([2, 3, 4].map((n) => [`vec${n}`, (...v) => { const o = []; for (const u of v) if (typeof u === 'number') o.push(u); else o.push(...u); if (o.length !== n) need(false, `vec${n} of ${o.length}`); return o; }])), ...more,
  };
  const two = (f) => (a, b) => {
    if (typeof a === 'number') return typeof b === 'number' ? f(a, b) : b.map((y) => f(a, y));
    if (typeof b === 'number') return a.map((x) => f(x, b));
    need(a.length === b.length, 'sizes do not match'); return a.map((x, k) => f(x, b[k]));
  };
  const times = two((x, y) => x * y);
  const OP = { '+': two((x, y) => x + y), '-': two((x, y) => x - y), '*': mul, '/': (a, b) => each((x, y) => { need(y !== 0, 'division by zero'); return x / y; }, a, b), '<': (a, b) => a < b, '>': (a, b) => a > b };
  const known = new Set(['position', 'viewMatrix', 'projectionMatrix', 'gl_Position', 'gl_FragColor']), decl = { uniform: [], attribute: [], varying: [] };
  const list = () => { const a = []; eat('('); while (toks[i] !== ')') { a.push(expr()); if (toks[i] === ',') i++; } eat(')'); return a; };
  const atom = () => {
    const t = toks[i++]; let e;
    if (t === '(') { e = expr(); eat(')'); } else if (t === '-') { const a = atom(); return (v) => OP['*'](-1, a(v)); }
    else if (/^\d/.test(t)) { need(t.includes('.'), `${t} is an int`); const x = Number(t); e = () => x; }
    else if (toks[i] === '(') { need(FN[t], `no function ${t}`); const f = FN[t], a = list(); e = (v) => f(...a.map((x) => x(v))); }
    else { need(known.has(t), `${t} is not declared`); e = (v) => v[t]; }
    while (toks[i] === '.') { const o = e, k = [...toks[i + 1]].map((c) => ('xyzw'.includes(c) ? 'xyzw' : 'rgba').indexOf(c)); i += 2; e = (v) => { const a = o(v); need(k.every((q) => q < size(a)), 'swizzle'); return k.length === 1 ? a[k[0]] : k.map((q) => a[q]); }; }
    return e;
  };
  const bin = (ops, next) => () => { let a = next(); while (ops.includes(toks[i])) { const f = OP[toks[i++]], l = a, r = next(); a = (v) => f(l(v), r(v)); } return a; };
  const cmp = bin(['<', '>'], bin(['+', '-'], bin(['*', '/'], atom)));
  const expr = () => { const c = cmp(); if (toks[i] !== '?') return c; i++; const a = expr(); eat(':'); const b = expr(); return (v) => (c(v) ? a(v) : b(v)); };
  while (decl[toks[i]]) { const k = toks[i], ty = toks[i + 1], n = toks[i + 2]; need(TY.includes(ty), ty); decl[k].push(n); known.add(n); i += 3; eat(';'); }
  for (const t of ['void', 'main', '(', ')', '{']) eat(t);
  const body = [], set = new Set();
  while (toks[i] !== '}') {
    const ty = TY.includes(toks[i]) && toks[i + 1] !== '(' ? toks[i++] : null, n = toks[i++], part = toks[i] === '.' ? 'xyz'.indexOf(toks[(i += 2) - 1]) : -1, op = toks[i++], e = expr(); eat(';');
    need(ty ? !known.has(n) : known.has(n), `${n}: declared twice or not at all`); need(!decl.uniform.includes(n) && !decl.attribute.includes(n), `${n} is read only`); known.add(n); set.add(n);
    const want = ty && { float: 1, vec2: 2, vec3: 3, vec4: 4, mat3: 9 }[ty];
    body.push((v) => {
      let x = e(v); const old = part < 0 ? v[n] : v[n][part]; if (op !== '=') x = OP[op[0]](old, x);
      if (size(x) !== (want || (old === undefined ? size(x) : size(old)))) need(false, `${n} gets a value of size ${size(x)}`); if (!(typeof x === 'number' ? Number.isFinite(x) : x.every(Number.isFinite))) need(false, `${n} is not finite`);
      if (part < 0) v[n] = x; else (v[n] = [...v[n]])[part] = x;
    });
  }
  const run = (values) => { const v = { ...values }; for (const f of body) f(v); return v; };
  return Object.assign(run, { decl, set });
}

// The game's drops in a weather preset over ground at 300 m, the camera at `cam`, looking along `look`, on a screen w x h.
// step(dt) runs updatePrecip(); drops(m) runs the vertex shader of rain or snow for every drop that is drawn and gives, for
// those that show (of every n-th drop, to save time): head and tail (world, from the camera), the corners on the screen (pixels), their strength and colour
function precip(preset, { vel = V(0, 0, 0), cam = V(41000, 500, -63000), look = V(0, 0, -1), state = 'fly', view = 1, ac = {}, light: L = 1, night = 0, land = null, w = 1280, h = 720, touch = true } = {}) {
  const camera = new THREE.PerspectiveCamera(62, w / h, 0.08, 84000); camera.position.copy(cam); camera.lookAt(cam.clone().add(look)); camera.updateMatrixWorld(true);
  const landL = { position: V(0, 0, 0), target: { position: V(0, 0, 0) } }; if (land) { landL.position.copy(cam).add(land.at); landL.target.position.copy(landL.position).addScaledVector(land.dir, 100); }
  let r = 7; const math = Object.create(Math, { random: { value: () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 4294967296 } });
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxWindAt', 'PN', 'PBOX', 'PAH', 'prA', 'PU', 'drops', 'rain', 'snow', 'PRM', 'updatePrecip', 'clamp', 'V3'], {
    THREE, Math: math, conv: 0, ...quality(touch), camera, scene: { add() {} }, surface: () => ({ h: 300 }), S: { vel }, AC: ac, state, view, _wv: V(0, 0, 0),
    // (the lamps' scale is that of the picture before, whatever the lens is now: the drops must not go by it)
    GLOW: { uScale: { value: h / 2 / Math.tan(rad(31)) } }, renderer: { domElement: { width: w, height: h } }, TOD: { light: L, night }, landOn: !!land, landL,
  });
  Object.assign(sim.WX.c, sim.wxTarget(sim.WXP[preset], 300));
  sim.step = (dt) => sim.updatePrecip(dt, camera.position, sim.WX.c.rain, sim.WX.c.snow, sim.TOD.light);
  sim.runs = new Map([sim.rain, sim.snow].map((m) => [m, glsl(m.material.vertexShader)]));
  sim.drops = (m, every = 1) => {
    const run = sim.runs.get(m), g = m.geometry, P = g.attributes.position, E = g.attributes.e, out = [];
    const base = { viewMatrix: camera.matrixWorldInverse.elements, projectionMatrix: camera.projectionMatrix.elements };
    for (const [k, u] of Object.entries(m.material.uniforms)) base[k] = u.value.isVector3 ? u.value.toArray() : u.value;
    for (let q = 0; q < g.drawRange.count / 6; q += every) {
      const one = (k) => { const n = g.index.array[q * 6 + [0, 1, 2, 5][k]]; return run({ ...base, position: [P.getX(n), P.getY(n), P.getZ(n)], e: [E.getX(n), E.getY(n)] }); }, v = [one(0)];
      if (v[0].gl_Position[2] === 2 && v[0].gl_Position[3] === 1) continue;   // put outside the picture: not drawn
      v.push(one(1), one(2), one(3));
      out.push({ q, head: V(...v[0].q), tail: V(...v[2].q), f: v[0].f, a: v.map((o) => o.vC[3]), li: v.map((o) => o.li), col: v.map((o) => o.vC.slice(0, 3)), clip: v.map((o) => o.gl_Position), px: v.map((o) => [(o.gl_Position[0] / o.gl_Position[3] * 0.5 + 0.5) * w, (0.5 - o.gl_Position[1] / o.gl_Position[3] * 0.5) * h]) });
    }
    return out;
  };
  sim.size = [w, h]; sim.step(0);
  return sim;
}
// the share of the screen under the quads of all drops, each counted for itself (overdraw), clipped at the near plane and the edges
function covered(sim, m) {
  const [w, h] = sim.size; let sum = 0;
  for (const d of sim.drops(m)) {
    let poly = [0, 1, 3, 2].map((k) => d.clip[k]);
    for (const side of [(p) => p[2] + p[3], (p) => p[3] - p[0], (p) => p[3] + p[0], (p) => p[3] - p[1], (p) => p[3] + p[1]]) {
      const o = [];
      poly.forEach((a, k) => { const b = poly[(k + 1) % poly.length], x = side(a), y = side(b); if (x >= 0) o.push(a); if (x >= 0 !== y >= 0) o.push(a.map((c, n) => c + (b[n] - c) * x / (x - y))); });
      poly = o; if (!poly.length) break;
    }
    const s = poly.map((p) => [p[0] / p[3] * w / 2, p[1] / p[3] * h / 2]); let A = 0;
    s.forEach((a, k) => { const b = s[(k + 1) % s.length]; A += a[0] * b[1] - a[1] * b[0]; });
    sum += Math.abs(A) / 2;
  }
  return sum / (w * h);
}

const HOVER = V(0, 0, 0), KMH900 = V(0, 0, -250);
test('rain and snow are quads that hold up in the shader at any speed: finite, declared, never through the cabin, a small share of the screen', () => {
  for (const [p, vel, look, ac = {}] of [['rain', HOVER, V(0, 0, -1)], ['rain', V(0, 0, -70), V(0, 0, -1), { heli: true }], ['rain', V(0, 0, -70), V(0, 0, -1), { jet: true }], ['storm', V(20, -3, -60), V(0, 0, -1)], ['storm', KMH900, V(0, 0, -1)], ['storm', KMH900, V(1, 0, 0.1)], ['storm', HOVER, V(0.1, -1, 0)], ['snow', HOVER, V(0, 0, -1)], ['snow', KMH900, V(0, 0, -1)]]) {
    const sim = precip(p, { vel, look, ac }), clear = ac.heli || ac.jet ? 2.6 : 1.3, m = p === 'snow' ? sim.snow : sim.rain, run = sim.runs.get(m), what = `${p} at ${vel.length().toFixed(0)} m/s`;
    assert.ok(m.visible && (m === sim.snow ? sim.rain : sim.snow).visible === false, what);
    // the two halves fit together: every uniform the shader names is there, every varying is written, every corner has its data
    for (const u of run.decl.uniform) assert.ok(u in m.material.uniforms, `${u} is not among the uniforms`);
    for (const u of run.decl.varying) assert.ok(run.set.has(u), `${u} is not written`);
    for (const u of run.decl.attribute) assert.ok(m.geometry.attributes[u], `${u} is no attribute`);
    assert.equal(m.geometry.drawRange.count, Math.round(sim.PN * (sim.WX.c.rain || sim.WX.c.snow)) * 6);
    assert.ok(m.geometry.drawRange.count <= m.geometry.index.count && m.material.side === THREE.DoubleSide && !m.material.depthWrite);
    const D = sim.drops(m);   // (a value that is not finite, or an undefined operation, throws in here)
    assert.ok(D.length > 300, `${what}: ${D.length} drops`);
    for (const d of D) {
      const t = d.tail.clone().sub(d.head), k = Math.min(Math.max(-d.head.dot(t) / t.lengthSq(), 0), 1);
      assert.ok(d.head.clone().addScaledVector(t, k).length() > clear, `${what}: a streak passes ${d.head.clone().addScaledVector(t, k).length().toFixed(2)} m from the eye`);
      for (const a of d.a) assert.ok(a >= 0 && a <= 0.95);
    }
    const c = covered(sim, m);
    assert.ok(c > 0.002 && c < 0.12, `${what}: the quads cover ${(100 * c).toFixed(1)} % of the screen`);
  }
});

// The streak is what the drop does in the eye of the camera: its fall in the wind less the camera's motion
test('streaks fall in a hover and come at the windscreen at speed; flakes are round at rest and stream past; the view from the wayside stands still', () => {
  const dir = (sim, m) => { const D = sim.drops(m, 100), d = D[0].tail.clone().sub(D[0].head); return { len: d.length(), way: d.normalize().negate() }; };
  for (const p of ['rain', 'storm', 'snow']) for (const vel of [HOVER, V(0, 0, -70), KMH900]) for (const [state, view, rides] of [['fly', 1, 1], ['fly', 0, 1], ['pause', 1, 1], ['fly', 2, 0], ['crash', 0, 0], ['menu', 0, 0]]) {
    const sim = precip(p, { vel, state, view }), m = p === 'snow' ? sim.snow : sim.rain, w = sim.wxWindAt(200, 500, V(0, 0, 0)), s = m === sim.snow ? 0.8 : 1;
    const want = V(w.x * s, m === sim.snow ? -1.3 : -9, w.z * s).addScaledVector(vel, -rides), { len, way } = dir(sim, m), what = `${p}, ${vel.length()} m/s, ${state}, view ${view}`;
    assert.ok(way.distanceTo(want.clone().normalize()) < 1e-3, `${what}: the drops go ${way.toArray().map((x) => x.toFixed(2))}`);
    const most = m === sim.snow ? [0.02, 0.04, 4] : [0.07, 1.1, 8];
    assert.ok(Math.abs(len - Math.min(Math.max(want.length() * most[0], most[1]), most[2])) < 1e-3, `${what}: a streak of ${len.toFixed(2)} m`);
  }
  // the helicopter in a hover: on the screen the head of nearly every raindrop is under its tail, and the streak has a length
  const rain = precip('rain'), R = rain.drops(rain.rain).filter((d) => d.clip.every((c) => c[3] > 1)), mid = (d, k) => (d.px[k][1] + d.px[k + 1][1]) / 2;
  const fall = R.filter((d) => mid(d, 0) > mid(d, 2) + 5).length; assert.ok(fall > 0.9 * R.length, `${fall} of ${R.length} streaks fall`);
  // a flake with no wind: about as wide as long (they are seen askew towards the edges of the screen)
  const still = precip('snow'); still.WX.c.we = still.WX.c.wn = 0; still.step(0);
  for (const d of still.drops(still.snow).filter((q) => q.clip.every((c) => c[3] > 1 && Math.abs(c[0]) < c[3] && Math.abs(c[1]) < c[3]))) {
    const W = Math.hypot(d.px[0][0] - d.px[1][0], d.px[0][1] - d.px[1][1]), L = Math.hypot((d.px[0][0] + d.px[1][0] - d.px[2][0] - d.px[3][0]) / 2, mid(d, 0) - mid(d, 2));
    assert.ok(L > 0.6 * W && L < 1.8 * W, `a flake ${W.toFixed(1)} x ${L.toFixed(1)} pixels`);
  }
  // a streak that points at the eye exactly is a dot, not nothing and not a number out of range
  const sim = precip('rain', { vel: V(0, 0, -70) }), m = sim.rain, run = sim.runs.get(m), v = { uB: [56, 56, 56], uC: [0, 0, 0], uOf: [28, 28, 28], uR: [0, 0, 70], uT: 0, uA: 0.5, uPx: 0.001, uLp: [0, 0, 0], uLd: [0, 0, -1], uLi: 0, uNr: 1.3, uZ: 1, viewMatrix: new THREE.Matrix4().elements, projectionMatrix: sim.camera.projectionMatrix.elements };
  const c = [[-1, -1], [-1, 1]].map((e) => run({ ...v, position: [0, 0, 1 - 10 / 56], e })); assert.deepEqual(c[0].q, [0, 0, c[0].q[2]]); assert.ok(Math.abs(c[0].c[0] - c[1].c[0]) > 0.01);
});

// The field stood at the wind times the time since the page was loaded: after ten minutes a climb of 5 m moved the rain by
// metres, and the drops fell on while the game was paused
test('drops move with the air and nothing else, whatever the wind did before; paused they hang where they are, and are still drawn', () => {
  const B = 56, at = (sim, m) => new Map(sim.drops(m, 4).map((d) => [d.q, d.head.clone().add(sim.camera.position)]));
  // of the drops that show both times, those that came round the box at its other side aside, all must have gone the way `move`
  const same = (a, b, move, what) => { let n = 0, k = 0; for (const [i, p] of a) { const o = b.get(i); if (!o) continue; k++; if (o.distanceTo(p.clone().add(move)) < 0.02) n++; } assert.ok(k > 0.4 * a.size && n > 0.95 * k, `${what}: ${n} of ${k} drops are where the air took them`); };
  for (const p of ['rain', 'storm', 'snow']) {
    const sim = precip(p, { vel: V(0, 0, -40) }), m = p === 'snow' ? sim.snow : sim.rain, cam = sim.camera.position;
    for (let k = 0; k < 12000; k++) sim.step(0.05);   // ten minutes
    sim.PU.uT.value = 0; const a = at(sim, m), y = cam.y;
    // a climb of 5 m and a wind that changes, within a twentieth of a second
    cam.y += 5; sim.camera.updateMatrixWorld(true); sim.WX.c.we += 3; sim.step(0.05); sim.PU.uT.value = 0;
    same(a, at(sim, m), m.material.uniforms.uR.value.clone().add(sim.S.vel).multiplyScalar(0.05), `${p}, climbing`);
    cam.y = y; sim.camera.updateMatrixWorld(true); sim.step(0);
    // paused: a second of frames, and the player looks round
    for (const state of ['pause', 'map']) {
      sim.state = 'fly'; sim.step(0); const b = at(sim, m), t = sim.PU.uT.value; sim.state = state;
      for (let k = 0; k < 60; k++) sim.step(1 / 60);
      assert.ok(m.visible); assert.equal(sim.PU.uT.value, t); same(b, at(sim, m), HOVER, `${p}, ${state}`);
      sim.camera.rotateY(0.15); sim.camera.updateMatrixWorld(true); sim.step(1 / 60); same(b, at(sim, m), HOVER, `${p}, ${state}, looking round`);
    }
    for (const k of ['x', 'y', 'z']) assert.ok(m.material.uniforms.uOf.value[k] >= 0 && m.material.uniforms.uOf.value[k] <= B);
  }
  // the sway goes on without a jump where its clock starts again, and rain that turns to snow has each fall in its own way
  const sim = precip('snow'); sim.PU.uT.value = 20 * Math.PI - 0.001; const a = sim.drops(sim.snow); sim.step(0.002); const b = sim.drops(sim.snow);
  assert.ok(sim.PU.uT.value < 0.01 && a[0].head.distanceTo(b[0].head) < 0.05);
  sim.WX.c.rain = 0.5; sim.step(0.01);
  assert.ok(sim.rain.visible && sim.snow.visible && sim.rain.material.uniforms.uR.value.y === -9 && sim.snow.material.uniforms.uR.value.y === -1.3);
  assert.equal(sim.rain.geometry.drawRange.count, Math.round(sim.PN * 0.5) * 6); assert.equal(sim.snow.geometry.drawRange.count, Math.round(sim.PN * 0.9) * 6);
});

test('at night the landing light picks the drops in its beam out of the dark, a flash of lightning all of them; by day neither shows', () => {
  const land = { at: V(0.27, -1, -1.4), dir: V(0, -0.14, -1).normalize() };
  for (const [p, vel] of [['rain', HOVER], ['storm', V(0, 0, -60)], ['snow', V(0, 0, -60)]]) {
    const mk = (o) => { const sim = precip(p, { vel, touch: false, ...o }), m = p === 'snow' ? sim.snow : sim.rain; return { sim, m, D: sim.drops(m, 2) }; };
    const day = mk({ night: 0, land }), dark = mk({ light: 0.04, night: 1 }), lit = mk({ light: 0.04, night: 1, land });
    const sum = (D) => D.reduce((s, d) => s + d.a[0], 0);
    assert.ok(day.D.every((d) => d.li.every((x) => x === 0)), 'the light is out by day'); assert.ok(sum(dark.D) < 0.4 * sum(day.D), 'dark at night');
    let inn = 0, out = 0;
    lit.D.forEach((d, k) => {
      const r = d.head.clone().sub(land.at), ang = r.angleTo(land.dir) * 180 / Math.PI, gain = d.a[0] / dark.D[k].a[0];
      if (ang < 10 && r.length() < 30) { inn++; assert.ok(gain > 1.6, `${p}: a drop ${r.length().toFixed(0)} m ahead in the beam is ${gain.toFixed(1)} times as bright`); assert.ok(d.col[0][0] > d.col[0][2], 'in the warm colour of the lamp'); }
      if (ang > 20) { out++; assert.ok(Math.abs(gain - 1) < 1e-9, `${p}: a drop ${ang.toFixed(0)} degrees off the beam is lit`); }
    });
    assert.ok(inn >= 3 && out > 100, `${inn} drops in the beam, ${out} out of it`);
    dark.sim.WX.flash = 1; dark.sim.step(0); assert.ok(sum(dark.sim.drops(dark.m, 2)) > 0.95 * sum(day.D), 'a flash of lightning');
  }
});

// ------------------------------------------------------------------ the top of the cloud deck, lit
// The deck's top was white times the light of the hour, with a print of noise: the same from every side, grey under an
// orange sky at sunrise, and not a trace of the moon. litDeck(): the real texture (made with a canvas that only keeps its
// pixels), the real updateWeather() with the light of todStep() for the given sun and moon, and the deck's fragment shader
// run by glsl(). at(x, z) is the colour of the top there before tone mapping, lo and hi whether it falls or rises to the light
function litDeck(preset, tod, up = 1000) {
  let img; const ctx = { createImageData: (w, h) => (img = { data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
  const T = load(['cloudTex', 'LYG', 'hash2', 'clamp'], { THREE, document: { createElement: () => ({ getContext: () => ctx }) } }), tx = T.cloudTex(), C = () => new THREE.Color();
  assert.ok(tx.flipY && tx.wrapS === THREE.RepeatWrapping && tx.colorSpace === THREE.NoColorSpace);
  // the texture as the GPU reads it: bilinear, repeating, its first row at the far end
  const px = (i, j) => { const k = ((255 - (j & 255)) * 256 + (i & 255)) * 4; return [0, 1, 2].map((c) => img.data[k + c] / 255); };
  const texel = ([u, v]) => { const x = u * 256 - 0.5, y = v * 256 - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, q = [px(i, j), px(i + 1, j), px(i, j + 1), px(i + 1, j + 1)]; return [0, 1, 2].map((c) => (q[0][c] * (1 - a) + q[1][c] * a) * (1 - b) + (q[2][c] * (1 - a) + q[3][c] * a) * b); };
  const day = load(['todStep', 'TOD', 'TKC', 'TODP', 'todTarget', 'sunLook', 'clamp', 'lerp', 'sstep', 'C3', 'angTo', 'dirOf', 'moonDir', 'V3'], {
    THREE, conv: 0, sunDir: V(0, 0, 0), keyDir: V(0, 0, 0), sun: { color: C() }, TU: { uSpecC: { value: C() }, uLt: {}, uKy: {} }, sky: { material: { uniforms: { sunC: { value: C() }, sunP: { value: V(0, 0, 0) } } } }, renderer: {}, NIGHT: {}, settings: {}, todOver: null, S: {},
  });
  day.TOD.tgt = typeof tod === 'string' ? day.TODP[tod] : tod; day.TOD.clk = 10; day.todStep(0.016);
  const sim = deckSim(preset); sim.TOD = day.TOD; sim.keyDir = day.keyDir; sim.sun.color = day.sun.color;
  const m = sim.lyTop.material, fs = m.fragmentShader, src = fs.replace(/\/\/.*|#include.*|uniform sampler2D uTex;|if \(a < 0\.01\) discard;/g, '').replace(/if \(uLit > 0\.0\) \{([^}]*)\}/, '$1').replaceAll('texture2D(uTex, ', 'texel(');
  const run = glsl(src, { texel });
  sim.go = (d) => { sim.at(sim.WX.c.lyTop + d); const val = {}; for (const k of run.decl.uniform) { const u = m.uniforms[k].value; val[k] = typeof u === 'number' ? u : u.toArray(); } sim.shade = (x, z) => run({ ...val, vW: [x, z] }); };
  sim.go(up); sim.T = T; sim.texel = texel; sim.fs = fs;
  // the mean colour of the slopes that face the light, of those that face away, and of all
  sim.sides = () => {
    const k = sim.keyDir, l = Math.hypot(k.x, k.z), sum = { sun: [0, 0, 0, 0], off: [0, 0, 0, 0], all: [0, 0, 0, 0] }, add = (o, c) => { for (let q = 0; q < 3; q++) o[q] += c[q]; o[3]++; };
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
      const x = i * 331, z = j * 317, r = (s) => sim.shade(x + (k.x / l) * s, z + (k.z / l) * s).n, rise = (r(60) - r(-60)) / 120 * 380, c = sim.shade(x, z).gl_FragColor;
      add(sum.all, c); if (rise < -0.1) add(sum.sun, c); if (rise > 0.1) add(sum.off, c);
    }
    return Object.fromEntries(Object.entries(sum).map(([n, o]) => (assert.ok(o[3] > 100), [n, o.slice(0, 3).map((q) => q / o[3])])));
  };
  return sim;
}
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('the texture of the deck carries the slope of its own pattern, along x and z of the world', () => {
  const { texel, T } = litDeck('cloudy', 'day'), h = 6 / 256; let err = 0, sq = 0, dot = 0, n = 0;
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) {
    const u = (i * 4 + 0.5) / 256, v = (j * 4 + 0.5) / 256, g = texel([u, v]);
    for (const [c, a, b] of [[1, [u + h, v], [u - h, v]], [2, [u, v + h], [u, v - h]]]) {
      const real = (texel(a)[0] - texel(b)[0]) / (2 * h), said = (g[c] * 255 - 128) / 127 * T.LYG;
      err = Math.max(err, Math.abs(real - said)); sq += real * real; dot += real * said; n++;
    }
  }
  assert.ok(err < 0.15 && Math.sqrt(sq / n) > 1 && Math.abs(dot / sq - 1) < 0.01, `off by ${err.toFixed(3)} at most, slopes of ${Math.sqrt(sq / n).toFixed(2)}`);
});

test('from above the deck is a relief lit by the sun or the moon, orange at sunrise, and as bright at noon as it was', () => {
  for (const preset of ['cloudy', 'rain', 'storm', 'snow']) {
    const d = litDeck(preset, 'day'), s = d.sides(), flat = d.lyTop.material.uniforms.uCol.value.r * 0.99;
    assert.ok(lum(s.sun) > 1.25 * lum(s.off), `${preset}, day: the sunny sides ${lum(s.sun).toFixed(2)}, the shaded ${lum(s.off).toFixed(2)}`);
    assert.ok(Math.abs(lum(s.all) / flat - 1) < 0.15, `${preset}, day: ${lum(s.all).toFixed(2)} on average, it was ${flat.toFixed(2)}`);
    assert.ok(s.all[2] > 0.8 * s.all[0], `white by day, not ${s.all}`);
  }
  const dawn = litDeck('cloudy', 'dawn').sides();
  assert.ok(dawn.sun[0] > 2 * dawn.sun[2] && dawn.sun[0] > 1.6 * dawn.off[0], `sunrise: ${dawn.sun} towards the sun, ${dawn.off} away from it`);
  assert.ok(dawn.off[2] / dawn.off[0] > 1.5 * (dawn.sun[2] / dawn.sun[0]), 'the shadow sides are bluer');
  const moon = litDeck('cloudy', 'night').sides();
  assert.ok(lum(moon.sun) > 1.25 * lum(moon.off) && moon.sun[2] > moon.sun[0] && lum(moon.all) < 0.1, `moonlight: ${moon.sun}, ${moon.off}`);
  // no moon: dark, but no darker than the sky at the horizon, where the two meet
  const none = litDeck('cloudy', { az: 0, el: -40, maz: 0, mel: -40, mil: 0 }), k = lum(none.sides().all) / lum(none.TOD.hor.toArray());
  assert.ok(k > 1 && k < 4, `no moon: ${k.toFixed(2)} times the horizon`);
  // valley fog is flatter than a deck
  const con = (p) => { const s = litDeck(p, 'day').sides(); return lum(s.sun) / lum(s.off); };
  assert.ok(con('fog') > 1.02 && con('fog') < 0.85 * con('cloudy'));
});

test('the light on the deck does not depend on where the camera is, only the last 60 m over it go over to the grey of the mist, and its base stays a grey ceiling', () => {
  const sim = litDeck('cloudy', 'day'), u = sim.lyTop.material.uniforms, c = sim.WX.c, get = () => [...u.uSunC.value.toArray(), ...u.uAmb.value.toArray()];
  const far = get(); assert.equal(u.uLit.value, 1);
  sim.go(20); assert.ok(sim.sun.intensity < 0.5 * sim.TOD.keyI, 'the light that reaches the camera is dimmed there');
  assert.deepEqual(get(), far);
  let prev = null;
  for (let d = 90; d >= 10; d -= 0.5) { sim.go(d); const l = lum(sim.shade(1234, 777).gl_FragColor); if (prev != null) assert.ok(Math.abs(l - prev) < 0.02, `a step at ${d} m`); prev = l; }
  sim.go(10); const o = sim.shade(1234, 777); assert.ok(sim.lyTop.visible && u.uLit.value < 0.05, 'where the plane dissolves in the mist it is as it always was');
  o.gl_FragColor.slice(0, 3).forEach((q) => assert.ok(Math.abs(q - u.uCol.value.r * (0.84 + 0.3 * o.n)) < 0.01));
  // from below: the base is drawn, without the relief
  sim.at(c.lyBot - 200); assert.ok(sim.lyBot.visible); assert.equal(sim.lyBot.material.uniforms.uLit.value, 0);
  // two texture reads as before, both ahead of the discard and outside the branch (their mip level needs the neighbours)
  assert.equal(sim.fs.split('texture2D(').length, 3);
  assert.ok(sim.fs.lastIndexOf('texture2D(') < sim.fs.indexOf('discard') && sim.fs.indexOf('discard') < sim.fs.indexOf('if (uLit > 0.0)'));
});

test('the relief of the deck does not jump while the weather goes over from fog to an overcast', () => {
  const sim = litDeck('fog', 'day'), u = sim.lyTop.material.uniforms, to = sim.WX.c.lyTop + 400, c = sim.WX.c;
  let prev = null, first = 0;
  for (let b = -3000; b <= 1600; b += 10) { c.lyBot = b; sim.WX.t = { ...c }; sim.at(to); const r = u.uRe.value; if (prev != null) assert.ok(r >= prev && r - prev < 0.02 * r, `base at ${b} m`); else first = r; prev = r; }
  assert.ok(prev > 3 * first);
});

// ------------------------------------------------------------------ the 256 steps of the screen
// The night sky's gradient was drawn in bands: 8 bits a colour, nothing between two steps. The noise is evaluated from the
// shader text as JavaScript; a picture is what the screen makes of it, rounded to whole steps
test('the night sky has no bands: its steps are mixed pixel by pixel, in place, and whole steps stay as they are', () => {
  const { T } = shaderSetup(), chunk = T.ShaderChunk.dithering_fragment;
  const m = /^gl_FragColor\.rgb \+= (.*);$/.exec(chunk); assert.ok(m, chunk);
  assert.ok(!/uniform|uT|time|#if/i.test(chunk), 'nothing in it changes from frame to frame');
  const fract = (x) => x - Math.floor(x), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const noise = new Function('fract', 'dot', 'vec2', 'gl_FragCoord', `return ${m[1]};`), at = (x, y) => 255 * noise(fract, dot, (a, b) => [a, b], { xy: [x + 0.5, y + 0.5] });
  let sum = 0, lo = 1, hi = -1; const N = 256, bins = new Array(8).fill(0);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = at(x, y); sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v); bins[Math.floor((v + 0.5) * 8)]++; }
  assert.ok(Math.abs(sum) / (N * N) < 0.002 && lo >= -0.5 && hi < 0.5, `mean ${sum / (N * N)}, from ${lo} to ${hi} steps`);
  for (const b of bins) assert.ok(Math.abs(b / (N * N) - 1 / 8) < 0.005, 'evenly spread');
  // a colour that is a whole step (the instruments, the screens) is not touched
  for (const c of [0, 1, 40, 255]) for (let x = 0; x < 50; x++) assert.equal(Math.round(Math.min(Math.max(c + at(x, 7), 0), 255)), c);
  // the blue of the sky, 32 down to 14, over 1080 rows (60 rows a step): the mean of 8 x 8 pixels is within a quarter of a
  // step of the true colour everywhere; without the noise it is half a step off, over many rows
  const worst = (nz) => { let w = 0; for (let y0 = 0; y0 < 1080; y0 += 8) for (let x0 = 0; x0 < 64; x0 += 8) { let e = 0; for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) { const c = 32 - y / 60; e += Math.round(c + (nz ? at(x, y) : 0)) - c; } w = Math.max(w, Math.abs(e / 64)); } return w; };
  assert.ok(worst(false) > 0.4 && worst(true) < 0.25, `${worst(false).toFixed(2)} and ${worst(true).toFixed(2)} of a step`);
});
test('sky, terrain, water, objects, cloud deck and cumulus all end with the dither, once, after the haze', () => {
  const inc = '#include <dithering_fragment>', { src } = index(), last = (s, what) => {
    assert.equal(s.split(inc).length, 2, `${what}: ${s.split(inc).length - 1} times`);
    assert.ok(!/gl_FragColor|#include/.test(s.slice(s.indexOf(inc) + inc.length)), `${what}: something is drawn after it`);
    assert.ok(s.indexOf(inc) > s.indexOf('<colorspace_fragment>') && s.indexOf('<colorspace_fragment>') > 0, what);
  };
  // (terrain and water are one Lambert material)
  for (const k of ['basic', 'lambert', 'phong', 'standard', 'physical']) { last(THREE.ShaderLib[k].fragmentShader, k); assert.ok(THREE.ShaderLib[k].fragmentShader.indexOf('<fog_fragment>') < THREE.ShaderLib[k].fragmentShader.indexOf(inc)); }
  const frag = (from) => { const a = src.indexOf('fragmentShader: `', src.indexOf(from)) + 17; return src.slice(a, src.indexOf('`', a)); };
  for (const [what, from] of [['sky', 'const sky = new THREE.Mesh('], ['cumulus', 'const csMat = '], ['cloud deck', 'function lyMat()']]) last(frag(from).replace('${HZ_GLSL}', ''), what);
  assert.ok(!/dithering:/.test(src), 'no material asks for three\'s own');
});

// Rivers come out of the alpha of the two road textures, which the shader reads anyway
test('the terrain shader takes the rivers from the road textures without another read, and roads stay on top of them', async () => {
  const { fs, water } = await terrain(), { src } = index();
  // reads in the whole shader, as before the rivers (a pixel takes about half of them; three's own map comes on top)
  const reads = fs.match(/texture2D\(\s*u?\w+/g).map((r) => r.slice(10));
  assert.equal(reads.filter((r) => r === 'uRN').length, 1); assert.equal(reads.filter((r) => r === 'uRF').length, 1);
  assert.equal(reads.filter((r) => /^u(RN|RF|Det[CRW]?|Rel)$|^map$/.test(r)).length, 16, `reads: ${reads}`);
  const at = ['float rvM = 0.0;', 'if (wN > 0.0) rn = texture2D(uRN, P / 4096.0);', 'rvM = mix(', 'rdM = clamp(core + rail', '* (1.0 - rvM);', 'wm = max(wm, rvM) * (1.0 - rdM);'].map((t) => fs.indexOf(t));
  assert.ok(at.every((p, k) => p > (k ? at[k - 1] : 0)), `order in the shader: ${at}`);
  assert.ok(water.includes('wm = max(wm, rvM) * (1.0 - rdM);'));
  // the far formula, as arithmetic: dry ground is dry, a stream of half a texel shows, a covered texel is all water
  const f = /rvM = mix\(clamp\(\(1\.0 - rf\.a\) \* ([\d.]+) - ([\d.]+), 0\.0, 1\.0\) \* wF, mix\(smoothstep\(0\.5 - vw, 0\.5 \+ vw, rvN\), rvN, clamp\(vw \* 3\.0 - 0\.25, 0\.0, 1\.0\)\), wN\);/.exec(fs);
  assert.ok(f, 'the share of river is worked out in another way than this test reads');
  const far = (a) => Math.min(1, Math.max(0, (1 - a) * f[1] - f[2]));
  assert.ok(far(1) === 0 && far(0.99) === 0 && far(0.5) > 0.6 && far(0.3) > 0.99 && far(0) === 1);
  // the textures start as dry land (opaque) and take the canvas with its colours multiplied by alpha
  const { rdLayer } = load(['rdLayer'], { THREE, ...quality(true), renderer: { capabilities: { getMaxAnisotropy: () => 4 }, initTexture(t) { this.px = Array.from(t.image.data.slice(-8)); } }, document: { createElement: () => ({ getContext: () => ({}) }) } });
  const Ly = rdLayer(512); assert.equal(Ly.tex.premultiplyAlpha, true);
  assert.ok(src.includes('new Uint32Array(2048 * 2048).fill(0xff000000).buffer'));
});

// The colour of a river came from the share of water at the terrain's vertices, which along the Sava jumps between 0.3 and 1: 16
// changes between dark and bright green in 5 km. The shader's own lines as arithmetic
test('a river keeps about one colour along its course, and by the sea it is no turquoise shore; lakes and the sea are as they were', async () => {
  const { water } = await terrain(), vec3 = (...a) => a, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const line = (re) => { const m = re.exec(water); assert.ok(m, String(re)); return m[1]; };
  const SH = line(/, sh = (.*), sk = /), SK = line(/, sk = (.*);/), SK2 = line(/\bsk \*= (.*);/);
  const f = new Function('smoothstep', 'sn', 'rvM', 'vLC', 'vWP', `const sh = ${SH}; let sk = ${SK}; sk *= ${SK2}; return { sh, sk }; `), at = (share, rvM, y) => f(smoothstep, 1, rvM, { x: share }, { y });
  // the green of the deep colour, as the two lines of the shader mix it
  assert.ok(water.includes('(0.6 + 0.2 * sk) * sh) * (1.0 + (0.7 + 0.8 * sk) * sh);'));
  const green = (share, rvM, y) => { const { sh, sk } = at(share, rvM, y), [a, b] = y > 40 ? [0.105, 0.2] : [0.06, 0.24]; return (a + (b - a) * (0.6 + 0.2 * sk) * sh) * (1 + (0.7 + 0.8 * sk) * sh); };
  for (const y of [300, 25, 2]) {
    const g = []; for (let s = 0.3; s <= 1; s += 0.02) g.push(green(s, 1, y));
    const c = Math.max(...g) / Math.min(...g); assert.ok(c < (y > 40 ? 1.4 : 1.8), `a river at ${y} m: ${Math.min(...g).toFixed(3)} to ${Math.max(...g).toFixed(3)}`);
    assert.ok(Math.max(...g) < 0.15, `a river at ${y} m is bright green: ${Math.max(...g).toFixed(2)}`);
  }
  assert.equal(at(0.3, 1, 2).sk, 0, 'whitecaps on a stream');
  for (const [s, y] of [[0.6, 1], [0.8, 1], [1, 1], [0.7, 300]]) { const o = at(s, 0, y); assert.equal(o.sh, 1 - smoothstep(0.58, 0.95, s)); assert.equal(o.sk, 1 - smoothstep(3, 12, y)); }
  assert.equal(at(1, 1, 1).sk, 1, 'where a river runs on into the sea the sea stays as it is');
});

// Alpha 0 is a river, and a texture without a copy in memory comes back from a lost context as zeros: all land within 14 km was water
test('after a lost graphics context the road atlas starts from dry land again and the relief is made anew', () => {
  const up = [];
  const env = { THREE, ...quality(true), document: { createElement: () => ({ getContext: () => ({}) }) }, TU: { uRel: { value: new THREE.DataTexture(null, 2, 1, THREE.RGFormat, THREE.UnsignedByteType) } }, relData: () => ({ D: new Uint8Array([1, 2, 3, 4]), w: 2, h: 1 }),
    renderer: { capabilities: { getMaxAnisotropy: () => 4 }, initTexture(t) { const d = t.image.data; up.push({ t, v: t.version, d: d && [...d.slice(-4)], dry: !!d && d.length === 2048 * 2048 * 4 && new Uint32Array(d.buffer).every((b) => b === 0xff000000) }); } } };
  const sim = load(['rdLayer', 'RLN', 'RLF', 'glBack'], env), { RLN, RLF } = sim;
  assert.ok(up.length === 2 && up.every((u) => u.dry), 'the atlas starts dry');
  for (const L of [RLN, RLF]) { L.slots.fill(7); L.job = { sl: 1 }; }
  const v = up.map((u) => u.v); up.length = 0; sim.glBack();
  assert.deepEqual(up.map((u) => u.t), [RLN.tex, RLF.tex, env.TU.uRel.value]);
  assert.ok(up[0].dry && up[1].dry && up[0].v > v[0] && up[1].v > v[1], 'uploaded again as dry land'); assert.deepEqual(up[2].d, [1, 2, 3, 4]);
  for (const L of [RLN, RLF]) { assert.ok(L.slots.every((s) => s === -1) && L.job === null && L.tex.image.data === null); }
  assert.equal(env.TU.uRel.value.image.data, null);
  // after three.js's own handler, which the renderer has put on the same canvas before
  const { src } = index(); assert.ok(src.indexOf("canvas.addEventListener('webglcontextrestored', glBack);") > src.indexOf('new THREE.WebGLRenderer({ canvas'));
});

// ------------------------------------------------------------------ the picture behind the menu, the dialogs and the map
// frame() drew the whole scene at the display's rate in every state, also under the menu's card, a dialog or the map
test('behind the menu, in pause and after a crash a phone draws 30 pictures a second and a desktop all, behind the map both 15, in flight all', () => {
  for (const hz of [60, 90, 120]) {
    for (const [st, isTouch, want] of [['fly', true, hz], ['menu', true, 30], ['menu', false, hz], ['pause', true, 30], ['pause', false, hz], ['map', true, 15], ['map', false, 15], ['crash', true, 30], ['crash', false, hz]]) {
      const { sim, S, log } = loop({ isTouch }), ts = times(hz * 4, 1000 / hz, 0.02), what = `${st} at ${hz} Hz${isTouch ? '' : ' with a mouse'}`;
      if (st === 'crash') S.crashed = true;
      sim.state = st;
      for (const t of ts) sim.frame(t);
      const n = log.frames.length / 4;
      assert.ok(Math.abs(n - want) <= 0.5, `${what}: ${n} pictures a second, not ${want}`);
      // the controller is read on every tick, and the world is still built on those that are not drawn
      assert.equal(log.pads, ts.length, what);
      assert.equal(log.built, ts.length - log.frames.length, what);
      // the clock of what moves behind the dialog (live traffic, clouds) keeps the real time
      const sum = log.dts.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 4) < 0.12, `${what}: ${sum.toFixed(2)} s passed of 4`);
      if (st !== 'fly') assert.equal(log.steps, 0, what);
    }
  }
  // the fireball of a crash is drawn in full, and the switch for comparing draws all
  const a = loop(); a.sim.state = 'crash'; a.S.crashed = true; a.sim.boom = {};
  for (const t of times(60, 1000 / 60)) a.sim.frame(t);
  assert.equal(a.log.frames.length, 60);
  const b = loop(); b.sim.state = 'pause'; b.sim.window.__noIdle = true;
  for (const t of times(60, 1000 / 60)) b.sim.frame(t);
  assert.equal(b.log.frames.length, 60);
});

test('a pause, a resume and a resize are drawn on the very next tick, and the flight goes on where it stood', () => {
  const { sim, S, log, drawn, untouched } = loop(), T = 1000 / 60;
  let t = 0;
  const tick = (n) => { for (let k = 0; k < n; k++) sim.frame((t += T)); };
  sim.state = 'fly'; tick(30);
  for (const how of ['button', 'controller', 'forgotten']) for (const wait of [1, 2, 3, 4, 57]) {
    let n = log.frames.length; const steps = log.steps;
    sim.state = 'pause'; tick(1);
    assert.equal(log.frames.length, n + 1, 'the pause is drawn at once');
    tick(wait);
    assert.equal(log.steps, steps);
    n = log.frames.length;
    const from = drawn().pos.clone(), v = S.vel.length();
    // resume() sets the clock in an event handler between two ticks, or inside padFrame(), later than the time of that tick
    if (how === 'button') { sim.state = 'fly'; sim.last = t + 5; } else if (how === 'controller') {
      const old = sim.padFrame; sim.padFrame = () => { sim.state = 'fly'; sim.last = t + 3; sim.padFrame = old; };
    } else sim.state = 'fly';   // even with the clock left behind there is no burst
    tick(1);
    assert.equal(log.frames.length, n + 1, `${how}: the flight is drawn at once`);
    const lim = how === 'forgotten' ? 0.05 : T / 1000, d = drawn().pos.distanceTo(from);
    assert.ok(d <= v * lim + 1e-6, `${how}, after ${wait} ticks: jumped ${d.toFixed(2)} m on the first frame`);
    assert.ok(log.steps - steps <= Math.ceil(lim * 120) + 1, `${how}: ${log.steps - steps} steps in one frame`);
    tick(5); untouched(how);
  }
  // resize() empties the canvas and the state drawn with it
  sim.state = 'map'; tick(2); const n = log.frames.length;
  sim.drawnS = ''; tick(1);
  assert.equal(log.frames.length, n + 1);
  const { src, main } = index(), d = main.byName.get('resize');
  assert.match(src.slice(d.from, d.to), /drawnS = ''/);
});

test('the slower pictures behind a dialog move the pixel ratio neither down nor up', () => {
  const { sim } = loop(), set = []; let t = 0;
  sim.renderer.setPixelRatio = (v) => set.push(v);
  sim.PRG.pr = 1.25; sim.PRG.max = 1.5;
  const run = (st, s, ms) => { sim.state = st; for (const end = t + s * 1000; t < end;) sim.frame((t += ms)); };
  for (let k = 0; k < 12; k++) { run('menu', 60, 1000 / 60); run('fly', 12, 21); run('pause', 60, 1000 / 60); run('fly', 12, 21); run('map', 60, 1000 / 90); run('fly', 12, 21); }
  assert.deepEqual(set, []);
  assert.ok(sim.PRG.slow === 0 && sim.PRG.fast === 0 && Math.abs(sim.PRG.ft - 0.021) < 1e-3);
});

test('what is built on a tick that is not drawn: all of the world round the camera, nothing grown', () => {
  const calls = {}, note = (k) => (...a) => { calls[k] = a; };
  const sim = load(['buildOn'], { surface: () => ({ h: 300 }), updateTerrain: note('terrain'), updateRoads: note('roads'), updateTrees: note('trees'), updateHouses: note('houses'), tshUpdate: note('shadows'),
    updateTall: note('tall'), updateBridges: note('bridges'), updateStreetLights: note('lights') });
  const cp = V(10, 800, 20); sim.buildOn(cp);
  assert.deepEqual(calls, { terrain: [cp, 6], roads: [cp], trees: [cp, 500, 0], houses: [cp, 500, 0], shadows: [cp], tall: [cp], bridges: [cp], lights: [cp] });
});

// ------------------------------------------------------------------ the camera
// updateCamera() with the game's own cam, setView() and basis() on a real three.js camera, over flat ground at height 0
function camRig({ state = 'fly', AC = {}, S = {}, ...stubs } = {}) {
  const camera = new THREE.PerspectiveCamera(62, 2, 1, 1000), log = { sized: 0 };
  const sim = load(['updateCamera', 'setView', 'cam', 'camLag', 'camHead', 'flyLens', 'buffet', 'view', 'VIEWN', '_cq', '_f', 'basis', 'V3', 'clamp', 'sstep', 'HA'], {
    THREE, window: {}, innerWidth: 1000, innerHeight: 500, camera, state, toast() {}, sizeLabels() { log.sized++; }, surface: () => ({ h: 0 }),
    rig: { cockpit: {}, hide: [] }, AC: { cam: 17, span: 11, eye: [-0.27, 0.56, -0.62], ...AC },
    S: { pos: V(0, 1000, 0), vel: V(0, 0, -50), q: new THREE.Quaternion(), ground: false, crashed: false, nz: 1, ball: 0, stall: 1, ias: 50, rwy: null, ...S }, ...stubs,
  });
  // the eye in the cabin, relative to AC.eye
  const eye = () => camera.position.clone().sub(sim.S.pos).applyQuaternion(sim.S.q.clone().invert()).sub(V(...sim.AC.eye));
  // where the aircraft is in the view: metres to the right of its middle, up, and away
  const seen = () => { camera.updateMatrixWorld(); return sim.S.pos.clone().applyMatrix4(camera.matrixWorldInverse); };
  // t seconds at fps, the aircraft moved by its speed; each(dt) runs before every picture
  const run = (t, fps, each = () => {}) => { for (let i = 0, n = Math.round(t * fps); i < n; i++) { each(1 / fps, i); sim.S.pos.addScaledVector(sim.S.vel, 1 / fps); sim.updateCamera(1 / fps); } };
  return { sim, S: sim.S, cam: sim.cam, camera, log, eye, seen, run };
}

test('in the cockpit the head sinks with the load, the same at any frame rate, and stays in the cabin whatever the load', () => {
  const sink = {};
  for (const fps of [30, 60, 120]) {
    const c = camRig(); c.sim.setView(1); c.run(0.2, fps);
    assert.ok(c.eye().length() < 1e-9, 'level flight at 1 g: the eye is where the type has it');
    c.S.nz = 4; c.run(0.1, fps); const part = c.eye().y;
    c.run(2, fps); sink[fps] = [part, c.eye().y];
    assert.ok(c.eye().y < -0.018 && c.eye().y > -0.023, `4 g: ${c.eye().y} m`);
  }
  for (const fps of [30, 60]) for (const k of [0, 1]) assert.ok(Math.abs(sink[fps][k] - sink[120][k]) < 1e-4, `${fps} fps: ${sink[fps]}, 120 fps: ${sink[120]}`);
  // spikes of the load, full slip, one hard touchdown on another: never further than 5 cm, the view never nods over 1.5 degrees
  const c = camRig(); c.sim.setView(1); c.run(0.1, 60); let far = 0, nod = 0, step = 0, was = c.eye();
  c.run(20, 60, (dt, i) => {
    c.S.nz = [1, 9, -6, 40, 1, -40, 1e6, 0][(i >> 3) % 8]; c.S.ball = i % 50 < 25 ? 9 : -9; if (i % 37 === 0) c.cam.hv = -0.6;
    if (!i) return;
    const e = c.eye(); far = Math.max(far, e.length()); nod = Math.max(nod, Math.abs(new THREE.Euler().setFromQuaternion(c.camera.quaternion, 'YXZ').x + 0.09)); step = Math.max(step, e.distanceTo(was)); was = e;
  });
  assert.ok(far > 0.02 && far < 0.05 && nod < rad(1.5) && step < 0.012, `up to ${far} m, ${nod} rad, ${step} m in a frame`);
});

test('a touchdown jolts the head by its sink rate and dies away; grass shakes the seat a little, a paved runway does not', () => {
  const jolt = (vs, fps) => { const c = camRig({ S: { ground: true, rwy: { paved: true }, vel: V(0, 0, -30) } }); c.sim.setView(1); c.run(0.1, fps); c.cam.hv = -0.2 * Math.min(vs, 3); let low = 0; c.run(1, fps, () => { low = Math.min(low, c.eye().y); }); return [low, c.eye().y]; };
  const [soft] = jolt(0.5, 60), [hard, left] = jolt(3, 60);
  assert.ok(soft < -0.001 && soft > -0.004 && hard < -0.012 && hard > -0.017 && Math.abs(left) < 1e-4, `${soft}, ${hard}, left ${left}`);
  assert.ok(Math.abs(jolt(3, 30)[0] - jolt(3, 120)[0]) < 0.002);
  const roll = (rwy, v) => { const c = camRig({ S: { ground: true, rwy, vel: V(0, 0, -v) } }); c.sim.setView(1); let m = 0; c.run(2, 60, (dt, i) => { if (i) m = Math.max(m, c.eye().length()); }); return m; };
  assert.ok(roll({ paved: true }, 30) < 1e-9); assert.ok(roll(null, 0) < 1e-9);
  for (const rw of [null, { paved: false }]) { const m = roll(rw, 30); assert.ok(m > 0.0015 && m < 0.0027, `grass: ${m} m`); }
});

// the camera hung rigidly on the aircraft's place: every gust shook the world, and the kick of the reheat could not be seen
test('the chase camera trails an accelerating aircraft, holds still behind a steady one and turns no horizon for it', () => {
  const at = {};
  for (const fps of [30, 60, 120]) {
    const c = camRig(); c.sim.setView(0); c.run(1, fps);
    const rest = c.seen(), look = c.camera.quaternion.clone();
    c.run(1, fps); assert.ok(c.seen().distanceTo(rest) < 1e-9, 'steady flight moves nothing');
    // 1 g ahead: the aircraft draws away; and back to its place when the push is over
    c.run(3, fps, (dt) => { c.S.vel.z -= 9.81 * dt; }); at[fps] = rest.z - c.seen().z;
    assert.ok(at[fps] > 0.4 && at[fps] < 0.62, `1 g ahead: ${at[fps]} m`);
    c.run(4, fps); assert.ok(c.seen().distanceTo(rest) < 1e-3, 'back in its place');
    // a 3 m/s gust to the side: the aircraft moves in the frame, smoothly, and the view does not turn
    c.S.vel.x += 3; let far = 0, step = 0, was = c.seen();
    c.run(3, fps, (dt, i) => { if (!i) return; const p = c.seen(); far = Math.max(far, p.x - rest.x); step = Math.max(step, p.distanceTo(was)); was = p; });
    assert.ok(far > 0.15 && far < 0.35 && step < 3.1 / fps, `gust: ${far} m, ${step} m in a frame`);
    assert.ok(c.camera.quaternion.angleTo(look) < 1e-6, 'the camera turned');
  }
  assert.ok(Math.abs(at[30] - at[120]) < 1e-3, `${at[30]} m at 30 fps, ${at[120]} m at 120`);
  // however hard the pull, however near the camera: an eighth of its distance at most
  const c = camRig(); c.sim.setView(0); c.cam.dist = 8; let far = 0;
  c.run(6, 60, (dt, i) => { c.S.vel.applyAxisAngle(V(0, 1, 0), 2 * dt); c.S.vel.y = i % 90 < 45 ? 60 : -60; c.sim._cv.set(0, 0, 0); if (i) far = Math.max(far, c.sim.camLag(0).length()); });
  assert.ok(far > 0.5 && far < 1, `${far} m`);
});

test('the trail of the chase camera in a steady roll does not tremble with uneven frames', () => {
  const c = camRig(); c.sim.setView(0); let lo = 9, hi = 0, r = 12345, t = 0;
  for (let i = 0; i < 400; i++) {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0; const dt = r % 3 ? 1 / 60 : 1 / 30; t += dt;
    c.S.q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -2 * dt)); c.sim.updateCamera(dt);
    if (t > 2) { const a = c.cam.q.angleTo(c.S.q); lo = Math.min(lo, a); hi = Math.max(hi, a); }
  }
  assert.ok(lo > 0.45 && hi - lo < 0.01, `trails by ${lo} to ${hi} rad`);
});

test('after a start, a change of view or the menu the camera has nothing left to catch up with, and in the pause it stands still', () => {
  for (const v of [0, 1]) {
    const c = camRig(); c.sim.setView(v); c.run(2, 60, (dt) => { c.S.vel.x += 20 * dt; c.S.nz = 5; });
    // paused in a pull, shaking at the stall: not a hair's breadth, whatever time goes by
    c.S.stall = -0.1; c.run(0.2, 60); const p = c.camera.position.clone(), q = c.camera.quaternion.clone();
    for (const st of ['pause', 'map']) { c.sim.state = st; for (let i = 0; i < 30; i++) c.sim.updateCamera(0.066); assert.ok(c.camera.position.distanceTo(p) < 1e-9 && c.camera.quaternion.angleTo(q) < 1e-6, `view ${v}: moved in the ${st}`); }
    c.S.stall = 1;
    const put = () => { c.S.pos.set(5000, 900, -7000); c.S.vel.set(60, 0, 0); c.S.nz = 1; c.S.q.setFromAxisAngle(V(0, 1, 0), -Math.PI / 2); };
    for (const [what, go] of [['a start', () => { put(); c.cam.fresh = true; }], ['a change of view', () => { put(); c.sim.setView(v); }], ['the menu', () => { c.sim.state = 'menu'; c.sim.updateCamera(0.016); put(); }]]) {
      c.sim.state = 'fly'; c.run(1, 60, (dt) => { c.S.vel.y += 30 * dt; c.S.nz = 6; }); go(); c.sim.state = 'fly';
      c.sim.updateCamera(1 / 60); const a = v ? c.eye() : c.seen(); c.run(1, 60); const b = v ? c.eye() : c.seen();
      assert.ok(a.distanceTo(b) < 1e-6, `view ${v}, after ${what}: still moved ${a.distanceTo(b)} m`);
    }
  }
});

test('the shake of the stall goes by the clock, not by the frame, and keeps its size', () => {
  const at = (fps) => { const c = camRig({ S: { stall: -1 } }); c.sim.setView(1); let far = 0; const out = []; c.run(1, fps, (dt, i) => { if (!i) return; const e = c.eye(); far = Math.max(far, Math.abs(e.x), Math.abs(e.y), Math.abs(e.z)); }); out.push(far, c.eye()); return out; };
  const [far, a] = at(120), [, b] = at(30);
  assert.ok(far > 0.007 && far <= 0.0101, `${far} m`);
  assert.ok(a.distanceTo(b) < 1e-9, 'the same second, the same place');
});

// The view along the way had the 62 degree lens of the other views: a Cessna was a tenth of the picture high most of the time, a fighter
// a twentieth. And where to stand was judged by camera.position, which on coming back to this view was still the last view's: one
// picture from the old place, however far away, which also sent the terrain there
test('the view along the way keeps the aircraft at a quarter of the picture through a pass, with a lens that moves smoothly', () => {
  for (const [id, span, v, low] of [['c172', 11, 55, 0.18], ['a320', 35.8, 140, 0.18], ['ef', 10.95, 240, 0.11], ['uh60', 16.36, 8, 0.2]]) for (const aspect of [2, 0.46]) for (const fps of [30, 60]) {
    const c = camRig({ AC: { span }, S: { vel: V(0, 0, -v) } }), base = aspect < 1 ? 74 : 62, share = []; c.camera.aspect = aspect; c.sim.setView(2);
    let fov = 0, fly = null, cuts = 0;
    c.run(30, fps, (dt, i) => {
      if (!i) return;
      const d = c.camera.position.distanceTo(c.S.pos), f = c.camera.fov;
      share.push(span / (2 * d * Math.tan(rad(f) / 2)));
      assert.ok(f >= 8 && f <= base, id + ': lens ' + f);
      if (c.cam.fly !== fly) { cuts++; fly = c.cam.fly; assert.ok(Math.abs(f - c.sim.flyLens(d)) < 1e-6, id + ': the lens is there at a cut'); }
      else assert.ok(Math.abs(f - fov) < 200 / fps, id + ': the lens jumped by ' + (f - fov));
      // the aircraft is in the middle of the picture
      const p = c.seen(); assert.ok(Math.hypot(p.x, p.y) < 1e-6 * d + 1e-6 && p.z < 0, id);
      fov = f;
    });
    share.sort((a, b) => a - b);
    assert.ok(share[0] > low && share[share.length >> 1] > 0.16 && share[share.length >> 1] < 0.32 && cuts < 12, id + ' at ' + aspect + ', ' + fps + ' fps: ' + share[0] + ' to ' + share.at(-1) + ', mostly ' + share[share.length >> 1] + ', ' + cuts + ' cuts');
    assert.ok(c.log.sized > 10, 'the labels are sized for the lens');
    // paused it stands; the other views have their own lens back at once
    c.sim.state = 'pause'; const f = c.camera.fov, at = c.camera.position.clone(); for (let i = 0; i < 20; i++) c.sim.updateCamera(0.066);
    assert.ok(c.camera.fov === f && c.camera.position.distanceTo(at) === 0);
    c.sim.state = 'fly'; const n = c.log.sized; c.sim.setView(0); assert.ok(c.camera.fov === base && c.log.sized === n + 1);
  }
});

test('coming back to the view along the way, no picture is taken from where it stood before', () => {
  const c = camRig(); c.sim.setView(2); c.run(0.5, 60); const old = c.camera.position.clone();
  c.sim.setView(0); c.S.pos.set(0, 1000, 5000); c.run(0.5, 60);   // now flying towards the old place, 5 km ahead
  c.sim.setView(2); c.sim.updateCamera(1 / 60);
  assert.ok(old.distanceTo(c.S.pos) > 4000 && c.camera.position.distanceTo(c.S.pos) < 200, c.camera.position.distanceTo(c.S.pos) + ' m away');
  // and an aircraft that is suddenly elsewhere is found in the same picture
  c.S.pos.set(0, 1000, 20000); c.sim.updateCamera(1 / 60);
  assert.ok(c.camera.position.distanceTo(c.S.pos) < 200);
});

test('back in the menu the lens of the view along the way does not stay on', () => {
  const { src, main } = index(), d = main.byName.get('toMenu');
  assert.match(src.slice(d.from, d.to), /placeStart\(curStart\); setView\(view\)/);
});

// The street lights, tall buildings and bridges were left out of it: behind the menu they took two to four times as long to
// come, in pause up to eight. Whoever builds one slice of a job a call has to be called on every tick
test('every builder that works in slices goes on with its job on the ticks that are not drawn', () => {
  const { src, main } = index(), text = (n) => { const d = main.byName.get(n); return src.slice(d.from, d.to); }, on = text('buildOn');
  const slices = [...main.byName.keys()].filter((n) => /^(update[A-Z]|tshUpdate$)/.test(n) && /\b\w*Job\.(it\.)?next\(\)/.test(text(n)));
  for (const n of ['updateTerrain', 'updateTrees', 'updateHouses', 'updateTall', 'updateBridges', 'updateStreetLights', 'tshUpdate']) assert.ok(slices.includes(n), n + ' is not found among ' + slices);
  for (const n of slices) assert.ok(on.includes(n + '(cp'), n + ' stands still on the ticks that are not drawn');
});

// The drops fill a box of 56 m ahead of the camera, for the 62 degree lens. Under the long lens of the view along the way (8 degrees)
// hardly a drop of them was left in the picture, and a streak was pictures high: uZ draws them as the lens of the other views would
test('rain and snow look the same through the long lens of the view along the way, and fall straight past that standing camera', () => {
  for (const preset of ['rain', 'snow']) for (const [w, h] of [[1280, 720], [400, 870]]) {
    const base = w < h ? 74 : 62, sim = precip(preset, { vel: V(0, 0, -240), view: 2, w, h }), m = sim[preset], camera = sim.camera;
    // the picture of every 20th drop: the corners of its quad in pixels, and how strong it is
    const at = (view, fov) => {
      sim.view = view; camera.fov = fov; camera.updateProjectionMatrix(); sim.step(0);
      return sim.drops(m, 20);
    };
    const want = at(2, base); assert.ok(m.visible && sim.PU.uZ.value === 1 && want.length > 20, `${preset}: ${want.length} drops`);
    for (const fov of [40, 20, 8]) {
      const got = at(2, fov); assert.equal(got.length, want.length);
      assert.ok(Math.abs(sim.PU.uZ.value - Math.tan(rad(fov / 2)) / Math.tan(rad(base / 2))) < 1e-12);
      got.forEach((d, k) => d.px.forEach((p, c) => {
        const q = want[k].px[c];
        assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1e-9 * (1 + Math.hypot(q[0], q[1])) && Math.abs(d.a[c] - want[k].a[c]) < 1e-9, `${preset}, lens ${fov}: a corner at ${p}, not ${q}`);
      }));
      // that camera stands: the streak is the fall in the wind alone
      const r = m.material.uniforms.uR.value; assert.ok(Math.abs(r.y - (preset === 'rain' ? -9 : -1.3)) < 1e-9 && r.length() < 30, `${preset}: a streak of ${r.length()} m/s`);
    }
    // the views that fly along keep their own picture, the closer lens of a fighter's cabin too
    at(1, 54); assert.equal(sim.PU.uZ.value, 1); assert.ok(m.material.uniforms.uR.value.length() > 230);
  }
});

// Along a river the shallows were damped only inside the drawn band, and the mesh's own water beside it was a bright stripe with a
// sharp edge, twice as green: 36 m wide along the Sava below Litija, 72 m along the Drava at Maribor
test('the mesh\'s water beside a river has the river\'s colour, for one more read in shallow water only; lakes keep their shallows', async () => {
  const { fs, water } = await terrain(), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const near = /if \(vLC\.x < ([\d.]+)\) rvM = max\(rvM, clamp\(\(1\.0 - textureLod\(uRF, P \/ 32768\.0, (\d)\.0\)\.a\) \* ([\d.]+), 0\.0, 1\.0\) \* rvF\);/.exec(water);
  assert.ok(near, 'nothing tells the water beside a river from a lake'); const top = +near[1], lod = +near[2], gain = +near[3];
  // the one read more, inside the water block, after the share of water is worked out and before the shallows are
  assert.equal(fs.match(/textureLod\(/g).length, 1); assert.equal(fs.split('rvF = wF;').length, 2);
  assert.ok(water.indexOf('wm = max(wm, rvM)') < water.indexOf('if (wm > 0.0)') && water.indexOf('if (wm > 0.0)') < near.index && near.index < water.indexOf(', sh = '));
  const line = (re) => re.exec(water)[1], f = new Function('smoothstep', 'sn', 'rvM', 'vLC', 'vWP', `const sh = ${line(/, sh = (.*), sk = /)}; let sk = ${line(/, sk = (.*);/)}; sk *= ${line(/\bsk \*= (.*);/)}; return { sh, sk }; `), at = (share, rvM, y) => f(smoothstep, 1, rvM, { x: share }, { y });
  const green = (share, rvM, y) => { const { sh, sk } = at(share, rvM, y), [a, b] = y > 40 ? [0.105, 0.2] : [0.06, 0.24]; return (a + (b - a) * (0.6 + 0.2 * sk) * sh) * (1 + (0.7 + 0.8 * sk) * sh); };
  // water that is not asked has none of it: open lakes and the open sea
  for (const s of [top, 1]) for (const y of [300, 1]) assert.deepEqual(at(s, 1, y), at(s, 0, y));
  // (at the worst place of the texels it holds for 50 m beside a wide river, further out it fades into the shallows without an edge)
  // a straight river: its share in the texels of that level (16 m by 2 to the lod), read d m from its middle, wherever the texels lie
  const T = 16 * 2 ** lod, beside = (w, d) => { let lo = 1; for (let o = 0; o < T; o += 4) { const c = (k) => Math.max(0, Math.min((k + 1) * T, o + w / 2) - Math.max(k * T, o - w / 2)) / T, p = (o + d) / T - 0.5, k = Math.floor(p); lo = Math.min(lo, clamp((c(k) * (1 - p + k) + c(k + 1) * (p - k)) * gain, 0, 1)); } return lo; };
  for (const [name, w, strip, y] of [['Sava below Litija', 65, 36, 230], ['Sava below Litija', 87, 36, 230], ['Drava at Maribor', 107, 50, 250], ['the lagoon', 56, 30, 0]]) for (let d = w / 2 + 1; d <= w / 2 + strip; d += 5) for (const s of [0.55, 0.65, 0.8]) {
    const q = green(s, beside(w, d), y) / green(s, 1, y); assert.ok(q < 1.3, `${name}: ${(d - w / 2).toFixed(0)} m beside the band the water is ${q.toFixed(2)} times as green (share ${s})`);
  }
  assert.ok(green(0.55, 0, 230) / green(0.55, 1, 230) > 1.9, 'the shallows of a lake are as they were'); assert.equal(beside(65, 300), 0);
});

// ------------------------------------------------------------------ the graphics level
test("the graphics level: 'auto' goes by the touch screen, a chosen level wins, an unknown one is 'auto'", () => {
  const { gfxLevel } = load(['gfxLevel']);
  for (const touch of [true, false]) {
    assert.equal(gfxLevel('auto', touch), touch ? 1 : 2);
    for (const k of [undefined, null, '', 'ultra', 2, 'HIGH']) assert.equal(gfxLevel(k, touch), touch ? 1 : 2, `${k}`);
    ['low', 'mid', 'high'].forEach((k, i) => { assert.equal(gfxLevel(k, touch), i); assert.equal(quality(touch, k).GQ, i); assert.equal(quality(touch, k).q3(10, 20, 30), 10 * (i + 1)); });
    assert.equal(quality(touch).q3(10, 20, 30), touch ? 20 : 30);
  }
  // what the game does with the saved value as it starts
  const { src } = index(), code = src.slice(src.indexOf('const GFXK'), src.indexOf('async function fetchText'));
  const start = (settings, isTouch) => ({ GQ: new Function('settings', 'isTouch', code + '\nreturn GQ;')(settings, isTouch), gfx: settings.gfx });
  assert.deepEqual(start({ gfx: 'ultra' }, true), { GQ: 1, gfx: 'auto' });
  assert.deepEqual(start({}, false), { GQ: 2, gfx: 'auto' });   // saved by a version without the setting
  assert.deepEqual(start({ gfx: 'low' }, false), { GQ: 0, gfx: 'low' });
});

test("left to 'auto' a phone and a desktop get what they had before there was a setting, and low never asks for more than mid", () => {
  // [phone, desktop] as they stood at commit 30c6118, by isTouch
  const WAS = { n: [192, 256], SPLIT: [1, 1.3], BL_R: [2400, 4300], ZG_MS: [4, 7], ZG_R: [9000, 12500], TREE_CH: [1000, 800], TREE_R: [2500, 3400], NCL: [26, 38], SPP: [4, 5], PN: [1400, 2600], NSTAR: [1300, 1800],
    SL_R: [16000, 24000], SL_MS: [3, 5], BR_R: [7000, 10000], BR_MS: [3, 5], CAR_R: [2600, 3600], CAR_MAX: [340, 690], TRN_R: [4500, 6000], TRN_MAX: [4, 6], SHIP_R: [16000, 26000], BOAT_R: [6000, 9000], FXN: [130, 210], WASH_N: [38, 60] };
  const { src } = index(), of = (name, q) => { const m = [...src.matchAll(new RegExp(`\\b${name}(?: =|:) (q3\\([^()]*\\))`, 'g'))]; assert.equal(m.length, 1, name); return new Function('q3', `return ${m[0][1]};`)(q.q3); };
  for (const [name, [phone, desk]] of Object.entries(WAS)) {
    assert.deepEqual([of(name, quality(true)), of(name, quality(false))], [phone, desk], name);
    assert.deepEqual([of(name, quality(false, 'mid')), of(name, quality(true, 'high'))], [phone, desk], name);
  }
  for (const [text, want] of [['Math.min(devicePixelRatio || 1, q3(', [1.5, 2]], ['mapSize.setScalar(q3(', [1024, 2048]], ['tex.anisotropy = Math.min(q3(', [4, 8]]]) {
    const i = src.indexOf(text); assert.ok(i > 0, text);
    assert.deepEqual(/^[^()]*/.exec(src.slice(i + text.length))[0].split(', ').slice(1).map(Number), want, text);
  }
  const all = [...src.matchAll(/([\w.]+)?(?: =|:)? ?q3\((\d[^()]*)\)/g)].map((m) => [m[1], ...m[2].split(',').map(Number)]);
  assert.ok(all.length >= 33, `${all.length} choices`);
  for (const [name, lo, mid, hi] of all) assert.ok(lo > 0 && lo <= mid && (mid <= hi || name === 'TREE_CH'), `${name}: ${lo}, ${mid}, ${hi}`);
  assert.ok(src.includes('antialias: GQ > 0,'), 'the edges are smoothed at mid and high, as before');
});

test('a choice of the graphics level is saved and starts the game again, only from the menu and only when it changes something', () => {
  const pick = (isTouch, from, k, state = 'menu') => {
    const log = [], cls = () => { const s = new Set(); return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)), remove: (c) => log.push('show'), has: (c) => s.has(c) }; };
    const el = { children: ['auto', 'low', 'mid', 'high'].map((d) => ({ dataset: { k: d }, classList: cls() })), classList: cls() };
    const settings = { gfx: from, plane: 'pc9', start: 'LJMB:32', wx: 'storm', tod: 'dusk' };
    const sim = load(['GFXK', 'gfxLevel', 'gfxEl', 'gfxUI', 'gfxSet'], { ...(({ GQ }) => ({ GQ }))(quality(isTouch, from)), isTouch, settings, state, $: () => el, setLoad() {},
      saveSettings() { log.push('save ' + JSON.stringify(settings)); }, location: { reload() { log.push('reload'); } } });
    sim.gfxSet(k);
    return { log, settings, sel: el.children.filter((b) => b.classList.has('sel')).map((b) => b.dataset.k) };
  };
  const a = pick(true, 'auto', 'high');
  assert.deepEqual(a.log, ['save ' + JSON.stringify({ gfx: 'high', plane: 'pc9', start: 'LJMB:32', wx: 'storm', tod: 'dusk' }), 'show', 'reload'], 'saved first, with everything else as chosen');
  assert.deepEqual(a.sel, ['high']);
  // the same level under another name needs no new start
  for (const [touch, from, k] of [[true, 'auto', 'mid'], [false, 'high', 'auto'], [true, 'low', 'low']]) { const r = pick(touch, from, k); assert.ok(!r.log.includes('reload'), `${from} to ${k}`); assert.equal(r.settings.gfx, k); }
  assert.ok(pick(false, 'auto', 'mid').log.includes('reload'));
  for (const st of ['fly', 'pause', 'map', 'crash']) assert.deepEqual(pick(true, 'auto', 'low', st).log, [], st);
  assert.deepEqual(pick(true, 'auto', 'ultra').log, []);
});

test('at the low graphics level the pixel ratio can still come down, to 0.75, and goes back up to 1', () => {
  const g = governor((pr, t) => (t < 60 ? 8 + 30 * pr * pr : 12), 1, 'low').run(60);
  assert.equal(g.PRG.pr, 0.75);
  g.run(200); assert.equal(g.PRG.pr, 1);
  assert.equal(governor(gpu(40), 1).run(60).PRG.pr, 1, 'at mid a screen with the ratio 1 keeps it, as before');
});

test('the ticks that are not drawn leave the circle of houses as wide as it is', () => {
  const TU = { uHouR: { value: 900 }, uHouK: { value: 1 } };
  const sim = load(['sstep', 'clamp', 'BL_CH', 'hDL', 'hJob', 'updateHouses', 'buildOn'], { ...quality(true), TU, X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, scene: { remove() {} }, surface: () => ({ h: 0 }),
    houseGen: function* () { return [0, 1].map(() => ({ visible: false, dispose() {} })); }, updateTerrain() {}, updateRoads() {}, updateTrees() {}, tshUpdate() {}, updateTall() {}, updateBridges() {}, updateStreetLights() {} });
  const cp = { x: 20300, y: 100, z: 20450 };
  for (let k = 0; k < 100; k++) sim.updateHouses(cp, 100, 1 / 60);
  const r = TU.uHouR.value; assert.ok(r > 900);
  sim.buildOn(cp); assert.equal(TU.uHouR.value, r);   // it became NaN here, and no house was ever drawn again
});

// The least width went by the lamps' scale, which is set later in the frame: in the one picture where the view changed it was still
// that of the other lens, and the streaks flashed up 10 to 12 pixels wide (back again they were a sixth of what they should be)
test('the least width of the drops is right in the very picture in which the lens jumps', () => {
  for (const [w, h] of [[1280, 720], [400, 870]]) {
    const base = w < h ? 74 : 62, sim = precip('storm', { view: 0, w, h }), { camera, PU } = sim;
    // 1.5 pixels for rain: half of it on each side of the middle line, at depth 1, through the lens that draws
    for (const [view, fov] of [[0, base], [2, 8.3], [2, 8.4], [0, base], [2, 30], [1, 54], [2, base], [1, base]]) {
      sim.view = view; camera.fov = fov; camera.updateProjectionMatrix(); sim.step(1 / 60);
      const px = 3 * PU.uPx.value * PU.uZ.value * (h / 2 / Math.tan(rad(fov / 2)));
      assert.ok(Math.abs(px - 1.5) < 1e-9, `view ${view}, lens ${fov}: ${px.toFixed(2)} pixels`);
    }
  }
});

// The crowns in the terrain's shader are a picture for the eye that looks down on a forest from afar: sixteen by sixteen round
// cushions to a tile of 90 m. From some hundreds of metres they were 'buns on the ground', between and under the trees. Now the
// picture is drawn only where no trees stand: round the camera the groups of trees are the crowns, and the ground under them is
// the forest floor, in their shade
test('where the trees stand the ground under them is the forest floor, and the picture of crowns comes in as they shrink away', async () => {
  const { fs, sim } = await terrain(), a = fs.indexOf('if (fo > 0.02) {'), blk = fs.slice(a, fs.indexOf('// rock:', a));
  assert.ok(a > 0 && blk.length > 100 && blk.length < 1500, 'the forest block was not found');
  assert.equal(fs.split('uniform float uTreeR; uniform float uTreeK;').length, 2);
  assert.deepEqual([sim.TU.uTreeR.value, sim.TU.uTreeK.value], [1, 0], 'no trees until updateTrees says so: the picture everywhere');
  // (tz is worked out once, at the head of the block: the border of a wood needs it too)
  const m = /float tz = (uTreeK \* \(1\.0 - smoothstep\(0\.78 \* uTreeR, uTreeR, distance\(cameraPosition\.xz, P\)\)\));/.exec(fs);
  assert.ok(m && fs.split('float tz = ').length === 2 && fs.indexOf('float cw = fine * (1.0 - tz), g2 = uDetM.r;') > m.index, 'the crowns are not held back where the trees stand');
  // tz is the size of the trees there, as treeSize() and the trees' own shader have it
  const smoothstep = (p, q, x) => { const k = Math.min(1, Math.max(0, (x - p) / (q - p))); return k * k * (3 - 2 * k); };
  const tz = new Function('smoothstep', 'uTreeR', 'uTreeK', 'd', `return ${m[1].replace('distance(cameraPosition.xz, P)', 'd')};`);
  const trees = load(['clamp', 'sstep', 'TRU', 'treeSize'], { TU: sim.TU, camera: { position: { x: 0, z: 0 } } });
  assert.equal(trees.TRU.r, sim.TU.uTreeR); assert.equal(trees.TRU.k, sim.TU.uTreeK);
  for (const r of [1, 600, 1790, 2832]) for (const k of [0, 0.3, 1]) for (const d of [0, 0.5 * r, 0.78 * r, 0.9 * r, r, 3 * r]) {
    trees.TRU.r.value = r; trees.TRU.k.value = k;
    assert.ok(Math.abs(tz(smoothstep, r, k, d) - trees.treeSize(d * 0.6, d * 0.8)) < 1e-9, `${d} m of ${r} m at ${k}`);
  }
  trees.TRU.r.value = 1; trees.TRU.k.value = 0;
  // from above 1500 m no tree is drawn (k is 0): the picture everywhere, as far as the fine layers go; under full-grown trees none of it
  const cw = (dc, d, r, k) => (1 - smoothstep(2500, 9000, dc)) * (1 - tz(smoothstep, r, k, d));
  assert.equal(cw(1600, 300, 1790, 0), 1); assert.equal(cw(300, 300, 1790, 1), 0); assert.equal(cw(1300, 1300, 1790, 1), 0); assert.equal(cw(1800, 1800, 1790, 1), 1);
  assert.ok(cw(1600, 1600, 1790, 1) > 0.3 && cw(1600, 1600, 1790, 1) < 0.7); assert.ok(cw(6000, 6000, 1790, 1) > 0.3 && cw(6000, 6000, 1790, 1) < 0.7); assert.equal(cw(9000, 9000, 1790, 1), 0);
  // the floor lies in the shade of the crowns over it, by the trees that stand and by the square of the share of forest: a wood is dark
  // under its trees, a meadow with a tree here and there is not
  const shade = /diffuseColor\.rgb \*= \(1\.0 \+ fo \* \(\(c0 - 0\.5\) \* 0\.75 \+ \(c1 - 0\.5\) \* 0\.25 \+ mv \* 0\.3\)\) \* \(1\.0 - (0\.\d+) \* fo \* fo \* tz\);/.exec(blk);
  // (how dark: measured on the screen together with the trees' own TREE_K; another number needs another look)
  assert.ok(shade && +shade[1] >= 0.27 && +shade[1] <= 0.37, 'the shade of the floor');
  // one weight for the tone and for the relief, and nothing of the crowns left that goes by the distance of the fine layers alone
  assert.ok(blk.includes('if (cw > 0.0) { vec4 ct = texture2D(uDetC, P / 90.0); c0 = mix(c0, ct.r, cw); bumpW += fo * cw * (ct.gb - 0.502) * 4.5; }'));
  assert.equal(blk.split('texture2D(uDetC, P / 90.0)').length, 2); assert.doesNotMatch(blk, /bumpW \+= fo \* fine|mix\(c0, ct\.r, fine\)/);
  // in their place a grain about nothing: the floor is as bright as the crowns are on the whole, so no ring shows where they begin.
  // It is the grain of the grass, read once for both, and for a forest only where the crowns are held back: no read more in the shader
  assert.match(blk, /c0 \+= \(g2 - uDetM\.r\) \* [\d.]+ \* \(fine - cw\);/);
  assert.ok(fs.includes('if (fine > 0.0 && (gw > 0.02 || (fo > 0.02 && cw < fine))) g2 = texture2D(uDet, P / 9.0 + 0.57).r;') && m.index < a);
  assert.equal(fs.split('texture2D(uDet, P / 9.0').length, 2);
});
// Round 5. From low down open land was one green sheet, and beyond the circle of trees a wood was a dark smudge without a
// border. The shader now cuts the share of forest at its half (a firm, ragged border), draws meadows as parcels (not on an
// airfield) and shows the rows of a field and the mower's swaths to an eye low enough to tell them apart. It reads each road
// atlas only where it counts, and no texture read was added. The arithmetic below is the shader's own text, run as it stands
test('the ground: a wood has a border, meadows are parcels, rows show from low down, and no texture read was added for it', async () => {
  const { fs, sh } = await terrain();
  const G = { mix: (a, b, t) => a + (b - a) * t, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), smoothstep: (p, q, x) => { const k = Math.min(1, Math.max(0, (x - p) / (q - p))); return k * k * (3 - 2 * k); }, min: Math.min, max: Math.max, abs: Math.abs };
  const fn = (args, body) => { const f = new Function(...Object.keys(G), ...args, 'return ' + body + ';'); return (...v) => f(...Object.values(G), ...v); };
  const one = (re, what) => { const m = re.exec(fs); assert.ok(m, what + ': worked out in another way than this test reads'); return m; };
  // --- the vertices bring the airfield's share
  assert.ok(sh.vertexShader.includes('attribute vec4 lc2;') && sh.vertexShader.includes('vL2 = lc2.xyz;') && fs.includes('varying vec3 vL2;'));
  // --- the border of a wood
  const ekT = one(/float ek = ([^;]+);/, 'where the border is cut')[1], wa = one(/float wa = ([^,]+), ww = fwidth\(wa\);/, 'what is cut')[1], e = one(/float ew = ([^,]+), f2 = ([^;]+);/, 'the border');
  const ek = fn(['dc'], ekT), ew = fn(['ww'], e[1]), war = fn(['fo', 'nr', 'nm', 'mv'], wa.replace(/dL\.r/g, 'nr').replace(/uDetM\.r/g, 'nm')), f2r = fn(['fo', 'wa', 'ek', 'ew'], e[2]);
  // (nr: the large noise at the place, nm: its mean over the land; mv: its other channel less a half; ww: how much the cut
  // value changes across the pixel)
  const f2 = (fo, o = {}) => f2r(fo, war(fo, o.nr ?? 0.5, 0.5, o.mv ?? 0), ek(o.dc ?? 2000), ew(o.ww ?? 0));
  assert.ok(fs.indexOf('float wa = ') < fs.indexOf('if (vLC.w > 0.02 && vLC.w < 0.98) {') && fs.indexOf('if (vLC.w > 0.02 && vLC.w < 0.98) {') > 0, 'the change across the pixel is taken outside the branch, and the cut is for every share between none and all');
  assert.ok(f2(0.3) < 0.01 && f2(0.7) > 0.99 && Math.abs(f2(0.5) - 0.5) < 1e-9, 'a share under a third is meadow, over two thirds wood');
  for (let fo = 0.05; fo < 1; fo += 0.05) assert.ok(f2(fo + 0.05) >= f2(fo) - 1e-12);
  // ragged: both channels of the large noise move it (patches from 20 m to a kilometre: copses and clearings, no pattern of dots)
  assert.ok(f2(0.5, { nr: 0.7 }) > 0.9 && f2(0.5, { nr: 0.3 }) < 0.1 && f2(0.5, { mv: 0.4 }) > 0.8 && f2(0.5, { mv: -0.4 }) < 0.2);
  assert.ok(f2(0.2, { nr: 0.75, mv: 0.3 }) < 0.5 && f2(0.8, { nr: 0.25, mv: -0.3 }) > 0.5, 'a meadow stays a meadow and a forest a forest whatever the noise');
  // as soft as the cut value changes across the pixel (a far pixel that holds wood and meadow shows their mix), and only so:
  // where the share is the same all over a flat, far pixel, a nearly bare meadow stays one and a nearly closed wood too (with
  // the pixel's size in its place both ran to half a forest from low down)
  assert.ok(f2(0.4, { ww: 0.4 }) > 0.15 && f2(0.4, { ww: 0.4 }) < 0.45 && f2(0.4, { ww: 0 }) < 0.12);
  assert.ok(!/float ew = [^;]*fpx/.test(fs) && f2(0.05) === 0 && f2(0.95) === 1 && f2(0.25) === 0 && f2(0.75) === 1);
  // under the trees as well (they stand by the same rule, woodAt); not far away, where a coarser level averages the share
  assert.ok(!/float ek = [^;]*tz/.test(fs));
  for (const fo of [0.1, 0.4, 0.8]) { assert.equal(f2(fo, { dc: 5000 }), fo); assert.equal(f2(fo, { dc: 100 }), f2(fo, { dc: 2400 })); assert.ok(Math.abs(f2(fo, { dc: 3750 }) - (fo + f2(fo)) / 2) < 1e-9); }
  // the colour goes from the meadow's tone to the forest's by as much as the share has moved, and never darker than a forest
  // (not in a town and not on rock: those keep their own colour)
  const c = one(/diffuseColor\.rgb = max\(diffuseColor\.rgb \+ \(f2 - fo\) \* vec3\(([-\d., ]+)\) \* \(1\.0 - clamp\(vLC\.z, 0\.0, 1\.0\)\) \* \(1\.0 - rk\), vec3\(([\d., ]+)\)\);\s+fo = f2;/, 'the colour at the border');
  const dv = c[1].split(',').map(Number), floor = c[2].split(',').map(Number);
  const { PAL, lin } = load(['lin', 'hx', 'PAL']), tone = (p) => p.map((v) => lin(v * 1.06)), open = tone(PAL.m1), leaf = tone(PAL.b1), con = tone(PAL.k1), half = PAL.m1.map((v, k) => lin((v + PAL.b1[k]) / 2 * 1.06));
  for (let k = 0; k < 3; k++) {
    const wood = half[k] + 0.5 * dv[k], mead = half[k] - 0.5 * dv[k];
    assert.ok(wood > con[k] * 0.6 && wood < leaf[k] * 1.45, 'channel ' + k + ': a half wooded vertex inside the border is ' + wood.toFixed(3) + ', a forest ' + con[k].toFixed(3) + ' to ' + leaf[k].toFixed(3));
    assert.ok(Math.abs(mead / open[k] - 1) < 0.3, 'channel ' + k + ': outside it ' + mead.toFixed(3) + ', a meadow ' + open[k].toFixed(3));
    assert.ok(floor[k] > 0 && floor[k] <= leaf[k], 'the darkest it may get is a forest');
  }
  assert.equal(fs.split('texture2D(uDet, P / 2600.0').length, 2, 'the large noise is read once: for the patches, the border and the bend of the blocks');
  assert.equal(fs.match(/texture2D\(\s*u?\w+/g).filter((r) => /texture2D\(u(RN|RF|Det[CRW]?|Rel)$|texture2D\(map$/.test(r)).length, 16, 'as many reads in the shader as before');
  assert.ok(fs.includes('vec2 blk = floor((P + (dL.ar - 0.5) * 700.0) / 1200.0);'), 'the blocks of fields are bent by the large noise');
  // --- the share of fields is what the firm border leaves of it
  const crS = fn(['y', 'fo', 'w'], one(/float crS = ([^;]+);/, 'the share of fields')[1].replace(/vLC\.y/g, 'y').replace(/vLC\.w/g, 'w'));
  for (const [crop, fv] of [[0.8, 0], [0.8, 0.5], [0.5, 0.9]]) {
    const y = crop * (1 - fv);   // what tcol gives the vertex
    assert.ok(Math.abs(crS(y, fv, fv) - y) < 1e-9, 'unchanged where the border does not move the share');
    assert.ok(Math.abs(crS(y, 0, fv) - crop) < 1e-9, 'outside the wood: the whole field'); assert.equal(crS(y, 1, fv), 0, 'inside it: none');
  }
  assert.equal(crS(1, 0, 0.999), 1, 'never more than all of it');
  // --- meadows
  const g = one(/float gs = ([^;]+);\s+float op = (gs \* \(1\.0 - vL2\.z\) \* \(1\.0 - smoothstep\([\d.]+, [\d.]+, fpx\)\)), rows = ([^;]+);/, 'meadows');
  const sub = (s) => s.replace(/vLC\.z/g, 'ub').replace(/vL2\.z/g, 'af');
  const gs = fn(['fo', 'ub', 'crS', 'rk', 'ws', 'near'], sub(g[1])), op = fn(['gs', 'af', 'fpx'], sub(g[2])), rows = fn(['fpx'], g[3]);
  assert.equal(op(gs(0, 0, 0, 0, 0, 1), 0, 5), 1, 'open land near by is meadow');
  for (const [what, v] of [['a wood', gs(1, 0, 0, 0, 0, 1)], ['a town', gs(0, 0.7, 0, 0, 0, 1)], ['a field', gs(0, 0, 0.65, 0, 0, 1)], ['rock', gs(0, 0, 0, 1, 0, 1)], ['water', gs(0, 0, 0, 0, 1, 1)], ['far away', gs(0, 0, 0, 0, 0, 0)]]) assert.equal(v, 0, what + ' is no meadow');
  assert.equal(op(1, 1, 5), 0, 'an airfield is one lawn: no parcels'); assert.equal(op(1, 0, 200), 0, 'nor where a pixel covers several strips');
  assert.ok(op(1, 0, 40) === 1 && op(1, 0, 100) > 0.3 && op(1, 0, 100) < 0.9);
  // the strips: 32 to 62 m by 210 m, four tones whose mean is the meadow as it was (so nothing jumps where they fade out)
  assert.ok(fs.includes('float sw = 32.0 + 30.0 * h21(vec2(floor(q.x / 210.0), blk.x + blk.y));') && fs.includes('vec2 cell = vec2(210.0, sw)'));
  const mt = one(/vec3 mt = r < ([\d.]+) \? vec3\(([\d., ]+)\) : r < ([\d.]+) \? vec3\(([\d., ]+)\) : r < ([\d.]+) \? vec3\(([\d., ]+)\) : vec3\(([\d., ]+)\);/, 'the tones of the strips');
  const lim = [0, +mt[1], +mt[3], +mt[5], 1], tones = [mt[2], mt[4], mt[6], mt[7]].map((s) => s.split(',').map(Number));
  for (let k = 0; k < 3; k++) { const mean = tones.reduce((s, v, i) => s + v[k] * (lim[i + 1] - lim[i]), 0); assert.ok(mean > 0.93 && mean < 1.03, 'channel ' + k + ': the mean of the strips is ' + mean.toFixed(3) + ' of the meadow'); }
  assert.ok(Math.max(...tones.map((v) => v[1])) / Math.min(...tones.map((v) => v[1])) > 1.2, 'the tones can be told apart');
  // --- rows and swaths: only for an eye low enough to tell lines 3 m apart, and faint
  assert.ok(rows(0.5) === 1 && rows(0.75) === 1 && rows(1.5) > 0.1 && rows(1.5) < 0.9 && rows(2.1) === 0 && rows(30) === 0);
  const rw = one(/float rw = rows > 0\.0 \? \(abs\(fract\(q\.y \/ 3\.0\) - 0\.5\) - 0\.25\) \* ([\d.]+) \* rows : 0\.0;/, 'the rows of a field');
  const sw = one(/if \(rows > 0\.0\) diffuseColor\.rgb \*= 1\.0 \+ \(abs\(fract\(q\.y \/ 3\.0\) - 0\.5\) - 0\.25\) \* ([\d.]+) \* rows \* gs;/, 'the swaths');
  for (const a of [+rw[1], +sw[1]]) assert.ok(a * 0.25 > 0.03 && a * 0.25 < 0.1, 'lines of +-' + (a * 25).toFixed(1) + ' %: seen, and no corduroy');
  // --- and all of it is used: the strips and the rows are multiplied in, the fields go by the share the border leaves, the snow by the
  // border's share, the grass has its grain
  for (const line of ['diffuseColor.rgb *= mix(vec3(1.0), mt * eg, op);', 'fc * (0.78 + 0.22 * edge) * (1.0 + rw), clamp(cr * 0.8, 0.0, 0.75));', 'float cr = crS * near;', '(1.0 - 0.45 * fo) * (1.0 - 0.6 * rdM);', 'float gw = (1.0 - fo) * (1.0 - clamp(vLC.z * 1.5, 0.0, 1.0)) * (1.0 - rk) * (1.0 - ws);']) assert.equal(fs.split(line).length, 2, line);
  const gr = one(/gr = \(\(g1 - 0\.5\) \* ([\d.]+) \+ \(smoothstep\(0\.3, 0\.7, g2\) - 0\.5\) \* ([\d.]+)\) \* fine;/, 'the grain of the grass');
  assert.ok(+gr[1] >= 0.3 && +gr[1] <= 0.6 && +gr[2] >= 0.12 && +gr[2] <= 0.3, 'a grain that is seen from low down');
  assert.ok(fs.includes('diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * tint * (1.0 + mv * 0.28) * (1.0 + gr), gw);'));
  // --- each road atlas only where it counts, the asphalt's grain only on a road; what is not read says: nothing there
  assert.ok(fs.includes('vec4 rn = vec4(0.0, 0.0, 0.0, 1.0), rf = vec4(0.0, 0.0, 0.0, 1.0);'));
  const at = ['float wN = ', 'if (wN > 0.0) rn = texture2D(uRN, P / 4096.0);', 'if (wF > 0.0 && wN < 1.0) rf = texture2D(uRF, P / 32768.0);', 'float fw = max(fwidth(rn.r), 0.002)', 'if (core + verge + rail > 0.003) {', 'float nz = texture2D(map, P / 61.0).r;', 'vec3 asph ='].map((s) => fs.indexOf(s));
  assert.ok(at.every((p, k) => p > (k ? at[k - 1] : 0)), 'order in the shader: ' + at);
  assert.equal(fs.split('texture2D(map, P / 61.0)').length, 2);
});

// The trees stand by the border the shader draws: woodAt works it out of the same texel of the same texture, in JavaScript
test('the trees end where the ground\'s shader ends the wood: woodAt reads the same texel and cuts the share at the same place', async () => {
  const { fs, TU } = await terrain(), sim = load(['clamp', 'sstep', 'detRd', 'woodAt'], { TU }), D = TU.uDet.value.image.data, S = 256;
  // a texel as the card reads it near by, written out once more: bilinear between texel centres, wrapped
  const rd = (u, v, c) => { const x = u * S - 0.5, y = v * S - 0.5, i = Math.floor(x), j = Math.floor(y), tx = x - i, ty = y - j, g = (p, q) => D[((((q % S) + S) % S) * S + (((p % S) + S) % S)) * 4 + c] / 255; return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - ty) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * ty; };
  for (const [u, v] of [[0.3, 0.7], [0.0004, 0.9999], [-3.27, 12.5], [1, 1], [0.5 / S, 0.5 / S]]) for (const c of [0, 3]) assert.ok(Math.abs(sim.detRd(D, u, v, c) - rd(u, v, c)) < 1e-12, `texel at ${u}, ${v}`);
  assert.equal(sim.detRd(D, 0.5 / S, 0.5 / S, 0), D[0] / 255); assert.equal(sim.detRd(D, 1.5 / S, 2.5 / S, 3), D[(2 * S + 1) * 4 + 3] / 255);
  // the shader's own numbers
  const at = /vec4 dL = texture2D\(uDet, P \/ ([\d.]+) \+ ([\d.]+)\);/.exec(fs), m = /float wa = fo \+ \(dL\.r - uDetM\.r\) \* ([\d.]+) \+ mv \* ([\d.]+), ww = fwidth\(wa\);/.exec(fs), w = /float ew = ([\d.]+) \+ 0\.5 \* ww, f2 = mix\(fo, smoothstep\(0\.5 - ew, 0\.5 \+ ew, wa\), ek\);/.exec(fs);
  assert.ok(at && m && w && /float mv = dL\.a - 0\.5/.test(fs), 'the border in the shader is worked out in another way than this test reads');
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let r = 7, inside = 0, outside = 0, halfIn = 0, halfOut = 0; const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
  for (let k = 0; k < 4000; k++) {
    const x = (rnd() - 0.5) * 3e5, z = (rnd() - 0.5) * 3e5, fo = rnd(), u = x / +at[1] + +at[2], v = z / +at[1] + +at[2];
    const want = smooth(0.5 - +w[1], 0.5 + +w[1], fo + (rd(u, v, 0) - TU.uDetM.value.x) * +m[1] + (rd(u, v, 3) - 0.5) * +m[2]), got = sim.woodAt(x, z, fo);
    assert.ok(Math.abs(got - want) < 1e-9, `at ${x.toFixed(0)}, ${z.toFixed(0)} with a share of ${fo.toFixed(2)}: ${got} for the trees, ${want} in the shader`);
    if (got === 1) inside++; else if (got === 0) outside++;
    const h = sim.woodAt(x, z, 0.5); if (h > 0.9) halfIn++; else if (h < 0.1) halfOut++;
  }
  // a firm border: all but the seventh of the shares that lies in the cut itself is plainly inside or plainly outside
  assert.ok(inside > 1500 && outside > 1500 && inside + outside > 3300, `${inside} inside, ${outside} outside of 4000`);
  // a land of half woods is copses and clearings: the noise decides, and for a fair share either way
  assert.ok(halfIn > 800 && halfOut > 800, `half a share: a wood at ${halfIn} places, a meadow at ${halfOut} of 4000`);
});
