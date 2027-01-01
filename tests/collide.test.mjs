// Collisions with obstacles: obCollect, obHit and obstacleCheck, the airport buildings, zgParse's radius.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { index, load, source, three, tokenize } from './harness.mjs';

const THREE = await three();
const V3 = () => new THREE.Vector3();
const DEG = 180 / Math.PI;

// those of `names` that index.html declares: a fix may add a helper (a table, a scratch vector) that the code before it lacks
const declared = (names) => names.filter((n) => { try { return !!source(n); } catch { return false; } });

// an aircraft as the game sets it up: its entry of PLANES with its MECH, and vs as the loop after PLANES works it out
function aircraft(id) {
  const b = () => {};
  const { PLANES, MECH, G } = load(['PLANES', 'MECH', 'G'], { buildCessna: b, buildVirus: b, buildGlider: b, buildPC9: b, buildAirliner: b, buildTyphoon: b, buildGripen: b });
  const p = Object.assign(PLANES.find((q) => q.id === id), MECH[id]);
  p.vs = Math.sqrt((2 * p.m * G) / (1.225 * p.S * p.clmax));
  return p;
}

// obstacleCheck with obHit, groundStep and the aircraft's state S, in a flat, empty world (no wind, grass everywhere) that
// holds only what a test puts into obNear, obHouse or obStatic; crash() and toast() are recorded
function obstacleSim(ac) {
  const crashes = [], toasts = [];
  const sim = load(['clamp', 'G', 'S', 'inp', '_f', 'basis', 'groundStep', 'inPoly', 'zgIn', 'zgBase', 'obNear', 'OBW', 'roofH', 'obHit', '_op', 'obstacleCheck', ...declared(['_ob', 'CTP'])], {
    THREE, V3, AC: ac, state: 'fly', settings: { assist: false }, ap: { on: false }, turb: { wind: V3(), gust: V3() }, WX: { c: { snowG: 0, rain: 0 } },
    LND: null, ldLift: () => {}, runwayAt: () => null, surface: () => ({ h: 0, water: false }), rvAt: () => false, slopeAt: () => 0,
    brHit: () => null, lmHit: () => null, lifeHit: () => null, obBr: [], obCollect: () => {}, lifeN: () => 0, treeSize: () => 0, groundH: () => 0, treeHit: () => false,
    setThrUI: () => {}, toast: (m) => toasts.push(m), crash: (w) => { sim.S.crashed = true; crashes.push(w); },
  });
  sim.obStatic = []; sim.obStop = -Infinity;
  return Object.assign(sim, { crashes, toasts });
}

// the text of the statement of main() that starts with `head` (the first one after the text `after`), for code that is no
// declaration: up to the } that closes its block, or up to its ;
let toks;
function statement(head, after) {
  const { src } = index(), from = src.indexOf(head, src.indexOf(after));
  toks ??= tokenize(src);
  let depth = 0;
  for (let k = toks.findIndex((t) => t.start === from); k >= 0 && k < toks.length; k++) {
    const t = toks[k], v = t.type === 'punct' ? t.value : '';
    if (v === '{' || v === '(' || v === '[') depth++;
    else if ((v === '}' || v === ')' || v === ']') && --depth === 0 && v === '}') return src.slice(from, t.end);
    else if (v === ';' && depth === 0) return src.slice(from, t.end);
  }
  throw new Error(`no statement ${head} after ${after}`);
}

// the airports as main() builds them: RW from teren.json, then the loop over RW that lays the runways and puts up the hangars
// and towers, run as it stands in index.html; returns the loaded RW, runwayAt and the filled aptGroup
function airports() {
  const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
  const sim = load(['RW', 'runwayAt', 'PAPIG', 'papiList', 'aptGroup', 'hangarMat'], { D, THREE });
  const names = ['THREE', 'RW', 'runwayAt', 'aptGroup', 'hangarMat', 'towerMat', 'roofDark', 'PAPIG', 'papiList'];
  new Function('__s', `"use strict"; let { ${names.join(', ')}, runwayTexture } = __s;\n${statement('for (const r of RW) {', 'const hangarMat')}`)(
    { ...Object.fromEntries(names.map((n) => [n, n === 'THREE' ? THREE : sim[n]])), runwayTexture: () => null });
  sim.aptGroup.updateMatrixWorld(true);
  return sim;
}

