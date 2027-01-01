// Navigation: the on-screen markers of the next plan point and of the followed aircraft, the map colours,
// the turnaround at the map edge with the autopilot on, the plan editor's distance and the fighter HUD's vertical speed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, three } from './harness.mjs';

const THREE = await three();
const W = 1600, H = 900;
// an element the marker code shows, hides, moves and writes into
const el = () => ({ hidden: true, style: { transform: '' }, textContent: '' });
// x, y and rotation from a marker's style.transform
const placed = (e) => { const m = e.style.transform.match(/translate\(([-\d.e]+)px,([-\d.e]+)px\)(?: rotate\(([-\d.e]+)rad\))?/); return { x: +m[1], y: +m[2], rot: m[3] == null ? null : +m[3] }; };
// the game's camera (62 deg, near 1 m) with the far plane set by the weather, at 1000 m looking north (-z)
const camAt = (far) => { const c = new THREE.PerspectiveCamera(62, W / H, 1, far); c.position.set(0, 1000, 0); c.lookAt(0, 1000, -1); return c; };

// F1: NDC z is above 1 both behind the camera and in front of it past camera.far (about 13.9 km in rain, 5.5 km in fog),
// so a point far ahead was taken for one behind and the arrow was put on the mirrored side
test('the next plan point ahead but beyond the far plane gets the ring on its own side, a point behind an arrow towards its side', () => {
  const els = { wpMkD: el() };
  const sim = load(['planMarker', 'kmTxt', 'fmt'], {
    planTick() {}, planOn: () => true, state: 'fly', wpEl: el(), wpArr: el(), _wp: new THREE.Vector3(), $: (id) => els[id],
    plan: { pts: [], a: 0 }, camera: null, surface: () => ({ h: 0 }), innerWidth: W, innerHeight: H, S: { pos: new THREE.Vector3(0, 1000, 0) },
  });
  const show = (far, x, z) => { sim.camera = camAt(far); sim.plan.pts = [{ x, z, n: 'T' }]; sim.planMarker(); };
  for (const [what, far, x, z] of [['rain, 60 km ahead and 12 km right', 13862, 12000, -60000], ['clear, 100 km ahead and 20 km right', 84000, 20000, -100000], ['fog, 8 km ahead and 1 km right', 5500, 1000, -8000]]) {
    show(far, x, z);
    assert.equal(sim.wpEl.hidden, false, `${what}: the ring is shown, not an arrow at ${sim.wpArr.style.transform}`);
    assert.equal(sim.wpArr.hidden, true, `${what}: no edge arrow`);
    const p = placed(sim.wpEl);
    assert.ok(p.x > W / 2 && p.x < W - 24, `${what}: the ring is right of the centre, at x ${p.x}`);
  }
  assert.equal(els.wpMkD.textContent, '1 · 8,1 km');
  // really behind and to the right: an arrow at the right edge, pointing right
  show(84000, 3000, 10000);
  assert.equal(sim.wpEl.hidden, true); assert.equal(sim.wpArr.hidden, false);
  const a = placed(sim.wpArr);
  assert.ok(a.x > W - 80 && Math.abs(a.rot) < Math.PI / 2, `arrow at x ${a.x}, rotated ${a.rot} rad`);
  // ahead and off the screen to the left, within the far plane: an arrow at the left edge
  show(84000, -30000, -10000);
  const b = placed(sim.wpArr);
  assert.ok(!sim.wpArr.hidden && b.x < 80 && Math.abs(b.rot) > Math.PI / 2, `arrow at x ${b.x}, rotated ${b.rot} rad`);
});

// F1: the marker of the followed aircraft had the same mirrored arrow for an aircraft ahead beyond the far plane
test('the followed aircraft ahead but beyond the far plane gets the ring on its own side', () => {
  const els = { tgMkD: el() }, t = { obj: { position: new THREE.Vector3() } };
  const sim = load(['tgtMarker', 'fmt'], {
    planMarker() {}, tgt: 'a1', LIVE: new Map([['a1', t]]), state: 'fly', mkEl: el(), arEl: el(), _lp: new THREE.Vector3(), $: (id) => els[id],
    camera: null, innerWidth: W, innerHeight: H, tgtDist: (u) => u.obj.position.distanceTo(new THREE.Vector3(0, 1000, 0)),
  });
  // fog: the far plane at 5.5 km, the aircraft 30 km ahead and 5 km to the right, a little higher
  sim.camera = camAt(5500); t.obj.position.set(5000, 1500, -30000); sim.tgtMarker();
  assert.equal(sim.mkEl.hidden, false, `the ring is shown, not an arrow at ${sim.arEl.style.transform}`);
  assert.equal(sim.arEl.hidden, true, 'no edge arrow');
  assert.ok(placed(sim.mkEl).x > W / 2, `the ring is right of the centre, at x ${placed(sim.mkEl).x}`);
  assert.equal(els.tgMkD.textContent, '30,4 km');
  // behind and to the left: an arrow at the left edge
  t.obj.position.set(-2000, 1000, 4000); sim.tgtMarker();
  const a = placed(sim.arEl);
  assert.ok(!sim.arEl.hidden && a.x < 80 && Math.abs(a.rot) > Math.PI / 2, `arrow at x ${a.x}, rotated ${a.rot} rad`);
});

