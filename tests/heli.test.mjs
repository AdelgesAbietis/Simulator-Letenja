// The UH-60M Black Hawk: its power against the published figures, the assist's control laws (lift-off, height and speed hold, a
// coordinated turn, a soft landing), autorotations by hand and with the assist and the mission of one, the vortex ring and its recovery, the touchdown's crash rules, the heliport
// starts and the landing score on a heliport. Runs the simulator's own code from app/assets/index.html (through harness.mjs) over
// flat ground in calm air, with the scene, the HUD and the sound stubbed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, quality, three } from './harness.mjs';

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
// the touchdowns (as ldTouch gets them) and how often landedOk() was called. names: more of the game's own code to load, in place of
// its stub where it has one; stubs: more stubs
function heli({ elev = 0, assist = true, names = [], stubs = {} } = {}) {
  const log = { toasts: [], crash: null, touch: [], landed: 0 };
  const sim = load(['G', 'PTW', 'PLANES', 'MECH', 'AC', 'fInt', 'flapIdx', 'clC', 'S', 'inp', '_f', 'gearH', 'basis', 'airV', 'engineRpm', 'thAt', 'sigAt', 'dltAt', 'sosAt',
    'waveCd', 'kAt', 'jetT', 'fgtT', 'thrFor', 'turb', 'updateGust', '_va', 'step', 'airStep', 'contact', 'touchdown', 'gliderVs', 'headingQuat', 'trimA',
    'resetFlight', 'airStart', 'YUP', 'placeStart', 'startState', 'hotRestore', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk',
    'PADS', 'padTop', 'padAt', 'HC', 'heliInflow', 'heliRotor', 'heliForces', 'heliVz', 'heliLever', 'heliCtl', 'heliAtt', 'HW', 'heliWheels', 'heliGround', 'heliTouch', 'heliStep', 'heliTrim', 'heliInit', 'wrapPi', ...names], Object.fromEntries(Object.entries({
    THREE, D, Math: Object.assign(Object.create(Math), { random: () => 0.3 }),
    buildCessna() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0 } }, conv: 0, toLL: () => [46.1, 14.8], convLL: () => 0, liftAt: () => 0, groundH: () => elev,
    surface: () => ({ h: elev, water: false }), rvAt: () => false, runwayAt: () => null, slopeAt: () => 0,
    sfx: { burst() {}, thump() {}, boom() {} }, toast: (m) => log.toasts.push(m), crash: (why) => { log.crash ??= why; },
    setThrUI() {}, setFlapUI() {}, setGearUI() {}, fxClear() {}, primeTerrain() {}, wxAnchor() {}, updateTrees() {}, obstacleCheck() {}, landedOk() { log.landed++; },
    ldTouch(rw, vs) { log.touch.push(vs); }, ldLift() {},
    groundStep() { throw new Error('the helicopter took the aeroplanes\' ground roll'); }, LND: null, boom: null, scene: { remove() {} }, ...stubs,
  }).filter(([k]) => !names.includes(k))));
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

// The gust model made repeatable: its phases spread by the golden angle, its clock and the distance flown
const gustSet = (sim) => { sim.turb.ph = sim.turb.ph.map((_, i) => ((i + 1) * 2.399963) % 6.283); sim.turb.t = 10; sim.turb.d = 1000; };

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

// The assist goes from the hover's laws to those of forward flight with the air's speed along the nose. Hovering into a 22 m/s wind
// (a storm's, or the live weather's) has that speed while standing over the ground, so the laws of forward flight flew the hover:
// nothing held the helicopter against a drift to the side, the spot it kept slid away (1.8 m in 30 s), and after a push to the
// side it flew off across the wind at 10 m/s with the stick let go
test('with the assist a hover into a strong wind holds its spot, and stops again after a push to the side', () => {
  const sim = heli({ elev: 0 }), { S, HC, inp } = sim;
  sim.WX.c.wn = -22 / 0.8354;   // from the north; the wind 80 m up is 0.835 of that: 22 m/s on the nose
  sim.air(80, 0);
  const from = (p) => Math.hypot(S.pos.x - p.x, S.pos.z - p.z);
  assert.ok(sim.run(30), sim.log.crash);
  assert.ok(Math.abs(sim.turb.wind.z - 22) < 0.3 && Math.abs(S.ias - 22) < 1, `wind ${sim.turb.wind.z.toFixed(1)} m/s from ahead, airspeed ${S.ias.toFixed(1)} m/s`);
  assert.ok(from({ x: 0, z: 0 }) < 1 && Math.abs(S.pos.y - 80) < 2 && HC.hold, `30 s hands off: ${from({ x: 0, z: 0 }).toFixed(2)} m from the spot, ${(S.pos.y - 80).toFixed(1)} m off its height`);
  for (const side of [1, -1]) {
    const p0 = { x: S.pos.x, z: S.pos.z };
    assert.ok(sim.run(2, () => { inp.roll = side; }), sim.log.crash);
    const v = sim.hs();
    inp.roll = 0;
    assert.ok(sim.run(20), sim.log.crash);
    const hd = sim.att().hd, off = Math.min(hd, 360 - hd);
    assert.ok(v > 2 && sim.hs() < 0.5 && HC.hold && from(p0) < 30 && off < 5, `pushed to the ${side > 0 ? 'right' : 'left'} to ${v.toFixed(1)} m/s and let go: 20 s later ${sim.hs().toFixed(2)} m/s over the ground, ${from(p0).toFixed(0)} m away, the nose ${off.toFixed(0)}° off the wind`);
  }
  // flown forward it still goes over to the laws of forward flight: the stick to the side then banks it into a turn
  assert.ok(sim.run(15, () => { inp.pitch = -1; }), sim.log.crash);
  inp.pitch = 0;
  const h0 = sim.att().hd;
  assert.ok(sim.run(8, () => { inp.roll = 1; }), sim.log.crash);
  inp.roll = 0;
  const a = sim.att();
  assert.ok(sim.hs() > 15 && a.ph > 20 && (a.hd - h0 + 360) % 360 > 20, `at ${sim.hs().toFixed(0)} m/s over the ground the stick to the right banks ${a.ph.toFixed(0)}° and turns ${((a.hd - h0 + 360) % 360).toFixed(0)}° in 8 s`);
  // the shudder of translational lift (the camera's shake) goes by the air through the rotor's disc as well, not by the ground
  const shake = (air, ground) => {
    let moved = 0;
    const cam = load(['buffet', 'sstep', 'clamp'], { state: 'fly', S: { ground: false, vel: new THREE.Vector3(0, 0, -ground), vrs: 0, nr: 1, ias: air }, AC: { heli: true }, HA: { u: air },
      camera: { position: { add: (v) => { moved = v.length(); } } }, _t: new THREE.Vector3(), cam: { t: 0.01 } });
    cam.buffet(1);
    return moved;
  };
  assert.ok(shake(7, 0) > 0, 'hovering in a 7 m/s wind the rotor is in translational lift');
  assert.equal(shake(0, 7), 0, 'drifting along with a 7 m/s wind it is not');
});

// The horizontal gusts keep four tenths of their strength down to 3 m over the ground, where all gusts used to fade to nothing. A helicopter
// that the assist holds over a spot 5 m up must stay there in a thunderstorm's gusts, and the landing the assist flies stay gentle
test('with the assist a thunderstorm\'s gusts near the ground leave the hover on its spot and the touchdown gentle', () => {
  const sim = heli({ elev: 0 }), { S } = sim;
  sim.settings.turb = true; Object.assign(sim.WX.c, { wn: -8 / 0.7, turb: 2.6, gst: 12 });   // 8 m/s on the nose at the ground
  gustSet(sim);
  sim.air(5 + sim.AC.gear, 0);
  let gust = 0, far = 0, lo = 9, hi = 0;
  assert.ok(sim.run(40, null, () => { gust = Math.max(gust, Math.hypot(sim.turb.gust.x, sim.turb.gust.z)); far = Math.max(far, Math.hypot(S.pos.x, S.pos.z)); lo = Math.min(lo, sim.agl()); hi = Math.max(hi, sim.agl()); }), sim.log.crash);
  assert.ok(gust > 2 && far < 1 && lo > 4 && hi < 6, `gusts up to ${gust.toFixed(1)} m/s: 40 s hands off it stays within ${far.toFixed(2)} m of its spot, ${lo.toFixed(1)} to ${hi.toFixed(1)} m up`);
  // the collective lowered: down and onto the wheels with hardly a slide
  let slide = 0;
  S.thr = 0.3;
  assert.ok(sim.run(40, () => { if (!S.ground) slide = sim.hs(); }), sim.log.crash);
  assert.ok(S.ground && sim.log.touch.length === 1 && -sim.log.touch[0] < 1 && slide < 0.5 && far < 1.5, `touched down at ${(-sim.log.touch[0]).toFixed(2)} m/s, sliding ${slide.toFixed(2)} m/s`);
});

