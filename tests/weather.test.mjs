// Weather: wind near the ground, live weather requests, the cumulus field, the drift of the cloud deck, cumulus over thermals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, quality, three, index } from './harness.mjs';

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
  const built = { n: 0, ms: 0 };
  const sim = load(['NCL', 'cl', 'setCluster', 'seedClouds', 'updateClouds', 'cluT', 'WX', 'WXP', 'wxTarget', 'wxApply', 'fromLive', 'WMO', 'WDIR', 'rng', 'clamp', 'sstep', 'fmt'], {
    ...quality(false), csCloud() { built.n++; }, csOff() { built.n++; }, csFade() {}, csSort() {}, cshUpdate() {}, csT: 0, cshT: 0, cshX: 0, cshZ: 0, performance: { now: () => (built.ms += 100) }, wxInfo() {}, S: { pos: { x: 1000, y: 900, z: 2000 } }, camera: { position: { x: 0, y: 0, z: 0 } },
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
  for (let i = 0; i < 40; i++) sim.updateClouds(sim.S.pos);
  assert.deepEqual(snap(), before, 'every cluster stays where it was');
  assert.equal(built.n, n0, 'no cluster was rebuilt');
});

// C3
test('a big weather change in flight re-shapes the cumulus where they are, at the new base, also when it comes in small steps', () => {
  const { sim, snap } = cumulus();
  sim.wxApply(sim.fromLive(om()), 300, true);
  const xz = () => snap().map(([x, , z]) => [x, z]), before = xz();
  for (const td of [7.8, 6.6, 5.4, 4.2, 3]) { sim.wxApply(sim.fromLive(om(td)), 300, false); for (let i = 0; i < 40; i++) sim.updateClouds(sim.S.pos); }   // the base rises by 150 m at each refresh, 750 m in all; 4 s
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
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'lyIn', 'lyMat', 'lyTop', 'LYG', 'updateWeather', 'clamp', 'sstep'], {
    THREE, conv: 0, camera: { far: 84000 }, keyDir: new THREE.Vector3(0, 1, 0), performance: { now: () => now }, todStep() {}, todSky() {}, strike() {}, state: 'fly', boltT: 0, bolt: {}, CSI: 0,
    TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1 }, TOP: C(), HOR: C(), _wc: C(), _wv: new THREE.Vector3(),
    scene: { background: C(), fog: { color: C() } }, sky: { material: { uniforms: { sunV: { value: 0 } } } }, sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() },
    csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } }, TU: { uSnow: {}, uSnowH: {} },
    updatePrecip() {}, S: {}, surface: () => ({ h: 300 }), renderer: {},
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

// ------------------------------------------------------------------ cumulus that come and go without a jump
// The real cloud field and sprite list, with a clock the test turns; the camera flies at p. shown(k): the alpha share of the
// sprites of cluster k as the list has them (0 where the cluster is off)
function field(preset = 'clear', opt = {}) {
  const attr = () => ({ array: new Float32Array(2000 * 4), clearUpdateRanges() {}, addUpdateRange() {} });
  const sim = load(['NCL', 'cl', 'setCluster', 'seedClouds', 'updateClouds', 'cluT', 'csCloud', '_pf', 'csFade', 'csOff', 'csSort', 'csT', 'cshUpdate', 'cshT', 'cshA', 'CS_A', 'CS_N', 'csD', 'csK', 'csO', 'crnd', 'WX', 'WXP', 'wxTarget', 'wxApply', 'rng', 'clamp', 'sstep'], {
    ...quality(false), wxInfo() {}, S: { pos: { x: 0, y: 900, z: 0 } }, camera: { position: { x: 0, y: 900, z: 0 } }, performance: { now: () => sim.ms }, ms: 1000,
    scene: { fog: { near: 1500, far: 52500 } }, HZ: { p: { x: 1700 }, q: { x: 64000, y: 80000 } }, csA: attr(), csB: attr(), csC: attr(), csGeo: { instanceCount: 0 },
    CSH: { n: 256, s: 32000, d: new Uint8Array(256 * 256), p: {}, t: {} }, ...opt,
  });
  sim.WX.ready = true;
  sim.wxApply(sim.WXP[preset], 300, true);
  const p = { x: 0, y: 900, z: 0 }, per = 30;
  return { sim, p, shown: (k) => sim.csD[k * per * 12 + 10], step: (dt = 1 / 60) => { sim.ms += dt * 1000; sim.updateClouds(p); } };
}

