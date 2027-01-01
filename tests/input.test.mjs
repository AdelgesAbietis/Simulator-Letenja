// Input: the dialogs and resuming with the keyboard and the gamepad, a gamepad that disconnects, the tilt knob,
// the country toast at the start of a flight and pausing on Android Back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, scanNames, source } from './harness.mjs';

// ------------------------------------------------------------------ helpers
// A fake DOM: $(id) gives one element per id, with classList, style, click() (runs onclick) and a click count.
function fakeDom() {
  const els = new Map();
  return (id) => {
    if (!els.has(id)) {
      const cls = new Set();
      els.set(id, {
        id, style: {}, hidden: false, disabled: false, textContent: '', onclick: null, clicks: 0,
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, on = !cls.has(c)) => (on ? cls.add(c) : cls.delete(c), on) },
        click() { this.clicks++; if (this.onclick) this.onclick(); },
      });
    }
    return els.get(id);
  };
}
const isOn = ($, id) => $(id).classList.contains('on');

// Like load() in harness.mjs, but also runs `code` in the same scope after the declarations: statements of
// index.html that are not declarations, such as event listeners and button handlers (see between() and line()).
function loadWith(names, code, stubs) {
  const decls = names.map(source).join('\n'), sn = Object.keys(stubs);
  const access = (nm) => `get ${nm}() { return ${nm}; }, set ${nm}(v) { ${nm} = v; },`;
  const body = ['"use strict";', `let { ${sn.join(', ')} } = __stubs;`, decls, code, 'return {', ...[...scanNames(decls), ...sn].map(access), '};'];
  return new Function('__stubs', body.join('\n'))(stubs);
}
// the statements of main() between the declarations of a and b
const between = (a, b) => { const { src, main } = index(); return src.slice(main.byName.get(a).to, main.byName.get(b).from); };
// the one line of the module script that starts with `start` (button handlers are one line each)
const line = (start) => {
  const ls = index().src.split('\n').map((s) => s.trim()).filter((s) => s.startsWith(start));
  assert.equal(ls.length, 1, `lines that start with ${start}`);
  return ls[0] + '\n';
};

// ------------------------------------------------------------------ F4: the country toast
// what updateWorld() needs besides the per-second country check, all inert
const worldStubs = () => ({
  camera: { position: { x: 0, y: 500, z: 0 }, far: 20000, updateProjectionMatrix() {} }, sky: { position: { copy() {} } }, labels: [], scene: { fog: { near: 0, far: 20000 } },
  WX: { c: { lyC: 0, lyTop: 0, lyBot: 0 }, ref: 0 }, papiList: [], papi: { instanceColor: {} }, surface: () => ({ h: 0 }), TU: { uT: {} }, performance: { now: () => 0 },
  updateClouds() {}, updateRoads() {}, updateTall() {}, updateBridges() {}, updateThermals() {}, updateLife() {}, updateTrees() {}, updateHouses() {}, updateWeather() {},
  wxVisAt: () => 20000, lyIn: () => 0, CSI: 0, HZK: { h: 2000, vis: 1, near: 100, clean: 1 }, HZ: { p: {}, q: {} }, toLL: () => [46.3, 14.2], conv: 0, convLL: () => 0, wxLive() {}, wxOver: null,
});