// obCollect and obHit with nothing in the world but the airport buildings of aptGroup (obStatic as obCollect fills it) and
// what a test puts into obNear or obHouse
function obstacles(aptGroup = new THREE.Group()) {
  const sim = load(['clamp', 'inPoly', 'zgIn', 'zgBase', 'obNear', 'OBW', 'obCollect', 'roofH', 'obHit', ...declared(['_ob', 'CTP'])], {
    THREE, V3, aptGroup, LIVE: new Map(), ZG: null, houses: new Map(), brCollect: () => {}, obBr: [], brHit: () => null, lmHit: () => null, lifeHit: () => null,
  });
  sim.obCollect(V3());
  return sim;
}

// zgradbe.bin as main() reads it into ZG, and every record in it as zgParse makes them, tile by tile
let zgCache;
function zgData() {
  if (zgCache) return zgCache;
  const zb = readFileSync(new URL('../app/assets/zgradbe.bin', import.meta.url));
  const raw = new Uint8Array(inflateSync(zb.subarray(8))), dv = new DataView(raw.buffer);
  const NX = dv.getUint32(4, true), NZ = dv.getUint32(8, true);
  return (zgCache = { dv, NX, NZ, TS: dv.getUint32(12, true), x0: dv.getFloat32(16, true), z0: dv.getFloat32(20, true), offs: new Uint32Array(raw.buffer, 24, NX * NZ + 1), base: 24 + 4 * (NX * NZ + 1) });
}
function allRecords(zs) {
  const out = [];
  for (let j = 0; j < zs.ZG.NZ; j++) for (let i = 0; i < zs.ZG.NX; i++) out.push(...zs.zgParse(i, j));
  return out;
}
// the same, parsed once for the tests that only read them (a test copies a record before it changes it)
let recCache;
const records = () => (recCache ??= allRecords(load(['clamp', 'ZGX', 'zgParse'], { ZG: zgData() })));

// one physics step on the ground as step() takes it at taxi speed: the propeller's thrust and the weight, the move, then
// groundStep and obstacleCheck
function taxiStep(sim, dt) {
  const { S, AC } = sim;
  sim.basis();
  const T = Math.min(S.thr * AC.tst, (S.thr * AC.pw) / Math.max(S.vel.length(), 8));
  S.vel.addScaledVector(sim._f, (T / AC.m) * dt); S.vel.y -= sim.G * dt;
  S.pos.addScaledVector(S.vel, dt);
  sim.groundStep(dt, 0);
  sim.obstacleCheck(dt);
}

// B1
test('an aircraft stopped by a building while taxiing can still turn away from it', () => {
  const sim = obstacleSim(aircraft('c172')), { S, inp } = sim;
  // a block of flats (a big house as houseGen makes them), 60 m wide and 14 m tall, from 5 to 35 m north of the aircraft
  sim.obHouse = [[0, 0, -20, 60, 14, 30, 0, true, 0]];
  S.pos.set(0, sim.AC.gear, 0); S.vel.set(0, 0, -5); S.thr = 0.3;   // taxiing north at 5 m/s
  const dt = 1 / 120, yaw = () => new THREE.Euler().setFromQuaternion(S.q, 'YXZ').y;
  for (let k = 0; k < 240 && !sim.toasts.length; k++) taxiStep(sim, dt);
  assert.deepEqual(sim.toasts, ['Letalo se je ustavilo ob oviri. Obrni ga stran in nadaljuj.']);
  assert.equal(S.vel.length(), 0);
  // the pilot does what the toast says: full right rudder, the throttle key held (readKeys runs once a frame, step twice)
  const y0 = yaw();
  let t = 0;
  inp.yaw = 1;
  while (t < 40 && Math.abs(yaw() - y0) < Math.PI / 2) { S.thr = Math.min(1, S.thr + 0.6 / 60); taxiStep(sim, dt); taxiStep(sim, dt); t += 1 / 60; }
  assert.deepEqual(sim.crashes, []);
  assert.ok(Math.abs(yaw() - y0) >= Math.PI / 2, `after ${t.toFixed(0)} s of full rudder and throttle the heading changed by only ${(Math.abs(yaw() - y0) * DEG).toFixed(2)} deg`);
});