test('no cluster of the cumulus field appears or goes in a single frame, on a long flight or when the weather changes', () => {
  const { sim, p, shown, step } = field(), on = Math.round(0.35 * sim.NCL);
  step();
  let near = 0;
  for (let k = 0; k < on; k++) if (Math.hypot(sim.cl[k].x, sim.cl[k].z) < 27000) { near++; assert.equal(shown(k), 1, 'a new start: the clouds are there at once'); }
  assert.ok(near >= 8);
  // 100 km at 250 m/s: a cluster that is put elsewhere is gone where it was and comes in from nothing where it goes
  let moved = 0, full = 0;
  const was = () => sim.cl.map((c, k) => ({ x: c.x, z: c.z, a: shown(k) }));
  for (let s = 0, a = was(); s < 400 * 30; s++) {
    p.x += 250 / 30; step(1 / 30); const b = was();
    for (let k = 0; k < on; k++) {
      if (a[k].x !== b[k].x) { moved++; assert.ok(a[k].a < 0.001 && b[k].a < 0.001, `cluster ${k} went at ${a[k].a} and came back at ${b[k].a}`); } else assert.ok(Math.abs(a[k].a - b[k].a) < 0.02);
      if (b[k].a === 1) full++;
    }
    a = b;
  }
  assert.ok(moved > 10 && full > 0, `${moved} clusters were moved ahead`);
  // from clear to a storm in flight: the old clouds go, then the new ones come in at the new base; those the storm adds too
  sim.wxApply(sim.WXP.storm, 300, false);
  const y0 = sim.cl.map((c) => c.y), top = new Array(sim.NCL).fill(0);
  let a = was();
  for (let s = 0; s < 12 * 60; s++) {
    step(); const b = was();
    for (let k = 0; k < sim.NCL; k++) { assert.ok(Math.abs(a[k].a - b[k].a) < 0.02, `cluster ${k}: ${a[k].a} to ${b[k].a} in a frame`); top[k] = Math.max(top[k], b[k].a); }
    a = b;
  }
  sim.cl.forEach((c, k) => { assert.notEqual(c.y, y0[k]); assert.ok(c.y >= 1200 && c.y <= 1500 && !c.re); });
  assert.ok(top.slice(on, Math.floor(0.7 * sim.NCL)).filter((v) => v > 0.5).length > 5);
  for (let k = Math.ceil(0.7 * sim.NCL); k < sim.NCL; k++) assert.equal(shown(k), 0);
});

test('the cloud shadows fade with the clouds', () => {
  const { sim, p } = field();
  const dark = (f) => { sim.csFade(0, sim.csD.length / 12, 0); sim.csCloud(0, 6, 5, 0, 2000, 0, sim.rng(5), 1, 900, 600, 160, 260, 0.75, 120, f); sim.cshUpdate(p); return sim.CSH.d.reduce((s, v) => s + v, 0); };
  const d = [0, 0.05, 0.5, 1].map(dark);
  assert.equal(d[0], 0); assert.ok(d[1] < 0.02 * d[3] && d[2] > 0.1 * d[3] && d[2] < 0.6 * d[3], `${d}`);
});

test('sprites the haze hides are not drawn, those it does not hide are', () => {
  // the share of the haze at a sprite, by the line of the cloud shader itself
  const { src } = index(), cs = src.slice(src.indexOf('const csMat = '), src.indexOf('const csMesh = '));
  const tau = new Function('fogD', 'fogNear', 'fogFar', 'fogX', 'abs', 'exp', 'max', `return ${/float fogTau = (.*);/.exec(cs)[1]};`);
  for (const [preset, near, far, H, most] of [['storm', 200, 3750, 1700, 0.35], ['clear', 1500, 52500, 1700, 1]]) {
    const { sim, p, step } = field(preset, { scene: { fog: { near, far } }, HZ: { p: { x: H }, q: { x: 64000, y: 80000 } } });
    step(); step();
    let on = 0, drawn = 0;
    for (let i = 0; i < sim.csK.length; i++) {
      const b = i * 12; if (!(sim.csD[b + 10] > 0.003)) continue;
      const dx = sim.csD[b] - p.x, dy = sim.csD[b + 1] - p.y, dz = sim.csD[b + 2] - p.z, d = Math.hypot(dx, dy, dz);
      const g = 1 - Math.exp(-tau(d, near, far, dy / H, Math.abs, Math.exp, Math.max));
      on++; if (sim.csK[i] >= 0) { drawn++; assert.ok(g < 0.9851); } else assert.ok(g > 0.9849 || d <= sim.csD[b + 3] * 0.5 + 1e-3, `a sprite ${d.toFixed(0)} m off with ${g.toFixed(3)} of haze is left out`);
    }
    assert.equal(sim.csGeo.instanceCount, drawn);
    assert.ok(on > 300 && drawn <= most * on && (most < 1 || drawn > 0.9 * on), `${preset}: ${drawn} of ${on}`);
  }
  // the sprite's share reaches the shader in iC.w, and what was there is worked out from the cloud's height
  assert.ok(cs.includes('smoothstep(iA.w * 0.5, iA.w * 1.6, dc) * iC.w)') && cs.includes('1.0 / (0.58 * iC.y)') && cs.split('iC.w').length === 2);
});

