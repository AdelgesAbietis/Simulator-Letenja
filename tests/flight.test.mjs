// Flight model and starts: the fighters' engines, the approach start, the runway starts, the assist's speed protection, the speed
// on the screen and the speed the autopilot holds. Runs the simulator's own code from app/assets/index.html (through harness.mjs)
// over flat ground, in calm air unless a test sets a wind, with the scene, the HUD and the sound stubbed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, quality, source, three } from './harness.mjs';

const THREE = await three();
const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
const kmh = (v) => (v * 3.6).toFixed(1);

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

// E7
test("the Gripen's engine gives its rated 54 kN dry standing at sea level, and less dry thrust higher up", () => {
  const sim = flight(), gr = sim.plane('gr'), kN = (spool, ab, y, M) => sim.fgtT(spool, ab, y, M) / 1000;
  assert.ok(Math.abs(kN(1, 0, 0, 0) / (gr.tst / 1000) - 1) < 0.01, `full dry power at sea level standing: ${kN(1, 0, 0, 0).toFixed(1)} kN, rated ${gr.tst / 1000} kN`);
  const m09 = [0, 3000, 6000].map((y) => kN(1, 0, y, 0.9));
  assert.ok(m09[0] > m09[1] && m09[1] > m09[2], `dry thrust at Mach 0.9 at 0, 3 and 6 km: ${m09.map((t) => t.toFixed(1)).join(', ')} kN`);
  assert.ok(Math.abs(kN(1, 1, 0, 0) - gr.tab / 1000) < 0.1, `full reheat at sea level: ${kN(1, 1, 0, 0).toFixed(1)} kN`);
  assert.ok(sim.thrFor(sim.sosAt(0), 0) > gr.abT, 'Mach 1 at sea level still needs the reheat (no supercruise down low)');
  const ef = sim.plane('ef');
  assert.ok(Math.abs(kN(1, 0, 0, 0) - ef.tst / 1000) < 0.1, `the Typhoon's two EJ200 at sea level: ${kN(1, 0, 0, 0).toFixed(1)} kN`);
});

// Flies an approach start for secs seconds with the assist on, the stick asking for the descent of the glide path (-V tan gs) and
// the throttle left where the start set it. Returns the indicated airspeed at the start and at the end, its lowest and highest,
// the largest error from the glide path (m, + above it), and the crash, if any.
function approach(sim, st, secs) {
  const { S, AC, inp } = sim, r = st.r, endB = st.id === r.ends[1].id, gs = (r.gs[endB ? 1 : 0] * Math.PI) / 180;
  const ex = endB ? r.bx : r.ax, ez = endB ? r.bz : r.az, ux = endB ? -r.ux : r.ux, uz = endB ? -r.uz : r.uz;
  sim.placeStart(st);
  const ias = () => S.vel.length() * Math.sqrt(sim.sigAt(S.pos.y)); // calm air: the ground speed is the true airspeed
  const out = { ias0: ias(), lo: ias(), hi: ias(), err: 0, crash: null };
  for (let i = 0; i < secs * 120; i++) {
    const V = S.vel.length(), vs = -V * Math.tan(gs);
    inp.pitch = AC.fighter ? vs / sim.clamp(V * 0.5, 25, AC.vsUp) : vs / AC.vsDn;
    sim.step(1 / 120);
    if (sim.log.crash) { out.crash = sim.log.crash; break; }
    const e = S.pos.y - (r.elev + 15 + -((S.pos.x - ex) * ux + (S.pos.z - ez) * uz) * Math.tan(gs));
    if (Math.abs(e) > Math.abs(out.err)) out.err = e;
    out.lo = Math.min(out.lo, ias()); out.hi = Math.max(out.hi, ias());
  }
  out.ias = ias();
  return out;
}

// E1
test('the approach start begins at the approach speed as indicated airspeed, also above a high airfield', () => {
  const sim = flight({ elev: 373 }), app = sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), bad = [];
  for (const p of sim.PLANES) {
    sim.AC = p; sim.placeStart(app);
    const ias = sim.S.vel.length() * Math.sqrt(sim.sigAt(sim.S.pos.y));
    if (Math.abs(ias / p.vapp - 1) > 0.005) bad.push(`${p.id} at ${sim.S.pos.y.toFixed(0)} m: ${kmh(ias)} km/h indicated at the start, approach speed ${kmh(p.vapp)} km/h`);
  }
  assert.deepEqual(bad, []);
});

// E1
test('the A320 started on the Brnik approach stays on the glide path when the stick asks for its descent', () => {
  const sim = flight({ elev: 373 }), a320 = sim.plane('a320');
  const f = approach(sim, sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), 45);
  assert.equal(f.crash, null);
  assert.ok(Math.abs(f.err) < 10, `${f.err.toFixed(1)} m off the glide path in 45 s (indicated ${kmh(f.ias0)} -> ${kmh(f.ias)} km/h, approach speed ${kmh(a320.vapp)})`);
  assert.ok(Math.abs(f.ias - a320.vapp) < 10 / 3.6, `indicated ${kmh(f.ias)} km/h after 45 s, approach speed ${kmh(a320.vapp)} km/h`);
});

// E2
test('every powered aircraft started on the Brnik approach holds its approach speed and the glide path for 45 s', () => {
  const bad = [];
  for (const id of ['c172', 'virus', 'velis', 'pc9', 'a320', 'ef', 'gr']) {
    const sim = flight({ elev: 373 }), AC = sim.plane(id);
    const f = approach(sim, sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), 45);
    if (f.crash || f.lo < AC.vapp - 8 / 3.6 || f.hi > AC.vapp + 8 / 3.6 || Math.abs(f.err) > 15) {
      bad.push(`${id} at throttle ${sim.S.thr}: indicated ${kmh(f.lo)} to ${kmh(f.hi)} km/h (approach speed ${kmh(AC.vapp)}), ${f.err.toFixed(1)} m off the glide path${f.crash ? ', ' + f.crash : ''}`);
    }
  }
  assert.deepEqual(bad, []);
});

// E3
test('every runway start puts the aircraft at the threshold its name gives, facing down that runway', () => {
  const sim = flight(), rwy = sim.STARTS.filter((s) => s.kind === 'rwy'), bad = [];
  sim.plane('c172');
  for (const icao of ['LDZA', 'LIPZ']) assert.ok(rwy.some((s) => s.r.icao === icao), `no runway start at ${icao}`);
  for (const st of rwy) {
    sim.placeStart(st);
    const { pos, q } = sim.S;
    let at = null; // the nearest runway end of all
    for (const r of sim.RW) r.ends.forEach((e, k) => { const d = Math.hypot(pos.x - e.x, pos.z - e.z); if (!at || d < at.d) at = { r, e, k, d }; });
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), ux = at.k ? -at.r.ux : at.r.ux, uz = at.k ? -at.r.uz : at.r.uz;
    const hdg = ((Math.atan2(f.x, -f.z) * 180) / Math.PI + 360) % 360, off = ((hdg - parseInt(st.id, 10) * 10 + 540) % 360) - 180;
    if (at.e.id !== st.id || f.x * ux + f.z * uz < 0.999 || Math.abs(off) > 15 || !st.desc.includes(`· ${Math.round(at.r.len)} m`)) {
      bad.push(`${st.key} (${st.desc}): at the threshold of ${at.r.icao} ${at.e.id}, heading ${hdg.toFixed(0)} deg, on a runway of ${Math.round(at.r.len)} m`);
    }
  }
  assert.deepEqual(bad, []);
});

// E3: the Zagreb start was saved as LDZA:23 before it moved to runway 22; such a saved start stays Zagreb
test('a Zagreb start saved under its old name stays the Zagreb start', () => {
  const { src, outer } = index(), from = outer.byName.get('settings').from, to = outer.byName.get('saveSettings').from;
  const localStorage = { getItem: () => JSON.stringify({ start: 'LDZA:23', tilt15: true }) };
  const settings = new Function('localStorage', `${src.slice(from, to)}\nreturn settings;`)(localStorage); // the defaults and the saved ones, as at load
  assert.equal(settings.start, 'LDZA:22');
  assert.ok(flight().STARTS.some((s) => s.key === settings.start), 'LDZA:22 is one of the starts');
});

// E4: the fighters' rigs draw the vapour cone from S.mach and set the canards from S.alpha every frame, in the menu too (R.anim
// needs the WebGL scene, so this checks the state it reads)
test('a new start sets the Mach number and the angle of attack of the new state, not those of the last flight', () => {
  const sim = flight(), S = sim.S;
  sim.plane('ef');
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 900, hdg: 0, spd: 327, thr: null, flaps: 0 });
  sim.inp.pitch = 0.3;
  for (let i = 0; i < 120; i++) sim.step(1 / 120);
  assert.ok(S.mach > 0.94 && S.alpha > 0.01, `the last flight: Mach ${S.mach.toFixed(2)}, angle of attack ${S.alpha.toFixed(3)} rad`);
  sim.placeStart(sim.STARTS.find((s) => s.key === 'LOXZ:26L'));
  assert.equal(S.mach, 0, 'Mach on the runway at Zeltweg');
  assert.equal(S.alpha, 0, 'angle of attack on the runway at Zeltweg');
  sim.placeStart(sim.STARTS.find((s) => s.key === 'QRA'));
  assert.ok(Math.abs(S.mach - S.vel.length() / sim.sosAt(S.pos.y)) < 1e-9, `Mach ${S.mach.toFixed(3)} at the start high over Prekmurje`);
});

// ------------------------------------------------------------------ the assist flies the speed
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

// Flies secs seconds with the stick held at `stick`; ctl(t), if given, sets what else changes before each step. Returns, of the last
// `tail` seconds: the mean vertical speed, the lowest and highest indicated airspeed (in stall speeds vsf) and how long the stall
// warning was on; of the whole flight: the lowest height over the ground, the largest loss of height after the first 2 s, the
// indicated airspeed at the end, and the crash, if any. It ends at a crash and, with `land`, on the wheels
function fly(sim, secs, stick, { tail = 30, vsf = sim.AC.vs, ctl, land = false } = {}) {
  const { S, inp } = sim, n = secs * 120, n0 = (secs - tail) * 120, out = { horn: 0, lo: Infinity, hi: 0, low: Infinity, lost: 0, crash: null };
  let y0 = S.pos.y, top = 0;
  for (let i = 0; i < n; i++) {
    inp.pitch = stick; if (ctl) ctl(i / 120);
    sim.step(1 / 120);
    if (sim.log.crash) { out.crash = sim.log.crash; break; }
    if (land && S.ground) break;
    if (i === n0) y0 = S.pos.y;
    if (i >= n0) { if (!S.ground && sim.stallW()) out.horn += 1 / 120; out.lo = Math.min(out.lo, S.ias / vsf); out.hi = Math.max(out.hi, S.ias / vsf); }
    out.low = Math.min(out.low, S.agl); top = Math.max(top, S.agl); if (i > 240) out.lost = Math.max(out.lost, top - S.agl);
  }
  out.vs = (S.pos.y - y0) / tail; out.ias = S.ias / vsf;
  return out;
}

// With the assist the stick asks for a vertical speed. Held back at full power it used to slow the aircraft down to the edge of
// the stall, where it climbed worse than with half the pull and the stall warning never stopped (Cessna: 2 m/s at 96 km/h)
test('with the assist, the stick held back gives the best climb the engines have, clear of the stall warning', () => {
  const bad = [];
  for (const [id, alt] of [['c172', 500], ['virus', 500], ['velis', 500], ['pc9', 5000], ['a320', 10000]]) {
    const run = (stick) => { const sim = flight(), AC = sim.plane(id); aloft(sim, alt, (AC.jet ? 1.3 : 1.6) * AC.vs); return fly(sim, 150, stick); };
    const full = run(1), half = run(0.5);
    if (full.crash || full.horn > 0 || full.lo < 1.15 || full.hi > 1.65 || full.vs < half.vs - 0.3 || (id === 'c172' && full.vs < 3)) {
      bad.push(`${id} at ${alt} m: the stick held back climbs ${full.vs.toFixed(2)} m/s at ${full.lo.toFixed(2)} to ${full.hi.toFixed(2)} stall speeds, the stall warning on for ${full.horn.toFixed(1)} s of the last 30 s; half back climbs ${half.vs.toFixed(2)} m/s${full.crash ? ', ' + full.crash : ''}`);
    }
  }
  assert.deepEqual(bad, []);
  const sim = flight(), c172 = sim.plane('c172');
  assert.deepEqual(sim.PLANES.filter((p) => p.vy).map((p) => p.id), ['c172', 'virus', 'velis', 'pc9'], 'the propeller aircraft have a best climb speed');
  assert.ok(Math.abs(c172.vy * 3.6 - 130) < 8, `the Cessna's best climb speed: ${kmh(c172.vy)} km/h (70 knots)`);
});

