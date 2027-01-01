// The night, live weather and high cloud (2.13): the tone curve at night, the deck of live weather, the cirrus in the sky shader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, quality, three, index } from './harness.mjs';

const THREE = await three();
const C = () => new THREE.Color(), V = () => new THREE.Vector3();

// three's chunks as the game patches them: the statements of main() from after HZ_GLSL up to the first fetch, run on a copy
function chunks() {
  const { src, main } = index(), sim = load(['HZ', 'HZU', 'HZ_GLSL'], {});
  const T = { ...THREE, ShaderChunk: { ...THREE.ShaderChunk }, UniformsLib: { ...THREE.UniformsLib, fog: { ...THREE.UniformsLib.fog } }, ShaderLib: {} };
  new Function('THREE', 'HZ', 'HZU', 'HZ_GLSL', 'q3', 'setLoad', src.slice(main.byName.get('HZ_GLSL').to, main.byName.get('D').from))(T, sim.HZ, sim.HZU, sim.HZ_GLSL, quality(true).q3, () => {});
  return T.ShaderChunk;
}
// the Neutral curve of a tone mapping chunk as a function (colour, exposure), from its text: linear in, linear out
function curve(chunk) {
  const body = /vec3 NeutralToneMapping\( vec3 color \) \{([^}]*)\}/.exec(chunk)[1]
    .replace('color *= toneMappingExposure;', 'color = color.map((v) => v * toneMappingExposure);').replace('color -= offset;', 'color = color.map((v) => v - offset);')
    .replace('color *= newPeak / peak;', 'color = color.map((v) => v * (newPeak / peak));').replace('mix( color, vec3( newPeak ), g )', 'color.map((v) => v * (1 - g) + newPeak * g)')
    .replace(/const float|float/g, 'let').replace(/color\.([rgb])/g, (m, c) => `color[${'rgb'.indexOf(c)}]`);
  return new Function('color', 'toneMappingExposure', `const min = Math.min, max = Math.max, clamp = (x, a, b) => Math.min(Math.max(x, a), b);${body}`);
}
const srgb = (c) => c.map((v) => 255 * (v <= 0.0031308 ? 12.92 * Math.max(v, 0) : 1.055 * v ** (1 / 2.4) - 0.055));
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// the light of the game for a sky: todStep with the sun and the moon where the test puts them
function lightOf(t) {
  const sim = load(['todStep', 'TOD', 'TKC', 'TODP', 'todTarget', 'sunLook', 'clamp', 'lerp', 'sstep', 'C3', 'angTo', 'dirOf', 'moonDir', 'V3'], {
    THREE, conv: 0, sunDir: V(), keyDir: V(), sun: { color: C() }, TU: { uSpecC: { value: C() }, uLt: {}, uKy: {} }, sky: { material: { uniforms: { sunC: { value: C() }, sunP: { value: V() } } } }, renderer: {}, NIGHT: {}, settings: {}, todOver: null, S: {},
  });
  sim.TOD.tgt = typeof t === 'string' ? sim.TODP[t] : t; sim.TOD.clk = 10; sim.todStep(0.016);
  return sim;
}
// the game's updateWeather() and todSky() in that light and a weather (a preset or what fromLive gives), the camera at y over ground of 300 m
function weather(p, t, y) {
  const day = lightOf(t), uni = { sunV: { value: 0 }, sunC: { value: C() }, moonD: { value: V() }, moonV: { value: 0 }, sunP: { value: V() }, uCi: { value: new THREE.Vector4() }, uCiC: { value: C() } };
  const sim = load(['WXF', 'WXP', 'WX', 'wxTarget', 'wxStep', 'wxWindAt', 'lyIn', 'lyMat', 'lyTop', 'LYG', 'updateWeather', 'todSky', 'HZ', 'HZK', 'clamp', 'sstep'], {
    THREE, conv: 0, camera: { far: 84000, position: { x: 0, y, z: 0 } }, keyDir: day.keyDir, sunDir: day.sunDir, moonDir: day.moonDir, performance: { now: () => 0 }, todStep() {}, strike() {}, state: 'menu', boltT: 0, bolt: {}, CSI: 0,
    TOD: day.TOD, TOP: C(), HOR: C(), _wc: C(), _wv: V(), scene: { background: C(), fog: { color: C() } }, sky: { material: { uniforms: uni } }, sun: { intensity: 1, color: day.sun.color }, hemi: { intensity: 1, color: C() },
    csMat: { uniforms: { cAlb: { value: C() }, cSunC: { value: C() }, cSky: { value: C() } } }, TU: { uSnow: {}, uSnowH: {} }, starMat: { uniforms: { uStar: {} } }, updatePrecip() {},
  });
  const w = sim.wxTarget(typeof p === 'string' ? sim.WXP[p] : p, 300); sim.WX.t = w; Object.assign(sim.WX.c, w);
  sim.go = (h) => { sim.camera.position.y = h; sim.updateWeather(0, { x: 0, y: h, z: 0 }); return sim; };
  return sim.go(y);
}
const NOMOON = { az: 0, el: -40, maz: 168, mel: -30, mil: 0.3 };
// open ground under it, before the tone curve: Lambert, the colours turned half grey at night as the terrain's shader does
const GROUND = { meadow: [0.10, 0.14, 0.05], forest: [0.035, 0.06, 0.025], field: [0.2, 0.17, 0.11], snow: [0.8, 0.83, 0.87] };
function ground(sim, name) {
  const a0 = GROUND[name], T = sim.TOD, g = a0[0] * 0.3 + a0[1] * 0.59 + a0[2] * 0.11, h = T.hemi.toArray(), k = sim.sun.color.toArray();
  return a0.map((v, i) => ((v + (g - v) * 0.55 * T.night) / Math.PI) * (h[i] * T.hemiI + Math.max(sim.keyDir.y, 0) * T.keyI * k[i]));
}

