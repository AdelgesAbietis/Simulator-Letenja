// How the aircraft fly with the assist and stand on the ground (round 5, "flight"): coordinated turns at a bank the speed can carry,
// the stick's ends trading speed for height, the wings coming level after a touchdown, the helicopter's outside camera and the
// control surfaces. Runs the simulator's own code over flat ground, as flight.test.mjs does (the same helpers)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, three } from './harness.mjs';

const THREE = await three();
const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
const DEG = 180 / Math.PI;

// Runs the statements of main() between the declaration of `name` and the next declaration, as they are in index.html (such as
// the loop after PLANES that derives vs and vapp), with the names of `scope` in scope.
function after(name, scope) {
  const { src, main } = index();
  const d = main.byName.get(name), next = main.decls.find((x) => x.from >= d.to);
  new Function(...Object.keys(scope), src.slice(d.to, next.from))(...Object.values(scope));
}

// The flight model with its aircraft and the list of starts (runways from teren.json), over flat ground at height elev. With
// `ground` the ground is one long paved runway and the aircraft can roll on it (the real groundStep); without, being on the ground
// is an error. `extra` names more of the simulator to load, `stubs` what that needs. log keeps the toasts, the first crash, the
// sink rates of the touchdowns (as ldTouch gets them) and of every contact of the wheels (thump, as the sound gets them). With
// `score` the landings are scored by the game's own ldTouch, ldLift and ldStop (sim.LND), and log.touch stays empty
function flight({ elev = 0, ground = false, score = false, extra = [], stubs = {} } = {}) {
  const log = { toasts: [], crash: null, touch: [], thump: [] };
  const rwy = { paved: true, len: 9000, w: 60, ux: 0, uz: -1, ax: 0, az: 3000, bx: 0, bz: -6000, ends: [{ id: '36' }, { id: '18' }], icao: 'TEST', name: 'Test' };
  const sim = load([...extra, ...(ground ? ['groundStep'] : []), ...(score ? ['LND', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor', 'rwNear', 'grade', 'nTock', 'landedOk'] : []), 'G', 'PTW', 'PLANES', 'MECH', 'AC', 'fInt', 'flapIdx', 'clC', 'S', 'inp', '_f', 'gearH', 'basis', 'airV', 'engineRpm', 'thAt', 'sigAt', 'dltAt', 'sosAt',
    'waveCd', 'kAt', 'jetT', 'fgtT', 'thrFor', 'turb', 'updateGust', '_va', 'step', 'airStep', 'contact', 'touchdown', 'gliderVs', 'headingQuat', 'trimA',
    'resetFlight', 'airStart', 'YUP', 'placeStart', 'startState', 'hotRestore', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk', 'stallW', 'alphaFloor', 'gePhi',
    'PADS', 'padTop', 'padAt', 'HC', 'heliInflow', 'heliRotor', 'heliForces', 'heliVz', 'heliLever', 'heliCtl', 'heliAtt', 'HW', 'heliWheels', 'heliGround', 'heliTouch', 'heliStep', 'heliTrim', 'heliInit', 'wrapPi'], Object.fromEntries(Object.entries({
    THREE, D, Math: Object.assign(Object.create(Math), { random: () => 0.3 }),
    buildCessna() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0, snowG: 0, rain: 0 } }, conv: 0, toLL: () => [46.1, 14.8], convLL: () => 0, liftAt: () => 0, groundH: () => elev,
    surface: () => ({ h: elev, water: false }), rvAt: () => false, runwayAt: () => (ground ? rwy : null), slopeAt: () => 0,
    sfx: { burst() {}, thump(v) { log.thump.push(v); }, boom() {} }, toast: (m) => log.toasts.push(m), crash: (why) => { log.crash ??= why; },
    setThrUI() {}, setFlapUI() {}, setGearUI() {}, fxClear() {}, tyreTouch() {}, primeTerrain() {}, wxAnchor() {}, updateTrees() {}, obstacleCheck() {},
    ...(score ? { MIS: { on: null }, REC: { L: {}, M: {} }, recSave() {}, misLand() {} } : { LND: null, landedOk() {}, ldTouch(rw, vs) { log.touch.push(vs); }, ldLift() {} }),
    ...(ground ? {} : { groundStep() { throw new Error('the aircraft is on the ground'); } }), boom: null, scene: { remove() {} }, ...stubs,
  }).filter(([k]) => !extra.includes(k))));
  after('PLANES', { PLANES: sim.PLANES, G: sim.G });
  after('MECH', { PLANES: sim.PLANES, MECH: sim.MECH });
  after('rwyStart', { STARTS: sim.STARTS, rwyStart: sim.rwyStart, RW: sim.RW, D, PADS: sim.PADS });
  for (const r of sim.RW) r.gs = [3, 3]; // the PAPI glide path (Brnik's is 3 degrees at both ends)
  sim.rig = { root: { visible: true } };
  sim.settings.turb = false; sim.settings.assist = true;
  sim.log = log; sim.rwy = rwy; sim.elev = elev;
  sim.plane = (id) => (sim.AC = sim.PLANES.find((p) => p.id === id));
  return sim;
}

