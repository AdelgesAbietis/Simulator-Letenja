// The phone: the HUD's buttons under the second thumb, messages and warnings on a low screen, the start row of the menu, flying on
// after a crash, the tap that straightens the view, silence when the app is left, and the map after a finished mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { index, load, scanNames, source } from './harness.mjs';

// ------------------------------------------------------------------ helpers
// Like load(), but runs `code` (statements of index.html that are not declarations) in the same scope after the declarations
function loadWith(names, code, stubs) {
  const decls = names.map(source).join('\n'), sn = Object.keys(stubs);
  const access = (nm) => `get ${nm}() { return ${nm}; }, set ${nm}(v) { ${nm} = v; },`;
  const body = ['"use strict";', `let { ${sn.join(', ')} } = __stubs;`, decls, code, 'return {', ...[...scanNames(decls), ...sn].map(access), '};'];
  return new Function('__stubs', body.join('\n'))(stubs);
}
// the one line of the module script that starts with `start`
const line = (start) => {
  const ls = index().src.split('\n').map((s) => s.trim()).filter((s) => s.startsWith(start));
  assert.equal(ls.length, 1, `lines that start with ${start}`);
  return ls[0] + '\n';
};
const page = readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// an element with a place on the screen, listeners, classes and a click that counts
function el(id, cls = '', box = [0, 0, 0, 0]) {
  const on = new Map(), set = new Set(cls.split(' ').filter(Boolean));
  const o = {
    id, hidden: false, disabled: false, textContent: '', style: {}, dataset: {}, onclick: null, clicks: 0, parent: null,
    classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, v = !set.has(c)) => (v ? set.add(c) : set.delete(c), v) },
    addEventListener(t, f) { on.set(t, [...(on.get(t) || []), f]); },
    fire(t, e) { const ev = { type: t, target: o, preventDefault() {}, stopPropagation() {}, ...e }; for (const f of on.get(t) || []) f(ev); return ev; },
    getBoundingClientRect: () => ({ left: box[0], top: box[1], right: box[0] + box[2], bottom: box[1] + box[3], width: box[2], height: box[3] }),
    closest(sel) { for (let n = o; n; n = n.parent) if (sel.split(',').some((s) => (s[0] === '#' ? n.id === s.slice(1) : n.classList.contains(s.slice(1))))) return n; return null; },
    contains(n) { for (; n; n = n.parent) if (n === o) return true; return false; },
    click() { o.clicks++; if (o.onclick) o.onclick(); }, setPointerCapture() {}, focus() {},
  };
  return o;
}
// $(id) over such elements, made when first asked for
const dom = (known = []) => { const m = new Map(known.map((e) => [e.id, e])); return (id) => { if (!m.has(id)) m.set(id, el(id)); return m.get(id); }; };

// ------------------------------------------------------------------ 1: the second thumb
function hudTaps() {
  const hud = el('hud'), cam = el('bCam', 'b', [450, 60, 70, 44]), brake = el('bBrake', 'b', [320, 200, 96, 44]), mm = el('mm', '', [634, 10, 96, 96]), base = el('base', '', [26, 178, 136, 136]);
  const win = el('window'), $ = dom([hud, cam, brake, mm, base]);
  for (const e of [cam, brake, mm, base]) e.parent = hud;
  const sim = loadWith(['tap2', 'tapSecond', 'tapAgain'], line("for (const ev of ['pointerdown', 'pointerup', 'pointercancel']) $('hud')") + line("addEventListener('click', (e) => { if (tapAgain(e))"), { $, addEventListener: win.addEventListener });
  const ptr = (type, target, id, t, o = {}) => hud.fire(type, { target, pointerId: id, pointerType: 'touch', isPrimary: id === 1, timeStamp: t, clientX: target.getBoundingClientRect().left + 20, clientY: target.getBoundingClientRect().top + 20, ...o });
  // does a click the browser sends reach its button?
  const passes = (target, t, o = {}) => { let stop = false; const b = target.getBoundingClientRect(); win.fire('click', { target, isTrusted: true, timeStamp: t, clientX: b.left + 20, clientY: b.top + 20, stopPropagation() { stop = true; }, ...o }); return !stop; };
  return { sim, cam, brake, mm, base, ptr, passes };
}