// B2
test('a hangar turned to its runway collides as the hangar, not as the box around it', () => {
  const apt = airports(), sim = obstacles(apt.aptGroup), HIT = 'Zadel si letališko stavbo.';
  // open grass 26 m from the nearest wall of the second hangar at LJLJ (runway heading 123 deg)
  assert.equal(sim.obHit(-39595.5, 375.0, -4508.3), null);
  // every hangar, half way up its walls: 0.5 m inside each wall it hits, 1 m outside it does not
  const hangars = apt.aptGroup.children.filter((m) => m.geometry.type === 'BoxGeometry' && m.geometry.parameters.height > 1.5), ghost = [];
  assert.ok(hangars.length > 50, `${hangars.length} hangars`);
  for (const h of hangars) {
    const { width: w, depth: d } = h.geometry.parameters, at = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(h.matrixWorld);
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const pin = at(sx * (w / 2 - 0.5), sz * (d / 2 - 0.5)), pout = at(sx * (w / 2 + 1), sz * (d / 2 + 1));
      assert.equal(sim.obHit(pin.x, pin.y, pin.z), HIT);
      if (sim.obHit(pout.x, pout.y, pout.z) !== null) ghost.push(`(${pout.x.toFixed(1)}, ${pout.y.toFixed(1)}, ${pout.z.toFixed(1)})`);
    }
  }
  assert.equal(ghost.length, 0, `${ghost.length} of ${hangars.length * 4} points 1 m outside a hangar wall hit a building, e.g. ${ghost[0]}`);
});

// B3
test('every control tower stands well clear of all runways', () => {
  const apt = airports();
  const towers = apt.aptGroup.children.filter((m) => m.geometry.type === 'CylinderGeometry' && m.geometry.parameters.height === 34);
  assert.equal(towers.length, apt.RW.filter((r) => r.len > 2000).length);   // each runway over 2 km keeps its tower
  for (const { position: p } of towers) for (const o of apt.RW) {
    // distance from the tower's axis to the runway's pavement (less than 0 on it)
    const rx = p.x - o.ax, rz = p.z - o.az, da = Math.max(-(rx * o.ux + rz * o.uz), rx * o.ux + rz * o.uz - o.len), dl = Math.abs(-rx * o.uz + rz * o.ux) - o.w / 2;
    const d = da > 0 && dl > 0 ? Math.hypot(da, dl) : Math.max(da, dl);
    assert.ok(d > 40, `the tower at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) is ${d.toFixed(1)} m from runway ${o.icao} ${o.ends[0].id}/${o.ends[1].id}`);
  }
});

// B3
test('an airliner rolling along the centre line of any runway hits no airport building', () => {
  const apt = airports(), sim = obstacles(apt.aptGroup), { pts, gear } = aircraft('a320'), hits = [];
  for (const r of apt.RW) {
    // facing along the runway: forward (ux, 0, uz), right (-uz, 0, ux), as basis() makes them for that heading
    for (let al = 0; al <= r.len; al += 2) for (const [bx, by, bz] of pts) {
      const x = r.ax + r.ux * (al + bz) - r.uz * bx, y = r.elev + gear + by, z = r.az + r.uz * (al + bz) + r.ux * bx, why = sim.obHit(x, y, z);
      if (why) { hits.push(`${r.icao} ${r.ends[0].id}/${r.ends[1].id} ${al} m from ${r.ends[0].id}: ${why}`); break; }
    }
  }
  assert.deepEqual(hits, []);
});