// The nose was a commanded turn rate with a perfect heading hold, by hand as with the assist: a step of the collective that took
// the torque from 67 to 90 % moved it 0.0°, and so did both engines stopping. Flying a helicopter by hand, a change of torque is
// the first thing the feet feel: the nose goes right with more torque (the rotor turns anticlockwise seen from above) and left
// with less
test('by hand a change of torque swings the nose until the heading hold or the pedals catch it; with the assist it stays', () => {
  // the nose's heading in degrees, + to the right of north
  const nose = (sim) => { const hd = sim.att().hd; return hd > 180 ? hd - 360 : hd; };
  // 4 s after a start in the air at v m/s `change` is made: the largest swing of the nose in the next 2.5 s, and where it is 6 s
  // and 10 s after; `feet`: the pedals work against the swing
  const kick = (change, { assist = false, v = 0, feet = false } = {}) => {
    const sim = heli({ assist }), { S, inp } = sim;
    sim.air(300, v);
    assert.ok(sim.run(4), sim.log.crash);
    const o = { q0: S.trq, h0: nose(sim), swing: 0, at6: null };
    change(S);
    let t = 0;
    assert.ok(sim.run(10, feet ? () => { inp.yaw = Math.max(-1, Math.min(1, -(nose(sim) - o.h0) * 0.4)); } : null, () => {
      t += 1 / 120; const d = nose(sim) - o.h0;
      if (t <= 2.5 && Math.abs(d) > Math.abs(o.swing)) o.swing = d;
      if (o.at6 == null && t >= 6) o.at6 = d;
    }), sim.log.crash);
    return Object.assign(o, { q1: S.trq, end: nose(sim) - o.h0, txt: `torque ${(o.q0 * 100).toFixed(0)} to ${(S.trq * 100).toFixed(0)} %: the nose swings ${o.swing.toFixed(2)}°, is at ${o.at6.toFixed(2)}° after 6 s and at ${(nose(sim) - o.h0).toFixed(2)}° after 10 s` });
  };
  const more = kick((S) => { S.thr += 0.15; }), less = kick((S) => { S.thr -= 0.15; }), dead = kick((S) => { S.engOut = true; });
  assert.ok(more.q1 > more.q0 + 0.15 && more.swing > 2 && more.swing < 8 && Math.abs(more.at6) < 0.5, `the collective raised in the hover, ${more.txt}`);
  assert.ok(less.q1 < less.q0 - 0.15 && less.swing < -2 && less.swing > -8 && Math.abs(less.at6) < 0.5, `the collective lowered in the hover, ${less.txt}`);
  assert.ok(dead.q1 < 0.01 && dead.swing < -4 && dead.swing > -14 && Math.abs(dead.end) < 0.5, `both engines stopping, ${dead.txt}`);
  // feet on the pedals keep most of it out, and at speed the fin does
  const feet = kick((S) => { S.thr += 0.15; }, { feet: true }), fast = kick((S) => { S.thr += 0.15; }, { v: 40 });
  assert.ok(feet.swing > 0.1 && feet.swing < 0.4 * more.swing && Math.abs(feet.at6) < 0.2, `the pedals working against it, ${feet.txt}`);
  assert.ok(Math.abs(fast.swing) < 0.5, `at 40 m/s, ${fast.txt}`);
  // with the assist the nose stays where it was, whatever the lever and the torque do
  const held = kick((S) => { S.thr = 1; }, { assist: true });
  assert.ok(held.q1 > held.q0 + 0.1 && Math.abs(held.swing) < 0.01 && Math.abs(held.end) < 0.01, `with the assist, ${held.txt}`);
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

// A meadow under it that rises `tilt` m per metre toward the compass direction `deg`, at height 0 at the origin
function meadow(sim, tilt, deg) {
  const e = tilt * Math.sin((deg * Math.PI) / 180), n = tilt * Math.cos((deg * Math.PI) / 180), h = (x, z) => e * x - n * z;
  sim.groundH = h; sim.surface = (x, z) => ({ h: h(x, z), water: false });
}
// How high each of its three wheels is over the ground under it, m
function wheels(sim) {
  const { S, AC } = sim; sim.basis();
  return AC.whl.map(([bx, by, bz]) => { const at = (k) => S.pos[k] + sim._r[k] * bx + sim._u[k] * by + sim._f[k] * bz; return at('y') - sim.surface(at('x'), at('z')).h; });
}

// heliTouch looked only at the size of the speed over the ground: touching down at 11 m/s sideways or backwards stood (and slid
// 20 m), while 14 m/s straight ahead on a meadow was a crash. A wheeled helicopter drifting sideways trips over its wheels, its
// tail wheel takes no landing backwards, and a landing rolling on straight ahead is normal for the type
test('a touchdown too fast down, banked, nose down, drifting sideways or backwards, rolling on too fast or on a steep slope is a crash; a gentle one stands', () => {
  // side and fwd: the speed over the ground to the right of the nose and along it, m/s; hdg: where the nose points (0 north)
  const cases = [
    { vs: -5, why: /Pretrd pristanek \(5,0 m\/s\)/ },
    { vs: -1, bank: 0.3, why: /prevrnil na bok/ },
    { vs: -1, pitch: -0.2, why: /z nosom/ },
    { vs: -1, pitch: 0.3, why: /Rep je udaril/ },
    { vs: -1, side: 15, why: /drsel vstran in se prevrnil/ },
    { vs: -1, side: 5, why: /drsel vstran in se prevrnil/ },
    { vs: -1, side: -5, hdg: 135, why: /drsel vstran in se prevrnil/ },
    { vs: -1, side: 2.5, why: null },
    { vs: -1, fwd: -5, why: /med letenjem nazaj, repno kolo/ },
    { vs: -1, fwd: -5, hdg: 250, why: /med letenjem nazaj, repno kolo/ },
    { vs: -1, fwd: -2.5, why: null },
    { vs: -1, fwd: 14, why: null },
    { vs: -1, fwd: 14, hdg: 135, why: null },
    { vs: -1, fwd: 20, why: /Prehitro ob tleh/ },
    { vs: -1, fwd: 25, rwy: true, why: null },
    { vs: -1, fwd: 35, rwy: true, why: /Prehitro ob tleh/ },
    { vs: -1, side: 5, rwy: true, why: /drsel vstran in se prevrnil/ },
    { vs: -1, slope: 0.4, why: /prestrm/ },
    { vs: -1, slope: 0.21, why: null, stands: [12, 0] },               // 12° nose up the slope, and across it either way
    { vs: -1, slope: 0.21, hdg: 270, why: null, stands: [0, -12] },
    { vs: -1, slope: 0.21, hdg: 90, why: null, stands: [0, 12] },
    { vs: -1, slope: 0.21, hdg: 90, bank: 0.21, why: null, stands: [0, 12] },   // leant into the slope is right too
    { vs: -1, slope: 0.21, hdg: 90, bank: -0.2, why: /prevrnil na bok/ },
    { vs: -1, slope: 0.287, hdg: 90, why: /prestrm/ },                 // 16° across
    { vs: -1, slope: 0.087, hdg: 180, why: null, stands: [-5, 0] },    // nose down the slope: 5° stands, 8° tips over
    { vs: -1, slope: 0.14, hdg: 180, why: /na strmini prevrnil naprej/ },
    { vs: -1, water: true, why: /v vodi/ },
    { vs: -1, slope: 0.4, pad: true, why: null },
    { vs: -0.5, why: null, toast: /mehak pristanek/ },
    { vs: -1.5, why: null, toast: /dober pristanek/ },
    { vs: -3, why: null, toast: /trd pristanek/ },
  ];
  for (const c of cases) {
    const sim = heli({ elev: 0 }), { S } = sim;
    sim.air(10, 0);
    const h = ((c.hdg || 0) * Math.PI) / 180, fwd = c.fwd || 0, side = c.side || 0;
    S.q.setFromEuler(new THREE.Euler(c.pitch || 0, -h, -(c.bank || 0), 'YXZ'));
    S.vel.set(Math.sin(h) * fwd + Math.cos(h) * side, c.vs, -Math.cos(h) * fwd + Math.sin(h) * side);
    S.pos.y = sim.AC.gear; sim.HC.hdg = h;
    if (c.slope && !c.pad) meadow(sim, c.slope, 0);
    if (c.slope && c.pad) sim.groundH = (x, z) => -c.slope * z;   // a platform on a steep slope is level
    if (c.rwy) sim.runwayAt = () => ({ name: 'Test', icao: 'TEST' });
    if (c.pad) sim.PADS.push({ pad: true, x: 0, z: 0, r: 11, name: 'Test', icao: 'H:TEST' });
    sim.basis();
    sim.heliTouch({ h: 0, water: !!c.water });
    const label = JSON.stringify(c, (k, v) => (v instanceof RegExp ? String(v) : v));
    if (c.why) { assert.match(sim.log.crash || '', c.why, label); continue; }
    assert.equal(sim.log.crash, null, label);
    assert.ok(S.ground && S.vel.y === 0, `${label}: on the ground`);
    assert.equal(sim.log.touch.length, 1, label);
    if (c.toast) assert.match(sim.log.toasts.at(-1), c.toast, label);
    // a second later it has settled on its three wheels, on level ground exactly level
    assert.ok(sim.run(1.5, () => { S.thr = 0; }) && S.ground && sim.log.touch.length === 1, `${label}: ${sim.log.crash}`);
    const a = sim.att(), [th, ph] = c.stands || [0, 0];
    if (c.stands) assert.ok(Math.abs(a.th - th) < 0.5 && Math.abs(a.ph - ph) < 0.5 && wheels(sim).every((w) => Math.abs(w) < 1e-3), `${label}: stands at ${a.th.toFixed(1)}° and ${a.ph.toFixed(1)}°`);
    else assert.ok(S.pos.y === sim.AC.gear && a.th === 0 && a.ph === 0, `${label}: standing level on the ground`);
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

// ------------------------------------------------------------------ the heliport's platform and the slope of a meadow
// A platform 22 m across at the origin, its top `top` m over the flat ground around it (a real one stands on a slope: padTop
// puts its top over the highest ground under it and its side reaches down to the lowest)
function platform(sim, top) {
  const pad = { pad: true, name: 'Test', icao: 'H:TEST', x: 0, z: 0, r: 11, h: top };
  sim.PADS.push(pad);
  sim.surface = (x, z) => (x * x + z * z < pad.r * pad.r ? { h: top, water: false, pad } : { h: 0, water: false });
  return pad;
}
// The helicopter standing on its wheels at (x, z), flown by hand, the nose north
function standing(sim, x, z) {
  const { S } = sim;
  sim.settings.assist = false; sim.resetFlight();
  S.pos.set(x, sim.surface(x, z).h + sim.AC.gear, z); S.vel.set(0, 0, 0); S.q.set(0, 0, 0, 1); S.ground = true; S.agl = 0;
  sim.heliInit(); S.ground = true; S.vel.set(0, 0, 0);
}

// surface() gives the platform's top anywhere inside its radius, and nothing was its side. A helicopter hovering with its wheels
// 1.2 m over the ground slid into a platform 3 m high, was set on top of it (1.8 m up in one step) and given a landing on the
// heliport with a sink of 0.0 m/s. Rolling over the edge it stood 3 m lower one step later, unharmed, and rolling into the side
// from below 3 m higher
test('the side of a heliport\'s platform is a wall and its edge a drop', () => {
  const from = (S) => Math.hypot(S.pos.x, S.pos.z);
  {
    // hovering with the assist 30 m west of it, the stick to the right: 2.4 m/s sideways, the wheels 1.2 m over the ground
    const sim = heli(), { S, inp } = sim; platform(sim, 3);
    sim.air(1.2 + sim.AC.gear, 0); S.pos.x = -30;
    let jump = 0, y = S.pos.y;
    sim.run(30, () => { inp.roll = 0.3; y = S.pos.y; }, () => { jump = Math.max(jump, S.pos.y - y); });
    assert.match(sim.log.crash || '', /^Zadel si rob ploščadi heliporta\.$/);
    assert.ok(sim.log.touch.length === 0 && jump < 0.05 && Math.abs(from(S) - 11) < 0.1, `${sim.log.touch.length} touchdowns, ${jump.toFixed(2)} m up in a step, ${from(S).toFixed(1)} m from its middle`);
  }
  {
    // half a metre over its top the same slide passes over it
    const sim = heli(), { S, inp } = sim; platform(sim, 3);
    sim.air(3.5 + sim.AC.gear, 0); S.pos.x = -30;
    assert.ok(sim.run(30, () => { inp.roll = 0.3; }) && S.pos.x > 20 && !S.ground, `${sim.log.crash}, x ${S.pos.x.toFixed(0)}`);
  }
  // coming down onto its top is a touchdown judged by its sink, however fast: firm, too hard, and a dive
  for (const [vs, why] of [[-3.4, null], [-5, /^Pretrd pristanek/], [-60, /^Pretrd pristanek/]]) {
    const sim = heli({ assist: false }), { S } = sim; platform(sim, 3);
    sim.air(3.05 + sim.AC.gear, 0); S.vel.set(0, vs, 0); S.thr = 0.5;
    sim.run(0.5, () => { if (S.ground) S.thr = 0; });   // it touches with its tail wheel first and needs a moment to stand level
    if (why) assert.match(sim.log.crash || '', why, `${vs} m/s`);
    else assert.ok(!sim.log.crash && S.ground && sim.log.touch.length === 1 && Math.abs(S.pos.y - 3 - sim.AC.gear) < 1e-9, `${vs} m/s: ${sim.log.crash}`);
  }
  {
    // standing on it, 35 % collective and the stick forward: over the edge it is in the air, falls, and breaks
    const sim = heli(), { S, inp } = sim; platform(sim, 3); standing(sim, 0, 0);
    let drop = 0, y = S.pos.y, air = null;
    sim.run(40, () => { S.thr = 0.35; inp.pitch = -1; y = S.pos.y; }, () => { drop = Math.max(drop, y - S.pos.y); if (air == null && !S.ground) air = from(S); });
    assert.ok(sim.log.crash && air > 11 && air < 11.2 && drop < 0.2, `in the air ${air?.toFixed(2)} m from the middle, at most ${drop.toFixed(2)} m down in a step, then: ${sim.log.crash}`);
  }
  {
    // standing on the ground 25 m south of it and rolling north into its side: it stops there
    const sim = heli(), { S, inp } = sim; platform(sim, 3); standing(sim, 0, 25);
    let jump = 0, y = S.pos.y, fast = 0;
    assert.ok(sim.run(40, () => { S.thr = 0.35; inp.pitch = -1; y = S.pos.y; }, () => { jump = Math.max(jump, S.pos.y - y); fast = Math.max(fast, sim.hs()); }), sim.log.crash);
    assert.ok(S.ground && fast > 2 && fast < 7 && jump === 0 && from(S) >= 11 && from(S) < 11.2 && sim.hs() === 0, `rolled at ${fast.toFixed(1)} m/s, stands ${from(S).toFixed(2)} m from the middle, ${jump.toFixed(2)} m up in a step`);
    // and faster than an aircraft taxis it breaks, as against any other obstacle
    S.pos.z = 11.2; S.vel.set(0, 0, -9);
    sim.run(0.5, () => { S.thr = 0.35; });
    assert.match(sim.log.crash || '', /^Zadel si rob ploščadi heliporta\.$/);
  }
  {
    // a platform on level ground is a kerb of 25 cm: the wheels roll off it and onto it
    const sim = heli(), { S, inp } = sim; platform(sim, 0.25); standing(sim, 0, 0);
    assert.ok(sim.run(12, () => { S.thr = 0.35; inp.pitch = -1; }) && S.ground && from(S) > 15 && S.pos.y === sim.AC.gear, `off the kerb: ${sim.log.crash}, ${from(S).toFixed(1)} m`);
    standing(sim, 0, 25);
    assert.ok(sim.run(12, () => { S.thr = 0.35; inp.pitch = -1; }) && S.ground && S.pos.z < 0, `onto the kerb and across: ${sim.log.crash}, z ${S.pos.z.toFixed(1)}`);
  }
});

// slopeAt added the height differences along x and along z: a slope whose fall line runs diagonally across the map counted up to
// 1.41 times steeper than the same slope along an axis. The Black Hawk's limit of 0.27 was 15.1° on a slope facing north and
// 10.8° on one facing north-east
test('how steep a slope is does not depend on the way it faces', () => {
  const slope = (tilt, deg) => load(['slopeAt'], { groundH: (x, z) => tilt * (x * Math.sin((deg * Math.PI) / 180) - z * Math.cos((deg * Math.PI) / 180)) }).slopeAt;
  for (const deg of [0, 30, 45, 90, 135, 200]) {
    const s = slope(0.2, deg)(100, -50);
    assert.ok(Math.abs(s - 0.2) < 1e-9, `a slope of 0.2 facing ${deg}° counts as ${s.toFixed(4)}`);
    // the Black Hawk (its nose north) stands on 14° (0.25) and rolls over on 16° (0.287), whichever way the meadow faces, but for
    // one it faces down: there more than 6° along the nose tips it over
    const down = Math.cos((deg * Math.PI) / 180) < -0.42;
    for (const [tilt, why] of [[0.25, down ? /na strmini prevrnil naprej/ : null], [0.287, /prestrm/]]) {
      const sim = heli(), { S } = sim;
      meadow(sim, tilt, deg);
      sim.air(sim.AC.gear, 0); S.vel.set(0, -1, 0); sim.basis();
      sim.heliTouch({ h: 0, water: false });
      if (why) assert.match(sim.log.crash || '', why, `${tilt} facing ${deg}°`); else assert.ok(!sim.log.crash && S.ground, `${tilt} facing ${deg}°: ${sim.log.crash}`);
    }
  }
});

// ------------------------------------------------------------------ a new start
// Every number, flag and vector of the helicopter's state: the aircraft's (S), the control laws' (HC), the rotor's (HA) and the gusts'
// (turb). Left out: the weather's clock and the distance flown through its chop, which go on over a restart, and the stall margin
// (an aeroplane's, never read here)
function stateOf(sim) {
  const o = {};
  for (const [name, obj] of [['S', sim.S], ['HC', sim.HC], ['HA', sim.HA], ['turb', sim.turb]]) for (const [k, v] of Object.entries(obj)) {
    if (['turb.t', 'turb.d', 'S.stall'].includes(`${name}.${k}`)) continue;
    o[`${name}.${k}`] = v == null || typeof v !== 'object' ? v : typeof v.x === 'number' ? [v.x, v.y, v.z, v.w ?? 0].join(' ') : JSON.stringify([v.name, v.h, v.water]);
  }
  return o;
}

// A start in the air trims the helicopter for the air it flies in, and took that from what the flight before had left: its last
// wind and its last gust. After a flight in a storm the next start hung trimmed for a wind that was not there
test('the helicopter\'s restart after a flight in a storm begins exactly as a first start does', () => {
  for (const assist of [true, false]) for (const kind of ['pad', 'air']) {
    const again = heli({ assist }), first = heli({ assist }), what = `${assist ? 'with the assist' : 'by hand'}, a start (${kind})`;
    {
      // the flight before: a storm with a crosswind, the controls held over, 600 m up
      const { S, inp } = again;
      again.settings.turb = true; Object.assign(again.WX.c, { turb: 2.6, gst: 12, we: 8 }); gustSet(again);
      again.air(600, 30);
      again.run(8, () => { inp.pitch = -0.4; inp.roll = 0.5; inp.yaw = 0.3; S.thr = 0.8; });
      assert.ok(again.turb.gust.length() > 0.5, 'the storm left a gust');
      again.settings.turb = false; Object.assign(again.WX.c, { turb: 0, gst: 0, we: 0 }); inp.pitch = inp.roll = inp.yaw = 0;
    }
    const start = (sim) => sim.placeStart(kind === 'pad' ? { kind, p: { x: 0, z: 0, h: 0, hdg: 40 } } : { kind, x: 0, z: 0, alt: 300, hdg: 40, spd: 20, thr: 0.5, flaps: 0 });
    start(again); start(first);
    const sa = stateOf(again), sf = stateOf(first);
    delete sa['S.T']; delete sf['S.T'];
    assert.deepEqual(sa, sf, what);
    for (let i = 0; i < 720; i++) for (const sim of [again, first]) { if (kind === 'pad') sim.S.thr = 0.8; sim.inp.pitch = -0.2; sim.step(1 / 120); }
    assert.ok(!again.log.crash && again.S.pos.equals(first.S.pos) && again.S.q.equals(first.S.q), `${what}: 6 s later the two are ${again.S.pos.distanceTo(first.S.pos)} m apart${again.log.crash ? ', ' + again.log.crash : ''}`);
  }
});

// A flight carried over a reload of the page was written over the start on the pad, and the rotor, the collective and the control
// laws stayed as for standing on the pad: with the assist the helicopter sank 24 m before it held, and by hand (since the torque
// swings the nose) the nose went 8° to the right
test('a helicopter flight restored after a reload of the page is trimmed for that flight', () => {
  for (const [assist, v] of [[true, 0], [false, 0], [true, 40], [false, 40]]) {
    const sim = heli({ assist }), { S } = sim, ref = heli({ assist });
    sim.placeStart({ kind: 'pad', p: { x: 0, z: 0, h: 0, hdg: 40 } });
    ref.air(300, v);   // the flight of the snapshot: 300 m up at v m/s, heading north
    sim.hotRestore({ p: ref.S.pos.toArray(), v: ref.S.vel.toArray(), q: ref.S.q.toArray(), thr: ref.S.thr, flap: 0, ground: false });
    const nose = () => { const hd = sim.att().hd; return hd > 180 ? hd - 360 : hd; };
    let low = 1e9, swing = 0, slow = 1e9;
    assert.ok(sim.run(15, null, () => { low = Math.min(low, S.pos.y); swing = Math.max(swing, Math.abs(nose())); slow = Math.min(slow, sim.hs()); }), sim.log.crash);
    assert.ok(low > 299 && swing < 0.5 && slow > v - 1 && Math.abs(S.pos.y - 300) < 1, `${assist ? 'with the assist' : 'by hand'} at ${v} m/s: lowest ${low.toFixed(1)} m, the nose swings ${swing.toFixed(2)}°, slowest ${slow.toFixed(1)} m/s, ends ${S.pos.y.toFixed(1)} m up`);
  }
});

// ------------------------------------------------------------------ the landing score on a heliport
// The landing code as in landtraffic.test.mjs, with the Black Hawk and a pad 11 m across; bank is its bank at the touchdown and ph0
// the bank its hover needs (HC.ph0), in radians to the right
const PAD = { pad: true, name: 'Kredarica', icao: 'H:KRED', x: 0, z: 0, r: 11, w: 22, len: 22 };
function padLanding({ x = 0, z = 0, hs = 0, bank = 0, ph0 = 0 } = {}) {
  const toasts = [];
  const sim = load(['LND', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor', 'rwNear', 'grade', 'nTock', 'fmt', 'clamp', 'wrapPi', 'contact', 'gearH', 'PTW'], {
    turb: { t: 100 }, S: { pos: { x, y: 1.6, z }, vel: { x: hs, y: 0, z: 0 }, ground: true }, HC: { ph0 },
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
  // The level part read the bank itself, but the helicopter hangs 2 to 3° left wing low in a hover against its tail rotor's push, and
  // more against a crosswind (5° in 20 m/s): a correct landing there got 4.7 of the 10 points. It is the bank beyond the hover's own
  for (const [bank, ph0, level, line] of [[-0.09, -0.09, 10, /^spuščanje 0,3 m\/s · 0,0 m od sredine$/], [-0.03, -0.09, 8, /0,0 m od sredine · nagib 3°$/], [0.09, 0, 5, /0,0 m od sredine · nagib 5°$/]]) {
    const { sim, toasts } = padLanding({ bank, ph0 });
    sim.ldTouch(PAD, -0.3);
    sim.ldStop(PAD);
    assert.equal(sim.LND.sc, 90 + level, `banked ${bank} with the hover's bank ${ph0}`);
    assert.match(toasts.at(-1).split('\n')[1], line);
  }
  {
    // no heliport or runway near: a landing in a field is not scored, landedOk() says so
    const { sim, toasts } = padLanding({ x: 5000 });
    sim.ldTouch(null, -0.5);
    assert.equal(sim.ldStop(null), false);
    assert.deepEqual(toasts, []);
  }
});

// ---------------------------------------------------------------- after the review of 2.10

// The platforms of the two airfield heliports stand 0.25 m over the HIGHEST ground under their 30 m disc: on the low side
// the step at the rim is 0.59 m at Lučko and 0.73 m at Brnik (straight ahead of the start at both). Over a step of more than 0.5 m
// the wheels fell: the stick that was tilting the disc for the taxi became an attitude of -20° and the nose hit the ground, and with
// the collective down the fall alone (0.7 m, 3.7 m/s) broke the landing gear
test('the wheels roll off an airfield heliport\'s platform on its low side too (0.75 m): taxiing with the stick forward, and rolling out with the collective down', () => {
  const from = (S) => Math.hypot(S.pos.x, S.pos.z);
  for (const [top, lever, stick] of [[0.6, 0.4, 1], [0.75, 0.4, 1], [0.75, 0.3, 1], [0.75, 0.4, 0.6], [0.9, 0.4, 1]]) {
    const sim = heli(), { S, inp } = sim; platform(sim, top); standing(sim, 0, 0);
    const ok = sim.run(20, () => { S.thr = lever; inp.pitch = -stick; });
    assert.ok(ok && S.ground && from(S) > 15 && S.pos.y === sim.AC.gear, `a step of ${top} m, lever ${lever}, stick ${-stick}: ${sim.log.crash}, ${from(S).toFixed(1)} m from the middle`);
  }
  {
    // rolling out of a run-on landing 3 m before the rim at 6 m/s, the collective down, the stick let go
    const sim = heli(), { S } = sim; platform(sim, 0.75); standing(sim, 0, -8); S.vel.set(0, 0, -6);
    const ok = sim.run(5, () => { S.thr = 0; });
    // (it stops 1 m past the rim: the main wheels are down, the tail wheel, 7.4 m behind the mast, is still on the platform)
    const w = wheels(sim), th = sim.att().th;
    assert.ok(ok && S.ground && from(S) > 11 && w.every((h) => Math.abs(h) < 1e-3) && Math.abs(th + 4.8) < 0.1 && sim.hs() === 0, `rolling out over a step of 0.75 m: ${sim.log.crash}, ${from(S).toFixed(1)} m from the middle`);
  }
  {
    // and back up onto it from the low side: rolling on the wheels, and in a hover-taxi with the wheels a hand over the ground
    const sim = heli(), { S, inp } = sim; platform(sim, 0.75); standing(sim, 0, 25);
    assert.ok(sim.run(14, () => { S.thr = 0.35; inp.pitch = -1; }) && S.ground && S.pos.z < 0, `rolling onto a platform 0.75 m high and across: ${sim.log.crash}, z ${S.pos.z.toFixed(1)}`);
    const tx = heli(), T = tx.S; platform(tx, 0.75);
    tx.air(0.15 + tx.AC.gear, 0); T.pos.x = -30;
    assert.ok(tx.run(30, () => { tx.inp.roll = 0.3; }), `a hover-taxi into the side of a platform 0.75 m high: ${tx.log.crash}`);
    // a side of 1.5 m is still a wall to the wheels
    const hi = heli(), H = hi.S; platform(hi, 1.5); standing(hi, 0, 25);
    assert.ok(hi.run(20, () => { H.thr = 0.35; hi.inp.pitch = -1; }) && H.ground && from(H) >= 11 && from(H) < 11.2 && hi.hs() === 0, `rolling into a side 1.5 m high: stands ${from(H).toFixed(2)} m from the middle, ${hi.log.crash}`);
  }
  {
    // a real drop (Kredarica, 3 m and more) is still a fall
    const sim = heli(), { S, inp } = sim; platform(sim, 3); standing(sim, 0, 0);
    let air = null;
    sim.run(40, () => { S.thr = 0.35; inp.pitch = -1; }, () => { if (air == null && !S.ground) air = from(S); });
    assert.ok(sim.log.crash && air > 11 && air < 11.2, `a 3 m drop: in the air ${air?.toFixed(2)} m from the middle, ${sim.log.crash}`);
  }
});

// placeStart() took the wind and trimmed the helicopter (startState) BEFORE wxAnchor() had set the weather of this start:
// at the first start of a session, at a mission's start and back in the menu after a mission the helicopter was trimmed for the
// wind of the weather before. wxAnchor() is stubbed here as what the real one does to the wind: it puts the start's weather in WX.c
test('a helicopter start in the air is trimmed for the wind of the weather that start sets, not of the one before', () => {
  const st = { kind: 'air', x: 0, z: 0, alt: 900, hdg: 169, spd: 52, thr: 0.68, flaps: 0 };
  for (const assist of [true, false]) {
    // before: the crosswind mission's 11 m/s; the start's own weather: 3 m/s from the south-west
    const game = heli({ assist }), ref = heli({ assist });
    Object.assign(game.WX.c, { we: -10.5, wn: -3.9 });
    game.wxAnchor = () => Object.assign(game.WX.c, { we: 2.6, wn: 1.5 });
    Object.assign(ref.WX.c, { we: 2.6, wn: 1.5 });
    game.placeStart(st); ref.placeStart(st);
    assert.deepEqual(stateOf(game), stateOf(ref), assist ? 'with the assist' : 'by hand');
    assert.ok(Math.abs(game.turb.wind.length() - Math.hypot(2.6, 1.5)) < 0.2, `the wind of the start: ${game.turb.wind.length().toFixed(1)} m/s`);
  }
});

// By hand the bank trim (HC.tr0: the bank that balances the tail rotor's push) was worked out against the rotor's thrust of
// the moment, floored at 1000 N: standing with the collective down it wound up to -38°, and a lift-off with the lever raised in half
// a second banked 15° to the left and drifted 40 m with the stick let go (22° and 65 m with the lever pushed up at once)
test('by hand, standing with the collective down leaves the bank trim at a hover\'s few degrees, and a brisk lift-off stays level', () => {
  for (const ramp of [0.05, 0.5, 2]) {
    const sim = heli({ assist: false }), { S } = sim; standing(sim, 0, 0);
    sim.run(5, () => { S.thr = 0; });
    const tr0 = (sim.HC.tr0 * 180) / Math.PI;
    let bank = 0, t = 0;
    const ok = sim.run(6, () => { t += 1 / 120; S.thr = Math.min(0.6, (0.6 * t) / ramp); }, () => { if (!S.ground) bank = Math.max(bank, Math.abs(sim.att().ph)); });
    assert.ok(ok && !S.ground && Math.abs(tr0) < 5 && bank < 6, `lever up in ${ramp} s: bank trim on the wheels ${tr0.toFixed(1)}°, largest bank after the lift-off ${bank.toFixed(1)}°, ${Math.hypot(S.pos.x, S.pos.z).toFixed(0)} m off the spot after 6 s${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// on its wheels the helicopter does not roll sideways: a drift within the touchdown's limit is scrubbed off within a
// metre or two (no test touched the scrub: with none at all every test passed)
test('a touchdown drifting sideways within the limit scrubs to a stop on the wheels within two metres', () => {
  for (const side of [2.5, -2.5]) {
    const sim = heli({ elev: 0, assist: false }), { S } = sim;
    sim.air(10, 0);
    S.pos.y = sim.AC.gear; S.vel.set(side, -1, 0); sim.basis();
    sim.heliTouch({ h: 0, water: false });
    assert.ok(S.ground && !sim.log.crash, String(sim.log.crash));
    const x0 = S.pos.x; let stop = null;
    sim.run(4, () => { S.thr = 0; }, () => { if (stop == null && sim.hs() < 0.01) stop = Math.abs(S.pos.x - x0); });
    assert.ok(!sim.log.crash && stop != null && stop < 2 && sim.hs() === 0, `drifting ${side} m/s: ${stop == null ? `still sliding at ${sim.hs().toFixed(2)} m/s after 4 s, ${Math.abs(S.pos.x - x0).toFixed(1)} m on` : `stopped after ${stop.toFixed(2)} m`}`);
  }
});

// ------------------------------------------------------------------ the assist at the engines' limit and in a wind
// Found by the review of 2.10; all but the last two had been in the game since the helicopter came (2.9).
// the wind from compass direction `from` at spd m/s (as WX.c has it: the wind above the ground layer; lower down it is less)
const blow = (sim, from, spd) => { const to = ((from + 180) * Math.PI) / 180; sim.WX.c.we = Math.sin(to) * spd; sim.WX.c.wn = Math.cos(to) * spd; };
// in the air as sim.air() puts it, trimmed for the wind there
const airIn = (sim, y, v) => { const { S } = sim; sim.resetFlight(); S.pos.set(0, y, 0); S.vel.set(0, 0, -v); S.q.set(0, 0, 0, 1); S.ground = false; S.agl = y - sim.elev - sim.AC.gear; sim.wxWindAt(Math.max(S.agl, 0), S.pos.y, sim.turb.wind); sim.heliInit(); };
const noseOf = (sim) => { const hd = sim.att().hd; return hd > 180 ? hd - 360 : hd; };

// The collective's integrator wound up in a climb the engines could not quite give (the rotor's speed limit held the collective
// down, so it did nothing) and could not come off afterwards: it works only within 1.2 m/s of the vertical speed asked for, and
// its 0.08 of collective is worth more than the 2 m/s2 the law may ask downward. The helicopter climbed on at full power with the
// lever in its middle or fully down, for minutes
test('after a climb at the engines\' limit the lever\'s middle holds the height again and the lever down brings the helicopter down', () => {
  const sim = heli(), { S } = sim; sim.air(400, 70);
  assert.ok(sim.run(45, () => { S.thr = 1; }), String(sim.log.crash));
  const up = S.vel.y;
  assert.ok(sim.run(30, () => { S.thr = 0.5; }), String(sim.log.crash));
  const y1 = S.pos.y, v1 = S.vel.y;
  assert.ok(sim.run(30, () => { S.thr = 0.5; }), String(sim.log.crash));
  const held = S.pos.y - y1;
  assert.ok(sim.run(20, () => { S.thr = 0; }), String(sim.log.crash));
  assert.ok(up > 8 && Math.abs(v1) < 0.3 && Math.abs(held) < 3 && S.vel.y < -5 && Math.abs(sim.HC.ci) < 0.02,
    `climbed at ${up.toFixed(1)} m/s; 30 s after the lever went to its middle ${v1.toFixed(1)} m/s, ${held.toFixed(0)} m in the 30 s after that; lever down: ${S.vel.y.toFixed(1)} m/s, integrator ${sim.HC.ci.toFixed(3)}`);
});

// The speed asked for with the stick was capped at the top speed over the GROUND, and at the engines' limit the stick's 3 m/s2
// beat the 2 m/s2 by which the speed gave way: with the stick held forward the laws took the height for the speed. Into the
// 3 m/s of the default weather the helicopter sank into the ground with the lever in its middle
test('with the stick held forward the height is kept: at the engines\' limit the speed gives way, into a headwind too', () => {
  for (const [y, w] of [[300, 0], [300, 3], [300, 10], [600, 20], [2700, 10], [3200, 0]]) {
    const sim = heli(), { S, inp } = sim; blow(sim, 0, w); airIn(sim, y, 50);
    let lo = 0, fast = 0;
    const ok = sim.run(180, () => { inp.pitch = -1; S.thr = 0.5; }, () => { lo = Math.min(lo, S.pos.y - y); fast = Math.max(fast, S.ias / Math.sqrt(S.sig)); });
    assert.ok(ok && lo > -15 && fast > 78 && Math.abs(S.pos.y - y) < 5, `${y} m, headwind ${w} m/s: ${sim.log.crash || `lowest ${lo.toFixed(0)} m, at the end ${(S.pos.y - y).toFixed(0)} m, fastest ${fast.toFixed(1)} m/s through the air`}`);
  }
  // and a climb asked for with the lever is flown: from the top speed the helicopter gives up speed for it
  const sim = heli(), { S, inp } = sim; sim.air(300, 80);
  assert.ok(sim.run(40, () => { inp.pitch = -1; S.thr = 0.5; }), String(sim.log.crash));
  assert.ok(sim.run(40, () => { inp.pitch = -1; S.thr = 1; }), String(sim.log.crash));
  assert.ok(S.vel.y > 6 && sim.hs() > 38, `stick forward and the lever full up: climbing ${S.vel.y.toFixed(1)} m/s at ${sim.hs().toFixed(0)} m/s`);
});

// 2.10 kept the hover's laws in a strong wind by the WHOLE speed over the ground: a sideways hover-taxi (which only the hover's
// laws control) switched them off once it passed 3 m/s, and the helicopter swerved and flew off. And the stop with the stick held
// back never stood in a wind across the track: its clock counted on the speed along the nose alone
test('into a strong wind a long sideways push stays a hover-taxi, and the stop with the stick held back stands in a wind across the track', () => {
  for (const w of [15, 22]) {
    const sim = heli(), { S, inp, HC } = sim; blow(sim, 0, w / 0.8354); sim.air(80, 0);
    assert.ok(sim.run(30), String(sim.log.crash));
    const p0 = S.pos.clone(); let fast = 0, nose = 0;
    const see = () => { fast = Math.max(fast, sim.hs()); nose = Math.max(nose, Math.abs(noseOf(sim))); };
    assert.ok(sim.run(5, () => { inp.roll = 1; }, see), String(sim.log.crash));
    inp.roll = 0;
    assert.ok(sim.run(25, null, see), String(sim.log.crash));
    assert.ok(fast < 9 && nose < 3 && sim.hs() < 0.2 && HC.hold && Math.hypot(S.pos.x - p0.x, S.pos.z - p0.z) < 60,
      `wind ${w} m/s on the nose, stick right for 5 s: fastest ${fast.toFixed(1)} m/s, nose up to ${nose.toFixed(0)}° off, 25 s after letting go ${sim.hs().toFixed(1)} m/s, ${Math.hypot(S.pos.x - p0.x, S.pos.z - p0.z).toFixed(0)} m away`);
  }
  for (const [w, from] of [[15, 45], [22, 90]]) {
    const sim = heli(), { S, inp, HC } = sim; blow(sim, from, w / 0.9); airIn(sim, 300, 40);
    assert.ok(sim.run(10), String(sim.log.crash));
    let t = 0;
    while (t < 60 && sim.hs() >= 0.5 && sim.run(1 / 120, () => { inp.pitch = 1; })) t += 1 / 120;
    sim.run(1, () => { inp.pitch = 1; }); inp.pitch = 0;
    const p0 = S.pos.clone();
    assert.ok(sim.run(20), String(sim.log.crash));
    assert.ok(t < 35 && sim.hs() < 0.2 && HC.hold && Math.hypot(S.pos.x - p0.x, S.pos.z - p0.z) < 5, `wind ${w} m/s from ${from}°: ${t < 60 ? `stopped after ${t.toFixed(1)} s` : 'no stop in 60 s'}; 20 s after letting go ${sim.hs().toFixed(2)} m/s`);
  }
});

// At speed the nose follows the air, so in a crosswind the helicopter flies crabbed, and the speed across its nose is the
// crosswind: with 2.10's limit of 3 m/s across the nose every landing rolling on in more than that was a rollover. Near the
// ground the nose now lines up with the track. And between about 54 and 68 km/h, where the heading hold has let go but the
// speed across the nose was still being held, the track followed the nose into the wind (59° in a minute)
test('a landing rolling on in a crosswind stands, and the track holds hands off at every speed', () => {
  for (const [v, c] of [[15, 5], [20, 4], [20, 7], [25, 7]]) {
    const sim = heli(), { S } = sim; sim.runwayAt = () => ({ name: 'Test', icao: 'TEST', paved: true });
    blow(sim, 270, c / 0.7); airIn(sim, 40, v);
    sim.run(8);
    let across = 0;
    const ok = sim.run(60, () => { S.thr = 0.25; if (!S.ground) { const h = (sim.att().hd * Math.PI) / 180; across = S.vel.x * Math.cos(h) + S.vel.z * Math.sin(h); } });
    assert.ok(ok && S.ground && Math.abs(across) < 1, `${v} m/s over the ground, ${c} m/s across: ${sim.log.crash || `${across.toFixed(1)} m/s across the nose at the touchdown`}`);
  }
  for (const v of [12, 14, 15, 16, 17, 18, 20, 30]) {
    const sim = heli(), { S } = sim; blow(sim, 270, 3 / 0.85); airIn(sim, 100, v);
    assert.ok(sim.run(60), String(sim.log.crash));
    const trk = (Math.atan2(S.vel.x, -S.vel.z) * 180) / Math.PI;
    assert.ok(Math.abs(trk) < 8, `${v} m/s north, 3 m/s from the west, hands off for a minute: track ${trk.toFixed(0)}°`);
  }
});

// On the wheels the speed asked for stayed what it was at the touchdown: after a landing rolling on at 12 m/s the next lift-off,
// the stick untouched, flew off ahead at 12 m/s
test('after a landing rolling on, the next lift-off goes straight up', () => {
  for (const v of [5, 12]) {
    const sim = heli(), { S } = sim; sim.runwayAt = () => ({ name: 'Test', icao: 'TEST', paved: true });
    sim.air(15, v);
    assert.ok(sim.run(60, () => { S.thr = S.ground ? 0 : 0.3; }) && S.ground && sim.hs() < 0.05, String(sim.log.crash));
    const p0 = S.pos.clone();
    assert.ok(sim.run(10, () => { S.thr = 0; }) && sim.run(12, () => { S.thr = 0.8; }), String(sim.log.crash));
    assert.ok(!S.ground && sim.agl() > 20 && Math.hypot(S.pos.x - p0.x, S.pos.z - p0.z) < 3 && sim.hs() < 0.5, `rolled on at ${v} m/s: 12 s after the lever went up ${sim.agl().toFixed(0)} m up, ${Math.hypot(S.pos.x - p0.x, S.pos.z - p0.z).toFixed(0)} m from where it stood, ${sim.hs().toFixed(1)} m/s`);
  }
});

// With the lever fully down at speed the helicopter sinks 8.5 m/s, and the assist slowed the descent only in the last 12 m, which
// 2.5 m/s2 cannot do: above about 70 km/h it arrived at 4 m/s and broke its landing gear
test('with the assist the lever fully down is a soft touchdown at any speed a landing rolling on allows', () => {
  for (const v of [0, 10, 15, 20, 25, 28]) {
    const sim = heli(), { S } = sim; sim.runwayAt = () => ({ name: 'Test', icao: 'TEST', paved: true });
    sim.air(150, v);
    const ok = sim.run(120, () => { S.thr = 0; });
    assert.ok(ok && S.ground && sim.log.touch.length === 1 && -sim.log.touch[0] < 1, `${v} m/s: ${sim.log.crash || `touchdown at ${(-sim.log.touch[0]).toFixed(2)} m/s`}`);
  }
});

// At the engines' limit the speed asked for creeps down to the speed flown. In thin air the rotor droops in every climb with the
// lever fully up, also out of a hover: the creep pulled the speed asked for a hair under nothing, the stick pushed forward then
// started the clock of the stop, again in every step, and the helicopter climbed straight up as long as the lever was up
test('at Kredarica\'s height, the lever fully up, the stick forward flies ahead', () => {
  for (const [wait, stick, want] of [[5, -1, 25], [8, -1, 25], [20, -1, 25], [8, -0.5, 15]]) {
    const sim = heli({ elev: 2502 }), { S, inp } = sim; standing(sim, 0, 0); sim.settings.assist = true; sim.heliInit();
    assert.ok(sim.run(wait, () => { S.thr = 1; }) && !S.ground, String(sim.log.crash));
    assert.ok(sim.run(15, () => { S.thr = 1; inp.pitch = stick; }), String(sim.log.crash));
    assert.ok(-S.vel.z > want && S.vel.y > 3, `stick ${stick} after ${wait} s: 15 s later ${(-S.vel.z).toFixed(1)} m/s ahead, climbing ${S.vel.y.toFixed(1)} m/s`);
  }
});

// The clock of the stop waited for the whole speed over the ground to be under 1 m/s, also while the stick asked for speed across
// the nose: after backing up a diagonal stick never flew ahead, and slowing down on one it never backed up
test('after a stop a stick held diagonally goes on ahead, or backs up', () => {
  for (const roll of [0.15, 0.3, -0.7]) {
    const sim = heli(), { S, inp } = sim; sim.air(100, 0);
    const ahead = () => { const h = (noseOf(sim) * Math.PI) / 180; return S.vel.x * Math.sin(h) - S.vel.z * Math.cos(h); };
    assert.ok(sim.run(4, () => { inp.pitch = 1; }), String(sim.log.crash));
    const v0 = ahead();
    assert.ok(sim.run(12, () => { inp.pitch = -0.8; inp.roll = roll; }), String(sim.log.crash));
    assert.ok(v0 < -3 && ahead() > 10, `backing up at ${v0.toFixed(1)} m/s, then 12 s of stick 0.8 forward and ${roll} to the side: ${ahead().toFixed(1)} m/s ahead`);
    sim.air(100, 6);
    assert.ok(sim.run(15, () => { inp.pitch = 0.8; inp.roll = roll; }), String(sim.log.crash));
    assert.ok(ahead() < -4, `ahead at 6 m/s, then 15 s of stick 0.8 back and ${roll} to the side: ${ahead().toFixed(1)} m/s ahead`);
  }
});

// The nose lines up with the track near the ground for a landing rolling on; in a slow hover-taxi flown diagonally into a wind the
// same rule swung it 42° out of that wind
test('a diagonal hover-taxi low over the ground keeps the nose near the wind', () => {
  for (const w of [10, 15, 20]) for (const [roll, most] of [[0.5, 20], [0.2, 10]]) {
    const sim = heli(), { S, inp } = sim; sim.air(3 + sim.AC.gear, 0); blow(sim, 0, w / 0.7); sim.wxWindAt(3, S.pos.y, sim.turb.wind); sim.heliInit();
    let nose = 0; const see = () => { nose = Math.max(nose, Math.abs(noseOf(sim))); };
    assert.ok(sim.run(5, () => { S.thr = 0.5; inp.pitch = -0.5; inp.roll = roll; }, see), String(sim.log.crash));
    inp.pitch = inp.roll = 0;
    assert.ok(sim.run(10, null, see), String(sim.log.crash));
    assert.ok(nose < most, `${w} m/s on the nose, 5 s of stick 0.5 forward and ${roll} right: the nose swung ${nose.toFixed(0)}°`);
  }
});

// The hover-taxi's exception to that rule must not reach a landing: under about 10 m/s the nose turned into a quartering wind down to
// the wheels, 20 to 44° off the track, and the landing rolling on was a rollover with the stick centred
test('a slow landing rolling on in a quartering wind comes down along its track and stands', () => {
  const sim = heli(), { S, inp } = sim; sim.runwayAt = () => ({ name: 'Test', icao: 'TEST', paved: true });
  for (const y of [3, 14]) for (const v of [7, 9, 10]) for (const w of [10, 14]) for (const from of [-60, -45, 45, 60]) {
    sim.log.crash = null; blow(sim, from, w / 0.7); airIn(sim, y + sim.AC.gear, v); inp.pitch = inp.roll = 0;
    let across = 0, ok = sim.run(3, () => { S.thr = 0.5; });
    ok = ok && sim.run(60, () => { S.thr = 0.2; if (!S.ground) { const h = (noseOf(sim) * Math.PI) / 180; across = S.vel.x * Math.cos(h) + S.vel.z * Math.sin(h); } });
    assert.ok(ok && S.ground && Math.abs(across) < 1.5, `${v} m/s from ${y} m, ${w} m/s of wind from ${from}°: ${sim.log.crash || `${across.toFixed(1)} m/s across the nose at the touchdown`}`);
  }
  // the gentlest descents too: with the lever only just under its middle (a sink of under 0.1 m/s) the nose stayed in the wind
  // right down to the wheels
  for (const [w, from, v] of [[12, -60, 8], [12, 60, 8], [10, -60, 9], [14, 60, 7], [14, 45, 10]]) for (const sink of [0.03, 0.05, 0.08]) {
    sim.log.crash = null; blow(sim, from, w / 0.7); sim.air(0.8 + sim.AC.gear, v); sim.startState(); inp.pitch = inp.roll = 0;
    let t = 0, ok = true;
    while (ok && !S.ground && t < 60) { S.thr = t < 3 ? 0.5 : 0.46 - (sink / sim.AC.vsDn) * 0.46; ok = sim.run(1 / 120); t += 1 / 120; }
    assert.ok(ok && S.ground, `${v} m/s, sinking ${sink} m/s from 0.8 m, ${w} m/s of wind from ${from}°: ${sim.log.crash || 'still in the air'}`);
  }
});

// The same exception acted on the wheels: by hand a rolling take-off without pedals turned 26 to 42° into the wind and left the runway
test('by hand a rolling take-off in a quartering wind keeps near its line without the pedals', () => {
  for (const [w, from] of [[7, 45], [10, 45], [10, -60], [14, -60]]) {
    const sim = heli({ assist: false }), { S, inp } = sim; sim.runwayAt = () => ({ name: 'Test', icao: 'TEST', paved: true });
    blow(sim, from, w / 0.7); standing(sim, 0, 0); sim.settings.assist = false; sim.wxWindAt(0, S.pos.y, sim.turb.wind); sim.heliInit();
    assert.ok(sim.run(1, () => { S.thr = 0; }) && S.ground, String(sim.log.crash));
    let nose = 0, side = 0;
    for (let t = 0; t < 25 && S.ground; t += 1 / 120) {
      assert.ok(sim.run(1 / 120, () => { S.thr = Math.min(0.4, S.thr + 0.3 / 120); inp.pitch = -0.6; }), String(sim.log.crash));
      nose = Math.max(nose, Math.abs(noseOf(sim))); side = Math.max(side, Math.abs(S.pos.x));
    }
    assert.ok(sim.hs() > 15 && nose < 22 && side < 45, `${w} m/s of wind from ${from}°: rolled to ${sim.hs().toFixed(0)} m/s, the nose up to ${nose.toFixed(0)}° off, ${side.toFixed(0)} m to the side`);
  }
});

// With the assist off only the autopilot touched its own ceiling on the speed (HC.cap): one brought down in a climb was still there
// after a while flown by hand, and the autopilot, switched on again, braked to it
test('flying by hand clears the ceiling the autopilot put on its speed', () => {
  const sim = heli({ assist: false }), { S, HC, ap } = sim; airIn(sim, 500, 75);
  Object.assign(ap, { on: true, vs: 0, vD: 75, psiD: 0 }); HC.cap = 57;
  sim.step(1 / 120); assert.ok(HC.cap < 58, 'the autopilot keeps its ceiling');
  ap.on = false; assert.ok(sim.run(1, () => { S.thr = S.col; }), String(sim.log.crash));
  ap.on = true; assert.ok(sim.run(10), String(sim.log.crash));
  assert.ok(sim.hs() > 72, `asked for 75 m/s again, after 10 s it flies ${sim.hs().toFixed(1)} m/s`);
});

// ------------------------------------------------------------------ three wheels
// The helicopter stood on one point 1.6 m under its origin, always level: a flared touchdown was noticed with the tail wheel 1 m under
// the ground and snapped level in one step, a tail a little lower was a crash of the tail boom, and on a slope of 15° one end of the
// 8.9 m between the wheels stood 2 m in the air or in the ground
test('on a slope the helicopter settles with all three wheels on the ground, whichever way it faces, and lifts off again without a second touchdown', () => {
  for (const hdg of [0, 45, 90, 135, 225]) {
    // the meadow rises 0.2 to the east and 0.1 to the south: 12.6°
    const sim = heli(), { S } = sim; meadow(sim, Math.hypot(0.2, 0.1), (Math.atan2(0.2, -0.1) * 180) / Math.PI);
    sim.air(4, 0); S.q.setFromEuler(new THREE.Euler(0, (-hdg * Math.PI) / 180, 0, 'YXZ')); sim.heliInit();
    let deep = 0, up = 0, y = 0;
    const see = () => { deep = Math.min(deep, ...wheels(sim)); if (S.ground) up = Math.max(up, Math.abs(S.pos.y - y)); };
    assert.ok(sim.run(25, () => { S.thr = S.ground ? 0 : 0.3; y = S.pos.y; }, see) && S.ground, `heading ${hdg}°: ${sim.log.crash}`);
    const w = wheels(sim), a = sim.att(), say = `heading ${hdg}°: pitch ${a.th.toFixed(1)}°, bank ${a.ph.toFixed(1)}°, wheels ${w.map((h) => (h * 1000).toFixed(1)).join(', ')} mm over the ground, at most ${(-deep * 100).toFixed(1)} cm under it, ${(up * 100).toFixed(1)} cm in a step`;
    assert.ok(w.every((h) => Math.abs(h) < 2e-3) && deep > -0.02 && up < 0.03 && sim.hs() < 0.01, say);
    assert.ok(sim.log.touch.length === 1 && -sim.log.touch[0] < 0.6, `${say}; touchdowns ${sim.log.touch}`);
    const y0 = S.pos.y;
    assert.ok(sim.run(12, () => { S.thr = 0.7; }, see), String(sim.log.crash));
    assert.ok(S.pos.y > y0 + 20 && sim.log.touch.length === 1 && deep > -0.02, `heading ${hdg}°, the lift-off: ${(S.pos.y - y0).toFixed(0)} m up, ${sim.log.touch.length - 1} more touchdowns, wheels at most ${(-deep * 100).toFixed(1)} cm under the ground`);
  }
});

test('a flared touchdown is caught by the tail wheel and the nose comes down in half a second', () => {
  for (const deg of [8, 11]) {
    const sim = heli({ assist: false }), { S } = sim; sim.air(3 + sim.AC.gear, 0);
    S.q.setFromEuler(new THREE.Euler((deg * Math.PI) / 180, 0, 0, 'YXZ'));
    sim.heliAtt = () => {};   // held at that attitude and sink until it touches
    let deep = 0, step = 0, y = 0, at = null, t = 0, level = null;
    const ok = sim.run(5, () => { y = S.pos.y; if (S.ground) S.thr = 0; else S.vel.set(0, -1, 0); }, () => {
      deep = Math.min(deep, ...wheels(sim)); step = Math.max(step, Math.abs(S.pos.y - y));
      if (S.ground) { at ??= y; t += 1 / 120; if (level == null && sim.att().th === 0) level = t; }
    });
    const tail = sim.AC.gear * Math.cos((deg * Math.PI) / 180) + 7.37 * Math.sin((deg * Math.PI) / 180);
    assert.ok(ok && sim.log.touch.length === 1 && Math.abs(at - tail) < 0.02, `${deg}° nose up: ${sim.log.crash || `touched with the origin ${at?.toFixed(2)} m up, the tail wheel is on the ground at ${tail.toFixed(2)} m`}`);
    assert.ok(deep > -0.02 && step < 0.03 && level > 0.3 && level < 0.8 && S.pos.y === sim.AC.gear, `${deg}° nose up: wheels at most ${(-deep * 100).toFixed(1)} cm under the ground, ${(step * 100).toFixed(1)} cm in a step, level after ${level?.toFixed(2)} s`);
  }
});

// Lifting off the nose comes up to the hover's attitude, 3°, faster than the helicopter climbs at first, and the tail wheel goes back to
// the ground: that is no landing
test('a lift-off is not taken for a touchdown when the tail wheel brushes the ground', () => {
  for (const assist of [true, false]) for (const thr of [0.6, 0.8, 1]) {
    const sim = heli({ assist }), { S } = sim; standing(sim, 0, 0); sim.settings.assist = assist; sim.heliInit();
    assert.ok(sim.run(2, () => { S.thr = 0; }) && S.ground);
    let deep = 0;
    const ok = sim.run(8, () => { S.thr = thr; }, () => { deep = Math.min(deep, ...wheels(sim)); });
    assert.ok(ok && !S.ground && sim.agl() > 5 && sim.log.touch.length === 0 && deep > -1e-3, `${assist ? 'with the assist' : 'by hand'}, lever ${thr}: ${sim.log.crash || `${sim.log.touch.length} touchdowns, ${sim.agl().toFixed(1)} m up, wheels ${(-deep * 100).toFixed(1)} cm under the ground`}`);
  }
});

// With the stick held over, the helicopter tilts to the attitude it asks for just after the lift-off, and a wheel goes back to the
// ground while it climbs away. The limits of a landing (bank, nose down, sideways, 16 m/s on grass) were applied to that too: with
// the stick back and to the left every take-off was a rollover, and by hand a rolling take-off from a meadow "too fast"
test('a lift-off with the stick held over flies, and so does a rolling take-off on grass; no touchdown is counted', () => {
  for (const [p, r, thr] of [[1, -1, 0.56], [1, -1, 0.7], [1, -1, 1], [0, -0.5, 0.58], [0, 1, 0.57], [-1, 0, 0.57], [-1, -1, 0.6], [0.5, -0.3, 0.57]]) {
    const sim = heli(), { S, inp } = sim; standing(sim, 0, 0); sim.settings.assist = true; sim.heliInit();
    assert.ok(sim.run(2, () => { S.thr = 0; }) && S.ground);
    let t = 0;
    const ok = sim.run(12, () => { t += 1 / 120; S.thr = thr * Math.min(1, t); inp.pitch = p; inp.roll = r; });
    assert.ok(ok && !S.ground && sim.agl() > 3 && sim.log.touch.length === 0, `stick ${p}/${r}, lever ${thr}: ${sim.log.crash || `${sim.agl().toFixed(1)} m up, ${sim.log.touch.length} touchdowns`}`);
  }
  for (const v of [18, 25]) {
    const sim = heli({ assist: false }), { S, inp } = sim; standing(sim, 0, 0); S.vel.set(0, 0, -v); S.thr = 0.4;
    const ok = sim.run(12, () => { S.thr = Math.min(0.6, S.thr + 0.3 / 120); inp.pitch = 0.2; });
    assert.ok(ok && !S.ground && sim.agl() > 20 && sim.log.touch.length === 0, `rolling at ${v} m/s on grass: ${sim.log.crash || `${sim.agl().toFixed(0)} m up`}`);
  }
});

// In a low hover the assist banked up to 17° to start moving sideways, and a main wheel, lower than that hover, touched at more
// than the 9.7° a touchdown stands: half the stick back and to the side was a rollover
test('with the assist a low hover with the stick back and to the side is at worst a touchdown that stands', () => {
  for (const h of [0.5, 0.6, 0.7, 0.8, 0.9, 1.2]) for (const [p, r] of [[0.5, -0.5], [0.5, 0.5], [1, -1], [1, 1], [1, -0.5], [0, 1]]) {
    const sim = heli(), { S, inp } = sim; sim.air(h + sim.AC.gear, 0);
    assert.ok(sim.run(5, () => { S.thr = 0.5; }) && Math.abs(sim.agl() - h) < 0.1, `hovering ${sim.agl().toFixed(2)} m up`);
    assert.ok(sim.run(6, () => { inp.pitch = p; inp.roll = r; S.thr = 0.5; }), `${h} m up, stick ${p}/${r}: ${sim.log.crash}`);
  }
});

// Over a kerb each wheel goes for itself; over a platform's high edge, where a wheel has nothing under it, the helicopter stands on the
// platform as long as its mast is over it. The three wheels cost three look-ups of the ground a step, and in the air only near it
test('set down with one wheel over a platform\'s rim it leans on a kerb and stands level at a high edge; the wheels cost three look-ups a step', () => {
  const down = (x, top) => { const sim = heli(), { S } = sim; platform(sim, top); sim.air(top + 6, 0); S.pos.x = x; assert.ok(sim.run(40, () => { S.thr = S.ground ? 0 : 0.3; }) && S.ground && sim.log.touch.length === 1, `x ${x}, ${top} m: ${sim.log.crash}`); return sim; };
  for (const top of [0.25, 0.75]) {
    const sim = down(11.5, top), a = sim.att(), lean = (Math.atan(top / 2.7) * 180) / Math.PI;
    assert.ok(wheels(sim).every((h) => Math.abs(h) < 2e-3) && Math.abs(a.ph - lean) < 1.5, `the left main wheel on a kerb of ${top} m: bank ${a.ph.toFixed(1)}°`);
  }
  for (const x of [10.5, 7]) { const sim = down(x, 3), a = sim.att(); assert.ok(sim.S.pos.y === 3 + sim.AC.gear && a.th === 0 && a.ph === 0, `${x} m from the middle of a platform 3 m high: ${sim.S.pos.y.toFixed(2)} m, ${a.th.toFixed(1)}°, ${a.ph.toFixed(1)}°`); }
  const sim = heli(), { S } = sim; let n = 0; sim.surface = () => { n++; return { h: 0, water: false }; };
  const looks = () => { n = 0; sim.step(1 / 120); return n; };
  standing(sim, 0, 0); const ground = looks(); sim.air(5, 0); const low = looks(); sim.air(50, 0); const high = looks();
  assert.ok(ground === 4 && low === high + 3 && high === sim.AC.pts.length + 1, `look-ups a step: ${ground} on the ground, ${low} near it, ${high} in the air`);
});

// ---------------------------------------------------------------- both engines out: the assist's autorotation, and the mission
// The assist had no law for it: hands off the collective swung between 0 and 25 %, nothing flared, and the helicopter hit the
// ground at 10 m/s
test('with the assist and both engines out it glides with the rotor at 100 %, flares by itself and rolls on softly, whatever the lever says', () => {
  for (const [elev, h, v, lever] of [[0, 300, 70, 0.5], [0, 150, 97, 0], [373, 600, 80, 1], [2500, 300, 70, 0.5], [2500, 150, 62, 0.3]]) {
    const sim = heli({ elev }), { S } = sim, at = `${h} m over ground at ${elev} m, ${v} kt, lever ${lever}`;
    sim.runwayAt = () => ({});
    sim.air(elev + h + sim.AC.gear, v * KT);
    S.engOut = true; S.thr = lever;
    let t = 0, lo = 9, hi = 0, td = null;
    sim.run(70, null, () => {
      t += 1 / 120;
      if (!S.ground && t > 8 && S.agl > 60) { lo = Math.min(lo, S.nr); hi = Math.max(hi, S.nr); }
      if (S.ground && !td) { td = { v: sim.hs(), nr: S.nr }; S.thr = 0; }
    });
    assert.equal(sim.log.crash, null, at);
    assert.equal(sim.log.touch.length, 1, `${at}: ${sim.log.touch.length} touchdowns`);
    assert.ok(-sim.log.touch[0] < 2.5, `${at}: touched at ${(-sim.log.touch[0]).toFixed(1)} m/s`);
    assert.ok(td.v > 12 && td.v < 29, `${at}: rolled on at ${td.v.toFixed(1)} m/s`);
    assert.ok(td.nr > 0.65, `${at}: the rotor at ${pc(td.nr)} at the touchdown`);
    if (hi) assert.ok(lo > 0.95 && hi < 1.05, `${at}: the rotor between ${pc(lo)} and ${pc(hi)} in the glide`);
    assert.ok(sim.hs() < 0.5 && sim.log.landed > 0, `${at}: it stands`);
  }
});

test('gliding with the engines out the stick sets the speed within 32 to 50 m/s, and it stays when let go', () => {
  const sim = heli(), { S, inp } = sim;
  sim.air(2500, 41); S.engOut = true;
  sim.run(20);
  assert.ok(Math.abs(sim.hs() - 41) < 2, `hands off ${sim.hs().toFixed(1)} m/s`);
  inp.pitch = 1; sim.run(30);
  assert.ok(sim.hs() > 28 && sim.hs() < 35, `the stick held back ${sim.hs().toFixed(1)} m/s`);
  inp.pitch = -1; sim.run(30);
  assert.ok(sim.hs() > 44 && sim.hs() < 52, `the stick held forward ${sim.hs().toFixed(1)} m/s`);
  assert.ok(S.nr > 0.95 && S.nr < 1.05, `the rotor at ${pc(S.nr)}`);
  // slower than that when the engines stop, the stick held fully back does not keep it there (it cancelled the pull to 32 m/s:
  // the helicopter came down at 14 m/s and had nothing left for the flare)
  for (const v of [14, 20]) {
    const slow = heli(); slow.air(2500, v); slow.S.engOut = true; slow.inp.pitch = 1; slow.run(30);
    assert.ok(slow.hs() > 28 && slow.hs() < 35, `from ${v} m/s with the stick held back ${slow.hs().toFixed(1)} m/s`);
  }
});

// The mission with its own start, weather and gusts, the failure by misTick(), the landing scored and judged by the game's own code,
// over flat ground at Brnik's height with the runway where it is. pos(): along runway 30 from its threshold, to the right of its
// centre line (m), and the track against the runway's (rad)
function autorotation(assist) {
  const dom = {}, $ = (id) => (dom[id] ??= { textContent: '', classList: { add() {}, remove() {} } }), rec = { n: 0 };
  const sim = heli({ elev: 373, assist, names: ['LND', 'MIS', 'MISS', 'rwc', 'misStartObj', 'misTick', 'misLand', 'misRec', 'mmss', 'runwayAt', 'landedOk', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor',
    'rwNear', 'grade', 'nTock', 'WXP', 'WXN', 'WX', 'wxTarget', 'misWx'],
  stubs: { $, tgtEl: { style: {} }, REC: { L: {}, M: {} }, recSave() { rec.n++; }, misCards() {}, misBar() {}, apSet() {}, performance: { now: () => 0 }, state: 'fly' } });
  after('MISS', { MISS: sim.MISS, rwc: sim.rwc, D, PADS: sim.PADS });
  const m = sim.MISS.find((q) => q.id === 'avtorot'), r = m.goals[0].r, ux = -r.ux, uz = -r.uz, { S } = sim;
  sim.WX.c = sim.wxTarget(sim.misWx(m), 373); sim.settings.turb = true; gustSet(sim);
  sim.placeStart(sim.misStartObj(m));
  Object.assign(sim.MIS, { on: m, i: 0, t0: sim.turb.t, done: false });
  const pos = () => { const x = S.pos.x - r.bx, z = S.pos.z - r.bz; return { a: x * ux + z * uz, c: -x * uz + z * ux, trk: sim.wrapPi(Math.atan2(S.vel.x, -S.vel.z) - Math.atan2(ux, -uz)) }; };
  // flown until the result is shown, a crash or 120 s; fly() before each step in the air, the levers let go on the ground
  const go = (fly) => {
    let td = null;
    for (let i = 0; i < 120 * 120 && !sim.log.crash && !sim.MIS.done; i++) {
      sim.misTick();
      if (S.ground) { td ??= { ...pos(), v: sim.hs() }; sim.inp.pitch = sim.inp.roll = 0; S.thr = Math.max(0, S.thr - 1 / 120); } else fly(i / 120, pos());
      sim.step(1 / 120);
    }
    return td;
  };
  return { sim, m, S, pos, go, rec, dom };
}
// what a pilot does with the stick to line up: on the start's heading until 2 s after the failure, then towards the centre line
const lim = (x, m) => Math.max(-m, Math.min(m, x));
const lineUp = (t, p, gain) => lim(((t < 12 ? Math.PI / 4 : lim(-p.c / 220, 0.8)) - p.trk) * gain, 1);

test('the autorotation mission starts 600 m over Brnik flying towards the line of runway 30, and both engines stop after 10 s', () => {
  const { sim, m, S, pos } = autorotation(true), p = pos();
  assert.equal(m.plane, 'uh60');
  assert.ok(Math.abs(p.a + 1000) < 1 && Math.abs(p.c + 900) < 1, `${p.a.toFixed(0)} m along the runway, ${p.c.toFixed(0)} m to its right`);
  assert.ok(Math.abs(p.trk - Math.PI / 4) < 0.01 && Math.abs(sim.hs() - 41) < 0.1 && Math.abs(S.vel.y) < 0.01);
  assert.ok(Math.abs(S.pos.y - 973) < 1 && !S.ground && !S.engOut);
  let t = 0;
  while (!S.engOut && t < 20) { sim.misTick(); sim.step(1 / 120); t += 1 / 120; }
  assert.ok(Math.abs(t - 10) < 0.1, `the engines stopped after ${t.toFixed(1)} s`);
  assert.equal(sim.log.toasts.at(-1), m.failMsg);
  assert.ok(Math.abs(S.pos.y - 973) < 15 && pos().c < -400, 'still at its height and left of the line');
  const hand = autorotation(false);
  hand.go((q) => { if (q > 10.2) hand.sim.log.crash = 'enough'; });
  assert.ok(hand.sim.log.toasts.includes(m.failHand), 'without the assist the message says what to do with the collective');
  for (const x of [m.brief, m.tipA, m.tipM, m.go, m.failMsg, m.failHand, m.sub, m.name]) assert.doesNotMatch(x, /[\u2013\u2014]/);
});

test('with the assist, lined up with the runway, the mission is done with a good score, and the run-on costs nothing', () => {
  const { sim, S, go, rec, dom } = autorotation(true);
  const td = go((t, p) => { sim.inp.roll = lineUp(t, p, 2); });
  assert.equal(sim.log.crash, null);
  assert.equal(dom.mrT.textContent, 'Naloga opravljena');
  assert.ok(td.a > 300 && td.a < 2000 && Math.abs(td.c) < 10, `touched ${td.a.toFixed(0)} m past the threshold, ${td.c.toFixed(1)} m off the line`);
  assert.ok(td.v > 12 && td.v < 27, `at ${td.v.toFixed(1)} m/s`);
  assert.ok(sim.LND.auto && sim.LND.sc >= 85, `score ${sim.LND.sc}`);
  assert.equal(sim.REC.M.avtorot.s, sim.LND.sc);
  assert.equal(rec.n, 1);
  assert.match(dom.mrP.textContent, /^Pristanek na stezi 30: \d+ točk.*\nspuščanje .* · dotik pri \d+ km\/h/);
  assert.ok(S.engOut);
});

test('by hand: collective down, 130 km/h, the nose 16 degrees up at 40 m, level and the collective slowly up from 10 m lands it too', () => {
  const { sim, S, go, dom } = autorotation(false), q = [];
  const td = go((t, p) => {
    q.push([S.agl, S.vel.y]);
    sim.inp.roll = lineUp(t, p, 1.1);
    // the attitude asked for, through the force trim, and the collective: 1.5 s after the failure down to 6 % (14 % while the rotor
    // is fast) and left there in the flare, in the end after the sink rate as seen a quarter of a second ago
    const [h, vy] = q[Math.max(0, q.length - 31)], low = S.engOut && S.agl < 40;
    const th = !low ? lim((sim.hs() - 36) * 0.02 + 0.03, 0.15) : S.agl > 5 ? 0.29 : 0.08;
    sim.inp.pitch = lim((th - sim.HC.tp) / 0.35, 1);
    if (low && S.agl < 10) S.thr += lim(0.1 * (-(0.6 + 0.4 * h) - vy), 0.5) / 120;
    else if (!low && t > 11.5) S.thr += lim((S.nr > 1.03 ? 0.14 : 0.06) - S.thr, 0.6 / 120);
  });
  assert.equal(sim.log.crash, null);
  assert.equal(dom.mrT.textContent, 'Naloga opravljena');
  assert.ok(td.a > 100 && td.a < 2000 && td.v < 27, `touched ${td.a.toFixed(0)} m past the threshold at ${td.v.toFixed(1)} m/s`);
  assert.ok(sim.LND.vs < 3 && sim.LND.sc >= 60, `${sim.LND.vs.toFixed(1)} m/s, score ${sim.LND.sc}`);
});

test('nobody steering, it comes down in the fields beside the runway too fast: a crash, no result and no record', () => {
  const { sim, go, rec } = autorotation(true);
  go(() => {});
  assert.match(sim.log.crash, /^Prehitro ob tleh/);
  assert.equal(sim.MIS.done, false);
  assert.equal(rec.n, 0);
  assert.deepEqual(sim.REC.M, {});
});

test('a landing somewhere else does not complete the mission, and the reason names the runway; at a heliport goal it names the heliport', () => {
  const off = autorotation(true), at = (o) => { off.sim.MIS.done = false; off.sim.misLand(o); return [off.dom.mrT.textContent, off.dom.mrP.textContent]; };
  assert.deepEqual(at({ rw: null, sc: 60 }), ['Naloga ni uspela', 'Helikopter stoji zunaj steze. Cilj je pristanek na stezi na Brniku.']);
  assert.deepEqual(at({ rw: off.sim.PADS.find((p) => p.icao === 'H:BRNIK'), sc: 90 })[0], 'Naloga ni uspela');
  assert.equal(off.rec.n, 0);
  off.sim.MIS.on = off.sim.MISS.find((q) => q.id === 'kred');
  assert.deepEqual(at({ rw: null, sc: 60 }), ['Naloga ni uspela', 'Helikopter stoji zunaj heliporta. Cilj je pristanek na heliportu Kredarica.']);
});

test('rolling on costs points with the engines running, but not out of an autorotation', () => {
  const sc = (engOut) => { const { sim } = padLanding({ hs: 20 }); sim.S.engOut = engOut; sim.ldTouch(PAD, -0.4); sim.ldStop(PAD); return sim.LND.sc; };
  assert.equal(sc(true), 100);
  assert.equal(sc(false), 80);
});

test('the Black Hawk that sets down on a drawn river or rolls into one is in the water; low over it, it flies', () => {
  const sim = heli({ stubs: { rvAt: () => true } }), { S } = sim;
  sim.air(12, 0); assert.ok(sim.run(3, () => { S.thr = 0.5; }) && !S.ground, sim.log.crash || 'on the ground');
  assert.equal(sim.run(30, () => { S.thr = 0; }), false); assert.match(sim.log.crash, /v vodi/);
  const two = heli({ stubs: { rvAt: (x, z) => z < -15 } }); two.air(two.AC.gear, 8); two.basis(); two.S.vel.y = -0.5; two.heliTouch({ h: 0, water: false });
  assert.ok(two.S.ground && !two.log.crash, two.log.crash); assert.equal(two.run(10, () => { two.S.thr = 0; two.S.vel.z = -8; }), false);
  assert.match(two.log.crash, /zapeljal v vodo/);
});

// ------------------------------------------------------------------ the rotor's wash: spray, blown snow and dust
// The Black Hawk over flat ground with the game's own puffs, their buffer, geometry and material (three.js's own), and the
// scene's lights as they are at the day preset. water: over water; wx: the weather; land: more stubs for the ground
function washRig({ water = false, wx = {}, land = {}, touch = true } = {}) {
  let seed = 7; const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  const sim = heli({
    names: ['FXS', 'FXN', 'FX', 'FXT', 'fxBuf', 'fxGeo', 'fxMat', 'fxMesh', 'fxPuff', 'fxClear', 'fxStep', 'fxDraw', 'washK', 'washOn', '_wo', '_fw', 'WASH_N', 'updateWash', 'updateFx', 'TY', '_tr', 'updateTyres', 'HZ_GLSL', 'CS_SH', '_cl'],
    stubs: {
      Math: Object.assign(Object.create(Math), { random }), ...quality(touch), X0: 0, Z0: 0, CELL: 100, treeAt: () => 0, urbAt: () => 0, cropAt: () => 0, rvAt: () => false, surface: () => ({ h: 0, water }),
      WX: { c: { we: 0, wn: 0, gst: 0, turb: 0, rain: 0, snow: 0, snowG: 0, snowH: 4000, ...wx } }, csMat: { uniforms: { cTex: { value: null } } },
      camera: { position: new THREE.Vector3(0, 6, 24) }, view: 0, state: 'fly', sun: { color: new THREE.Color(0xfff1dd), intensity: 3.2 },
      hemi: { color: new THREE.Color(0xa9c8ec), groundColor: new THREE.Color(0x4a5236), intensity: 0.8 }, landL: { intensity: 0 }, ...land,
    },
  });
  after('fxGeo', { THREE, fxBuf: sim.fxBuf, fxGeo: sim.fxGeo }); after('fxMesh', { scene: { add() {} }, fxMesh: sim.fxMesh });
  // how hard the wake blows h m under the wheels as the helicopter flies now
  sim.blow = (h) => { const { S, HA } = sim; return sim.washK(h, S.vi / (1 - HA.ge) + HA.vc, S.sig, HA.u, sim.AC.R); };
  // a hover h m over the ground for some seconds, at 30 frames a second; each: after every frame
  sim.hover = (h, secs = 5, each) => { sim.air(h + sim.AC.gear, 0); for (let i = 0; i < secs * 30; i++) { sim.run(1 / 30); sim.updateFx(1 / 30); each?.(); } return sim; };
  sim.puffs = () => Array.from({ length: sim.FX.m }, (_, i) => { const p = sim.FX.d.subarray(i * sim.FXS, (i + 1) * sim.FXS); return { x: p[0], y: p[1], z: p[2], t: p[6], life: p[7], g: p[8], kind: p[10], a: p[11] }; });
  return sim;
}
const [SPRAY, FOAM, SNOW, DUST] = [0, 1, 2, 3];

test("the rotor's wash is that of its thrust: full in a low hover, gone 37 m up, at speed, with the lever down, in an autorotation and with the rotor stopped", () => {
  const sim = washRig(), { S } = sim, at = (h) => { sim.air(h + 1.6, 0); sim.run(3); return sim.blow(h); };
  const k = [1, 3, 5, 10, 20, 30, 38].map(at);
  assert.ok(k[0] > 0.85 && k[0] < 1.1, `1 m up: ${k[0].toFixed(2)}`);
  for (let i = 1; i < k.length; i++) assert.ok(k[i] < k[i - 1], `it gets weaker with height: ${k.map((x) => x.toFixed(2)).join(', ')}`);
  assert.ok(k[3] > 0.4 && k[5] < 0.05); assert.equal(k[6], 0);
  // flying on: about as strong at walking pace, nothing at 20 m/s
  const run = (v) => { sim.air(5, v); sim.run(1); return sim.blow(3); };
  assert.ok(run(3) > 0.7 && run(15) < 0.3); assert.equal(run(22), 0);
  // on the wheels: nothing with the lever down, more than half once the rotor carries most of the weight
  sim.placeStart({ kind: 'pad', p: { x: 0, z: 0, h: 0, hdg: 0, r: 11 } }); sim.run(3);
  assert.ok(sim.blow(0) < 0.01);
  S.thr = 0.8; assert.ok(sim.run(5, null, () => { if (S.ground && S.tw > 0.9) k.push(sim.blow(0)); }) && Math.max(...k.slice(7)) > 0.6);
  // an autorotation by hand with the lever down, over the same ground: the air comes up through the rotor
  sim.settings.assist = false; sim.air(400, 30); S.thr = 0; S.engOut = true; sim.run(5);
  assert.ok(S.tw > 0.5, 'the rotor still carries the helicopter'); assert.equal(sim.blow(2), 0);
  sim.HA.vc = 0; sim.S.vi = 0; assert.equal(sim.blow(0), 0);
});

test('the ground decides what the wash raises: spray, snow where the ground is white, dust on dry fields, nothing on a clean pad or runway', () => {
  const crop = { v: 0 }, tree = { v: 0 }, rw = { v: null }, o = {};
  const sim = washRig({ land: { cropAt: () => crop.v, treeAt: () => tree.v, runwayAt: () => rw.v } }), c = sim.WX.c, on = (sf) => ({ ...sim.washOn(0, 0, { h: 300, water: false, ...sf }, o) });
  assert.equal(on({ water: true }).k, 1); assert.ok([SPRAY, FOAM].includes(on({ water: true }).t));
  const grass = on({}); crop.v = 1; const field = on({}); tree.v = 1; const wood = on({}); tree.v = 0;
  assert.equal(grass.t, DUST); assert.ok(field.k > 2 * grass.k && grass.k > 0.2 && wood.k < 0.2 * field.k);
  c.rain = 0.85; assert.equal(on({}).k, 0); c.rain = 0;
  assert.deepEqual([on({ pad: {} }).k, on({ pad: {} }).hard], [0, true]);
  rw.v = { paved: true }; assert.equal(on({}).k, 0); rw.v = { paved: false }; assert.ok(on({}).k > 0.2, 'a grass runway is a field'); rw.v = null;
  // the snow line of the live weather: white above it, a field below it
  Object.assign(c, { snowG: 1, snowH: 1000 });
  assert.equal(on({ h: 1300 }).t, SNOW); assert.equal(on({ h: 1300 }).k, 1); assert.equal(on({ h: 700 }).t, DUST);
  assert.equal(on({ h: 1300, pad: {} }).k, 0); c.snow = 0.9; { const p = on({ h: 1300, pad: {} }); assert.ok(p.t === SNOW && p.k > 0.2 && p.k < 0.4, 'falling snow lies loose on the pad'); }
  Object.assign(c, { snowG: 0, snow: 0 }); assert.equal(on({ h: 3300 }).t, SNOW);
});

test('over water a ring of spray and foam stands round the helicopter, wider from higher up, and none in its middle', () => {
  const ring = (h) => { const r = []; const s = washRig({ water: true }); s.hover(h, 5, () => { for (const p of s.puffs()) if (p.t < 0.05) r.push(Math.hypot(p.x - s.S.pos.x, p.z - s.S.pos.z)); }); return { s, lo: Math.min(...r), mean: r.reduce((a, b) => a + b) / r.length }; };
  const a = ring(2), b = ring(14), R = a.s.AC.R;
  assert.ok(a.lo > 0.6 * R && a.mean > R && a.mean < 1.5 * R, `from 2 m: ${a.lo.toFixed(1)} to a mean of ${a.mean.toFixed(1)} m`);
  assert.ok(b.mean > a.mean + 2, `from 14 m: ${b.mean.toFixed(1)} m`);
  assert.ok(a.s.puffs().some((p) => p.kind === SPRAY) && a.s.puffs().some((p) => p.kind === FOAM) && a.s.puffs().every((p) => p.kind < 2 && p.y >= p.g));
  // the foam lies on the water, across the way it runs; the spray faces the camera (no direction)
  const v = a.s.FX.v; let flat = 0;
  for (let i = 0; i < a.s.fxGeo.instanceCount; i++) { const d = Math.hypot(v[i * 12 + 9], v[i * 12 + 10]); assert.ok(d === 0 || Math.abs(d - 1) < 1e-6); if (d) flat++; }
  assert.ok(flat > 0 && flat < a.s.fxGeo.instanceCount);
});

test('off a clean pad the wash lifts the snow that lies round it, and nothing from the pad itself', () => {
  const pad = { x: 0, z: 0, h: 0, r: 11 }, sim = washRig({ wx: { snowG: 1, snowH: -400 }, land: { surface: (x, z) => (x * x + z * z < 121 ? { h: 0, water: false, pad } : { h: -2, water: false }) } });
  let born = 0; sim.hover(1.5, 3, () => { for (const p of sim.puffs()) if (p.t < 0.05) { born++; assert.ok(Math.hypot(p.x, p.z) > 9.5 && p.kind === SNOW, `a puff ${Math.hypot(p.x, p.z).toFixed(1)} m from the middle`); } });
  assert.ok(born > 20);
});

test('the pool never overflows, its puffs all die, and then nothing is drawn; after a restart none are left over', () => {
  for (const touch of [true, false]) {
    const sim = washRig({ wx: { snowG: 1, snowH: -400 }, touch }), { FX, fxGeo, fxMesh } = sim, d = FX.d, v = FX.v;
    let top = 0; sim.hover(1, 8, () => { top = Math.max(top, FX.m); assert.ok(fxGeo.instanceCount <= FX.m); });
    assert.ok(top > 40 && top < FX.n, `${top} of ${FX.n} alive at most`); assert.equal(fxMesh.visible, true);
    for (const p of sim.puffs()) assert.ok(p.t < p.life && Number.isFinite(p.x + p.y + p.z));
    // more than it holds: taken no more
    for (let i = 0; i < 500; i++) sim.fxPuff(SNOW, 0, 1, 0, 1, 1, 1, 0, 0, 1, 1);
    assert.equal(FX.m, FX.n);
    sim.AC = sim.PLANES.find((p) => p.id === 'c172');   // no rotor over it any more
    for (let i = 0; i < 90; i++) sim.updateFx(1 / 30);
    assert.deepEqual([FX.m, fxGeo.instanceCount, fxMesh.visible], [0, 0, false]);
    assert.ok(FX.d === d && FX.v === v, 'the same arrays all along');
    sim.AC = sim.PLANES.find((p) => p.id === 'uh60'); sim.hover(1, 2); assert.ok(FX.m > 0);
    sim.placeStart({ kind: 'pad', p: { x: 0, z: 0, h: 0, hdg: 0, r: 11 } }); assert.equal(FX.m, 0);
    sim.updateFx(1 / 30); assert.equal(fxMesh.visible, false);
  }
});

test('paused and behind the map the puffs hang still, in a wind they drift with it', () => {
  const sim = washRig({ wx: { snowG: 1, snowH: -400 } }); sim.hover(2, 3);
  const was = [...sim.FX.d];
  for (const st of ['pause', 'map']) { sim.state = st; for (let i = 0; i < 30; i++) sim.updateFx(1 / 30); assert.deepEqual([...sim.FX.d], was, st); assert.equal(sim.fxMesh.visible, true); }
  // after a crash no new ones come, those in the air go on
  sim.state = 'crash'; const m = sim.FX.m; sim.updateFx(1 / 30); assert.ok(sim.FX.m <= m && sim.FX.d[0] !== was[0]);
  // 10 m/s from the west, seven tenths of it near the ground
  const w = washRig({ wx: { we: 10 } }); w.fxPuff(SNOW, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1); w.AC = w.PLANES.find((p) => p.id === 'c172');
  for (let i = 0; i < 45; i++) w.updateFx(1 / 30);
  const p = w.puffs()[0]; assert.ok(p.x > 5 && p.x < 10.5 && Math.abs(p.z) < 1e-9, `${p.x.toFixed(1)} m in a second and a half`);
});

test('from the seat the wash never whites out the windscreen: puffs close by are gone and none is dense', () => {
  const sim = washRig({ wx: { snowG: 1, snowH: -400 } }), v = sim.FX.v; sim.view = 1;
  let seen = 0;
  sim.hover(1, 6, () => {
    sim.camera.position.copy(new THREE.Vector3(...sim.AC.eye).applyQuaternion(sim.S.q).add(sim.S.pos)); sim.fxDraw();
    // the light that comes through all the puffs in the way of a level look ahead, each at its thickest
    let through = 1;
    for (let i = 0; i < sim.fxGeo.instanceCount; i++) {
      const [x, y, z, s, , , , a] = v.subarray(i * 12, i * 12 + 8), r2 = (x * x + y * y) / (s * s); seen++;
      assert.ok(Math.hypot(x, y, z) > 6 && a < 0.4);
      if (z < 0 && r2 < 1) through *= 1 - a * (1 - r2) ** 2;
    }
    assert.ok(through > 0.35, `only ${(through * 100).toFixed(0)} % of the view ahead comes through`);
  });
  assert.ok(seen > 1000);
});

test('the puffs are lit like the ground: dark at night, and by day no more than half as bright again as snow', () => {
  const sim = washRig({ water: true }), lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, U = sim.fxMat.uniforms;
  const all = () => { sim.fxDraw(); return lum(U.uSunL.value) + lum(U.uAmb.value); }, snow = (sy) => (lum(sim.sun.color) * sim.sun.intensity * sy + lum(sim.hemi.color) * sim.hemi.intensity) / Math.PI;
  sim.hover(2, 2);
  const day = all(); assert.ok(day > snow(0.53) && day < 1.5 * snow(0.53), `day ${day.toFixed(2)}, snow ${snow(0.53).toFixed(2)}`);
  sim.sun.color.setRGB(0.6, 0.68, 0.88); sim.sun.intensity = 0.15; sim.hemi.color.set(0x3c4a6c); sim.hemi.intensity = 0.14;   // a high moon
  const night = all(); assert.ok(night < 0.05 && night < day / 15, `night ${night.toFixed(3)}, day ${day.toFixed(2)}`);
});

test('all puffs are one draw call, and their shader writes every varying it hands on', () => {
  const { fxGeo, fxMat, fxMesh, FX, CS_SH } = washRig(), vs = fxMat.vertexShader, fs = fxMat.fragmentShader;
  assert.ok(fxGeo.isInstancedBufferGeometry && fxGeo.attributes.iP.data === fxGeo.attributes.iD.data && fxGeo.attributes.iC.data.array === FX.v);
  assert.ok(fxMat.transparent && !fxMat.depthWrite && fxMat.forceSinglePass && fxMat.fog && fxMat.blending === THREE.NormalBlending && !fxMesh.frustumCulled);
  assert.ok(vs.includes(CS_SH) && /directLight/.test(CS_SH) === false);
  const out = [...vs.matchAll(/varying (\w+) (\w+);/g)].map((m) => m.slice(1)), inn = [...fs.matchAll(/varying (\w+) (\w+);/g)].map((m) => m.slice(1));
  assert.deepEqual(out, inn); assert.ok(out.length <= 8);
  for (const [, n] of out) assert.match(vs, new RegExp(`\\b${n} = `));
  // the outline holds the unit circle but for its last twentieth, where the disc has faded out
  const p = fxGeo.attributes.position; for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; assert.ok(Math.hypot(p.getX(i) + p.getX(j), p.getY(i) + p.getY(j)) / 2 > 0.95); }
});

// The autopilot on a flight plan: its own code and the plan's with the flight model, over the ground surface() gives (flat at elev when
// there is none), called at 60 frames a second as readKeys() and planMarker() do. start(): in the air h metres over elev, v m/s north
function planned({ elev = 0, assist = true, ground = null, tall = [] } = {}) {
  const sim = heli({ elev, assist, names: ['apHold', 'apSet', 'apStep', 'plan', 'planOn', 'planEnd', 'HOV', 'apClr', 'tallTop', 'tKey', 'TALL', 'tallOn', 'hovAlt', '_pa', '_pb', 'planMove', 'planTick', 'planSteer', 'planOrbit', 'planAlt', 'planSafe', 'legFrom', 'planApMsg', 'kmTxt', 'hdgOf'],
    stubs: { ZGTALL: tall, zgBase: (q) => q.y0, tgt: null, LIVE: new Map(), apUI() {}, state: 'fly', X0: -2e5, XM: 2e5, Z0: -2e5, ZM: 2e5, ...(ground ? { surface: (x, z) => ({ h: ground(x, z), water: false }), groundH: ground } : {}) } });
  sim.start = (h, v, pts) => { sim.log.crash = null; sim.inp.pitch = sim.inp.roll = 0; airIn(sim, elev + h, v); sim.apSet(false); Object.assign(sim.plan, { pts, a: 0, sx: 0, sz: 0, safe: [], orb: false }); sim.apSet(true); };
  sim.fly = (secs, watch) => { for (let i = 0; i < secs * 120 && !sim.log.crash; i++) { if (i % 2 === 0) { sim.apStep(1 / 60); sim.planTick(); } sim.step(1 / 120); if (watch) watch(i / 120); } return !sim.log.crash; };
  return sim;
}

test('on a flight plan the autopilot ends in a hover 60 m over the last point and holds it, in still air and in 15 m/s from any side, at Kredarica\'s height too', () => {
  for (const elev of [0, 2515]) for (const [from, spd] of [[0, 0], [0, 15], [180, 15], [90, 15]]) {
    const sim = planned({ elev }), { S, ap } = sim, what = `${elev} m, ${spd} m/s from ${from}`; blow(sim, from, spd);
    sim.start(300, 50, [{ x: 0, z: -4000, n: 'T', k: 'pt' }]);
    let past = 0, trq = 0, far = 0, fast = 0, got = null; const at = () => Math.hypot(S.pos.x, S.pos.z + 4000);
    assert.ok(sim.fly(200, (t) => { past = Math.max(past, -4000 - S.pos.z); if (t > 5) trq = Math.max(trq, S.trq); if (!sim.planOn()) got ??= t; if (t > 150) { far = Math.max(far, at()); fast = Math.max(fast, sim.hs()); } }), `${what}: ${sim.log.crash}`);
    assert.ok(got < 130 && past < 10 && far < 2 && fast < 0.5, `${what}: there after ${got} s, ${past.toFixed(1)} m past it, then within ${far.toFixed(1)} m at up to ${fast.toFixed(2)} m/s`);
    assert.ok(ap.on && ap.mode === 'hold' && Math.abs(S.pos.y - elev - 60) < 1 && trq < 1.01, `${what}: ${(S.pos.y - elev).toFixed(1)} m over the point, torque up to ${trq.toFixed(2)}`);
    assert.match(sim.log.toasts.at(-1), /^Cilj dosežen: T\. Avtopilot lebdi 60 m nad njim\./);
  }
});

test('on the way down to the hover the autopilot clears the ground before the point, and a mountain behind it does not lift it', () => {
  // a sharp ridge 400 m high 900 m before the point, a higher mountain 900 m behind it
  const ground = (x, z) => Math.max(0, 400 - 1.2 * Math.abs(z + 5100), 700 - 0.9 * Math.abs(z + 7000));
  const sim = planned({ ground }), { S } = sim; sim.start(900, 60, [{ x: 0, z: -6000, n: 'T', k: 'pt' }]);
  let over = 1e9, lo = 1e9; assert.ok(sim.fly(420, () => { if (Math.abs(S.pos.z + 5100) < 60) over = Math.min(over, S.pos.y - 400); lo = Math.min(lo, S.agl); }), String(sim.log.crash));
  assert.ok(over > 90 && lo > 55, `${over.toFixed(0)} m over the ridge, never under ${lo.toFixed(0)} m over the ground`);
  assert.ok(Math.hypot(S.pos.x, S.pos.z + 6000) < 2 && Math.abs(S.pos.y - 60) < 2, `at the end ${S.pos.y.toFixed(0)} m over the point`);
});

test('taken over at any moment on the way to that hover and in it, the helicopter flies on: with the assist as it was, by hand with the attitude it had', () => {
  for (const assist of [true, false]) for (const T of [30, 60, 75, 90, 110, 160]) {
    const sim = planned({ assist }), { S, ap } = sim, what = `${assist ? 'assist' : 'by hand'}, ${T} s`; blow(sim, 0, 8);
    sim.start(300, 50, [{ x: 0, z: -4000, n: 'T', k: 'pt' }]); assert.ok(sim.fly(T), what);
    const v = sim.hs(), th = sim.att().th; sim.apSet(false, 'x'); assert.ok(sim.fly(2) && !ap.on, what);
    if (assist) { assert.ok(sim.fly(30), `${what}: ${sim.log.crash}`); assert.ok(Math.abs(S.vel.y) < 0.2 && Math.abs(sim.hs() - v) < 8, `${what}: ${v.toFixed(1)} -> ${sim.hs().toFixed(1)} m/s`); }
    else assert.ok(Math.abs(sim.att().th - th) < 7 && (T < 160 || sim.hs() < 0.3), `${what}: the nose from ${th.toFixed(1)} to ${sim.att().th.toFixed(1)} degrees, ${sim.hs().toFixed(1)} m/s`);
  }
});

// The warning of ground ahead: the flight model over ground(x, z), terrAhead() called ten times a second as updateHUD() calls it;
// warn: the times it was on (s), looks: how many look-ups it made
function ahead(ground, { assist = true, names = [] } = {}) {
  const sim = heli({ assist, names: ['TA', 'terrAhead', ...names], stubs: { surface: (x, z) => { sim.n++; return { h: ground(x, z), water: false }; }, groundH: ground } }); sim.n = 0;
  sim.go = (secs, ctl) => { const warn = []; sim.looks = 0; for (let i = 0; i < secs * 120 && !sim.log.crash; i++) { if (i % 12 === 0) { const n = sim.n; if (sim.terrAhead()) warn.push(i / 120); sim.looks += sim.n - n; } if (ctl) ctl(i / 120, warn); sim.step(1 / 120); } return warn; };
  return sim;
}

test('flying level at rising ground the helicopter is warned in time to turn away or to stop; over flat ground, in a hover or climbing over it, it is not', () => {
  const slope = (x, z) => Math.min(450, Math.max(0, (-z - 3000) * 0.6));   // a mountain 450 m high
  for (const v of [30, 50, 70]) {
    const act = { none: null, turn: (t, w) => { if (w.length && t > w[0] + 2) { sim.S.thr = 1; sim.inp.roll = t < w[0] + 12 ? 1 : 0; sim.inp.pitch = sim.inp.roll / 2; } }, stop: (t, w) => { if (w.length && t > w[0] + 2) { sim.S.thr = 1; sim.inp.pitch = 1; } } };
    let sim = ahead(slope); airIn(sim, 200, v); const w = sim.go(150), hit = (3000 + 200 / 0.6) / v;
    assert.ok(sim.log.crash && hit - w[0] > 6 && hit - w[0] < 16, `${v} m/s: warned after ${w[0]} s, the slope after ${hit.toFixed(0)} s`);
    for (const k of ['turn', 'stop']) { sim = ahead(slope); airIn(sim, 200, v); sim.go(w[0] + 25, act[k]); assert.equal(sim.log.crash, null, `${v} m/s, 2 s to react, then ${k}`); }
    sim = ahead(slope); airIn(sim, 200, v); sim.S.thr = 1; assert.deepEqual(sim.go((3000 / v) * 0.8), [], `${v} m/s: climbing over it in good time`);
  }
  const flat = ahead(() => 0); airIn(flat, 12, 60); assert.deepEqual(flat.go(20), [], 'low over flat ground'); assert.ok(flat.looks <= 200, `${flat.looks} look-ups in 20 s`);
  const near = ahead((x, z) => (z < -40 ? 300 : 0)); airIn(near, 60, 0); assert.deepEqual(near.go(20), [], 'in a hover 40 m from a wall');
  near.S.engOut = true; near.S.vel.z = -40; assert.equal(near.terrAhead(), false, 'in an autorotation');
  near.S.engOut = false; near.S.ground = true; assert.equal(near.terrAhead(), false, 'on the ground');
});

test('an approach to a heliport on a mountain\'s side does not set off the warning, nor does one flown on round a valley\'s bend', () => {
  // the pad 500 m up on a shelf 25 m deep, the ground falling away before it and rising to a wall behind it; slowing down at 1.2 and 2 m/s2
  const shelf = (x, z) => (z < -25 ? 500 + Math.min(600, (-z - 25) * 1.5) : z < 15 ? 500 : Math.max(0, 500 - (z - 15) * 0.7));
  const sim = ahead(shelf), { S, TA } = sim;
  for (const glide of [4, 6, 10]) for (const a of [1.2, 2]) {
    airIn(sim, 900, 40); sim.terrAhead(); Object.assign(TA, { k: 0, n: 0, on: false }); const tan = Math.tan((glide * Math.PI) / 180);
    for (let d = 1200; d > 1;) { const V = Math.min(45, Math.sqrt(2 * a * d)); S.pos.set(0, 503 + d * tan, d); S.vel.set(0, -V * tan, -V); S.agl = S.pos.y - 1.6 - shelf(0, d); assert.equal(sim.terrAhead(), false, `${glide} degrees, ${a} m/s2, ${d.toFixed(0)} m before the pad at ${V.toFixed(0)} m/s`); d -= Math.max(V, 1) * 0.1; }
  }
  // a narrow valley that bends on a circle of 700 m: at 45 m/s along its middle, banked for it, the wall ahead is not in the way; wings level it is
  const bend = (x, z) => Math.max(0, Math.abs(Math.hypot(x - 700, z) - 700) - 40) * 2, b = ahead(bend), V = 45, bank = Math.atan((V * V) / (700 * 9.81));
  const on = (ph) => { Object.assign(b.TA, { k: 0, n: 0, on: false }); b.HC.ph0 = 0; b.S.pos.set(0, 150, 0); b.S.vel.set(0, 0, -V); b.S.agl = 148.4; b.S.ground = false; b.S.q.setFromEuler(new THREE.Euler(0, 0, -ph, 'YXZ')); let w = false; for (let i = 0; i < 9; i++) w = b.terrAhead(); return w; };
  assert.deepEqual([on(bank), on(0)], [false, true]);
});

// The ground on the way down was looked up only for the last 6 km: a ridge farther out, higher than the 1 in 10 line to the point, was
// flown into (Triglav on the way to Bled, the Kamnik Alps on the way to Brnik)
test('a ridge 8 to 20 km before a low point keeps the autopilot up until it is passed, then it goes down to the hover', () => {
  for (const before of [8000, 12000, 20000]) for (const top of [1500, 2400]) {
    const Z = -before - 6000, ground = (x, z) => Math.max(0, top - 0.8 * Math.abs(z + 6000)), sim = planned({ ground }), { S } = sim, what = `${top} m, ${before / 1000} km before the point`;
    sim.start(top + 450, 60, [{ x: 0, z: Z, n: 'T', k: 'pt' }]);
    let lo = 1e9; assert.ok(sim.fly((before + 6000) / 50 + 700, () => { if (S.pos.z > Z + 1500) lo = Math.min(lo, S.agl); }), `${what}: ${sim.log.crash}`);
    assert.ok(lo > 120, `${what}: down to ${lo.toFixed(0)} m over the ground`);
    assert.ok(Math.hypot(S.pos.x, S.pos.z - Z) < 2 && Math.abs(S.pos.y - 60) < 2, `${what}: at the end at ${S.pos.y.toFixed(0)} m, ${Math.abs(S.pos.z - Z).toFixed(0)} m from the point`);
  }
});

// The way down knew the ground but not what stands on it: it led through the bell towers of Zagreb cathedral, 186 and 221 m before the point
test('on the way to the hover the autopilot passes over towers, chimneys and masts, slowing down where it has to climb first, and hovers over one that stands at the point', () => {
  const at = (x, d, H, r = 5) => ({ k: 3, x, z: -4000 + d, r, R: r + 1, h: H, H, y0: 0 }), sets = { cathedral: [at(8, 186, 108), at(-8, 221, 108)], chimney: [at(0, 900, 360, 12)], mast: [at(3, 0, 160, 1)], beside: [at(30, 10, 120)] };
  for (const [name, tall] of Object.entries(sets)) for (const [d0, h, v] of [[4000, 300, 50], [1500, 70, 55], [500, 70, 30], [500, 120, 0]]) {
    if (d0 < 900 && name === 'chimney') continue;
    const sim = planned({ tall }), { S, ap } = sim, what = `${name}, from ${d0} m, ${h} m up, ${v} m/s`;
    sim.start(h, v, [{ x: 0, z: -4000, n: 'T', k: 'pt' }]); S.pos.z = -4000 + d0; sim.plan.sz = S.pos.z;
    let over = 1e9; assert.ok(sim.fly(330, () => { for (const q of tall) if (Math.hypot(S.pos.x - q.x, S.pos.z - q.z) < q.r + 12) over = Math.min(over, S.pos.y - q.H); }), `${what}: ${sim.log.crash}`);
    assert.ok(over > 8, `${what}: ${over.toFixed(0)} m over the top`);
    const y = name === 'mast' ? 185 : name === 'beside' ? 145 : 60;
    assert.ok(!sim.planOn() && ap.on && Math.hypot(S.pos.x, S.pos.z + 4000) < 2 && Math.abs(S.pos.y - y) < 2, `${what}: at the end at ${S.pos.y.toFixed(0)} m, ${Math.hypot(S.pos.x, S.pos.z + 4000).toFixed(0)} m from the point`);
    assert.match(sim.log.toasts.at(-1), new RegExp(`${y} m nad njim\\.`));
  }
  // what stands beside the way does not lift it
  const sim = planned({ tall: [at(80, 200, 108)] }); sim.start(300, 50, [{ x: 0, z: -4000, n: 'T', k: 'pt' }]); assert.equal(sim.tallOn({ x: 0, z: -4000 }, sim.S.pos).length, 0);
});

// The turn at the map's edge turned the helicopter but not the heading its control laws hold: a slow one swung its nose back, flew out
// again and was turned round every 15 to 25 s; by hand it ended in a crash
test('a slow helicopter too is turned round at the map\'s edge once, with the assist and by hand, and goes on inwards', () => {
  const E = 1e5;
  for (const [v, assist] of [[6, true], [8, true], [14, true], [30, true], [6, false], [40, false]]) for (const [dx, dz, h] of [[300, 300, 60], [300, 9e4, 90], [300, 300, 10]]) {
    const sim = heli({ assist, names: ['bounds'], stubs: { X0: -E, XM: E, Z0: -E, ZM: E, apHold() {}, setTarget() {}, tgt: null } }), { S } = sim, a = (h * Math.PI) / 180, what = `${v} m/s, ${assist ? 'assist' : 'by hand'}, heading ${h}, ${dx}/${dz} m from the edges`;
    airIn(sim, 300, v); S.pos.set(E - 1200 - dx, 300, -E + 1200 + dz); S.vel.set(Math.sin(a) * v, 0, -Math.cos(a) * v); S.q.copy(sim.headingQuat(a)); sim.heliInit();
    for (let i = 0; i < 300 * 60 && !sim.log.crash; i++) { sim.step(1 / 120); sim.step(1 / 120); sim.bounds(); }
    assert.equal(sim.log.crash, null, what); assert.equal(sim.log.toasts.filter((m) => /^Konec/.test(m)).length, 1, what);
  }
});

// The way down was looked up on the straight line to the point. From beside the leg the autopilot flies back onto the leg's line first,
// and there it met ridges that the straight line does not cross (the Karavanke on the way to Bled)
test('switched on beside the last leg the autopilot looks up the way down where it flies, on the leg\'s line', () => {
  for (const side of [1, -1]) for (const [off, ahead] of [[1500, 2500], [1200, 2000], [2000, 2500]]) {
    // the leg runs north, `off` beside the helicopter; a ridge 1000 m high crosses it `ahead` and ends 600 m beside it
    const ground = (x, z) => Math.max(0, Math.min(1000 - 2.5 * Math.abs(z + ahead), 5 * (side * x - off + 600)));
    const w = { x: side * off, z: -ahead - 6800, n: 'T', k: 'pt' }, sim = planned({ ground }), { S, plan } = sim, what = `${side * off} m beside it`;
    sim.start(850, 55, [{ x: side * off, z: 3000, n: 'A', k: 'pt' }, w]); plan.a = 1;
    sim.planAlt(); assert.ok(plan.end.h > 900, `${what}: the way down over ${plan.end.h.toFixed(0)} m`);
    let lo = 1e9; assert.ok(sim.fly(900, () => { if (S.pos.z > w.z + 1500) lo = Math.min(lo, S.agl); }), `${what}: ${sim.log.crash}`);
    assert.ok(lo > 80, `${what}: down to ${lo.toFixed(0)} m over the ground`);
    assert.ok(Math.hypot(S.pos.x - w.x, S.pos.z - w.z) < 2 && Math.abs(S.pos.y - 60) < 2, `${what}: at the end at ${S.pos.y.toFixed(0)} m`);
  }
  // what stands tall on the leg's line is on the list too, and what stands on the straight line only is not
  const q = (x, z) => ({ k: 3, x, z, r: 5, R: 6, h: 200, H: 200, y0: 0 }), on = q(1500, -8000), beside = q(800, -8000), sim = planned({ tall: [on, beside] });
  sim.start(300, 55, [{ x: 1500, z: 3000, n: 'A', k: 'pt' }, { x: 1500, z: -15000, n: 'T', k: 'pt' }]); sim.plan.a = 1; sim.planAlt();
  assert.deepEqual(sim.plan.end.t, [on]);
});

// Every 50 m of the last leg went twice through all the tall structures, some 6300, once for the hover, which stays the same
test('the tall structures by a line are found without going through them all, the same ones, and the hover is worked out once a leg', () => {
  let seed = 7, reads = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tall = Array.from({ length: 6000 }, () => { const x = (rnd() - 0.5) * 60000, z = (rnd() - 0.5) * 60000, H = 31 + rnd() * 100; return { k: 0, get x() { reads++; return x; }, z, R: rnd() < 0.02 ? 300 * rnd() : 5 + 30 * rnd(), H, y0: 0 }; });
  const sim = planned({ tall }), { S } = sim; let found = 0;
  for (let i = 0; i < 400; i++) {
    const a = { x: (rnd() - 0.5) * 6e4, z: (rnd() - 0.5) * 6e4 }, L = i % 4 === 0 ? 0 : i % 4 === 1 ? 200 : rnd() * 20000, h = i % 8 === 1 ? 0 : rnd() * 7, b = { x: a.x + Math.sin(h) * L, z: a.z - Math.cos(h) * L };
    const near = tall.filter((q) => { const t = L ? Math.min(1, Math.max(0, ((q.x - a.x) * (b.x - a.x) + (q.z - a.z) * (b.z - a.z)) / (L * L))) : 0; return Math.hypot(q.x - a.x - (b.x - a.x) * t, q.z - a.z - (b.z - a.z) * t) < q.R + 40; });
    const got = sim.tallOn(a, b); found += got.length; assert.equal(got.length, near.length, `line ${i}, ${L.toFixed(0)} m`); assert.ok(near.every((q) => got.includes(q)));
  }
  assert.ok(found > 300, `${found} found`);
  let hover = 0; const w = { get x() { return 0; }, z: -24000, n: 'T', k: 'pt' }, count = planned({ tall, ground: (x, z) => { if (x === 0 && z === -24000) hover++; return 0; } });
  count.start(600, 60, [w]); count.planAlt(); assert.equal(hover > 0, true); hover = reads = 0;
  for (let i = 0; i < 20; i++) { count.S.pos.z -= 60; count.planAlt(); }
  assert.ok(reads / 20 < 1200 && hover === 0, `${reads / 20} reads a refresh, the point looked up ${hover} times`);
});

// surface() knows only the water of the mesh, under half of a river's length: over the rest of the drawn river the wash raised
// brown dust, in winter dry snow, a few metres beside white spray
test('over a drawn river the wash raises spray and foam in every weather, and dust or snow only over its banks', () => {
  for (const [wx, bank] of [[{}, DUST], [{ rain: 0.85 }, null], [{ snowG: 1, snowH: -400 }, SNOW]]) {
    // the ground is dry everywhere to surface(), a river 16 m wide runs north under the helicopter
    const sim = washRig({ wx, land: { rvAt: (x) => Math.abs(x) < 8 } }), seen = { river: new Set(), bank: new Set() };
    sim.hover(3, 5, () => { for (const p of sim.puffs()) if (p.t < 0.05 && Math.abs(Math.abs(p.x) - 8) > 1.5) seen[Math.abs(p.x) < 8 ? 'river' : 'bank'].add(p.kind); });
    assert.deepEqual([...seen.river].sort(), [SPRAY, FOAM], JSON.stringify(wx));
    assert.deepEqual([...seen.bank], bank === null ? [] : [bank], JSON.stringify(wx));
  }
});
