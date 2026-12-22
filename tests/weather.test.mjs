// Weather: wind near the ground, live weather requests, the cumulus field, the drift of the cloud deck, cumulus over thermals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, three } from './harness.mjs';

const THREE = await three();

// the wind speed (km/h) that the weather text states, e.g. '15 °C, jasno, veter 30 km/h z JZ'
const statedKmh = (text) => +text.match(/veter (\d+) km\/h/)[1];

// C1: live weather and the missions state the wind 10 m above the ground, so that is what the aircraft must get there
test('the wind 10 m above the ground is the wind the live weather and the mission brief state', () => {
  const RW = [{ icao: 'LJPZ', ends: [{ id: '15' }, { id: '33' }], ux: 0.42, uz: 0.91 }];
  const sim = load(['WXP', 'WXN', 'WX', 'wxTarget', 'wxWindAt', 'fromLive', 'WMO', 'WDIR', 'misWx', 'clamp', 'fmt'], { conv: 0, RW });
  const v = new THREE.Vector3();
  const kmhAt = (agl, ground) => { sim.wxWindAt(agl, ground + agl, v); return Math.hypot(v.x, v.z) * 3.6; };
  // Open-Meteo: 8.33 m/s (30 km/h) from 240° at 10 m
  const live = sim.fromLive({ current: { wind_speed_10m: 8.33, wind_gusts_10m: 8.33, wind_direction_10m: 240, temperature_2m: 15, dew_point_2m: 8 } });
  sim.WX.c = sim.wxTarget(live, 300);
  assert.equal(statedKmh(live.text), 30);
  assert.ok(Math.abs(kmhAt(10, 300) - 30) < 0.5, `live: ${kmhAt(10, 300).toFixed(1)} km/h 10 m above the ground, the weather says 30 km/h`);
  // the crosswind mission in Portorož: 'veter 29 km/h' in the brief, the runway about 2 m above the sea
  const mis = sim.misWx({ wx: { base: 'clear', rel: -80, spd: 8, gst: 13, turb: 1.3 }, start: { kind: 'app', icao: 'LJPZ', id: '15', d: 6000 } });
  sim.WX.c = sim.wxTarget(mis, 2);
  const said = statedKmh(mis.info);
  assert.ok(Math.abs(kmhAt(10, 2) - said) < 0.5, `mission: ${kmhAt(10, 2).toFixed(1)} km/h 10 m above the runway, the brief says ${said} km/h`);
  // the wind still grows with height above that
  assert.ok(kmhAt(300, 2) > kmhAt(10, 2) + 3);
});

// Live weather with Open-Meteo, the ground and the map stubbed. Each fetch waits until the test answers it (or aborts it through
// the AbortSignal it got); AbortSignal.timeout hands out signals the test aborts itself, so no real timers run.
const A = { x: -40000, z: -4000, h: 388 }, B = { x: -62000, z: -14000, h: 500 };   // two starts 24 km apart and their ground
const toLL = (x, z) => [46 - z / 111000, 14.5 + x / 77000];
const llOf = (p) => { const [la, lo] = toLL(p.x, p.z); return new RegExp(`latitude=${la.toFixed(3)}&longitude=${lo.toFixed(3)}&`); };
function liveWx() {
  const calls = [], limits = [];
  const fetch = (u, o) => new Promise((res, rej) => { calls.push({ u, o, res }); o?.signal?.addEventListener('abort', () => rej(o.signal.reason)); });
  const AbortSignal = { timeout: (ms) => { const ac = new AbortController(); limits.push({ ms, ac }); return ac.signal; } };
  const sim = load(['WXK', 'WXN', 'WXD', 'WXP', 'WX', 'wxTarget', 'wxApply', 'WMO', 'WDIR', 'fromLive', 'wxLive', 'wxAnchor', 'wxSet', 'wxInfo', 'clamp', 'fmt'], {
    S: { pos: { x: 0, y: 0, z: 0 } }, camera: { position: { x: 0, y: 0, z: 0 } }, settings: { wx: 'live' }, wxOver: null, state: 'menu', saveSettings() {},
    surface: (x) => ({ h: x < -50000 ? B.h : A.h, water: false }), toLL, fetch, AbortSignal, seedClouds() {}, NCL: 0, cl: [], setCluster() {}, toast() {},
    document: { getElementById: () => null }, console: { warn() {} },
  });
  const at = (p) => { sim.S.pos.x = p.x; sim.S.pos.z = p.z; };
  return { sim, calls, limits, at };
}
const answer = (T) => ({ ok: true, json: async () => ({ current: { temperature_2m: T, dew_point_2m: T - 8, weather_code: 1, cloud_cover: 30, wind_speed_10m: 3, wind_direction_10m: 200 } }) });
const settle = () => new Promise((r) => setTimeout(r, 0));

