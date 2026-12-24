// Rendering: the aircraft's shadow (its depth range and bias), the pose that is drawn between two physics steps, the
// shadows that mountains cast (the sweep, its texture, its part of the shader and its updates), the sun's disc and the
// water (sea state, glitter, the terrain shader's water block), the overcast, the moon's light and the fog round them,
// and the governor of the pixel ratio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, three } from './harness.mjs';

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
function loop({ vel = V(3, -1.5, -70), w = V(0, 0, 0), ground = false } = {}) {
  const S = { pos: V(1200, 500, -3400), vel, q: new THREE.Quaternion(), w, ground, crashed: false };
  const phys = { pos: S.pos.clone(), q: S.q.clone() }, log = { steps: 0, frames: [], dts: [], fail: null };
  const turn = (q, dt) => { const a = S.w.length() * dt; if (a > 1e-9) q.multiply(new THREE.Quaternion().setFromAxisAngle(S.w.clone().normalize(), a)).normalize(); };
  let cur = [];
  const note = (name) => (dt) => { if (log.fail === name) throw new Error(`${name} failed`); cur.push({ name, pos: S.pos.clone(), q: S.q.clone() }); if (name === 'updateWorld') log.dts.push(dt); };
  const sim = load(['frame', 'poseAhead', 'poseBack', '_xp', '_dq', 'V3', 'STEP', 'acc', 'clamp', 'PRG', 'prGovern'], {
    THREE, S, performance: { now: () => 0 }, settings: { start: null }, window: {}, requestAnimationFrame() {},
    padFrame() {}, readKeys() {}, bounds() {}, MIS: { on: null }, misTick() {}, engineRpm() {},
    step(dt) { log.steps++; for (const o of [S, phys]) { o.pos.addScaledVector(S.vel, dt); turn(o.q, dt); } },
    updateBoom() {}, boom: null, updatePlane: note('updatePlane'), updateShadow: note('updateShadow'), updateCamera: note('updateCamera'), drawHud: note('drawHud'),
    updateTerrain() {}, camera: { position: V(0, 0, 0) }, updateAis() {}, updateWorld: note('updateWorld'), tshUpdate() {}, updateSea() {}, updateTraffic: note('updateTraffic'),
    updateLights: note('updateLights'), view: 1, cabinLight: note('cabinLight'), updateHUD: note('updateHUD'), sfx: { update() {} }, scene: {}, pr: 1,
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
    for (const n of ['updatePlane', 'updateShadow', 'updateCamera', 'drawHud', 'updateWorld', 'updateTraffic', 'updateLights', 'cabinLight', 'updateHUD', 'render']) assert.ok(k(n) >= 0, `${n} was not called`);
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
  for (const name of ['updatePlane', 'updateCamera', 'updateWorld', 'updateLights', 'render']) {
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
  const out = new Function('THREE', 'HZ', 'HZU', 'HZ_GLSL', 'isTouch', 'setLoad', `${code}\nreturn { CSH, TSH };`)(T, sim.HZ, sim.HZU, sim.HZ_GLSL, isTouch, () => {});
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
  assert.equal(lights, orig.replace(at, at + '\n\t\tdirectLight.color *= csSh;'));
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
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'wxVisAt', 'lyIn', 'lyMat', 'lyTop', 'updateWeather', 'updateWorld', 'worldT', 'clamp', 'sstep'], {
    THREE, conv: 0, camera, performance: { now: () => 0 }, todStep() {}, todSky() {}, strike() {}, state: 'menu', boltT: 0, bolt: {}, CSI: 0,
    TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1 }, TOP: C(), HOR: C(), _wc: C(), _wv: V(0, 0, 0),
    scene: { background: C(), fog: { color: C(), near: 0, far: 20000 } }, sky: { position: { copy() {} }, material: { uniforms: { sunV: { value: 0 } } } },
    sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() }, csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } },
    TU: { uSnow: {}, uSnowH: {}, uT: {} }, roofMat: { emissive: C() }, rain: {}, snow: {}, prG: { setDrawRange() {} }, snG: { setDrawRange() {} }, PN: 0,
    PU: { uO: { value: V(0, 0, 0) }, uF: { value: V(0, 0, 0) }, uR: { value: V(0, 0, 0) }, uT: { value: 0 }, uA: { value: 0 }, uPx: { value: 0 } }, S: { pos: V(0, 0, 0), vel: V(0, 0, 0) }, surface: () => ({ h: 300 }), renderer: { getPixelRatio: () => 1 },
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
  assert.ok(Math.abs(at(-3) - 0.2) < 0.01 && sim.keyDir.y > 0.4, `full moon at -3 degrees: ${at(-3)}`); assert.ok(Math.abs(at(-20) - 0.2) < 0.01);
  assert.ok(at(-1.75) > 0.05 && at(-1.75) < 0.15, 'half way the moon is half in');
  sim.TOD.tgt = { az: 250, el: -6, maz: 100, mel: -20, mil: 1 }; sim.TOD.clk = 10; sim.TOD.snap = true; sim.todStep(0.016);
  assert.equal(sim.TOD.keyI, 0);
  // the dusk preset from the menu (snapped) and from the pause menu (eased down from day)
  const a = tod(); a.settings.tod = 'dusk'; a.TOD.snap = true; a.todStep(0.016);
  const b = tod(); b.TOD.snap = true; b.todStep(0.016); b.settings.tod = 'dusk'; b.TOD.tgt = null; for (let k = 0; k < 60 * 120; k++) b.todStep(1 / 60);
  assert.ok(a.TOD.keyI > 0.15 && a.keyDir.y > 0, 'the snapped dusk has moonlight');
  assert.ok(Math.abs(b.TOD.keyI / a.TOD.keyI - 1) < 0.01 && b.keyDir.distanceTo(a.keyDir) < 1e-6, `eased: key light ${b.TOD.keyI}, snapped: ${a.TOD.keyI}`);
});