test('a second finger presses the HUD buttons and the mini map while the first holds the stick', () => {
  const { sim, cam, mm, base, ptr } = hudTaps();
  ptr('pointerdown', base, 1, 0);
  for (const [b, id] of [[cam, 2], [mm, 3], [cam, 4]]) { ptr('pointerdown', b, id, id * 1000); assert.equal(b.clicks, b === cam && id === 4 ? 1 : 0, 'nothing on the way down'); ptr('pointerup', b, id, id * 1000 + 80); }
  assert.deepEqual([cam.clicks, mm.clicks, sim.tap2.at.size], [2, 1, 0]);
  // what lies inside a button belongs to it
  const inner = el('x', '', [450, 60, 70, 44]); inner.parent = cam;
  ptr('pointerdown', inner, 5, 9000); ptr('pointerup', inner, 5, 9050); assert.equal(cam.clicks, 3);
});

test('the first finger, a mouse, the brakes, a finger slid off and a cancelled one press nothing by themselves', () => {
  const { sim, cam, brake, base, ptr } = hudTaps();
  ptr('pointerdown', cam, 1, 0); ptr('pointerup', cam, 1, 50);
  ptr('pointerdown', cam, 7, 0, { pointerType: 'mouse' }); ptr('pointerup', cam, 7, 50, { pointerType: 'mouse' });
  ptr('pointerdown', brake, 2, 0); ptr('pointerup', brake, 2, 50);
  ptr('pointerdown', base, 3, 0); ptr('pointerup', base, 3, 50);
  for (const [x, y] of [[440, 80], [530, 80], [470, 50], [470, 110]]) { ptr('pointerdown', cam, 4, 0); ptr('pointerup', cam, 4, 50, { clientX: x, clientY: y }); }
  ptr('pointerdown', cam, 5, 0); ptr('pointercancel', cam, 5, 30); ptr('pointerup', cam, 5, 50);
  assert.deepEqual([cam.clicks, brake.clicks, base.clicks, sim.tap2.at.size], [0, 0, 0, 0]);
});

test('a browser that clicks for the second finger too does not press twice, and every other click goes through', () => {
  const { cam, mm, base, ptr, passes } = hudTaps(), dlg = el('pRe', '', [450, 60, 200, 48]);
  assert.ok(passes(cam, 10), 'a click before any second finger');
  ptr('pointerdown', base, 1, 900); ptr('pointerdown', cam, 2, 1000); ptr('pointerup', cam, 2, 1080);
  assert.equal(cam.clicks, 1);
  assert.ok(!passes(cam, 1090), 'its own click for the same tap');
  assert.ok(!passes(cam, 1090, { clientX: 515, clientY: 100 }), 'anywhere on the button');
  assert.ok(!passes(dlg, 1090), 'on the button of a dialog the press has opened under the finger');
  assert.ok(passes(mm, 1100), 'another button'); assert.ok(passes(cam, 1090, { isTrusted: false }), 'the click this code made');
  assert.ok(passes(cam, 1600), 'a later tap');
});

