// Flight model and starts: the fighters' engines, the approach start, the runway starts, the assist's speed protection, the speed
// on the screen and the speed the autopilot holds. Runs the simulator's own code from app/assets/index.html (through harness.mjs)
// over flat ground, in calm air unless a test sets a wind, with the scene, the HUD and the sound stubbed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, source, three } from './harness.mjs';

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
  const sim = load([...extra, ...(ground ? ['groundStep'] : []), ...(score ? ['LND', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor', 'rwNear', 'grade', 'nTock', 'landedOk'] : []), 'G', 'PTW', 'PLANES', 'MECH', 'AC', 'fInt', 'flapIdx', 'clC', 'S', 'inp', '_f', 'gearH', 'basis', 'engineRpm', 'thAt', 'sigAt', 'dltAt', 'sosAt',
    'waveCd', 'kAt', 'jetT', 'fgtT', 'thrFor', 'turb', 'updateGust', '_va', 'step', 'airStep', 'contact', 'touchdown', 'gliderVs', 'headingQuat', 'trimA',
    'resetFlight', 'placeStart', 'startState', 'hotRestore', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk', 'stallW', 'alphaFloor', 'gePhi',
    'PADS', 'padTop', 'padAt', 'HC', 'heliInflow', 'heliRotor', 'heliForces', 'heliVz', 'heliLever', 'heliCtl', 'heliAtt', 'heliGround', 'heliTouch', 'heliStep', 'heliTrim', 'heliInit', 'wrapPi'], {
    THREE, D, Math: Object.assign(Object.create(Math), { random: () => 0.3 }),
    buildCessna() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0, snowG: 0, rain: 0 } }, conv: 0, liftAt: () => 0, groundH: () => elev,
    surface: () => ({ h: elev, water: false }), runwayAt: () => (ground ? rwy : null), slopeAt: () => 0,
    sfx: { burst() {}, thump(v) { log.thump.push(v); }, boom() {} }, toast: (m) => log.toasts.push(m), crash: (why) => { log.crash ??= why; },
    setThrUI() {}, setFlapUI() {}, setGearUI() {}, primeTerrain() {}, wxAnchor() {}, updateTrees() {}, obstacleCheck() {},
    ...(score ? { MIS: { on: null }, REC: { L: {}, M: {} }, recSave() {}, misLand() {} } : { LND: null, landedOk() {}, ldTouch(rw, vs) { log.touch.push(vs); }, ldLift() {} }),
    ...(ground ? {} : { groundStep() { throw new Error('the aircraft is on the ground'); } }), boom: null, scene: { remove() {} }, ...stubs,
  });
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
    const sim = flight(), AC = sim.plane(id), { S } = sim, alt = 1000;
    sim.settings.assist = assist;
    sim.placeStart({ kind: 'air', x: 0, z: 0, alt, hdg: 0, spd: (k * AC.vs) / Math.sqrt(sim.sigAt(alt)), thr: null, flaps: 0 });
    const v0 = S.vel.length(), y0 = S.pos.y;
    for (let i = 0; i < 60 * 120; i++) sim.step(1 / 120);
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
  // softer than 1.2 m/s nothing comes back (hands off the nose drops to the speed the Cessna is trimmed for: the stick is held back)
  const soft = flight({ ground: true, score: true }), g = arrive(soft, 'c172', 1, { stick: 0.25 });
  assert.ok(g.length === 1 && g[0].vs < 1.2 && g[0].up === 0 && soft.LND.bounce === 0, tell(g));
  // the trainer's oil struts give back half as much as the Cessna's spring legs, and nothing under 1.5 m/s
  let hops = 0, stays = 0;
  for (const sink of [1.4, 1.8, 2.2, 3]) {
    const pc = flight({ ground: true, score: true }), p = arrive(pc, 'pc9', sink, { flap: 50 }), up = p[0].vs > 1.2 && 0.2 * p[0].vs > 0.3 ? 0.2 * p[0].vs : 0;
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
  for (const [name, tf, gst, xw, hw, most] of [['the gusty crosswind of the Portorož task', 1.3, 5, 7.9, 1.4, 2], ['a thunderstorm', 2.6, 12, 6, 8, 3.2]]) for (const n of [1, 2, 3, 4]) {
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