// GLSL leaves smoothstep(a, b, x) undefined where a >= b. Three shaders relied on it: the snowflake, the star and the
// approach flasher went from 1 to 0 by handing the edges over reversed
test('no shader calls smoothstep with its first edge at or above its second', () => {
  const src = index().src, calls = [...src.matchAll(/smoothstep\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,/g)];
  assert.ok(calls.length > 40, `only ${calls.length} calls with two numbers were found`);
  const bad = calls.filter((m) => +m[1] >= +m[2]).map((m) => src.slice(m.index, m.index + 60).replace(/\s+/g, ' '));
  assert.deepEqual(bad, []);
  // the three, turned round: 1 at the centre of a flake or a star and at the start of a flash, 0 at the rim and after it
  for (const [text, x0, x1] of [['1.0 - smoothstep(0.15, 0.5, d)', 0.1, 0.5], ['1.0 - smoothstep(0.05, 0.5, length(gl_PointCoord - 0.5))', 0.02, 0.5], ['1.0 - smoothstep(0.0, 0.07, fract(uT * 2.0 - gp.z))', 0, 0.07]]) {
    assert.ok(src.includes(text), `${text} is not in the script`);
    const f = new Function('smoothstep', 'x', `return ${text.replace(/, [^,]*\)$/, ', x)')};`);
    assert.equal(f(smoothstep, x0), 1); assert.equal(f(smoothstep, x1), 0);
  }
});

// ------------------------------------------------------------------ the pixel ratio follows the frame rate
// The game's prGovern() on a device whose frame time (ms) at pixel ratio pr and time t (s) is ms(pr, t); cap is the ratio
// it starts with (1.5 on a phone). run(seconds) flies on and notes every change of the ratio as [time, ratio].
function governor(ms, cap = 1.5) {
  const { PRG, prGovern } = load(['PRG', 'prGovern'], { pr: cap });
  const g = { PRG, t: 0, changes: [], flying: true, jump: false };
  g.run = (seconds) => {
    for (const end = g.t + seconds; g.t < end;) {
      const dt = Math.min(ms(PRG.pr, g.t) / 1000, 0.1), was = PRG.pr, r = prGovern(PRG, dt, g.flying, g.jump);
      g.t += dt; g.jump = false;
      assert.equal(r !== 0, PRG.pr !== was, 'the return value says whether the ratio changed');
      // never under 1 nor over what it started with, and in steps of an eighth from there
      assert.ok(PRG.pr >= Math.min(1, cap) && PRG.pr <= cap && Math.abs((cap - PRG.pr) * 8 - Math.round((cap - PRG.pr) * 8)) < 1e-9, `ratio ${PRG.pr} at ${g.t.toFixed(1)} s`);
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
