// The UH-60M Black Hawk: its power against the published figures, the assist's control laws (lift-off, height and speed hold, a
// coordinated turn, a soft landing), an autorotation, the vortex ring and its recovery, the touchdown's crash rules, the heliport
// starts and the landing score on a heliport. Runs the simulator's own code from app/assets/index.html (through harness.mjs) over
// flat ground in calm air, with the scene, the HUD and the sound stubbed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, three } from './harness.mjs';

const THREE = await three();
const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
const KT = 1852 / 3600; // m/s in a knot
const kt = (v) => (v / KT).toFixed(0);
const pc = (x) => `${(x * 100).toFixed(1)} %`;

// Runs the statements of main() between the declaration of `name` and the next declaration, as they are in index.html
function after(name, scope) {
  const { src, main } = index();
  const d = main.byName.get(name), next = main.decls.find((x) => x.from >= d.to);
  new Function(...Object.keys(scope), src.slice(d.to, next.from))(...Object.values(scope));
}

// The flight model with the Black Hawk, over flat ground at height elev; log keeps the toasts, the first crash, the sink rates of
// the touchdowns (as ldTouch gets them) and how often landedOk() was called
function heli({ elev = 0, assist = true } = {}) {
  const log = { toasts: [], crash: null, touch: [], landed: 0 };
  const sim = load(['G', 'PTW', 'PLANES', 'MECH', 'AC', 'fInt', 'flapIdx', 'clC', 'S', 'inp', '_f', 'gearH', 'basis', 'engineRpm', 'thAt', 'sigAt', 'dltAt', 'sosAt',
    'waveCd', 'kAt', 'jetT', 'fgtT', 'thrFor', 'turb', 'updateGust', '_va', 'step', 'airStep', 'contact', 'touchdown', 'gliderVs', 'headingQuat', 'trimA',
    'resetFlight', 'placeStart', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk',
    'PADS', 'padTop', 'padAt', 'HC', 'heliInflow', 'heliRotor', 'heliForces', 'heliVz', 'heliLever', 'heliCtl', 'heliAtt', 'heliGround', 'heliTouch', 'heliStep', 'heliTrim', 'heliInit', 'wrapPi'], {
    THREE, D, Math: Object.assign(Object.create(Math), { random: () => 0.3 }),
    buildCessna() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0 } }, conv: 0, liftAt: () => 0, groundH: () => elev,
    surface: () => ({ h: elev, water: false }), runwayAt: () => null, slopeAt: () => 0,
    sfx: { burst() {}, thump() {}, boom() {} }, toast: (m) => log.toasts.push(m), crash: (why) => { log.crash ??= why; },
    setThrUI() {}, setFlapUI() {}, setGearUI() {}, primeTerrain() {}, wxAnchor() {}, updateTrees() {}, obstacleCheck() {}, landedOk() { log.landed++; },
    ldTouch(rw, vs) { log.touch.push(vs); }, ldLift() {},
    groundStep() { throw new Error('the helicopter took the aeroplanes\' ground roll'); }, LND: null, boom: null, scene: { remove() {} },
  });
  after('PLANES', { PLANES: sim.PLANES, G: sim.G });
  after('MECH', { PLANES: sim.PLANES, MECH: sim.MECH });
  after('rwyStart', { STARTS: sim.STARTS, rwyStart: sim.rwyStart, RW: sim.RW, D, PADS: sim.PADS });
  sim.rig = { root: { visible: true } };
  sim.settings.turb = false; sim.settings.assist = assist;
  sim.log = log;
  sim.AC = sim.PLANES.find((p) => p.id === 'uh60');
  sim.elev = elev;
  const e = new THREE.Euler();
  // pitch (+ nose up), bank (+ right) and heading in degrees, the speed over the ground in m/s, the height over the ground in m
  sim.att = () => { e.setFromQuaternion(sim.S.q, 'YXZ'); return { th: (e.x * 180) / Math.PI, ph: (-e.z * 180) / Math.PI, hd: ((-e.y * 180) / Math.PI + 360) % 360 }; };
  sim.hs = () => Math.hypot(sim.S.vel.x, sim.S.vel.z);
  sim.agl = () => sim.S.pos.y - elev - sim.AC.gear;
  // secs seconds at 120 steps a second, ctl() before each; watch() after each; stops at a crash
  sim.run = (secs, ctl, watch) => {
    for (let i = 0, n = Math.round(secs * 120); i < n; i++) {
      if (ctl) ctl();
      sim.step(1 / 120);
      if (log.crash) return false;
      if (watch) watch();
    }
    return true;
  };
  // in the air at height y (over the ground at elev), flying north at v m/s, trimmed by heliInit() as a start in the air is
  sim.air = (y, v) => {
    const { S } = sim;
    sim.resetFlight();
    S.pos.set(0, y, 0); S.vel.set(0, 0, -v); S.q.set(0, 0, 0, 1); S.ground = false; S.agl = y - elev;
    sim.heliInit();
  };
  return sim;
}