// The stall speed with `flap` degrees of flaps at sea level, indicated
const stallSpeed = (sim, flap = 0) => Math.sqrt((2 * sim.AC.m * sim.G) / (1.225 * sim.AC.S * (sim.AC.clmax + sim.fInt(sim.AC.fcm, sim.flapIdx(flap)))));

// Puts the aircraft in the air agl m over the ground, flying north at the indicated airspeed ias and sinking at sink m/s, with
// `flap` degrees of flaps and the nose where level flight needs it, the throttle at thr and the engines already there; the gear
// down when `gear`
function aloft(sim, agl, ias, { thr = 1, flap = 0, gear = false, sink = 0 } = {}) {
  const { S, AC } = sim;
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: sim.elev + 2000, hdg: 0, spd: 100, thr, flaps: flap });
  const y = sim.elev + agl + AC.gear, sg = sim.sigAt(y), v = ias / Math.sqrt(sg);
  const a = sim.clamp(((AC.m * sim.G) / (0.5 * 1.225 * sg * v * v * AC.S) - AC.cl0 - sim.fInt(AC.fcl, sim.flapIdx(flap))) / AC.cla, -0.05, 0.3);
  S.pos.set(0, y, 0); S.vel.set(0, -sink, -v); S.agl = agl; S.q.copy(sim.headingQuat(0, a)); S.pv.copy(S.vel).normalize();
  S.thr = thr; S.spool = AC.fighter ? Math.min(thr / AC.abT, 1) : thr;
  if (AC.retract) { S.gearDown = gear; S.gearPos = gear ? 1 : 0; }
}

// The bank (rad, + to the right) and the sideslip (rad, + when the air comes from the right)
const bankOf = (sim) => { sim.basis(); return Math.atan2(-sim._r.y, sim._u.y); };
const slipOf = (sim) => { sim.basis(); return Math.asin(sim._va.dot(sim._r) / sim._va.length()); };

const stepN = (sim, secs, each) => { for (let i = 0; i < Math.round(secs * 120) && !sim.log.crash; i++) { const t = i / 120; if (each(t) === false) break; sim.step(1 / 120); } };

// ---------------------------------------------------------------- turns with the assist
test('with the assist a turn is flown without a sideslip, in every aeroplane', () => {
  const bad = [];
  for (const [id, k] of [['c172', 2], ['virus', 2.2], ['velis', 1.7], ['glider', 1.6], ['pc9', 2.6], ['a320', 1.8], ['ef', 3], ['gr', 3]]) for (const r of [-0.5, 1]) {
    const sim = flight(); sim.plane(id); aloft(sim, 2000, k * stallSpeed(sim), { thr: id === 'glider' ? 0 : 0.7 });
    let ball = 0, slip = 0, n = 0;
    stepN(sim, 20, (t) => { sim.inp.roll = r; if (t > 6) { ball += Math.abs(sim.S.ball); slip = Math.max(slip, Math.abs(slipOf(sim))); n++; } });
    if (ball / n > 0.1 || slip * DEG > 0.6 || Math.sign(bankOf(sim)) !== Math.sign(r)) bad.push(`${id} stick ${r}: ball ${(ball / n).toFixed(2)}, slip up to ${(slip * DEG).toFixed(2)} degrees`);
  }
  assert.deepEqual(bad, []);
});

test('with the assist the stick held over flies a turn the speed can carry: no stall warning in the end, and the height is kept', () => {
  const bad = [];
  for (const [id, v, thr, flap, loss] of [['c172', 2.1, 0.8, 0, 30], ['c172', 1.5, 0.6, 30, 90], ['virus', 2.2, 0.4, 0, 30], ['velis', 1.7, 0.8, 0, 30], ['pc9', 2.6, 0.7, 0, 30], ['pc9', 2, 1, 0, 30], ['ef', 2, 0.5, 0, 30], ['gr', 2, 0.5, 0, 30]]) {
    const sim = flight(), AC = sim.plane(id); aloft(sim, 2000, v * stallSpeed(sim, flap), { thr, flap }); const S = sim.S, y0 = S.pos.y; let horn = 0, late = 0, low = 0;
    stepN(sim, 60, (t) => { sim.inp.roll = 1; if (sim.stallW()) { horn += 1 / 120; if (t > 20) late += 1 / 120; } low = Math.min(low, S.pos.y - y0); });
    const b = bankOf(sim) * DEG, lift = (sim.S.ias / stallSpeed(sim, flap)) ** 2 * Math.cos(b / DEG);
    if (late || horn > 1.5 || -low > loss || b < 25.5 || (AC.bank * DEG > b + 2 && Math.abs(lift - 1.15 ** 2) > 0.12)) bad.push(`${id} thr ${thr} flap ${flap}: warning ${horn.toFixed(1)} s, ${(-low).toFixed(0)} m lost, bank ${b.toFixed(0)}, ${Math.sqrt(lift).toFixed(2)} stall speeds of the turn`);
  }
  assert.deepEqual(bad, []);
});

