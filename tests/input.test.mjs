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