// F4
test('a new flight or a restart starts without a stray "Letiš nad" toast from the last flight', () => {
  const toasts = [], pos = { x: -1000, y: 500, z: 0 }; // x < 0 is Slovenia (Lesce), x > 0 Austria
  let placed = 0;
  const sim = load(['updateWorld', 'worldT', 'CACC', 'begin', 'restart', 'clamp', 'sstep'], {
    ...worldStubs(), S: { pos }, ctryAt: (x) => (x > 0 ? 2 : 1), toast: (t) => toasts.push(t), state: 'menu', last: 0,
    settings: { labels: false, wx: 'clear', coached: true, invert: false }, $: fakeDom(), document: { body: { classList: { add() {}, remove() {} } } },
    tiltEnable: async () => {}, tiltCal() {}, tilt: { on: false }, isTouch: false, saveSettings() {}, sfx: { init() {} }, setView() {}, view: 0, setThrUI() {}, setGearUI() {},
    planBegin() {}, AC: { vr: 100 }, curStart: { kind: 'rwy' }, thTip: () => '', MIS: { on: null }, misBegin() {}, apSet() {}, placeStart() { placed++; pos.x = -1000; },
  });
  const fly = (s) => { for (let i = 0; i < s * 20; i++) sim.updateWorld(0.05); };
  const border = () => toasts.filter((t) => t.startsWith('Letiš nad'));
  sim.begin(); fly(2);
  assert.deepEqual(border(), [], 'no border toast where the first flight starts');
  pos.x = 5000; fly(2);
  assert.deepEqual(border(), ['Letiš nad Avstrijo'], 'crossing the border is announced');
  // back to the main menu over Austria, and a new flight from Lesce
  sim.state = 'menu'; toasts.length = 0;
  sim.begin(); fly(2);
  assert.equal(placed, 2, 'begin() places the start again, for the weather in force');
  assert.match(toasts[0], /^Dodaj plin/);
  assert.deepEqual(border(), [], 'the start hint is not replaced by a border toast');
  // a restart (Začni znova, Poskusi znova) after flying into Austria
  pos.x = 5000; fly(2); toasts.length = 0;
  sim.restart(); fly(2);
  assert.deepEqual(border(), [], 'no border toast after a restart');
});

// ------------------------------------------------------------------ the dialogs: keyboard and gamepad
// a mission that ends with a landing in Portorož, and what the pause, controls and mission dialogs need
const MIS1 = { id: 'm1', name: 'Na morje', sub: '', plane: 'c172', brief: 'Pristani v Portorožu.', tod: 'day', goals: [{ k: 'land', icao: 'LJPZ', where: 'v Portorožu' }] };
const dialogStubs = ($) => ({
  $, state: 'fly', last: 0, performance: { now: () => 0 }, MIS: { on: null }, S: { vel: { length: () => 50 }, pos: { y: 800 }, thr: 0.5 }, hudSpeed: () => 50, WX: { info: '' }, todInfo: () => '', wxInfo() {},
  PLANES: [{ id: 'c172', name: 'Cessna 172' }], turb: { t: 100 }, tgtEl: { style: {} }, REC: { M: {} }, recSave() {}, misCards() {}, mmss: () => '', grade: () => '', ldLine: () => '',
  nTock: () => '', misRec: () => '', AC: { id: 'c172' },
});
// the aircraft has stopped in Portorož: ldStop() hands the landing to misLand(), which shows the result
const missionDone = (sim) => { Object.assign(sim.MIS, { on: MIS1, i: 0, t0: 0, done: false }); sim.misLand({ rw: { icao: 'LJPZ', name: 'Portorož' }, sc: 82, end: '15' }); };

// the keydown listener, the pause menu, the controls dialog and the mission result with its Leti naprej button
function keyboard() {
  const $ = fakeDom(), on = {};
  const sim = loadWith(['pause', 'resume', 'openCtl', 'misLand'], between('expo', 'readKeys') + line("$('mCtl').onclick") + line("$('mrGo').onclick"),
    { ...dialogStubs($), keys: new Set(), addEventListener: (type, f) => { on[type] = f; } });
  return { sim, $, key: (k) => on.keydown({ key: k, target: null, preventDefault() {} }) };
}