// F2: for 2500 m and higher hyp() returned the top colour stop itself, and the map loop blends the colour it gets in place
// (mx toward fields, forest and towns), so the first high pixel with forest turned every later peak and the 2000-2500 m band green
test('the map colour of high ground stays white after a high pixel with forest is drawn', () => {
  const sim = load(['stops', 'hyp', 'mx', 'lerp']);
  const px = sim.hyp(2600); sim.mx(px, [84, 124, 72], 0.45);   // a pixel at 2600 m with forest, blended as the map loop does
  assert.deepEqual(sim.hyp(2600), [245, 245, 245], 'bare rock at 2600 m');
  assert.deepEqual(sim.hyp(2250), [217.5, 214.5, 210.5], 'half way between the 2000 m and 2500 m colours');
  assert.deepEqual(sim.stops.at(-1)[1], [245, 245, 245], 'the top colour stop itself');
});

// the map-edge turnaround and the autopilot: a Cessna-like aircraft flying west at X0 + 1100 m, inside the 1200 m margin
function edgeSim(extra = {}) {
  const X0 = -200000, toasts = [], btn = { classList: { toggle() {} }, textContent: '' };
  const sim = load(['bounds', 'ap', 'wrapPi', 'airV', 'apHold', 'apSet', 'apStep', 'setTarget', 'clamp'], {
    S: { pos: new THREE.Vector3(X0 + 1100, 1500, 0), vel: new THREE.Vector3(-60, 0, 0), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), pv: new THREE.Vector3(), ground: false, crashed: false, agl: 1200, thr: 0.6 },
    X0, XM: 200000, Z0: -150000, ZM: 150000, _dq: new THREE.Quaternion(), YUP: new THREE.Vector3(0, 1, 0), toast: (m) => toasts.push(m), THREE, G: 9.81,
    AC: { bank: 0.6, vs: 25, vne: 80, mmo: 0, vsDn: 5, vsUp: 4, m: 1000, tst: 3000, pw: 120000 }, inp: { pitch: 0, roll: 0 }, state: 'fly',
    tgt: null, LIVE: new Map(), planOn: () => false, sigAt: () => 1, sosAt: () => 340, thrFor: () => 0.5, surface: () => ({ h: 300 }), setThrUI() {}, apUI() {},
    turb: { wind: new THREE.Vector3() }, cam: {},
    tgtEl: el(), mkEl: el(), arEl: el(), $: () => btn, tgtCard() {}, ...extra,
  });
  return { sim, toasts, track: () => Math.atan2(sim.S.vel.x, -sim.S.vel.z) };
}

// F3: the turnaround reversed the aircraft but left the autopilot's held heading pointing off the map, so it banked
// straight back into the edge, was turned round again, and so on until the player took over
test('after the map-edge turnaround the autopilot holding a heading keeps the aircraft flying back into the map', () => {
  const { sim, toasts, track } = edgeSim();
  sim.ap.on = true; sim.ap.mode = 'hold'; sim.apHold();   // holding west, towards the edge, at 1500 m and 60 m/s
  sim.bounds();
  assert.equal(toasts.at(-1), 'Konec karte. Obrnili smo te nazaj.');
  assert.ok(Math.abs(track() - Math.PI / 2) < 1e-9, 'the aircraft now flies east');
  sim.apStep(1 / 60);
  assert.ok(Math.abs(sim.ap.bank) < 0.01, `wings level on the new heading, not a turn back to the edge: bank ${sim.ap.bank.toFixed(3)} rad`);
  assert.ok(Math.abs(sim.wrapPi(sim.ap.hdg - track())) < 1e-9, `held heading ${sim.ap.hdg.toFixed(3)} rad`);
  assert.deepEqual([sim.ap.on, sim.ap.mode, sim.ap.alt, sim.ap.spd], [true, 'hold', 1500, 60], 'still on, holding the same height and speed');
});