// The power the rotors and the drive take in steady level flight at v m/s, as a share of the transmission's limit (its torque at
// 100 % rotor speed), and the collective that flies it
function level(sim, v, y = 0) {
  sim.air(y, v);
  return { trq: sim.S.pe / sim.AC.pxm, col: sim.S.col };
}

test('the Black Hawk hovers at about two thirds of its torque at sea level, cruises at 150 knots on 90 % and tops out near 157 knots', () => {
  const sim = heli({ elev: -3000 }), AC = sim.AC;
  assert.equal(AC.m, 7700);
  const hov = level(sim, 0);
  assert.ok(hov.trq > 0.6 && hov.trq < 0.72, `hover out of ground effect at sea level: ${pc(hov.trq)} torque`);
  assert.ok(hov.col > 0.5 && hov.col < 0.66, `the collective in that hover: ${pc(hov.col)}`);
  // the power bucket: least at 60 to 80 knots, well under the hover's
  const curve = [0, 20, 40, 60, 70, 80, 100, 120, 140, 150].map((k) => [k, level(sim, k * KT).trq]);
  const [kMin, tMin] = curve.reduce((a, b) => (b[1] < a[1] ? b : a));
  assert.ok(kMin >= 60 && kMin <= 80 && tMin < 0.45, `least power at ${kMin} kt: ${pc(tMin)}; the curve ${curve.map(([k, t]) => `${k} kt ${pc(t)}`).join(', ')}`);
  for (let i = 1; i < curve.length; i++) {
    const [k, t] = curve[i], [, t0] = curve[i - 1];
    if (k <= kMin) assert.ok(t < t0, `the power falls up to the bucket: ${curve[i - 1][0]} kt ${pc(t0)}, ${k} kt ${pc(t)}`);
    else assert.ok(t > t0, `and rises past it: ${curve[i - 1][0]} kt ${pc(t0)}, ${k} kt ${pc(t)}`);
  }
  const t150 = curve.at(-1)[1];
  assert.ok(t150 > 0.8 && t150 < 0.95, `150 kt: ${pc(t150)}`);
  // the fastest level flight on the transmission's 100 %: between 150 and 170 knots (the UH-60M's is about 159)
  let lo = 140, hi = 190;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (level(sim, m * KT).trq < 1) lo = m; else hi = m; }
  assert.ok(lo > 150 && lo < 170, `the fastest level flight at 100 % torque: ${lo.toFixed(0)} kt`);
});

test('at Kredarica (2515 m) it still hovers out of ground effect on less power than its engines give there', () => {
  const sim = heli({ elev: -3000 }), AC = sim.AC, y = 2515;
  const hov = level(sim, 0, y), avail = (AC.peng * sim.dltAt(y)) / Math.sqrt(sim.thAt(y)) / AC.pxm;
  assert.ok(avail < 1 && avail > 0.8, `what the two engines give at 2515 m: ${pc(avail)} of the transmission's limit`);
  assert.ok(hov.trq > level(sim, 0).trq, 'the thin air takes more power to hover');
  assert.ok(hov.trq < avail - 0.1, `the hover at 2515 m takes ${pc(hov.trq)}, the engines give ${pc(avail)}`);
});