test('night: the tone curve is found and patched once, and by day it is three\'s own to the bit', () => {
  const now = chunks().tonemapping_pars_fragment, was = THREE.ShaderChunk.tonemapping_pars_fragment;
  const line = '\n\toffset *= 1.0 - clamp( ( toneMappingExposure - 1.0 ) / 0.6, 0.0, 1.0 );';
  assert.equal(now.split(line).length, 2); assert.equal(now.replace(line, ''), was);
  assert.ok(now.indexOf(line) > now.indexOf('float offset = ') && now.indexOf(line) < now.indexOf('color -= offset;') && was.indexOf('uniform float toneMappingExposure;') >= 0);
  const a = curve(was), b = curve(now), lv = [0, 0.001, 0.01, 0.03, 0.079, 0.081, 0.2, 0.7, 1.4, 6];
  for (let el = 2.5; el <= 90; el += 0.5) {
    const e = lightOf({ az: 200, el, maz: 20, mel: 30, mil: 1 }).renderer.toneMappingExposure;
    assert.ok(e <= 1, `sun at ${el} deg: exposure ${e}`);
    for (const r of lv) for (const g of lv) for (const c of lv) assert.deepEqual(b([r, g, c], e), a([r, g, c], e));
  }
});

test('night: the curve changes over without a step, and is never darker than it was', () => {
  const a = curve(THREE.ShaderChunk.tonemapping_pars_fragment), b = curve(chunks().tonemapping_pars_fragment);
  for (const c of [[0.01, 0.02, 0.015], [0.05, 0.06, 0.09], [0.3, 0.4, 0.2]]) {
    let prev = null;
    for (let e = 0.9; e <= 1.6001; e += 0.005) { const q = srgb(b(c, e)), o = srgb(a(c, e)); q.forEach((v, i) => { assert.ok(v >= o[i] - 1e-9); if (prev) assert.ok(Math.abs(v - prev[i]) < 1.5, `a step at exposure ${e.toFixed(3)}`); }); prev = q; }
  }
});

