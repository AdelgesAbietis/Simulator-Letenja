// Terrain: the ground height the physics and the trees use is the ground that is drawn, and trees grow only on the map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

// a small map, 3600 m by 4000 m: from its middle the tree chunks beyond all four edges are within TREE_R (3000 m);
// the east edge cuts a chunk of 800 m in two, as the south edge of the real map does
const MAP = { X0: -2000, Z0: 1000, W: 36, H: 40, CELL: 100 };

// B7: updateTrees built chunks beyond the map edges (updateHouses does not), where no terrain is drawn west and north
test('tree chunks are built only on the map', () => {
  const { X0, Z0, W, H, CELL } = MAP, built = [];
  const sim = load(['TREE_CH', 'treeChunks', 'tDL', 'updateTrees'], {
    isTouch: false, X0, Z0, W, H, CELL, TREE_LOD: 920, scene: { remove() {} },
    // builds nothing, only notes which chunk it was asked for
    treeGen: function* (ci2, cj2) { built.push([ci2, cj2]); return [0, 1, 2, 3].map(() => ({ visible: false, dispose() {} })); },
  });
  const p = { x: X0 + (W * CELL) / 2, z: Z0 + (H * CELL) / 2 };
  for (let k = 0; k < 300; k++) sim.updateTrees(p, 100);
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
