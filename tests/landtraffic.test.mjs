// The landing score (touch-and-go, bounce) and the live traffic: stale aircraft, aircraft on the ground, the
// distance to a followed aircraft, how often the services are asked and how the aircraft fly on between two answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, three } from './harness.mjs';

// ------------------------------------------------------------------ the landing score
// A runway along +x with the threshold of 09 at x = 0, and the landing code driven as the game drives it: touchdown() calls
// ldTouch, groundStep() ldLift on leaving the ground, step() contact() in the air and landedOk() ldStop. The aircraft touches
// down 300 m past the threshold on the centre line.
const RWY = { name: 'Test', icao: 'TEST', ax: 0, az: 0, bx: 2000, bz: 0, ux: 1, uz: 0, len: 2000, w: 30, ends: [{ id: '09' }, { id: '27' }] };
function landing() {
  const toasts = [];
  const sim = load(['LND', 'ldTouch', 'ldLift', 'ldStop', 'ldScore', 'ldLine', 'ldWhere', 'ldFor', 'rwNear', 'grade', 'nTock', 'fmt', 'clamp', 'wrapPi', 'contact', 'gearH', 'PTW'], {
    turb: { t: 100 }, S: { pos: { x: 300, y: 1.2, z: 0 }, vel: { x: 30, y: 0, z: 0 }, ground: true },
    AC: { id: 'c172', tdVs: 4.2, gear: 1.2, pts: [] }, RW: [RWY], MIS: { on: null }, REC: { L: {}, M: {} }, recSave: () => {}, misLand: () => {},
    basis: () => {}, _f: { x: 1, y: 0, z: 0 }, _u: { x: 0, y: 1, z: 0 }, _r: { x: 0, y: 0, z: 1 }, surface: () => ({ h: 0 }),
    crash: (why) => assert.fail(why), touchdown: () => assert.fail('touchdown() while flying above the ground'), toast: (m) => toasts.push(m),
  });
  const S = sim.S;
  return {
    sim, toasts,
    // touchdown(): on the runway at a sink rate in m/s
    touch: (vs) => { S.ground = true; S.pos.y = 1.2; sim.ldTouch(RWY, -vs); },
    // groundStep(): rolling on for some seconds, then leaving the ground
    roll: (sec) => { sim.turb.t += sec; S.pos.x += 30 * sec; },
    lift: () => { sim.ldLift(); S.ground = false; },
    // step() in the air, 120 times a second: the aircraft flies on, climbing, and contact() checks for the ground
    fly: (sec) => { for (let i = 0; i < Math.round(sec * 120); i++) { sim.turb.t += 1 / 120; S.pos.x += 30 / 120; S.pos.y += 2 / 120; sim.contact(); } },
    // landedOk(): the aircraft has stopped
    stop: () => sim.ldStop(RWY),
  };
}
const lines = (toasts) => toasts.map((m) => m.split('\n'));

// G2: a lift-off less than 4 s after the touchdown may be a bounce, so ldLift() only noted it, and only a touchdown within 4 s
// came back to it: a quick touch-and-go (under 4 s on the runway) was never scored, although the README promises a score
test('a quick touch-and-go is scored once the aircraft has stayed in the air for 4 s', () => {
  const { sim, toasts, touch, roll, lift, fly } = landing();
  touch(1.2); roll(2.5); lift();
  fly(3.9);
  assert.equal(sim.LND.done, false, 'within 4 s of the lift-off it may still be a bounce');
  assert.deepEqual(toasts, []);
  fly(0.2);
  assert.equal(sim.LND.done, true, '4 s after the lift-off the touch-and-go is still not scored');
  assert.equal(typeof sim.LND.sc, 'number');
  const [[head, line]] = lines(toasts);
  assert.match(head, /^Dotik in vzlet na letališču Test: \d+ točk/);
  assert.match(line, /^spuščanje 1,2 m\/s/);
});

