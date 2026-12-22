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
    'resetFlight', 'placeStart', 'startState', 'hotRestore', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk',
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
      camera: { position: { add: (v) => { moved = v.length(); } } }, _t: new THREE.Vector3() });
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
    if (c.slope) sim.slopeAt = () => c.slope;
    if (c.rwy) sim.runwayAt = () => ({ name: 'Test', icao: 'TEST' });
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
    sim.run(0.1);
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
  // a meadow rising `tilt` m per metre toward the compass direction `deg`
  const meadow = (tilt, deg) => load(['slopeAt'], { groundH: (x, z) => tilt * (x * Math.sin((deg * Math.PI) / 180) - z * Math.cos((deg * Math.PI) / 180)) }).slopeAt;
  for (const deg of [0, 30, 45, 90, 135, 200]) {
    const s = meadow(0.2, deg)(100, -50);
    assert.ok(Math.abs(s - 0.2) < 1e-9, `a slope of 0.2 facing ${deg}° counts as ${s.toFixed(4)}`);
    // the Black Hawk stands on 14° (0.25) and rolls over on 16° (0.287), whichever way the meadow faces
    for (const [tilt, why] of [[0.25, null], [0.287, /prestrm/]]) {
      const sim = heli(), { S } = sim;
      sim.slopeAt = meadow(tilt, deg);
      sim.air(10, 0); S.vel.set(0, -1, 0); sim.basis();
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