test('with the assist: lift-off, the height held with the lever in the middle, the speed held, then a hover and a soft landing on the spot', () => {
  const sim = heli({ elev: 300 }), { S, HC, inp } = sim;
  sim.placeStart({ kind: 'pad', p: { x: 0, z: 0, h: 300, hdg: 0 } });
  assert.ok(S.ground && S.nr === 1 && S.col === 0, 'on the pad, the rotor at 100 %, the collective down');
  // the lever down: it stays on the ground
  S.thr = 0; sim.run(3);
  assert.ok(S.ground && !sim.log.crash, 'with the lever down it stays on its wheels');
  let maxTrq = 0, nrLo = 9, nrHi = 0;
  const watch = () => { if (!S.ground) { maxTrq = Math.max(maxTrq, S.trq); nrLo = Math.min(nrLo, S.nr); nrHi = Math.max(nrHi, S.nr); } };
  // the lever up: it climbs
  S.thr = 0.8; assert.ok(sim.run(14, null, watch), sim.log.crash);
  assert.ok(!S.ground && sim.agl() > 30, `14 s after the lever went up it is ${sim.agl().toFixed(1)} m up`);
  assert.ok(S.vel.y > 3 && S.vel.y < 7, `climbing at ${S.vel.y.toFixed(2)} m/s`);
  assert.ok(sim.hs() < 1, `straight up: ${sim.hs().toFixed(2)} m/s sideways`);
  // the lever in the middle: it stops climbing and holds that height
  S.thr = 0.5; sim.run(10, null, watch);
  const y0 = S.pos.y;
  let dy = 0;
  sim.run(20, null, () => { watch(); dy = Math.max(dy, Math.abs(S.pos.y - y0)); });
  assert.ok(dy < 1, `the height held within ${dy.toFixed(2)} m for 20 s`);
  assert.ok(sim.hs() < 1, `and the spot: ${sim.hs().toFixed(2)} m/s`);
  // the stick forward until 100 knots, then let go: the speed stays
  assert.ok(sim.run(40, () => { inp.pitch = HC.vT < 100 * KT ? -1 : 0; }, watch), sim.log.crash);
  inp.pitch = 0;
  assert.ok(Math.abs(HC.vT - 100 * KT) < 3, `the speed asked for: ${kt(HC.vT)} kt`);
  sim.run(10, null, watch);
  const v0 = sim.hs(), y1 = S.pos.y;
  let dv = 0;
  dy = 0;
  sim.run(15, null, () => { watch(); dv = Math.max(dv, Math.abs(sim.hs() - v0)); dy = Math.max(dy, Math.abs(S.pos.y - y1)); });
  assert.ok(Math.abs(v0 - 100 * KT) < 4 * KT, `cruising at ${kt(v0)} kt`);
  assert.ok(dv < 2 * KT && dy < 2, `in 15 s the speed changed by ${kt(dv)} kt and the height by ${dy.toFixed(2)} m`);
  assert.ok(S.trq > 0.38 && S.trq < 0.58, `100 kt takes ${pc(S.trq)} torque`);
  // the stick back until it stops (as a pilot sees it, not the speed asked for), then let go: it hovers on the spot
  let held = 0;
  assert.ok(sim.run(60, () => { inp.pitch = sim.hs() > 1 && held < 59 ? 1 : 0; held += 1 / 120; }, watch), sim.log.crash);
  inp.pitch = 0;
  sim.run(10, null, watch);
  assert.ok(sim.hs() < 0.5 && Math.abs(S.vel.y) < 0.5, `hovering: ${sim.hs().toFixed(2)} m/s over the ground, ${S.vel.y.toFixed(2)} m/s up`);
  const { x, z } = S.pos;
  sim.run(10, null, watch);
  const drift = Math.hypot(S.pos.x - x, S.pos.z - z);
  assert.ok(drift < 2, `the spot held within ${drift.toFixed(2)} m for 10 s`);
  // the lever down: it comes down, no faster than about 2.5 m/s, and slows to a soft touchdown
  S.thr = 0.2;
  let vMin = 0;
  assert.ok(sim.run(240, () => { if (S.ground && S.lw > 0.85) S.thr = 0; }, () => { watch(); if (!S.ground) vMin = Math.min(vMin, S.vel.y); }), sim.log.crash);
  assert.equal(sim.log.touch.length, 1, `touchdowns: ${sim.log.touch.join(', ')}`);
  const [vs] = sim.log.touch;
  assert.ok(vs < 0 && vs > -0.8, `a soft touchdown: ${vs.toFixed(2)} m/s`);
  assert.ok(vMin > -3, `the fastest descent: ${vMin.toFixed(2)} m/s`);
  assert.ok(S.ground && sim.log.landed >= 1, 'landed and stopped');
  assert.ok(maxTrq <= 1.0001, `the assist keeps the torque within the transmission's limit: at most ${pc(maxTrq)}`);
  assert.ok(nrLo > 0.97 && nrHi < 1.03, `the rotor's speed held at ${pc(nrLo)} to ${pc(nrHi)}`);
});