// F6
test('P or Escape closes the controls dialog over the pause menu, and the flight stays paused', () => {
  const { sim, $, key } = keyboard();
  key('p');
  assert.equal(sim.state, 'pause');
  assert.ok(isOn($, 'dPause'));
  for (const k of ['Escape', 'p']) {
    $('pCtl').click(); // Kontrole
    assert.ok(isOn($, 'dCtl'));
    key(k);
    assert.ok(!isOn($, 'dCtl'), `${k} closes the controls dialog (state ${sim.state})`);
    assert.equal(sim.state, 'pause', `${k} on the controls dialog does not resume the flight`);
    assert.ok(isOn($, 'dPause'), 'the pause menu is still open');
  }
  key('Escape'); // now on the pause menu itself
  assert.equal(sim.state, 'fly');
  assert.ok(!isOn($, 'dPause'));
});

// F6
test('P or Escape on the mission result closes it and flies on, like Leti naprej', () => {
  for (const k of ['Escape', 'p']) {
    const { sim, $, key } = keyboard();
    missionDone(sim);
    assert.ok(isOn($, 'dMis'));
    assert.equal(sim.state, 'pause');
    key(k);
    assert.ok(!isOn($, 'dMis'), `${k} closes the mission result (state ${sim.state})`);
    assert.equal(sim.state, 'fly');
  }
});

// ------------------------------------------------------------------ F8: the stick knob and tilt steering
// readKeys() with tilt steering: the phone's motion sensor, the on-screen stick and its knob
function tiltSim() {
  const listeners = {}, knobEl = { style: { transform: '' } };
  const sim = load(['readKeys', 'updateTilt', 'shape', 'tilt', 'TILT_R', 'onMotion', 'scrAngle', 'tiltEnable', 'tiltCal', 'keys', 'stick', 'expo', 'dz', 'clamp', 'PB'], {
    settings: { tilt: true, invert: false }, document: { body: { classList: { toggle() {} } } }, screen: { orientation: { angle: 0 } }, window: {},
    addEventListener: (type, f) => { listeners[type] = f; }, removeEventListener: (type, f) => { if (listeners[type] === f) delete listeners[type]; },
    setTimeout: () => 0, toast() {}, state: 'fly', pad: { lx: 0, ly: 0, down: 0 }, ap: { on: false }, apSet() {}, S: { thr: 0 }, setThrUI() {}, inp: {},
    baseEl: { offsetWidth: 120 }, knobEl, rudV: 0, brakeHeld: false, apStep() {},
  });
  return { sim, listeners, knobEl };
}

// F8
test('turning tilt steering off puts the stick knob back in the middle, unless a finger holds the stick', async () => {
  for (const finger of [false, true]) {
    const { sim, listeners, knobEl } = tiltSim();
    await sim.tiltEnable(); sim.tiltCal(); // as begin() does
    listeners.devicemotion({ accelerationIncludingGravity: { x: -5, y: 8.5, z: 0 } }); // the phone turned right like a wheel
    for (let i = 0; i < 20; i++) sim.readKeys(0.05);
    assert.ok(sim.inp.roll > 0.99, `full right roll from the tilt, got ${sim.inp.roll}`);
    assert.match(knobEl.style.transform, /^translate\(5\d\.\d*px,0px\)$/, 'the knob shows the tilt');
    if (finger) { sim.stick.id = 7; sim.stick.x = 0.3; knobEl.style.transform = 'translate(13px,0px)'; } // a thumb on the stick, as moveStick() draws it
    sim.settings.tilt = false; await sim.tiltEnable(); // Nagibanje telefona: izklopljeno
    sim.readKeys(0.05);
    assert.equal(listeners.devicemotion, undefined);
    if (finger) assert.equal(knobEl.style.transform, 'translate(13px,0px)', 'the knob stays under the thumb');
    else {
      assert.equal(sim.inp.roll, 0);
      assert.equal(knobEl.style.transform, '', 'no roll input, so the knob is back in the middle');
    }
  }
});