test('the cumulus over the thermals thin out towards the edge of the circle they are drawn in', () => {
  // one thermal in every cell, alike and in mid life; the camera moves away from the one in cell 0, 0. NTH: room for so many
  const fades = (NTH, dist, only) => {
    const got = [];
    const sim = load(['TH', 'thAge', 'thLife', 'thSun', 'updateThermals', 'wxWindAt', '_thm', 'turb', 'V3', 'clamp', 'sstep', 'rng'], {
      THREE, X0: 0, Z0: 0, conv: 0, NTH, CS_A: 0, THP: 5, TSP: 3, csMesh: {}, csOff() {}, csCloud(...a) { got.push({ d: Math.hypot(a[3] - 800 - dist, a[5] - 800), f: a[14] }); },
      thCell: (i, j) => (only && (i || j) ? null : { x: i * 1600 + 800, z: j * 1600 + 800, hg: 300, gx: 0, gz: 0, r: 250, w: 3, P: 1000, ph: 400, k: i * 99 + j }),
      WX: { c: { cu: 0.35, cuB: 2000, cuS: 1, lyC: 0, rain: 0, snow: 0, storm: 0, snowG: 0, we: 0, wn: 0 }, ref: 300 }, TOD: { el: 50, az: 180 },
    });
    sim.turb.t = 0; sim.updateThermals(1, { x: 800 + dist, y: 1000, z: 800 });
    return got;
  };
  assert.equal(fades(64, 5000, true)[0].f, 1);
  const f = [8800, 9900, 10900].map((d) => fades(64, d, true)[0].f);
  assert.ok(f[0] > 0.99 && f[1] > 0.4 && f[1] < 0.6 && f[2] < 0.1, `${f}`);
  assert.equal(fades(64, 11001, true).length, 0);
  // more thermals than there is room for: the last ones kept are the faint ones
  const all = fades(40, 400, false);
  assert.equal(all.length, 40); assert.ok(all[0].f === 1 && all.at(-1).f < 0.1, `the last of 40 has ${all.at(-1).f}`);
  for (let i = 1; i < 40; i++) assert.ok(all[i].d >= all[i - 1].d - 1e-6 && all[i].f <= all[i - 1].f + 1e-9);
});

// The deck in flight, ten minutes after the page was loaded, while the weather changes from one to another
test('the cloud deck pattern does not race across the sky when the wind changes', () => {
  const C = () => new THREE.Color(), live = (P, wspd, wdir) => ({ ...P.cloudy, wspd, wdir });
  for (const [what, from, to] of [['a live refresh, 6 to 7 m/s', (P) => live(P, 6, 230), (P) => live(P, 7, 230)], ['a wind that turns round', (P) => live(P, 8, 90), (P) => live(P, 8, 270)], ['overcast to rain', (P) => P.cloudy, (P) => P.rain]]) for (const y of [800, 4500]) {
    let now = 600000;
    const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'lyIn', 'lyMat', 'lyTop', 'LYG', 'updateWeather', 'clamp', 'sstep'], {
      THREE, conv: 0, camera: { far: 84000 }, keyDir: new THREE.Vector3(0, 1, 0), performance: { now: () => now }, todStep() {}, todSky() {}, strike() {}, state: 'fly', boltT: 0, bolt: {}, CSI: 0,
      TOD: { light: 1, top: C(), hor: C(), hemi: C(), sunVis: 1, keyI: 1, hemiI: 1, day: 1, night: 0, warm: 0 }, TOP: C(), HOR: C(), _wc: C(), _wv: new THREE.Vector3(),
      scene: { background: C(), fog: { color: C() } }, sky: { material: { uniforms: { sunV: { value: 0 } } } }, sun: { intensity: 1, color: C() }, hemi: { intensity: 1, color: C() },
      csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } }, TU: { uSnow: {}, uSnowH: {} }, roofMat: { emissive: C() },
      updatePrecip() {}, S: {}, surface: () => ({ h: 300 }), renderer: {},
    });
    const a = sim.wxTarget(from(sim.WXP), 300), b = sim.wxTarget(to(sim.WXP), 300), m = y > 3000 ? sim.lyTop : sim.lyBot;
    sim.WX.t = a; Object.assign(sim.WX.c, a);
    const step = () => { now += 100; sim.updateWeather(0.1, { x: 0, y, z: 0 }); assert.ok(m.visible); return m.material.uniforms.uOff.value.clone(); };
    let o = step(); sim.WX.t = b;
    const most = 0.15 * Math.max(Math.hypot(a.we, a.wn), Math.hypot(b.we, b.wn)) + 1e-6;   // in 0.1 s, at 1.5 times the wind
    for (let k = 0; k < 200; k++) { const p = step(), d = p.distanceTo(o); assert.ok(d <= most, `${what}: ${d.toFixed(1)} m in 0.1 s`); o = p; }
    const p = step().sub(o); assert.ok(Math.abs(p.x - 0.15 * b.we) < 0.02 && Math.abs(p.y + 0.15 * b.wn) < 0.02, 'and it ends up drifting with the new wind');
  }
});

