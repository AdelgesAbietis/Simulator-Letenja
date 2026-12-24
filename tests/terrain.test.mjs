// Terrain: the ground height the physics and the trees use is the ground that is drawn, trees grow only on the map, and
// every runway lies on its ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { index, load, three } from './harness.mjs';

// A leaf terrain node (L = 0) built by the game's own buildNode, with its ring of skirt vertices and the shared index
// buffer made by the code of index.html between the declarations of `ring` and `sharedIdx` (load() compiles declarations
// only, so it would leave both arrays empty). Returns the loaded code and the node, whose mesh is the drawn ground.
async function leafNode(leafH, X0, Z0, ix, iz) {
  const THREE = await three(), { NQ, V1 } = load(['NQ']), { src, main } = index();
  const ring = [], fill = src.slice(main.byName.get('ring').to, main.byName.get('sharedIdx').from);
  const idxArr = new Function('NQ', 'V1', 'ring', `${fill}\nreturn idxArr;`)(NQ, V1, ring);
  const sim = load(['NQ', 'nodes', 'getNode', 'c3', 'lc4', 'clamp', 'buildNode', 'LS', 'groundH'], {
    THREE, X0, Z0, XM: X0 + 1e6, ZM: Z0 + 1e6, leafH, ring, sharedIdx: new THREE.BufferAttribute(new Uint16Array(idxArr), 1),
    tcol() {}, hB: () => 0, tMat: undefined, tGroup: { add() {} }, // colours and shading do not matter here
  });
  const n = sim.getNode(0, ix, iz);
  sim.buildNode(n);
  return { sim, n };
}

// Height of a mesh at (x, z): the triangle of its index buffer that holds the point, interpolated (NaN if none does).
// The skirts hang straight down from the node's edges, so they are skipped as triangles with no area seen from above.
function meshHeight(mesh) {
  const P = mesh.geometry.attributes.position.array, I = mesh.geometry.index.array, ox = mesh.position.x, oz = mesh.position.z;
  return (x, z) => {
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ax = ox + P[a], az = oz + P[a + 2], bx = ox + P[b], bz = oz + P[b + 2], cx = ox + P[c], cz = oz + P[c + 2];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-6) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, l3 = 1 - l1 - l2;
      if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1];
    }
    return NaN;
  };
}

// A1: the leaf mesh splits its 50 m cells along alternating diagonals, groundH used to follow one diagonal everywhere,
// so on every other cell the gear, the camera floor and the trees used a ground several metres off the drawn one
test('the ground height the physics uses is the height of the drawn terrain mesh', async () => {
  // a rough synthetic relief, so that almost every 50 m cell is twisted (its four corners are not in one plane)
  const leafH = (x, z) => 300 + 40 * Math.sin(x / 170) * Math.cos(z / 130) + 6 * Math.sin(x / 23 + z / 31);
  const { sim, n } = await leafNode(leafH, -1000, -3000, 3, 2);
  const drawn = meshHeight(n.mesh), s = n.size / sim.NQ;
  let worst = { d: -1 };
  // one point in each quarter of every cell: whichever diagonal a cell is split along, both its triangles are tested
  for (let j = 0; j < sim.NQ; j++) for (let i = 0; i < sim.NQ; i++) for (const [u, v] of [[0.25, 0.5], [0.5, 0.25], [0.75, 0.5], [0.5, 0.75]]) {
    const x = n.x + (i + u) * s, z = n.z + (j + v) * s, m = drawn(x, z), g = sim.groundH(x, z);
    assert.ok(Number.isFinite(m), `no drawn triangle at (${x}, ${z})`);
    if (Math.abs(g - m) > worst.d) worst = { d: Math.abs(g - m), x, z, g, m };
  }
  const { x, z, g, m } = worst;
  assert.ok(worst.d < 1e-3, `at (${x}, ${z}) groundH gives ${g.toFixed(2)} m, but the drawn mesh is at ${m.toFixed(2)} m`);
});

// a small map, 3600 m by 4000 m: from its middle the tree chunks beyond all four edges are within TREE_R (3400 m);
// the east edge cuts a chunk of 800 m in two, as the south edge of the real map does
const MAP = { X0: -2000, Z0: 1000, W: 36, H: 40, CELL: 100 };