test('the bank is capped by the speed only: at cruise the stick has its whole bank, near the stall 26 degrees, and by hand nothing changes', () => {
  const at = (id, k, secs, assist = true, thr = 1) => { const sim = flight(); sim.plane(id); sim.settings.assist = assist; aloft(sim, 2000, k * stallSpeed(sim), { thr }); let b = 0; stepN(sim, secs, () => { sim.inp.roll = 1; b = Math.max(b, bankOf(sim)); }); return b; };
  for (const [id, k] of [['c172', 2.1], ['virus', 2.2], ['pc9', 3.2], ['ef', 4], ['a320', 1.9], ['glider', 1.5]]) { const sim = flight(), AC = sim.plane(id), b = at(id, k, 5); assert.ok(b > AC.bank - 0.03, `${id}: ${(b * DEG).toFixed(0)} of ${(AC.bank * DEG).toFixed(0)} degrees`); }
  const slow = at('c172', 1.16, 1.2, true, 0.3); assert.ok(slow > 0.43 && slow < 0.5, `at 1.16 stall speeds the Cessna banks ${(slow * DEG).toFixed(0)} degrees`);
  assert.ok(at('c172', 1.5, 3, false) > 1.2, 'by hand the ailerons roll on');
});

// An autopilot on a flight plan with two sharp turns: its turns go through the same law
function onPlan(id, v, wind = 0, k = 1) {
  const sim = flight({ extra: ['apHold', 'apStep', 'plan', 'planOn', 'planEnd', 'planTick', 'planSteer', 'planOrbit', 'planAlt', 'planSafe', 'planMove', 'legFrom', '_pa', '_pb', 'HOV', 'apClr', 'tallTop', 'tKey', 'TALL', 'tallOn', 'hovAlt', 'planApMsg', 'kmTxt', 'hdgOf'],
    stubs: { ZGTALL: [], zgBase: (q) => q.y0, tgt: null, LIVE: new Map(), apSet() {}, apUI() {}, planUI() {}, planSave() {}, state: 'fly', X0: -2e5, XM: 2e5, Z0: -2e5, ZM: 2e5 } });
  const { S, ap, plan } = sim; sim.plane(id); sim.WX.c.we = wind; aloft(sim, 1000, v, { thr: 0.6 });
  Object.assign(plan, { pts: [[0, -12], [12, -12], [2, -22]].map(([x, z]) => ({ x: x * k * 1000, z: z * k * 1000, n: 'T', k: 'pt' })), a: 0, sx: 0, sz: 0, safe: [], orb: false });
  ap.on = true; ap.mode = 'nav'; ap.i = 0; sim.apHold();
  const out = { got: [], off: 0, slip: 0, bank: 0, lo: 1e9, hi: -1e9, horn: 0, y0: S.pos.y }; let a = 0, since = 0;
  stepN(sim, 1500, (t) => {
    if (Math.round(t * 120) % 2 === 0) { sim.apStep(1 / 60); sim.planTick(); }
    if (!sim.planOn()) return false;
    if (plan.a !== a) { out.got.push(Math.hypot(S.pos.x - plan.pts[a].x, S.pos.z - plan.pts[a].z)); a = plan.a; since = t; }
    const A = sim.legFrom(), w = plan.pts[a], ll = Math.hypot(w.x - A.x, w.z - A.z), e = ((S.pos.x - A.x) * (w.z - A.z) - (S.pos.z - A.z) * (w.x - A.x)) / ll;
    if (t - since > 1.3 * v) out.off = Math.max(out.off, Math.abs(e));
    if (t > 5) out.slip = Math.max(out.slip, Math.abs(slipOf(sim))); out.bank = Math.max(out.bank, Math.abs(bankOf(sim))); out.lo = Math.min(out.lo, S.pos.y); out.hi = Math.max(out.hi, S.pos.y); if (t > 1 && sim.stallW()) out.horn += 1 / 120;
  });
  out.done = !sim.planOn(); out.crash = sim.log.crash; return out;
}
test('on a flight plan the autopilot turns without a sideslip, passes the points and keeps to its legs and its height', () => {
  for (const [id, v, wind, k] of [['c172', 55, 0, 1], ['c172', 55, 8, 1], ['pc9', 120, 0, 3], ['a320', 140, 0, 5]]) {
    const o = onPlan(id, v, wind, k), what = `${id} wind ${wind}: ${JSON.stringify(o)}`;
    assert.ok(o.done && !o.crash && o.horn === 0 && o.slip * DEG < 0.8 && o.bank > 0.3 && o.bank < 0.56 && o.off < 150 && o.hi - o.y0 < 25 && o.y0 - o.lo < 25, what);
  }
});