// G2: by the same 4 s rule a bounce that stays up longer is a touch-and-go and the next touchdown a new landing, but the hard
// first touchdown vanished without a score and only the soft second one was scored
test('a bounce that stays in the air over 4 s still scores its hard first touchdown', () => {
  const { toasts, touch, roll, lift, fly, stop } = landing();
  touch(3.6); roll(1); lift();
  fly(4.5);
  touch(0.6); roll(20); stop();
  const t = lines(toasts);
  assert.equal(t.length, 2, `toasts: ${JSON.stringify(toasts)}`);
  assert.match(t[0][0], /^Dotik in vzlet na letališču Test: \d+ točk/);
  assert.match(t[0][1], /^spuščanje 3,6 m\/s/);
  assert.match(t[1][0], /^Pristanek na letališču Test: \d+ točk/);
  assert.match(t[1][1], /^spuščanje 0,6 m\/s/);
});

// G2: and back on the ground within 4 s it is still a bounce of the same landing, scored once with the bounce and the harder sink rate
test('a touchdown within 4 s of the lift-off is still a bounce of the same landing', () => {
  const { sim, toasts, touch, roll, lift, fly, stop } = landing();
  touch(3.6); roll(1); lift();
  fly(2);
  touch(0.6); roll(20); stop();
  assert.equal(sim.LND.bounce, 1);
  const t = lines(toasts);
  assert.equal(t.length, 1, `toasts: ${JSON.stringify(toasts)}`);
  assert.match(t[0][0], /^Pristanek na letališču Test: \d+ točk/);
  assert.match(t[0][1], /^spuščanje 3,6 m\/s .*1× odskok/);
});

// ------------------------------------------------------------------ live traffic
// The live-traffic code (trPoll, trIngest, trRemove, updateTraffic) with a fake clock and a fake feed holding one A320 at
// 10,000 ft, climbing and turning; run() draws frames of real time and lets a poll in flight finish after each.
async function traffic() {
  const THREE = await three();
  const toasts = [], feed = { online: true, status: 200, retry: null, asked: 0, ac: [{ hex: 'abc123', flight: 'TEST1', t: 'A320', lat: 46.2, lon: 14.6, alt_baro: 10000, gs: 250, track: 90, baro_rate: 2000, track_rate: 2 }] };
  let clock = 1000;
  const sim = load(['LIVE', 'trNext', 'TR_GAP', 'trPoll', 'trIngest', 'trRemove', 'updateTraffic', 'FAM', '_tq', 'wrapDeg', 'clamp'], {
    THREE, performance: { now: () => clock }, document: { hidden: false }, console: { ...console, warn: () => {} },
    fetch: async () => { feed.asked++; if (!feed.online) throw new TypeError('Failed to fetch'); return { ok: feed.status === 200, status: feed.status, headers: { get: () => feed.retry }, json: async () => ({ ac: feed.ac }) }; },
    toLL: () => [46.1, 14.8], geo: (la, lo) => [(lo - 14.8) * 77300, -(la - 46.1) * 111200], convLL: () => 0, X0: -200000, XM: 200000, Z0: -200000, ZM: 200000,
    famFor: () => ['narrow', 37.6], livFor: () => ({ key: 'x' }), trGeo: () => new THREE.BufferGeometry(), trMat: new THREE.MeshBasicMaterial(),
    scene: new THREE.Scene(), labels: [], sizeLabels: () => {}, addLabel: () => Object.assign(new THREE.Object3D(), { material: { map: { dispose() {} }, dispose() {} } }),
    setTarget: (id) => { sim.tgt = id; }, toast: (m) => toasts.push(m),
    S: { pos: new THREE.Vector3(0, 1000, 0), vel: new THREE.Vector3() }, AC: {}, state: 'fly', settings: { traffic: true },
    myTrail: {}, trailFeed: () => {}, drawTrails: () => {}, tgtMarker: () => {}, camera: { position: new THREE.Vector3(0, 1000, 0) }, surface: () => ({ h: 300 }),
  });
  const run = async (sec, dt = 0.25) => { for (let i = 0; i < sec / dt; i++) { clock += dt * 1000; sim.updateTraffic(dt); await new Promise((r) => setImmediate(r)); } };
  return { sim, feed, toasts, run, now: () => clock, pause: (sec) => { clock += sec * 1000; } };
}