// B7: updateTrees built chunks beyond the map edges (updateHouses does not), where no terrain is drawn west and north
test('tree chunks are built only on the map', () => {
  const { X0, Z0, W, H, CELL } = MAP, built = [];
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TRU', 'treeChunks', 'tDL', 'updateTrees'], {
    isTouch: false, X0, Z0, W, H, CELL, TREE_LOD: 920, scene: { remove() {} },
    // builds nothing, only notes which chunk it was asked for
    treeGen: function* (ci2, cj2) { built.push([ci2, cj2]); return [0, 1, 2, 3].map(() => ({ visible: false, dispose() {} })); },
  });
  const p = { x: X0 + (W * CELL) / 2, z: Z0 + (H * CELL) / 2 };
  for (let k = 0; k < 300; k++) sim.updateTrees(p, 100, 1 / 60);
  assert.equal(sim.tJob, null, 'every chunk in reach is built');
  const onMap = ([ci2, cj2]) => ci2 >= 0 && cj2 >= 0 && ci2 * sim.TREE_CH < W * CELL && cj2 * sim.TREE_CH < H * CELL;
  const off = built.filter((c) => !onMap(c)).map(([ci2, cj2]) => `(${ci2}, ${cj2})`);
  assert.equal(off.length, 0, `${off.length} chunks beyond the map edges: ${off.join(' ')}`);
  assert.equal(built.length, 25, 'all 5 x 5 chunks of the map, also those the east edge cuts');
});

// B7: treeCell grew trees beyond the map edges, at the clamped height of the edge, so they floated over the outer
// ground plane (y = -80); treeHit tests the same trees
test('trees grow only inside the map, and none can be hit beyond its edges', () => {
  const { X0, Z0, W, H, CELL } = MAP, XM = X0 + W * CELL, ZM = Z0 + H * CELL;
  // forest everywhere, as beyond the edges of the real map, where the land cover is clamped to the edge cells
  const sim = load(['clamp', 'sstep', 'hash2', 'TREE_CH', 'treeCell', 'tcCache', 'treeHit'], {
    isTouch: false, X0, Z0, XM, ZM, CELL, treeAt: () => 1, conAt: () => 0.5, chAt: () => 20, watAt: () => 0, flatAt: () => 0,
    urbAt: () => 0, roadAt: () => 0, groundH: () => 300, zgOcc: () => false, padAt: () => null,
  });
  const TS = sim.TS, trees = [];
  for (let gj = Z0 / TS - 40; gj <= ZM / TS + 40; gj++) for (let gi = X0 / TS - 40; gi <= XM / TS + 40; gi++) {
    const t = sim.treeCell(gi, gj);
    if (t) trees.push(t);
  }
  const beyond = trees.filter(([x, , z]) => x < X0 || x >= XM || z < Z0 || z >= ZM);
  assert.equal(beyond.length, 0, `${beyond.length} trees beyond the map edges, e.g. at (${beyond[0]?.[0].toFixed(0)}, ${beyond[0]?.[2].toFixed(0)})`);
  // the forest still reaches every edge
  for (const [what, near] of [['west', (x) => x < X0 + 50], ['east', (x) => x >= XM - 50], ['north', (x, z) => z < Z0 + 50], ['south', (x, z) => z >= ZM - 50]]) {
    assert.ok(trees.some(([x, , z]) => near(x, z)), `trees near the ${what} edge`);
  }
  // treeHit on a 2 m grid at crown height, in squares of 100 m; those beyond the edges keep 50 m off them, out of reach of
  // the crowns of the trees inside
  const hits = (x0, z0) => { let k = 0; for (let z = z0; z < z0 + 100; z += 2) for (let x = x0; x < x0 + 100; x += 2) if (sim.treeHit(x, 312, z)) k++; return k; };
  assert.ok(hits(X0 + 1000, Z0 + 1000) > 0, 'the trees inside the map can be hit');
  for (const [x0, z0] of [[X0 + 1000, Z0 - 150], [X0 - 150, Z0 + 1000], [XM + 50, Z0 + 1000], [X0 + 1000, ZM + 50]]) {
    assert.equal(hits(x0, z0), 0, `tree hits beyond the map edge in the square at (${x0}, ${z0})`);
  }
});