// ---------------------------------------------------------------- the stick's ends: speed for height
// Flies secs seconds with the assist, the stick at p(t). Returns the steepest path up and down (degrees), the least and the greatest
// load (g), the height won, the lowest and highest indicated speed, and how long the stall warning was on
function stickAt(id, v, p, secs = 20, { agl = 1500, thr = 0.8, roll = 0 } = {}) {
  const sim = flight(), { S, inp } = sim; sim.plane(id); aloft(sim, agl, v, { thr }); const y0 = S.pos.y, o = { up: 0, dn: 0, n0: 1, n1: 1, lo: 1e9, hi: 0, horn: 0, sim };
  stepN(sim, secs, (t) => { inp.pitch = typeof p === 'number' ? p : p(t); inp.roll = roll; if (t) { const g = Math.asin(S.vel.y / S.vel.length()) * DEG; o.up = Math.max(o.up, g); o.dn = Math.min(o.dn, g); o.n0 = Math.min(o.n0, S.nz); o.n1 = Math.max(o.n1, S.nz); o.lo = Math.min(o.lo, S.ias); o.hi = Math.max(o.hi, S.ias); if (sim.stallW()) o.horn += 1 / 120; } });
  o.h = S.pos.y - y0; o.crash = sim.log.crash; return o;
}
const PROPS = [['c172', 58], ['virus', 65], ['velis', 50], ['pc9', 130]];

test('with the assist the stick held all the way back trades speed for height, then goes on in the best climb', () => {
  for (const [id, v] of PROPS) {
    const o = stickAt(id, v, 1, 4), end = stickAt(id, v, 1, 60), AC = o.sim.AC;
    assert.ok(o.up > 11 && o.up < 18.5 && o.h > 4 * AC.vsUp * 1.15, `${id}: ${o.up.toFixed(1)} degrees up, ${o.h.toFixed(0)} m in 4 s (the climb alone gives ${(4 * AC.vsUp).toFixed(0)})`);
    assert.ok(end.horn === 0 && end.lo > 1.2 * AC.vs && end.sim.S.vel.y > 1, `${id} after a minute: ${(end.sim.S.ias / AC.vs).toFixed(2)} stall speeds, ${end.sim.S.vel.y.toFixed(1)} m/s, warning ${end.horn.toFixed(1)} s`);
  }
  assert.ok(stickAt('c172', 58, 1, 5).h > 55, 'the Cessna wins 55 m and more in 5 s at 209 km/h');
  // without speed in hand there is nothing to trade: near the best climb's speed the climb stays the one it was
  const slow = stickAt('c172', 1.45 * stallSpeed(stickAt('c172', 50, 0, 0.1).sim), 1, 5); assert.ok(slow.up < 10, `${slow.up.toFixed(1)} degrees`);
  // and in a steep turn the pull stays the turn's: no more than the PC-9 is built for
  const turn = stickAt('pc9', 130, 1, 20, { roll: 1 }); assert.ok(turn.n1 < 7, `${turn.n1.toFixed(1)} g`);
});

test('with the assist the stick pushed all the way goes down a mountain side, but no faster than the aircraft may fly', () => {
  for (const [id, v, dn] of [['c172', 58, 15], ['virus', 60, 15], ['velis', 42, 13], ['pc9', 110, 15]]) {
    const o = stickAt(id, v, -1, 30, { thr: 0.5 }), AC = o.sim.AC;
    assert.ok(-o.dn > dn && -o.dn < 20.5 && o.hi < AC.vne * 1.03, `${id}: ${(-o.dn).toFixed(1)} degrees down, up to ${(o.hi * 3.6).toFixed(0)} of ${(AC.vne * 3.6).toFixed(0)} km/h`);
  }
});