// B4
test('the cooling tower collides as the hyperboloid that is drawn, not as a cylinder of its base radius', () => {
  // the Šoštanj cooling tower, its base at 0 (zgBase would read it from the terrain)
  const q = { ...records().find((r) => r.k === 4), y0: 0 };
  // the shell as zgGeo draws it: the outer radius of each ring of vertices, by height
  const geo = load(['zgGeo', 'zgBase', 'hash2', 'GB', 'gV', 'gCyl', 'C3', 'ZCONC', 'NOW', ...declared(['CTP'])], { THREE });
  const g = geo.GB(), rings = new Map();
  geo.zgGeo(g, q);
  for (let v = 0; v < g.p.length; v += 3) { const y = Math.round(g.p[v + 1] * 1000) / 1000; rings.set(y, Math.max(rings.get(y) ?? 0, Math.hypot(g.p[v] - q.x, g.p[v + 2] - q.z))); }
  const R = [...rings].sort((a, b) => a[0] - b[0]), drawn = (y) => { let k = 0; while (y > R[k + 1][0]) k++; return R[k][1] + ((R[k + 1][1] - R[k][1]) * (y - R[k][0])) / (R[k + 1][0] - R[k][0]); };
  assert.ok(R.length >= 6 && R[0][0] < 0 && R[R.length - 1][0] >= q.h, 'the drawn shell spans the tower');
  const sim = obstacles();
  sim.obNear = [q];
  for (let y = 1; y < q.h; y += 4) {
    assert.equal(sim.obHit(q.x + drawn(y) * 0.9, y, q.z), 'Zadel si hladilni stolp.', `${y} m up, inside the drawn shell`);
    assert.equal(sim.obHit(q.x + drawn(y) + 1.5, y, q.z), null, `${y} m up, 1.5 m outside the drawn shell (radius ${drawn(y).toFixed(1)} m, base radius ${q.r} m)`);
  }
});

// B5
test('a house collides up to the roof that is drawn, not up to twice its height', () => {
  // the roof as houseMeshes draws it: roofG (with its vertices, set by the statement after its declaration) in the house's instance
  const hm = load(['boxG', 'roofG', 'wallMat', 'WALLC', 'ROOFC', 'BLOCKC', 'roofH', '_m4', 'hDL', 'houseMeshes'], { THREE, V3, scene: { add() {} } });
  new Function('__s', `"use strict"; let { THREE, roofG } = __s;\n${statement("roofG.setAttribute('position'", 'const roofG')}`)({ THREE, roofG: hm.roofG });
  const house = [20, 100, -30, 10, 6, 8, 0.4, false, 0.5], [hx, hy, hz, , hh] = house;   // x, ground, z, width, wall height, depth, angle, big, c
  const [, roofs] = hm.houseMeshes([house]).next().value, roof = new THREE.Mesh(hm.roofG, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  roofs.getMatrixAt(0, roof.matrixWorld);
  const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), roofAt = (x, z) => { rc.set(new THREE.Vector3(x, hy + 100, z), down); return rc.intersectObject(roof)[0]?.point.y; };
  const sim = obstacles();
  sim.obHouse = [house];
  let n = 0;
  for (let x = hx - 9; x <= hx + 9; x += 0.5) for (let z = hz - 9; z <= hz + 9; z += 0.5) {
    const top = roofAt(x, z);
    if (top === undefined) continue;
    n++;
    assert.equal(sim.obHit(x, top + 0.3, z), null, `0.3 m over the drawn roof at (${x}, ${z}), where it is ${(top - hy - hh).toFixed(2)} m over the walls`);
    if (top > hy + hh + 0.5) assert.equal(sim.obHit(x, top - 0.3, z), 'Zadel si hišo.', `0.3 m under the drawn roof at (${x}, ${z})`);
  }
  assert.ok(n > 200, `${n} points under the roof`);
  assert.equal(sim.obHit(hx, hy + hh / 2, hz), 'Zadel si hišo.');   // in the walls
});