// ------------------------------------------------------------------ 2: messages and warnings on a low screen
// What the page's own style sheets say of the element that is matched by exactly these selectors, on a screen of w x h: the rules
// in their order, those in a media block only when it holds (a body class counts as more specific, so it is named last)
const sheet = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
function styleOf(sels, w, h) {
  const holds = (q) => q.split(' and ').every((c) => { const m = /\((max|min)-(width|height):(\d+)px\)/.exec(c); if (m) return m[1] === 'max' ? (m[2] === 'width' ? w : h) <= +m[3] : (m[2] === 'width' ? w : h) >= +m[3]; return /orientation:landscape/.test(c) ? w >= h : /max-aspect-ratio:4\/5/.test(c) ? w / h <= 0.8 : false; });
  const got = sels.map(() => ({})), rules = (css) => {
    for (let i = 0; i < css.length;) {
      const o = css.indexOf('{', i); if (o < 0) return;
      let d = 1, e = o + 1; for (; d; e++) d += css[e] === '{' ? 1 : css[e] === '}' ? -1 : 0;
      const head = css.slice(i, o).trim(), body = css.slice(o + 1, e - 1);
      if (head.startsWith('@media')) { if (holds(head.slice(6))) rules(body); } else if (head[0] !== '@') for (const s of head.split(',')) { const k = sels.indexOf(s.trim()); if (k >= 0) for (const x of body.split(';')) { const c = x.indexOf(':'); if (c > 0) got[k][x.slice(0, c).trim()] = x.slice(c + 1).trim(); } }
      i = e;
    }
  };
  rules(sheet); return Object.assign({}, ...got);
}
// a CSS length in pixels; rel: what a percentage is of
function px(v, st, w, h, rel) {
  let s = v; while (/var\(/.test(s)) s = s.replace(/var\((--\w+)\)/g, (_, n) => `(${st[n]})`);
  s = s.replace(/env\([^)]*\)/g, '0px').replace(/calc\(/g, '(').replace(/([\d.]+)(px|vw|vh|%)/g, (_, n, u) => `(${n}*${u === 'px' ? 1 : u === 'vw' ? w / 100 : u === 'vh' ? h / 100 : rel / 100})`);
  return new Function('min', 'max', 'clamp', `return ${s};`)(Math.min, Math.max, (a, b, c) => Math.max(a, Math.min(b, c)));
}

test('on a low screen a message stands between stick and lever, over the rudder and, on the ground, over the brakes', () => {
  for (const [w, h] of [[740, 340], [640, 360], [800, 360], [915, 412]]) for (const ground of [false, true]) {
    const at = (sels) => { const st = styleOf(sels, w, h); return (k, rel = w) => px(st[k], st, w, h, rel); }, what = `${w} x ${h}, ${ground ? 'on the ground' : 'in the air'}`;
    const t = at(ground ? ['#toast', 'body.onground #toast'] : ['#toast']), base = at(['#base']), thr = at(['#thr']), rud = at(['#rud']), brake = at(['#bBrake']), b = at(['.b']);
    assert.equal(styleOf(['#toast'], w, h).top, 'auto', what);
    const room = w - t('left') - t('right'), most = t('max-width');
    assert.ok(most <= room && most > 290, `${what}: ${most} wide in a gap of ${room}`);
    assert.ok(t('left') >= base('left') + base('width') && t('right') >= thr('right') + thr('width'), `${what}: over the stick or the lever`);
    assert.ok(t('bottom') >= rud('bottom') + rud('height') + 4, `${what}: over the rudder`);
    if (ground) assert.ok(t('bottom') >= brake('bottom') + b('height') + 4, `${what}: over the brakes`);
    // three lines of it stay under the middle of the picture in the air, where the aircraft and what lies ahead are
    const tall = 3 * 1.3 * t('font-size') + 18; if (!ground) assert.ok(h - t('bottom') - tall > h / 2, `${what}: up to ${Math.round(h - t('bottom') - tall)} of ${h}`);
    assert.ok(t('font-size') <= 15);
  }
  // the rudder's name no longer stands on the bar, where the message is
  assert.equal(styleOf(['#rud span'], 740, 340).top, '0'); assert.equal(styleOf(['#rud span'], 1280, 720).top, '-21px');
  // and a larger screen keeps its messages and warnings as they were
  const big = styleOf(['#toast'], 1280, 720); assert.deepEqual([big.top, big.left, big.bottom, big['font-size'] ?? big.font.slice(4, 8)], ['30%', '50%', undefined, '18px']);
  assert.equal(styleOf(['.w'], 1280, 720)['white-space'], 'nowrap');
});

test('on a low screen a warning wraps between the readout and the buttons', () => {
  // the readout ends at x 285 and the widest pair of buttons begins 296 px from the right edge (worked out from the letters' widths)
  for (const [w, h] of [[740, 340], [800, 360], [915, 412]]) {
    const s = styleOf(['.w'], w, h), at = styleOf(['#warn'], w, h), half = px(s['max-width'], s, w, h, w) / 2, mid = px(at.left, at, w, h, w);
    assert.equal(s['white-space'], 'normal'); assert.ok(mid - half >= 288 && mid + half <= w - 296 - 3, `${w}: ${mid - half} to ${mid + half}`);
  }
});

test('the message of the approach start is two sentences and still says what to do when too low', () => {
  for (const invert of [false, true]) {
    const toasts = [], none = { classList: { add() {}, remove() {} } };
    const sim = load(['begin'], { MIS: { on: null }, placeStart() {}, curStart: { kind: 'app' }, $: () => none, document: { body: none }, tiltEnable: async () => {}, tiltCal() {}, tilt: {}, isTouch: true, settings: { coached: true, invert }, sfx: { init() {} }, state: 'menu', last: 0, performance: { now: () => 0 }, setView() {}, view: 0, setThrUI() {}, setGearUI() {}, planBegin() {}, curCtry: 0, worldT: 0, AC: {}, S: {}, toast: (t) => toasts.push(t) });
    sim.begin();
    assert.equal(toasts.length, 1); assert.equal(toasts[0].split(/[.!?](?:\s|$)/).filter(Boolean).length, 2, toasts[0]);
    assert.match(toasts[0], invert ? /rahlo navzdol/ : /rahlo navzgor/); assert.match(toasts[0], /rdečih.*prenizko.*dodaj plin/); assert.ok(toasts[0].length < 130);
  }
});

// ------------------------------------------------------------------ 3: the start row of the menu
test('the row with the start button stays at the bottom of the menu card, a fifth of it at most on a low screen', () => {
  for (const [w, h] of [[740, 340], [390, 800], [1280, 720]]) {
    const r = styleOf(['.gorow'], w, h), card = styleOf(['.card'], w, h);
    assert.equal(r.position, 'sticky'); assert.equal(r.bottom, '-' + card.padding.split(' ')[2], 'down to the edge of the card, past its padding'); assert.match(r.background, /\.97\)/);
  }
  const go = styleOf(['.go'], 740, 340), pad = styleOf(['.gorow'], 740, 340).padding.split(' ').map(parseFloat);
  assert.ok(parseFloat(go.height) >= 44 && parseFloat(go.height) + pad[0] + pad[2] <= (340 - 24) * 0.22);
  const row = /<div class="gorow">(.*?)<\/div>/.exec(page)[1]; assert.match(row, /id="goWhat".*id="go".*id="mCtl"/);
});