// padFrame() and padPoll() with a standard gamepad in the browser, the mission briefing (misOpen, misStart) and the
// mission result, with the handlers of their buttons; begin(), restart() and toMenu() are recorded in `calls`
function gamepad(state) {
  const $ = fakeDom(), calls = [], g = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }, slots = [g];
  const handlers = ['mrRe', 'mrGo', 'mrMenu', 'mbGo', 'mbX'].map((id) => line(`$('${id}').onclick`)).join('');
  const sim = loadWith(['padFrame', 'padPoll', 'pad', 'PB', 'STD', 'dz', 'clamp', 'resume', 'misLand', 'misOpen', 'misStart'], handlers, {
    ...dialogStubs($), state, window: {}, navigator: { getGamepads: () => slots }, toast() {},
    begin: () => { calls.push('begin'); sim.state = 'fly'; }, restart: () => { calls.push('restart'); sim.state = 'fly'; }, toMenu: () => { calls.push('toMenu'); sim.state = 'menu'; },
    pause: () => calls.push('pause'), toggleGear() {}, flapStep() {}, setView() {}, view: 0, apSet() {}, ap: { on: false }, tgt: null, setTarget() {}, jumpBehind() {},
    cam: { yaw: 0, pitch: 0 }, setThrUI() {}, MISS: [MIS1], misWx: () => ({ info: 'jasno' }), TODN: { day: 'Dan' }, sel: 'LJBU', plan: { pts: [] }, selectPlane() {},
    settings: {}, saveSettings() {}, wxOver: null, todOver: null, TOD: {}, misStartObj: () => ({ kind: 'rwy' }), placeStart() {}, curStart: null,
  });
  // press and release a button: 0 is A, 1 B, 9 Menu (one frame each)
  const press = (i) => { g.buttons[i].pressed = true; sim.padFrame(0.016); g.buttons[i].pressed = false; sim.padFrame(0.016); };
  return { sim, $, calls, press, g, slots };
}

// G1 (the keyboard half, P or Escape, is F6)
test('on the mission result the gamepad A or Menu tries again and B flies on, and the dialog closes', () => {
  for (const [i, name, want] of [[0, 'A', ['restart']], [9, 'Menu', ['restart']], [1, 'B', []]]) {
    const { sim, $, calls, press } = gamepad('fly');
    missionDone(sim);
    assert.ok(isOn($, 'dMis'));
    press(i);
    assert.ok(!isOn($, 'dMis'), `${name} closes the mission result (state ${sim.state})`);
    assert.deepEqual(calls, want, `${name}: ${want.length ? 'Poskusi znova' : 'Leti naprej'}`);
    assert.equal(sim.state, 'fly');
  }
});

// G4
test('on the mission briefing the gamepad A or Menu starts that mission and B goes back to the menu', () => {
  for (const [i, name] of [[0, 'A'], [9, 'Menu']]) {
    const { sim, $, calls, press } = gamepad('menu');
    sim.misOpen('m1'); // a mission card in the main menu
    assert.ok(isOn($, 'dMisB'));
    press(i);
    assert.equal(sim.MIS.on?.id, 'm1', `${name} starts the mission (calls: ${calls})`);
    assert.ok(!isOn($, 'dMisB'), 'the briefing closes');
    assert.deepEqual(calls, ['begin'], 'one flight begins, the mission');
  }
  const { sim, $, calls, press } = gamepad('menu');
  sim.misOpen('m1');
  press(1); // B: Nazaj
  assert.ok(!isOn($, 'dMisB'));
  assert.deepEqual([sim.state, sim.MIS.on, calls], ['menu', null, []]);
  const free = gamepad('menu');
  free.press(0); // without a briefing, A in the menu starts the free flight
  assert.deepEqual([free.calls, free.sim.MIS.on], [['begin'], null]);
});

