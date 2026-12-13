// The landing score (touch-and-go, bounce) and the live traffic: stale aircraft, aircraft on the ground, ships without a
// course, the distance to a followed aircraft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, three } from './harness.mjs';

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
  const toasts = [], feed = { online: true, ac: [{ hex: 'abc123', flight: 'TEST1', t: 'A320', lat: 46.2, lon: 14.6, alt_baro: 10000, gs: 250, track: 90, baro_rate: 2000, track_rate: 2 }] };
  let clock = 1000;
  const sim = load(['LIVE', 'trNext', 'trPoll', 'trIngest', 'trRemove', 'updateTraffic', 'FAM', '_tq', 'wrapDeg', 'clamp'], {
    THREE, performance: { now: () => clock }, document: { hidden: false }, console: { ...console, warn: () => {} },
    fetch: async () => { if (!feed.online) throw new TypeError('Failed to fetch'); return { ok: true, json: async () => ({ ac: feed.ac }) }; },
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
    THREE, LIVE: new Map(), performance: { now: () => 1000 }, document: { hidden: false }, trBusy: true, trNext: 0, settings: { traffic: true }, state: 'fly',
    S: { pos: new THREE.Vector3(0, 1000, 0), vel: new THREE.Vector3() }, AC: {}, myTrail: {}, trailFeed: () => {}, drawTrails: () => {}, tgtMarker: () => {},
    camera: { position: new THREE.Vector3(0, 1000, 0) }, surface: () => ({ h: 300 }),
  });
  const lv = { key: 'x', top: 0xf6f7f9, bot: 0xf6f7f9, tail: 0x0c2d6b, acc: 0xf2c12e, eng: 0xd5d9de };
  for (const km of [2, 10, 20]) {
    const obj = new THREE.Mesh(sim.trGeo('narrow', lv, true), sim.trMat);
    sim.LIVE.clear();
    sim.LIVE.set('abc123', { obj, lab: new THREE.Object3D(), fam: 'narrow', size: 37.6, x: km * 1000, z: 0, y: 0, ground: true, ex: 0, ey: 0, ez: 0, hdg: 0, trate: 0, bank: 0, pitch: 0, sp: 0, vs: 0, trail: [], seen: 1000, roll: null, ct: false });
    sim.updateTraffic(0.05);
    const wheels = new THREE.Box3().setFromObject(obj).min.y;
    assert.ok(Math.abs(wheels - 300) < 0.2, `${km} km away, drawn ${Math.round(obj.scale.x)} m long: the wheels at ${wheels.toFixed(2)} m, the ground at 300 m`);
  }
});

// ------------------------------------------------------------------ live ships
// The AIS code (aisIngest, updateAis) with a fake clock, a flat map around 45.5 N 13.6 E and no polling; report() is a
// class B position report at 6 knots, sail() a minute of frames, one a second.
async function ships() {
  const THREE = await three();
  let clock = 1000;
  const sim = load(['AIS', 'aisIngest', 'aisStatic', 'aisName', 'aisAge', 'updateAis', 'aisKind', 'AIS_M', 'AIS_YACHT', 'wrapRad', 'clamp', 'DG'], {
    THREE, performance: { now: () => clock }, document: { hidden: false }, state: 'fly', settings: { ships: true, aisKey: 'k' },
    geo: (la, lo) => [(lo - 13.6) * 77300, -(la - 45.5) * 111200], convLL: () => 0, aisOn: () => true, aisNearSea: () => false, aisLabels: () => {}, aisSave: () => {},
    S: { pos: new THREE.Vector3(0, 500, 0) }, turb: { wind: new THREE.Vector3() }, camera: { position: new THREE.Vector3(0, 500, 0) },
  });
  const report = (id, cog) => sim.aisIngest({ MessageType: 'StandardClassBPositionReport', MetaData: { MMSI: id, ShipName: 'TEST' }, Message: { StandardClassBPositionReport: { UserID: id, Latitude: 45.5, Longitude: 13.6, Sog: 6, Cog: cog, TrueHeading: 511 } } }, clock);
  const sail = (sec) => { for (let i = 0; i < sec; i++) { clock += 1000; sim.updateAis(); } };
  return { sim, report, sail };
}
// how far the drawn ship moved in a minute after the report, east and south, in whole metres
async function drift(id, cog) {
  const { sim, report, sail } = await ships();
  report(id, cog); sim.updateAis();
  const s = sim.AIS.ships.get(id), x0 = s.dx, z0 = s.dz;
  sail(60);
  return [Math.round(s.dx - x0) + 0, Math.round(s.dz - z0) + 0];   // + 0: no -0
}

// G7: COG 360 means 'not available', so aisIngest leaves the course alone, but a new ship started with course 0 and updateAis
// sailed it on along that: due north at its reported speed, then pulled back at the next report
test('a ship that has not reported a course stays where it was reported', async () => {
  assert.deepEqual(await drift(247000001, 360), [0, 0]);
});

// G7: a ship with a known course still sails on along it between reports (6 knots east: 185 m in a minute)
test('a ship with a known course sails on along it between reports', async () => {
  assert.deepEqual(await drift(247000002, 90), [185, 0]);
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