test('night: open ground shows under a full moon and is dark without one, and stays darker than the sky', () => {
  const was = curve(THREE.ShaderChunk.tonemapping_pars_fragment), now = curve(chunks().tonemapping_pars_fragment);
  const full = lightOf('night'), none = lightOf(NOMOON), at = (f, sim, n) => luma(srgb(f(ground(sim, n), sim.TOD.expo)));
  assert.ok(at(was, full, 'meadow') < 8, `it was nearly black: ${at(was, full, 'meadow').toFixed(1)}`);
  const m = at(now, full, 'meadow'), fo = at(now, full, 'forest'), fi = at(now, full, 'field'), sn = at(now, full, 'snow');
  assert.ok(m > 19 && m < 35 && fi > 24 && fi < 40, `full moon: meadow ${m.toFixed(1)}, field ${fi.toFixed(1)}`);
  assert.ok(fo > 9 && fo < 0.65 * m, `the forest ${fo.toFixed(1)} stands out from the meadow ${m.toFixed(1)}`);
  assert.ok(sn > 45 && sn < 90, `snow ${sn.toFixed(1)}`);
  for (const n of ['meadow', 'forest', 'field']) assert.ok(at(now, none, n) < 6, `no moon, ${n}: ${at(now, none, n).toFixed(1)}`);
  assert.ok(at(now, none, 'snow') > 8 && at(now, none, 'snow') < 20);
});

// The night's own colours were mixed for the curve with the offset: without it the sky, an overcast and a deck from above
// would all be grey. As they come out on the screen they are to stay near what they were (the figures of 2.12)
test('night: the sky and an overcast stay as dark as they were', () => {
  const now = curve(chunks().tonemapping_pars_fragment), scr = (sim, c) => luma(srgb(now(c, sim.TOD.expo)));
  for (const [t, top, hor, grey] of [[NOMOON, 6, 15, 32], ['night', 15, 15, 58]]) {
    const sim = lightOf(t), T = sim.TOD, h = scr(sim, T.hor.toArray().map((v) => v * 1.2)), z = scr(sim, T.top.toArray());
    assert.ok(Math.abs(h - hor) < 6 && Math.abs(z - top) < 6, `horizon ${h.toFixed(1)} (${hor}), zenith ${z.toFixed(1)} (${top})`);
    const g = scr(sim, [0.93, 0.96, 1].map((v) => v * 0.659 * 1.2 * T.light));   // the horizon under 'Oblačno', see updateWeather
    assert.ok(Math.abs(g - grey) < 10, `the overcast horizon ${g.toFixed(1)}, it was ${grey}`);
  }
});

test('night: the top of a deck stays near the sky it meets, and a lit one is not white', () => {
  const now = curve(chunks().tonemapping_pars_fragment);
  for (const [t, lo, hi] of [[NOMOON, 22, 42], ['night', 60, 110]]) {
    const sim = weather('cloudy', t, 2600), u = sim.lyTop.material.uniforms, li = u.uSun.value.y * u.uSun.value.w;   // level cloud of a middling height (n 0.5) in lyMat's shader
    const c = ['r', 'g', 'b'].map((k) => u.uSunC.value[k] * li * 0.875 + u.uAmb.value[k] * 0.85), q = luma(srgb(now(c, sim.TOD.expo)));
    assert.ok(sim.lyTop.visible && q > lo && q < hi, `${typeof t === 'string' ? t : 'no moon'}: ${q.toFixed(1)}`);
  }
});

// ------------------------------------------------------------------ live weather
// cloud_cover 85 % or more was a closed low deck, also when all of it was cirrus
const live = (cur) => load(['WXP', 'fromLive', 'WMO', 'WDIR', 'clamp', 'fmt'], {}).fromLive({ current: { temperature_2m: 16, dew_point_2m: 6, weather_code: 3, wind_speed_10m: 3, wind_direction_10m: 200, visibility: 24000, precipitation: 0, ...cur } });