// G3: only trIngest dropped aircraft, after a poll that worked; while the feed was unreachable every poll failed and the
// aircraft heard of last flew on, turning and climbing, drawn on the view and the maps and still followed, for as long as it lasted
test('live aircraft are dropped when the traffic feed stays unreachable', async () => {
  const { sim, feed, toasts, run, now } = await traffic();
  await run(1);
  const a = sim.LIVE.get('abc123');
  assert.ok(a && sim.scene.children.includes(a.obj), 'the first poll brings the aircraft');
  sim.tgt = 'abc123';
  feed.online = false;
  await run(10);
  assert.ok(sim.LIVE.has('abc123'), 'a short outage keeps it');
  await run(110);
  assert.equal(sim.LIVE.size, 0, `still flying ${Math.round((now() - a.seen) / 1000)} s after its last data, at ${Math.round(a.y)} m`);
  assert.ok(!sim.scene.children.includes(a.obj), 'still drawn');
  assert.equal(sim.tgt, null, 'still followed');
  assert.ok(toasts.includes('TEST1 je ušel iz dosega podatkov.'));
});

// G3: but not dropped only because no frame ran for a while (the app in the background): the poll that starts at once brings
// news of them, and the aircraft being followed stays followed
test('after a long pause an aircraft the feed still reports keeps its place and stays followed', async () => {
  const { sim, toasts, run, pause } = await traffic();
  await run(1);
  const a = sim.LIVE.get('abc123');
  sim.tgt = 'abc123';
  pause(300);
  await run(1);
  assert.equal(sim.LIVE.get('abc123'), a);
  assert.equal(sim.tgt, 'abc123');
  assert.deepEqual(toasts.filter((m) => /ušel/.test(m)), []);
});

// G6: a model far away is drawn larger so that it stays visible (by up to 4 times beyond 5 km), but on the ground it was
// lifted only by the gear height of its real size, so its wheels sank into the terrain (by 11 m for an A320 20 km away)
test('an aircraft on the ground stands on its wheels however far away it is drawn', async () => {
  const THREE = await three();
  // the real model with its gear down, and updateTraffic with the terrain at 300 m and the camera at 1000 m
  const sim = load(['updateTraffic', 'trGeo', 'trMat', 'FAM', '_tq', 'clamp', 'planeParts', 'heliParts', 'mergeParts', 'tubeGeo', 'sampleSt', 'prof', 'WIN', 'panel', 'hexa', 'P', 'geoAt', 'nacGeo', 'finSlab'], {
    THREE, LIVE: new Map(), performance: { now: () => 1000 }, document: { hidden: false }, trBusy: true, trNext: 0, trOk: true, trT: 0, trGone: 0, TR_W: 0.4, settings: { traffic: true }, state: 'fly',
    S: { pos: new THREE.Vector3(0, 1000, 0), vel: new THREE.Vector3() }, AC: {}, myTrail: {}, trailFeed: () => {}, drawTrails: () => {}, tgtMarker: () => {},
    camera: { position: new THREE.Vector3(0, 1000, 0) }, surface: () => ({ h: 300 }),
  });
  const lv = { key: 'x', top: 0xf6f7f9, bot: 0xf6f7f9, tail: 0x0c2d6b, acc: 0xf2c12e, eng: 0xd5d9de };
  for (const km of [2, 10, 20]) {
    const obj = new THREE.Mesh(sim.trGeo('narrow', lv, true), sim.trMat);
    sim.LIVE.clear();
    sim.LIVE.set('abc123', { obj, lab: new THREE.Object3D(), fam: 'narrow', size: 37.6, x: km * 1000, z: 0, y: 0, ground: true, ex: 0, ey: 0, ez: 0, vx: 0, vy: 0, vz: 0, yd: 0, fl: 0, hdg: 0, hd: 0, trate: 0, bank: 0, pitch: 0, sp: 0, vs: 0, trail: [], seen: 1000, ct: false });
    sim.updateTraffic(0.05);
    const wheels = new THREE.Box3().setFromObject(obj).min.y;
    assert.ok(Math.abs(wheels - 300) < 0.2, `${km} km away, drawn ${Math.round(obj.scale.x)} m long: the wheels at ${wheels.toFixed(2)} m, the ground at 300 m`);
  }
});