test('with the assist up to half the stick asks for the same climb and sink as always, in the airliner and under the autopilot all of it', () => {
  for (const [id, v] of PROPS) for (const p of [0.5, -0.5]) {
    const o = stickAt(id, v, p, 6, { thr: 0.6 }), AC = o.sim.AC, want = p * (p > 0 ? AC.vsUp : AC.vsDn);
    assert.ok(Math.abs(o.sim.S.vel.y - want) < 0.25, `${id} stick ${p}: ${o.sim.S.vel.y.toFixed(2)} m/s, ${want} asked`);
  }
  for (const p of [1, -1]) { const o = stickAt('a320', 140, p, 12), AC = o.sim.AC, want = p > 0 ? AC.vsUp : -AC.vsDn; assert.ok(Math.abs(o.sim.S.vel.y - want) < 1, `a320 ${p}: ${o.sim.S.vel.y.toFixed(1)} m/s`); }
  // the autopilot's vertical speed is the one it asks for, whatever is left on the stick
  const sim = flight(); sim.plane('c172'); aloft(sim, 1500, 58, { thr: 0.6 }); sim.ap.on = true; sim.ap.vs = 3; sim.ap.bank = 0; stepN(sim, 5, () => { sim.inp.pitch = 1; }); assert.ok(Math.abs(sim.S.vel.y - 3) < 0.15, `autopilot: ${sim.S.vel.y.toFixed(2)} m/s`);
});

test('with the assist the light aircraft are never pushed to where things float, whatever the stick does', () => {
  for (const [id, v] of PROPS) for (const [what, p] of [['pushed', -1], ['up and let go', (t) => (t < 3 ? 1 : 0)], ['up, then down', (t) => (t < 4 ? 1 : -1)], ['to and fro', (t) => (t % 4 < 2 ? 1 : -1)]]) {
    const o = stickAt(id, v, p); assert.ok(o.n0 > 0 && o.n1 < 5, `${id} ${what}: ${o.n0.toFixed(2)} to ${o.n1.toFixed(2)} g`);
  }
});

test('pushed all the way from 150 m the ground comes little sooner than by the old 9 m/s, and no harder', () => {
  for (const [id, v] of [['c172', 58], ['virus', 58], ['velis', 48], ['pc9', 110]]) {
    const sim = flight(), AC = sim.plane(id); aloft(sim, 150, v, { thr: 0.5 }); let t5 = 0;
    stepN(sim, 60, (t) => { sim.inp.pitch = -1; t5 = t; return sim.S.agl > 5; });
    const old = 145 / AC.vsDn + 1; assert.ok(t5 > old - 3.2 && -sim.S.vel.y < AC.vsDn * 1.05, `${id}: 5 m up after ${t5.toFixed(1)} s (at ${AC.vsDn} m/s about ${old.toFixed(1)}), sinking ${(-sim.S.vel.y).toFixed(1)} m/s`);
  }
});

// ---------------------------------------------------------------- the wings come level after a touchdown
// Puts an aircraft onto the runway sinking at 1 m/s and banked by `bank` (rad), which the stick holds, and rolls out for secs seconds
function setDown(id, bank, secs, each = () => {}, opt = {}) {
  const sim = flight({ ground: true, ...opt }), AC = sim.plane(id), S = sim.S, fl = AC.glider ? 0 : AC.flaps.at(-1); aloft(sim, 0.3, 1.25 * stallSpeed(sim, fl), { thr: 0, flap: fl, gear: true, sink: 1 });
  if (bank) S.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), bank));
  let t0 = null; for (let i = 0; i < secs * 120 && !sim.log.crash; i++) { if (bank) sim.inp.roll = t0 == null ? bank / AC.bank : 0; sim.step(1 / 120); if (S.ground) { t0 ??= i; each(sim, (i - t0) / 120); } }
  return sim;
}

test('an aeroplane that touches down banked comes level in about half a second, without a jump of the picture, the low wheel on the ground', () => {
  for (const [id, bank] of [['c172', 0.15], ['c172', -0.28], ['virus', 0.25], ['velis', -0.1], ['glider', 0.14], ['pc9', 0.15], ['a320', 0.1]]) {
    let b0 = null, y0 = 0, turn = 0, rise = 0, low = 0, half = 0, over = 0, drawn = 0; const what = () => `${id} ${(bank * DEG).toFixed(1)} degrees`;
    const sim = setDown(id, bank, 3, (s, t) => {
      const b = bankOf(s), S = s.S, AC = s.AC; if (b0 == null) { b0 = b; assert.ok(Math.abs(b - bank) < 0.02, what()); } else { turn = Math.max(turn, Math.abs(b - b0)); rise = Math.max(rise, Math.abs(S.pos.y - y0)); drawn = Math.max(drawn, Math.abs(Math.abs(S.w.z) - Math.abs(b - b0) * 120)); }
      b0 = b; y0 = S.pos.y; over = Math.min(over, b * Math.sign(bank));
      if (t > 0.35) low = Math.max(low, Math.abs(S.pos.y - AC.gear - AC.mw[0] * Math.abs(Math.sin(b)))); if (t > 0.5) half = Math.max(half, Math.abs(b));
    });
    assert.ok(!sim.log.crash && sim.log.touch.length === 1, `${what()}: ${sim.log.crash}, ${sim.log.touch.length} touchdowns`);
    assert.ok(turn * DEG < 0.6 && rise < 0.01, `${what()}: up to ${(turn * DEG).toFixed(2)} degrees and ${(rise * 100).toFixed(1)} cm in a step`);
    assert.ok(low < 0.01 && half < 0.1 * Math.abs(bank) && over > -0.001, `${what()}: the low wheel ${(low * 100).toFixed(1)} cm off the ground, ${(half * DEG).toFixed(2)} degrees left after half a second, ${(over * DEG).toFixed(2)} past level`);
    assert.ok(drawn < 0.02, `${what()}: S.w carries the roll between the steps (${drawn.toFixed(3)} rad/s off)`);
    assert.ok(Math.abs(b0) < 1e-9 && sim.S.w.z === 0 && Math.abs(sim.S.pos.y - sim.AC.gear) < 1e-9, `${what()}: stands level in the end`);
  }
});