// Medium cloud closes the sky as low cloud does: an overcast of altostratus was drawn as a sunny day with a veil, because the
// request did not ask for it (cloud_cover_mid). An answer without it goes by the low cloud alone
test('live weather: a closed sky of medium cloud is a deck too, and a fair day is not called high cloud', () => {
  const alto = live({ cloud_cover: 100, cloud_cover_low: 0, cloud_cover_mid: 100 });
  assert.equal(alto.ly, 1); assert.equal(alto.lyC, 1); assert.doesNotMatch(alto.text, /visoka oblačnost/);
  const veil = live({ cloud_cover: 100, cloud_cover_low: 0, cloud_cover_mid: 0 });
  assert.equal(veil.ly, 0); assert.match(veil.text, /visoka oblačnost/);
  // six tenths of medium cloud under a high veil: a broken deck
  const half = live({ cloud_cover: 100, cloud_cover_low: 10, cloud_cover_mid: 60 }); assert.equal(half.ly, 1); assert.ok(half.lyC > 0.85 && half.lyC < 0.95);
  // without the field: as the low cloud says
  assert.equal(live({ cloud_cover: 100, cloud_cover_low: 0 }).ly, 0); assert.equal(live({ cloud_cover: 100, cloud_cover_low: 80 }).ly, 1);
  // a clear or partly cloudy day is not called high cloud, whatever is up there
  for (const cc of [0, 30, 60, 84]) assert.doesNotMatch(live({ cloud_cover: cc, cloud_cover_low: 0, cloud_cover_mid: 0 }).text, /visoka oblačnost/);
  // and the game asks the service for it
  assert.ok(index().src.includes('cloud_cover,cloud_cover_low,cloud_cover_mid,precipitation'));
});

test('live weather: a veil of high cloud is not a low deck, and the sun stays', () => {
  const p = live({ cloud_cover: 100, cloud_cover_low: 0 });
  assert.equal(p.ly, 0); assert.equal(p.lyC, 0); assert.equal(p.cu, 0); assert.match(p.text, /visoka oblačnost/);
  const sim = weather(p, 'day', 600), blue = weather('clear', 'day', 600);
  assert.ok(!sim.lyBot.visible && !sim.lyTop.visible);
  assert.ok(sim.sun.intensity > 0.85 * blue.sun.intensity && sim.sun.intensity < 0.97 * blue.sun.intensity, `the sun at ${(sim.sun.intensity / blue.sun.intensity).toFixed(2)} of a clear day`);
  // some cumulus under the veil: as many as there is low cloud
  const q = live({ cloud_cover: 95, cloud_cover_low: 30 }); assert.equal(q.ly, 0); assert.ok(Math.abs(q.cu - 0.33) < 1e-9);
});

test('live weather: low cloud makes the deck, closed when it covers all, and rain, snow and fog are as before', () => {
  const dull = live({ cloud_cover: 100, cloud_cover_low: 100 }), part = live({ cloud_cover: 100, cloud_cover_low: 60 });
  assert.equal(dull.ly, 1); assert.equal(dull.lyC, 1); assert.equal(dull.cu, 0.35); assert.equal(dull.dark, 0.25); assert.match(dull.text, /, oblačno,/);
  assert.equal(part.ly, 1); assert.ok(part.lyC >= 0.85 && part.lyC < 0.93, `${part.lyC}`);
  for (let l = 50, was = 0; l <= 100; l++) { const k = live({ cloud_cover: 100, cloud_cover_low: l }).lyC; assert.ok(k >= was && k >= 0.85 && k <= 1); was = k; }
  // rain out of medium cloud: the deck by the whole cover; snow too
  for (const cur of [{ weather_code: 61, precipitation: 1 }, { weather_code: 73, temperature_2m: -2, dew_point_2m: -3 }, { weather_code: 95 }]) { const p = live({ cloud_cover: 100, cloud_cover_low: 20, ...cur }); assert.equal(p.ly, 1); assert.equal(p.lyC, 1); }
  assert.ok(Math.abs(live({ cloud_cover: 60, cloud_cover_low: 10, weather_code: 80, precipitation: 1 }).cu - 0.66) < 1e-9, 'showers');
  assert.equal(live({ cloud_cover: 100, cloud_cover_low: 100, weather_code: 45, visibility: 400 }).ly, 2);
  // an answer without the low cover: by the whole cover, as it was
  assert.equal(live({ cloud_cover: 100 }).lyC, 1); assert.ok(Math.abs(live({ cloud_cover: 50 }).cu - 0.55) < 1e-9);
  // broken cloud: the cumulus by the low cloud alone
  assert.ok(Math.abs(live({ cloud_cover: 70, cloud_cover_low: 20, weather_code: 2 }).cu - 0.22) < 1e-9);
});