// G5, H7 (the same bug, in the browser's Gamepad API path of padPoll)
test('a gamepad that disconnects lets go of its stick, triggers and buttons, so the throttle stops moving', () => {
  for (const gone of ['slot emptied', 'connected false']) {
    const { sim, g, slots } = gamepad('fly');
    g.axes = [0.9, 0.9, 0.5, 0]; g.buttons[0].pressed = g.buttons[5].pressed = true; g.buttons[7].value = 1; // stick right and back, A, RB and RT held
    sim.S.thr = 0.2;
    for (let i = 0; i < 4; i++) sim.padFrame(0.1);
    assert.ok(Math.abs(sim.S.thr - 0.4) < 1e-9, `RT moves the throttle up, got ${sim.S.thr}`);
    if (gone === 'slot emptied') slots[0] = null; else g.connected = false; // the battery dies or Bluetooth drops
    for (let i = 0; i < 10; i++) sim.padFrame(0.1);
    const { lx, ly, rx, ry, lt, rt, down, hit } = sim.pad;
    assert.deepEqual({ lx, ly, rx, ry, lt, rt, down, hit }, { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, down: 0, hit: 0 }, gone);
    assert.ok(Math.abs(sim.S.thr - 0.4) < 1e-9, `${gone}: the throttle stays where it was, got ${sim.S.thr}`);
  }
});

// ------------------------------------------------------------------ H2: Android Back
// H2, the page's half: MainActivity.onBackPressed runs this script before it asks whether to leave the simulator
const BACK = 'window.__pause&&window.__pause()';
test('Android Back pauses the flight through window.__pause, and changes nothing outside a flight', () => {
  const $ = fakeDom(), win = {};
  const sim = loadWith(['pause'], between('STD', 'dz'), { ...dialogStubs($), window: win, pad: {} }); // the hooks for the Android app
  const back = () => new Function('window', BACK)(win);
  back();
  assert.equal(sim.state, 'pause', 'the flight stops while the question is shown');
  assert.ok(isOn($, 'dPause'), 'Nadaljuj let returns to the pause menu');
  $('dPause').classList.remove('on');
  for (const st of ['menu', 'map', 'crash']) {
    sim.state = st;
    back();
    assert.equal(sim.state, st);
    assert.ok(!isOn($, 'dPause'), `no pause menu in state ${st}`);
  }
});

// ------------------------------------------------------------------ the sources and licences, opened from the main menu
test('the sources open from the menu with the focus in the box, scroll with the keys, and P, Escape or the pad close them', () => {
  const handlers = line("$('mSrc').onclick") + line("$('srcOk').onclick");
  const ready = ($) => { const f = []; for (const id of ['srcBox', 'mSrc']) $(id).focus = () => f.push(id); return f; };
  {
    const $ = fakeDom(), on = {}, focus = ready($);
    loadWith([], between('expo', 'readKeys') + handlers, { ...dialogStubs($), state: 'menu', keys: new Set(), addEventListener: (type, f) => { on[type] = f; } });
    const key = (k) => { let kept = true; on.keydown({ key: k, target: null, preventDefault() { kept = false; } }); return kept; };
    assert.equal(key('ArrowDown'), false, 'outside the dialog the arrows are the game\'s');
    for (const k of ['Escape', 'p']) {
      $('srcBox').scrollTop = 300; focus.length = 0;
      $('mSrc').click();
      assert.ok(isOn($, 'dSrc')); assert.equal($('srcBox').scrollTop, 0, 'from the top');
      for (const a of ['ArrowDown', 'PageDown', ' ']) assert.equal(key(a), true, a + ' is left to the browser, which scrolls the box');
      key(k);
      assert.ok(!isOn($, 'dSrc'), k + ' closes the dialog');
      assert.deepEqual(focus, ['srcBox', 'mSrc']);
    }
  }
  for (const i of [0, 1, 9]) {   // A, B, Menu
    const { sim, $, calls, press } = gamepad('menu');
    $('srcOk').onclick = () => $('dSrc').classList.remove('on');
    $('dSrc').classList.add('on');
    press(i);
    assert.ok(!isOn($, 'dSrc'), 'button ' + i + ' closes the dialog');
    assert.deepEqual(calls, [], 'and starts no flight'); assert.equal(sim.state, 'menu');
  }
});