test('the start row says what will start, whatever changes it', () => {
  const $ = dom(), none = { classList: { add() {}, remove() {}, toggle() {} } }, nop = () => {}, kids = (ks) => ({ children: ks.map((k) => ({ dataset: { k }, hidden: false, classList: { toggle() {} } })), addEventListener: el('').addEventListener });
  const PLANES = [{ id: 'c172', name: 'Cessna 172 Skyhawk', jet: false }, { id: 'virus', name: 'Pipistrel Virus SW 121', jet: false }, { id: 'a320', name: 'Airbus A320neo', jet: true }];
  const STARTS = [{ key: 'A', name: 'Lesce-Bled', jet: false }, { key: 'B', name: 'Portorož', jet: false }, { key: 'C', name: 'Potovalna višina', jet: true }];
  const wxEl = el('wxs'), rig = { root: {}, cockpit: {} };
  const sim = loadWith(['goUI', 'selectPlane', 'selectStart', 'toMenu', 'startOk', 'wxSet', 'todSet', 'WXK', 'WXN', 'TODK', 'TODN', 'clamp'], line("wxEl.addEventListener('click'"), {
    $, document: { body: none, querySelector: () => ({}) }, PLANES, STARTS, AC: null, RIGS: { c172: rig, virus: rig, a320: rig }, rig, planesEl: kids(['c172', 'virus', 'a320']), startsEl: kids(['A', 'B', 'C']), wxEl,
    sun: { shadow: { camera: { updateProjectionMatrix() {} } } }, settings: { wx: 'clear', tod: 'now' }, saveSettings: nop, curStart: null, sel: 'A', placeStart: nop, setView: nop, view: 0, setGearUI: nop, setFlapUI: nop, cam: {},
    state: 'menu', surface: () => ({ h: 0 }), S: { pos: {} }, WX: {}, WXP: {}, wxApply: nop, wxLive: nop, wxInfo: nop, TOD: {}, todUI: nop, apSet: nop, MIS: { on: null }, misEnd: nop,
  });
  const says = () => $('goWhat').textContent;
  sim.selectPlane('c172'); sim.selectStart('A'); assert.equal(says(), 'Cessna 172 Skyhawk · Lesce-Bled · Jasno · Zdaj');
  sim.selectStart('B'); assert.equal(says(), 'Cessna 172 Skyhawk · Portorož · Jasno · Zdaj');
  sim.todSet('dusk'); assert.equal(says(), 'Cessna 172 Skyhawk · Portorož · Jasno · Večer');
  wxEl.fire('click', { target: { closest: () => ({ dataset: { k: 'rain' } }) } }); assert.equal(says(), 'Cessna 172 Skyhawk · Portorož · Dež · Večer');
  sim.selectPlane('virus'); assert.equal(says(), 'Pipistrel Virus SW 121 · Portorož · Dež · Večer');
  sim.selectPlane('a320'); assert.equal(says(), 'Airbus A320neo · Potovalna višina · Dež · Večer', 'the start goes with the plane');
  // the weather changed in the pause is told when the menu is back
  sim.wxSet('fog'); sim.toMenu(); assert.equal(says(), 'Airbus A320neo · Potovalna višina · Megla · Večer');
});