// C2
test('a live weather request for a new start made while another is pending is sent after it, and the old answer is not applied', async () => {
  const { sim, calls, at } = liveWx();
  at(A); sim.wxAnchor();                    // the player picks a start at A
  at(B); sim.wxAnchor();                    // and one at B before Open-Meteo has answered for A
  calls[0].res(answer(12)); await settle(); // the answer for A
  assert.equal(calls.length, 2, 'the weather for B is asked for once A has answered');
  assert.match(calls[1].u, llOf(B));
  assert.notEqual(sim.WX.ref, A.h, 'the weather of A is not put on the ground of A while the aircraft is at B');
  assert.notEqual(sim.WX.p.temp, 12);
  calls[1].res(answer(17)); await settle();
  assert.equal(sim.WX.ref, B.h);
  assert.equal(sim.WX.p.temp, 17);
  assert.equal(sim.WX.live.temp, 17);
  assert.deepEqual([sim.WX.liveX, sim.WX.liveZ], [B.x, B.z]);
});

// C2
test('a live weather request that gets no answer is given up, so the weather for the next start still comes', async () => {
  const { sim, calls, limits, at } = liveWx();
  at(A); sim.wxAnchor();                    // Open-Meteo never answers this one
  at(B); sim.wxAnchor();
  const lim = limits.find((l) => calls[0].o?.signal && l.ac.signal === calls[0].o.signal);
  assert.ok(lim && lim.ms >= 5000 && lim.ms <= 60000, 'the request has a time limit');
  lim.ac.abort(new Error('timeout')); await settle();   // the time is up
  assert.equal(calls.length, 2);
  assert.match(calls[1].u, llOf(B));
  calls[1].res(answer(17)); await settle();
  assert.equal(sim.WX.ref, B.h);
  assert.equal(sim.WX.p.temp, 17);
});

// C2: the answer given up was the one for a new start, to be put in place at once; the request that replaces it (live weather
// picked again in the menu) must then be put in place at once too, not blended in, with the cumulus around the new start
test('the weather for a new start comes in at once also when live weather is picked again before Open-Meteo answers', async () => {
  const { sim, calls, at } = liveWx(), seeds = [];
  sim.seedClouds = (p) => seeds.push([p.x, p.z]);
  sim.wxApply(sim.WXP.clear, 0, true);      // the weather on loading
  at(A); sim.wxAnchor();                    // the player picks a start at A
  sim.wxSet('live');                        // and live weather once more, before Open-Meteo has answered
  for (let i = 0; i < calls.length; i++) { calls[i].res(answer(12)); await settle(); }   // each request is answered, the same weather
  assert.equal(sim.WX.p.temp, 12);
  assert.equal(sim.WX.c.cuB, sim.WX.t.cuB, 'the live weather at A is in place at once');
  assert.deepEqual(seeds.at(-1), [A.x, A.z], 'the cumulus are placed around the start at A');
});