// ------------------------------------------------------------------ keys held down; the map and the briefing closed with the keys
test('a key held down switches once, and P, Escape or M close the map, P or Escape a mission\'s briefing', () => {
  const $ = fakeDom(), on = {}, did = [];
  const sim = loadWith(['pause', 'resume', 'openMap'], between('expo', 'readKeys') + line("$('mClose').onclick") + line("$('mbX').onclick"), {
    ...dialogStubs($), keys: new Set(), addEventListener: (type, f) => { on[type] = f; }, mapPrev: '', mapTarget: null, plan: {}, planUI() {}, requestAnimationFrame() {}, drawBig() {},
    view: 0, setView: (v) => { sim.view = v; did.push('view'); }, toggleGear: () => did.push('gear'), flapStep() {}, clamp: (v, a, b) => Math.min(b, Math.max(a, v)), cam: { dist: 10 }, AC: { cam: 10 },
  });
  let kept; const key = (k, repeat = false) => { kept = true; on.keydown({ key: k, repeat, target: null, preventDefault() { kept = false; } }); }, hold = (k) => { key(k); for (let i = 0; i < 16; i++) key(k, true); on.keyup({ key: k }); };
  hold('g'); assert.deepEqual(did, ['gear']); hold('c'); hold('V'); assert.deepEqual([did.length, sim.view], [3, 2]);
  hold('p'); assert.equal(sim.state, 'pause'); hold('Escape'); assert.equal(sim.state, 'fly');
  for (const k of ['m', 'Escape', 'p']) { hold('m'); assert.ok(sim.state === 'map' && isOn($, 'mapOv')); hold(k); assert.ok(sim.state === 'fly' && !isOn($, 'mapOv'), k + ' closes the map and nothing more'); }
  // what is meant to go on while the key is down still does, and the page does not scroll
  for (let i = 0; i < 5; i++) key('[', i > 0); assert.ok(sim.cam.dist < 6); key('ArrowDown', true); assert.equal(kept, false);
  sim.state = 'menu';
  for (const k of ['Escape', 'p']) { $('dMisB').classList.add('on'); key('m'); assert.ok(isOn($, 'dMisB')); hold(k); assert.ok(!isOn($, 'dMisB') && sim.state === 'menu', k); }
});

// ------------------------------------------------------------------ the plan drawn on the open map
// the plan editor with its buttons on a map where a pixel is 100 m; tap(km east) puts a point there
function planner(saved = []) {
  const $ = fakeDom(), { src } = index(), a = src.indexOf("$('mUndo').onclick"), b = src.indexOf('// fly it; the autopilot takes it'), go = src.indexOf("$('mGo').onclick"), goEnd = src.indexOf('// ----', go);
  assert.ok(a > 0 && b > a && go > 0 && goEnd > go && goEnd < a);
  for (const id of ['mGo', 'mPlan']) $(id).dataset = {};
  const writes = [], settings = { plan: saved };
  const sim = loadWith(['plan', 'planOn', 'planSave', 'planTap', 'planUI', 'planTotal', 'planRest', 'planCruise', 'planGo', 'planBegin', 'legFrom', 'openMap', 'fmtMin', 'fmt', 'misEnd'], "if (settings.plan.length) plan.pts = settings.plan.slice(); plan.a = plan.pts.length;" + src.slice(go, goEnd) + src.slice(a, b), {
    heading: () => 0, surface: () => ({ h: 0 }), jumpBehind() {}, placeStart: (st) => { sim.S.pos.x = st.x; sim.S.pos.z = st.z; },
    ...dialogStubs($), settings, saveSettings: () => writes.push(settings.plan.map((q) => q.n).join()), S: { pos: { x: 0, y: 2000, z: 0 }, vel: { x: 60, y: 0, z: 0 }, agl: 1500 }, AC: { vne: 80 }, MIS: { on: null },
    mapFit: { ox: 0, oy: 0, s: 1, dpr: 1 }, X0: 0, Z0: 0, MC: 100, RW: [], PADS: [], D: { places: [], peaks: [] }, toast() {}, drawBig() {}, apUI: () => { sim.cards++; }, cards: 0, requestAnimationFrame() {}, mapPrev: '', mapTarget: null, tgt: null, setTarget() {},
    ap: { on: true, mode: 'nav' }, apHold() {}, apSet() {}, planApMsg: () => '', LND: null, document: { body: { classList: { remove() {} } } }, wxOver: null, todOver: null, TOD: {}, curStart: null, selectPlane() {}, selectStart() {}, todUI() {},
  });
  const map = () => { sim.state = 'fly'; sim.openMap(); sim.plan.edit = true; sim.planUI(); }, tap = (km) => sim.planTap(km * 10, 100), flown = () => (sim.planOn() ? sim.plan.pts[sim.plan.a].x / 1000 : null);
  return { sim, $, map, tap, flown, writes, settings };
}