test('with the assist the stick held back stops it in a hover and keeps it there; it backs up only after a second; let go slow, it stops on the spot', () => {
  const sim = heli({ elev: 300 }), { S, HC, inp } = sim;
  sim.air(500, 100 * KT);
  // forward and right in the helicopter's heading (it flies north, -z), the speed along them
  const vf = () => -S.vel.z, at = () => ({ x: S.pos.x, z: S.pos.z }), from = (p) => Math.hypot(S.pos.x - p.x, S.pos.z - p.z);
  // the stick fully back at 100 knots, held until it has stopped and a little longer, as a pilot new to it would: it stops and stays
  let t = 0;
  while (t < 40 && !(t > 5 && sim.hs() < 0.5) && !sim.log.crash) { sim.run(1 / 120, () => { inp.pitch = 1; }); t += 1 / 120; }
  assert.ok(!sim.log.crash, sim.log.crash);
  assert.ok(t > 12 && t < 30, `stopped from 100 knots in ${t.toFixed(1)} s`);
  sim.run(0.6, () => { inp.pitch = 1; });
  assert.ok(sim.hs() < 0.6, `held back past the stop it stands: ${sim.hs().toFixed(2)} m/s`);
  // let go right then (2.9 kept the speed asked for, 10 m/s backwards by then, and it flew off backwards): it stays where it stopped
  inp.pitch = 0;
  const p0 = at();
  let back = 0;
  sim.run(15, null, () => { back = Math.min(back, vf()); });
  assert.ok(from(p0) < 4 && sim.hs() < 0.3, `15 s after letting go it is ${from(p0).toFixed(1)} m from where it stopped, at ${sim.hs().toFixed(2)} m/s`);
  assert.ok(back > -2, `it never backed up faster than ${(-back).toFixed(2)} m/s`);
  assert.ok(HC.hold, 'and holds the spot');
  // from the hover, the stick back: a second later it backs up, no faster than 6 m/s; let go, it stops and holds the new spot
  let v1 = 0;
  sim.run(1, () => { inp.pitch = 1; }, () => { v1 = Math.min(v1, vf()); });
  sim.run(4, () => { inp.pitch = 1; }, () => { v1 = Math.min(v1, vf()); });
  assert.ok(v1 < -1 && v1 > -6.5, `held back in a hover it backs up at up to ${(-v1).toFixed(2)} m/s`);
  inp.pitch = 0;
  sim.run(8);
  const p1 = at();
  sim.run(10);
  assert.ok(sim.hs() < 0.3 && from(p1) < 2, `let go it stops: ${sim.hs().toFixed(2)} m/s, ${from(p1).toFixed(2)} m in 10 s`);
  // a short push forward: it moves a few metres and stops by itself
  const p2 = at();
  sim.run(1, () => { inp.pitch = -1; });
  inp.pitch = 0;
  sim.run(12);
  assert.ok(from(p2) > 1 && from(p2) < 15 && sim.hs() < 0.3, `a nudge forward: ${from(p2).toFixed(1)} m, then ${sim.hs().toFixed(2)} m/s`);
  // a long push: let go, it keeps the speed (under 15 km/h it would have stopped)
  sim.run(8, () => { inp.pitch = -1; });
  inp.pitch = 0;
  sim.run(3);
  const v2 = vf();
  sim.run(10);
  assert.ok(v2 > 8 && Math.abs(vf() - v2) < 1.5, `pushed for 8 s it flies on at ${vf().toFixed(1)} m/s (${v2.toFixed(1)} 10 s before)`);
  assert.ok(!sim.log.crash, sim.log.crash);
});