// The cumulus field (clusters of sprites, drawn by csCloud) with the weather it is built for; the aircraft flies at S.pos.
function cumulus() {
  const built = { n: 0 };
  const sim = load(['NCL', 'cl', 'setCluster', 'seedClouds', 'WX', 'WXP', 'wxTarget', 'wxApply', 'fromLive', 'WMO', 'WDIR', 'rng', 'clamp', 'fmt'], {
    isTouch: false, csCloud() { built.n++; }, csOff() { built.n++; }, wxInfo() {}, S: { pos: { x: 1000, y: 900, z: 2000 } }, camera: { position: { x: 0, y: 0, z: 0 } },
  });
  sim.WX.ready = true;
  const snap = () => sim.cl.map((c) => [c.x, c.y, c.z]);
  return { sim, built, snap };
}
// Open-Meteo now: 18 °C, dew point td, 45 % cloud
const om = (td = 9) => ({ current: { temperature_2m: 18, dew_point_2m: td, weather_code: 2, cloud_cover: 45, cloud_cover_low: 20, wind_speed_10m: 3, wind_direction_10m: 200, visibility: 24000 } });

// C3
test('a live weather refresh with about the same weather leaves the cumulus as they are', () => {
  const { sim, built, snap } = cumulus();
  sim.wxApply(sim.fromLive(om()), 300, true);          // the start, ground 300 m
  const before = snap(), n0 = built.n;
  assert.equal(before.length, sim.NCL);
  sim.wxApply(sim.fromLive(om()), 320, false);         // ten minutes later the same weather, over ground 20 m higher
  sim.wxApply(sim.fromLive(om(8.9)), 320, false);      // and then 0.1 °C less dew point
  assert.deepEqual(snap(), before, 'every cluster stays where it was');
  assert.equal(built.n, n0, 'no cluster was rebuilt');
});

// C3
test('a big weather change in flight re-shapes the cumulus where they are, at the new base, also when it comes in small steps', () => {
  const { sim, snap } = cumulus();
  sim.wxApply(sim.fromLive(om()), 300, true);
  const xz = () => snap().map(([x, , z]) => [x, z]), before = xz();
  for (const td of [7.8, 6.6, 5.4, 4.2, 3]) sim.wxApply(sim.fromLive(om(td)), 300, false);   // the base rises by 150 m at each refresh, 750 m in all
  const base = sim.WX.t.cuB;
  assert.equal(base, 300 + 125 * 15);
  assert.deepEqual(xz(), before, 'the clusters stay where they were');
  for (const [, y] of snap()) assert.ok(y > base - 350 && y < base + 300, `a cluster at ${Math.round(y)} m, the cumulus base is at ${base} m`);
});