// ------------------------------------------------------------------ following another aircraft
// G8: tgtDist took 0 (sea level) as the height of a target on the ground, while the model stands on the terrain and the card
// itself compares heights with the terrain: 500 m from an aircraft that has landed at a field 680 m high, it said 0,8 km
test('the distance to a followed aircraft on the ground is measured to it on its airfield', () => {
  const els = {}, $ = (id) => (els[id] ??= { textContent: '', hidden: false });
  const t = { name: 'TEST1', type: 'A320', x: 500, z: 0, ex: 0, ez: 0, y: 0, ey: 0, ground: true, sp: 0 };
  // the field (680 m) starts 250 m east; the player flies over the valley (200 m) at the field's height, 500 m away
  const sim = load(['tgtCard', 'tgtDist', 'fmt'], {
    tgt: 'abc123', LIVE: new Map([['abc123', t]]), $, planOn: () => false, ap: { on: false },
    S: { pos: { x: 0, y: 681.2, z: 0 } }, AC: { gear: 1.2 }, surface: (x) => ({ h: x > 250 ? 680 : 200 }),
  });
  sim.tgtCard();
  assert.equal(els.tgInfo.textContent, '0,5 km · enaka višina');
  assert.ok(Math.abs(sim.tgtDist(t) - 500) < 1, `tgtDist ${sim.tgtDist(t).toFixed(0)} m`);
});

// ------------------------------------------------------------------ a polite client of the live traffic
// adsb.lol gives 500 answers a day to an address; asked every 4 s, as up to 2.11, the day was used up after 33 minutes of play
test('the live traffic is asked about every 15 s, four times less in a pause, and at once when the flight goes on', async () => {
  const { sim, feed, run } = await traffic();
  await run(600);
  assert.ok(feed.asked >= 39 && feed.asked <= 41, `${feed.asked} questions in 10 minutes`);
  await run(1); sim.state = 'pause'; feed.asked = 0;
  await run(600);
  assert.ok(feed.asked >= 9 && feed.asked <= 11, `${feed.asked} questions in a pause of 10 minutes`);
  await run(30); feed.asked = 0; sim.state = 'fly'; await run(0.5);
  assert.equal(feed.asked, 1);
  assert.equal(sim.LIVE.size, 1, 'the aircraft stays all the while');
});

// While no service may be asked the app answers 503 with the seconds to wait: the page keeps to them (10 minutes at most, the
// app answers without the network), says so once and lets the aircraft go after 30 s without news
test('while no service may be asked the page asks rarely, says so once and drops the aircraft', async () => {
  const { sim, feed, toasts, run } = await traffic();
  await run(1); toasts.length = 0; feed.asked = 0;
  feed.status = 503; feed.retry = '86400';
  await run(20);
  assert.equal(sim.LIVE.size, 1, 'gone 20 s after the last news of it');
  await run(20);
  assert.equal(sim.LIVE.size, 0, 'still there 40 s after the last news of it');
  await run(3600);
  assert.ok(feed.asked <= 7, `${feed.asked} questions in an hour`);
  assert.deepEqual(toasts, ['Promet v živo trenutno ni na voljo.']);
  // the service is back: the aircraft are too, with a word about it; a second outage goes without one
  feed.status = 200; await run(600);
  assert.equal(sim.LIVE.size, 1);
  assert.match(toasts[1], /^Promet v živo: 1 letalo/);
  feed.status = 503; feed.retry = null; await run(300);
  assert.equal(toasts.length, 2, toasts.join(' | '));
});