// A chunk of trees appeared whole in the frame it was built, 1.5 to 3 km away, and all trees went in one frame at 1500 m.
// Now they grow in on a circle round the camera (TRU.r) that never reaches into a chunk that is not built yet
for (const isTouch of [true, false]) test(`trees grow in on a circle that holds only built chunks (${isTouch ? 'phone' : 'desktop'})`, () => {
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TRU', 'treeSize', 'treeChunks', 'tDL', 'updateTrees'], {
    isTouch, X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, TREE_LOD: 1000, scene: { remove() {} }, camera: { position: { x: 0, z: 0 } },
    treeGen: function* () { for (let k = 0; k < 4; k++) yield; return [0, 1, 2, 3].map(() => ({ visible: false, dispose() {} })); },
  });
  const { TREE_CH: CH, TREE_V, TRU } = sim, p = sim.camera.position, dt = 1 / 60;
  // distance from the camera to the nearest point of a chunk
  const near = (i, j) => Math.hypot(Math.max(i * CH - p.x, 0, p.x - (i + 1) * CH), Math.max(j * CH - p.z, 0, p.z - (j + 1) * CH));
  const check = (what) => {
    const r = TRU.r.value, n = Math.ceil(TREE_V / CH) + 1, i0 = Math.floor(p.x / CH), j0 = Math.floor(p.z / CH);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) {
      const t = sim.treeChunks.get(i * 10000 + j), d = near(i, j);
      if (!t) { assert.ok(d >= r - 1 - 1e-6, `${what}: chunk (${i}, ${j}) is not built, ${d.toFixed(0)} m away, with trees shown to ${r.toFixed(0)} m`); continue; }
      assert.equal(t.ims.filter((m) => m.visible).length, d < r ? 2 : 0, `${what}: chunk (${i}, ${j}), ${d.toFixed(0)} m away, trees shown to ${r.toFixed(0)} m`);
    }
  };
  p.x = 20300; p.z = 20450;
  let was = TRU.r.value;
  for (let k = 0; k < 900; k++) {
    sim.updateTrees(p, 100, dt); check(`frame ${k}`);
    assert.ok(TRU.r.value - was <= 800 * dt + 1e-6, 'the circle widens smoothly'); was = TRU.r.value;
  }
  assert.equal(TRU.r.value, TREE_V, 'standing still, the circle opens fully');
  assert.ok(TREE_V > 1700, 'at least 1.7 km of trees');
  assert.equal(sim.treeSize(p.x + 1000, p.z), 1); assert.equal(sim.treeSize(p.x, p.z + TREE_V), 0);
  // a fast flight: a new chunk only touches the circle, it does not close it
  for (let k = 0; k < 1800; k++) { p.x += 250 * dt; p.z += 90 * dt; sim.updateTrees(p, 100, dt); check(`flying, frame ${k}`); assert.ok(TRU.r.value > TREE_V - 250, `trees shown to ${TRU.r.value}`); }
  // a jump (a new start): no tree over ground that is not built, then all that is built at once with dt = Infinity
  p.x += 12000; sim.updateTrees(p, 100, dt); check('after a jump'); assert.equal(TRU.r.value, 1); assert.equal(sim.treeSize(p.x + 20, p.z), 0);
  for (let k = 0; k < 900; k++) sim.updateTrees(p, 100, 0);
  assert.equal(TRU.r.value, 1); sim.updateTrees(p, 100, Infinity); assert.equal(TRU.r.value, TREE_V);
  // with height they shrink away before they are switched off
  for (const [agl, k] of [[1000, 1], [1350, 0.5], [1499, 0], [1600, 0]]) { sim.updateTrees(p, agl, dt); assert.ok(Math.abs(TRU.k.value - k) < 1e-3, `${TRU.k.value} at ${agl} m`); }
  assert.ok([...sim.treeChunks.values()].every((t) => t.ims.every((m) => !m.visible)), 'none is drawn at 1600 m');
});