// The real thermals over flat ground at midday, with the sprite slots of their clouds; the camera flies at cp. clouds(): the
// clouds as the slots have them (told apart by where they are), step(): one frame of 1/60 s
function thermals(from) {
  const slot = new Map(), P = 15;
  const sim = load(['TH', 'thAge', 'thLife', 'thSun', 'thCell', 'updateThermals', 'wxWindAt', 'WXF', 'WXP', 'WX', 'wxTarget', 'wxApply', 'wxStep', '_thm', 'turb', 'V3', 'clamp', 'sstep', 'rng'], {
    THREE, X0: 0, Z0: 0, conv: 0, NTH: 64, CS_A: 0, THP: 5, TSP: 3, csMesh: {}, surface: () => ({ h: 300, water: false }), TOD: { el: 50, az: 180 }, cl: [], seedClouds() {}, wxInfo() {}, S: { pos: {} }, camera: { position: {} },
    csCloud(...a) { slot.set(a[0] / P, { x: a[3], y: a[4], z: a[5], s: a[7], f: a[14] }); }, csFade(o, n, f) { assert.equal(n, P); slot.get(o / P).f = f; }, csOff(o, n) { for (let i = o / P; i < (o + n) / P; i++) slot.delete(i); },
  });
  const cp = { x: 60000, y: 1200, z: 60000 }; sim.turb.t = 5000;
  sim.wxApply(sim.WXP[from], 300, true);
  return { sim, cp, clouds: () => [...slot.values()].map((c) => ({ ...c })), step(v = 0) { const dt = 1 / 60; sim.turb.t += dt; cp.x += v * dt; sim.wxStep(dt); sim.updateThermals(dt, cp); } };
}
// flies for some seconds and checks that nothing of a cloud comes or goes, and no cloud moves, by more than a little in a frame
function calm(T, secs, what, v = 0) {
  let a = T.clouds();
  for (let k = 0; k < secs * 60; k++) {
    T.step(v); const b = T.clouds();
    assert.ok(b.length <= 64);
    for (const [p, q, how] of [[a, b, 'went'], [b, a, 'came']]) for (const c of p) if (c.f > 0.03 && c.s > 0.1) {
      const o = q.find((o) => Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) < 40);
      assert.ok(o && Math.abs(o.f - c.f) < 0.03 && Math.abs(o.s - c.s) < 0.15, `${what}, ${(k / 60).toFixed(1)} s: a cloud ${how} from ${c.f.toFixed(2)} to ${o ? o.f.toFixed(2) : 'nothing'} in a frame`);
    }
    a = b;
  }
  return a;
}
test('the cumulus over the thermals come and go over some seconds when the weather changes in flight', () => {
  const there = (l) => l.filter((c) => c.f > 0.5).length;
  for (const [from, to] of [['clear', 'cloudy'], ['clear', 'rain'], ['clear', 'storm'], ['clear', 'fog'], ['cloudy', 'clear'], ['storm', 'clear']]) {
    const T = thermals(from); T.step();
    assert.equal(there(T.clouds()) > 10, from === 'clear', `${from}: ${there(T.clouds())} clouds at the start, at once`);
    calm(T, 2, from);
    T.sim.wxApply(T.sim.WXP[to], 300, false);
    const l = calm(T, 30, `${from} to ${to}`);
    assert.equal(there(l) > 10, to === 'clear', `${from} to ${to}: ${there(l)} clouds in the end`);
    if (to !== 'clear') assert.equal(l.length, 0);
  }
  // a live refresh with another wind: the thermals stand elsewhere, their clouds go and come up again over them
  const T = thermals('clear'); T.step(); calm(T, 1, 'start');
  T.sim.wxApply({ ...T.sim.WXP.clear, wspd: 5, wdir: 280 }, 300, false);
  const l = calm(T, 40, 'the wind changes'), { TH, thCell, thAge } = T.sim; let n = 0;
  for (const [k, o] of TH.cl) if (o.v > 0.5) { const c = TH.cells.get(k), g = thAge(c); n++; assert.ok(Math.hypot(c.x + TH.wx * g - o.x, c.z + TH.wz * g - o.z) < 25, 'the cloud stands over its thermal'); }
  assert.ok(n > 10 && there(l) === n);
});
test('the cumulus over the thermals: fast flight, and a new start that has them at once', () => {
  const T = thermals('clear'); T.step(); const n = T.clouds().length;
  calm(T, 90, '250 m/s', 250);
  assert.ok(T.clouds().length > 0.7 * n && T.sim.TH.cl.size <= 64);
  // weather put in place at once (a new start, a choice in the menu), and a jump to another place
  T.sim.wxApply(T.sim.WXP.rain, 300, true); T.step(); assert.equal(T.clouds().length, 0);
  T.sim.wxApply(T.sim.WXP.clear, 300, true); T.step(); assert.ok(T.clouds().filter((c) => c.f === 1).length > 10);
  T.cp.x += 50000; T.step(); assert.ok(T.clouds().filter((c) => c.f === 1).length > 10 && T.clouds().every((c) => Math.abs(c.x - T.cp.x) < 11000));
});