test('with the assist the stick full to one side gives a balanced turn of about 30 degrees of bank at 100 knots, height and speed held', () => {
  const sim = heli({ elev: 0 }), { S, inp } = sim;
  sim.air(800, 100 * KT);
  sim.run(5);
  const y0 = S.pos.y, v0 = sim.hs(), h0 = sim.att().hd;
  let ball = 0, dy = 0;
  assert.ok(sim.run(20, () => { inp.roll = 1; }, () => { ball = Math.max(ball, Math.abs(S.ball)); dy = Math.max(dy, Math.abs(S.pos.y - y0)); }), sim.log.crash);
  const a = sim.att(), turned = (a.hd - h0 + 360) % 360;
  sim.run(10, () => { inp.roll = 1; });
  const rate = (((sim.att().hd - a.hd + 360) % 360) / 10);
  inp.roll = 0;
  assert.ok(a.ph > 25 && a.ph < 36, `the bank: ${a.ph.toFixed(1)}°`);
  assert.ok(turned > 90, `turned right ${turned.toFixed(0)}° in 20 s`);
  assert.ok(rate > 5 && rate < 9, `the rate of turn: ${rate.toFixed(1)}°/s`);
  assert.ok(ball < 0.25, `the slip ball stays in the middle: at most ${ball.toFixed(2)}`);
  assert.ok(dy < 10, `the height held within ${dy.toFixed(1)} m`);
  assert.ok(Math.abs(sim.hs() - v0) < 5 * KT, `the speed: ${kt(v0)} kt before, ${kt(sim.hs())} kt in the turn`);
  // let go: it rolls level and flies on straight
  sim.run(10);
  assert.ok(Math.abs(sim.att().ph) < 4, `rolled out to ${sim.att().ph.toFixed(1)}°`);
});

test('when the engines stop the rotor slows unless the collective goes down; then it autorotates at 90 to 110 % and 8 to 16 m/s down', () => {
  const sim = heli({ elev: 0, assist: false }), { S } = sim;
  sim.air(1500, 70 * KT);
  const c0 = S.thr;
  S.engOut = true;
  sim.run(1.5);
  assert.ok(S.nr < 0.93, `1.5 s after both engines stopped with the collective at ${pc(c0)} the rotor is at ${pc(S.nr)}`);
  S.thr = 0.05;
  assert.ok(sim.run(40), sim.log.crash);
  const ias = sim.hs();
  assert.ok(S.nr > 0.9 && S.nr < 1.1, `autorotating with the collective down the rotor turns at ${pc(S.nr)}`);
  assert.ok(S.vel.y < -8 && S.vel.y > -16, `and it comes down at ${(-S.vel.y).toFixed(1)} m/s at ${kt(ias)} kt`);
  // the rotor's speed answers the collective: up a little, it slows; down, it speeds up again
  S.thr = 0.12; sim.run(20);
  const nrUp = S.nr, vUp = S.vel.y;
  S.thr = 0; sim.run(20);
  assert.ok(S.nr > nrUp, `the collective down speeds the rotor up: ${pc(nrUp)} → ${pc(S.nr)}`);
  assert.ok(S.vel.y < vUp, `but it comes down faster: ${(-vUp).toFixed(1)} → ${(-S.vel.y).toFixed(1)} m/s`);
  assert.ok(S.nr < 1.15, `and stays short of the rotor's limit: ${pc(S.nr)}`);
});