// The aircraft drawn for a true track, with an answer every gap seconds; o: per frame the greatest change of the drawn speed
// (m/s), the greatest speed, error (m) and angle between the nose and the way it goes (degrees)
async function follow(gap, sp, legs, { fps = 30, air = () => true, y0 = 3000 } = {}) {
  const { sim, now, pause } = await traffic(), path = [], st = 0.02, o = { step: 0, top: 0, err: 0, slip: 0, y: [] };
  let x = 0, y = y0, z = 0, h = 0;
  for (const [sec, r, vs] of legs) for (let t = 0; t < sec - 1e-9; t += st) { path.push([x, y, z, h, vs, r]); h += (r * Math.PI / 180) * st; x += Math.sin(h) * sp * st; z -= Math.cos(h) * sp * st; y += vs * st; }
  sim.trBusy = true;   // no questions of its own: the answers are given here
  let next = 0, p = null, v = null;
  for (let T = 0; T < path.length * st - 1; T += 1 / fps) {
    const [x, y, z, h, vs, r] = path[Math.round(T / st)];
    if (T >= next) { next += gap; sim.trIngest([{ hex: 'a', t: 'A320', lat: 46.1 - z / 111200, lon: 14.8 + x / 77300, alt_baro: air(T) ? y / 0.3048 : 'ground', gs: sp / 0.5144, track: (((h * 180) / Math.PI) % 360 + 360) % 360, baro_rate: vs / 0.00508, track_rate: r }]); }
    pause(1 / fps); sim.updateTraffic(Math.min(1 / fps, 0.05));   // the frame's step is capped, as in frame()
    const q = sim.LIVE.get('a').obj, c = q.position.clone(), u = path[Math.min(path.length - 1, Math.round((T + 1 / fps) / st))];
    if (p) {
      const w = c.clone().sub(p).multiplyScalar(fps);
      if (v) o.step = Math.max(o.step, w.distanceTo(v));
      const nose = w.clone().set(0, 0, -1).applyQuaternion(q.quaternion); nose.y = 0;
      o.top = Math.max(o.top, Math.hypot(w.x, w.z)); o.slip = Math.max(o.slip, (nose.angleTo(w.clone().setY(0)) * 180) / Math.PI); v = w;
    }
    o.err = Math.max(o.err, Math.hypot(c.x - u[0], c.z - u[2])); o.y.push(c.y); p = c;
  }
  return o;
}

// The answer moved the aircraft onto its new place within 2 s or so: with 4 s between two answers that was some metres, with 15 s
// after the end of a turn hundreds, and the aircraft darted sideways at 80 to 240 m/s
test('between two answers 15 to 20 s apart the aircraft fly on and come round to the next one without a jump', async () => {
  const cruise = [[40, 0, 0], [24, 1.25, 0], [80, 0, 0]], appr = [[22, 0, -6], [30, 3, -6], [33, 0, 0], [30, -3, 0], [35, 0, -5]], climb = [[37, 0, 12], [40, 0, 0], [40, 0, 10], [40, 0, 0]];
  for (const [gap, step, top, err, slip] of [[15, 4, 1.3, 300, 15], [20, 10, 2.2, 1000, 35]]) for (const [what, sp, legs] of [['a turn in cruise', 230, cruise], ['turns to land', 110, appr], ['a climb with level-offs', 180, climb]]) {
    const o = await follow(gap, sp, legs), s = `${what}, ${gap} s: speed changes by ${o.step.toFixed(1)} m/s in a frame, up to ${o.top.toFixed(0)} m/s, ${o.err.toFixed(0)} m off, nose ${o.slip.toFixed(0)} degrees off its way`;
    assert.ok(o.step < step && o.top < sp * top && o.err < err && o.slip < slip, s);
  }
});

// The frame's step is capped at 0.05 s: under 20 pictures a second the aircraft fell behind by up to a kilometre between two answers
test('on a slow phone the aircraft keep their real speed', async () => {
  const o = await follow(15, 230, [[60, 0, 0]], { fps: 10 });
  assert.ok(o.err < 30 && o.step < 3, `${o.err.toFixed(0)} m off, speed changes by ${o.step.toFixed(1)} m/s`);
});

// an aircraft that has landed since the last answer was put from its height in the air onto the ground in one frame
test('an aircraft that lands or takes off between two answers comes down and goes up without a jump', async () => {
  const down = await follow(15, 60, [[60, 0, 0]], { air: (T) => T < 20, y0: 310 }), up = await follow(15, 60, [[60, 0, 0]], { air: (T) => T > 20, y0: 330 });
  for (const [what, { y }] of [['landing', down], ['taking off', up]]) {
    let j = 0; for (let i = 31; i < y.length; i++) j = Math.max(j, Math.abs(y[i] - 2 * y[i - 1] + y[i - 2]));
    assert.ok(j < 0.5, `${what}: the height jumps by ${j.toFixed(2)} m in a frame`);
  }
});