// F3: following a live aircraft that left the map, the autopilot kept chasing it into the edge after every turnaround
test('after the map-edge turnaround the autopilot stops following an aircraft off the map and holds the new heading', () => {
  const t = { name: 'ABC123', x: -208000, z: 0, y: 1600, ex: 0, ey: 0, ez: 0, hdg: -Math.PI / 2, hd: -Math.PI / 2, size: 40, sp: 120, vs: 0, trate: 0, ground: false };
  const { sim, toasts, track } = edgeSim({ tgt: 'abc123', LIVE: new Map([['abc123', t]]) });
  sim.ap.on = true; sim.apHold(); sim.apStep(1 / 60);
  assert.equal(sim.ap.mode, 'follow');
  sim.bounds();
  sim.apStep(1 / 60);
  assert.ok(Math.abs(sim.ap.bank) < 0.01, `wings level on the new heading, not a turn back to the edge: bank ${sim.ap.bank.toFixed(3)} rad`);
  assert.equal(sim.tgt, null, 'the aircraft off the map is no longer followed');
  assert.ok(Math.abs(sim.wrapPi(sim.ap.hdg - track())) < 1e-9, `held heading ${sim.ap.hdg.toFixed(3)} rad`);
  assert.deepEqual([sim.ap.on, sim.ap.mode], [true, 'hold']);
  assert.equal(toasts.at(-1), 'Konec karte. Obrnili smo te nazaj.', 'the map-edge message stays on screen');
});

// F5: in the plan editor the hint counted the whole plan from the aircraft (back to the first point and along the legs
// already flown), but Leti po načrtu goes on with a plan being flown from its next point
test('the plan editor shows the distance and time still to fly for a plan being flown, the whole plan for one not started', () => {
  const els = {}, $ = (id) => (els[id] ??= { textContent: '', dataset: {}, classList: { toggle() {} }, hidden: false, disabled: false });
  const sim = load(['plan', 'planOn', 'planUI', 'planTotal', 'planRest', 'nTock', 'fmtMin', 'planCruise', 'fmt'], {
    $, settings: {}, mapTarget: null, AC: { vne: 80, glider: false }, S: { pos: new THREE.Vector3(50000, 1500, 10000), vel: new THREE.Vector3(0, 0, 60) },
  });
  // A, B and C; the aircraft is 10 km past B on the way to C, 30 km away, at 60 m/s
  sim.plan.pts = [{ x: 0, z: 0, n: 'A' }, { x: 50000, z: 0, n: 'B' }, { x: 50000, z: 40000, n: 'C' }];
  sim.plan.a = 2; sim.plan.edit = true;
  sim.planUI();
  assert.match(els.mapHint.textContent, /^3 točke · 30 km · okoli 8 min\./);
  // not being flown: Leti po načrtu starts at A, 51 km away, then 50 km and 40 km
  sim.plan.a = 3;
  sim.planUI();
  assert.match(els.mapHint.textContent, /^3 točke · 141 km · okoli 39 min\./);
});