// C4. The deck's pattern comes from a GLSL fragment shader, which cannot run in node. So the test takes the uOff that the real
// updateWeather sets and the real fragment shader of the deck (lyMat), and evaluates the texture coordinate of each octave of the
// pattern in JavaScript. Each is a linear vec2 expression of vW (world x and z) and uOff, so one component at a time it is plain
// arithmetic. A point of the pattern is where that coordinate has a given value; the test follows it for 10 s.
test('the cloud deck pattern drifts with the wind', () => {
  const C = () => new THREE.Color();
  let now = 0;
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'lyIn', 'lyMat', 'lyTop', 'updateWeather', 'clamp', 'sstep'], {
    THREE, conv: 0, camera: { far: 84000 }, performance: { now: () => now }, todStep() {}, todSky() {}, strike() {}, state: 'fly', boltT: 0, bolt: {}, CSI: 0,
    TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1 }, TOP: C(), HOR: C(), _wc: C(), _wv: new THREE.Vector3(),
    scene: { background: C(), fog: { color: C() } }, sky: { material: { uniforms: { sunV: { value: 0 } } } }, sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() },
    csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } }, TU: { uSnow: {}, uSnowH: {} }, roofMat: { emissive: C() },
    rain: {}, snow: {}, prG: {}, snG: {}, PN: 0, PU: {}, S: {}, surface: () => ({ h: 300 }), renderer: {},
  });
  const t = sim.wxTarget(sim.WXP.cloudy, 300);   // a broken deck 1300 m above the ground, wind 6 m/s from 230°
  sim.WX.t = t; Object.assign(sim.WX.c, t);
  const wind = [t.we, -t.wn], ws = Math.hypot(...wind);   // where the wind blows to, x east and z south
  // the texture coordinate of each octave: texture2D(uTex, <expression>)
  const fs = sim.lyBot.material.fragmentShader, octaves = [];
  for (let i = fs.indexOf('texture2D(uTex,'); i >= 0; i = fs.indexOf('texture2D(uTex,', i + 1)) {
    let j = i + 15, d = 1;
    for (; d > 0; j++) d += fs[j] === '(' ? 1 : fs[j] === ')' ? -1 : 0;
    octaves.push(new Function('vW', 'uOff', `return ${fs.slice(i + 15, j - 1)};`));
  }
  assert.equal(octaves.length, 2);
  // where the coordinate of an octave is 0.5, for one component of uOff
  const where = (f, off) => { const a = f(0, off), k = f(1, off) - a; return (0.5 - a) / k; };
  const cp = { x: 0, y: 800, z: 0 };   // under the deck
  // the uOff of the deck top and of the deck base at a time (ms)
  const offAt = (ms) => {
    now = ms; sim.updateWeather(0, cp);
    return [sim.lyTop, sim.lyBot].map((m) => { assert.ok(m.visible); return m.material.uniforms.uOff.value.clone(); });
  };
  const o0 = offAt(0), o1 = offAt(10000);
  for (const m of [0, 1]) for (const [n, f] of octaves.entries()) {
    const move = [where(f, o1[m].x) - where(f, o0[m].x), where(f, o1[m].y) - where(f, o0[m].y)];
    const along = (move[0] * wind[0] + move[1] * wind[1]) / ws, across = (move[0] * wind[1] - move[1] * wind[0]) / ws;
    assert.ok(along > 10 && Math.abs(across) < 0.01, `octave ${n + 1} of the ${m ? 'deck base' : 'deck top'} moved ${along.toFixed(0)} m along the wind and ${across.toFixed(0)} m across it in 10 s`);
  }
});

// One thermal on flat ground (w = 2 m/s at full sun), half way through its life, with the sun el degrees high; clear weather.
function thermal(el) {
  const C = { x: 800, z: 800, hg: 300, gx: 0, gz: 0, r: 250, w: 2, P: 1000, ph: 400, k: 7 };
  const sim = load(['TH', 'thAge', 'thLife', 'thSun', 'thermAt', 'updateThermals', 'wxWindAt', '_thm', 'turb', 'V3', 'clamp', 'sstep', 'rng'], {
    THREE, X0: 0, Z0: 0, conv: 0, NTH: 64, CS_A: 0, THP: 5, TSP: 3, csMesh: {}, csCloud() {}, csOff() {}, thCell: (i, j) => (i === 0 && j === 0 ? C : null),
    WX: { c: { cu: 0.35, cuB: 2000, cuS: 1, lyC: 0, rain: 0, snow: 0, storm: 0, snowG: 0, we: 0, wn: -3 }, ref: 300 }, TOD: { el, az: 250 },
  });
  sim.turb.t = 0;
  sim.updateThermals(1, { x: 800, y: 1000, z: 800 });
  return { TH: sim.TH, lift: sim.thermAt(C.x + sim.TH.wx * 400, 900, C.z + sim.TH.wz * 400) };   // in its core, 600 m above the ground
}

// E6
test('a thermal too weak to climb in gets no cumulus, a strong one does', () => {
  const weak = thermal(14);   // a late afternoon: the sun 14° high
  assert.ok(weak.TH.f > 0.12 && weak.lift < 0.5, `the scene: a weak day (TH.f ${weak.TH.f.toFixed(2)}), ${weak.lift.toFixed(2)} m/s in the core`);
  assert.equal(weak.TH.n, 0, `a cumulus over a thermal of ${weak.lift.toFixed(2)} m/s`);
  const strong = thermal(50);   // midday
  assert.ok(strong.lift > 1.5, `${strong.lift.toFixed(2)} m/s in the core`);
  assert.equal(strong.TH.n, 1);
});
