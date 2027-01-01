// Terrain: the ground height the physics and the trees use is the ground that is drawn, trees grow only on the map, and
// every runway lies on its ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { index, load, quality, three } from './harness.mjs';

// A leaf terrain node (L = 0) built by the game's own buildNode, with its ring of skirt vertices and the shared index
// buffer made by the code of index.html between the declarations of `ring` and `sharedIdx` (load() compiles declarations
// only, so it would leave both arrays empty). Returns the loaded code and the node, whose mesh is the drawn ground.
async function leafNode(leafH, X0, Z0, ix, iz) {
  const THREE = await three(), { NQ, V1 } = load(['NQ']), { src, main } = index();
  const ring = [], fill = src.slice(main.byName.get('ring').to, main.byName.get('sharedIdx').from);
  const idxArr = new Function('NQ', 'V1', 'ring', `${fill}\nreturn idxArr;`)(NQ, V1, ring);
  const sim = load(['NQ', 'nodes', 'getNode', 'c3', 'lc4', 'clamp', 'buildNode', 'buildNodeG', 'LS', 'groundH'], {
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

// B5 again, for the trees: a group is sheared to the slope of the ground under it, which treeCell takes from groundS
test('groundS is groundH, with the slope of the triangle of the drawn mesh the point lies on', async () => {
  const leafH = (x, z) => 300 + 40 * Math.sin(x / 170) * Math.cos(z / 130) + 6 * Math.sin(x / 23 + z / 31);
  const sim = load(['LS', 'groundH', 'groundS'], { X0: -1000, Z0: -3000, leafH }), o = [0, 0];
  let n = 0;
  for (let z = -2990; z < -2600; z += 7.3) for (let x = -990; x < -600; x += 6.1) {
    const h = sim.groundS(x, z, o), fx = ((x + 1000) / 50) % 1, fz = ((z + 3000) / 50) % 1;
    assert.equal(h, sim.groundH(x, z));
    // well inside a triangle (off the cell's edges and both diagonals): the plane through the point is the mesh for half a metre round
    if (Math.min(fx, fz, 1 - fx, 1 - fz, Math.abs(fx - fz), Math.abs(fx + fz - 1)) < 0.03) continue;
    n++;
    assert.ok(Math.abs(o[0] - (sim.groundH(x + 0.5, z) - sim.groundH(x - 0.5, z))) < 1e-9, `slope to the east at (${x}, ${z})`);
    assert.ok(Math.abs(o[1] - (sim.groundH(x, z + 0.5) - sim.groundH(x, z - 0.5))) < 1e-9, `slope to the south at (${x}, ${z})`);
  }
  assert.ok(n > 2000, `${n} points`);
});

// a small map, 3600 m by 4000 m: from its middle the tree chunks beyond all four edges are within TREE_R (3400 m);
// the east edge cuts a chunk of 800 m in two, as the south edge of the real map does
const MAP = { X0: -2000, Z0: 1000, W: 36, H: 40, CELL: 100 };

// B7: updateTrees built chunks beyond the map edges (updateHouses does not), where no terrain is drawn west and north
test('tree chunks are built only on the map', () => {
  const { X0, Z0, W, H, CELL } = MAP, built = [];
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TRU', 'treeChunks', 'TREE_MOVE', 'treeSort', 'tDL', 'updateTrees'], {
    ...quality(false), X0, Z0, W, H, CELL, TREE_LOD: 920, TREE_LOD2: 1680, scene: { remove() {} }, TU: { uTreeR: { value: 1 }, uTreeK: { value: 0 } },
    // builds nothing, only notes which chunk it was asked for
    treeGen: function* (ci2, cj2) { built.push([ci2, cj2]); return [0, 1, 2, 3, 4, 5].map(() => ({ visible: false, dispose() {} })); },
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
test('trees grow only inside the map, and none can be hit beyond its edges', async () => {
  const { X0, Z0, W, H, CELL } = MAP, XM = X0 + W * CELL, ZM = Z0 + H * CELL;
  // forest everywhere, as beyond the edges of the real map, where the land cover is clamped to the edge cells
  const sim = load(['clamp', 'sstep', 'hash2', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'treeTurn', 'treeCell', 'tcCache', 'treeHit'], {
    THREE: await three(), ...quality(false), X0, Z0, XM, ZM, CELL, treeAt: () => 1, woodAt: () => 1, conAt: () => 0.5, chAt: () => 20, watAt: () => 0, flatAt: () => 0,
    urbAt: () => 0, roadAt: () => 0, groundS: (x, z, o) => { o[0] = o[1] = 0; return 300; }, zgOcc: () => false, padAt: () => null, roadBlk: () => 0, zgAny: () => false,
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

const LEVELS = [['phone', quality(true)], ['desktop', quality(false)], ['low graphics', quality(true, 'low')]];
// A chunk of trees appeared whole in the frame it was built, 1.5 to 3 km away, and all trees went in one frame at 1500 m.
// Now they grow in on a circle round the camera (TRU.r) that never reaches into a chunk that is not built yet
for (const [what, q] of LEVELS) test(`trees grow in on a circle that holds only built chunks (${what})`, () => {
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TRU', 'treeSize', 'treeChunks', 'TREE_MOVE', 'treeSort', 'tDL', 'updateTrees'], {
    ...q, X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, TREE_LOD: 1000, TREE_LOD2: 1700, scene: { remove() {} }, camera: { position: { x: 0, z: 0 } }, TU: { uTreeR: { value: 1 }, uTreeK: { value: 0 } },
    treeGen: function* () { for (let k = 0; k < 4; k++) yield; return [0, 1, 2, 3, 4, 5].map(() => ({ visible: false, dispose() {} })); },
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
  assert.ok(TREE_V > (q.GQ ? 1700 : 1200), 'at least 1.7 km of trees, 1.2 km at the low level');
  assert.equal(sim.treeSize(p.x + Math.min(1000, 0.78 * TREE_V), p.z), 1); assert.equal(sim.treeSize(p.x, p.z + TREE_V), 0);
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

// The tree shader: what it draws is what treeSize() says, and in snow weather the tops are white at every level of detail
test('trees shrink on the graphics card as treeSize says, and carry snow on top', async () => {
  const THREE = await three(), TU = { uSnow: { value: 0 }, uSnowH: { value: 4000 }, uTreeR: { value: 1 }, uTreeK: { value: 0 }, uDetW: { value: null }, uDetM: { value: new THREE.Vector4(0.5, 0.5, 0.5, 0.5) } };
  const sim = load(['clamp', 'sstep', 'hash2', 'treeGeo', 'standGeo', 'TRU', 'treeSize', 'treeMat'], { THREE, TU, ...quality(true), camera: { position: { x: 100, z: -50 } } });
  const { src } = index(), head = 'treeMat.onBeforeCompile = ', a = src.indexOf(head) + head.length, sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  new Function('THREE', 'TRU', 'TU', `return ${src.slice(a, src.indexOf('\n  };', a) + 4)}`)(THREE, sim.TRU, TU)(sh);
  assert.equal(sh.uniforms.uTreeR, sim.TRU.r); assert.equal(sh.uniforms.uTreeK, sim.TRU.k); assert.equal(sh.uniforms.uSnow, TU.uSnow); assert.equal(sh.uniforms.uSnowH, TU.uSnowH);
  // the circle the trees grow in on is the one the terrain's shader reads, to draw the forest floor under them
  assert.equal(sim.TRU.r, TU.uTreeR); assert.equal(sim.TRU.k, TU.uTreeK);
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
  // [spruces, broadleaves] near, further off and far
  const W = [0, 1, 2].map((l) => [white(sim.standGeo(true, l)), white(sim.standGeo(false, l))]);
  const all = W.map(([c, b], l) => `level ${l}: spruces ${c.toFixed(2)}, broadleaves ${b.toFixed(2)}`).join('; ');
  // Spruces are about as white at every level. Broadleaves are white all over near by, and less so step by step further off (the
  // tents and the mound have long green skirts): towards the ground beyond the trees, where a forest keeps 55 % of its snow
  for (const l of [1, 2]) assert.ok(Math.abs(W[l][0] - W[0][0]) < 0.12, `the models of spruces are about as white at every level: ${all}`);
  assert.ok(W[0][1] > 0.9 && W[0][1] - W[1][1] > -0.02 && W[0][1] - W[1][1] < 0.2 && W[1][1] - W[2][1] > -0.02 && W[1][1] - W[2][1] < 0.22 && W[2][1] > 0.55, `broadleaves, from all white near by down in steps: ${all}`);
  assert.ok(W.every(([c, b]) => c > 0.25 && c < 0.8 && b > 0.5), all);
  // stems and the dark undersides of crowns and of spruces stay bare
  for (const g of [sim.standGeo(true, 0), sim.standGeo(false, 0)]) {
    const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color; let n = 0;
    for (let i = 0; i < P.count; i++) if (N.getY(i) < -0.5 || P.getY(i) < 0.01 || C.getX(i) !== C.getY(i)) { n++; assert.equal(ss(e0, e1, C.getX(i) + up * P.getY(i)), 0); }
    assert.ok(n >= 7, `${n} such vertices`);
  }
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
async function terrainSim(map, clock = performance) {
  const THREE = await three(), { NQ, V1 } = load(['NQ']), { src, main } = index();
  const after = (a, b) => src.slice(main.byName.get(a).to, main.byName.get(b).from);
  const ring = [], idxArr = new Function('NQ', 'V1', 'ring', `${after('ring', 'sharedIdx')}\nreturn idxArr;`)(NQ, V1, ring);
  const sim = load(['ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'treeAt', 'chAt', 'cropAt', 'typAt', 'seaAt', 'hash2', 'vn', 'clamp', 'sstep', 'leafH', 'mips', 'mipH',
    'lin', 'hx', 'PAL', 'mix3', 'lc4', 'tcol', 'tcolG', 'waterH', 'NQ', 'nodes', 'getNode', 'c3', '_nb', 'nodeBlur', 'hB', 'buildNode', 'buildNodeG', 'groundH', 'LS',
    'TOPL', 'LEAF', 'SPLIT', 'frameNo', 'drawn', 'selectNode', 'nJob', 'NT', 'updateTerrain', 'primeTerrain'], {
    THREE, ...map, performance: clock, ...quality(true), XM: map.X0 + map.W * map.CELL, ZM: map.Z0 + map.H * map.CELL, ring, sharedIdx: new THREE.BufferAttribute(new Uint16Array(idxArr), 1),
    tMat: undefined, tGroup: { add() {}, remove() {} },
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
  const rock = (L, list) => { let s = 0, c = 0; for (const [ix, iz] of list) { const { lc2 } = sim.node(L, ix, iz); for (let j = 0; j < V1 - 1; j++) for (let i = 0; i < V1 - 1; i++) { s += lc2[(j * V1 + i) * 4]; c++; } } return s / c / 255; };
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
        assert.equal(a.lc2[ka * 4], o.lc2[kb * 4], `L${L}: rock at edge vertex ${t}`);
      }
    }
  }
});

// The shader draws meadows as parcels, but not on an airfield, whose grass is one mown lawn. So the land cover's airfield flag
// goes to the shader with every vertex: lc2 is four bytes, rock, shelter, airfield, and one to spare
test('the share of an airfield reaches the terrain shader with the vertices, at every level, on the skirt, and the same along a shared edge', async () => {
  // a strip of airfield 2 km wide from x = 3 km to x = 20 km: it crosses the edges of the nodes of every level tried here
  const map = synthMap(320, 320, () => 380);
  for (let j = 40; j < 60; j++) for (let i = 30; i < 200; i++) map.LDw[j * map.W + i] |= 4;
  const sim = await terrainSim(map), V1 = sim.V1, NQ = V1 - 1;
  const at = (L, x, z) => { const s = 50 * 2 ** L, size = NQ * s, { n, lc2 } = sim.node(L, Math.floor(x / size), Math.floor(z / size)); return lc2.subarray(4 * (((z - n.z) / s) * V1 + (x - n.x) / s)).slice(0, 4); };
  for (let L = 0; L <= 3; L++) {
    const on = at(L, 8000, 4800), off = at(L, 8000, 12000);
    assert.equal(sim.node(L, 0, 0).lc2.length % 4, 0); assert.equal(sim.node(L, 0, 0).n.mesh.geometry.attributes.lc2.itemSize, 4);
    assert.deepEqual([on[0], on[1], on[2]], [0, 255, 255], `L${L}: in the middle of the airfield: no rock, open, all airfield`);
    assert.deepEqual([off[0], off[1], off[2]], [0, 255, 0], `L${L}: far from it: none`);
    // its border is soft over the width of a cell, as flatAt has it
    const b = at(L, 8000, 4000)[2]; assert.ok(b > 60 && b < 200, `L${L}: on the airfield's border: ${b}`);
  }
  for (let L = 1; L <= 3; L++) {
    const iz = Math.floor(4800 / (NQ * 50 * 2 ** L)), a = sim.node(L, 0, iz), b = sim.node(L, 1, iz); let some = 0;   // the row of nodes the strip runs through
    for (let t = 0; t < V1; t++) { const ka = t * V1 + V1 - 1, kb = t * V1; for (let q = 0; q < 3; q++) assert.equal(a.lc2[ka * 4 + q], b.lc2[kb * 4 + q], `L${L}: byte ${q} at edge vertex ${t}`); some += a.lc2[ka * 4 + 2]; }
    assert.ok(some > 255, `L${L}: the airfield crosses the shared edge`);
    // the skirt hangs from the edge with the edge's own values
    sim.ring.forEach((e, r) => { for (let q = 0; q < 3; q++) assert.equal(a.lc2[(V1 * V1 + r) * 4 + q], a.lc2[e * 4 + q]); });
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

// ------------------------------------------------------------------ rivers
// rvBuild() and rvDraw() over a map: { W, H, CELL, X0, Z0, hgt, LDw }, with the pieces of the rivers as objects
const RVN = ['RVT', 'RVNX', 'RVNZ', 'rvBuild', 'rvDraw', 'bicubic', 'cub', 'hA', 'ci', 'cj', 'clamp'];
function rivers(m) {
  const sim = load(RVN, { ...m, RV: null });
  sim.RV = sim.rvBuild();
  const { P } = sim.RV, L = [];
  for (let k = 0; k < P.length; k += 7) L.push({ ax: P[k], az: P[k + 1], bx: P[k + 2], bz: P[k + 3], cx: P[k + 4], cz: P[k + 5], w: Math.abs(P[k + 6]) });
  return { sim, L, len: (f) => L.filter(f).reduce((s, p) => s + Math.hypot(p.cx - p.ax, p.cz - p.az), 0) };
}
// a map of w x h cells; wet(i, j) the share of water in 1/15, typ(i, j) 1 lake, 2 sea
function wetMap(w, h, wet, typ = () => 0, high = () => 200) {
  const hgt = new Int16Array(w * h), LDw = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { hgt[j * w + i] = high(i, j); LDw[j * w + i] = (wet(i, j) << 4) | typ(i, j); }
  return { W: w, H: h, CELL: 100, X0: 0, Z0: 0, hgt, LDw };
}
// which pieces hang together: the root of the piece nearest to a point, and how far that is
function joined(L) {
  const up = new Map(), key = (x, z) => `${x.toFixed(1)},${z.toFixed(1)}`, root = (k) => { while (up.get(k) !== k) k = up.get(k); return k; }, add = (k) => { if (!up.has(k)) up.set(k, k); return root(k); };
  for (const p of L) { const a = add(key(p.ax, p.az)); for (const q of [key(p.bx, p.bz), key(p.cx, p.cz)]) { const b = add(q); if (b !== root(a)) up.set(b, root(a)); } }
  return (x, z) => { let b = null, d = 1e18; for (const p of L) { const e = Math.hypot(p.bx - x, p.bz - z); if (e < d) { d = e; b = p; } } return { root: b && root(key(b.ax, b.az)), d, w: b && b.w }; };
}

test('a river narrower than a cell is one unbroken line, also across the diagonal, as wide as the water in the cells', () => {
  // diagonal steps of 4/15 with 2/15 beside them; two rows of 7/15 that share a river between them; one row of 6/15
  const { L } = rivers(wetMap(60, 60, (i, j) => (i >= 5 && i <= 45 && j === i ? 4 : i >= 5 && i <= 45 && j === i + 1 ? 2 : i >= 5 && i <= 50 && (j === 53 || j === 54) && j > i + 2 ? 7 : j === 4 && i > 15 && i < 55 ? 6 : 0)));
  const at = joined(L), d0 = at(1000, 1040), d1 = at(4000, 4040);
  assert.ok(d0.d < 90 && d1.d < 90 && d0.root === d1.root, `the diagonal river is broken: ${JSON.stringify([d0, d1])}`);
  assert.ok(d0.w > 22 && d0.w < 36, `a diagonal river of 40 m2 per metre of 141 is ${d0.w} m wide`);   // 6/15 of a hectare per 141 m: 28 m
  const two = at(2500, 5400), one = at(3500, 450);
  assert.ok(two.d < 60 && two.w > 85 && two.w < 100, `two rows of 7/15: ${JSON.stringify(two)}`);
  assert.ok(L.filter((p) => p.bz > 5000 && p.bx > 1000 && p.bx < 4500).every((p) => Math.abs(p.bz - 5400) < 25), 'a river split between two rows is not on their common edge');
  assert.ok(one.d < 60 && Math.abs(one.w - 40) < 3, `one row of 6/15: ${JSON.stringify(one)}`);
});

test('a river runs on into a lake and into the sea, and closes a gap of a cell or two', () => {
  const lake = (i, j) => i >= 20 && i <= 30 && j >= 5 && j <= 15, sea = (i) => i >= 50;
  const { L } = rivers(wetMap(70, 40, (i, j) => (lake(i, j) || sea(i) ? 15 : j === 10 && i > 4 && i < 50 && i !== 38 && i !== 39 ? 4 : 0), (i, j) => (lake(i, j) ? 1 : sea(i) ? 2 : 0), () => 1));
  const x0 = Math.max(...L.filter((p) => p.bx < 2300).flatMap((p) => [p.ax, p.cx])), x1 = Math.max(...L.flatMap((p) => [p.ax, p.cx]));
  assert.ok(x0 > 2150 && x0 < 2500, `the river ends at x = ${x0}, the lake begins at 2000`);
  assert.ok(x1 > 5080 && x1 < 5400, `the river ends at x = ${x1}, the sea begins at 5000`);
  const at = joined(L), a = at(3500, 1050), b = at(4500, 1050);
  assert.equal(a.root, b.root, 'the gap of two cells is still there');
  // nothing is drawn along the shores or across the lake
  assert.ok(L.every((p) => Math.abs(p.bz - 1050) < 40), 'something else than the river is drawn');
});

test('marshes, ponds and the shade of cliffs are no rivers', () => {
  const marsh = rivers(wetMap(40, 40, (i, j) => (i >= 10 && i < 24 && j >= 10 && j < 24 ? 6 : 0)));
  assert.equal(marsh.L.length, 0, 'a marsh has rivers in it');
  assert.equal(rivers(wetMap(30, 30, (i, j) => (i >= 10 && i < 12 && j >= 10 && j < 12 ? 9 : 0))).L.length, 0, 'a pond of two cells is a river');
  // the same row of wet cells on flat ground and up a slope of 20 %
  const row = (i, j) => (j === 15 && i > 5 && i < 25 ? 6 : 0);
  assert.ok(rivers(wetMap(30, 30, row)).L.length > 10);
  assert.equal(rivers(wetMap(30, 30, row, () => 0, (i) => 500 + 20 * i)).L.length, 0, 'a river climbs a slope of 20 %');
  assert.equal(rivers(wetMap(30, 30, row, () => 0, (i) => 500 + 12 * i)).L.length, 0, 'a river climbs a slope of 12 %');
});

test('on the real map the rivers are unbroken, about as wide as they are, and in their valleys', () => {
  const m = realMap(), { L, len, sim } = rivers(m), at = joined(L), one = (name, ...pts) => {
    const r = pts.map(([x, z]) => at(x, z)); r.forEach((q, k) => assert.ok(q.d < 700, `${name}: no river within ${q.d.toFixed(0)} m of ${pts[k]}`));
    assert.ok(r.every((q) => q.root === r[0].root), `${name} is broken between ${pts.map((p, k) => `${p} (${r[k].root})`).join(' and ')}`);
    return r;
  };
  const sava = one('the Sava from Radovljica to Kranj', [-61851, -15260], [-47521, -5546])[1];
  one('the Sava from Tacen to Zidani Most', [-37953, 7422], [-33578, 9262], [-10039, 12435], [8045, 3464]);
  const drava = one('the Drava from Dravograd\'s side to Maribor', [19956, -49772], [49445, -47409])[1];
  one('the Mura from Radgona to Lendava', [73950, -63749], [84255, -56276], [102245, -48676]); one('the Kolpa to Metlika', [12058, 73527], [30336, 57541]); one('the Krka', [18648, 38320], [27348, 30783]);
  one('the Soca at Tolmin', [-95456, 4004], [-94850, 4201]);
  assert.ok(sava.w > 35 && sava.w < 80, `the Sava at Kranj is ${sava.w} m wide`); assert.ok(drava.w > 90 && drava.w < 220, `the Drava at Maribor is ${drava.w} m wide`);
  // no web of channels in the marsh of Cerkniško jezero (12 square km)
  assert.ok(len((p) => Math.hypot(p.bx + 42000, p.bz - 46500) < 2000) < 3000);
  // no steep piece to speak of, along the river or across it (rise over 40 m)
  let along = 0, across = 0, n = 0;
  for (const p of L) {
    const l = Math.hypot(p.cx - p.ax, p.cz - p.az); if (l < 60) continue;
    const ux = (p.cx - p.ax) / l * 20, uz = (p.cz - p.az) / l * 20; n++;
    if (Math.abs(sim.bicubic(p.cx, p.cz) - sim.bicubic(p.ax, p.az)) > 0.12 * l) along++;
    if (Math.abs(sim.bicubic(p.bx - uz, p.bz + ux) - sim.bicubic(p.bx + uz, p.bz - ux)) > 6) across++;
  }
  console.log(`   ${L.length} pieces, ${(len(() => true) / 1000).toFixed(0)} km; ${(100 * along / n).toFixed(2)} % steeper than 12 % along, ${(100 * across / n).toFixed(2)} % steeper than 15 % across`);
  assert.ok(along < 0.01 * n && across < 0.025 * n, `${along} and ${across} of ${n} pieces are steep along or across`);
  // rvDraw looks 500 m round a square: no piece reaches further from its control point
  assert.ok(L.every((p) => Math.max(Math.hypot(p.ax - p.bx, p.az - p.bz), Math.hypot(p.cx - p.bx, p.cz - p.bz)) + p.w / 2 < 500));
});

test('a slot of the road atlas gets its rivers before its roads, every piece that touches it, and roads close over them', () => {
  const ops = [], g = { set globalCompositeOperation(v) { this.op = v; }, get globalCompositeOperation() { return this.op; }, fillRect() { ops.push(['fill']); }, beginPath() { this.n = []; }, moveTo(x, y) { this.n.push([x, y]); }, lineTo() {}, quadraticCurveTo() {}, stroke() { ops.push([this.op, this.n, this.lineWidth]); } };
  const m = wetMap(60, 60, (i, j) => (j === 30 && i > 4 && i < 56 ? 6 : 0)), road = { c: 2, p: new Float32Array([2560, 2000, 2560, 4000]), x0: 2560, x1: 2560, z0: 2000, z1: 4000 };
  const sim = load([...RVN, 'rdDraw', 'rdDrawG', 'RWD'], { ...m, RV: null, RDS: { TS: 2048, x0: 0, z0: 0 }, rdTile: (i, j) => (i === 1 && j === 1 ? [road] : null), performance: { now: () => 0 } });
  sim.RV = sim.rvBuild();
  sim.rdDraw(g, 2560, 3072 - 256, 512, 256);
  const kinds = ops.map((o) => o[0]), last = kinds.lastIndexOf('destination-out'), first = kinds.indexOf('lighten');
  assert.ok(kinds[0] === 'fill' && last > 0 && first > last, `drawn in this order: ${kinds}`);
  assert.equal(ops[last][2], 20, 'a river 40 m wide at 2 m per pixel');
  // the river goes through at z = 3050: pieces on both sides of the slot's edges are among those drawn
  const xs = ops.filter((o) => o[0] === 'destination-out').flatMap((o) => o[1].map((p) => p[0]));
  assert.ok(Math.min(...xs) < 0 && Math.max(...xs) > 200 && ops.filter((o) => o[0] === 'destination-out').every((o) => o[1].every((p) => Math.abs(p[1] - 117) < 2)));
  // no river far from the water
  ops.length = 0; sim.rdDraw(g, 2560, 4608, 512, 256); assert.ok(!ops.some((o) => o[0] === 'destination-out'));
});

// the lambert shaders of three after the onBeforeCompile hook of the material `name`, run as it stands in index.html with `env`
async function hooked(name, env) {
  const THREE = await three(), { src } = index(), head = `${name}.onBeforeCompile = `, a = src.indexOf(head) + head.length;
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  assert.ok(a >= head.length, `${name} has a hook`);
  new Function(...Object.keys(env), `return ${src.slice(a, src.indexOf('\n  };', a) + 4)}`)(...Object.values(env))(sh);
  return sh;
}

// The gable ends of the houses had the colour of the tiles. The shader tells them by their normals
test('the gable ends of a house are plaster, its two roof slopes tiles', async () => {
  const THREE = await three(), { src } = index(), sh = await hooked('roofMat', load(['snowTop', 'HOUK'], { TU: {} }));
  const g = new THREE.BufferGeometry(), a = src.indexOf("roofG.setAttribute('position'");
  new Function('THREE', 'roofG', src.slice(a, src.indexOf('roofG.computeVertexNormals();', a) + 29))(THREE, g);
  const gable = new Function('step', 'abs', 'normal', `return ${/vGab = (.*?);/.exec(sh.vertexShader)[1]};`), P = g.attributes.position, N = g.attributes.normal;
  let slopes = 0, ends = 0;
  for (let v = 0; v < P.count; v += 3) {
    const k = [0, 1, 2].map((i) => gable((e, x) => (x < e ? 0 : 1), Math.abs, { x: N.getX(v + i), y: N.getY(v + i), z: N.getZ(v + i) })), end = Math.abs(P.getX(v)) === 0.5 && P.getX(v) === P.getX(v + 1) && P.getX(v) === P.getX(v + 2);
    assert.deepEqual(k, end ? [1, 1, 1] : [0, 0, 0], `triangle ${v / 3}`); if (end) ends++; else slopes++;
  }
  assert.deepEqual([slopes, ends], [4, 2]);
  for (const s of [sh.vertexShader, sh.fragmentShader]) assert.equal(s.split('varying float vGab;').length, 2);
  assert.match(sh.fragmentShader, /#include <color_fragment>\s+diffuseColor\.rgb = mix\(diffuseColor\.rgb, vec3\(0\.80, 0\.75, 0\.68\), vGab\);/);
});

// Snow on buildings was the glow of the houses' roofs alone: unlit, on the gables too, and also far below the snow line, where
// the ground and the trees are green; churches, blocks of flats, castles, bridges and hangars stayed bare
test('snow lies on every roof, above the snow line, not on walls and spires', async () => {
  const { src } = index(), ss = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };
  const TU = { uSnow: { value: 0 }, uSnowH: { value: 4000 } }, env = load(['snowTop', 'HOUK'], { TU, NIGHT: { value: 0 } }), hooks = {};
  const lie = async (name) => {
    let sh;
    if (name === 'roofDark') { sh = { uniforms: {}, vertexShader: (await three()).ShaderLib.lambert.vertexShader, fragmentShader: (await three()).ShaderLib.lambert.fragmentShader }; new Function('snowTop', 'sh', /roofDark\.onBeforeCompile = \(sh\) => (.*;)/.exec(src)[1])(env.snowTop, sh); }
    else sh = await hooked(name, env);
    assert.equal(sh.uniforms.uSnow, TU.uSnow); assert.equal(sh.uniforms.uSnowH, TU.uSnowH);
    for (const s of [sh.vertexShader, sh.fragmentShader]) assert.equal(s.split('varying float vSn;').length, 2, name);
    const V = sh.vertexShader, F = sh.fragmentShader, at = F.indexOf('vec3(0.86, 0.89, 0.93), vSn)');
    assert.ok(V.indexOf('uniform float uSnowH') < V.indexOf('vSn = ') && at > 0 && at < F.indexOf('#include <lights_lambert_fragment>'), `${name}: before the light`);
    const f = new Function('smoothstep', 'step', 'mix', 'abs', 'max', 'uSnow', 'uSnowH', 'snY', 'normal', 'color', `return ${/vSn = (.*);/.exec(V)[1]};`);
    // slope in degrees (along z, as on the houses), height, snow line
    return (deg, y = 500, line = -400, snow = 1, hex = 0x8b3f2d) => f(ss, (e, x) => (x < e ? 0 : 1), (a, b, t) => a + (b - a) * t, Math.abs, Math.max, snow, line, y, { x: 0, y: Math.cos(deg / 57.29578), z: Math.sin(deg / 57.29578) }, lin(hex));
  };
  const lin = (h) => { const c = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return { r: c((h >> 16) / 255), g: c(((h >> 8) & 255) / 255), b: c((h & 255) / 255) }; };
  for (const name of ['wallMat', 'roofMat', 'zgMat', 'roofDark']) hooks[name] = await lie(name);
  for (const [name, f] of Object.entries(hooks)) {
    const roof = name === 'roofMat' ? 38 : 0;
    assert.equal(f(roof, 500, 4000, 0), 0, `${name}: none in summer`);
    assert.ok(f(roof) > 0.85, `${name}: a roof in the snow weather`);
    assert.equal(f(roof, 500, 900), 0, `${name}: green under the snow line`); assert.ok(f(roof, 1100, 900) > 0.85);
    if (name !== 'roofMat') assert.equal(f(90), 0, `${name}: none on walls`);
  }
  // every roof colour of the churches and tall buildings takes it all, their spires (69 degrees) none; a road on a bridge less
  for (const list of ['RFF', 'CHR']) for (const m of new RegExp(`${list} = \\[(.*?)\\]`).exec(src)[1].split(', ')) assert.ok(hooks.zgMat(list === 'RFF' ? 0 : 40, 500, -400, 1, Number(m)) > 0.85, `${list} ${m}`);
  assert.equal(hooks.zgMat(69), 0); assert.ok(Math.abs(hooks.zgMat(0, 500, -400, 1, 0x4f5256) - 0.92 * 0.4) < 0.01);
  assert.ok(!src.includes('roofMat.emissive'), 'and no roof glows');
});

// Squares of 1.6 km full of houses appeared and went at once, 2 to 5 km away, and beyond them a town was a grey patch. Now the
// houses rise on a circle round the camera that never reaches into a chunk that is not built yet, as the trees do
for (const [what, q] of LEVELS) test(`houses rise on a circle that holds only built chunks (${what})`, () => {
  let now = 0; const gone = [], TU = { uHouR: { value: 1 }, uHouK: { value: 0 } };
  const sim = load(['sstep', 'clamp', 'BL_CH', 'hDL', 'hJob', 'updateHouses'], {
    ...q, TU, X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, performance: { now: () => now }, scene: { remove(m) { gone.push(m); } },
    houseGen: function* () { for (let k = 0; k < 6; k++) yield; return [0, 1].map(() => ({ visible: false, dispose() {} })); },
  });
  const { BL_CH: CH, BL_R, houses } = sim, R = TU.uHouR, p = { x: 20300, z: 20450 }, dt = 1 / 60;
  const near = (i, j) => Math.hypot(Math.max(i * CH - p.x, 0, p.x - (i + 1) * CH), Math.max(j * CH - p.z, 0, p.z - (j + 1) * CH));
  const check = (what) => {
    const n = Math.ceil(BL_R / CH) + 1, i0 = Math.floor(p.x / CH), j0 = Math.floor(p.z / CH);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) {
      const t = houses.get(i * 10000 + j), d = near(i, j);
      if (!t) assert.ok(d >= R.value - 1 - 1e-6, `${what}: chunk (${i}, ${j}) is not built, ${d.toFixed(0)} m away, houses shown to ${R.value.toFixed(0)} m`);
      else for (const m of t.ims) assert.equal(m.visible, d < R.value, `${what}: chunk (${i}, ${j}), ${d.toFixed(0)} m away, houses shown to ${R.value.toFixed(0)} m`);
    }
  };
  for (let k = 0, was = 1; k < 1500; k++, was = R.value) { sim.updateHouses(p, 100, dt); check(`frame ${k}`); assert.ok(R.value - was <= 800 * dt + 1e-6, 'widens smoothly'); }
  assert.equal(R.value, BL_R, 'standing still, the circle opens fully');
  for (let k = 0; k < 2400; k++) { p.x += 250 * dt; p.z += 90 * dt; sim.updateHouses(p, 100, dt); check(`flying, frame ${k}`); assert.ok(R.value > BL_R - 200, `houses shown to ${R.value}`); }
  assert.ok(gone.length > 0 && houses.size < [30, 45, 85][q.GQ], `${houses.size} chunks are kept, those left behind are taken down`);
  p.x -= 14000; sim.updateHouses(p, 100, dt); check('after a jump'); assert.equal(R.value, 1);
  // from high up they sink before they are switched off
  for (const [agl, k] of [[3000, 1], [4150, 0.5], [4499, 0], [4600, 0]]) { sim.updateHouses(p, agl, dt); assert.ok(Math.abs(TU.uHouK.value - k) < 1e-3, `${TU.uHouK.value} at ${agl} m`); }
  assert.ok([...houses.values()].every((t) => t.ims.every((m) => !m.visible)), 'none is drawn at 4600 m');
});

test('walls and roofs sink together, out of sight, and the ground takes the colour of the houses that are not drawn', async () => {
  const { src } = index(), TU = { uHouR: { value: 1 }, uHouK: { value: 0 } }, env = load(['snowTop', 'HOUK', 'roofH'], { TU, NIGHT: { value: 0 } });
  const ss = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };
  const wall = await hooked('wallMat', env), roof = await hooked('roofMat', env);
  for (const sh of [wall, roof]) { assert.equal(sh.uniforms.uHouR, TU.uHouR); assert.equal(sh.uniforms.uHouK, TU.uHouK); assert.equal(sh.vertexShader.split('uniform float uHouR; uniform float uHouK;').length, 2); assert.ok(sh.vertexShader.includes(`float hK = ${env.HOUK}`)); }
  // how many metres each goes down at a share hK
  const w = /hSk = (.*?);\s+transformed\.y -= (.*?);/.exec(wall.vertexShader), r = /transformed\.y -= (.*?);/.exec(roof.vertexShader)[1];
  const down = (hK, sy) => { const hSk = new Function('max', 'hsc', `return ${w[1]};`)(Math.max, { y: sy }); return new Function('hK', 'hSk', 'hsc', `return ${w[2]};`)(hK, hSk, { y: sy }) * sy; };
  const downR = (hK, sy) => new Function('hK', 'length', `return ${r.replace('instanceMatrix[1].xyz', '')};`)(hK, () => sy) * sy;
  for (const hK of [0, 0.3, 0.8, 1]) for (let hh = 5; hh <= 9; hh++) for (const c of [0, 1]) assert.ok(Math.abs(down(hK, hh + 2) - downR(hK, 2 * env.roofH(12, c))) < 1e-9, `a house of ${hh} m at ${hK}`);
  assert.equal(down(1, 9), 0); assert.ok(down(0, 7) > 9 + env.roofH(12, 1), 'the highest ridge is under the ground'); assert.ok(down(0, 35) >= 35 - 1e-9, 'and so is a tall block');
  // the terrain's share is what the houses lack: hF = 1 - hK
  const hF = /hF = 1\.0 - (.*?);/.exec(src)[1];
  assert.equal(hF.replace('dH', 'distance(cameraPosition.xz, instanceMatrix[3].xz)'), env.HOUK);
  // seen from straight above it is the share of ground under tiled roofs that the generator builds (measured over eight towns)
  const a = src.indexOf('float ct = min(dH'), body = src.slice(a, src.indexOf('diffuseColor', a)).replace(/\bfloat /g, 'let ');
  const f = new Function('min', 'max', 'clamp', 'exp', 'dH', 'cameraPosition', 'vWP', 'vLC', 'n2', 'hF', 'near', `${body} return [cv, ws];`);
  const at = (ub, dH, y) => f(Math.min, Math.max, (x, lo, hi) => Math.min(Math.max(x, lo), hi), Math.exp, dH, { y }, { y: 0 }, { z: ub }, 0.75, 1, 1);
  for (const [ub, m] of [[0.2, 0.025], [0.4, 0.063], [0.6, 0.107], [0.8, 0.118], [1, 0.107]]) { const [cv, ws] = at(ub, 0, 3000); assert.ok(Math.abs(cv - m) < 0.01, `${cv.toFixed(3)} at ${ub}, built ${m}`); assert.equal(ws, 0); }
  assert.equal(at(0.05, 3000, 500)[0], 0, 'no tint on open land');
  for (const [d, y] of [[5000, 300], [9000, -50]]) { const [cv, ws] = at(1, d, y); assert.ok(cv > 0.3 && cv < 0.7 && ws > 0.5 && ws < 0.75, `from low down more of it, half walls: ${cv.toFixed(2)}, ${ws.toFixed(2)}`); }
});

// The long high viaducts were one mesh round the whole map and the skyline another: the camera was always inside their bounding
// spheres, so all 138 000 triangles were drawn in every frame. Now a mesh per region, made here from the real data as main() does it
test('the viaducts and the skyline are drawn by region: every triangle once, nothing outside a bounding sphere, most of them culled', async () => {
  const THREE = await three();
  const tiles = (f) => {
    const raw = new Uint8Array(inflateSync(readFileSync(new URL('../app/assets/' + f, import.meta.url)).subarray(8))), dv = new DataView(raw.buffer), NX = dv.getUint32(4, true), NZ = dv.getUint32(8, true);
    return { dv, NX, NZ, TS: dv.getUint32(12, true), x0: dv.getFloat32(16, true), z0: dv.getFloat32(20, true), offs: new Uint32Array(raw.buffer, 24, NX * NZ + 1), base: 24 + 4 * (NX * NZ + 1) };
  };
  const ZG = tiles('zgradbe.bin'), MSD = tiles('mostovi.bin'), map = realMap(), added = [];
  const sim = load(['clamp', 'sstep', 'hash2', 'fr1', 'hsh21', 'ci', 'hA', 'pA', 'cub', 'bicubic', 'bil', 'flatAt', 'watAt', 'cropAt', 'chAt', 'urbAt', 'leafH', 'vn', 'groundH', 'LS', 'surface', 'typAt', 'N8', 'C3', 'ZCONC', 'FAC', 'RFF', 'CTP', 'NOW', 'FLOOD',
    'ZGX', 'zgParse', 'zgBase', 'zgGeo', 'GB', 'gV', 'ccw', 'gWalls', 'gCap', '_ga', 'gPoly', 'gBox', 'gCyl', 'zgMeshOf', 'RWD', 'BRW', 'MST', 'brAt', '_bo', 'brWet', 'brGround', 'bss', 'brProf', 'BRC', 'BUP', 'bStrip', 'brGeo', 'FAR_TS', 'farMeshes'], {
    ...map, THREE, V3: (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), ZG, MSD, padList: [], rwList: [], scene: { add: (m) => added.push(m) }, zgMat: new THREE.MeshBasicMaterial(),
  });
  // the statement of main() that reads the bridges into MST (load() compiles declarations only), then the two lists
  const { src, main } = index(), d = main.byName.get('MST'), next = main.decls.find((x) => x.from >= d.to);
  new Function('MSD', 'MST', 'BRW', src.slice(d.to, next.from))(MSD, sim.MST, sim.BRW);
  const sky = [], far = [];
  for (let j = 0; j < ZG.NZ; j++) for (let i = 0; i < ZG.NX; i++) for (const q of sim.zgParse(i, j)) if (q.sky) sky.push(q);
  for (const list of sim.MST.values()) for (const q of list) if (q.fl || q.L >= 450) { const P = sim.brProf(q); if (q.fl || P.hmax >= 22) far.push(q); }
  assert.ok(sky.length > 100 && far.length > 150, `${sky.length} tall structures, ${far.length} viaducts`);
  // what one mesh of all of them has, and the regions
  const all = sim.GB(), Lp = [], Lq = []; for (const q of sky) sim.zgGeo(all, q); for (const q of far) sim.brGeo(all, q, Lp);
  const reg = sim.farMeshes(sky, far, Lq), tris = (m) => m.geometry.index.count / 3, total = all.i.length / 3;
  assert.ok(total > 1e5); assert.equal(reg.reduce((a, m) => a + tris(m), 0), total); assert.equal(added.length, reg.length); assert.equal(Lq.length, Lp.length);
  // the same corners as in the one mesh, bit for bit, and each within the sphere three culls its region by
  const sum = (a) => { let s = 0; for (const v of a) s += Math.fround(v); return s; }, v = new THREE.Vector3(); let ps = 0, top = 0;
  for (const m of reg) {
    const p = m.geometry.attributes.position, S = m.geometry.boundingSphere; ps += sum(p.array); assert.ok(m.frustumCulled && S.radius < 20000, `a region of ${S.radius} m`);
    for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k); top = Math.max(top, v.y); assert.ok(v.distanceTo(S.center) <= S.radius + 0.01); }
  }
  assert.ok(Math.abs(ps - sum(all.p)) < 1, `${ps} and ${sum(all.p)}`); assert.ok(top > 300);
  // all round from four places, as far as the camera ever sees: a small part of the triangles in a dozen calls
  const cam = new THREE.PerspectiveCamera(62, 2.1, 1, 84000), F = new THREE.Frustum(), M4 = new THREE.Matrix4(); let calls = 0, drawn = 0, worst = 0, n = 0;
  for (const nm of ['Ljubljana', 'Maribor', 'Koper', 'Celje']) for (let a = 0; a < 16; a++, n++) {
    const c = map.D.places.find((q) => (q.name ?? q.n) === nm); cam.position.set(c.x, 900, c.z); cam.rotation.set(0, (a * Math.PI) / 8, 0); cam.updateMatrixWorld(true);
    F.setFromProjectionMatrix(M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); let t = 0;
    for (const m of reg) if (F.intersectsObject(m)) { calls++; t += tris(m); }
    drawn += t; worst = Math.max(worst, t);
  }
  assert.ok(drawn / n < total * 0.2 && worst < total * 0.4 && calls / n < 15, `${(drawn / n).toFixed(0)} triangles in ${(calls / n).toFixed(1)} calls, at most ${worst} of ${total}`);
});

// The bottom of a house's walls lies 2 m under the ground, but it was drawn: two of the twelve triangles of every house
test('the walls of the houses have no bottom, and the other five faces are whole', async () => {
  const THREE = await three();
  const g = load(['boxG'], { THREE }).boxG;
  const { src, main } = index(), d = main.byName.get('boxG'), next = main.decls.find((x) => x.from >= d.to);
  new Function('boxG', src.slice(d.to, next.from))(g);
  const n = g.attributes.normal, faces = {};
  for (const i of g.index.array) { const k = [n.getX(i), n.getY(i), n.getZ(i)].map((c) => c + 0).join(); faces[k] = (faces[k] || 0) + 1; }
  assert.deepEqual(faces, { '1,0,0': 6, '-1,0,0': 6, '0,1,0': 6, '0,0,1': 6, '0,0,-1': 6 });
});

// The rivers are drawn unbroken, but to surface() 59 % of their length is dry land: an aircraft could stop in the middle of the Sava
const DRY = ['RVT', 'RVNX', 'RVNZ', 'rvBuild', 'rvAt', 'RWD', 'bicubic', 'cub', 'hA', 'pA', 'ci', 'cj', 'clamp', 'bil', 'flatAt', 'watAt', 'cropAt', 'chAt', 'urbAt', 'typAt', 'hash2', 'vn', 'leafH', 'LS', 'groundH', 'N8', 'surface'];
test('rvAt() finds the river as it is drawn: to its banks, not under a road, a runway or a platform', () => {
  const road = { c: 2, p: new Float32Array([2560, 2000, 2560, 4000]) }, rail = { c: 13, p: new Float32Array([4000, 2000, 4000, 4000]) };
  let rw = null, pad = null;
  const sim = load(DRY, { ...wetMap(60, 60, (i, j) => (j === 30 && i > 4 && i < 56 ? 6 : 0)), LB: new Uint8Array(3600), LCc: new Uint8Array(3600), rwList: [], padList: [], RV: null, RDS: {}, rdChains: () => [road, rail], runwayAt: () => rw, padAt: () => pad });
  sim.RV = sim.rvBuild();
  for (let x = 1000; x < 5000; x += 37) {   // 40 m wide, along z = 3050
    const over = Math.abs(x - 2560) < 5.25 || Math.abs(x - 4000) < 2.25;
    for (const [d, is] of [[0, true], [18, true], [-18, true], [22, false], [-22, false], [400, false]]) assert.equal(sim.rvAt(x, 3050 + d), is && !over, `at ${x}, ${d} m from the middle`);
  }
  assert.deepEqual([2555, 2560, 2565, 2566, 3999, 4001.5, 4003].map((x) => sim.rvAt(x, 3050)), [false, false, false, true, false, false, true]);
  rw = {}; assert.equal(sim.rvAt(3000, 3050), false); rw = null; pad = {}; assert.equal(sim.rvAt(3000, 3050), false); pad = null;
  sim.RDS = null; assert.equal(sim.rvAt(3000, 3050), false, 'without the road atlas no river is drawn');
});

test('on the real map every river that is drawn is water to the wheels, also where surface() has land', () => {
  const m = realMap(), sim = load(DRY, { ...m, rwList: [], padList: [], RV: null, RDS: {}, rdChains: () => [], runwayAt: () => null, padAt: () => null });
  const { P } = (sim.RV = sim.rvBuild()); let n = 0, dry = 0;
  for (let k = 0; k < P.length; k += 7 * 23) { const x = P[k] / 4 + P[k + 2] / 2 + P[k + 4] / 4, z = P[k + 1] / 4 + P[k + 3] / 2 + P[k + 5] / 4; n++; if (!sim.surface(x, z).water) dry++; assert.ok(sim.rvAt(x, z), `${x}, ${z}`); }
  assert.ok(dry > 0.4 * n, `only ${dry} of ${n} are land to surface(): is rvAt() still needed?`);
  // the Sava below Medvode, where the Cessna of the engine failure mission rolled to a stop, and the fields beside it
  assert.ok(!sim.surface(-37348, 7457).water && sim.rvAt(-37348, 7457));
  assert.ok(!sim.rvAt(-37348, 7757) && !sim.rvAt(-45000, -400));
});

// The width came from the water in the cells alone, and the band ran up to 27 m up the slope of a narrow valley. Across the whole
// width, where the terrain's own water (the share of over 0.45) does not show anyway
test('on the real map no river is painted up the side of its valley', () => {
  const m = realMap(), sim = load(DRY, { ...m, rwList: [], padList: [], RV: null, RDS: null, rdChains: () => [], runwayAt: () => null, padAt: () => null }), { P } = sim.rvBuild(), up = [];
  let len = 0;
  for (let k = 0; k < P.length; k += 7) {
    const l = Math.hypot(P[k + 4] - P[k], P[k + 5] - P[k + 1]); if (l < 20) continue;
    const ux = (P[k + 4] - P[k]) / l, uz = (P[k + 5] - P[k + 1]) / l, x = P[k] / 4 + P[k + 2] / 2 + P[k + 4] / 4, z = P[k + 1] / 4 + P[k + 3] / 2 + P[k + 5] / 4, h = Math.abs(P[k + 6]) / 2;
    let lo = 1e9, hi = -1e9; len += l;
    for (let i = -5; i <= 5; i++) { const X = x - uz * h * i / 5, Z = z + ux * h * i / 5, g = sim.groundH(X, Z); lo = Math.min(lo, g); if (sim.watAt((X - m.X0) / 100 - 0.5, (Z - m.Z0) / 100 - 0.5) < 0.45) hi = Math.max(hi, g); }
    up.push({ x, z, l, d: hi - lo });
  }
  const km = (t) => up.reduce((s, p) => s + (p.d > t ? p.l : 0), 0) / 1000, at = (x, z) => Math.max(...up.filter((p) => Math.hypot(p.x - x, p.z - z) < 150).map((p) => p.d));
  console.log(`   of ${(len / 1000).toFixed(0)} km over 5 m up the slope: ${km(5).toFixed(0)} km, over 10 m: ${km(10).toFixed(1)} km`);
  assert.ok(km(5) < 0.025 * len / 1000 && km(10) < 2 && km(15) === 0, `${km(5)} km over 5 m, ${km(10)} over 10 m, ${km(15)} over 15 m`);
  for (const [name, x, z] of [['Hrastnik', 8045, 3466], ['Radeče', 16783, 7851], ['Radlje', 20360, -49243]]) assert.ok(at(x, z) < 9, `${name}: ${at(x, z).toFixed(0)} m up the slope`);
});

// ------------------------------------------------------------------ terrain built a few milliseconds a frame
// updateTerrain() looked at its budget only after a whole node, so every new one cost its full 10 to 25 ms (a phone) in one frame
const ATTR = ['position', 'normal', 'color', 'uv', 'lc', 'lc2'];
test('a terrain node built row by row, two nodes in turn, is the same as one built whole', async () => {
  const map = realMap(), whole = await terrainSim(map), sliced = await terrainSim(map);
  const at = (sim, L, x, z) => { const s = 1600 * 2 ** L; return sim.getNode(L, Math.floor((x - map.X0) / s), Math.floor((z - map.Z0) / s)); };
  // Triglav and the coast of the Kvarner at every level
  for (let L = 0; L <= 5; L++) {
    const spots = [[-75000, -42000], [-44000, 92000]], late = { dl: -1 }, ns = spots.map(([x, z]) => at(sliced, L, x, z)), jobs = ns.map((n) => sliced.buildNodeG(n, late)), steps = [0, 0];
    for (let open = 2; open;) for (const k of [0, 1]) if (jobs[k]) { assert.equal(ns[k].mesh, null, 'no mesh before it is finished'); if (jobs[k].next().done) { jobs[k] = null; open--; } else steps[k]++; }
    ns.forEach((n, k) => {
      assert.ok(steps[k] >= 2 * sliced.V1, `L${L}: it stopped only ${steps[k]} times`);
      const w = at(whole, L, ...spots[k]); whole.buildNode(w);
      for (const a of ATTR) assert.deepEqual(n.mesh.geometry.attributes[a].array, w.mesh.geometry.attributes[a].array, `L${L}, ${a}`);
      assert.deepEqual([n.minH, n.maxH, n.mesh.position.toArray(), n.mesh.geometry.boundingSphere.radius], [w.minH, w.maxH, w.mesh.position.toArray(), w.mesh.geometry.boundingSphere.radius]);
    });
  }
});

test('no frame builds terrain for longer than its budget and one row, no frame shows a hole, and a start waits for all of it', async () => {
  // a clock that a row of vertices moves on by 0.4 ms (it is read once a row), so a node takes about 28 ms
  const clock = { t: 0, now() { return (this.t += 0.4); } };
  const sim = await terrainSim(synthMap(640, 640, (i, j) => 600 + 500 * Math.sin(i / 9) * Math.cos(j / 7)), clock), W = 64000;
  const top = sim.getNode(sim.TOPL, 0, 0);
  sim.buildNode(top);
  let made = 0; sim.tGroup.add = () => { made++; };
  const drawn = () => sim.drawn;
  // the drawn nodes cover the ground round the camera, each point once
  const cover = (p, what) => { for (let a = 0; a < 40; a++) { const x = p.x + 700 * a * Math.cos(a * 2.4), z = p.z + 700 * a * Math.sin(a * 2.4); if (x < 0 || z < 0 || x >= W || z >= W) continue; const k = drawn().filter((n) => n.mesh && n.mesh.visible && x >= n.x && x < n.x + n.size && z >= n.z && z < n.z + n.size).length; assert.equal(k, 1, `${what}: ${k} nodes drawn at (${x.toFixed(0)}, ${z.toFixed(0)})`); } };
  const p = { x: 20000, y: 1500, z: 30000 };
  sim.primeTerrain(p);
  assert.equal(sim.updateTerrain(p, 3), 0, 'after a start nothing is missing');
  cover(p, 'at the start');
  const near = () => drawn().find((n) => p.x >= n.x && p.x < n.x + n.size && p.z >= n.z && p.z < n.z + n.size);
  assert.equal(near().L, 0, 'the ground under a start is a leaf');
  // 40 s at 300 m/s: ground under the aircraft at every moment, whatever is still being built
  const n0 = made, g0 = sim.groundH(31000, 31000);
  let worst = 0, waited = 0, longest = 0, parts = 0;
  for (let k = 0; k < 2400; k++) {
    p.x += 4.8; p.z += 1.4;
    const t = clock.t, w = sim.updateTerrain(p, 3);
    worst = Math.max(worst, clock.t - t); if (sim.nJob) parts++;
    waited = w ? waited + 1 : 0; longest = Math.max(longest, waited);
    if (k % 20 === 0) cover(p, `frame ${k}`);
    if (k === 1200) assert.equal(sim.groundH(31000, 31000), g0, 'the ground height does not go by what is built');
  }
  assert.ok(made - n0 > 40 && parts > 100, `${made - n0} nodes in ${parts} frames: too little for this test`);
  assert.ok(worst < 3 + 3 * 0.4 + 1e-6, `a frame spent ${worst.toFixed(1)} ms on the terrain`);
  assert.ok(longest < 240, `ground was missing for ${longest} frames on end`);
  // a jump in the middle of a node: the start still waits for everything, and what was begun is finished
  for (let k = 0; k < 600 && !sim.nJob; k++) { p.x += 4.8; sim.updateTerrain(p, 1); }
  assert.ok(sim.nJob, 'a node is half built');
  p.x = 9000; p.z = 12000; sim.primeTerrain(p);
  assert.equal(sim.nJob, null);
  assert.equal(sim.updateTerrain(p, 3), 0); cover(p, 'after a jump'); assert.equal(near().L, 0);
});

// Open water has no width of its own, and the smoothing took that for 0: a river pinched in to half its width for its last 100 to 200 m
test('a river is not pinched in where it runs into open water', () => {
  // the width at each joint of two pieces, and the pieces that lead from a joint into open water
  const mouths = (P) => {
    const at = new Map(), key = (x, z) => `${x.toFixed(1)},${z.toFixed(1)}`, get = (x, z) => at.get(key(x, z)) || at.set(key(x, z), []).get(key(x, z)), out = [];
    for (let k = 0; k < P.length; k += 7) if (P[k + 6] > 0) { get(P[k], P[k + 1]).push(k); get(P[k + 4], P[k + 5]).push(k); }
    for (let k = 0; k < P.length; k += 7) {
      const j = P[k + 6] < 0 ? get(P[k], P[k + 1]) : []; if (j.length !== 1 || Math.abs(P[j[0] + 6] + P[k + 6]) > 0.01) continue;
      const a = j[0], far = key(P[a], P[a + 1]) === key(P[k], P[k + 1]) ? 4 : 0, b = get(P[a + far], P[a + far + 1]).find((v) => v !== a);
      if (b !== undefined) out.push({ x: P[a + 2], z: P[a + 3], w: P[a + 6], w1: P[b + 6] });
    }
    return out;
  };
  // 9/15 of a cell for each 100 m, into a lake
  const { sim } = rivers(wetMap(60, 40, (i, j) => (i >= 30 && i <= 45 && j >= 5 && j <= 20 ? 15 : j === 12 && i > 4 && i < 30 ? 9 : 0), (i, j) => (i >= 30 && i <= 45 && j >= 5 && j <= 20 ? 1 : 0))), [m] = mouths(sim.RV.P);
  assert.ok(m && m.w1 > 50 && m.w > 0.9 * m.w1 && m.w < 1.4 * m.w1, `into a lake: ${JSON.stringify(m)}`);
  const L = mouths(rivers(realMap()).sim.RV.P), thin = L.filter((q) => q.w < 0.65 * q.w1).length, r = L.map((q) => q.w / q.w1).sort((a, b) => a - b);
  console.log(`   ${L.length} mouths, the last node ${r[L.length >> 1].toFixed(2)} times as wide as the one before it, ${thin} under 0.65`);
  assert.ok(L.length > 900 && thin < 0.03 * L.length && r[L.length >> 1] > 0.9 && r[Math.floor(0.95 * L.length)] < 1.5);
  for (const [name, x, z, w] of [['Drava', 14936, -50356, 125], ['Mura', 85462, -48068, 100]]) { const q = L.find((q) => Math.hypot(q.x - x, q.z - z) < 120); assert.ok(q && q.w > w, `${name}: ${JSON.stringify(q)}`); }
});