// The tree shader: what it draws is what treeSize() says, and in snow weather the tops are white in both levels of detail
test('trees shrink on the graphics card as treeSize says, and carry snow on top', async () => {
  const THREE = await three(), TU = { uSnow: { value: 0 }, uSnowH: { value: 4000 } };
  const sim = load(['clamp', 'sstep', 'treeGeo', 'trunkTo', 'firGeo', 'oakGeo', 'TRU', 'treeSize', 'treeMat'], { THREE, TU, camera: { position: { x: 100, z: -50 } } });
  const { src } = index(), head = 'treeMat.onBeforeCompile = ', a = src.indexOf(head) + head.length, sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  new Function('THREE', 'TRU', 'TU', `return ${src.slice(a, src.indexOf('\n  };', a) + 4)}`)(THREE, sim.TRU, TU)(sh);
  assert.equal(sh.uniforms.uTreeR, sim.TRU.r); assert.equal(sh.uniforms.uTreeK, sim.TRU.k); assert.equal(sh.uniforms.uSnow, TU.uSnow); assert.equal(sh.uniforms.uSnowH, TU.uSnowH);
  for (const s of [sh.vertexShader, sh.fragmentShader]) assert.equal(s.split('varying vec2 vTS;').length, 2);
  assert.ok(sh.fragmentShader.includes('+ 0.3 ) / 1.3'), 'the light still wraps round the crown');
  // run the shader's own expressions
  const V = sh.vertexShader, F = sh.fragmentShader, ss = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };
  const at = V.indexOf('transformed *= '); assert.ok(at > V.indexOf('#include <begin_vertex>') && at < V.indexOf('#include <project_vertex>'));
  const size = new Function('smoothstep', 'distance', 'uTreeR', 'uTreeK', `return ${/transformed \*= (.*);/.exec(V)[1].replace('distance(cameraPosition.xz, instanceMatrix[3].xz)', 'distance')};`);
  for (const r of [1, 400, sim.TREE_V ?? 1790]) for (const k of [0, 0.4, 1]) for (const d of [0, 0.5 * r, 0.8 * r, 0.9 * r, r, 2 * r]) {
    sim.TRU.r.value = r; sim.TRU.k.value = k;
    assert.ok(Math.abs(size(ss, d, r, k) - sim.treeSize(100 + d * 0.6, -50 + d * 0.8)) < 1e-9, `at ${d} m of ${r}`);
  }
  const m = /vTS = vec2\(color\.r \+ ([\d.]+) \* position\.y, (.*)\);/.exec(V), up = Number(m[1]), [, e0, e1] = /vTS\.y \* smoothstep\(([\d.]+), ([\d.]+), vTS\.x\)/.exec(F).map(Number);
  const lie = new Function('smoothstep', 'uSnow', 'uSnowH', 'y', `return ${m[2].replace('instanceMatrix[3].y', 'y')};`);
  assert.equal(lie(ss, 0, 4000, 500), 0, 'no snow in summer'); assert.equal(lie(ss, 1, -400, 0), 0.85); assert.equal(lie(ss, 1, 900, 700), 0); assert.equal(lie(ss, 1, 900, 1100), 0.85);
  // the share of a model that is white, seen from above: drawn from the top down on a grid
  const white = (g) => {
    const P = g.attributes.position, C = g.attributes.color, I = g.index; let sum = 0, n = 0;
    for (let z = -0.95; z < 1; z += 0.1) for (let x = -0.95; x < 1; x += 0.1) {
      let y = -1, w = 0;
      for (let t = 0; t < I.count; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => I.getX(t + k)), ax = P.getX(a), az = P.getZ(a), bx = P.getX(b), bz = P.getZ(b), cx = P.getX(c), cz = P.getZ(c), det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-9) continue;
        const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const py = l1 * P.getY(a) + l2 * P.getY(b) + l3 * P.getY(c);
        if (py > y) { y = py; w = ss(e0, e1, l1 * C.getX(a) + l2 * C.getX(b) + l3 * C.getX(c) + up * py); }
      }
      if (y > -1) { sum += w; n++; }
    }
    return sum / n;
  };
  const fir = white(sim.firGeo(true)), firL = white(sim.firGeo(false)), oak = white(sim.oakGeo(true)), oakL = white(sim.oakGeo(false));
  const all = `fir ${fir.toFixed(2)} and ${firL.toFixed(2)}, broadleaf ${oak.toFixed(2)} and ${oakL.toFixed(2)}`;
  assert.ok(Math.abs(fir - firL) < 0.12 && Math.abs(oak - oakL) < 0.12, `near and far models are about as white: ${all}`);
  assert.ok(fir > 0.25 && firL > 0.25 && oak > 0.6 && fir < 0.7, all);
  // trunks and undersides stay bare
  for (const g of [sim.firGeo(true), sim.oakGeo(true)]) for (let i = 0; i < 10; i++) assert.equal(ss(e0, e1, g.attributes.color.getX(i) + up * g.attributes.position.getY(i)), 0);
});

// The real map: teren.json and the rasters of teren.bin, unpacked as main() does it (heights in whole metres by planar
// prediction, four land-cover rasters), as the stubs the game's own height sampling needs.
function realMap() {
  const D = JSON.parse(readFileSync(new URL('../app/assets/teren.json', import.meta.url), 'utf8'));
  const bin = readFileSync(new URL('../app/assets/teren.bin', import.meta.url));
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), n = dv.getUint32(4, true), SEC = {};
  for (let k = 0, o = 8; k < n; k++) { const L = dv.getUint32(o, true); SEC[D.sections[k]] = new Uint8Array(inflateSync(bin.subarray(o + 4, o + 4 + L))); o += 4 + L; }
  const W = D.w, H = D.h, NC = W * H, hgt = new Int16Array(NC), pl = SEC.hgt;
  for (let j = 0; j < H; j++) for (let i = 0, r = j * W; i < W; i++) {
    const k = r + i; let v = pl[k] | (pl[NC + k] << 8); if (v >= 32768) v -= 65536;
    if (i) v += hgt[k - 1];
    if (j) { v += hgt[k - W]; if (i) v -= hgt[k - W - 1]; }
    hgt[k] = v;
  }
  return { D, W, H, CELL: D.cell, X0: D.x0, Z0: D.z0, hgt, LA: SEC.lcA, LB: SEC.lcB, LCc: SEC.lcC, LDw: SEC.lcD };
}