test('a slow vertical descent from a hover gets into the vortex ring, and flying forward gets out of it', () => {
  const sim = heli({ elev: 0, assist: false }), { S, inp } = sim;
  sim.air(900, 0);
  const c0 = S.thr;
  assert.ok(sim.run(5), sim.log.crash);
  assert.ok(Math.abs(S.vel.y) < 1 && S.vrs < 0.05, `hovering by hand on ${pc(c0)} collective: ${S.vel.y.toFixed(2)} m/s, vortex ring ${S.vrs.toFixed(2)}`);
  S.thr = c0 - 0.16;
  let vrs = 0, vMin = 0;
  assert.ok(sim.run(16, null, () => { vrs = Math.max(vrs, S.vrs); vMin = Math.min(vMin, S.vel.y); }), sim.log.crash);
  assert.ok(vrs > 0.6, `in the vortex ring: ${vrs.toFixed(2)}`);
  assert.ok(vMin < -10, `falling at ${(-vMin).toFixed(1)} m/s`);
  // the collective up alone leaves it in the ring (the torque goes up, the shaking stays) ...
  {
    const s2 = heli({ elev: 0, assist: false });
    s2.air(900, 0); s2.run(5); s2.S.thr = c0 - 0.16; s2.run(16); s2.S.thr = c0 + 0.1;
    assert.ok(s2.run(6), s2.log.crash);
    assert.ok(s2.S.vrs > 0.4, `6 s with the collective up it is still in the vortex ring: ${s2.S.vrs.toFixed(2)}`);
  }
  // ... the stick forward gets it out: once it flies forward, out of its own wake, the ring is gone and the collective holds it again
  const y0 = S.pos.y;
  assert.ok(sim.run(6, () => { inp.pitch = -0.6; }), sim.log.crash);
  inp.pitch = 0; S.thr = c0 + 0.05;
  assert.ok(sim.run(10), sim.log.crash);
  assert.ok(S.vrs < 0.2, `out of the vortex ring: ${S.vrs.toFixed(2)}, flying at ${kt(sim.hs())} kt`);
  assert.ok(S.vel.y > -3, `the descent stopped: ${S.vel.y.toFixed(1)} m/s`);
  assert.ok(y0 - S.pos.y < 200, `the recovery took ${(y0 - S.pos.y).toFixed(0)} m`);
});

test('a touchdown too fast down, banked, nose down, sliding or on a steep slope is a crash; a gentle one stands', () => {
  const cases = [
    { vs: -5, why: /Pretrd pristanek \(5,0 m\/s\)/ },
    { vs: -1, bank: 0.3, why: /prevrnil na bok/ },
    { vs: -1, pitch: -0.2, why: /z nosom/ },
    { vs: -1, pitch: 0.3, why: /Rep je udaril/ },
    { vs: -1, hs: 15, why: /Prehitro ob tleh/ },
    { vs: -1, slope: 0.4, why: /prestrm/ },
    { vs: -1, water: true, why: /v vodi/ },
    { vs: -1, slope: 0.4, pad: true, why: null },
    { vs: -0.5, why: null, toast: /mehak pristanek/ },
    { vs: -1.5, why: null, toast: /dober pristanek/ },
    { vs: -3, why: null, toast: /trd pristanek/ },
  ];
  for (const c of cases) {
    const sim = heli({ elev: 0 }), { S } = sim;
    sim.air(10, 0);
    S.q.setFromEuler(new THREE.Euler(c.pitch || 0, 0, -(c.bank || 0), 'YXZ'));
    S.vel.set(c.hs || 0, c.vs, 0);
    if (c.slope) sim.slopeAt = () => c.slope;
    if (c.pad) sim.PADS.push({ pad: true, x: 0, z: 0, r: 11, name: 'Test', icao: 'H:TEST' });
    sim.basis();
    sim.heliTouch({ h: 0, water: !!c.water });
    const label = JSON.stringify(c, (k, v) => (v instanceof RegExp ? String(v) : v));
    if (c.why) { assert.match(sim.log.crash || '', c.why, label); continue; }
    assert.equal(sim.log.crash, null, label);
    assert.ok(S.ground && S.pos.y === sim.AC.gear && S.vel.y === 0, `${label}: standing on the ground`);
    assert.equal(sim.log.touch.length, 1, label);
    if (c.toast) assert.match(sim.log.toasts.at(-1), c.toast, label);
  }
});