// F7: the vertical speed under the height box added the minus sign to a rate that rounds to 0 ft/min, so a slow sink read minus 0
test('the fighter HUD shows a vertical speed that rounds to zero as 0, without a minus sign', () => {
  const texts = [];
  const hc = new Proxy({ fillText: (s) => texts.push(s) }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const camera = new THREE.PerspectiveCamera(62, W / H, 0.08, 84000);
  const sim = load(['drawHud', 'hudPt', 'basis', 'heading', 'hudShown', 'clamp', 'fmt'], {
    state: 'fly', view: 1, AC: { fighter: true }, ap: { on: false }, conv: 0, G: 9.81, HDEG: Math.PI / 180, camera,
    S: { pos: new THREE.Vector3(0, 3000, 0), vel: new THREE.Vector3(), q: new THREE.Quaternion(), ias: 150, mach: 0.6, nz: 1, alpha: 0.05, agl: 2500, ab: 0, flap: 0, gearPos: 0 },
    gvEl: { style: {} }, hudCv: { width: 0, height: 0 }, hc, devicePixelRatio: 1, innerWidth: W, innerHeight: H,
    _f: new THREE.Vector3(), _u: new THREE.Vector3(), _r: new THREE.Vector3(), _hv: new THREE.Vector3(), _hd: new THREE.Vector3(),
    Path2D: class { moveTo() {} lineTo() {} arc() {} rect() {} },
  });
  // the HUD's texts in level flight north at 150 m/s with the given vertical speed (m/s)
  const hud = (vy) => { texts.length = 0; sim.S.vel.set(0, vy, -150); sim.drawHud(1 / 60); return texts.slice(); };
  const level = hud(0), down = hud(-2), i = level.findIndex((s, k) => s !== down[k]);
  assert.deepEqual([level[i], down[i]], ['0', '\u2212400'], 'the vertical speed label');   // \u2212: the HUD's minus sign
  assert.equal(level.filter((s, k) => s !== down[k]).length, 1, 'only the vertical speed changes');
  assert.equal(hud(-0.1)[i], '0', '20 ft/min down');
  assert.equal(hud(-0.25)[i], '0', '49 ft/min down');
  assert.equal(hud(-0.26)[i], '\u2212100', '51 ft/min down');
  assert.equal(hud(0.1)[i], '0', '20 ft/min up');
  assert.equal(hud(0.3)[i], '100', '59 ft/min up');
});

// The pilot's head turned far aside put the inner end of a line of the pitch ladder behind the camera and its outer end not: drawHud()
// threw, and with it went the rest of every frame for as long as the head stayed there
test('the fighter HUD is drawn with the head turned in any direction', () => {
  const texts = [], hc = new Proxy({ fillText: (s) => texts.push(s) }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const camera = new THREE.PerspectiveCamera(62, W / H, 0.08, 84000), bank = new THREE.Quaternion(), head = new THREE.Quaternion();
  const sim = load(['drawHud', 'hudPt', 'basis', 'heading', 'hudShown', 'clamp', 'fmt'], {
    state: 'fly', view: 1, AC: { fighter: true }, ap: { on: false }, conv: 0, G: 9.81, HDEG: Math.PI / 180, camera,
    S: { pos: new THREE.Vector3(0, 3000, 0), vel: new THREE.Vector3(0, 0, -200), q: new THREE.Quaternion(), ias: 180, mach: 0.6, nz: 1, alpha: 0.05, agl: 2500, ab: 0, flap: 0, gearPos: 0 },
    gvEl: { style: {} }, hudCv: { width: 0, height: 0 }, hc, devicePixelRatio: 1, innerWidth: W, innerHeight: H,
    _f: new THREE.Vector3(), _u: new THREE.Vector3(), _r: new THREE.Vector3(), _hv: new THREE.Vector3(), _hd: new THREE.Vector3(),
    Path2D: class { moveTo() {} lineTo() {} arc() {} rect() {} },
  });
  const lost = []; let n = 0;
  for (const b of [0, 0.7, -1.2]) {
    sim.S.q.copy(bank.setFromAxisAngle(new THREE.Vector3(0, 0, 1), b));
    for (let yaw = -2.6; yaw <= 2.6; yaw += 0.05) for (let pitch = -1; pitch <= 1; pitch += 0.05) {
      camera.quaternion.copy(bank).multiply(head.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))); n++;
      try { sim.drawHud(1 / 60); } catch (e) { lost.push([b, yaw.toFixed(2), pitch.toFixed(2), e.message].join(' ')); }
    }
  }
  assert.equal(lost.length, 0, lost.length + ' of ' + n + ' pictures lost, the first: ' + lost[0]);
  camera.quaternion.copy(sim.S.q.identity()); texts.length = 0; sim.drawHud(1 / 60);
  assert.ok(['5', '10', '15'].every((s) => texts.filter((x) => x === s).length >= 2), 'looking ahead the ladder has its numbers on both sides: ' + texts.join(' '));
});

// 'Sledi' of an earlier flight stayed on in a mission: the card showed that aircraft in place of the mission's plan, and the autopilot flew after it
test('a mission begins with its own plan on the card and for the autopilot, also when an aircraft was followed before', () => {
  const els = {}, $ = (id) => (els[id] ??= el2()), cards = [];
  const el2 = () => ({ hidden: false, textContent: '', style: {}, classList: { toggle() {}, add() {} } });
  const go = (goalPlan) => {
    const sim = load(['misBegin', 'setTarget', 'plan', 'planOn', 'planBegin', 'apUI', 'apSet', 'ap', 'wrapPi'], {
      $, settings: {}, MIS: { on: { go: 'Vzleti.', plan: goalPlan } }, turb: { t: 5 }, LND: null, S: { pos: { x: 0, y: 1500, z: 0 }, vel: { x: 0, y: 0, z: -60 }, ground: false, crashed: false, agl: 900 },
      document: { body: { classList: { add() {} } } }, toast() {}, misBar() {}, AC: {}, state: 'fly', tgt: 'aa', LIVE: new Map([['aa', { name: 'ADR123', type: 'A320', ground: false }]]),
      tgtEl: el2(), mkEl: el2(), arEl: el2(), tgtCard: () => cards.push(sim.tgt ? 'aircraft' : sim.planOn() ? 'plan' : ''), planApMsg: () => '', apHold() {},
    });
    sim.misBegin(); const card = cards.at(-1);
    sim.apSet(true); return [sim.tgt, card, sim.ap.mode, $('bFollow').textContent];
  };
  assert.deepEqual(go(() => [{ x: 100, z: 0, n: 'A' }, { x: 40000, z: 0, n: 'B' }]), [null, 'plan', 'nav', 'Sledi']);
  assert.deepEqual(go(null), [null, '', 'hold', 'Sledi'], 'a mission without a plan');
});