// B6
test('a wing hits a lattice mast wherever the mast passes along its span', () => {
  const mast = { ...records().filter((q) => q.k === 6).sort((a, b) => b.h - a.h)[0], y0: 0 };   // the tallest, r 1.2 m as zgParse makes them
  const missed = {}, ghost = [];
  for (const id of ['c172', 'virus', 'velis', 'glider', 'pc9', 'a320', 'ef', 'gr']) {
    const ac = aircraft(id), sim = obstacleSim(ac), { S } = sim, tip = ac.pts[1][0], dt = 1 / 120;
    sim.obNear = [mast];
    // fly north past the mast, 50 m over its base and wings level, with the mast `lat` m to the right of the fuselage: the crash, if any
    const pass = (lat) => {
      S.crashed = false; sim.crashes.length = 0;
      S.ground = false; S.agl = 50; S.q.identity(); S.vel.set(0, 0, ac.jet ? -70 : -55); S.pos.set(mast.x - lat, 50, mast.z + 40);
      while (!S.crashed && S.pos.z > mast.z - 40) { S.pos.addScaledVector(S.vel, dt); sim.obstacleCheck(dt); }
      return sim.crashes[0];
    };
    for (let lat = -tip; lat <= tip + 1e-9; lat += 0.25) if (pass(lat) !== 'Zadel si oddajni stolp.') (missed[id] ??= []).push(lat.toFixed(2));
    for (const lat of [-tip - 2, tip + 2]) if (pass(lat)) ghost.push(`${id}, ${lat.toFixed(2)} m`);
  }
  assert.deepEqual(ghost, []);
  assert.deepEqual(missed, {}, `a mast this far right of the fuselage passes through the wing: ${Object.entries(missed).map(([id, l]) => `${id} ${l.join(', ')} m`).join('; ')}`);
});

// B8
test('generated houses and trees keep off every part of a tall building, also one whose vertices crowd at one end', () => {
  const ZG = zgData(), zs = load(['clamp', 'ZGX', 'zgParse', 'zgTiles', 'zgTile', 'inPoly', 'zgIn', 'zgOcc'], { ZG, lmOcc: () => false }), n = ZG.TS / 4, free = new Map();
  // every 4 m cell of zgOcc whose centre is inside a building, in the building's own tile (the next test covers the parts beyond it)
  for (let j = 0; j < ZG.NZ; j++) for (let i = 0; i < ZG.NX; i++) {
    const ox = ZG.x0 + i * ZG.TS, oz = ZG.z0 + j * ZG.TS;
    for (const q of zs.zgParse(i, j)) if (q.k === 0) {
      for (let b = Math.max(0, Math.floor((q.z0 - oz) / 4)); b <= Math.min(n - 1, Math.floor((q.z1 - oz) / 4)); b++) for (let a = Math.max(0, Math.floor((q.x0 - ox) / 4)); a <= Math.min(n - 1, Math.floor((q.x1 - ox) / 4)); a++) {
        const x = ox + a * 4 + 2, z = oz + b * 4 + 2;
        if (zs.zgIn(q, x, z, 0) && !zs.zgOcc(x, z)) { const k = `the ${q.h} m one in tile (${i}, ${j})`; free.set(k, (free.get(k) ?? 0) + 1); }
      }
    }
  }
  assert.equal(free.size, 0, `${free.size} buildings have 4 m cells inside them that are not occupied, ${[...free.values()].reduce((s, c) => s + c, 0)} in all; the most ${[...free].sort((u, v) => v[1] - u[1]).slice(0, 3).map(([k, c]) => `${c} in ${k}`).join(', ')}`);
  // the corner of the 54.7 m building in tile (73, 42), most of whose 19 vertices are at its other end
  const tall = zs.zgParse(73, 42).find((r) => r.k === 0 && Math.abs(r.h - 54.7) < 0.05 && r.z1 > 35900);
  assert.ok(zs.zgIn(tall, 76250.4, 35681, 0));
  assert.equal(zs.zgOcc(76250.4, 35681), true, 'zgOcc in that corner');
});