// A live refresh changes the wind and the cumulus base a little nearly every time. An old thermal is moved by 100 m by 0.1 m/s, and
// every cloud whose thermal stepped by 25 m went for 6 to 8 s: with 3.3 for 3.0 m/s over half of them, with a base 100 m higher all
test('a small change of the live weather leaves the cumulus over the thermals where they are, and the lift under them', () => {
  const live = (T, o) => ({ ...T.sim.WXP.clear, w10: true, ...o }), stand = (T) => T.clouds().filter((c) => c.f > 0.6 && c.s > 0.2).length;
  for (const [what, a, b] of [['3.0 to 3.3 m/s', { wspd: 3 }, { wspd: 3.3 }], ['240 to 246 degrees', { wdir: 240 }, { wdir: 246 }], ['3 to 4 m/s', { wspd: 3 }, { wspd: 4 }], ['a base 100 m higher', { cuB: 1700 }, { cuB: 1800 }]]) {
    const T = thermals('clear'), { TH, WX, thCell, thAge } = T.sim; T.sim.wxApply(live(T, a), 300, true);
    for (let k = 0; k < 60; k++) T.step();
    const n = stand(T); assert.ok(n > 40, `${n} clouds`);
    T.sim.wxApply(live(T, b), 300, false);
    let least = n;
    for (let s = 0; s < 120; s++) {
      calm(T, 1, what); least = Math.min(least, stand(T));
      // (a thermal goes on for up to half a second with the wind before its cloud is put over it again)
      for (const [k, o] of TH.cl) if (o.e > 0.5) { const c = TH.cells.get(k), g = thAge(c); assert.ok(Math.hypot(c.x + TH.wx * g - o.x, c.z + TH.wz * g - o.z) < 10, `${what}: the lift has left its cloud`); }
    }
    assert.ok(least >= 0.9 * n, `${what}: ${least} of ${n} clouds stay`);
    const w = T.sim.wxWindAt(600, 0, new THREE.Vector3()); assert.ok(Math.hypot(TH.wx - w.x, TH.wz - w.z) < 0.01 && Math.abs(TH.base - WX.t.cuB) < 0.1, `${what}: the new weather is there in the end`);
  }
});

