// Flight model and starts: the fighters' engines, the approach start, the runway starts. Runs the simulator's own code from
// app/assets/index.html (through harness.mjs) over flat ground in calm air, with the scene, the HUD and the sound stubbed out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, three } from './harness.mjs';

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

// The flight model with its aircraft and the list of starts (runways from teren.json), over flat ground at height elev
function flight({ elev = 0 } = {}) {
  const log = { toasts: [], crash: null };
  const sim = load(['G', 'PTW', 'PLANES', 'MECH', 'AC', 'fInt', 'flapIdx', 'clC', 'S', 'inp', '_f', 'gearH', 'basis', 'engineRpm', 'thAt', 'sigAt', 'dltAt', 'sosAt',
    'waveCd', 'kAt', 'jetT', 'fgtT', 'thrFor', 'turb', 'updateGust', '_va', 'step', 'airStep', 'contact', 'touchdown', 'gliderVs', 'headingQuat', 'trimA',
    'resetFlight', 'placeStart', 'V3', 'wxWindAt', 'ap', 'clamp', 'lerp', 'sstep', 'fmt', 'settings', 'cam', 'RW', 'STARTS', 'rwyStart', 'startOk',
    'PADS', 'padTop', 'padAt', 'HC', 'heliInflow', 'heliRotor', 'heliForces', 'heliVz', 'heliLever', 'heliCtl', 'heliAtt', 'heliGround', 'heliTouch', 'heliStep', 'heliTrim', 'heliInit', 'wrapPi'], {
    THREE, D, Math: Object.assign(Object.create(Math), { random: () => 0.3 }),
    buildCessna() {}, buildGlider() {}, buildPC9() {}, buildAirliner() {}, buildTyphoon() {}, buildGripen() {}, buildBlackHawk() {},
    WX: { c: { we: 0, wn: 0, gst: 0, turb: 0 } }, conv: 0, liftAt: () => 0, groundH: () => elev,
    surface: () => ({ h: elev, water: false }), runwayAt: () => null, slopeAt: () => 0,
    sfx: { burst() {}, thump() {}, boom() {} }, toast: (m) => log.toasts.push(m), crash: (why) => { log.crash ??= why; },
    setThrUI() {}, setFlapUI() {}, setGearUI() {}, primeTerrain() {}, wxAnchor() {}, updateTrees() {}, obstacleCheck() {}, landedOk() {}, ldTouch() {}, ldLift() {},
    groundStep() { throw new Error('the aircraft is on the ground'); }, LND: null, boom: null, scene: { remove() {} },
  });
  after('PLANES', { PLANES: sim.PLANES, G: sim.G });
  after('MECH', { PLANES: sim.PLANES, MECH: sim.MECH });
  after('rwyStart', { STARTS: sim.STARTS, rwyStart: sim.rwyStart, RW: sim.RW, D, PADS: sim.PADS });
  for (const r of sim.RW) r.gs = [3, 3]; // the PAPI glide path (Brnik's is 3 degrees at both ends)
  sim.rig = { root: { visible: true } };
  sim.settings.turb = false; sim.settings.assist = true;
  sim.log = log;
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