test('the last point of a plan replaced while flying to it: the plan goes on with the new one, not from the start', () => {
  for (const back of [1, 2]) {
    const { sim, $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); assert.equal(flown(), null, 'only drawn so far');
    sim.planGo(); sim.plan.a = 2; map();
    for (let i = 0; i < back; i++) $('mUndo').click(); assert.equal(flown(), null);
    const c = sim.cards; tap(90); assert.equal(flown(), 90); assert.equal(sim.plan.pts.length, 4 - back); assert.ok(sim.cards > c, 'its card comes back');
    tap(120); assert.equal(flown(), 90, 'the point after it is flown to after it'); sim.planGo(); assert.equal(flown(), 90);
  }
  // the new point is flown to from where the aircraft is, as a plan newly started would be: not back onto the line from the old start
  // (a plan of one point), and so its safe height is looked for along the way really flown
  const from = (sim, i) => { const A = sim.legFrom(i); return [A.x, A.z]; }, there = (sim, $, x, z) => { sim.state = 'fly'; sim.openMap(); sim.mapTarget = { x, z }; $('mGo').click(); };   // there: Leti tja
  {
    const { sim, $, map, tap, flown } = planner(); map(); tap(10); sim.planGo(); assert.deepEqual(from(sim), [0, 0]);
    Object.assign(sim.S.pos, { x: 8000, z: 500 }); map(); $('mUndo').click(); sim.plan.safe = [1]; tap(90);
    assert.equal(flown(), 90); assert.deepEqual(from(sim), [8000, 500]); assert.deepEqual(sim.plan.safe, [], 'the height of the leg is found anew');
    sim.planGo(); assert.deepEqual([flown(), from(sim)], [90, [8000, 500]], 'Leti po načrtu leaves the leg as it is');
    // moved elsewhere with Leti tja, the leg begins there, as the first leg of a plan does
    there(sim, $, 30000, -4000); assert.deepEqual([sim.state, flown(), from(sim)], ['fly', 90, [30000, -4000]]);
  }
  // nor back onto the line from the point before (a longer plan); the legs after it and a plan started anew are as ever
  {
    const { sim, $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); sim.planGo(); sim.plan.a = 2; assert.equal(from(sim)[0], 40000);
    Object.assign(sim.S.pos, { x: 55000, z: 3000 }); map(); $('mUndo').click(); tap(90); tap(120);
    assert.deepEqual([flown(), from(sim), from(sim, 3)], [90, [55000, 3000], [90000, 10000]]);
    there(sim, $, 60000, 9000); assert.deepEqual(from(sim), [60000, 9000], 'Leti tja');
    sim.plan.a = 3; assert.equal(from(sim)[0], 90000, 'the point passed');
    sim.plan.a = 4; Object.assign(sim.S.pos, { x: 0, z: 0 }); sim.planGo(); assert.deepEqual([flown(), from(sim), from(sim, 2)[0]], [10, [0, 0], 40000], 'started anew with Leti po načrtu');
    sim.plan.a = 2; map(); $('mUndo').click(); $('mUndo').click(); tap(90); assert.deepEqual(from(sim), [0, 0]); Object.assign(sim.S.pos, { x: 10000, z: 10000 }); sim.planBegin(); assert.deepEqual([flown(), from(sim, 2)[0]], [40, 40000], 'or by a new flight at its first point');
  }
  // a point further on taken back changes nothing about the leg being flown
  { const { sim, $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); sim.planGo(); sim.plan.a = 1; map(); $('mUndo').click(); assert.equal(flown(), 40); tap(90); assert.equal(flown(), 40); assert.equal(from(sim)[0], 10000); }
  // cleared, or left without a new point: a plan drawn after that starts at its first point
  { const { sim, $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); sim.planGo(); sim.plan.a = 2; map(); $('mUndo').click(); $('mClr').click(); for (const k of [20, 50, 80]) tap(k); assert.equal(flown(), null); sim.planGo(); assert.equal(flown(), 20); }
  { const { sim, $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); sim.planGo(); sim.plan.a = 2; map(); $('mUndo').click(); map(); tap(90); assert.equal(flown(), null); }
  // one that is not being flown is only drawn
  { const { $, map, tap, flown } = planner(); map(); for (const k of [10, 40, 70]) tap(k); $('mUndo').click(); tap(90); assert.equal(flown(), null); }
});