// ------------------------------------------------------------------ cirrus
// the sky dome with the statements that put the cirrus into it, at a graphics level
function skyAt(gfx) {
  const { src, main } = index(), sim = load(['sky'], { THREE, HZU: {}, HZ_GLSL: '', sunDir: V() }), was = sim.sky.material.fragmentShader;
  const from = main.byName.get('CI_GLSL').from, next = main.decls.find((d) => d.from > main.byName.get('CI_AT').to), lyT = { isTexture: true };
  new Function('sky', 'THREE', 'GQ', 'lyT', src.slice(from, next.from))(sim.sky, THREE, quality(true, gfx).GQ, lyT);
  return { was, lyT, fs: sim.sky.material.fragmentShader, uni: sim.sky.material.uniforms };
}
// ciA() of the shader as JavaScript: the veil's share of the colour in a direction, with the red channel of the deck's own texture
let ciaF;
function cirrus(el, az, uCi) {
  if (!ciaF) {
    let img; const ctx = { createImageData: (w, h) => (img = { data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
    load(['cloudTex', 'LYG', 'hash2', 'clamp'], { THREE, document: { createElement: () => ({ getContext: () => ctx }) } }).cloudTex();
    const px = (i, j) => img.data[((255 - (j & 255)) * 256 + (i & 255)) * 4] / 255;
    const tex = (_, [u, v]) => { const x = u * 256 - 0.5, y = v * 256 - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j; return { r: (px(i, j) * (1 - a) + px(i + 1, j) * a) * (1 - b) + (px(i, j + 1) * (1 - a) + px(i + 1, j + 1) * a) * b }; };
    const ss = (a, b, x) => { assert.ok(a < b); const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
    const body = /float ciA\(vec3 d\) \{([^}]*)\}/.exec(load(['CI_GLSL'], {}).CI_GLSL)[1].replace(/float /g, 'let ');
    const f = new Function('d', 'uCi', 'uCT', 'texture2D', 'vec2', 'max', 'smoothstep', body); ciaF = (d, c) => f(d, c, null, tex, (a, b) => [a, b], Math.max, ss);
  }
  const e = (el * Math.PI) / 180, a = (az * Math.PI) / 180;
  return ciaF({ x: Math.cos(e) * Math.sin(a), y: Math.sin(e), z: -Math.cos(e) * Math.cos(a) }, uCi);
}

test('cirrus: in the sky shader from graphics level 1 on, before the sun, and not in the haze', () => {
  const low = skyAt('low'), mid = skyAt('mid');
  assert.equal(quality(true, 'low').GQ, 0); assert.equal(quality(true, 'mid').GQ, 1);
  assert.equal(low.fs, low.was, 'level 0 runs the shader as it was');
  const use = 'if (uCi.x > 0.0) c = mix(c, uCiC, ciA(d));', at = (t) => { assert.equal(mid.fs.split(t).length, 2, t); return mid.fs.indexOf(t); };
  assert.ok(at('float ciA(vec3 d) {') < at('void main(){') && at('vec3 c = hzSky(d);') < at(use) && at(use) < at('vec3 dd = d - sunD;'));
  for (const [ty, n] of [['sampler2D', 'uCT'], ['vec4', 'uCi'], ['vec3', 'uCiC']]) { at(`uniform ${ty} ${n};`); assert.ok(n in mid.uni, n); }
  assert.equal(mid.uni.uCT.value, mid.lyT); assert.ok(mid.uni.uCi.value.isVector4 && mid.uni.uCiC.value.isColor);
  assert.equal(mid.fs.split('texture2D(').length, 3, 'two texture reads');
  assert.ok(!/uCi|ciA/.test(load(['HZ_GLSL'], {}).HZ_GLSL));
});

test('cirrus: wisps in clear weather, a veil under a closed high sky, nothing near the horizon', () => {
  const { WXP } = load(['WXP'], {}), stat = (ci) => {
    let sum = 0, n = 0, most = 0, bare = 0;
    for (let x = -11; x < 12; x += 3.7) for (let z = -7; z < 8; z += 3.3) for (let az = 0; az < 360; az += 9) for (let el = 5; el < 35; el += 3) { const v = cirrus(el, az, { x: 1, y: ci, z: x, w: z }); sum += v; n++; most = Math.max(most, v); if (v < 0.05) bare++; }
    return { mean: sum / n, most, bare: bare / n };
  };
  const c = stat(WXP.clear.ci), v = stat(1);
  assert.ok(c.mean > 0.015 && c.mean < 0.08 && c.bare > 0.65 && c.most > 0.25 && c.most < 0.65, JSON.stringify(c));
  assert.ok(v.mean > 0.25 && v.mean < 0.5 && v.bare < 0.15 && v.most < 0.8, JSON.stringify(v));
  for (let az = 0; az < 360; az += 5) { const q = { x: 1, y: 1, z: 2, w: 1 }; assert.equal(cirrus(-10, az, q), 0); assert.equal(cirrus(2, az, q), 0); assert.ok(cirrus(4, az, q) < 0.1); }
});

test('cirrus: lit by day, glowing after sunset, gone at night, under a deck and from above it; it moves with the camera', () => {
  const ci = (p, t, y) => weather(p, t, y).go(y).sky.material.uniforms;
  const day = ci('clear', 'day', 600), col = day.uCiC.value;
  assert.equal(day.uCi.value.x, 1); assert.ok(col.r > 0.8 && col.r < 1.3 && Math.abs(col.b / col.r - 1) < 0.1, 'white by day');
  const dusk = ci('clear', 'dusk', 600); assert.ok(dusk.uCi.value.x > 0.8 && dusk.uCiC.value.r > 1.3 * dusk.uCiC.value.b);
  assert.equal(ci('clear', 'night', 600).uCi.value.x, 0); assert.equal(ci('clear', NOMOON, 600).uCi.value.x, 0);
  for (const p of ['rain', 'cloudy']) assert.equal(ci(p, 'day', 600).uCi.value.x, 0); assert.equal(ci('rain', 'day', 4000).uCi.value.x, 1);
  assert.equal(ci('clear', 'day', 11000).uCi.value.x, 0);
  let prev = null; for (let el = 5; el > -12; el -= 0.1) { const u = ci('clear', { az: 250, el, maz: 92, mel: 20, mil: 1 }, 600), q = [u.uCi.value.x, ...u.uCiC.value.toArray()]; if (prev) q.forEach((v, i) => assert.ok(Math.abs(v - prev[i]) < 0.05, `a step at ${el.toFixed(1)} deg`)); prev = q; }
  // live weather: what the low cloud leaves of the cover
  assert.equal(live({ cloud_cover: 0, cloud_cover_low: 0 }).ci, 0); assert.equal(live({ cloud_cover: 100, cloud_cover_low: 0 }).ci, 1);
  assert.ok(Math.abs(live({ cloud_cover: 60, cloud_cover_low: 20 }).ci - 0.5) < 1e-9);
  const { WXP, WXF, wxTarget } = load(['WXP', 'WXF', 'wxTarget'], {}); assert.ok(WXF.includes('ci')); for (const k in WXP) assert.equal(wxTarget(WXP[k], 300).ci, WXP[k].ci);
  const a = weather('clear', 'day', 600); a.camera.position.x = 9000; assert.ok(Math.abs(a.go(600).sky.material.uniforms.uCi.value.z - 1) < 1e-9);
});