test('a touchdown with some bank scores as a level one does, and an aircraft put on the ground stands still and level', () => {
  const score = (bank) => { const sim = setDown('c172', bank, 60, () => {}, { score: true }); assert.ok(!sim.log.crash && sim.LND.done, sim.log.crash || 'still rolling'); return sim.LND; };
  const a = score(0), b = score(0.1); assert.ok(Math.abs(a.sc - b.sc) <= 2 && b.bounce === 0 && b.crab < 0.05, `${a.sc} level, ${b.sc} banked, ${b.bounce} bounces, nose ${(b.crab * DEG).toFixed(1)} degrees off`);
  for (const id of ['c172', 'pc9', 'a320']) {
    const sim = flight({ ground: true }), { S } = sim; sim.plane(id); sim.placeStart(sim.STARTS.find((s) => s.kind === 'rwy')); S.thr = 0; const e = new THREE.Euler();
    stepN(sim, 2, () => { assert.ok(Math.abs(e.setFromQuaternion(S.q, 'YXZ').z) < 1e-9 && S.w.lengthSq() === 0, id); });
    assert.equal(S.pos.y, sim.AC.gear);
  }
});

// ---------------------------------------------------------------- the helicopter's outside camera
// updateCamera() on a real three.js camera over flat ground at height 0, the aircraft 40 m up with the attitude pitch, heading, bank
// (degrees, + nose up, clockwise, right); look(): the camera's height over the aircraft and the direction of its axis in degrees
function chase(AC, pitch, hdg, bank, agl = 40) {
  const camera = new THREE.PerspectiveCamera(62, 2, 1, 1000), V = (x, y, z) => new THREE.Vector3(x, y, z), q = () => new THREE.Quaternion();
  const sim = load(['updateCamera', 'cam', 'camLag', 'camHead', 'flyLens', 'buffet', '_cq', '_f', 'basis', 'V3', 'clamp', 'sstep', 'HA'], {
    THREE, window: {}, innerWidth: 1000, innerHeight: 500, camera, state: 'fly', view: 0, toast() {}, sizeLabels() {}, surface: () => ({ h: 0 }), rig: { cockpit: {}, hide: [] },
    AC: { cam: 24, span: 16, eye: [0.5, 0.3, -2.3], ...AC }, S: { pos: V(0, agl, 0), vel: V(0, 0, 0), q: q(), ground: false, crashed: false, nz: 1, ball: 0, stall: 1, ias: 0, rwy: null } });
  const put = (p, h, b) => sim.S.q.setFromEuler(new THREE.Euler(p / DEG, -h / DEG, -b / DEG, 'YXZ'));
  const run = (secs) => { for (let i = 0; i < secs * 60; i++) sim.updateCamera(1 / 60); };
  const look = () => { const d = camera.getWorldDirection(V(0, 0, 0)), r = V(1, 0, 0).applyQuaternion(camera.quaternion); return { up: camera.position.y - sim.S.pos.y, tilt: Math.asin(d.y) * DEG, hdg: Math.atan2(d.x, -d.z) * DEG, roll: Math.asin(-r.y) * DEG }; };
  put(pitch, hdg, bank); sim.cam.dist = 24; sim.cam.fresh = true; run(1 / 60);
  return { sim, put, run, look, q: () => sim.cam.q.clone() };
}