// The clouds of a new start were placed before the sun of the new place and time was set, and by the last place's grid convergence:
// a day mission begun in the evening had no cumulus for 6 s, a night mission begun by day had them for 4 s
test('a new start has the cumulus of its own sun from the first frame on, and a turn of the grid north leaves them alone', () => {
  const C = () => new THREE.Color(), slot = new Map(), P = 15, cp = new THREE.Vector3(60000, 1200, 60000);
  const sim = load(['TH', 'thAge', 'thLife', 'thSun', 'thCell', 'updateThermals', 'updateWorld', 'worldT', 'wxWindAt', 'wxVisAt', 'lyIn', 'WXF', 'WXP', 'WX', 'wxTarget', 'wxApply', 'wxStep', '_thm', 'turb', 'V3', 'clamp', 'sstep', 'rng'], {
    THREE, X0: 0, Z0: 0, conv: 2.65, NTH: 64, CS_A: 0, THP: 5, TSP: 3, csMesh: {}, surface: () => ({ h: 300, water: false }), TOD: { el: 3, az: 245, snap: false }, cl: [], seedClouds() {}, wxInfo() {}, wxOver: null,
    csCloud(...a) { slot.set(a[0] / P, { s: a[7], f: a[14] }); }, csFade(o, n, f) { slot.get(o / P).f = f; }, csOff(o, n) { for (let i = o / P; i < (o + n) / P; i++) slot.delete(i); },
    // the part of the real one that counts here: the weather goes on, and a sun to be put in place at once is
    sunTo: 3, updateWeather(dt) { sim.wxStep(dt); if (sim.TOD.snap) { sim.TOD.snap = false; sim.TOD.el = sim.sunTo; } },
    camera: { position: cp, far: 84000, updateProjectionMatrix() {} }, state: 'menu', CSI: 0, performance: { now: () => 0 }, S: { pos: cp.clone(), vel: new THREE.Vector3() }, renderer: { getPixelRatio: () => 1 },
    scene: { background: C(), fog: { color: C(), near: 0, far: 20000 } }, sky: { position: { copy() {} } }, TU: { uT: {} }, HZK: { h: 1700, vis: 0.75, near: 1500, clean: 1 }, HZ: { p: {}, q: {} },
    labels: [], settings: { labels: false }, papiList: [], papi: { instanceColor: {} }, updateClouds() {}, updateRoads() {}, updateTall() {}, updateBridges() {}, updateLife() {}, updateTrees() {}, updateHouses() {},
  });
  const step = () => { sim.turb.t += 1 / 60; sim.updateWorld(1 / 60); return [...slot.values()].filter((c) => c.f > 0.6 && c.s > 0.2).length; };
  // as misStart() and placeStart() do it
  const start = (el) => { sim.sunTo = el; sim.TOD.snap = true; sim.wxApply({ ...sim.WXP.clear, wspd: 6 }, 300, true); return step(); };
  sim.turb.t = 5000; assert.equal(start(3), 0, 'no thermals with the sun 3 degrees up');
  const n = start(32); assert.ok(n > 30, `evening, a day mission begins: ${n} clouds in the first frame`);
  assert.equal(start(-40), 0, 'day, the night mission begins');
  assert.equal(start(32), n);
  sim.conv = 4.59;   // Portorož to Murska Sobota
  for (let k = 0; k < 15 * 60; k++) { const m = step(); assert.ok(m > 0.9 * n, `${(k / 60).toFixed(1)} s after the grid north turned ${m} of ${n} clouds stand`); }
});

// Without internet every silent new try, two minutes after the last, put the clear weather in place anew: all the clouds jumped and the message came again
test('without internet live weather gives way to clear weather once, not again at every silent try', async () => {
  const { sim, at } = liveWx(), toasts = []; let asked = 0, seeds = 0, up = false;
  sim.fetch = async () => { asked++; if (!up) throw new TypeError('Failed to fetch'); return answer(12); };
  sim.toast = (t) => toasts.push(t); sim.seedClouds = () => seeds++; sim.state = 'fly'; at(A);
  sim.wxAnchor(); await settle();
  assert.deepEqual([asked, toasts.length, sim.WX.p === sim.WXP.clear || sim.WX.c.vis > 0], [1, 1, true]);
  const s0 = seeds; assert.ok(s0 > 0, 'the clouds of the clear weather stand');
  for (let k = 0; k < 4; k++) { sim.WX.liveT = -1e9; sim.wxLive(false); await settle(); }
  assert.deepEqual([asked, toasts.length, seeds], [5, 1, s0], 'four silent tries');
  // asked for by the player it says so again, and once there is an answer the weather is that one
  sim.wxSet('live'); await settle(); assert.deepEqual([asked, toasts.length], [6, 2]);
  up = true; sim.WX.liveT = -1e9; sim.wxLive(false); await settle(); assert.equal(sim.WX.p.temp, 12);
});