// ------------------------------------------------------------------ 4: on from a crash
const E = 40000, deg = { degToRad: (d) => (d * Math.PI) / 180 };
const onFrom = (ground, AC = { vne: 84 }) => { const sim = load(['crashOn', 'clamp', 'sigAt'], { X0: -E, XM: E, Z0: -E, ZM: E, AC, THREE: { MathUtils: deg }, surface: (x, z) => ({ h: ground(x, z) }) }); return (...a) => sim.crashOn(...a); };
// the least height over the ground along the first minute of such a start, and whether it stays on the map
const ahead = (ground, st) => { let low = 1e9, in_ = true; for (let d = 0; d <= Math.max(4000, st.spd * 60); d += 50) { const x = st.x + Math.sin(deg.degToRad(st.hdg)) * d, z = st.z - Math.cos(deg.degToRad(st.hdg)) * d; low = Math.min(low, st.alt - ground(x, z)); if (Math.max(Math.abs(x), Math.abs(z)) > E - 1200) in_ = false; } return { low, in_ }; };

test('after a crash the flight goes on over the same place, straight on over flat land and away from a wall', () => {
  const flat = () => 300, st = onFrom(flat)(1000, -2000, 77);
  assert.deepEqual([st.kind, st.x, st.z, st.alt, st.hdg, st.thr], ['air', 1000, -2000, 800, 77, null]);
  // a slope that falls a little to the side is no reason to turn, the edge of a high plain is: out over the low land beside it
  assert.equal(onFrom((x) => 300 - x * 0.01)(0, 0, 0).hdg, 0);
  const edge = (x) => (x < 500 ? 1000 : 200), o = onFrom(edge)(0, 0, 0); assert.ok(o.hdg > 10 && o.hdg < 100, `heading ${o.hdg}`);
  // and so is a narrow ridge across the way, however little of it there is: round its end
  const ridge = (x, z) => (Math.abs(x) < 2500 && z < -2900 && z > -3150 ? 300 : 0), n = onFrom(ridge)(0, 0, 0); assert.ok(Math.abs(n.hdg - 45) < 1 && n.alt === 500, `heading ${n.hdg}`);
  // into a mountain side that goes on rising to the north (-z), flat behind: back out, whatever little it turns to there
  const wall = (x, z) => 300 + Math.max(0, Math.min(1500, -z * 0.5)), b = onFrom(wall)(0, -100, 0);
  assert.ok(Math.cos(deg.degToRad(b.hdg)) < 0.1, `heading ${b.hdg}`); assert.ok(b.alt <= 900 && ahead(wall, b).low > 245);
  // down a valley 1.6 km wide between walls 1200 m high, hit while crossing it: along it, either way
  const valley = (x) => 400 + Math.max(0, Math.min(1200, (Math.abs(x) - 800) * 1.5)), v = onFrom(valley)(0, 0, 80);
  assert.ok(Math.abs(Math.sin(deg.degToRad(v.hdg))) < 0.4, `heading ${v.hdg}`); assert.ok(ahead(valley, v).low >= 200, 'clear of the walls: ' + ahead(valley, v).low);
  // at the bottom of a bowl there is no low way out: it starts high enough to get over
  const bowl = (x, z) => 200 + Math.min(1800, Math.hypot(x, z)), w = onFrom(bowl)(0, 0, 10);
  assert.ok(w.alt >= 2200 && ahead(bowl, w).low > 245, `${w.alt} m`);
});