// treeCell asks zgAny before it probes the reach of a group of trees for buildings: a 'no' must be a true no
test('zgAny says no only where no building is within reach, and says it for most of the land', () => {
  const ZG = zgData(), LMG = [{ x: 0, z: 0, occ: 0 }];
  const zs = load(['clamp', 'ZGX', 'zgParse', 'zgTiles', 'zgTile', 'inPoly', 'zgIn', 'zgOcc', 'zgAny'], { ZG, LMG, lmOcc: (x, z) => LMG.some((L) => L.occ && Math.hypot(x - L.x, z - L.z) < L.occ) });
  const R = 19.9; let builtTiles = 0, checked = 0, no = 0, asked = 0;
  // round every building of every eleventh tile that has one: wherever zgOcc is true on a 4 m grid, zgAny is true for every point
  // within R of it east, west, north and south (tried: the cell itself and the eight points R away from it)
  for (let j = 0; j < ZG.NZ; j += 3) for (let i = (j * 5) % 11; i < ZG.NX; i += 11) {
    const recs = zs.zgParse(i, j); if (!recs.length) continue;
    builtTiles++;
    for (const q of recs.slice(0, 6)) {
      const r = q.R + 3;
      for (let z = q.z - r; z <= q.z + r; z += 4) for (let x = q.x - r; x <= q.x + r; x += 4) {
        if (!zs.zgOcc(x, z)) continue;
        checked++;
        for (const [a, b] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [R, R], [-R, R], [R, -R], [-R, -R]]) assert.ok(zs.zgAny(x + a, z + b, R), `a building at (${x}, ${z}) is not seen from (${x + a}, ${z + b})`);
      }
    }
  }
  assert.ok(builtTiles > 20 && checked > 2000, `${builtTiles} tiles, ${checked} cells of buildings`);
  // and over the whole map of buildings on a grid of 1.9 km, many points get a no (the quick look is worth having)
  for (let z = ZG.z0 + 500; z < ZG.z0 + ZG.NZ * ZG.TS; z += 1900) for (let x = ZG.x0 + 500; x < ZG.x0 + ZG.NX * ZG.TS; x += 1900) { asked++; if (!zs.zgAny(x, z, R)) { no++; for (const [a, b] of [[0, 0], [R, R], [-R, R], [R, -R], [-R, -R], [R, 0], [0, -R]]) assert.equal(zs.zgOcc(x + a, z + b), false); } }
  assert.ok(asked > 2000 && no > asked * 0.4, `no for ${no} of ${asked} points`);
  // a landmark that keeps a circle of 30 m free (LMG) is seen from R beyond that circle, in land that has no building for 300 m
  const far = (x, z) => [-300, 0, 300].every((a) => [-300, 0, 300].every((b) => !zs.zgAny(x + a, z + b, R)));
  let spot = null; for (let z = ZG.z0 + 500; z < ZG.z0 + ZG.NZ * ZG.TS && !spot; z += 1900) for (let x = ZG.x0 + 500; x < ZG.x0 + ZG.NX * ZG.TS && !spot; x += 1900) if (far(x, z)) spot = { x, z, occ: 30 };
  assert.ok(spot, 'no empty land found'); LMG.push(spot);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    assert.equal(zs.zgAny(spot.x + a * (30 + R - 1), spot.z + b * (30 + R - 1), R), true, 'seen from within its reach');
    assert.equal(zs.zgAny(spot.x + a * (30 + R + 1), spot.z + b * (30 + R + 1), R), false, 'not from beyond');
  }
});

// Towns hide a slip in zgAny: where every tile has a building, any tile it asks says yes. One built tile in empty land does not
test('zgAny asks the tiles at all four corners of the square round the point', () => {
  const asked = [], ZG = { x0: -1000, z0: 500, TS: 256 }, built = (i, j) => i === 7 && j === 3;   // that tile: x from 792 to 1048, z from 1268 to 1524
  const zs = load(['zgAny'], { ZG, LMG: [], zgOcc: (x, z) => { asked.push([x, z]); return false; }, zgTile: (i, j) => ({ nr: built(i, j) ? 2 : 0 }) });
  const R = 19.9, x0 = 792, x1 = 1048, z0 = 1268, z1 = 1524;
  for (let z = z0 - 60; z <= z1 + 60; z += 6.7) for (let x = x0 - 60; x <= x1 + 60; x += 6.7) {
    // within R of the tile to the east or west and to the north or south: its buildings can be in reach
    const want = x + R >= x0 && x - R < x1 && z + R >= z0 && z - R < z1;
    assert.equal(zs.zgAny(x, z, R), want, `at (${x.toFixed(1)}, ${z.toFixed(1)})`);
  }
  // and before a tile is asked for its count, zgOcc is called there: it is zgOcc that counts
  asked.length = 0; assert.equal(zs.zgAny(0, 0, R), false);
  assert.deepEqual(asked, [[-R, -R], [R, -R], [-R, R], [R, R]]);
  assert.equal(load(['zgAny'], { ZG: null, LMG: [] }).zgAny(0, 0, R), false, 'no buildings loaded');
});