// The flattened ground under a runway is stored in whole metres, the published elevations of the airports outside Slovenia
// have a decimal: at nine runways (Reka by up to 0.49 m, Zagreb, Losinj, Varazdin, Venice 04R ...) the ground was above
// the runway quad, which is laid at r.elev + 0.12, and at Pula and Rivolto the quad floated half a metre over the grass
test('every runway lies on its ground: the drawn ground is nowhere above the runway and nowhere far below it', () => {
  const sim = load(['ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'cropAt', 'chAt', 'hash2', 'vn', 'clamp', 'leafH', 'LS', 'groundH', 'RW', 'rwElev'], realMap());
  const published = sim.RW.map((r) => r.elev);
  // the statement of main() that follows rwElev lays the runways (load() compiles declarations only)
  const { src, main } = index(), d = main.byName.get('rwElev'), next = main.decls.find((x) => x.from >= d.to);
  new Function('RW', 'rwElev', src.slice(d.to, next.from))(sim.RW, sim.rwElev);
  const bad = [];
  sim.RW.forEach((r, i) => {
    let lo = Infinity, hi = -Infinity;
    for (let al = 0; al <= r.len; al += 10) for (const t of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const g = sim.groundH(r.ax + r.ux * al + r.uz * t * r.w, r.az + r.uz * al - r.ux * t * r.w);
      lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    // the quad is at r.elev + 0.12: the ground stays at least 8 cm under it (what the depth offset is tuned for) and no
    // more than 35 cm under it (the ground under a runway is not perfectly level)
    const y = r.elev + 0.12;
    if (hi > y - 0.08 || lo < y - 0.35 || Math.abs(r.elev - published[i]) > 0.7) {
      bad.push(`${r.icao} ${r.ends[0].id}/${r.ends[1].id}: ground ${(lo - y).toFixed(2)} .. ${(hi - y).toFixed(2)} m from the quad, elevation ${published[i]} -> ${r.elev.toFixed(2)}`);
    }
  });
  assert.equal(bad.length, 0, bad.join('; '));
  // the Slovenian airports, published in whole metres, stay where they were
  const lj = sim.RW.findIndex((r) => r.icao === 'LJLJ');
  assert.ok(Math.abs(sim.RW[lj].elev - published[lj]) < 0.05, `Brnik moved from ${published[lj]} to ${sim.RW[lj].elev} m`);
  // and the buried and floating ones did move: Reka up by about 0.6 m, Pula down by about 0.3 m
  const moved = (icao) => { const k = sim.RW.findIndex((r) => r.icao === icao); return sim.RW[k].elev - published[k]; };
  assert.ok(moved('LDRI') > 0.5 && moved('LDRI') < 0.7, `Reka moved by ${moved('LDRI').toFixed(2)} m`);
  assert.ok(moved('LDPL') < -0.2 && moved('LDPL') > -0.4, `Pula moved by ${moved('LDPL').toFixed(2)} m`);
});

// ------------------------------------------------------------------ the levels above L0
// The game's own terrain chain over a map: height sampling, the pyramid, the colours and buildNode. `map` is what realMap()
// returns, or a synthetic one. The ring of skirt vertices and the index buffer, the pyramid and the eight directions of the
// shelter term are filled by the statements of main() that follow their declarations (load() compiles declarations only).
async function terrainSim(map) {
  const THREE = await three(), { NQ, V1 } = load(['NQ']), { src, main } = index();
  const after = (a, b) => src.slice(main.byName.get(a).to, main.byName.get(b).from);
  const ring = [], idxArr = new Function('NQ', 'V1', 'ring', `${after('ring', 'sharedIdx')}\nreturn idxArr;`)(NQ, V1, ring);
  const sim = load(['ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'treeAt', 'chAt', 'cropAt', 'typAt', 'seaAt', 'hash2', 'vn', 'clamp', 'sstep', 'leafH', 'mips', 'mipH',
    'lin', 'hx', 'PAL', 'mix3', 'lc4', 'tcol', 'tcolG', 'waterH', 'NQ', 'nodes', 'getNode', 'c3', '_nb', 'nodeBlur', 'hB', 'buildNode'], {
    THREE, ...map, XM: map.X0 + map.W * map.CELL, ZM: map.Z0 + map.H * map.CELL, ring, sharedIdx: new THREE.BufferAttribute(new Uint16Array(idxArr), 1),
    tMat: undefined, tGroup: { add() {} },
  });
  new Function('mips', after('mips', 'mipH'))(sim.mips);
  new Function('RC8', 'RS8', after('c3', '_nb'))(sim.RC8, sim.RS8);
  // the built node (L, ix, iz) and its vertex attributes
  sim.node = (L, ix, iz) => { const n = sim.getNode(L, ix, iz); if (!n.mesh) sim.buildNode(n); const a = n.mesh.geometry.attributes; return { n, pos: a.position.array, col: a.color.array, lc: a.lc.array, lc2: a.lc2.array }; };
  return sim;
}
// A synthetic map of w x h cells of 100 m from (0, 0): heights f(i, j) in whole metres as in teren.bin, no land cover
// (bare ground), and the sea (water share 15 of 15, type 2, height 0) in the cells `sea` names.
function synthMap(w, h, f, sea = () => false) {
  const hgt = new Int16Array(w * h), z = () => new Uint8Array(w * h), LDw = z();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; if (sea(i, j)) LDw[k] = 0xf2; else hgt[k] = Math.round(f(i, j)); }
  return { W: w, H: h, CELL: 100, X0: 0, Z0: 0, hgt, LA: z(), LB: z(), LCc: z(), LDw };
}

// The levels above L0 took their heights from the pyramid level whose cell is the vertex spacing s: at the vertices, which
// are the corners of those cells, that is the mean of a 2s x 2s square, twice the filter the spacing needs. On the real
// map Triglav (2864 m) was drawn 2687 / 2569 / 2422 / 2186 m high at L2..L5
test('from L2 up a terrain vertex is the mean of the s x s square round it; L1 keeps the corners of the 100 m grid', async () => {
  let r = 3; const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
  const map = synthMap(320, 320, () => 400 + 1800 * rnd()), sim = await terrainSim(map), V1 = sim.V1;
  // the mean of the q x q cells round the grid corner (ci, cj)
  const mean = (ci, cj, q) => { let s = 0; for (let b = -q / 2; b < q / 2; b++) for (let a = -q / 2; a < q / 2; a++) s += map.hgt[(cj + b) * map.W + ci + a]; return s / (q * q); };
  for (const [L, q] of [[1, 2], [2, 2], [3, 4], [4, 8]]) {
    const { pos } = sim.node(L, 0, 0), c = (50 * 2 ** L) / 100;   // a vertex every c cells
    let worst = 0;
    for (let j = 2; j < 10; j++) for (let i = 2; i < 10; i++) worst = Math.max(worst, Math.abs(pos[(j * V1 + i) * 3 + 1] - mean(i * c, j * c, q)));
    assert.ok(worst < 0.01, `L${L}: a vertex is up to ${worst.toFixed(1)} m off the mean of the ${q * 100} m square round it`);
  }
  // L1 and L2 read the same grid: where their vertices coincide they have the same height
  const a = sim.node(1, 0, 0).pos, b = sim.node(2, 0, 0).pos;
  for (let j = 0; j <= 16; j++) for (let i = 0; i <= 16; i++) assert.equal(a[(2 * j * V1 + 2 * i) * 3 + 1], b[(j * V1 + i) * 3 + 1]);
});

// tcol picks rock and snow by height and slope, and got the filtered height and the smooth normal of the level's own mesh:
// on the real map the rock share of the Triglav group fell from 51 % at L0 to 38 % at L3 and 29 % at L5, in the Kamnik
// Alps from 22 % to 9 % and 7 %, so far limestone mountains were green
test('a steep massif keeps its share of rock at every terrain level', async () => {
  // ridges 300 m high every 2.2 km with ribs of 70 m every 600 m, on bare ground at 1400 m: a third of it is rock
  const sim = await terrainSim(synthMap(320, 320, (i, j) => 1400 + 300 * Math.sin(i / 3.5) * Math.cos(j / 4.1) + 70 * Math.sin((i + 0.6 * j) / 0.95))), V1 = sim.V1;
  const rock = (L, list) => { let s = 0, c = 0; for (const [ix, iz] of list) { const { lc2 } = sim.node(L, ix, iz); for (let j = 0; j < V1 - 1; j++) for (let i = 0; i < V1 - 1; i++) { s += lc2[(j * V1 + i) * 2]; c++; } } return s / c / 255; };
  const grid = (k, step = 1) => { const o = []; for (let a = 0; a < k; a += step) for (let b = 0; b < k; b += step) o.push([a, b]); return o; };
  // the same 25.6 km square at every level (of the 256 leaves and 64 L1 nodes a regular sample)
  const share = [rock(0, grid(16, 4).map(([a, b]) => [a + 1, b + 2])), rock(1, grid(8, 3)), rock(2, grid(4)), rock(3, grid(2)), rock(4, grid(1))];
  assert.ok(share[0] > 0.25 && share[0] < 0.45, `the leaves are ${(100 * share[0]).toFixed(0)} % rock`);
  for (let L = 1; L <= 4; L++) {
    assert.ok(Math.abs(share[L] / share[0] - 1) < 0.15, `rock share at L0..L4: ${share.map((v) => (100 * v).toFixed(1)).join(' / ')} %`);
  }
});

// A filtered height lifts the water next to a steep shore: along the Kvarner coast 8.7 % of the sea's vertices at L4 and
// 11.5 % at L5 stood more than 5 m high (up to 157 m), and above 40 m the shader takes the sea for a lake
test('the sea stays at 0 m beside a steep coast at every level above L0, and the land beside it keeps its height', async () => {
  // the sea west of x = 12.9 km, a plateau of 300 m east of it; every level has a row of vertices at x = 12.8 km,
  // 100 m out at sea, whose four cells are all water
  const sim = await terrainSim(synthMap(320, 320, () => 300, (i) => i < 129)), V1 = sim.V1;
  for (let L = 1; L <= 4; L++) {
    const s = 50 * 2 ** L, size = 1600 * 2 ** L, { n, pos, lc } = sim.node(L, Math.floor(12800 / size), 0), i = (12800 - n.x) / s;
    for (let j = 2; j < 12; j++) {
      const k = j * V1 + i;
      assert.ok(lc[k * 4] > 128, `L${L}: the vertex 100 m off the shore is water`);
      assert.equal(pos[k * 3 + 1], 0, `L${L}: a sea vertex 100 m off the shore stands at ${pos[k * 3 + 1].toFixed(0)} m`);
      // further out too, and the first vertex that is clear of the shore on the land side is on the plateau
      if (i >= 2) assert.equal(pos[(k - 2) * 3 + 1], 0);
      if (i + 2 < V1) assert.ok(Math.abs(pos[(k + 2) * 3 + 1] - 300) < 0.01, `L${L}: the land ${2 * s} m in from the vertex is at ${pos[(k + 2) * 3 + 1].toFixed(0)} m`);
    }
  }
});

test('two terrain nodes of one level meet without a seam: the same heights, colours and land cover along their shared edge', async () => {
  // relief, and a coast that crosses the shared edge, so that the true-ground colours and the water level are in play
  const sim = await terrainSim(synthMap(320, 320, (i, j) => 900 + 700 * Math.sin(i / 5.1) * Math.cos(j / 3.7) + 90 * Math.sin((i - j) / 1.3), (i, j) => j > 100 && j < 140 && i > 20)), V1 = sim.V1;
  for (let L = 1; L <= 3; L++) {
    const a = sim.node(L, 0, 0), b = sim.node(L, 1, 0), c = sim.node(L, 0, 1);
    for (let t = 0; t < V1; t++) {
      // a's east edge is b's west edge, a's south edge is c's north edge
      for (const [o, ka, kb] of [[b, t * V1 + V1 - 1, t * V1], [c, (V1 - 1) * V1 + t, t]]) {
        assert.equal(a.pos[ka * 3 + 1], o.pos[kb * 3 + 1], `L${L}: height at edge vertex ${t}`);
        for (let q = 0; q < 3; q++) assert.equal(a.col[ka * 3 + q], o.col[kb * 3 + q], `L${L}: colour at edge vertex ${t}`);
        for (let q = 0; q < 4; q++) assert.equal(a.lc[ka * 4 + q], o.lc[kb * 4 + q], `L${L}: land cover at edge vertex ${t}`);
        assert.equal(a.lc2[ka * 2], o.lc2[kb * 2], `L${L}: rock at edge vertex ${t}`);
      }
    }
  }
});

// ------------------------------------------------------------------ the relief texture
// The decoded texel (I, J) of relData(), as the shader reads it: the ground's unit normal
const relNormal = (r, I, J) => { const k = (J * r.w + I) * 2, x = (r.D[k] - 128) / 127, z = (r.D[k + 1] - 128) / 127; return [x, Math.sqrt(Math.max(1 - x * x - z * z, 0)), z]; };
test('a relief texel holds the unit normal of the four cells under it, level ground exactly, and no slope across the rim', () => {
  const rel = (f) => { const map = synthMap(40, 30, f); return load(['relData'], map).relData(); };
  const flat = rel(() => 300);
  assert.equal(flat.w, 20); assert.equal(flat.h, 15); assert.equal(flat.D.length, 600);
  assert.ok(flat.D.every((v) => v === 128), 'level ground is not 128, 128');
  // 50 m up per cell eastwards and 30 m down per cell southwards; a cliff of 700 m per cell stays within the bytes
  for (const [gx, gz] of [[50, -30], [-120, 80], [700, 700], [-700, 0]]) {
    const r = rel((i, j) => gx * i + gz * j), sx = gx / 100, sz = gz / 100, l = Math.hypot(sx, 1, sz), n = relNormal(r, 9, 7);
    assert.ok(Math.abs(n[0] + sx / l) < 0.005 && Math.abs(n[2] + sz / l) < 0.005 && Math.abs(n[1] - 1 / l) < 0.05, `slope ${sx}, ${sz}: ${n.map((v) => v.toFixed(3))}`);
    // beyond the map its outermost texels are repeated, where the mesh runs on level across the rim
    for (const I of [0, r.w - 1]) assert.equal(r.D[(7 * r.w + I) * 2], 128);
    for (const J of [0, r.h - 1]) assert.equal(r.D[(J * r.w + 9) * 2 + 1], 128);
  }
});

// The normals of the vertices, 400 m to 1.6 km apart at L3 to L5, had 81 / 58 / 30 % of the light and shade of the true
// ground in the Julian Alps
test('on the real map far mountains keep their light and shade, and the relief agrees with the near mesh it takes over from', async () => {
  const map = realMap(), sim = await terrainSim(map), r = load(['relData'], map).relData(), V1 = sim.V1;
  const el = 32 * Math.PI / 180, az = 245 * Math.PI / 180, sun = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const lit = (n) => Math.max(0, (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) / Math.hypot(...n));
  // the texture between its texels, as the card filters it
  const relAt = (x, z) => {
    const fx = (x - map.X0) / 200 - 0.5, fz = (z - map.Z0) / 200 - 0.5, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const g = (c) => { const v = (a, b) => r.D[((j + b) * r.w + i + a) * 2 + c]; return ((v(0, 0) * (1 - tx) + v(1, 0) * tx) * (1 - tz) + (v(0, 1) * (1 - tx) + v(1, 1) * tx) * tz - 128) / 127; };
    const x1 = g(0), z1 = g(1); return [x1, Math.sqrt(Math.max(1 - x1 * x1 - z1 * z1, 0)), z1];
  };
  // the vertex normals of the L1 nodes of the 12.8 km square round Triglav, against the texture in the same places
  const ix0 = Math.floor((-88000 - map.X0) / 12800) * 4, iz0 = Math.floor((-19000 - map.Z0) / 12800) * 4, A = [], B = [];
  const sd = (a) => { const m = a.reduce((p, q) => p + q, 0) / a.length; return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length); };
  for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
    const { n } = sim.node(1, ix0 + a, iz0 + b), nor = n.mesh.geometry.attributes.normal.array;
    for (let j = 0; j < V1 - 1; j++) for (let i = 0; i < V1 - 1; i++) { const k = (j * V1 + i) * 3; A.push(lit([nor[k], nor[k + 1], nor[k + 2]])); B.push(lit(relAt(n.x + i * 100, n.z + j * 100))); }
  }
  const mean = A.reduce((p, v, k) => p + B[k] - v, 0) / A.length, rms = Math.sqrt(A.reduce((p, v, k) => p + (B[k] - v) ** 2, 0) / A.length);
  assert.ok(Math.abs(mean) < 0.012 && rms < 0.07, `the light changes by ${mean.toFixed(3)} on average, ${rms.toFixed(3)} rms`);
  assert.ok(sd(B) > 0.94 * sd(A), `contrast ${sd(A).toFixed(3)} near, ${sd(B).toFixed(3)} from the relief`);
  // what the mesh of L4 has left of it over the same ground
  const { n: far } = sim.node(4, ix0 >> 3, iz0 >> 3), fn = far.mesh.geometry.attributes.normal.array, C = [];
  for (let j = 0; j < V1; j++) for (let i = 0; i < V1; i++) { const x = far.x + i * 800, z = far.z + j * 800, k = (j * V1 + i) * 3; if (x >= map.X0 + ix0 * 3200 && x < map.X0 + (ix0 + 4) * 3200 && z >= map.Z0 + iz0 * 3200 && z < map.Z0 + (iz0 + 4) * 3200) C.push(lit([fn[k], fn[k + 1], fn[k + 2]])); }
  assert.ok(C.length === 256 && sd(C) < 0.8 * sd(B), `the mesh of L4 has ${sd(C).toFixed(3)}: is the relief still needed?`);
});