// a phone that had the live ships of 2.11 on keeps their switch, their key and up to 3000 remembered ships
test('the settings of the live ships are dropped when the settings are read, everything else stays', () => {
  const { src } = index(), a = src.indexOf('const settings = {'), b = src.indexOf('const saveSettings', a);
  assert.ok(a > 0 && b > a);
  const read = (store) => new Function('localStorage', `${src.slice(a, b)}\nreturn settings;`)(store);
  const box = { 'cessna-si': JSON.stringify({ ships: true, aisKey: 'k123', traffic: false, plane: 'uh60', tilt15: true }), 'cessna-ais': '{"m1":["A",70,[1,2,3,4]]}' };
  const s = read({ getItem: (k) => box[k] ?? null, removeItem: (k) => { delete box[k]; } });
  assert.ok(!('ships' in s) && !('aisKey' in s) && !JSON.stringify(s).includes('k123'));
  assert.deepEqual([s.traffic, s.plane, Object.keys(box)], [false, 'uh60', ['cessna-si']]);
  // without storage (a private window) the game still starts
  assert.equal(read({ getItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } }).traffic, true);
});

// One aircraft on a true path [x, y, z, heading, m/s, on the ground, degrees a second], sampled every 0.02 s, with answers at the given
// times; per frame: the drawn place, the speed over the ground and the part of it along the nose
async function answers(path, times, secs, { fps = 30, alt = 3000 } = {}) {
  const { sim, pause } = await traffic(), out = []; sim.trBusy = true;
  for (let T = 0, k = 0, p = null; T < secs; T += 1 / fps) {
    const at = (t) => path[Math.min(path.length - 1, Math.round(t / 0.02))];
    if (k < times.length && T >= times[k]) { k++; const q = at(T); sim.trIngest([{ hex: 'a', t: 'A320', lat: 46.1 - q.z / 111200, lon: 14.8 + q.x / 77300, alt_baro: q.g ? 'ground' : (q.y ?? alt) / 0.3048, gs: q.v / 0.5144, track: (((q.h * 180) / Math.PI) % 360 + 360) % 360, baro_rate: (q.w || 0) / 0.00508, track_rate: q.r }]); }
    pause(1 / fps); sim.updateTraffic();
    const a = sim.LIVE.get('a'), c = a.obj.position.clone(), u = at(T + 1 / fps), w = p && c.clone().sub(p).multiplyScalar(fps);
    if (p) out.push({ T, x: c.x, z: c.z, v: Math.hypot(w.x, w.z), fwd: w.x * Math.sin(a.hdg) - w.z * Math.cos(a.hdg), err: Math.hypot(c.x - u.x, c.z - u.z), trail: a.trail.length, vy: w.y, dy: Math.abs(c.y - (u.y ?? alt)) });
    p = c;
  }
  return out;
}
// legs: [seconds, degrees a second, m/s at its end, on the ground]
function route(v, legs, h = 0) {
  const o = [], st = 0.02; let x = 0, z = 0;
  for (const [sec, r, v1, g] of legs) { const a = (v1 - v) / sec; for (let t = 0; t < sec - 1e-9; t += st) { o.push({ x, z, h, v, g: !!g, r }); h += (r * Math.PI / 180) * st; v += a * st; x += Math.sin(h) * v * st; z -= Math.cos(h) * v * st; } v = v1; }
  return o;
}

// Behind the menu and in a pause there is a question a minute, and one at once when the flight goes on. An aircraft that had turned in
// between was kilometres off and was drawn back at 400 to 735 m/s for ten seconds, just as the player started
test('after a menu or a pause an aircraft that has turned meanwhile is put in its place, and one that flew straight on does not jump', async () => {
  for (const gap of [16, 20, 24, 26, 30, 40, 50, 58]) for (const [what, v, legs] of [['an approach turn', 90, [[8, 0, 90], [30, 3, 90], [100, 0, 90]]], ['a turn at 200 m/s', 200, [[8, 0, 200], [27, 1.5, 200], [100, 0, 200]]], ['a light aircraft turns round', 50, [[10, 0, 50], [45, 4, 50], [100, 0, 50]]]]) {
    const o = await answers(route(v, legs), [0, gap, gap + 15, gap + 30], gap + 45), s = `${what}, answers ${gap} s apart`;
    // one jump at most, in the frame of the answer; no faster than an ordinary answer after 15 to 20 s makes it otherwise
    const j = o.filter((q) => q.v > 3000), top = Math.max(...o.filter((q) => q.v <= 3000).map((q) => q.v));
    assert.ok(j.length <= (gap > 25 ? 1 : 0) && j.every((q) => Math.abs(q.T - gap) < 0.1), `${s}: ${j.length} jumps`);
    assert.ok(top < 2.6 * v, `${s}: drawn at ${top.toFixed(0)} m/s`);
    if (gap >= 40) assert.ok(j.length === 1 && Math.max(...o.filter((q) => q.T > gap + 0.1 && q.T < gap + 14).map((q) => q.err)) < 700, `${s}: not at its place`);
  }
  for (const v of [50, 230]) { const o = await answers(route(v, [[100, 0, v]]), [0, 58, 73], 88); assert.ok(Math.max(...o.map((q) => q.v)) < v + 3 && Math.max(...o.map((q) => q.err)) < 30, `straight on at ${v} m/s`); }
});