// With the throttle closed the assist used to hold the height until the speed was gone, then sink at the edge of the stall with
// the warning on for good. Now it keeps 1.22 times the stall speed and glides, also with the stick pulled
test('with the engine at idle the assist glides at a safe speed, whatever the stick asks for', () => {
  const bad = [];
  for (const [id, flap] of [['c172', 0], ['c172', 30], ['virus', 20], ['velis', 0], ['pc9', 50], ['ef', 0], ['a320', 40]]) {
    for (const stick of id === 'a320' ? [0] : [0, 1]) {
      const sim = flight(), AC = sim.plane(id), vsf = stallSpeed(sim, flap);
      aloft(sim, 1500, 1.4 * vsf, { thr: 0, flap, gear: flap > 0 });
      const f = fly(sim, 60, stick, { tail: 45, vsf });
      if (f.crash || f.horn > 0 || f.ias < 1.15 || f.ias > 1.3 || f.vs > -1 || sim.S.thr !== 0) {
        bad.push(`${id}, flaps ${flap}, stick ${stick}: ${f.ias.toFixed(2)} stall speeds after 60 s, sinking ${(-f.vs).toFixed(1)} m/s, the stall warning on for ${f.horn.toFixed(1)} s after the first 15 s${f.crash ? ', ' + f.crash : ''}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

// Held back from the start of the roll, the stick lifts the aircraft off at its lowest speed. It used to stay there, climbing
// 2 m/s with the stall warning on (Cessna: 45 s of the first minute); now it gathers speed first and then climbs
test('a take-off with the stick held back all the way flies out of the stall warning and climbs away', () => {
  for (const [id, least] of [['c172', 120], ['velis', 110], ['pc9', 700], ['a320', 400]]) {
    const sim = flight({ ground: true }), S = sim.S;
    sim.plane(id); sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.thr = 1;
    let horn = 0, top = 0, lost = 0;
    for (let i = 0; i < 60 * 120 && !sim.log.crash; i++) {
      sim.inp.pitch = 1; sim.step(1 / 120);
      if (!S.ground) { if (sim.stallW()) horn += 1 / 120; top = Math.max(top, S.agl); lost = Math.max(lost, top - S.agl); }
    }
    assert.equal(sim.log.crash, null, id);
    assert.ok(horn < 6.5 && lost < 0.5 && S.agl > least, `${id}: ${S.agl.toFixed(0)} m up after 60 s (at least ${least}), the stall warning on for ${horn.toFixed(1)} s, ${lost.toFixed(1)} m of height lost on the way`);
  }
});

// The speed protection must not take the last metres from the pilot. Low and slow with the engines at idle, full throttle and
// the stick back still fly the Airbus away (the protection counts the thrust that is coming); flaps that come up early cost
// climb, not height; and a glide nobody flares, or one with the stick just held back, ends on the wheels, not in a stall from 25 m
test('near the ground the speed protection leaves a late go-around, an early clean-up and an unflared glide flyable', () => {
  { // 15 m up, 5 % over the stall, sinking 4 m/s, engines at idle
    const sim = flight({ ground: true }), AC = sim.plane('a320'), vsf = stallSpeed(sim, 40);
    aloft(sim, 15, 1.05 * vsf, { thr: 0, flap: 40, gear: true, sink: 4 });
    const f = fly(sim, 40, 1, { vsf, ctl: () => { sim.S.thr = 1; } });
    assert.ok(!f.crash && sim.log.touch.length === 0 && f.low > 3 && sim.S.agl > 300, `a go-around from 15 m at 1.05 stall speeds: lowest ${f.low.toFixed(1)} m, ${sim.S.agl.toFixed(0)} m after 40 s${f.crash ? ', ' + f.crash : ''}`);
  }
  { // a go-around from 12 m at the approach speed, flaps and gear up after 5 s
    const sim = flight({ ground: true }), AC = sim.plane('a320'), S = sim.S;
    aloft(sim, 12, AC.vapp, { thr: 1, flap: 40, gear: true, sink: 3 }); S.spool = 0.3;
    const f = fly(sim, 60, 1, { ctl: (t) => { if (t >= 5) { S.flapT = 0; S.gearDown = false; } } });
    assert.ok(!f.crash && f.lost < 2 && S.agl > 400, `flaps up 5 s into a go-around: ${f.lost.toFixed(1)} m of height lost, ${S.agl.toFixed(0)} m after 60 s${f.crash ? ', ' + f.crash : ''}`);
  }
  for (const [id, flap, stick] of [['c172', 0, 0], ['c172', 30, 1], ['velis', 20, 0.5], ['pc9', 50, 1], ['a320', 40, 0]]) { // idle from 150 m
    const sim = flight({ ground: true }), vsf = (sim.plane(id), stallSpeed(sim, flap));
    aloft(sim, 150, 1.3 * vsf, { thr: 0, flap, gear: true });
    const f = fly(sim, 120, stick, { vsf, land: true });
    assert.equal(f.crash, null, `${id}, flaps ${flap}, gliding to the ground with the stick at ${stick}`);
    assert.ok(sim.S.ground && -sim.log.touch[0] < 3.2, `${id}, flaps ${flap}, stick ${stick}: touched down at ${(-sim.log.touch[0]).toFixed(2)} m/s`);
  }
});

// ------------------------------------------------------------------ the speed on the screen
// The readout showed the speed of the flight over the ground, vertical speed and wind included, while the stall warning, the
// speed limits and the hints ("pull at 100 km/h") all go by the airspeed: into a 10 m/s wind the Cessna stalled at "58 km/h"
test('the speed on the screen is the airspeed: indicated for the light aircraft, true for the jets, the wheels\' when taxiing', () => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), S = { vel: V(0, 0, 0), ias: 0, sig: 1, ground: false };
  const sim = load(['hudSpeed', 'shownAir', 'lerp', 'clamp'], { S, AC: null });
  const shows = (AC, st) => { sim.AC = AC; Object.assign(S, { ground: false, sig: 1 }, st); return sim.hudSpeed(); };
  const c172 = { vs: 25.9 }, glider = { vs: 23, glider: true }, a320 = { vs: 75.9, jet: true }, ef = { vs: 60, jet: true, fighter: true }, uh60 = { vs: 18, heli: true };
  assert.equal(shows(c172, { vel: V(0, 0, -30), ias: 40 }), 40, 'the Cessna 30 m/s over the ground into a 10 m/s wind');
  assert.equal(shows(c172, { vel: V(0, -6, -55), ias: 40 }), 40, 'the same airspeed with the wind behind, in a descent');
  assert.ok(Math.abs(shows(c172, { vel: V(0, 0, -50), ias: 50 * Math.sqrt(0.74), sig: 0.74 }) - 43.01) < 0.01, 'at 3000 m the Cessna shows the indicated speed, as its instrument does');
  assert.equal(shows(glider, { vel: V(20, 2, -10), ias: 28 }), 28, 'the glider circling in a thermal in wind');
  assert.ok(Math.abs(shows(a320, { vel: V(0, 0, -260), ias: 135, sig: 0.337 }) - 232.6) < 0.1, 'the Airbus at 10 000 m shows the true airspeed (838 km/h), which goes with its Mach number');
  assert.ok(Math.abs(shows(ef, { vel: V(0, 0, -300), ias: 200, sig: 0.5 }) - 282.8) < 0.1, 'the fighter too');
  assert.equal(shows(c172, { ground: true, vel: V(0, 0, 0), ias: 6 }), 0, 'parked in a 6 m/s wind');
  assert.equal(shows(c172, { ground: true, vel: V(0, 0, -3), ias: 7.5 }), 3, 'taxiing');
  assert.equal(shows(c172, { ground: true, vel: V(0, 0, -20), ias: 26 }), 26, 'in the take-off roll the airspeed, which the hint for pulling the stick is about');
  const mid = shows(c172, { ground: true, vel: V(0, 0, -4), ias: 0.375 * 25.9 });
  assert.ok(mid > 4 && mid < 0.375 * 25.9, `between the two the number does not jump: ${mid.toFixed(2)} m/s`);
  assert.equal(shows(uh60, { vel: V(0, 0, 0), ias: 8 }), 0, 'the helicopter hovering in an 8 m/s wind: its speed over the ground');
  assert.equal(shows(uh60, { vel: V(0, 0, -40), ias: 48 }), 40);
  for (const f of ['updateHUD', 'pause']) assert.ok(source(f).includes('hudSpeed() * 3.6'), `${f} shows hudSpeed()`);
  // the autopilot's card names the speed it holds (a true airspeed) as the readout shows it
  const els = {}, $ = (id) => (els[id] ??= { textContent: '', hidden: false });
  const card = load(['tgtCard', 'shownAir'], { tgt: null, LIVE: new Map(), $, planOn: () => false, ap: { on: true, alt: 3000, hdg: 0, spd: 50 }, S: { sig: 0.74 }, AC: c172, conv: 0, THREE });
  card.tgtCard();
  assert.equal(els.tgSpd.textContent, '155 km/h', 'the Cessna held at 50 m/s true at 3000 m');
  card.AC = a320; card.tgtCard();
  assert.equal(els.tgSpd.textContent, '180 km/h', 'a jet');
});

// The autopilot held the speed over the ground. Engaged into a 12 m/s wind and turned round, it kept that speed downwind, 24 m/s
// less through the air: throttle closed, the Cessna sank 110 m at the edge of the stall. It holds the speed through the air
test('the autopilot holds the speed through the air: turned downwind in a wind it keeps its airspeed and its height', () => {
  const sim = flight({ extra: ['airV', 'apHold', 'apStep'], stubs: { tgt: null, LIVE: new Map(), planOn: () => false, apSet() {}, apUI() {}, state: 'fly' } });
  const { S, ap } = sim, AC = sim.plane('c172'), w = new THREE.Vector3();
  sim.WX.c.wn = -12;   // 12 m/s from the north, on the nose
  aloft(sim, 1000, 1.6 * AC.vs, { thr: 0.6 });
  S.vel.add(sim.wxWindAt(1000, S.pos.y, w));   // the aircraft has its airspeed in the moving air
  assert.ok(w.z > 11.5 && w.z < 12.5, `wind ${w.z.toFixed(1)} m/s towards the south`);
  for (let i = 0; i < 240; i++) sim.step(1 / 120);
  ap.on = true; ap.mode = 'hold'; ap.i = 0; sim.apHold();
  const ias0 = S.ias, y0 = S.pos.y;
  assert.ok(Math.abs(ap.spd * Math.sqrt(S.sig) - ias0) < 0.5, `it holds ${kmh(ap.spd * Math.sqrt(S.sig))} km/h indicated, engaged at ${kmh(ias0)} (over the ground ${kmh(S.vel.length())})`);
  let lo = Infinity, hi = 0, off = 0, horn = 0;
  for (let i = 0; i < 180 * 120; i++) {
    if (i === 30 * 120) ap.hdg += Math.PI;   // turn round
    if (i % 2 === 0) sim.apStep(1 / 60);
    sim.step(1 / 120);
    assert.equal(sim.log.crash, null);
    if (sim.stallW()) horn += 1 / 120;
    if (i > 10 * 120) { lo = Math.min(lo, S.ias); hi = Math.max(hi, S.ias); off = Math.max(off, Math.abs(S.pos.y - y0)); }
  }
  assert.ok(S.vel.z > 0 && Math.abs(Math.hypot(S.vel.x, S.vel.z) - (ap.spd + w.z)) < 1.5, `flying south at ${kmh(Math.hypot(S.vel.x, S.vel.z))} km/h over the ground, the wind behind`);
  assert.ok(lo > 0.93 * ias0 && hi < 1.07 * ias0 && off < 15 && horn === 0, `indicated ${kmh(lo)} to ${kmh(hi)} km/h (engaged at ${kmh(ias0)}), ${off.toFixed(0)} m off its height at most, the stall warning on for ${horn.toFixed(1)} s`);
});

// ------------------------------------------------------------------ the throttle for level flight, the Airbus's alpha floor
// thrFor() left out the drag of the angle of attack that step() counts (cda), so the throttle it gave an air start, "Za njim" and
// the autopilot was 1 to 11 % short: with the assist holding the height the Cessna lost 3 m/s in a minute, by hand it sank 17 m
test('a start in the air gets the throttle that holds its speed in level flight', () => {
  const bad = [];
  const start = (id, k, assist) => {
    const sim = flight(), AC = sim.plane(id), { S, inp } = sim, alt = 1000;
    sim.settings.assist = assist;
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt, hdg: 0, spd: (k * AC.vs) / Math.sqrt(sim.sigAt(alt)), thr: null, flaps: 0 });
    const v0 = S.vel.length(), y0 = S.pos.y;
    // by hand the ailerons hold the wings level against the propeller's pull: the height lost in a bank is not the throttle's
    for (let i = 0; i < 60 * 120; i++) { if (!assist) inp.roll = -2 * bankOf(sim); sim.step(1 / 120); }
    assert.equal(sim.log.crash, null);
    return { dv: S.vel.length() - v0, dy: S.pos.y - y0, thr: S.thr };
  };
  for (const [id, k] of [['c172', 1.6], ['c172', 1.8], ['virus', 1.8], ['velis', 1.6], ['pc9', 1.8], ['a320', 1.8], ['ef', 2.2]]) {
    const f = start(id, k, true);   // the assist holds the height: a throttle that is short shows as speed lost
    if (Math.abs(f.dv) > 0.5 || Math.abs(f.dy) > 5) bad.push(`${id} at ${k} stall speeds, throttle ${f.thr.toFixed(3)}: ${f.dv.toFixed(2)} m/s and ${f.dy.toFixed(0)} m after a minute with the assist`);
  }
  for (const [id, k] of [['c172', 1.6], ['pc9', 1.8]]) {
    const f = start(id, k, false);   // by hand the aircraft keeps its trimmed speed: a throttle that is short shows as height lost
    if (Math.abs(f.dy) > 6) bad.push(`${id} at ${k} stall speeds, throttle ${f.thr.toFixed(3)}: ${f.dy.toFixed(0)} m after a minute by hand`);
  }
  assert.deepEqual(bad, []);
});

// The Airbus's alpha floor had no height condition: flown by hand, a flare held a little too long ended with the engines at
// full thrust a few metres over the runway and the aircraft going round by itself. The real one inhibits it below 100 ft
test('the Airbus\'s alpha floor is inhibited in the last 30 m, and the assist still sets it off when the stick asks for a climb at idle', () => {
  const floor = (sim) => sim.log.toasts.some((t) => t.includes('polni potisk'));
  // from agl m over the runway at the approach speed with the engines at idle, sinking 3 m/s; pull(S) is the stick
  const flare = (agl, assist, pull, secs) => {
    const sim = flight({ ground: true }), AC = sim.plane('a320'), { S } = sim;
    sim.settings.assist = assist;
    aloft(sim, agl, AC.vapp, { thr: 0, flap: 40, gear: true, sink: 3 });
    for (let i = 0; i < secs * 120 && !sim.log.crash && !S.ground; i++) { sim.inp.pitch = pull(S); sim.step(1 / 120); }
    return sim;
  };
  { // by hand, 12 m up: the pilot holds the aircraft off (pulls while it sinks more than 0.5 m/s) until it has no speed left
    const sim = flare(12, false, (S) => (S.vel.y < -0.5 ? 0.25 : 0), 40);
    assert.ok(sim.S.thr === 0 && !floor(sim), `held off from 12 m by hand: throttle ${sim.S.thr}, toasts ${JSON.stringify(sim.log.toasts)}`);
  }
  { // by hand, 300 m up, the same pull: there the engines do go to full thrust
    const sim = flare(300, false, (S) => (S.vel.y < -0.5 ? 0.25 : 0), 40);
    assert.ok(sim.S.thr === 1 && floor(sim) && sim.S.agl > 250, `at 300 m by hand: throttle ${sim.S.thr}, ${sim.S.agl.toFixed(0)} m up`);
  }
  { // with the assist the speed protection keeps the wing from that angle of attack: a stick that asks for a climb sets it off
    const sim = flare(300, true, () => 0.3, 10);
    assert.ok(sim.S.thr === 1 && floor(sim) && sim.S.agl > 250, `at 300 m with the assist, the stick back: throttle ${sim.S.thr}, ${sim.S.agl.toFixed(0)} m up`);
  }
  { // the stick let go asks for nothing: a glide at a safe speed, no thrust
    const sim = flare(300, true, () => 0, 25), vsf = stallSpeed(sim, 40);
    assert.ok(sim.S.thr === 0 && !floor(sim) && sim.S.ias > 1.15 * vsf, `at 300 m with the assist, the stick let go: throttle ${sim.S.thr} at ${(sim.S.ias / vsf).toFixed(2)} stall speeds`);
  }
  { // and in the flare the assist leaves the engines alone too
    const sim = flare(25, true, () => 0.3, 40);
    assert.ok(sim.S.thr === 0 && !floor(sim) && sim.S.ground && !sim.log.crash, `from 25 m with the assist, the stick back: throttle ${sim.S.thr}, touched down at ${(-sim.log.touch[0]).toFixed(2)} m/s${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// ------------------------------------------------------------------ ground effect
// The ground effect took half the gear's height as the wing's height over the runway, as if every wing hung under the cabin
// floor, in a formula that fades much sooner with height than the handbooks' figures (28 % less induced drag a tenth of a span up,
// where Wieselsberger's theory gives 47.6 %). On its wheels the high-wing Cessna, its wing 2.2 m up, got more of it than the
// low-wing PC-9. Now it goes by the wing's own height and the handbook's strength; the float in the flare stays about as it was
test('ground effect goes by the height of the wing and the handbook figures: the high wing feels less of it than the low one', () => {
  // the share of the induced drag left: 47.6 % less at a tenth of the span, 23.5 % at a quarter, 1.4 % at a whole span
  const { gePhi } = load(['gePhi']);
  for (const [hb, cut] of [[0.1, 0.476], [0.25, 0.235], [1, 0.014]]) {
    assert.ok(Math.abs(1 - gePhi(hb) - cut) < 0.015, `${hb} spans up the induced drag is ${((1 - gePhi(hb)) * 100).toFixed(1)} % less (handbook: ${(cut * 100).toFixed(1)} %)`);
  }
  assert.ok(gePhi(0) === 0 && gePhi(0.05) < gePhi(0.1) && gePhi(3) > 0.999, 'none of it left on the ground, all of it three spans up');
  // the lift on the wheels at v m/s as a share of what the wing gives far from the ground, from the weight left on the wheels
  const lift = (id, v) => {
    const sim = flight({ ground: true }), AC = sim.plane(id), { S } = sim;
    sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.vel.set(0, 0, -v);
    sim.step(1 / 120);
    return ((1 - S.lw) * AC.m * sim.G) / (0.5 * 1.225 * v * v * AC.S * AC.cl0);
  };
  const c172 = lift('c172', 30), pc9 = lift('pc9', 45);
  assert.ok(c172 > 1.02 && c172 < 1.04, `the Cessna's wing, 2.2 m over the runway (a fifth of its span), lifts ${((c172 - 1) * 100).toFixed(1)} % more than in free air`);
  assert.ok(pc9 > c172 + 0.003 && pc9 < 1.05, `the low wing of the PC-9, 1.5 m over it, more: ${((pc9 - 1) * 100).toFixed(1)} %`);
  // 1 m over the runway at 1.3 times the stall speed, engines at idle, the stick let go: how far until the wheels touch
  const float = (id, flap) => {
    const sim = flight({ ground: true }), { S } = sim; sim.plane(id);
    aloft(sim, 1, 1.3 * stallSpeed(sim, flap), { thr: 0, flap, gear: true });
    const f = fly(sim, 60, 0, { land: true });
    assert.ok(S.ground && !f.crash, `${id} touches down${f.crash ? ': ' + f.crash : ''}`);
    return -S.pos.z;
  };
  const a320 = float('a320', 40), ces = float('c172', 30);
  assert.ok(a320 > 800 && a320 < 1150, `the Airbus floats ${a320.toFixed(0)} m (930 m before)`);
  assert.ok(ces > 125 && ces < 185, `the Cessna floats ${ces.toFixed(0)} m (154 m before)`);
  // and the take-off roll stays what it was: full throttle, the stick back at the speed the start's hint gives
  for (const [id, most] of [['c172', 300], ['velis', 300], ['pc9', 350], ['a320', 1300]]) {
    const sim = flight({ ground: true }), AC = sim.plane(id), { S } = sim;
    sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.thr = 1;
    const z0 = S.pos.z;
    for (let i = 0; i < 60 * 120 && S.ground && !sim.log.crash; i++) { sim.inp.pitch = S.ias * 3.6 >= AC.vr ? 1 : 0; sim.step(1 / 120); }
    assert.ok(!S.ground && !sim.log.crash && z0 - S.pos.z < most, `${id} lifts off after ${(z0 - S.pos.z).toFixed(0)} m (${most} m at most)`);
  }
});

// ------------------------------------------------------------------ on the wheels: the tyres
// The nose (heading) and the speed across it (to the right) of an aircraft on its wheels
const YXZ = new THREE.Euler();
const noseDeg = (S) => (-YXZ.setFromQuaternion(S.q, 'YXZ').y * 180) / Math.PI;
const sideSpeed = (S) => { const y = YXZ.setFromQuaternion(S.q, 'YXZ').y; return S.vel.x * Math.cos(y) - S.vel.z * Math.sin(y); };

// groundStep took the sideways speed away at 10 per second whatever its size and never turned the nose: touching down in the
// crab of an 8 m/s crosswind the Cessna was pulled sideways with 6 g (tyres give about 0.7) and then ran where its nose pointed,
// 15 degrees off the runway. On a nose-wheel aircraft the tyres swing the nose toward the track while they scrub
test('a touchdown in a crab keeps to its track and swings the nose into it, with no more side force than the tyres have', () => {
  // the runway runs north; the wind blows from the west, xw m/s at the ground. The aircraft comes down half a metre up along the
  // centre line, its nose into the wind as it flew the approach, and touches; then nobody steers (or `pilot` does, with the rudder)
  const land = (id, xw, { assist = true, flap = 10, pilot = false } = {}) => {
    const sim = flight({ ground: true }), { S, inp } = sim; sim.plane(id);
    sim.settings.assist = assist; sim.WX.c.we = xw / 0.7;   // the wind near the ground is 0.7 of the wind above (wxWindAt)
    const va = 1.25 * stallSpeed(sim, flap), vg = Math.sqrt(va * va - xw * xw), crab = Math.atan2(xw, vg);
    aloft(sim, 0.5, va, { thr: 0, flap, gear: true, sink: 1 });
    S.vel.set(0, -1, -vg); S.pv.copy(S.vel).normalize(); S.q.premultiply(sim.headingQuat(-crab));
    const out = { crab: (crab * 180) / Math.PI, g: 0, off: 0, x0: null, crash: null };
    for (let i = 0; i < 90 * 120; i++) {
      inp.yaw = S.ground && pilot ? sim.clamp(-(S.pos.x - out.x0) * 0.15 - S.vel.x * 0.4, -1, 1) : 0;
      const on = S.ground, vx = S.vel.x, vz = S.vel.z;
      sim.step(1 / 120);
      if (sim.log.crash) { out.crash = sim.log.crash; break; }
      if (!S.ground) continue;
      out.x0 ??= S.pos.x;
      // the acceleration across the way the aircraft is going
      if (on) out.g = Math.max(out.g, Math.abs(((S.vel.x - vx) * -vz + (S.vel.z - vz) * vx) * 120) / (Math.hypot(vx, vz) || 1) / sim.G);
      out.off = Math.max(out.off, Math.abs(S.pos.x - out.x0));
      if (Math.hypot(S.vel.x, S.vel.z) < 0.3) break;
    }
    out.nose = noseDeg(S);
    return out;
  };
  const say = (f) => `touched down with the nose ${f.crab.toFixed(1)}° into the wind: up to ${f.g.toFixed(2)} g sideways, ${f.off.toFixed(1)} m to the side of where it touched, stopped with the nose ${f.nose.toFixed(1)}° off the runway${f.crash ? ', ' + f.crash : ''}`;
  for (const [id, xw, flap, most] of [['c172', 8, 10, 8], ['velis', 8, 10, 8], ['pc9', 10, 23, 15], ['a320', 12, 40, 60]]) {
    const f = land(id, xw, { flap });
    assert.ok(!f.crash && f.crab > 9 && f.g < 0.75 && f.off < most && Math.abs(f.nose) < 6, `${id} with the assist, hands off, ${say(f)}`);
  }
  // steered with the rudder it stays on the centre line; by hand the fin still turns the nose into the wind, so there it has to be
  for (const [id, xw, flap, assist] of [['c172', 8, 10, true], ['c172', 8, 10, false], ['a320', 12, 40, true]]) {
    const f = land(id, xw, { flap, assist, pilot: true });
    assert.ok(!f.crash && f.g < 0.75 && f.off < 4, `${id} ${assist ? 'with the assist' : 'by hand'}, steered with the rudder, ${say(f)}`);
  }
});

// Rain and snow lowered only the braking, so a soaked or snowy runway steered like a dry one. And a crosswind must not turn into
// a trap on the take-off roll: with the assist the aircraft keeps its heading and the centre line as before (the wind's own push
// the tyres hold whatever their grip, as they did)
test('wet and snowy runways slide in a turn at speed; taxiing turns as tightly on snow as on a dry runway, and a crosswind take-off roll keeps the centre line', () => {
  // rolling at v m/s (the throttle keeps the speed), full rudder to the right for 3 s: the turn of the nose and the largest sideways speed
  const turn = (id, v, wx = {}) => {
    const sim = flight({ ground: true }), { S, inp } = sim; sim.plane(id); Object.assign(sim.WX.c, wx);
    sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.vel.set(0, 0, -v);
    let side = 0;
    for (let i = 0; i < 3 * 120; i++) {
      S.thr = sim.clamp(0.3 + (v - Math.hypot(S.vel.x, S.vel.z)) * 0.3, 0.06, 1); inp.yaw = 1;
      sim.step(1 / 120);
      assert.ok(S.ground && !sim.log.crash, `${id} at ${v} m/s stays on its wheels`);
      side = Math.max(side, Math.abs(sideSpeed(S)));
    }
    return { nose: noseDeg(S), side };
  };
  const taxi = turn('c172', 8), taxiSnow = turn('c172', 8, { snowG: 1 });
  assert.ok(taxi.nose > 40 && taxi.side < 0.3, `taxiing at 8 m/s the Cessna turns ${taxi.nose.toFixed(0)}° in 3 s, its wheels sliding ${taxi.side.toFixed(2)} m/s at most`);
  assert.ok(Math.abs(taxiSnow.nose - taxi.nose) < 1 && taxiSnow.side < 0.3, `and on snow as well: ${taxiSnow.nose.toFixed(0)}°, ${taxiSnow.side.toFixed(2)} m/s`);
  for (const [id, v] of [['c172', 30], ['a320', 60]]) {
    const dry = turn(id, v), rain = turn(id, v, { rain: 1 }), snow = turn(id, v, { snowG: 1 });
    assert.ok(dry.side < 0.7 && rain.side > 0.85 && snow.side > rain.side + 0.15 && snow.nose < 0.75 * dry.nose,
      `${id} at ${v} m/s, full rudder: dry ${dry.nose.toFixed(0)}° with ${dry.side.toFixed(2)} m/s of slide, in rain ${rain.nose.toFixed(0)}° with ${rain.side.toFixed(2)}, on snow ${snow.nose.toFixed(0)}° with ${snow.side.toFixed(2)}`);
  }
  // the take-off roll in a crosswind from the left, with the assist, nobody steering: the stick comes back at the speed of the hint
  for (const [id, xw, most] of [['c172', 8, 6], ['c172', 12, 10], ['velis', 8, 6], ['a320', 15, 6]]) {
    const sim = flight({ ground: true }), AC = sim.plane(id), { S, inp } = sim; sim.WX.c.we = xw / 0.7;
    sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.thr = 1;
    let off = 0;
    for (let i = 0; i < 60 * 120 && S.ground && !sim.log.crash; i++) { inp.pitch = S.ias * 3.6 >= AC.vr ? 0.7 : 0; sim.step(1 / 120); off = Math.max(off, Math.abs(S.pos.x)); }
    assert.ok(!S.ground && !sim.log.crash && off < most && Math.abs(noseDeg(S)) < 1, `${id} in a ${xw} m/s crosswind lifts off ${off.toFixed(1)} m from the centre line, the nose ${noseDeg(S).toFixed(1)}° off the runway`);
  }
});

// ------------------------------------------------------------------ on the wheels: the landing gear
// An arrival, scored by the game: the aircraft comes down the last half metre at `sink` m/s, at 1.2 times its stall speed with
// `flap` degrees of flaps and the throttle closed (with `dead` the engine failed, its lever open), by hand or with the assist, the
// stick held at `stick`; with `goAround` the pilot opens the throttle and pulls once the wheels have touched. It ends when the
// aircraft stands, 12 s after the first contact
// of a go-around, or at a crash. Returns every contact of the wheels: its time, the sink it came with and the speed the landing
// gear threw the aircraft back up with (0: it stayed down)
function arrive(sim, id, sink, { assist = false, stick = 0, flap = 30, goAround = false, dead = false } = {}) {
  const { S, inp } = sim; sim.plane(id); sim.settings.assist = assist;
  aloft(sim, 0.5, 1.2 * stallSpeed(sim, flap), { thr: 0, flap, gear: true, sink });
  if (dead) { S.engOut = true; S.thr = 0.8; }   // the engine has failed, its throttle lever left open
  const hits = [];
  for (let t = 0; t < 60 && !sim.log.crash && !S.landed && !(goAround && hits.length && t > hits[0].t + 12); t += 1 / 120) {
    inp.pitch = stick;
    if (goAround && hits.length) { S.thr = 1; inp.pitch = 0.5; }
    const n = sim.log.thump.length;
    sim.step(1 / 120);
    if (sim.log.thump.length > n) hits.push({ t, vs: sim.log.thump[n], up: S.ground ? 0 : S.vel.y });
  }
  return hits;
}
const tell = (hits) => hits.map((h) => `${h.vs.toFixed(2)} m/s at ${(h.t - hits[0].t).toFixed(1)} s${h.up ? `, thrown back up at ${h.up.toFixed(2)} m/s` : ', down'}`).join('; ') || 'no contact';

// touchdown() stopped every arrival it did not count as a crash dead: a Cessna that came down at 3.9 m/s (its landing gear breaks
// at 4.2) stuck to the runway like one set down at 0.5. The legs of a landing gear are springs and give part of the blow back
test('a firm arrival hops, on spring legs more than on oil struts, and costs the landing its bounce; a gentle one stays down', () => {
  // by hand, hands off: the Cessna comes back down by itself, softer, and stays
  const sim = flight({ ground: true, score: true }), { S } = sim, h = arrive(sim, 'c172', 3);
  assert.equal(h.length, 2, tell(h));
  assert.ok(h[0].vs > 2 && Math.abs(h[0].up - sim.AC.bnc * h[0].vs) < 1e-9 && sim.AC.bnc === 0.38, `the first contact: ${tell(h)}`);
  assert.ok(h[1].t - h[0].t < 2 && h[1].vs < 1.2 && h[1].up === 0 && S.ground && !sim.log.crash, `the second contact: ${tell(h)}`);
  // the score: one landing, with the sink of its first, harder contact and one bounce, which costs 10 points
  const L = sim.LND, scored = sim.log.toasts.filter((m) => /točk/.test(m));
  assert.ok(L.done && L.bounce === 1 && Math.abs(L.vs - h[0].vs) < 1e-9, `bounces ${L.bounce}, sink ${L.vs.toFixed(2)} m/s`);
  assert.equal(L.sc, sim.ldScore({ ...L, bounce: 0 }) - 10);
  assert.equal(scored.length, 1, JSON.stringify(scored));
  assert.match(scored[0], /^Pristanek na letališču Test: \d+ točk/);
  assert.match(scored[0], /1× odskok/);
  assert.match(sim.log.toasts[0], /^Dotik tal: odskok \(−\d,\d m\/s\)$/);
  // softer than 1.7 m/s nothing comes back (hands off the nose drops to the speed the Cessna is trimmed for: the stick is held back)
  const soft = flight({ ground: true, score: true }), g = arrive(soft, 'c172', 1, { stick: 0.25 });
  assert.ok(g.length === 1 && g[0].vs < 1.2 && g[0].up === 0 && soft.LND.bounce === 0, tell(g));
  // the trainer's oil struts give back half as much as the Cessna's spring legs; like every landing gear, nothing under 1.7 m/s
  let hops = 0, stays = 0;
  for (const sink of [1.4, 1.8, 2.2, 3]) {
    const pc = flight({ ground: true, score: true }), p = arrive(pc, 'pc9', sink, { flap: 50 }), up = p[0].vs > 1.7 && 0.2 * p[0].vs > 0.3 ? 0.2 * p[0].vs : 0;
    assert.ok(Math.abs(p[0].up - up) < 1e-9 && p.at(-1).up === 0 && !pc.log.crash, `the PC-9 sinking at ${sink} m/s: ${tell(p)}`);
    if (up) hops++; else if (p[0].vs > 1.2) stays++;
  }
  assert.ok(hops >= 2 && stays >= 1, `${hops} arrivals of the PC-9 hopped, ${stays} firmer than 1.2 m/s stayed down`);
  // the jets stay down as before: long struts, and their lift is taken to be dumped once the wheels touch
  for (const [id, sink, flap] of [['a320', 3, 40], ['gr', 3.5, 0]]) {
    const jet = flight({ ground: true, score: true }), j = arrive(jet, id, sink, { flap });
    assert.ok(j.length === 1 && j[0].vs > 2.5 && j[0].up === 0 && jet.S.ground && !jet.log.crash && jet.LND.bounce === 0, `${id}: ${tell(j)}${jet.log.crash ? ', ' + jet.log.crash : ''}`);
  }
  // and past what the landing gear takes it still breaks
  const hard = flight({ ground: true, score: true });
  arrive(hard, 'c172', 5.2);
  assert.match(hard.log.crash || '', /^Pretrd pristanek/);
});

// With the assist the stick asks for a flight path, and let go it holds the path level: thrown back up by its landing gear the
// aircraft floated half a metre up for over 4 s, long enough for the score to take the hard touchdown for a touch-and-go and the
// soft one after it for a new landing worth 100 points
test('with the assist a hop is one bounce of the same landing wherever the stick is, and opening the throttle goes around', () => {
  for (const [id, flap] of [['c172', 30], ['velis', 20], ['pc9', 50]]) for (const stick of [0, 0.5, -0.5]) {
    const sim = flight({ ground: true, score: true }), h = arrive(sim, id, 3, { assist: true, stick, flap }), L = sim.LND;
    const what = `${id} with the stick at ${stick}: ${tell(h)}`;
    assert.ok(!sim.log.crash && h.length === 2 && h[0].up > 0.3 && h[1].t - h[0].t < 3 && h[1].vs < 1.2 && h[1].up === 0, what);
    assert.ok(L.done && L.bounce === 1 && Math.abs(L.vs - h[0].vs) < 1e-9, `${what}: ${L.bounce} bounces, sink ${L.vs.toFixed(2)} m/s`);
    assert.deepEqual(sim.log.toasts.filter((m) => /Dotik in vzlet/.test(m)), [], what);
  }
  // a dead engine cannot go around: the hop is settled the same wherever its throttle lever was left
  const dead = flight({ ground: true, score: true }), d = arrive(dead, 'c172', 3, { assist: true, dead: true });
  assert.ok(!dead.log.crash && d.length === 2 && d[1].t - d[0].t < 3 && d[1].vs < 1.2 && dead.LND.bounce === 1, `with the engine out: ${tell(d)}`);
  // full throttle and the stick back after the hop: the aircraft climbs away, and 4 s later the firm touchdown is scored as the
  // touch-and-go it has become
  const sim = flight({ ground: true, score: true }), h = arrive(sim, 'c172', 3, { assist: true, goAround: true }), L = sim.LND;
  assert.ok(h.length === 1 && h[0].up > 0.3 && !sim.log.crash && !sim.S.ground && sim.S.agl > 15, `${tell(h)}, then ${sim.S.agl.toFixed(0)} m up`);
  assert.ok(L.done && L.bounce === 0 && Math.abs(L.vs - h[0].vs) < 1e-9);
  assert.equal(sim.log.toasts.filter((m) => /^Dotik in vzlet na letališču Test: \d+ točk/.test(m)).length, 1, JSON.stringify(sim.log.toasts));
});

// ------------------------------------------------------------------ turbulence
// The gust model made repeatable: its phases (spread by the golden angle, another set for each n), its clock and the distance flown
function gustSet(sim, n = 1) { sim.turb.ph = sim.turb.ph.map((_, i) => ((i + 1) * n * 2.399963) % 6.283); sim.turb.t = 10 * n; sim.turb.d = 1000 * n; }

// The gusts the model gives an aircraft agl m up at v m/s over secs seconds: the largest vertical and the largest horizontal one
// and the rms of the rate at which the vertical one changes
function gustStats(sim, agl, v, secs = 300) {
  const { S, turb } = sim; let up = 0, hor = 0, r2 = 0, y0 = null;
  S.ground = false; S.agl = agl; S.ias = v; S.sig = 1;
  for (let i = 0; i < secs * 120; i++) {
    sim.updateGust(1 / 120);
    up = Math.max(up, Math.abs(turb.gust.y)); hor = Math.max(hor, Math.hypot(turb.gust.x, turb.gust.z));
    if (y0 != null) r2 += ((turb.gust.y - y0) * 120) ** 2;
    y0 = turb.gust.y;
  }
  return { up, hor, rate: Math.sqrt(r2 / (secs * 120 - 1)) };
}

// updateGust built every gust from sines of time with periods of 1.5 to 33 s: level at 600 m the Cessna felt 0.96 to 1.04 g in
// fair weather and 0.88 to 1.12 g in a thunderstorm, less than real light chop, and the same pattern at 100 and at 800 km/h. And
// all of it faded over the last 40 m, the horizontal gusts too: 5 m over the runway a gusty crosswind was steady
test('turbulence is chop met by the distance flown, and near the ground only its up and down dies out', () => {
  const sim = flight(), { S, turb } = sim; sim.plane('c172'); aloft(sim, 100, 50);
  sim.settings.turb = true; Object.assign(sim.WX.c, { turb: 1, gst: 2 });
  // what the slow sines alone change the vertical gust by, m/s2 rms (their weights and rates)
  const slow = (0.8 / 2.25) * Math.sqrt(0.5 * (0.31 ** 2 + (0.7 * 0.83) ** 2 + (0.35 * 2.1) ** 2 + (0.2 * 4.3) ** 2));
  gustSet(sim); const c = gustStats(sim, 100, 50);      // a Cessna at 180 km/h
  gustSet(sim); const j = gustStats(sim, 100, 150);     // an airliner at 540 km/h
  gustSet(sim); const low = gustStats(sim, 5, 50);      // the Cessna 5 m over the runway
  gustSet(sim); const wheels = gustStats(sim, 0.05, 50); // and with its wheels a hand's width over it
  const say = (g) => `up to ${g.up.toFixed(2)} m/s up or down and ${g.hor.toFixed(2)} m/s sideways or along, changing by ${g.rate.toFixed(2)} m/s2`;
  assert.ok(c.rate > 3 * slow && j.rate > 2.5 * c.rate, `100 m up at 180 km/h the gusts are ${say(c)}, at 540 km/h ${say(j)}; the slow sines alone change by ${slow.toFixed(2)} m/s2`);
  assert.ok(c.up > 0.8 && c.up < 1.25 + 1e-9 && j.up < 1.25 + 1e-9, `the vertical gusts stay within 1.25 m/s for each unit of turbulence: ${c.up.toFixed(2)} and ${j.up.toFixed(2)}`);
  assert.ok(low.hor > 0.3 * c.hor && low.hor < 0.5 * c.hor && low.up < 0.15 * c.up, `5 m up the gusts are ${say(low)}, 100 m up ${say(c)}`);
  // on its wheels the aircraft has no gusts: they fade over the last 3 m, so nothing jolts it at lift-off or touchdown
  assert.ok(wheels.hor < 0.02 * c.hor && wheels.up < 0.02 * c.up, `5 cm up the gusts are ${say(wheels)}`);
  // twice the weather's turbulence, twice the vertical gust at the same place and time; and the same again when asked again
  const at = (tf) => { gustSet(sim, 2); sim.WX.c.turb = tf; S.ground = false; S.agl = 100; sim.updateGust(1 / 120); return turb.gust.y; };
  assert.ok(at(1) !== 0 && at(1) === at(1) && Math.abs(at(2) / at(1) - 2) < 1e-9, `the vertical gust with the turbulence at 1 and at 2: ${at(1)}, ${at(2)}`);
  // no gusts with the Turbulenca switch off, on the ground and in still weather
  for (const [what, set] of [['the switch off', () => { sim.settings.turb = false; }], ['on the ground', () => { S.ground = true; }], ['still weather', () => { sim.WX.c.turb = 0; }]]) {
    gustSet(sim); sim.settings.turb = true; sim.WX.c.turb = 1; S.ground = false; S.agl = 100;
    set(); sim.updateGust(1 / 120);
    assert.ok(turb.gust.length() === 0 && turb.roll === 0, `${what}: gust ${turb.gust.toArray()}, roll ${turb.roll}`);
  }
  // what the pilot feels: the Cessna with the assist, level at 600 m and 180 km/h for a minute
  const ride = (tf, gst) => {
    const f = flight(); f.plane('c172'); f.settings.turb = true; Object.assign(f.WX.c, { turb: tf, gst }); gustSet(f);
    aloft(f, 600, 50, { thr: 0.75 }); f.S.thr = f.thrFor(50, 0);
    const o = { lo: 9, hi: 0, bank: 0 };
    for (let i = 0; i < 60 * 120 && !f.log.crash; i++) {
      f.step(1 / 120);
      if (i > 240) { o.lo = Math.min(o.lo, f.S.nz); o.hi = Math.max(o.hi, f.S.nz); f.basis(); o.bank = Math.max(o.bank, Math.abs(Math.atan2(-f._r.y, f._u.y))); }
    }
    return Object.assign(o, { crash: f.log.crash, agl: f.S.agl, txt: `${o.lo.toFixed(2)} to ${o.hi.toFixed(2)} g, banked up to ${((o.bank * 180) / Math.PI).toFixed(0)}°, ends ${f.S.agl.toFixed(0)} m up${f.log.crash ? ', ' + f.log.crash : ''}` });
  };
  const fair = ride(0.9, 2), storm = ride(2.6, 12);
  assert.ok(!fair.crash && fair.lo < 0.95 && fair.hi > 1.05 && fair.lo > 0.8 && fair.hi < 1.2 && Math.abs(fair.agl - 600) < 15, `fair weather: ${fair.txt}`);
  assert.ok(!storm.crash && storm.lo < 0.8 && storm.hi > 1.2 && storm.lo > 0.4 && storm.hi < 1.7 && storm.bank < 0.5 && Math.abs(storm.agl - 600) < 15, `a thunderstorm: ${storm.txt}`);
});

// The gusts now reach the runway, and the first thing they must not do is turn the approach as the game sets it up (the assist,
// the throttle holding the approach speed down to the flare) into a lottery
test('with the assist an approach with power held to the flare still lands in a gusty crosswind and in a thunderstorm', () => {
  // the wind: xw m/s from the left and hw m/s on the nose (aloft; 0.7 of it at the ground)
  for (const [name, tf, gst, xw, hw, most] of [['the gusty crosswind of the Portorož task', 1.3, 5, 11.25, 1.98, 2], ['a thunderstorm', 2.6, 12, 6, 8, 3.2]]) for (const n of [1, 2, 3, 4]) {
    const sim = flight({ ground: true, score: true }), { S, inp } = sim; sim.plane('c172');
    sim.settings.turb = true; Object.assign(sim.WX.c, { turb: tf, gst, we: xw, wn: -hw }); gustSet(sim, n);
    const vref = 1.3 * stallSpeed(sim, 30), gs = Math.tan((3 * Math.PI) / 180);
    aloft(sim, 1500 * gs, vref, { thr: 0.3, flap: 30, gear: true, sink: vref * gs }); S.pos.z = 1500;
    let vs = null, x = 0, far = 0;
    // the pilot looks five times a second: the stick follows the 3° path to the point z = 0 and from 6 m up flares to a sink of
    // 0.7 m/s, the throttle holds the approach speed and closes at the flare, the wings bank toward the centre line; on the wheels
    // the rudder steers
    for (let i = 0; i < 150 * 120 && !sim.log.crash && !S.landed; i++) {
      if (!S.ground && i % 24 === 0) {
        const vg = Math.hypot(S.vel.x, S.vel.z);
        let v = -vg * gs - 0.35 * (S.agl - Math.max(S.pos.z, 0) * gs);
        if (S.agl < 6) v = Math.max(v, -0.7 + (0.7 - vg * gs) * Math.max(0, (S.agl - 1) / 6));
        inp.pitch = sim.clamp(v < 0 ? v / sim.AC.vsDn : v / sim.AC.vsUp, -1, 1);
        S.thr = S.agl < 6 ? 0 : sim.clamp(S.thr + 0.02 * (vref - S.ias), 0.05, 1);
        inp.roll = sim.clamp((sim.clamp(-S.pos.x * 0.15, -4, 4) - S.vel.x) * 0.12, -0.6, 0.6);
      }
      if (S.ground) { inp.pitch = inp.roll = 0; S.thr = 0; inp.yaw = sim.clamp(-S.pos.x * 0.15 - S.vel.x * 0.4, -1, 1); far = Math.max(far, Math.abs(S.pos.x)); }
      sim.step(1 / 120);
      if (vs == null && sim.log.thump.length) { vs = sim.log.thump[0]; x = S.pos.x; }
    }
    assert.ok(!sim.log.crash && S.landed && vs < most && Math.abs(x) < 5 && far < 10, `${name}, gusts ${n}: touched at ${vs?.toFixed(2)} m/s ${x.toFixed(1)} m from the centre line, rolled out up to ${far.toFixed(1)} m from it${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// ------------------------------------------------------------------ meadows
// slopeAt added the height differences along x and along z, so a slope whose fall line runs diagonally across the map counted up
// to 1.41 times steeper than the same slope along an axis: an aeroplane could touch down on a meadow of 11° facing north but only
// on one of 8° facing north-east, and roll on 15.6° against 11.2°
test('an aeroplane lands and rolls on a gentle meadow whichever way it faces, and not on a steep one', () => {
  // a meadow rising `tilt` m per metre toward the compass direction `deg`
  const meadow = (tilt, deg) => load(['slopeAt'], { groundH: (x, z) => tilt * (x * Math.sin((deg * Math.PI) / 180) - z * Math.cos((deg * Math.PI) / 180)) }).slopeAt;
  for (const deg of [0, 45, 135, 250]) {
    // the touchdown: 10° (0.176) holds, 12° (0.213) does not
    for (const [tilt, why] of [[0.176, null], [0.213, /^Teren je prestrm za pristanek\.$/]]) {
      const sim = flight(); sim.plane('c172'); sim.slopeAt = meadow(tilt, deg);
      aloft(sim, 0.1, 1.2 * stallSpeed(sim, 30), { thr: 0, flap: 30, gear: true, sink: 0.8 }); sim.basis();
      sim.touchdown({ h: 0, water: false });
      if (why) assert.match(sim.log.crash || '', why, `touching down on ${tilt} facing ${deg}°`);
      else assert.ok(!sim.log.crash && sim.S.ground && sim.log.touch.length === 1, `touching down on ${tilt} facing ${deg}°: ${sim.log.crash}`);
    }
    // the roll at 10 m/s: 15° (0.268) holds, 16.5° (0.296) tips the aircraft over
    for (const [tilt, why] of [[0.268, null], [0.296, /^Teren je prestrm, letalo se je prevrnilo\.$/]]) {
      const sim = flight({ ground: true }), { S } = sim; sim.plane('c172'); sim.runwayAt = () => null; sim.slopeAt = meadow(tilt, deg);
      sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' }); S.vel.set(0, 0, -10); S.thr = 0.3;
      for (let i = 0; i < 60 && !sim.log.crash; i++) sim.step(1 / 120);
      if (why) assert.match(sim.log.crash || '', why, `rolling on ${tilt} facing ${deg}°`);
      else assert.ok(!sim.log.crash && S.ground && S.vel.length() > 8, `rolling on ${tilt} facing ${deg}°: ${sim.log.crash}`);
    }
  }
});

// ------------------------------------------------------------------ by hand: the trim
// By hand the trim crept toward the angle of attack flown whenever the stick was held off centre, whatever the aircraft was doing
// and up to 3.4° short of the stall. Easing the stick back into a stall left the Cessna trimmed for 1.11 times its stall speed:
// let go, it reared up and stalled twice more, and ended flying inside the stall warning. Half a minute of gentle back pressure
// did the same, and a steep turn dragged the trim along, so the aircraft ballooned on the roll-out
test('by hand the trim follows the stick only in steady flight and never to a speed below 1.3 times the stall speed', () => {
  const start = (agl, k, thr) => {
    const sim = flight(); sim.plane('c172'); sim.settings.assist = false;
    aloft(sim, agl, k * sim.AC.vs, { thr }); sim.step(1 / 120);   // the first step sets the trim for level flight at this speed
    return sim;
  };
  // the angle of attack of 1.3 times the stall speed, and the speed (in stall speeds) the trim is set for
  const a13 = (AC) => (AC.clmax / 1.69 - AC.cl0) / AC.cla, trimmedFor = (sim) => Math.sqrt(sim.AC.clmax / (sim.AC.cl0 + sim.AC.cla * sim.S.trim));
  {
    // the stall: from a glide the stick is eased back over 20 s, held back for 6 s and let go
    const sim = start(1500, 1.4, 0), { S, inp, AC } = sim;
    let most = S.trim, stalls = 0, was = true;
    for (let i = 0; i < 86 * 120 && !sim.log.crash; i++) {
      const t = i / 120; inp.pitch = t < 20 ? t / 20 : t < 26 ? 1 : 0;
      sim.step(1 / 120);
      most = Math.max(most, S.trim);
      if (t >= 26) { if (S.stall < 0 && !was) stalls++; was = S.stall < 0; }
    }
    assert.ok(!sim.log.crash && most <= a13(AC) + 1e-6 && stalls <= 1 && trimmedFor(sim) > 1.29,
      `the trim reached ${((most * 180) / Math.PI).toFixed(1)}° (1.3 Vs is ${((a13(AC) * 180) / Math.PI).toFixed(1)}°); let go, the Cessna stalled ${stalls} more times and ends trimmed for ${trimmedFor(sim).toFixed(2)} Vs${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
  {
    // half a minute of gentle back pressure in level cruise, then hands off for half a minute
    const sim = start(1500, 1.7, 0.6), { S, inp } = sim; S.thr = sim.thrFor(1.7 * sim.AC.vs, 0);
    let horn = 0, slow = 9;
    for (let i = 0; i < 60 * 120 && !sim.log.crash; i++) {
      inp.pitch = i < 30 * 120 ? 0.2 : 0;
      sim.step(1 / 120);
      if (i >= 30 * 120) { if (sim.stallW()) horn++; slow = Math.min(slow, S.ias / sim.AC.vs); }
    }
    assert.ok(!sim.log.crash && trimmedFor(sim) > 1.29 && horn === 0 && slow > 1.05, `trimmed for ${trimmedFor(sim).toFixed(2)} Vs; hands off the speed falls to ${slow.toFixed(2)} Vs and the stall warning sounds for ${(horn / 120).toFixed(1)} s`);
  }
  {
    // a turn banked 45° held level for 20 s (1.4 g): the trim stays, and rolled out hands off the aircraft does not balloon
    const sim = start(1500, 1.7, 0.75), { S, inp } = sim; S.thr = Math.min(1, sim.thrFor(1.7 * sim.AC.vs, 0) + 0.15);
    const trim = S.trim, h = S.agl; let turned = 0, up = 0, h1 = 0;
    for (let i = 0; i < 35 * 120 && !sim.log.crash; i++) {
      const t = i / 120; sim.basis(); const bank = Math.atan2(-sim._r.y, sim._u.y);
      inp.roll = sim.clamp(((t < 20 ? Math.PI / 4 : 0) - bank) * 2.9, -1, 1);
      inp.pitch = t < 20 ? sim.clamp((h - S.agl) * 0.02 - S.vel.y * 0.08 + 0.75 * (1 / Math.cos(Math.min(Math.abs(bank), 1)) - 1), -1, 1) : 0;
      sim.step(1 / 120);
      if (i === 20 * 120 - 1) { turned = Math.abs(S.trim - trim); h1 = S.agl; }
      if (t >= 20) up = Math.max(up, S.agl - h1);
    }
    assert.ok(!sim.log.crash && turned < 0.005 && up < 10, `the turn moved the trim by ${turned.toFixed(4)} rad; rolled out, the aircraft rose ${up.toFixed(0)} m${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
  // and it still follows: the stick held a little back in a climb, or a little forward in cruise, trims that way
  for (const [stick, thr, secs, least] of [[0.2, 1, 40, 0.02], [-0.2, 0.6, 15, -0.01]]) {
    const sim = start(1500, 1.7, thr), { S, inp } = sim, trim = S.trim;
    for (let i = 0; i < secs * 120 && !sim.log.crash; i++) { inp.pitch = stick; sim.step(1 / 120); }
    assert.ok(!sim.log.crash && (S.trim - trim) / least >= 1, `the stick held at ${stick} for ${secs} s moved the trim by ${(S.trim - trim).toFixed(4)} rad${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// ------------------------------------------------------------------ by hand: rolling and turning
// An aircraft in level flight at k stall speeds, 1500 m up in calm air, flown by hand and banked by `bank` degrees (+ right)
function byHand(id, k, bank = 0) {
  const sim = flight(), AC = sim.plane(id), { S } = sim; sim.settings.assist = false;
  aloft(sim, 1500, k * AC.vs, { thr: 0 }); if (!AC.glider) S.thr = S.spool = Math.min(1, sim.thrFor(k * AC.vs, 0));
  S.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-bank * Math.PI) / 180));
  return sim;
}
// By hand the ailerons rolled every aircraft at one rate from 1.3 stall speeds up: the Cessna at 100° a second, two to three times
// too fast, and too quick to stop at the bank wanted with a thumb on the stick; the Airbus at 36° a second, where the real one's
// control laws allow 15
test('by hand a light aircraft rolls at a rate that grows with its speed, the Airbus at 15 degrees a second', () => {
  const roll = (id, k, bank) => {   // full right aileron from a bank to the left to the same bank to the right: the time, the fastest rate
    const sim = byHand(id, k, -bank); let t = 0, p = 0;
    while (bankOf(sim) < (bank * Math.PI) / 180 && t < 15) { sim.inp.roll = 1; sim.step(1 / 120); t += 1 / 120; p = Math.max(p, -sim.S.w.z); }
    return { t, p };
  };
  const bad = [], within = (what, x, lo, hi) => { if (!(x >= lo && x <= hi)) bad.push(`${what}: ${x.toFixed(3)}, not ${lo} to ${hi}`); };
  for (const id of ['c172', 'virus', 'velis']) {
    const slow = roll(id, 1.3, 30), fast = roll(id, 2.3, 30);
    within(id + ' from 30° to 30° at 1.3 stall speeds (s)', slow.t, 1.6, 2.6);
    within(id + ' the same at 2.3 stall speeds (s)', fast.t, 0.8, 0.7 * slow.t);
  }
  within('the glider from 45° to 45° at 1.4 stall speeds (s)', roll('glider', 1.4, 45).t, 3, 4.5);
  for (const k of [1.3, 2]) within(`the Airbus at ${k} stall speeds (rad/s)`, roll('a320', k, 30).p, 0.252, 0.272);
  within('the PC-9 at 1.8 stall speeds (rad/s)', roll('pc9', 1.8, 30).p, 3.5, 4);
  assert.deepEqual(bad, []);
});

// The nose followed the flight path only through a sideslip: a turn banked 30° had 2 to 3° of it with the ball 0.4 out for as long
// as it lasted, and the slip rolled the wings level by itself (the Cessna's bank was 9° after 20 s)
test('by hand a turn entered with the ailerons alone settles close to coordinated and keeps its bank; the rudder is for the roll', () => {
  const deg = (x) => (x * 180) / Math.PI, bad = [];
  for (const id of ['c172', 'virus', 'velis', 'glider']) {
    const turn = (rud) => {
      const sim = byHand(id, 1.8), { inp } = sim; let adv = 0, slip = 0;
      while (bankOf(sim) < Math.PI / 6) { inp.roll = 1; inp.yaw = rud; sim.step(1 / 120); adv = Math.max(adv, deg(slipOf(sim))); }
      inp.roll = inp.yaw = 0;
      for (let i = 1; i <= 20 * 120; i++) { sim.step(1 / 120); if (i === 5 * 120) slip = deg(slipOf(sim)); }
      return { adv, slip, bank: deg(bankOf(sim)), ball: sim.S.ball };
    };
    const a = turn(0), r = turn(0.2);
    if (!(a.adv > 1 && a.slip > 0 && a.slip < 1.3 && a.bank > 15 && a.bank < 35)) bad.push(`${id}: slip ${a.adv.toFixed(1)}° rolling in, ${a.slip.toFixed(1)}° after 5 s; bank ${a.bank.toFixed(0)}° after 20 s`);
    if (!(r.adv < 0.5)) bad.push(`${id}, rolled in with rudder: still ${r.adv.toFixed(1)}° of slip`);
    // the rudder alone still yaws the aircraft and banks it into the turn, and left alone for 4 minutes it does not wind up
    const s = byHand(id, 1.8); s.inp.yaw = 0.5; for (let i = 0; i < 5 * 120; i++) s.step(1 / 120);
    if (!(deg(bankOf(s)) > 15 && deg(slipOf(s)) < -3)) bad.push(`${id}: half rudder for 5 s gives ${deg(bankOf(s)).toFixed(0)}° of bank`);
    const h = byHand(id, 1.8, 30); h.S.pos.y += 1500; let most = 0;
    for (let i = 0; i < 240 * 120; i++) { h.step(1 / 120); most = Math.max(most, Math.abs(deg(bankOf(h)))); }
    if (h.log.crash || most > 35 || h.S.ias > 2.4 * h.AC.vs) bad.push(`${id}, hands off from a bank of 30°: up to ${most.toFixed(0)}°, ${(h.S.ias / h.AC.vs).toFixed(2)} stall speeds${h.log.crash ? ', ' + h.log.crash : ''}`);
  }
  assert.deepEqual(bad, []);
});

// ------------------------------------------------------------------ a new start
// Every number, flag and vector of the flight's state: the aircraft's (S) and the gusts' (turb), whether the autopilot is on and
// whether a landing is being scored. Left out is what a restart must not or need not set back: the weather's clock and the
// distance flown through its chop (turb.t, turb.d: the mission's clock and the landing's times run on turb.t), the side the next
// stall drops a wing to (sdir), the stall margin and the thrust, which the first step finds before anything reads them, and what
// the autopilot held (it is off after a restart and takes its height, heading and speed anew when it is switched on)
function stateOf(sim) {
  const o = { LND: sim.LND ? 'set' : null, 'ap.on': sim.ap.on };
  for (const [name, obj] of [['S', sim.S], ['turb', sim.turb]]) for (const [k, v] of Object.entries(obj)) {
    if (['turb.t', 'turb.d', 'turb.sdir', 'S.stall', 'S.T'].includes(`${name}.${k}`)) continue;
    o[`${name}.${k}`] = v == null || typeof v !== 'object' ? v : typeof v.x === 'number' ? [v.x, v.y, v.z, v.w ?? 0].join(' ') : JSON.stringify([v.name, v.h, v.water]);   // a vector; the runway or the ground under it
  }
  return o;
}

// resetFlight and placeStart left what the last flight ended with where the next one read it: the height over the ground (until
// the first step had passed), the wind and the last gust. A start in the air after a flight high up began a few millimetres off
// a first start, and the helicopter was trimmed for the wind and the gust of the flight before. The 4 s of the assist after a
// rebound (S.hop) and the autopilot's speed must not reach into the next flight either
test('a restart after a bounce, a crash or a flight in a storm begins exactly as a first start does', () => {
  // the flight before: in a storm with a crosswind, either a firm arrival that hops and then a crash, or the stick held back and
  // to the side 800 m up with the autopilot having held a speed; then the weather is set to calm (the pause menu can do that)
  const mess = (sim, how) => {
    const { S, inp } = sim;
    sim.settings.turb = true; Object.assign(sim.WX.c, { turb: 2.6, gst: 12, we: 8 });
    if (how === 'crash') {
      aloft(sim, 0.5, 1.2 * stallSpeed(sim, sim.AC.flaps.at(-1)), { thr: 0, flap: sim.AC.flaps.at(-1), gear: true, sink: 3 });
      for (let i = 0; i < 60; i++) sim.step(1 / 120);
      S.vel.y = -30;
      for (let i = 0; i < 600 && !sim.log.crash; i++) sim.step(1 / 120);
      S.crashed = true;
    } else {
      aloft(sim, 800, 1.8 * sim.AC.vs, { thr: 0.7 });
      for (let i = 0; i < 600; i++) { inp.pitch = 0.3; inp.roll = 0.4; sim.step(1 / 120); }
      sim.ap.on = true; sim.ap.spd = 77; sim.ap.alt = 800; sim.ap.on = false;   // as apSet(false) leaves it
    }
    sim.settings.turb = false; Object.assign(sim.WX.c, { turb: 0, gst: 0, we: 0 });
    return { hop: S.hop, agl: S.agl, gust: sim.turb.gust.length() };
  };
  for (const [id, assist] of [['c172', true], ['c172', false], ['a320', true]]) for (const how of ['crash', 'high']) for (const kind of ['rwy', 'air', 'app']) {
    const make = () => {
      const sim = flight({ ground: true, score: true, extra: ['airV', 'apHold'] });
      sim.plane(id); sim.settings.assist = assist; Object.assign(sim.rwy, { gs: [3, 3], elev: 0 });
      return sim;
    };
    const start = (sim) => sim.placeStart(kind === 'air' ? { kind, x: 0, z: 0, alt: 900, hdg: 30, spd: 2 * sim.AC.vs, thr: null, flaps: 0 } : { kind, r: sim.rwy, id: '36', d: 3000 });
    const again = make(), first = make(), was = mess(again, how), t = again.turb.t, d = again.turb.d, what = `${id} ${assist ? 'with the assist' : 'by hand'}, a start (${kind}) after ${how}`;
    if (how === 'crash' && id === 'c172') assert.ok(was.hop > 0, `${what}: the flight before ended ${was.hop} s into a hop`);
    start(again); start(first);
    assert.deepEqual(stateOf(again), stateOf(first), what);
    assert.ok(again.turb.t === t && again.turb.d === d && d > 0, `${what}: the weather's clock and the distance flown go on (${again.turb.t}, ${again.turb.d})`);
    for (let i = 0; i < 600; i++) for (const sim of [again, first]) { if (kind === 'rwy') sim.S.thr = 1; sim.inp.pitch = 0.1; sim.step(1 / 120); }
    assert.ok(again.S.pos.equals(first.S.pos) && again.S.vel.equals(first.S.vel) && again.S.q.equals(first.S.q), `${what}: 5 s later the two are ${again.S.pos.distanceTo(first.S.pos)} m apart`);
    // switched on now, the autopilot holds the speed of this flight, not what it held in the flight before
    again.apHold(); first.apHold();
    assert.ok(again.ap.spd === first.ap.spd && again.ap.spd === again.airV() && again.ap.alt === again.S.pos.y, `${what}: the autopilot would hold ${again.ap.spd} m/s at ${again.ap.alt} m`);
  }
});

// A flight carried over a reload of the page was written over the start just placed, and what follows from it was left as that
// start had it: an airliner restored in cruise had its engines at the idle of the runway start
test('a flight restored after a reload of the page has its engines, its travel and its height as that flight needs them', () => {
  const sim = flight({ ground: true }), { S } = sim; sim.plane('a320');
  sim.placeStart({ kind: 'rwy', r: sim.rwy, id: '36' });
  // the snapshot: 1000 m up, flying east at 130 m/s with the nose where level flight needs it, the throttle at 55 %, the gear up
  const a = ((sim.AC.m * sim.G) / (0.5 * 1.225 * sim.sigAt(1000) * 130 * 130 * sim.AC.S) - sim.AC.cl0) / sim.AC.cla, q = sim.headingQuat(Math.PI / 2, a);
  sim.hotRestore({ p: [500, 1000, -700], v: [130, 0, 0], q: q.toArray(), thr: 0.55, flap: 0, ground: false, gear: false });
  assert.ok(!S.ground && S.spool === 0.55 && Math.abs(S.pv.x - 1) < 1e-9 && S.gearPos === 0, `engines at ${S.spool}, travelling toward ${S.pv.toArray()}, gear ${S.gearPos}`);
  assert.ok(Math.abs(S.agl - (1000 - sim.gearH())) < 1e-9 && Math.abs(S.ias - 130 * Math.sqrt(sim.sigAt(1000))) < 1e-9, `${S.agl} m over the ground at ${S.ias} m/s indicated`);
  let lo = 9, hi = 0;
  for (let i = 0; i < 600 && !sim.log.crash; i++) { sim.step(1 / 120); lo = Math.min(lo, S.nz); hi = Math.max(hi, S.nz); }
  assert.ok(!sim.log.crash && lo > 0.85 && hi < 1.15 && S.ias > 120 * Math.sqrt(sim.sigAt(1000)), `the next 5 s: ${lo.toFixed(2)} to ${hi.toFixed(2)} g, then ${S.ias.toFixed(0)} m/s indicated${sim.log.crash ? ', ' + sim.log.crash : ''}`);
});

// ---------------------------------------------------------------- after the review of 2.10

// A meadow that falls away along the track. The landing gear's rebound went by the sink in the world's frame, which on falling
// ground is the ground's own fall plus the speed the wheels meet it with: a soft arrival on a 3 % slope was thrown back, and so
// was every contact after it (the Cessna skipped for over a kilometre, never on its wheels, never braking)
test('on a meadow that falls away along the track a soft arrival stays down and the aircraft comes to a stop', () => {
  // the ground falls s m for every metre flown north; the aircraft comes along the slope at 1.2 stall speeds, closing with it at 0.5 m/s
  const meadow = (s) => ({ runwayAt: () => null, groundH: (x, z) => s * z, surface: (x, z) => ({ h: s * z, water: false }), slopeAt: () => s });
  for (const [id, assist, s] of [['c172', false, 0.03], ['c172', false, 0.05], ['c172', true, 0.03], ['glider', false, 0.03], ['glider', true, 0.03], ['pc9', false, 0.03]]) {
    const sim = flight({ ground: true, score: true, stubs: meadow(s) }), { S, inp } = sim; sim.plane(id); sim.settings.assist = assist;
    const flap = sim.AC.flaps.at(-1), v = 1.2 * stallSpeed(sim, flap);
    aloft(sim, 0.5, v, { thr: sim.AC.glider ? 0.5 : 0, flap, gear: true });
    S.vel.y = -s * v - 0.5; S.pv.copy(S.vel).normalize();
    let t = 0;
    for (; t < 60 && !sim.log.crash && !S.landed; t += 1 / 120) { inp.pitch = 0; if (S.ground && sim.AC.glider) S.thr = 1; sim.step(1 / 120); }
    assert.ok(!sim.log.crash && S.landed && sim.log.thump.length <= 3 && t < 30, id + (assist ? ' with the assist' : ' by hand') + ' on a meadow falling ' + s * 100 + ' %: ' + sim.log.thump.length + ' contacts (' + sim.log.thump.slice(0, 4).map((x) => x.toFixed(1)).join(', ') + ' m/s), ' + (S.landed ? 'stands' : 'not standing') + ' after ' + t.toFixed(0) + ' s' + (sim.log.crash ? ', ' + sim.log.crash : ''));
  }
  // the rebound itself goes by the speed the wheels meet the ground with: 0.8 m/s stays down, 2.5 m/s is thrown back at bnc times that
  for (const [close, hops] of [[0.8, false], [2.5, true]]) {
    const s = 0.05, sim = flight({ stubs: meadow(s) }), { S } = sim; sim.plane('c172');
    const v = 1.2 * stallSpeed(sim, 30);
    aloft(sim, 0.1, v, { thr: 0, flap: 30, gear: true }); S.vel.y = -s * v - close; sim.basis();
    sim.touchdown({ h: 0, water: false });
    assert.equal(sim.log.crash, null);
    if (hops) assert.ok(!S.ground && Math.abs(S.vel.y - (-s * v + sim.AC.bnc * close)) < 0.02, 'closing at ' + close + ' m/s: thrown back at ' + (S.vel.y + s * v).toFixed(2) + ' m/s over the falling ground');
    else assert.ok(S.ground, 'closing at ' + close + ' m/s (the world-frame sink is ' + (s * v + close).toFixed(1) + ' m/s): the aircraft must stay down');
  }
  // and on a level meadow nothing changes: a firm arrival still hops once
  { const sim = flight({ stubs: meadow(0) }), { S } = sim; sim.plane('c172');
    aloft(sim, 0.1, 1.2 * stallSpeed(sim, 30), { thr: 0, flap: 30, gear: true }); S.vel.y = -2.5; sim.basis();
    sim.touchdown({ h: 0, water: false });
    assert.ok(!S.ground && Math.abs(S.vel.y - sim.AC.bnc * 2.5) < 1e-9, 'level meadow: thrown back at ' + S.vel.y.toFixed(2) + ' m/s'); }
});

// A fighter with the assist, the stick held back in a climb at full power: where the speed fell through 1.5 stall speeds the climb
// asked for shrank to an eighth within 3 s, and the path law pushed the wing to its negative limit (-0.8 g) to follow
test('a fighter held in a steep climb with the assist is eased over when its speed runs out, not pushed over', () => {
  for (const [id, thr] of [['ef', 1], ['ef', 0.86], ['gr', 1]]) {
    const sim = flight(), { S, inp } = sim, AC = sim.plane(id);
    sim.placeStart(sim.STARTS.find((s) => s.key === 'QRA')); S.thr = thr;
    let lo = 9, slow = 9, horn = 0;
    for (let i = 0; i < 120 * 120 && !sim.log.crash; i++) { inp.pitch = 1; sim.step(1 / 120); if (i > 360) { lo = Math.min(lo, S.nz); slow = Math.min(slow, S.ias / AC.vs); if (sim.stallW()) horn++; } }
    assert.ok(!sim.log.crash && lo > 0.2 && slow > 1.2 && horn === 0, id + ' at throttle ' + thr + ': lowest load factor ' + lo.toFixed(2) + ' g, lowest speed ' + slow.toFixed(2) + ' stall speeds, the stall warning on for ' + (horn / 120).toFixed(1) + ' s');
  }
  // and a pilot who eases the stick himself is still followed at once: fully back for 12 s, then a tenth back
  const sim = flight(), { S, inp } = sim, AC = sim.plane('ef');
  sim.placeStart(sim.STARTS.find((s) => s.key === 'QRA')); S.thr = 1;
  let after = null;
  for (let i = 0; i < 30 * 120 && after == null; i++) {
    const t = i / 120; inp.pitch = t < 12 ? 1 : 0.1; sim.step(1 / 120);
    const Vi = S.vel.length(), want = Math.asin((0.1 * sim.clamp(Vi * 0.5, 25, AC.vsUp)) / Vi);
    if (t > 12 && Math.abs(Math.asin(S.vel.y / Vi) - want) < 0.052) after = t - 12;
  }
  assert.ok(after != null && after < 5, 'the stick eased from fully back to a tenth back: on the new path after ' + (after == null ? 'more than 18' : after.toFixed(1)) + ' s');
});

// The jets' speed protection counts the thrust that is coming (Tc): a go-around well above the flare must not wait for the engines
test('an Airbus going around from 100 m at idle, low on speed and sinking, loses no more than 30 m', () => {
  const sim = flight({ ground: true }), { S, inp } = sim; sim.plane('a320');
  aloft(sim, 100, 1.1 * stallSpeed(sim, 40), { thr: 0, flap: 40, gear: true, sink: 5 });
  let low = 1e9;
  for (let i = 0; i < 40 * 120 && !sim.log.crash; i++) { S.thr = 1; inp.pitch = 1; sim.step(1 / 120); low = Math.min(low, S.agl); }
  assert.ok(!sim.log.crash && low > 70 && S.agl > 400, 'lowest ' + low.toFixed(1) + ' m, ' + S.agl.toFixed(0) + ' m after 40 s');
});

// The assist sets off the Airbus's alpha floor itself when the speed is down at the floor and the stick still asks for a climb; a
// short correction on the approach must not send the engines to full thrust
test('on the approach a pull of two seconds does not set off the Airbus alpha floor, a pull held for six does', () => {
  const run = (secs) => {
    const sim = flight({ elev: 373, ground: true }), { S, inp } = sim, AC = sim.plane('a320');
    sim.placeStart({ ...sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), d: 6000 });
    for (let i = 0; i < 30 * 120 && !sim.log.crash; i++) { const t = i / 120; inp.pitch = t >= 10 && t < 10 + secs ? 0.15 : (-S.vel.length() * Math.tan((3 * Math.PI) / 180)) / AC.vsDn; sim.step(1 / 120); }
    return sim.log.toasts.some((m) => m.includes('polni potisk'));
  };
  assert.equal(run(2), false, 'a pull of 0.15 for 2 s');
  assert.equal(run(6), true, 'a pull of 0.15 for 6 s');
});

// The landing gear's limit went by the sink in the world's frame too: on a meadow falling 6 % a Cessna that met the ground at
// 2.6 m/s (its gear takes 4.2) was a crash
test('the landing gear breaks by the speed the wheels meet the ground with, on falling ground too', () => {
  const s = 0.06, meadow = { runwayAt: () => null, groundH: (x, z) => s * z, surface: (x, z) => ({ h: s * z, water: false }), slopeAt: () => s };
  for (const [close, breaks] of [[2.6, false], [4.5, true]]) {
    const sim = flight({ stubs: meadow }), { S } = sim; sim.plane('c172');
    const v = 1.2 * stallSpeed(sim, 30);
    aloft(sim, 0.1, v, { thr: 0, flap: 30, gear: true }); S.vel.y = -s * v - close; sim.basis();
    sim.touchdown({ h: 0, water: false });
    if (breaks) assert.match(sim.log.crash || '', /^Pretrd pristanek/, 'meeting the ground at ' + close + ' m/s');
    else assert.equal(sim.log.crash, null, 'meeting the ground at ' + close + ' m/s');
  }
});

// The approach start's throttle carries the approach only in still air, and the assist keeps the speed whatever the stick asks:
// the hint and the briefing must say what brings the aircraft back up to the glide path
test('the approach hint and the Portoroz briefing tell the pilot to use the throttle', () => {
  const hint = /curStart\.kind === 'app' \? \`([^\`]*)\`/.exec(source('begin'));
  assert.ok(hint && /plin/.test(hint[1]), 'the approach hint: ' + (hint ? hint[1] : 'not found'));
  const brief = /id: 'veter'[\s\S]{0,1500}?brief: '([^']*)'/.exec(index().src);
  assert.ok(brief && /plin/.test(brief[1]), 'the briefing of the Portoroz task: ' + (brief ? brief[1] : 'not found'));
});

// Rising ground: the gear's rebound left the ground in the world's frame too. Where a meadow rises along the track faster than the
// gear throws the aircraft back, it was "thrown back" into the ground: a second contact a moment later, a toast "odskok" and a
// bounce on the score with no hop to see
test('on a meadow that rises along the track a firm arrival that cannot leave the ground is one contact, not a bounce', () => {
  for (const [rise, close] of [[0.05, 3.2], [0.08, 4.2], [0.03, 2.6]]) {
    const s = -rise, meadow = { runwayAt: () => null, groundH: (x, z) => s * z, surface: (x, z) => ({ h: s * z, water: false }), slopeAt: () => rise };
    const sim = flight({ ground: true, score: true, stubs: meadow }), { S, inp } = sim; sim.plane('c172'); sim.settings.assist = false;
    const v = 1.2 * stallSpeed(sim, 30);
    aloft(sim, 0.3, v, { thr: 0, flap: 30, gear: true }); S.vel.y = -s * v - close; S.pv.copy(S.vel).normalize();
    for (let t = 0; t < 40 && !sim.log.crash && !S.landed; t += 1 / 120) { inp.pitch = 0; sim.step(1 / 120); }
    assert.ok(!sim.log.crash && S.landed && sim.log.thump.length === 1 && sim.LND.bounce === 0 && !sim.log.toasts.some((m) => /odskok/.test(m)),
      'rising ' + rise * 100 + ' %, wheels meeting it at ' + close + ' m/s: ' + sim.log.thump.length + ' contacts, ' + sim.LND?.bounce + ' bounces counted' + (sim.log.crash ? ', ' + sim.log.crash : ''));
  }
});

// After the landing gear has thrown the aircraft back up, the assist lets it sink for 4 s unless the throttle is opened to 60 % or
// more. The clock of those 4 s, its end at the settling contact and the 60 % were pinned by no test
test('the hop ends after 4 s or when the aircraft has settled, and 70 % of throttle is a go-around', () => {
  const hopped = (id, flap) => { const sim = flight({ ground: true, score: true }); sim.plane(id); sim.settings.assist = true; aloft(sim, 0.5, 1.2 * stallSpeed(sim, flap), { thr: 0, flap, gear: true, sink: 3 }); return sim; };
  { // left alone it settles, and the hop is over the moment it has
    const sim = hopped('c172', 30), { S } = sim; let was = 0, at = null;
    for (let i = 0; i < 10 * 120 && !sim.log.crash && at == null; i++) { sim.step(1 / 120); if (!S.ground && S.hop > 0) was = S.hop; if (was && S.ground) at = S.hop; }
    assert.ok(was > 1 && at === 0, `thrown back up (hop ${was.toFixed(2)} s left when it came down), settled with hop ${at}`);
  }
  for (const [id, flap] of [['c172', 30], ['velis', 20]]) { // 70 % of throttle and the stick back: away it goes, no second contact
    const sim = hopped(id, flap), { S, inp } = sim;
    for (let i = 0; i < 10 * 120 && !sim.log.crash; i++) { if (sim.log.thump.length) { S.thr = 0.7; inp.pitch = 0.5; } sim.step(1 / 120); }
    assert.ok(!sim.log.crash && sim.log.thump.length === 1 && !S.ground && S.agl > 5, `${id}: ${sim.log.thump.length} contacts, ${S.agl.toFixed(1)} m up 10 s later${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
  { // a go-around in the PC-9; 20 s later the throttle is closed and the stick held back: the assist glides at its safe speed
    // (a hop that never ended would hold 1 m/s of sink instead, down to the stall)
    const sim = hopped('pc9', 50), { S, inp } = sim, vsf = stallSpeed(sim, 50); let t0 = null, horn = 0, lo = 9, hop4 = null;
    for (let i = 0; i < 40 * 120 && !sim.log.crash; i++) {
      const t = i / 120;
      if (t0 == null && sim.log.thump.length) t0 = t;
      if (t0 != null) { S.thr = t < t0 + 20 ? 1 : 0; inp.pitch = 0.5; }
      sim.step(1 / 120);
      if (t0 != null && hop4 == null && t >= t0 + 4.1) hop4 = S.hop;
      if (t0 != null && t > t0 + 24) { if (sim.stallW()) horn += 1 / 120; lo = Math.min(lo, S.ias / vsf); }
      if (t0 != null && t > t0 + 32) break;
    }
    assert.ok(hop4 <= 0, `4.1 s after the hop its clock stands at ${hop4}`);
    assert.ok(!sim.log.crash && sim.log.thump.length === 1 && horn === 0 && lo > 1.12 && S.vel.y < -1.5, `throttle closed 20 s after the hop: slowest ${lo.toFixed(2)} stall speeds, the stall warning on for ${horn.toFixed(1)} s, sinking ${(-S.vel.y).toFixed(1)} m/s${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// "For a jet with the thrust that is coming": the speed protection counts the thrust the engines will give at the throttle's place,
// so a go-around does not wait for them to spool up. The test of the late go-around (15 m up) passes without it
test('an Airbus go-around from idle climbs before its engines have spooled up', () => {
  const sim = flight({ ground: true }), AC = sim.plane('a320'), vsf = stallSpeed(sim, 40), S = sim.S;
  aloft(sim, 60, 1.23 * vsf, { thr: 0, flap: 40, gear: true, sink: 3 });
  let low = 1e9, slow = 9, vs2 = null, spool2 = null;
  for (let i = 0; i < 12 * 120 && !sim.log.crash; i++) {
    S.thr = 1; sim.inp.pitch = 1; sim.step(1 / 120);
    low = Math.min(low, S.agl); slow = Math.min(slow, S.ias / vsf);
    if (i === 2 * 120) { vs2 = S.vel.y; spool2 = S.spool; }
  }
  assert.ok(!sim.log.crash && 60 - low < 5 && vs2 > 0 && spool2 < 0.6 && slow > 1.12, `${(60 - low).toFixed(1)} m lost, climbing ${vs2.toFixed(1)} m/s after 2 s with the engines at ${(spool2 * 100).toFixed(0)} %, slowest ${slow.toFixed(2)} stall speeds${sim.log.crash ? ', ' + sim.log.crash : ''}`);
});

// Follow mode: the target's speed is over the ground, the autopilot's own through the air. Only the hold mode was tested in a wind
test('following another aircraft in a wind, the autopilot keeps its station behind it', () => {
  const tgt = { name: 'T', ground: false, hdg: 0, hd: 0, x: 0, z: -1500, ex: 0, ez: 0, y: 1000, ey: 0, vs: 0, sp: 55, trate: 0, size: 11 };
  const sim = flight({ extra: ['airV', 'apHold', 'apStep'], stubs: { tgt: 'T', LIVE: new Map([['T', tgt]]), planOn: () => false, apSet() {}, apUI() {}, state: 'fly' } });
  const { S, ap } = sim, AC = sim.plane('c172'), w = new THREE.Vector3();
  sim.WX.c.wn = 12;   // 12 m/s from the south: a tail wind for both
  aloft(sim, 1000, 43, { thr: 0.6 });
  S.vel.add(sim.wxWindAt(1000, S.pos.y, w));
  tgt.y = S.pos.y;
  assert.ok(w.z < -11.5 && w.z > -12.5, `wind ${w.z.toFixed(1)} m/s towards the north`);
  ap.on = true; ap.mode = 'follow'; ap.i = 0; sim.apHold();
  let horn = 0;
  for (let i = 0; i < 240 * 120; i++) {
    tgt.z -= tgt.sp / 120;
    if (i % 2 === 0) sim.apStep(1 / 60);
    sim.step(1 / 120);
    assert.equal(sim.log.crash, null);
    if (sim.stallW()) horn += 1 / 120;
  }
  const gs = Math.hypot(S.vel.x, S.vel.z), behind = S.pos.z - tgt.z;
  assert.ok(Math.abs(gs - tgt.sp) < 1.5 && Math.abs(ap.along) < 120 && behind > 350 && behind < 650 && horn === 0, `over the ground ${kmh(gs)} km/h (the target ${kmh(tgt.sp)}), ${behind.toFixed(0)} m behind it, ${ap.along.toFixed(0)} m from its station, indicated ${kmh(S.ias)} km/h`);
});

// the battery's charge is part of a flight carried over a reload of the page
test('a restored flight of the Velis has the charge it had', () => {
  const sim = flight(), { S } = sim; sim.plane('velis');
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 1000, hdg: 0, spd: 40, thr: 0.5, flaps: 0 });
  const q = sim.headingQuat(0, 0);
  sim.hotRestore({ p: [0, 1000, 0], v: [0, 0, -40], q: q.toArray(), thr: 0.5, flap: 0, ground: false, bat: 3.21 });
  assert.equal(S.bat, 3.21);
});

// The helicopter's speed on the screen is its speed over the ground, by which the pilot judges the drift at a touchdown (over
// 3 m/s sideways it rolls over): it was the length of the whole velocity, 36 km/h in a vertical climb over the spot
test('the helicopter\'s speed read-out is the speed over the ground, without the vertical speed', () => {
  const sim = flight({ extra: ['hudSpeed', 'shownAir'] }), { S } = sim; sim.plane('uh60');
  S.ground = false; S.vel.set(0, 10, 0);
  assert.equal(sim.hudSpeed(), 0);
  S.vel.set(3, -2.6, -4);
  assert.equal(sim.hudSpeed(), 5);
});

// The helicopter is flown over the ground, and the autopilot's cruise on a plan is a speed through the air: into a headwind it
// asked for more than the engines have, and since nothing gave way the height did (540 of 600 m in a 12 m/s wind at 3000 m, into
// the ground in a stronger one)
test('the helicopter\'s autopilot on a plan keeps its height into a strong headwind', () => {
  for (const [alt, wind10, elev] of [[600, 0, 0], [600, 20, 0], [3000, 12, 2400], [3000, 16, 2400]]) {
    const sim = flight({ elev, extra: ['airV', 'apHold', 'apStep', 'apClr'], stubs: { tgt: null, LIVE: new Map(), planOn: () => true, planAlt: () => alt, planOrbit: () => false, planSteer: () => 0, plan: { orb: false }, planEnd: () => null, apSet() {}, apUI() {}, state: 'fly' } });
    const { S, ap } = sim; sim.plane('uh60');
    sim.WX.c.wn = -wind10 / 0.7;   // from the north, on the nose
    const w = new THREE.Vector3(); sim.wxWindAt(alt - elev, alt, w);
    sim.resetFlight(); S.pos.set(0, alt, 0); S.vel.set(0, 0, -(50 - w.z)); S.q.set(0, 0, 0, 1); S.ground = false; S.agl = alt - elev; sim.startState();
    for (let i = 0; i < 600; i++) sim.step(1 / 120);
    ap.on = true; ap.mode = 'nav'; ap.i = 0; sim.apHold();
    const y0 = S.pos.y; let lo = 0;
    for (let i = 0; i < 300 * 120 && !sim.log.crash; i++) { if (i % 2 === 0) sim.apStep(1 / 60); sim.step(1 / 120); lo = Math.min(lo, S.pos.y - y0); }
    assert.ok(!sim.log.crash && lo > -25 && Math.abs(S.pos.y - alt) < 15 && S.ias > 40, `${alt} m, wind ${wind10} m/s on the nose: ${sim.log.crash || `most height lost ${(-lo).toFixed(0)} m, ${(S.pos.y - alt).toFixed(0)} m off the plan's height at the end, ${kmh(Math.hypot(S.vel.x, S.vel.z))} km/h over the ground, ${kmh(S.ias)} indicated`}`);
  }
});

// The autopilot gives a climb only with the speed for it: whole from "vy", none below 0.88 of it. For the airliner vy was 2.3 stall
// speeds, 553 km/h indicated and more than the autopilot ever flies by itself, so the Airbus's autopilot never climbed: not to
// the height it was given, not over rising ground, not on a plan, not after a climbing target
test('the Airbus\'s autopilot climbs to a height raised above it, low down and at cruise height', () => {
  for (const [alt, k, climb] of [[1000, 1.6, 600], [1000, 1.9, 600], [6000, 1.8, 600], [10000, 1.76, 300]]) {
    const sim = flight({ extra: ['apHold', 'apStep'], stubs: { tgt: null, LIVE: new Map(), planOn: () => false, apSet() {}, apUI() {}, state: 'fly' } });
    const { S, ap } = sim, AC = sim.plane('a320'), rs = Math.sqrt(sim.sigAt(alt));
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt, hdg: 0, spd: (k * AC.vs) / rs, thr: null, flaps: 0 });
    for (let i = 0; i < 240; i++) sim.step(1 / 120);
    ap.on = true; ap.mode = 'hold'; ap.i = 0; sim.apHold();
    const y0 = S.pos.y; ap.alt += climb; let lo = 9, horn = 0;
    for (let i = 0; i < 240 * 120 && !sim.log.crash; i++) { if (i % 2 === 0) sim.apStep(1 / 60); sim.step(1 / 120); lo = Math.min(lo, S.ias / AC.vs); if (sim.stallW()) horn += 1 / 120; }
    assert.ok(!sim.log.crash && Math.abs(S.pos.y - y0 - climb) < 30 && lo > 1.45 && horn === 0, `at ${alt} m and ${k} stall speeds, ${climb} m asked: ${sim.log.crash || `gained ${(S.pos.y - y0).toFixed(0)} m in 4 min, slowest ${lo.toFixed(2)} stall speeds, the stall warning on for ${horn.toFixed(1)} s`}`);
  }
});

// The trim follows a held stick, but never up past the angle of 1.3 stall speeds. 2.10 wrote that as a target of min(angle flown,
// that angle), which also drove the trim DOWN to it whenever it stood above (the angle falls when the flaps come down): under a
// steady back stick the nose dropped, and a flare got firmer
test('by hand a held pull does not run the trim nose-down where it stands above the angle of 1.3 stall speeds', () => {
  for (const id of ['c172', 'pc9', 'virus']) {
    const sim = flight(), { S, inp } = sim, AC = sim.plane(id); sim.settings.assist = false;
    aloft(sim, 1500, 1.35 * AC.vs, { thr: 0.5 }); S.thr = sim.thrFor(1.3 * AC.vs, 0); sim.step(1 / 120);
    for (let i = 0; i < 60 * 120; i++) { inp.pitch = 0.3; sim.step(1 / 120); }   // slow flight clean: trims to 1.3 stall speeds
    const clean = S.trim, fl = AC.flaps.at(-1); S.flapT = fl; if (AC.retract) S.gearDown = true;
    for (let i = 0; i < 40 * 120; i++) { inp.pitch = 0; sim.step(1 / 120); }
    const t0 = S.trim;
    for (let i = 0; i < 15 * 120 && !sim.log.crash; i++) { inp.pitch = 0.2; sim.step(1 / 120); }
    const a13 = (AC.clmax / 1.69 - AC.cl0) / AC.cla;
    assert.ok(!sim.log.crash && clean <= a13 + 0.002 && t0 > a13 - 0.03 && S.trim > t0 - 0.002 && S.trim <= t0 + 0.002, `${id}: trimmed clean to ${(clean * 57.3).toFixed(1)}° (1.3 stall speeds: ${(a13 * 57.3).toFixed(1)}°); with the flaps at ${fl}° and the stick 0.2 back for 15 s the trim went ${(t0 * 57.3).toFixed(1)}° -> ${(S.trim * 57.3).toFixed(1)}°${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  }
});

// The glider's variometer shows the rate of its total energy, height plus speed. The speed was the airspeed with the gusts in it,
// so every gust along the flight path read as lift: with 2.10's chop it beeped in still air nine times a minute, up to +2 m/s
test('the glider\'s variometer does not take gusts for lift, and still shows the lift there is', () => {
  const fly = (lift, elev) => {
    const sim = flight({ elev, stubs: { liftAt: () => lift } }), { S } = sim; sim.plane('glider');
    sim.settings.turb = true; Object.assign(sim.WX.c, { turb: 0.9, gst: 2 });
    sim.turb.ph = sim.turb.ph.map((_, i) => ((i + 1) * 2.399963) % 6.283); sim.turb.t = 10; sim.turb.d = 1000;
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt: elev + 900, hdg: 0, spd: 0, thr: 0, flaps: 0 });
    let hi = -9, lo = 9, sum = 0, n = 0;
    for (let i = 0; i < 240 * 120 && !sim.log.crash; i++) { sim.step(1 / 120); if (i > 20 * 120) { hi = Math.max(hi, S.te); lo = Math.min(lo, S.te); sum += S.te; n++; } }
    assert.equal(sim.log.crash, null);
    return { hi, lo, mean: sum / n };
  };
  for (const elev of [0, 1200]) { const v = fly(0, elev); assert.ok(v.hi < 0.2 && v.mean < -0.5 && v.mean > -1, `still air over ground at ${elev} m: the variometer reads ${v.lo.toFixed(2)} to ${v.hi.toFixed(2)} m/s, ${v.mean.toFixed(2)} on average (it beeps above 0.2)`); }
  const up = fly(2.5, 0);
  assert.ok(up.lo > 0.2 && up.mean > 1.4 && up.mean < 2.1, `in a 2.5 m/s updraft: ${up.lo.toFixed(2)} to ${up.hi.toFixed(2)} m/s, ${up.mean.toFixed(2)} on average`);
});

// A start in the air set its speed, which is meant through the air, as the speed over the ground: with 10 m/s of wind behind it
// the Cessna began the Brnik approach at 0.87 stall speeds. The map's edge turned the speed over the ground round, which changed
// the airspeed by twice the wind along the track
test('a start in the air begins at its speed through the air in any wind, along the track the start gives, and the map\'s edge keeps the airspeed', () => {
  const sim = flight({ elev: 373, extra: ['bounds'], stubs: { X0: -1e5, XM: 1e5, Z0: -1e5, ZM: 1e5, apHold() {}, setTarget() {}, tgt: null } }), { S } = sim, w = new THREE.Vector3();
  const app = sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), r = app.r, endB = app.id === r.ends[1].id, rwy = Math.atan2(endB ? -r.ux : r.ux, -(endB ? -r.uz : r.uz));
  const deg = (a) => (sim.wrapPi(a) * 180) / Math.PI, bad = [];
  for (const [we, wn] of [[0, 0], [8, -8], [-10, 6], [0, 13], [-9, -9]]) for (const id of ['c172', 'virus', 'a320', 'glider', 'ef']) {
    const AC = sim.plane(id); Object.assign(sim.WX.c, { we, wn });
    for (const st of [app, { kind: 'air', x: 0, z: 0, alt: 2500, hdg: 120, spd: 70, thr: null, flaps: 0 }]) {
      sim.placeStart(st);
      sim.wxWindAt(S.pos.y - sim.gearH() - 373, S.pos.y, w); sim.basis();
      const air = S.vel.clone().sub(w), rs = Math.sqrt(sim.sigAt(S.pos.y)), ias = air.length() * rs;
      const want = st.kind === 'app' ? AC.vapp : AC.glider ? AC.vs * 1.42 : sim.clamp(70, (AC.vs * 1.6) / rs, (AC.vne * 0.85) / rs) * rs;
      const trk = deg(Math.atan2(S.vel.x, -S.vel.z) - (st.kind === 'app' ? rwy : (120 * Math.PI) / 180)), slip = deg(Math.atan2(sim._f.x, -sim._f.z) - Math.atan2(air.x, -air.z));
      if (Math.abs(ias / want - 1) > 0.005 || Math.abs(trk) > 0.01 || Math.abs(slip) > 0.01) bad.push(`${id}, ${st.kind} start, wind ${we}/${wn}: ${kmh(ias)} km/h indicated (wanted ${kmh(want)}), track ${trk.toFixed(2)}° off, nose ${slip.toFixed(2)}° off the air`);
    }
  }
  assert.deepEqual(bad, []);
  // the map's edge: turned round, the Cessna flies on at the airspeed it came with
  sim.plane('c172'); Object.assign(sim.WX.c, { we: 0, wn: -15 / 0.85 });
  sim.placeStart({ kind: 'air', x: 0, z: -1e5 + 1300, alt: 1500, hdg: 0, spd: 45, thr: null, flaps: 0 });
  sim.step(1 / 120);
  const before = sim.airV(), gs = Math.hypot(S.vel.x, S.vel.z);
  S.pos.z = -1e5 + 1100; sim.bounds();
  assert.ok(S.vel.z > 0 && Math.abs(sim.airV() - before) < 1e-6 && Math.hypot(S.vel.x, S.vel.z) > gs + 20, `into a 15 m/s wind at ${kmh(before)} km/h through the air (${kmh(gs)} over the ground): after the turn ${kmh(sim.airV())} through the air, ${kmh(Math.hypot(S.vel.x, S.vel.z))} over the ground`);
});

// By hand, a rebound that floated on for more than 4 s (throttle closed, the stick held a little back, as in a flare) was closed
// as a touch-and-go ("Dotik in vzlet") and the contact that ended it scored as a new landing, without the hard first contact
// and without its bounce
test('by hand a rebound that floats for more than 4 s with the throttle closed is still the same landing, and its end a bounce', () => {
  const sim = flight({ ground: true, score: true }), { S, inp } = sim; sim.plane('c172'); sim.settings.assist = false;
  aloft(sim, 0.4, 1.35 * stallSpeed(sim, 30), { thr: 0, flap: 30, gear: true, sink: 3.2 });
  let up = 0, longest = 0;
  for (let t = 0; t < 150 && !sim.log.crash && !S.landed; t += 1 / 120) {
    inp.pitch = S.ground ? 0 : 0.2;
    const n = sim.log.thump.length; sim.step(1 / 120);
    if (sim.log.thump.length > n) up = 0; else if (sim.log.thump.length && !S.ground) { up += 1 / 120; longest = Math.max(longest, up); }
  }
  const L = sim.LND, scored = sim.log.toasts.filter((m) => /točk/.test(m));
  assert.ok(!sim.log.crash && S.landed && longest > 4, `${sim.log.crash}; contacts ${sim.log.thump.map((v) => v.toFixed(2)).join(', ')} m/s, longest time off the ground ${longest.toFixed(1)} s`);
  assert.ok(scored.length === 1 && /^Pristanek/.test(scored[0]) && /odskok/.test(scored[0]) && L.bounce === sim.log.thump.length - 1 && Math.abs(L.vs - Math.max(...sim.log.thump)) < 1e-9, `${JSON.stringify(scored)}; bounces ${L.bounce}, sink ${L.vs.toFixed(2)}, contacts ${sim.log.thump.map((v) => v.toFixed(2)).join(', ')}`);
  // a real go-around after the rebound is still a touch-and-go
  const go = flight({ ground: true, score: true }), h = arrive(go, 'c172', 3, { goAround: true });
  assert.ok(h.length === 1 && go.LND.done && go.log.toasts.some((m) => /^Dotik in vzlet/.test(m)), `${h.length} contacts; ${JSON.stringify(go.log.toasts.filter((m) => /točk/.test(m)))}`);
});

// With the stick let go just over the runway the assist holds the aircraft off until the wing has no more to give, and it settles.
// With 2.10's weaker ground effect the two Pipistrels settled at 1.25 to 1.5 m/s, over the 1.2 m/s at which the rebound began:
// the gentlest landing there is, hands off, was scored as a bounce
test('with the assist a hold-off with the stick let go just over the runway ends in a landing without a bounce', () => {
  for (const [id, flap] of [['virus', 20], ['velis', 20], ['c172', 30], ['pc9', 50], ['virus', 0], ['velis', 0]]) for (const h of [0.1, 0.3, 0.5, 1]) {
    const sim = flight({ ground: true, score: true }), { S, inp } = sim; sim.plane(id); sim.settings.assist = true;
    aloft(sim, h, 1.3 * stallSpeed(sim, flap), { thr: 0, flap, gear: true });
    for (let t = 0; t < 90 && !sim.log.crash && !S.landed; t += 1 / 120) { inp.pitch = 0; sim.step(1 / 120); }
    assert.ok(!sim.log.crash && S.landed && sim.log.thump.length === 1 && sim.LND.bounce === 0 && sim.log.thump[0] < 1.7, `${id}, flaps ${flap}, levelled ${h} m up: ${sim.log.crash || `contacts ${sim.log.thump.map((v) => v.toFixed(2)).join(', ')} m/s, ${sim.LND.bounce} bounces`}`);
  }
});

// Turned round through the air an aircraft that had come along the edge at a shallow angle still drifted out over it where the wind
// blew outwards, and was turned round again every few seconds, on the autopilot without end. One turn has to do, at the old airspeed
const edgeSims = {};
test('at the map\'s edge and in its corners one turn sends an aeroplane inwards at its old airspeed, in every wind', () => {
  const E = 1e5, bad = [];
  let turns = 0;
  for (const id of ['glider', 'c172', 'a320']) for (const [cx, cz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) for (const W of [0, 6, 14, 24]) for (const wd of [0, 45, 90, 180, 250]) for (const a of [-80, -30, 0, 70]) {
    const sim = edgeSims[id] ??= flight({ extra: ['bounds'], stubs: { X0: -E, XM: E, Z0: -E, ZM: E, apHold() {}, setTarget() {}, tgt: null } }), { S } = sim;
    sim.plane(id); Object.assign(sim.WX.c, { we: W * Math.sin((wd * Math.PI) / 180), wn: W * Math.cos((wd * Math.PI) / 180) }); sim.log.toasts.length = 0;
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 1900, hdg: (Math.atan2(cx, -cz) * 180) / Math.PI + a, spd: 45, thr: null, flaps: 0 });
    S.pos.x = cx * (E - 1190); S.pos.z = cz * (E - 1190);
    const air = () => S.vel.clone().sub(sim.turb.wind), slip = () => { sim.basis(); const v = air(); return sim.wrapPi(Math.atan2(sim._f.x, -sim._f.z) - Math.atan2(v.x, -v.z)); };
    const v0 = air().length(), s0 = slip(); sim.bounds();
    const inX = cx ? -cx * S.vel.x : 9, inZ = cz ? -cz * S.vel.z : 9, n = sim.log.toasts.length; turns += n;
    // ten seconds of straight flight later it is still inside
    S.pos.addScaledVector(S.vel, 10); sim.bounds();
    if (n !== 1 || sim.log.toasts.length !== 1 || Math.min(inX, inZ) < 1 || Math.abs(air().length() - v0) > 1e-6 || Math.abs(sim.wrapPi(slip() - s0)) > 1e-6 || S.pv.distanceTo(S.vel.clone().normalize()) > 1e-9) bad.push(`${id}, edge ${cx}/${cz}, wind ${W} m/s toward ${wd}°, ${a}° off: inwards ${inX.toFixed(1)}/${inZ.toFixed(1)} m/s, ${sim.log.toasts.length} turns, ${v0.toFixed(1)} -> ${air().length().toFixed(1)} m/s through the air`);
  }
  assert.ok(turns > 1000, `${turns} turns`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} bad`);
  // the helicopter keeps its speed over the ground
  const sim = edgeSims.c172, { S } = sim; sim.plane('uh60'); Object.assign(sim.WX.c, { we: 14, wn: 0 });
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 1900, hdg: 80, spd: 50, thr: null, flaps: 0 }); S.pos.x = E - 1190;
  const v = S.vel.clone(); sim.bounds();
  assert.ok(S.vel.x === -v.x && S.vel.z === -v.z, 'the helicopter turns back along its track');
});

// The weather can change between the moment the start is placed in the menu and the start of the flight. Placed for a storm's
// headwind and begun in clear weather the Cessna's approach began at 102 km/h instead of 123
test('a flight from the menu begins at the airspeed for the weather in force then; a mission\'s own start and a restored flight stay as they are', () => {
  let asked = 0;
  const dom = { classList: { add() {}, remove() {} } }, rate = (V) => V * 3.6;
  const sim = flight({ elev: 373, extra: ['begin', 'WXP', 'wxTarget'], stubs: {
    $: () => dom, document: { body: dom }, tiltEnable: async () => {}, tiltCal() {}, tilt: { on: false }, isTouch: false, saveSettings() {}, sfx: { init() {} }, setView() {}, view: 0, planBegin() {}, thTip: () => '',
    MIS: { on: null }, misBegin() {}, state: 'menu', last: 0, performance: { now: () => 0 }, curCtry: 0, worldT: 0, curStart: null, wxAnchor() { asked++; },
    WX: { c: {}, t: {} } } }), { S, WX, MIS } = sim;
  sim.settings.coached = true;
  const app = sim.STARTS.find((s) => s.key === 'APP:LJLJ30'), wx = (k) => sim.wxTarget(sim.WXP[k], 373);
  for (const id of ['c172', 'virus', 'a320', 'ef']) for (const [was, now] of [['storm', 'clear'], ['clear', 'storm'], ['storm', 'snow']]) for (const drifting of [false, true]) {
    const AC = sim.plane(id); sim.state = 'menu'; MIS.on = null; sim.curStart = app;
    WX.t = wx(was); Object.assign(WX.c, WX.t); sim.placeStart(app); asked = 0;
    // picked in the menu the weather is there at once; a live answer drifts in over several seconds
    WX.t = wx(now); if (!drifting) Object.assign(WX.c, WX.t);
    sim.begin();
    assert.ok(sim.state === 'fly' && Math.abs(rate(S.ias) - rate(AC.vapp)) < 1, `${id}, ${was} to ${now}: begins at ${kmh(S.ias)} km/h, approach speed ${kmh(AC.vapp)}`);
    const w = sim.wxWindAt(S.pos.y - sim.gearH() - 373, S.pos.y, new THREE.Vector3());
    assert.ok(Math.abs(S.vel.clone().sub(w).length() * Math.sqrt(sim.sigAt(S.pos.y)) - AC.vapp) < 0.3 && WX.c.we === WX.t.we && asked === 0, `${id}: in the wind now in force; ${asked} requests for the weather`);
  }
  // a mission has placed its own start
  sim.plane('c172'); sim.state = 'menu'; MIS.on = {}; S.pos.x = 1234; sim.begin();
  assert.equal(S.pos.x, 1234);
  // a flight carried over a reload: what it had wins over the start
  MIS.on = null; sim.state = 'menu'; const h = { p: [500, 1500, -700], v: [10, 1, -50], q: [0, 0, 0, 1], thr: 0.7, flap: 0, ground: false };
  sim.begin(); sim.hotRestore(h);
  assert.deepEqual([S.pos.toArray(), S.vel.toArray(), S.thr], [h.p, h.v, h.thr]);
});

// 'Za njim' passed on the target's speed over the ground, which a start takes for one through the air: in a wind along the track
// the player fell back or ran into the target
test('jumping behind an aircraft gives its speed over the ground in any wind the plane can fly it in', () => {
  const none = { classList: { add() {}, remove() {} } };
  for (const [id, sp, y] of [['pc9', 90, 2500], ['a320', 205, 7000], ['ef', 225, 10500], ['uh60', 50, 1500]]) for (const [we, wn] of [[0, 0], [-7, 0], [7, 0], [0, 9], [-6, -6]]) {
    const t = { name: 'Tarča', x: 0, z: 0, ex: 0, ez: 0, y, ey: 0, hdg: Math.PI / 2, hd: Math.PI / 2, sp, vs: 0, trate: 0, size: 11, ground: false };
    const sim = flight({ extra: ['jumpBehind'], stubs: { X0: -2e5, XM: 2e5, Z0: -2e5, ZM: 2e5, $: () => none, MIS: { on: null }, myTrail: { trail: [] }, tgt: 't', LIVE: new Map([['t', t]]), state: 'fly', last: 0, performance: { now: () => 0 } } }), { S } = sim;
    const AC = sim.plane(id); Object.assign(sim.WX.c, { we, wn }); sim.jumpBehind();
    assert.ok(Math.abs(S.vel.x - sp) < 0.2 && Math.abs(S.vel.z) < 0.2, `${id}, wind ${we}/${wn}: ${S.vel.x.toFixed(1)} m/s along the target's track, ${S.vel.z.toFixed(1)} across, the target ${sp}`);
    assert.ok(AC.heli || S.ias > 1.55 * AC.vs, `${id}: ${(S.ias / AC.vs).toFixed(2)} Vs`);
  }
  // where the airspeed for it is too low the plane keeps a safe one
  const t = { name: 'Tarča', x: 0, z: 0, ex: 0, ez: 0, y: 1500, ey: 0, hdg: Math.PI / 2, hd: Math.PI / 2, sp: 45, vs: 0, trate: 0, size: 11, ground: false };
  const sim = flight({ extra: ['jumpBehind'], stubs: { X0: -2e5, XM: 2e5, Z0: -2e5, ZM: 2e5, $: () => none, MIS: { on: null }, myTrail: { trail: [] }, tgt: 't', LIVE: new Map([['t', t]]), state: 'fly', last: 0, performance: { now: () => 0 } } });
  const AC = sim.plane('c172'); Object.assign(sim.WX.c, { we: 15, wn: 0 }); sim.jumpBehind();
  assert.ok(Math.abs(sim.S.ias / AC.vs - 1.6) < 0.01, `${(sim.S.ias / AC.vs).toFixed(2)} Vs`);
});

// After a rebound only 60 % of throttle was a go-around: a PC-9 that climbed away on 40 to 58 % kept its landing open, and the next
// one, at another airport, was scored and recorded for the first
test('climbing away after a rebound on less than 60 % of throttle closes that landing too, and the next one counts where it is', () => {
  let second = false;
  const A = { paved: true, len: 9000, w: 60, ux: 0, uz: -1, ax: 0, az: 3000, bx: 0, bz: -6000, ends: [{ id: '36' }, { id: '18' }], icao: 'AAAA', name: 'Prvo' }, B = { ...A, icao: 'BBBB', name: 'Drugo' };
  const sim = flight({ ground: true, score: true, stubs: { runwayAt: () => (second ? B : A) } }), { S, inp } = sim, AC = sim.plane('pc9'); sim.settings.assist = false;
  aloft(sim, 0.4, 1.35 * AC.vs, { thr: 0, flap: AC.flaps[1], gear: true, sink: 2.4 });
  let th = null;
  for (let t = 0; t < 60 && !sim.log.crash; t += 1 / 120) {
    if (th == null && sim.log.thump.length) th = t;
    if (th != null) S.thr = 0.5;
    inp.pitch = th == null ? 0.05 : t - th < 1.5 ? 0.3 : sim.clamp((S.ias - 1.4 * AC.vs) * 0.12 - S.w.x * 1.2, -0.4, 0.4);
    sim.step(1 / 120);
  }
  assert.ok(!sim.log.crash && sim.log.thump.length === 1 && S.agl > 20, `${sim.log.crash}; ${sim.log.thump.length} contacts, ${S.agl.toFixed(0)} m up`);
  assert.ok(sim.LND.done && sim.log.toasts.some((m) => /^Dotik in vzlet na letališču Prvo/.test(m)), 'the first landing is closed as a touch-and-go');
  second = true; aloft(sim, 0.1, 1.15 * AC.vs, { thr: 0, flap: AC.flaps[1], gear: true, sink: 0.4 });
  for (let t = 0; t < 60 && !sim.log.crash && !S.landed; t += 1 / 120) { inp.pitch = 0; inp.brake = true; sim.step(1 / 120); }
  assert.ok(S.landed && Object.keys(sim.REC.L).join() === 'BBBB' && sim.LND.bounce === 0, `${sim.log.crash}; records at ${Object.keys(sim.REC.L)}, ${sim.LND.bounce} bounces`);
});

// A river that is drawn is water to the wheels where surface() has land: the engine failure mission was passed in the middle of the Sava
test('an aeroplane that sets down on a drawn river or rolls into one is in the water', () => {
  for (const id of ['c172', 'glider', 'pc9', 'a320', 'gr']) {
    const sim = flight({ ground: true, stubs: { runwayAt: () => null, rvAt: (x, z) => Math.abs(z) < 50 } }), AC = sim.plane(id), { S } = sim;
    aloft(sim, 0.1, 1.1 * AC.vs, { thr: 0, flap: 0, gear: true, sink: 0.4 });
    for (let k = 0; k < 600 && !sim.log.crash && !S.ground; k++) sim.step(1 / 120);
    assert.match(sim.log.crash || '', id === 'gr' ? /v vod[io]/ : /^Pristal si v vodi/, id);   // the Gripen's tail may be first
    // on the meadow before it and on into the water
    const s2 = flight({ ground: true, stubs: { runwayAt: () => null, rvAt: (x, z) => z < -20 } }); s2.plane(id);
    s2.resetFlight(); s2.S.pos.set(0, AC.gear, 0); s2.S.vel.set(0, 0, -12); s2.S.q.set(0, 0, 0, 1); s2.S.ground = true; s2.S.thr = 0.3; s2.S.lw = 1;
    for (let k = 0; k < 600 && !s2.log.crash; k++) s2.step(1 / 120);
    assert.equal(s2.log.crash, 'Zapeljal si v vodo.', id); assert.ok(s2.S.pos.z < -20 && s2.S.pos.z > -21);
  }
});

// The camera's inertia starts from rest wherever the aircraft is put, and the pilot's head is thrown down at every contact of the
// wheels by its sink rate, no more than for 3 m/s
test('the camera is told of every start, turnaround and touchdown', () => {
  const sim = flight(), { S, cam } = sim; sim.plane('c172');
  const told = (what) => { assert.equal(cam.fresh, true, what); cam.fresh = false; };
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 1500, hdg: 0, spd: 45, thr: null, flaps: 0 }); told('a start');
  sim.hotRestore({ p: [500, 1000, -700], v: [50, 0, 0], q: [0, 0, 0, 1], thr: 0.5, flap: 0, ground: false }); told('a flight carried over a reload');
  const edge = flight({ extra: ['bounds'], stubs: { X0: -1e5, XM: 1e5, Z0: -1e5, ZM: 1e5 } }); edge.plane('c172');
  edge.placeStart({ kind: 'air', x: 0, z: 0, alt: 1500, hdg: 0, spd: 45, thr: null, flaps: 0 }); edge.cam.fresh = false; edge.bounds(); assert.equal(edge.cam.fresh, false);
  edge.S.pos.z = -1e5 + 1100; edge.bounds(); assert.equal(edge.cam.fresh, true, 'turned round at the edge of the map');
  for (const [v, down] of [[0.5, 0.1], [2.5, 0.5], [3.9, 0.6]]) {
    aloft(sim, 0.1, 1.2 * stallSpeed(sim, 30), { thr: 0, flap: 30, gear: true }); S.vel.y = -v; sim.basis(); cam.hv = 0;
    sim.touchdown({ h: 0, water: false });
    assert.ok(sim.log.crash === null && Math.abs(cam.hv + down) < 1e-9, v + ' m/s down: the head at ' + cam.hv + ' m/s');
  }
});

// ------------------------------------------------------------------ the smoke of the tyres
// The flight model with the game's own puffs; a landing is flown by arrive() and the puffs move on between the steps, 30 times a
// second, for as long as it lasts. births: every puff that came up, where and when; touch: the wheels' contacts
function smokeRig({ wx = {}, stubs = {} } = {}) {
  let seed = 7; const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  const sim = flight({ ground: true, score: true, extra: ['FXS', 'FXN', 'FX', 'FXT', 'fxBuf', 'fxGeo', 'fxMat', 'fxMesh', 'fxPuff', 'fxClear', 'fxStep', 'fxDraw', '_fw', 'updateFx', 'TY', '_tr', 'tyreK', 'tyreTouch', 'updateTyres', 'HZ_GLSL', 'CS_SH', '_cl'], stubs: {
    Math: Object.assign(Object.create(Math), { random }), ...quality(true), csMat: { uniforms: { cTex: { value: null } } }, camera: { position: new THREE.Vector3(0, 500, 0) }, view: 0, state: 'fly',
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0, snowG: 0, rain: 0, ...wx } }, sun: { color: new THREE.Color(1, 1, 1), intensity: 3 }, hemi: { color: new THREE.Color(1, 1, 1), groundColor: new THREE.Color(0, 0, 0), intensity: 1 }, landL: { intensity: 0 }, ...stubs } });
  const step = sim.step, { S, FX, FXS } = sim; let n = 0, t = 0; sim.births = [];
  after('fxGeo', { THREE, fxBuf: sim.fxBuf, fxGeo: sim.fxGeo });
  sim.step = (dt) => {
    step(dt); t += dt;
    if (++n % 4) return;
    sim.updateFx(1 / 30);
    for (let i = 0; i < FX.m; i++) { const d = FX.d.subarray(i * FXS, (i + 1) * FXS); if (d[6] < 0.034) sim.births.push({ t, x: d[0], y: d[1] - d[8], z: d[2], kind: d[10], a: d[11], s: d[12], pos: S.pos.clone(), v: S.vel.length() }); }
  };
  return sim;
}
const smoke = (sim) => sim.births.reduce((a, p) => a + p.a, 0);

test('the tyres smoke at the touchdown of the fast aircraft on a dry paved runway, hardly for the light ones, and not on grass, in rain or on snow', () => {
  const lands = (id, wx, stubs) => { const sim = smokeRig({ wx, stubs }), h = arrive(sim, id, 1.5, { flap: { c172: 30, glider: 0, pc9: 50, a320: 40 }[id] ?? 0 }); assert.ok(h.length && !sim.log.crash, `${id}: ${sim.log.crash}`); return sim; };
  const by = Object.fromEntries(['a320', 'ef', 'gr', 'pc9', 'c172', 'glider'].map((id) => [id, lands(id)]));
  const n = Object.fromEntries(Object.entries(by).map(([id, s]) => [id, smoke(s)])), said = JSON.stringify(n);
  assert.ok(n.a320 > 6 && n.ef > 4 && n.gr > 3, said); assert.ok(n.pc9 < 0.8 * n.gr && n.pc9 > 1, said); assert.ok(n.c172 < 0.35 * n.a320 && n.glider < 0.1 * n.a320, said);
  for (const s of Object.values(by)) assert.ok(s.births.every((p) => p.kind === 4) && s.FX.m === 0 && s.fxMesh.visible === false, 'it is gone when the aircraft has stopped');
  // all of it comes off in the first third of a second, none while the wheels roll
  for (const s of Object.values(by)) if (s.births.length) assert.ok(s.births.at(-1).t - s.births[0].t < (s.log.thump.length > 1 ? 4 : 0.4));
  const gone = (o) => assert.equal(o.births.length, 0);
  gone(lands('a320', { rain: 0.85 })); gone(lands('a320', { snowG: 1 })); gone(lands('gr', { rain: 1 }));
  assert.ok(smoke(lands('a320', { rain: 0.2 })) < 0.8 * n.a320, 'a drizzle leaves some');
  const grass = { paved: false, len: 9000, w: 60, ux: 0, uz: -1, ax: 0, az: 3000, bx: 0, bz: -6000, ends: [{ id: '36' }, { id: '18' }], icao: 'TRAV', name: 'Trava' };
  gone(lands('pc9', {}, { runwayAt: () => grass }));
});

test('the smoke rises from the ground at the main wheels, one under each side and one under the glider', () => {
  for (const [id, flap] of [['a320', 40], ['ef', 0], ['pc9', 50]]) {
    const sim = smokeRig(); arrive(sim, id, 1, { flap }); const [x, z] = sim.AC.mw;
    assert.ok(sim.births.length > 4, id);
    let l = 0, r = 0;
    for (const p of sim.births) {
      const dx = p.x - p.pos.x, dz = p.z - p.pos.z; if (dx < 0) l++; else r++;
      assert.ok(Math.abs(Math.abs(dx) - x) < 0.1 && dz > z - 0.01 * p.v - 0.1 && dz < z + p.v / 30 + 0.1 && p.y > 0 && p.y < 1, `${id}: ${dx.toFixed(2)} m out, ${dz.toFixed(2)} m behind the middle, ${p.y.toFixed(2)} m up`);
    }
    assert.equal(l, r);
  }
  const g = smokeRig(); g.plane('glider'); aloft(g, 1, 30, { thr: 0 }); g.S.surf = { h: 0 }; g.tyreTouch({ paved: true }, 60, -1, 1); g.S.vel.set(0, 0, -60); g.updateFx(1 / 30);
  assert.ok(g.FX.m >= 1 && g.FX.m < 4 && Math.abs(g.FX.d[0] - g.S.pos.x) < 0.1);
});

test('a rebound smokes twice, the second time less; wheels that still turn do not; a firm arrival smokes more than a soft one', () => {
  const sim = smokeRig(), h = arrive(sim, 'pc9', 3, { flap: 50 }); assert.equal(h.length, 2, tell(h));
  const dt = h[1].t - h[0].t, t0 = sim.births[0].t, one = sim.births.filter((p) => p.t < t0 + dt - 0.05), two = sim.births.filter((p) => p.t >= t0 + dt - 0.05), sum = (l) => l.reduce((a, p) => a + p.a, 0);
  assert.ok(two.length > 2 && sum(two) < 0.6 * sum(one), `${sum(one).toFixed(2)}, then ${sum(two).toFixed(2)}`);
  const dry = { snowG: 0, rain: 0 }, k = (hs, was, vn, hard = true, c = dry) => sim.tyreK(hs, was, vn, hard, c);
  assert.equal(k(15, 0, -1), 0); assert.ok(k(25, 0, -1) < 0.2 && k(70, 0, -1) > 0.85); assert.equal(k(70, 70, -1), 0); assert.equal(k(70, 0, -1, false), 0);
  assert.ok(k(70, 0, -3) > 1.3 * k(70, 0, -0.5) && k(70, 35, -1) < k(70, 0, -1)); assert.ok(Number.isFinite(k(0, 0, 0)));
  // off the runway for a second on the take-off run and down again: the wheels still turn
  const { S, turb, TY } = sim; sim.plane('a320'); sim.fxClear(); S.tyr = 70; S.tyrT = turb.t - 1; sim.tyreTouch({ paved: true }, 70, -0.5, 1); assert.equal(TY.t, 0);
  // and after a circuit they have stopped
  S.tyrT = turb.t - 180; sim.tyreTouch({ paved: true }, 70, -0.5, 1); assert.ok(TY.t > 0.2 && TY.k > 0.6);
  sim.state = 'pause'; const t = TY.t; sim.updateFx(1 / 30); assert.equal(TY.t, t); sim.fxClear(); assert.deepEqual([TY.t, sim.FX.m], [0, 0]);
});

// The drag by the angle of attack, there for the stalled wing, nearly doubled the Cessna's induced drag: engine out it glided best
// at 140 km/h, though its handbook gives 68 knots (126 km/h) and the engine-failure mission says about 125
test('engine out the Cessna glides best at its handbook\'s 68 knots, about 9 : 1, and from the engine-failure mission it reaches Brnik', () => {
  const sim = flight({ elev: 0 }), AC = sim.plane('c172'), { S } = sim; sim.settings.assist = false;
  // trimmed by hand for the indicated speed v (km/h): the distance flown in a minute over the height (energy) lost
  const ratio = (v) => {
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 2000, hdg: 0, spd: 40, thr: 0, flaps: 0 }); S.engOut = true;
    S.trim = ((AC.m * sim.G) / (0.5 * 1.225 * (v / 3.6) ** 2 * AC.S) - AC.cl0) / AC.cla;
    for (let i = 0; i < 100 * 120; i++) sim.step(1 / 120);
    const a = S.pos.clone(), v0 = S.vel.length(); for (let i = 0; i < 60 * 120; i++) sim.step(1 / 120);
    assert.ok(!sim.log.crash && Math.abs(S.ias * 3.6 - v) < 2, `trimmed for ${v} km/h it flies ${kmh(S.ias)}`);
    return Math.hypot(S.pos.x - a.x, S.pos.z - a.z) / (a.y - S.pos.y + (v0 ** 2 - S.vel.length() ** 2) / (2 * sim.G));
  };
  const g = [110, 120, 126, 132, 140, 150].map((v) => [v, ratio(v)]), at = Object.fromEntries(g), said = g.map(([v, r]) => `${v}: ${r.toFixed(2)}`).join(', ');
  assert.ok(at[126] > 8.8 && at[126] < 9.3 && at[126] > Math.max(at[110], at[140], at[150]) && at[126] > 0.995 * at[132] && at[120] > 0.98 * at[126], said);
  // the mission's own start over ground at Brnik's height; from the failure on the assist flies, the stick only turning to the runway
  const m = flight({ elev: 373 }), st = new Function('return ' + index().src.match(/id: 'motor'[^]*?start: (\{[^}]*\})/)[1])(), r = m.RW.find((x) => x.icao === 'LJLJ'); m.plane('c172'); m.placeStart(st);
  const tx = (r.ax + r.bx) / 2, tz = (r.az + r.bz) / 2, far = () => Math.hypot(tx - m.S.pos.x, tz - m.S.pos.z);
  for (let t = 0; t < 400 && far() > r.len / 2 && !m.log.crash; t += 1 / 120) {
    if (t > 8) { m.S.engOut = true; m.inp.roll = m.clamp(2 * m.wrapPi(Math.atan2(tx - m.S.pos.x, m.S.pos.z - tz) - Math.atan2(m.S.vel.x, -m.S.vel.z)), -0.6, 0.6); }
    m.step(1 / 120);
  }
  assert.ok(!m.log.crash && far() <= r.len / 2 && m.S.pos.y - r.elev > 250, `${m.log.crash}; ${far().toFixed(0)} m from the middle of the runway, ${(m.S.pos.y - r.elev).toFixed(0)} m over it`);
});

// The one turn at the map's edge looked only at the edge the aircraft was at. Near a corner, turned right round, it flew out over the
// other edge, was turned round there, came back to the first one, and so on without end (300 m from both edges every few seconds)
test('from any place and heading near an edge or a corner of the map one turn sends an aircraft on into the map for five minutes, in any wind', () => {
  const E = 1e5, bad = [], R = 180 / Math.PI;
  let turned = 0;
  const go = (id, x, z, hdg, W, wd, fly) => {
    const sim = edgeSims[id] ??= flight({ extra: ['bounds'], stubs: { X0: -E, XM: E, Z0: -E, ZM: E, apHold() {}, setTarget() {}, tgt: null } }), { S } = sim;
    sim.plane(id); Object.assign(sim.WX.c, { we: W * Math.sin(wd / R), wn: W * Math.cos(wd / R) }); sim.log.toasts.length = 0; sim.log.crash = null;
    sim.placeStart({ kind: 'air', x, z, alt: 1900, hdg, spd: 45, thr: null, flaps: 0 });
    // fly: with the flight model, the stick let go; otherwise straight on, as the turn left it
    for (let i = 0; i < 300 * 10; i++) { if (fly) for (let k = 0; k < 12; k++) sim.step(1 / 120); else S.pos.addScaledVector(S.vel, 0.1); sim.bounds(); }
    const n = sim.log.toasts.filter((m) => /^Konec/.test(m)).length; if (n) turned++;
    if (n > 1 || sim.log.crash) bad.push(`${id} at ${E - Math.abs(x)}/${E - Math.abs(z)} m from the edges, heading ${hdg}°, wind ${W} m/s toward ${wd}°: ${n} turns${sim.log.crash ? ', ' + sim.log.crash : ''}`);
  };
  for (const id of ['c172', 'glider', 'uh60']) for (const [dx, dz] of [[300, 300], [20, 900], [1500, 100], [60, 4000], [40, 9e4]]) for (const W of [0, 20]) for (const wd of W ? [0, 45, 90, 135, 180, 225, 270, 315] : [0]) for (let h = 10; h < 360; h += 50) go(id, E - 1200 - dx, dz - E + 1200, h, W, wd);
  for (const [cx, cz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (const [W, wd] of [[0, 0], [20, 60], [20, 240]]) go('c172', cx * (E - 1500), cz * (E - 1500), Math.atan2(cx, -cz) * R + 40, W, wd, true);
  assert.ok(turned > 400, `${turned} flights turned round`);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} bad`);
});

// The lower drag by the angle of attack that gives the Cessna its best glide also took away what holds back its speed in a spin: it
// settled at 230 km/h and fell 70 m/s, instead of about 155 km/h and 50 m/s
test('a held spin of the Cessna settles at about 155 km/h and 50 m/s down, and below the stall its drag is the one of the best glide', () => {
  const sim = flight({ elev: 0 }), AC = sim.plane('c172'), { S, inp } = sim; sim.settings.assist = false;
  sim.placeStart({ kind: 'air', x: 0, z: 0, alt: 4000, hdg: 0, spd: 32, thr: 0, flaps: 0 }); S.thr = 0;
  for (let i = 0; i < 40 * 120; i++) {
    inp.pitch = inp.yaw = 1; sim.step(1 / 120);
    if (i > 20 * 120 && i % 120 === 0) assert.ok(S.spin && Math.abs(S.ias * 3.6 - 155) < 15 && Math.abs(S.vel.y + 49) < 5, `after ${i / 120} s ${kmh(S.ias)}, ${(-S.vel.y).toFixed(0)} m/s down`);
  }
  assert.equal(sim.log.crash, null);
  assert.ok((AC.clmax - AC.cl0) / AC.cla < 0.28, 'the stall comes before the drag of the stalled wing');
});

// The grid convergence of a place was set at the end of its first frame in flight: the wind of the start, and the sun, were still
// turned by that of the last place, and moved a second later
test('a start has the grid convergence of its own place before its weather is set', () => {
  let seen = null;
  const sim = flight({ elev: 100, stubs: { toLL: (x) => [46 + x / 1e5, 13], convLL: (la, lo) => la - lo, wxAnchor() { seen = [sim.conv, sim.S.lat, sim.S.lon, sim.S.pos.x]; } } });
  sim.plane('c172');
  for (const x of [50000, -20000]) { sim.placeStart({ kind: 'air', x, z: 0, alt: 900, hdg: 0, spd: 45, thr: null, flaps: 0 }); assert.deepEqual(seen, [33 + x / 1e5, 46 + x / 1e5, 13, x]); }
});

// Between the stall and 0.28 rad the Cessna's stalled wing still had the low drag of the best glide: with the stick held fully back
// and the feet off it did not mush down but wound up into a spiral at 170 km/h, 20 m/s down and 3.4 g
test('a stall of the Cessna held without rudder stays a slow mush, it does not wind up into a spiral dive', () => {
  const sim = flight({ elev: 0 }), { S, inp } = sim; sim.plane('c172'); sim.settings.assist = false;
  for (const [p, flaps, v, down] of [[1, 0, 125, 10], [0.9, 0, 110, 7], [1, 1, 125, 10]]) {
    let ias = 0, vy = 0, g = 0, n = 0;
    for (const spd of [28, 34, 42, 50]) for (const alt of [2000, 4000]) {
      sim.placeStart({ kind: 'air', x: 0, z: 0, alt, hdg: 0, spd, thr: 0, flaps }); S.thr = 0; inp.yaw = inp.roll = 0;
      for (let i = 0; i < 50 * 120; i++) { inp.pitch = p; sim.step(1 / 120); if (i >= 20 * 120) { n++; ias += S.ias; vy -= S.vel.y; g = Math.max(g, S.nz); } }
    }
    assert.ok(!sim.log.crash && n === 8 * 30 * 120 && (ias / n) * 3.6 < v && vy / n < down && g < 3, `stick ${p}, flaps ${flaps}: ${kmh(ias / n)}, ${(vy / n).toFixed(1)} m/s down, up to ${g.toFixed(1)} g; ${sim.log.crash}`);
  }
});

// Aircraft are shown up to 30 km outside the map. Put behind one of them the player was turned round at the edge in the next frame, and flew away from it.
// On the open map the refusal is said in the map's own line: a toast lies behind the map, and the button seemed dead
test('Za njim puts the player only at a place where the map\'s edge does not turn him round', () => {
  const none = { classList: { add() {}, remove() {} } }, hint = { textContent: '' }, E = 2e5, no = /^OUT1 leti ob robu karte ali zunaj nje/;
  for (const from of ['map', 'fly']) for (const [x, z, hd, ok] of [[E + 18000, 0, 1, false], [-E - 5000, 0, 1, false], [0, E + 9000, 0, false], [0, -E - 9000, 0, false], [E - 500, 0, -Math.PI / 2, false], [-E + 900, 0, -Math.PI / 2, true], [E - 5000, 0, Math.PI / 2, true], [0, 0, 2, true]]) {
    const t = { name: 'OUT1', x, z, ex: 0, ez: 0, y: 9000, ey: 0, hdg: hd, hd, sp: 220, vs: 0, trate: 0, size: 37, ground: false };
    const sim = flight({ extra: ['jumpBehind', 'bounds'], stubs: { X0: -E, XM: E, Z0: -E, ZM: E, apHold() {}, setTarget() {}, $: (id) => (id === 'mapHint' ? hint : none), MIS: { on: null }, myTrail: { trail: [] }, tgt: 't', LIVE: new Map([['t', t]]), state: from, last: 0, performance: { now: () => 0 } } }), { S } = sim;
    sim.plane('a320'); S.pos.set(1000, 5000, 2000); S.vel.set(0, 0, -200); hint.textContent = ''; sim.jumpBehind(); sim.bounds();
    const said = sim.log.toasts.join(' | '), at = from + ' ' + x + '/' + z + ': ' + said + ' / ' + hint.textContent;
    if (ok) { assert.match(said, /km za letalom OUT1/, at); assert.equal(sim.state, 'fly'); assert.ok(Math.hypot(S.pos.x - x, S.pos.z - z) < 1700, at); assert.equal(hint.textContent, '', at); }
    else { assert.match(from === 'map' ? hint.textContent : said, no, at); assert.equal(from === 'map' ? said : hint.textContent, '', at); assert.deepEqual([S.pos.toArray(), sim.state], [[1000, 5000, 2000], from], at); }
    assert.doesNotMatch(said, /Konec karte/, at);
  }
});