test('the outside camera stays level behind a helicopter that brakes or speeds up, and turns with its heading', () => {
  const heli = { heli: true };
  for (const p of [15, -15, 0]) {
    const c = chase(heli, p, 0, 0), a = c.look(); assert.ok(a.up > 1.9 && a.tilt < 0.5 && a.tilt > -12, `nose ${p}: ${a.up.toFixed(1)} m over the helicopter, axis ${a.tilt.toFixed(1)} degrees`);
    // the ground ahead at the lower edge of the picture: in a stop from 40 m the landing place nearer than 50 m is in sight
    if (p === 15) assert.ok((40 + a.up) / Math.tan((31 - a.tilt) / DEG) - 24 < 50, 'the landing place is in the picture');
  }
  const swing = chase(heli, -15, 0, 0).look().tilt - chase(heli, 15, 0, 0).look().tilt; assert.ok(Math.abs(swing) < 11, `speeding up and braking swing it by ${Math.abs(swing).toFixed(1)} degrees`);
  for (const h of [0, 70, 170, -100]) { const a = chase(heli, 10, h, 0).look(); assert.ok(Math.abs(a.hdg - h) < 0.1, `heading ${h}: it looks to ${a.hdg.toFixed(1)}`); }
  // it comes to the same place from any other attitude as at a start
  const c = chase(heli, -15, 30, 0); c.put(12, 60, 20); c.run(5); assert.ok(c.q().angleTo(chase(heli, 12, 60, 20).q()) < 1e-3);
  const e = new THREE.Euler().setFromQuaternion(c.q(), 'YXZ'); assert.ok(Math.abs(e.x * DEG - 3.6) < 0.05 && Math.abs(e.z * DEG + 10) < 0.05 && Math.abs(e.y * DEG + 60) < 0.05, `${e.x * DEG} ${e.y * DEG} ${e.z * DEG}`);
});

test('behind an aeroplane the outside camera follows the whole attitude, as it always has', () => {
  for (const [p, h, b] of [[15, 0, 0], [-20, 40, 50], [5, -120, -35]]) {
    const c = chase({ cam: 17, span: 11 }, p, h, b, 500); assert.ok(c.q().angleTo(c.sim.S.q) < 1e-6);
    c.put(0, 0, 0); c.run(5); assert.ok(c.q().angleTo(c.sim.S.q) < 1e-3, 'and trails to it');
  }
});

// ---------------------------------------------------------------- the control surfaces of the model
// What the flight model commands (S.sE, S.sA, S.sR): flies secs seconds and returns the largest deflection of each, and the last
function surfaces(id, k, secs, set, { from = 0, assist = true } = {}) {
  const sim = flight({ ground: false }), { S } = sim; sim.plane(id); sim.settings.assist = assist; aloft(sim, 2000, k * stallSpeed(sim), { thr: id === 'glider' ? 0 : 0.7 }); const o = { e: 0, a: 0, r: 0, sim };
  stepN(sim, secs, (t) => { set(sim, t); if (t > from) { o.e = Math.max(o.e, Math.abs(S.sE)); o.a = Math.max(o.a, Math.abs(S.sA)); o.r = Math.max(o.r, Math.abs(S.sR)); } });
  return o;
}

test('with the assist the ailerons move while the bank changes and stand neutral in the turn, and the autopilot moves them too', () => {
  for (const [id, k] of [['c172', 2], ['virus', 2], ['pc9', 2.6], ['glider', 1.6], ['a320', 1.8], ['ef', 3], ['gr', 3]]) {
    const turn = (s) => { s.inp.roll = 0.6; }, roll = surfaces(id, k, 0.3, turn), on = surfaces(id, k, 12, turn, { from: 6 });
    assert.ok(roll.a > 0.5 && roll.sim.S.sA > 0 && on.a < 0.05 && on.e < 0.3 && on.r < 0.1, `${id}: ${roll.a.toFixed(2)} rolling in, ${on.a.toFixed(2)} ailerons, ${on.e.toFixed(2)} elevator, ${on.r.toFixed(2)} rudder in the turn`);
    const back = surfaces(id, k, 12.2, (s, t) => { s.inp.roll = t < 12 ? 0.6 : 0; }); assert.ok(back.sim.S.sA < -0.2, `${id}: rolling out they go the other way (${back.sim.S.sA.toFixed(2)})`);
  }
  const up = surfaces('c172', 2, 0.15, (s) => { s.inp.pitch = 1; }), dn = surfaces('c172', 2, 0.15, (s) => { s.inp.pitch = -1; }); assert.ok(up.sim.S.sE > 0.2 && dn.sim.S.sE < -0.1, `pulled ${up.sim.S.sE.toFixed(2)}, pushed ${dn.sim.S.sE.toFixed(2)}`);
  const held = surfaces('c172', 2, 8, (s) => { s.inp.pitch = 1; }, { from: 6 }); assert.ok(held.e < 0.1, `in the steady climb the elevator is back in the middle (${held.e.toFixed(2)})`);
  const pedal = surfaces('c172', 2, 0.1, (s) => { s.inp.yaw = 0.7; }); assert.ok(pedal.sim.S.sR > 0.6, `the rudder goes with the pedals (${pedal.sim.S.sR.toFixed(2)})`);
  const ap = (s) => { s.ap.on = true; s.ap.vs = 0; s.ap.bank = -0.4; }, a = surfaces('c172', 2, 0.3, ap, { assist: false }), b = surfaces('c172', 2, 12, ap, { from: 6, assist: false }); assert.ok(a.sim.S.sA < -0.3 && b.a < 0.05, `autopilot: ${a.sim.S.sA.toFixed(2)} rolling in, ${b.a.toFixed(2)} in the turn`);
});