// The same in height: through the pause it went on climbing or sinking at the rate last reported. One that had levelled off meanwhile on
// a straight way stood 300 to 640 m too high or too low, and was then drawn diving or climbing at 60 to 95 m/s with its nose level
test('after a menu or a pause an aircraft that has levelled off or left its level meanwhile is put at its height, and a steady climb does not jump', async () => {
  const tall = (v, sec, f) => route(v, [[sec, 0, v]]).map((q, i) => ({ ...q, ...f(i * 0.02) }));
  for (const gap of [26, 30, 40, 50, 58]) for (const [what, v, w, f] of [
    ['a climb at 12 m/s that ends', 200, 12, (t) => ({ y: 6000 + 12 * Math.min(t, 6), w: t < 6 ? 12 : 0 })],
    ['a descent at 9 m/s that ends', 200, 9, (t) => ({ y: 6000 - 9 * Math.min(t, 6), w: t < 6 ? -9 : 0 })],
    ['a descent at 9 m/s that begins', 200, 9, (t) => ({ y: 6000 - 9 * Math.max(t - 6, 0), w: t < 6 ? 0 : -9 })],
    ['a light aircraft that levels off', 50, 4, (t) => ({ y: 1500 + 4 * Math.min(t, 6), w: t < 6 ? 4 : 0 })]]) {
    const o = await answers(tall(v, gap + 45, f), [0, gap, gap + 15, gap + 30], gap + 45), s = `${what}, answers ${gap} s apart`;
    // one step at most, in the frame of the answer; otherwise no faster up or down than it really goes, give or take what a small offset costs
    const j = o.filter((q) => Math.abs(q.vy) > 300), top = Math.max(...o.filter((q) => Math.abs(q.vy) <= 300).map((q) => Math.abs(q.vy)));
    assert.ok(j.length === 1 && Math.abs(j[0].T - gap) < 0.1, `${s}: ${j.length} steps`);
    assert.ok(top < w + 10, `${s}: drawn going up or down at ${top.toFixed(0)} m/s`);
    assert.ok(Math.max(...o.filter((q) => q.T > gap + 0.1).map((q) => q.dy)) < 30, `${s}: not at its height`);
    assert.ok(Math.max(...o.map((q) => q.v)) < v + 3 && Math.max(...o.map((q) => q.err)) < 30, `${s}: it left its way over the ground`);
  }
  for (const w of [12, -9]) { const o = await answers(tall(200, 88, (t) => ({ y: 6000 + w * t, w })), [0, 58, 73], 88); assert.ok(Math.max(...o.map((q) => Math.abs(q.vy))) < Math.abs(w) + 3 && Math.max(...o.map((q) => q.dy)) < 30, `a steady ${w} m/s`); }
});