test('after a crash at the edge of the map the flight goes on inwards, in every aircraft at a speed it can fly', () => {
  // (placeStart lifts a speed under 1.6 stall speeds to that)
  const flat = () => 0, names = Object.fromEntries(['buildCessna', 'buildGlider', 'buildPC9', 'buildAirliner', 'buildTyphoon', 'buildGripen', 'buildBlackHawk'].map((n) => [n, () => {}]));
  const { PLANES, G } = load(['PLANES', 'G'], names); assert.equal(PLANES.length, 9);
  { const { src, main } = index(), d = main.byName.get('PLANES'); new Function('PLANES', 'G', src.slice(d.to, main.decls.find((x) => x.from >= d.to).from))(PLANES, G); }   // the stall speeds
  for (const p of PLANES) if (p.heli) p.vs = 18;
  for (const AC of PLANES) for (const [x, z, h] of [[E, 0, 90], [-E - 50, E, 200], [0, -E + 1000, 10], [E - 2000, E - 2000, 135]]) {
    const st = onFrom(flat, AC)(x, z, h), what = `${AC.id} from ${x}, ${z}`;
    assert.ok(Math.abs(st.x) <= E - 1300 && Math.abs(st.z) <= E - 1300 && ahead(flat, st).in_, `${what}: heading ${st.hdg}`);
    assert.ok(st.hdg >= 0 && st.hdg < 360 && st.alt >= 500);
    assert.ok(st.spd > AC.vs * 1.2 && st.spd < AC.vne * 0.85, `${what}: ${st.spd} m/s`);
  }
});

test("'Nadaljuj od tod' puts the aircraft into the air, with the plan going on from there, and is not offered in a mission still to be flown", () => {
  const $ = dom(), log = [], S = { pos: { x: 10, z: 20 } }, plan = { a: 0, re: -1, sx: 0, sz: 0, safe: [1] };
  const sim = loadWith(['crash', 'flyOn'], line("$('cOn').onclick"), {
    $, S, MIS: { on: null, done: false }, setThrUI() {}, spawnBoom() {}, rig: { root: {} }, sfx: { boom() {} }, state: 'fly', setTimeout: (f) => f(), last: 0, performance: { now: () => 5 }, view: 1, heading: () => 42,
    apSet: (on) => log.push('ap ' + on), crashOn: (...a) => a, placeStart: (a) => { log.push(a); S.pos = { x: 11, z: 21 }; S.crashed = false; }, setView: (v) => log.push('view ' + v), toast: (t) => log.push(t), plan, planOn: () => true,
  });
  sim.crash('Zadel si teren.'); assert.ok($('dCrash').classList.contains('on') && !$('cOn').hidden && sim.state === 'crash');
  $('cOn').click();
  assert.deepEqual(log, ['ap false', [10, 20, 42], 'view 1', 'Letiš naprej od kraja nesreče.']);
  assert.deepEqual([sim.state, sim.last, $('dCrash').classList.contains('on'), plan.sx, plan.sz, plan.safe], ['fly', 5, false, 11, 21, []]);
  // a later leg of the plan begins at the point before it, as before
  plan.a = 2; plan.safe = [1]; sim.crash('x'); $('cOn').click(); assert.deepEqual(plan.safe, [1]);
  // in a mission: hidden and refused; after it, flying on, offered again
  sim.MIS = { on: {}, done: false }; log.length = 0; sim.crash('x'); assert.equal($('cOn').hidden, true); $('cOn').click(); assert.deepEqual([log, sim.state], [[], 'crash']);
  S.crashed = false; sim.MIS.done = true; sim.crash('x'); assert.equal($('cOn').hidden, false); $('cOn').click(); assert.equal(sim.state, 'fly');
  // and only out of a crash
  log.length = 0; sim.flyOn(); assert.deepEqual(log, []);
});