test('by hand and on the wheels the surfaces stand where the stick and the pedals are, and a new start has them neutral', () => {
  const set = (s) => { Object.assign(s.inp, { pitch: 0.3, roll: -0.4, yaw: 0.2 }); }, got = (s) => [s.S.sE, s.S.sA, s.S.sR];
  for (const id of ['c172', 'a320', 'ef']) assert.deepEqual(got(surfaces(id, 2, 0.5, set, { assist: false }).sim), [0.3, -0.4, 0.2], id);
  const sim = flight({ ground: true }), st = sim.STARTS.find((s) => s.kind === 'rwy'); sim.plane('c172'); sim.placeStart(st); set(sim); sim.step(1 / 120); assert.ok(sim.S.ground); assert.deepEqual(got(sim), [0.3, -0.4, 0.2]);
  sim.placeStart(st); assert.deepEqual(got(sim), [0, 0, 0]);
});

test('the model shows them, a tenth of a second behind, in the light aircraft and the fighters', () => {
  const piv = () => ({ rotation: { x: 0, y: 0, z: 0 } }), g = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const S = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), flap: 0, thr: 0, gearPos: 1, alpha: 0, cb: 0, sE: 0.5, sA: 1, sR: -0.5 }, inp = { pitch: 0, roll: -1, yaw: 1 };
  const R = { root: g(), beacon: {}, ailL: piv(), ailR: piv(), elev: piv(), rud: piv(), flapL: piv(), flapR: piv() }, sim = load(['updatePlane', 'beaconOn'], { THREE, rig: R, S, inp, spinProp() {} });
  for (let i = 0; i < 6; i++) sim.updatePlane(1 / 60);   // 0.1 s: 63 % of the way
  const near = (a, b) => Math.abs(a - b) < 1e-9, w = 1 - Math.exp(-1);
  assert.ok(near(R.ailL.rotation.x, 0.3 * w) && near(R.ailR.rotation.x, -0.3 * w) && near(R.elev.rotation.x, -0.175 * w) && near(R.rud.rotation.y, -0.2 * w), JSON.stringify(R.ailL.rotation));
  for (let i = 0; i < 60; i++) sim.updatePlane(1 / 60); assert.ok(Math.abs(R.ailL.rotation.x - 0.3) < 1e-3 && Math.abs(R.rud.rotation.y + 0.2) < 1e-3);
  // before the first step of the flight there is nothing to show, and nothing breaks
  S.sE = S.sA = S.sR = undefined; sim.updatePlane(1 / 60); assert.ok(Number.isFinite(R.ailL.rotation.x + R.elev.rotation.x + R.rud.rotation.y));
  // the fighters' own: the lines of R.anim that set the surfaces, as they are in the builders
  const { src, main } = index();
  for (const build of ['buildTyphoon', 'buildGripen']) {
    const d = main.byName.get(build), t = src.slice(d.from, d.to), a = t.indexOf('R.anim = (dt) => {') + 18, e = t.indexOf('\n', t.indexOf('R.rud.rotation.y', a)); assert.ok(a > 18 && e > a, build);
    const F = { rud: piv(), cans: [piv()], flp: [{ sx: -1, p: piv() }, { sx: 1, p: piv() }] }; F.elv = F.flp; Object.assign(S, { sE: 0, sA: 1, sR: -0.5 });
    const anim = new Function('dt', 'R', 'S', 'inp', 'clamp', t.slice(a, e)); for (let i = 0; i < 90; i++) anim(1 / 60, F, S, inp, (v, l, h) => Math.min(h, Math.max(l, v)));
    assert.ok(F.flp[0].p.rotation.x > 0.2 && F.flp[1].p.rotation.x < -0.2 && Math.abs(F.rud.rotation.y + 0.2) < 1e-3, `${build}: ${F.flp[0].p.rotation.x} ${F.flp[1].p.rotation.x} ${F.rud.rotation.y}`);
  }
});