test('the three heliports are starts for the Black Hawk only, and a pad start leaves it on the pad facing the pad\'s heading', () => {
  const sim = heli({ elev: 500 }), { S } = sim;
  const pads = sim.STARTS.filter((s) => s.kind === 'pad');
  assert.deepEqual(pads.map((s) => s.key), ['H:LUCKO', 'H:BRNIK', 'H:KRED']);
  assert.deepEqual(sim.STARTS.slice(0, 3), pads, 'the heliports come first in the list');
  for (const id of sim.PLANES.map((p) => p.id)) {
    sim.AC = sim.PLANES.find((p) => p.id === id);
    for (const s of pads) assert.equal(sim.startOk(s), id === 'uh60', `${s.key} with ${id}`);
  }
  sim.AC = sim.PLANES.find((p) => p.id === 'uh60');
  for (const p of sim.PADS) {
    assert.ok(p.h >= 500 && p.h < 501, `${p.name}: the pad's top over the ground under it: ${p.h}`);
    assert.equal(sim.padAt(p.x + p.r * 0.9, p.z), p);
    assert.equal(sim.padAt(p.x + p.r + 1, p.z), null);
    assert.equal(sim.padAt(p.x + p.r + 1, p.z, 30), p, 'with a margin (the trees and the houses keep off)');
  }
  const kred = pads.find((s) => s.key === 'H:KRED');
  sim.placeStart(kred);
  assert.ok(S.ground && !sim.log.crash);
  assert.ok(Math.hypot(S.pos.x - kred.p.x, S.pos.z - kred.p.z) < 0.01 && Math.abs(S.pos.y - kred.p.h - sim.AC.gear) < 0.01, 'in the middle of the pad');
  assert.ok(Math.abs(sim.att().hd - kred.p.hdg) < 0.5, `facing ${sim.att().hd.toFixed(1)}°, the pad's heading is ${kred.p.hdg}°`);
  assert.ok(S.nr === 1 && S.thr === 0 && sim.hs() === 0);
});

// ------------------------------------------------------------------ the landing score on a heliport
// The landing code as in landtraffic.test.mjs, with the Black Hawk and a pad 11 m across
const PAD = { pad: true, name: 'Kredarica', icao: 'H:KRED', x: 0, z: 0, r: 11, w: 22, len: 22 };
function padLanding({ x = 0, z = 0, hs = 0, bank = 0 } = {}) {
  const toasts = [];
  const sim = load(['LND', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor', 'rwNear', 'grade', 'nTock', 'fmt', 'clamp', 'wrapPi', 'contact', 'gearH', 'PTW'], {
    turb: { t: 100 }, S: { pos: { x, y: 1.6, z }, vel: { x: hs, y: 0, z: 0 }, ground: true },
    AC: { id: 'uh60', heli: true, tdVs: 3.6, gear: 1.6, pts: [] }, RW: [], MIS: { on: null }, REC: { L: {}, M: {} }, recSave: () => {}, misLand: () => {},
    basis: () => {}, _f: { x: 0, y: 0, z: -1 }, _u: { x: Math.sin(bank), y: Math.cos(bank), z: 0 }, _r: { x: Math.cos(bank), y: -Math.sin(bank), z: 0 },
    surface: () => ({ h: 0 }), crash: (why) => assert.fail(why), touchdown: () => assert.fail('touchdown() while flying'), toast: (m) => toasts.push(m),
  });
  return { sim, toasts };
}

test('a gentle, level touchdown in the middle of a heliport scores full marks; a hard one off the middle with a slide much less', () => {
  {
    const { sim, toasts } = padLanding();
    sim.ldTouch(PAD, -0.3);
    assert.ok(sim.LND.heli && sim.LND.pad === PAD);
    sim.ldStop(PAD);
    assert.ok(sim.LND.sc >= 95, `score ${sim.LND.sc}`);
    const [head, line, rec] = toasts.at(-1).split('\n');
    assert.match(head, /^Pristanek na heliportu Kredarica: \d+ točk/);
    assert.match(line, /^spuščanje 0,3 m\/s · 0,0 m od sredine$/);
    assert.match(rec, /^Prvi pristanek tukaj je tudi tvoj rekord\.$/);
    assert.equal(sim.REC.L['H:KRED'].s, sim.LND.sc);
  }
  {
    const { sim, toasts } = padLanding({ x: 8, hs: 3, bank: 0.1 });
    sim.ldTouch(PAD, -2.8);
    sim.ldStop(PAD);
    assert.ok(sim.LND.sc < 45, `score ${sim.LND.sc}`);
    const line = toasts.at(-1).split('\n')[1];
    assert.match(line, /^spuščanje 2,8 m\/s · 8,0 m od sredine · drsenje 11 km\/h · nagib 6°$/);
  }
  {
    // no heliport or runway near: a landing in a field is not scored, landedOk() says so
    const { sim, toasts } = padLanding({ x: 5000 });
    sim.ldTouch(null, -0.5);
    assert.equal(sim.ldStop(null), false);
    assert.deepEqual(toasts, []);
  }
});