// ------------------------------------------------------------------ 5: looking around
function picture(view) {
  const canvas = el('c'), { src } = index(), a = src.indexOf('const ptrs = new Map()'), b = src.indexOf("canvas.addEventListener('wheel'");
  assert.ok(a > 0 && b > a);
  const sim = loadWith(['clamp', 'wrapPi'], src.slice(a, b).replace(/^.*document\.body\.classList\.add\('touch'\).*$/m, ''), { canvas, state: 'fly', view, AC: { cam: 17 }, cam: { yaw: 0, pitch: 0.1, cyaw: 0, cpitch: 0, dist: 17 } });
  const at = (type, id, x, y, t) => canvas.fire(type, { pointerId: id, clientX: x, clientY: y, timeStamp: t });
  return { sim, cam: sim.cam, down: (...a) => at('pointerdown', ...a), move: (...a) => at('pointermove', ...a), up: (...a) => at('pointerup', ...a), cancel: (...a) => at('pointercancel', ...a), dbl: () => canvas.fire('dblclick', {}) };
}
const tap = (p, t = 5000, id = 2) => { p.down(id, 400, 100, t); p.move(id, 403, 102, t + 40); p.up(id, 403, 102, t + 120); };

test('a short tap on the picture straightens a view that was turned, outside and in the cabin', () => {
  for (const view of [0, 1]) for (const [dx, dy] of [[100, 0], [-100, 0], [0, 60]]) {
    const p = picture(view), { cam } = p, turned = () => (view ? [cam.cyaw, cam.cpitch] : [cam.yaw, cam.pitch - 0.1]);
    p.down(1, 300, 100, 0); p.move(1, 300 + dx, 100 + dy, 90); p.up(1, 300 + dx, 100 + dy, 120);
    assert.ok(Math.hypot(...turned()) > 0.3, 'a drag, a quick one too, leaves the view turned');
    cam.dist = 30; tap(p); assert.deepEqual([...turned(), cam.dist], [0, 0, 30], 'straight again, as far away as it was');
  }
});

test('a tap leaves a view turned by little as it is, and neither a hold, two fingers nor a cancelled touch straightens it', () => {
  const p = picture(0), { cam } = p, is = (y, what) => assert.ok(Math.abs(cam.yaw - y) < 0.05, `${what}: ${cam.yaw}`);
  cam.yaw = 0.12; tap(p); is(0.12, 'seven degrees'); cam.yaw = 2 * Math.PI + 0.1; tap(p); is(2 * Math.PI + 0.1, 'a whole turn and six degrees');
  cam.yaw = 1; p.down(2, 400, 100, 0); p.up(2, 400, 100, 400); is(1, 'a hold');
  p.down(2, 400, 100, 0); p.cancel(2, 400, 100, 50); is(1, 'cancelled');
  p.down(2, 400, 100, 0); p.down(3, 500, 100, 10); p.up(2, 400, 100, 90); p.up(3, 500, 100, 95); is(1, 'two fingers');
  p.down(2, 400, 100, 0); p.move(2, 420, 100, 20); p.move(2, 400, 100, 60); p.up(2, 400, 100, 90); is(1, 'a drag there and back');
  p.down(2, 400, 100, 0); p.sim.state = 'pause'; p.up(2, 400, 100, 90); is(1, 'paused meanwhile'); p.sim.state = 'fly';
  tap(p); is(0, 'a tap');
});