// It flew on at its approach speed until the next answer, 200 m too far, and was then drawn rolling back at up to 27 m/s, nose forward
test('an aircraft that has landed never rolls backwards; it waits for the real one, and goes back at a walk to one that has parked', async () => {
  for (const dec of [1.7, 2.5]) for (const td of [15.5, 17, 19, 22, 25, 29]) {
    const o = await answers(route(68, [[td, 0, 68], [60 / dec, 0, 8, 1], [60, 0, 8, 1]], 0.4), [0, 15, 30, 45, 60, 75, 90], 100), s = `braking ${dec} m/s2, down ${(td - 15).toFixed(1)} s after an answer`;
    const back = Math.min(...o.map((q) => q.fwd)); assert.ok(back > -0.01, `${s}: ${back.toFixed(1)} m/s`);
    const end = o.at(-1); assert.ok(end.err < 15 && Math.abs(end.v - 8) < 1, `${s}: ${end.err.toFixed(0)} m off in the end, at ${end.v.toFixed(1)} m/s`);
  }
  // it rolls to its stand and stops there just after an answer: drawn up to 200 m beyond it, and not for ever
  const o = await answers(route(14, [[31, 0, 14, 1], [5, 0, 0, 1], [200, 0, 0, 1]], 2), Array.from({ length: 14 }, (_, k) => k * 15), 200), far = Math.max(...o.map((q) => q.err));
  assert.ok(far > 100, `only ${far.toFixed(0)} m too far`); assert.ok(Math.min(...o.map((q) => q.fwd)) > -2.01, 'faster than a tug pushes'); assert.ok(o.at(-1).err < 5, `${o.at(-1).err.toFixed(0)} m from its stand after 3 minutes`);
  // it turns round on the runway and rolls back along it: forward all the way
  const r = await answers(route(14, [[20, 0, 14, 1], [18, 10, 14, 1], [80, 0, 14, 1]]), [0, 15, 30, 45, 60, 75, 90], 105);
  assert.ok(Math.min(...r.map((q) => q.fwd)) > -0.01 && r.at(-1).err < 30, `${Math.min(...r.map((q) => q.fwd)).toFixed(1)} m/s, ${r.at(-1).err.toFixed(0)} m off`);
  // and after a long pause one on the ground is put in its place as well, not held where it was
  const q = await answers(route(14, [[4, 0, 14, 1], [2, 0, 0, 1], [100, 0, 0, 1]]), [0, 58], 62); assert.ok(q.at(-1).err < 1, `${q.at(-1).err.toFixed(0)} m off`);
});

// The turn rate was read only for aircraft already known: one first seen in a turn flew straight on for 15 s, 660 m off
test('an aircraft first seen in a turn turns from the first answer on', async () => {
  for (const r of [3, -3]) {
    const o = await answers(route(110, [[60, r, 110]]), [0, 15, 30], 45), err = Math.max(...o.map((q) => q.err)), top = Math.max(...o.map((q) => q.v));
    assert.ok(err < 200 && top < 130, `${err.toFixed(0)} m off, at up to ${top.toFixed(0)} m/s`);
  }
});

// The aircraft chosen on the open map left the data: the button stayed 'Za njim' and did nothing
test('an aircraft that goes while it is chosen on the open map takes the button Za njim with it, and nothing else does', async () => {
  for (const [state, m, want] of [['map', 'tgt', 1], ['map', 'plan', 0], ['map', '', 0], ['fly', 'tgt', 0]]) {
    const { sim, run } = await traffic(), go = { dataset: { m } }, hint = { textContent: '' }, said = []; let ui = 0;
    await run(1); assert.ok(sim.LIVE.has('abc123'));
    const none = load(['trRemove'], { LIVE: sim.LIVE, scene: sim.scene, labels: [], state, tgt: 'abc123', $: (id) => (id === 'mapHint' ? hint : go), setTarget: (id) => { none.tgt = id; }, planUI: () => { assert.equal(none.tgt, null); ui++; hint.textContent = 'usual'; }, toast: (t) => said.push(t) });
    none.trRemove('abc123');
    assert.equal(ui, want, state + ' ' + m);
    // and says that it went where it can be read: in the map's own line there (a toast lies hidden behind the map), as a toast otherwise
    const went = /je ušel iz dosega podatkov\.$/;
    if (want) { assert.match(hint.textContent, went); assert.deepEqual(said, []); } else { assert.equal(said.length, 1); assert.match(said[0], went); assert.equal(hint.textContent, ''); }
  }
});

// The word went by the whole number, not by its last two digits: 101 letal
test('the number of live aircraft has the right word after it, also over a hundred', async () => {
  for (const [n, w] of [[1, 'letalo'], [2, 'letali'], [3, 'letala'], [4, 'letala'], [5, 'letal'], [11, 'letal'], [100, 'letal'], [101, 'letalo'], [102, 'letali'], [103, 'letala'], [104, 'letala'], [105, 'letal'], [111, 'letal']]) {
    const { feed, toasts, run } = await traffic(); feed.ac = Array.from({ length: n }, (_, i) => ({ ...feed.ac[0], hex: 'a' + i }));
    await run(0.5); assert.equal(toasts[0], 'Promet v živo: ' + n + ' ' + w + ' v bližini');
  }
});