// The open map covers the toasts: 'je že zadnja točka načrta' and 'največ 30 točk' were never seen, the tap just did nothing
test('a tap the plan refuses says why in the map\'s own line, and the next change brings the usual line back', () => {
  const { sim, $, map, tap } = planner(), said = [], line = () => $('mapHint').textContent; sim.toast = (t) => said.push(t);
  map(); tap(10); const usual = line(); assert.match(usual, /Tapni naslednjo točko/);
  tap(10); assert.equal(sim.plan.pts.length, 1); assert.match(line(), /^Točka 1 je že zadnja točka načrta\.$/);
  tap(40); assert.equal(sim.plan.pts.length, 2); assert.match(line(), /Tapni naslednjo točko/);
  for (let k = 3; k <= 30; k++) tap(40 + k * 3); assert.equal(sim.plan.pts.length, 30); assert.match(line(), /Tapni naslednjo točko/);
  tap(200); assert.equal(sim.plan.pts.length, 30); assert.equal(line(), 'Načrt ima lahko največ 30 točk.');
  $('mUndo').click(); assert.equal(sim.plan.pts.length, 29); assert.match(line(), /Tapni naslednjo točko/);
  assert.deepEqual(said, [], 'nothing is said where the map hides it');
});

test('changing the plan of a mission leaves the player\'s own plan in the settings, which comes back after it', () => {
  const own = [{ x: 1000, z: 0, n: 'MOJ 1', k: 'pt' }, { x: 50000, z: 0, n: 'MOJ 2', k: 'pt' }];
  const { sim, $, map, tap, writes, settings } = planner(own), names = () => settings.plan.map((q) => q.n).join();
  sim.MIS.keep = { plane: 'c172', start: 'LJBL:32', pts: sim.plan.pts.slice() }; sim.MIS.on = { id: 'triglav' }; sim.plan.pts = [{ x: 20000, z: 0, n: 'Triglav' }]; sim.plan.a = 0;
  map(); sim.plan.safe = [1]; tap(90); assert.equal(sim.plan.pts.length, 2, 'the mission\'s plan can be changed'); assert.deepEqual(sim.plan.safe, [], 'and its heights are found anew');
  $('mUndo').click(); $('mClr').click(); assert.equal(sim.plan.pts.length, 0);
  assert.equal(names(), 'MOJ 1,MOJ 2', 'closed now, the app would start with this plan'); assert.deepEqual(writes, []);
  sim.misEnd(); assert.equal(sim.plan.pts.map((q) => q.n).join(), 'MOJ 1,MOJ 2'); assert.equal(names(), 'MOJ 1,MOJ 2');
  map(); tap(90); assert.equal(settings.plan.length, 3, 'and in a free flight every change is kept');
});