test('a drag in the view along the way and a pinch in the cabin leave the outside camera alone', () => {
  const p = picture(2), was = { ...p.cam };
  p.down(1, 300, 100, 0); p.move(1, 500, 160, 90); p.up(1, 500, 160, 300); tap(p); assert.deepEqual({ ...p.cam }, was);
  for (const view of [0, 1, 2]) { const q = picture(view); q.down(1, 300, 100, 0); q.down(2, 400, 100, 10); q.move(2, 500, 100, 50); assert.equal(q.cam.dist, view === 0 ? 8.5 : 17, `view ${view}`); assert.equal(q.cam.cyaw, 0); }
});

// ------------------------------------------------------------------ 6: the app is left
test('the sound stops when the app is left and goes on when it is back, and a flight is paused first', () => {
  const log = [], document = el('document'), ctx = (ok) => ({ suspend: () => (log.push('suspend'), ok ? Promise.resolve() : Promise.reject(new Error('no'))), resume: () => (log.push('resume'), ok ? Promise.resolve() : Promise.reject(new Error('no'))) });
  const sim = loadWith(['sfx'], line("document.addEventListener('visibilitychange'"), { document, pause: () => log.push('pause') });
  const turn = (hidden) => { document.hidden = hidden; document.fire('visibilitychange', {}); return log.splice(0); };
  assert.deepEqual([turn(true), turn(false)], [['pause'], []], 'no sound yet: nothing to stop');
  for (const ok of [true, false]) { sim.sfx.ctx = ctx(ok); assert.deepEqual([turn(true), turn(false)], [['pause', 'suspend'], ['resume']]); }   // a refusal is no error either
});

// ------------------------------------------------------------------ 7: after a finished mission
test("'Leti tja' and 'Za njim' refuse while a mission runs and work again once it is over and the flight goes on", () => {
  const { src } = index(), a = src.indexOf("$('mGo').onclick"), go = src.slice(a, src.indexOf('// ----', a));
  for (const [MIS, moves] of [[{ on: null, done: false }, true], [{ on: {}, done: false }, false], [{ on: {}, done: true }, true]]) {
    const $ = dom(), placed = [], toasts = [], t = { name: 'X', x: 0, z: 0, ex: 0, ez: 0, y: 2000, ey: 0, hd: 0, sp: 100, size: 30, ground: false }, what = JSON.stringify(MIS);
    const sim = loadWith(['jumpBehind', 'clamp', 'sigAt'], go, {
      $, MIS, mapTarget: { x: 5, z: 6 }, heading: () => 0, surface: () => ({ h: 0 }), apSet() {}, placeStart: (s) => placed.push(s), planOn: () => false, plan: {}, S: { pos: {}, vel: { length: () => 0 } }, state: 'map', last: 0, performance: { now: () => 0 }, toast: (m) => toasts.push(m),
      tgt: 'x', LIVE: new Map([['x', t]]), X0: -1e5, XM: 1e5, Z0: -1e5, ZM: 1e5, AC: { vne: 84, vs: 25 }, wxWindAt: () => ({ x: 0, z: 0 }), turb: {}, THREE: { MathUtils: { radToDeg: (r) => r * 57.3 } }, myTrail: { trail: [] }, setTarget() {}, sosAt: () => 340, shownAir: (v) => v, fmt: String, ap: {},
    });
    $('mGo').click(); assert.equal(placed.length, moves ? 1 : 0, 'the map, ' + what); assert.equal(/Med nalogo/.test($('mapHint').textContent), !moves);
    sim.state = 'fly'; toasts.length = 0; sim.jumpBehind(); assert.equal(placed.length, moves ? 2 : 0, 'Za njim, ' + what); assert.equal(toasts.some((m) => /Med nalogo/.test(m)), !moves);
  }
});