// the data the drop limit of heliGround() rests on: the platforms of the two airfield heliports are kerbs (under 0.9 m all
// round, though over 0.5 m on their low side), Kredarica's is a real drop
test('the airfield heliports\' platforms stand less than 0.9 m over the ground at their rim, Kredarica\'s several metres', () => {
  const sim = load(['ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'cropAt', 'chAt', 'hash2', 'vn', 'clamp', 'leafH', 'LS', 'groundH', 'padTop', 'PADS'], realMap());
  const step = {};
  for (const p of sim.PADS) {
    let hi = -1e9, lo = 1e9;
    for (let k = 0; k < 72; k++) for (const out of [0.05, 0.6, 2]) { const a = (k * Math.PI) / 36, s = p.h - sim.groundH(p.x + Math.cos(a) * (p.r + out), p.z + Math.sin(a) * (p.r + out)); hi = Math.max(hi, s); lo = Math.min(lo, s); }
    step[p.icao] = { hi, lo };
  }
  const say = Object.entries(step).map(([k, s]) => `${k} ${s.lo.toFixed(2)} to ${s.hi.toFixed(2)} m`).join(', ');
  assert.ok(step['H:LUCKO'].hi > 0.5 && step['H:LUCKO'].hi < 0.9 && step['H:BRNIK'].hi > 0.5 && step['H:BRNIK'].hi < 0.9, say);
  assert.ok(step['H:KRED'].hi > 3, say);
  console.log('   rim steps: ' + say);
});