// B8 (the part it left open): zgOcc read only the records of the tile of the point, so the part of a building that crosses
// into the next tile was free for houses and trees (3833 cells of 4 m in 132 buildings, churches and towers of zgradbe.bin)
test('generated houses and trees keep off the part of a building that reaches into the next tile', () => {
  const ZG = zgData(), zs = load(['clamp', 'ZGX', 'zgParse', 'zgTiles', 'zgTile', 'inPoly', 'zgIn', 'zgOcc'], { ZG, lmOcc: () => false }), free = new Map();
  for (let j = 0; j < ZG.NZ; j++) for (let i = 0; i < ZG.NX; i++) {
    const ox = ZG.x0 + i * ZG.TS, oz = ZG.z0 + j * ZG.TS, own = (x, z) => x >= ox && x < ox + ZG.TS && z >= oz && z < oz + ZG.TS;
    for (const q of zs.zgParse(i, j)) {
      const r = q.R + 3; // R bounds every kind of record; zgOcc's 4 m cells have their centres at x0 + 4 k + 2
      if (own(q.x - r, q.z - r) && own(q.x + r, q.z + r)) continue;
      for (let z = ZG.z0 + Math.floor((q.z - r - ZG.z0) / 4) * 4 + 2; z <= q.z + r; z += 4) for (let x = ZG.x0 + Math.floor((q.x - r - ZG.x0) / 4) * 4 + 2; x <= q.x + r; x += 4) {
        if (!own(x, z) && zs.zgIn(q, x, z, 0) && !zs.zgOcc(x, z)) { const k = `kind ${q.k} in tile (${i}, ${j})`; free.set(k, (free.get(k) ?? 0) + 1); }
      }
    }
  }
  assert.equal(free.size, 0, `${[...free.values()].reduce((s, c) => s + c, 0)} free cells in ${free.size} tiles beyond the home tile, e.g. ${[...free].slice(0, 3).map(([k, c]) => `${c} of a record of ${k}`).join(', ')}`);
});

// Trees grow in on a circle round the camera: one that is not drawn yet, or hardly, is no obstacle; one that is, is
test('only a tree that is drawn can be hit', () => {
  const sim = obstacleSim(aircraft('c172')), { S } = sim;
  sim.treeHit = (x, y, z) => y < 20 && Math.hypot(x, z) < 4;
  const pass = (size) => {
    let at = null; sim.treeSize = (x, z) => { at = [x, z]; return size; };
    S.crashed = false; sim.crashes.length = 0; S.ground = false; S.agl = 10; S.q.identity(); S.vel.set(0, 0, -40); S.pos.set(0, 10, 0);
    sim.obstacleCheck(1 / 120); assert.deepEqual(at, [0, 0], 'asked where the aircraft is');
    return sim.crashes[0];
  };
  assert.equal(pass(1), 'Zadel si drevo.'); assert.equal(pass(0.6), 'Zadel si drevo.'); assert.equal(pass(0.4), undefined); assert.equal(pass(0), undefined);
});

// The roofs of generated houses were 11 to 29 degrees steep; the test of B5 above keeps the drawn roof and the collisions together
test('the roofs of houses are as steep as tiled roofs are', () => {
  const { roofH } = load(['roofH']);
  for (let d = 7; d <= 12; d += 0.5) for (let c = 0; c <= 1; c += 0.1) {
    const deg = Math.atan(roofH(d, c) / (d / 2 + 0.6)) * DEG;
    assert.ok(deg > 30 && deg < 43, `${deg.toFixed(1)} deg on a house ${d} m deep`);
  }
});
