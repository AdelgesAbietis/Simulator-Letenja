// The forest near the camera. A player asked why there were 'buns on the ground': one wide round crown stood in each cell of
// 25 m, 25 m from the next, on a floor painted with the crowns of a forest seen from above. Now an instance is a group of seven
// trees that reach into the neighbouring groups: a closed canopy, on its slope, in the colour of the forest it stands in.
// What can be hit is what is drawn, and it costs fewer triangles than the balls did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { index, load, quality, three } from './harness.mjs';

const THREE = await three();
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
// the border of a wood where the noise that moves it is at its mean: at half the share (the game's woodAt reads the noise)
const woodAt = (x, z, fo) => ss(0.43, 0.57, fo);

// The game's trees over a made-up land of 8 km: forest everywhere, 20 m high, level ground at 300 m, unless `stubs` say otherwise
// (groundH there: a plane; groundS is made of it). The quick looks of treeCell are made of the stubs' roadAt and zgOcc as the game
// makes its own of the real ones: roadBlk says whether the 32 m block of the point holds any road, zgAny whether any 4 m cell of
// the square of R round the point is built on (of `seen`, if given, so that a test can count the game's own looks apart)
function forest({ seen, ...stubs } = {}, touch = true, gfx = 'auto') {
  const groundH = stubs.groundH ?? (() => 300), roadAt = seen?.roadAt ?? stubs.roadAt ?? (() => 0), zgOcc = seen?.zgOcc ?? stubs.zgOcc ?? (() => false);
  const roadBlk = (x, z) => { const bx = Math.floor(x / 32) * 32, bz = Math.floor(z / 32) * 32; for (let b = 2; b < 32; b += 4) for (let a = 2; a < 32; a += 4) if (roadAt(bx + a, bz + b) > 30) return 1; return 0; };
  const steps = (R) => { const o = []; for (let a = -R; a < R; a += 2) o.push(a); o.push(R); return o; };   // every 2 m, and the far edge itself
  const zgAny = (x, z, R) => steps(R).some((b) => steps(R).some((a) => zgOcc(x + a, z + b)));
  return load(['clamp', 'sstep', 'hash2', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'treeTurn', 'treeMx', 'treeCell', 'tcCache', 'treeHit'], {
    THREE, ...quality(touch, gfx), X0: -4000, Z0: -4000, XM: 4000, ZM: 4000, CELL: 100, _m4: new THREE.Matrix4(),
    treeAt: () => 1, woodAt, conAt: () => 0, chAt: () => 20, watAt: () => 0, flatAt: () => 0, urbAt: () => 0, roadAt: stubs.roadAt ?? roadAt, zgOcc: stubs.zgOcc ?? zgOcc, padAt: () => null, roadBlk, zgAny,
    groundS: (x, z, o) => { const h = groundH(x, z); o[0] = groundH(x + 1, z) - h; o[1] = groundH(x, z + 1) - h; return h; }, ...stubs,
  });
}
// every group whose cell lies in or near a square of land: [what treeCell says of it, its instance matrix]
function groups(sim, x0, z0, x1, z1) {
  const TS = sim.TS, out = [];
  for (let gj = Math.floor(z0 / TS) - 2; gj <= Math.ceil(z1 / TS) + 2; gj++) for (let gi = Math.floor(x0 / TS) - 2; gi <= Math.ceil(x1 / TS) + 2; gi++) {
    const t = sim.treeCell(gi, gj);
    if (t) out.push([t, sim.treeMx(t).clone()]);
  }
  return out;
}
// The crowns of the model `lod` of those groups, seen from straight above on a 2 m grid over the square: top[k] is the height of
// the highest crown over grid point k, -Infinity where there is none. Stems (triangles that stand on the model's floor) are left out
function canopy(sim, G, lod, x0, z0, x1, z1) {
  const nx = Math.floor((x1 - x0) / 2) + 1, nz = Math.floor((z1 - z0) / 2) + 1, top = new Float64Array(nx * nz).fill(-Infinity), p = new THREE.Vector3();
  for (const [t, M] of G) {
    const g = sim.TG[lod][t[5] ? 0 : 1], P = g.attributes.position, I = g.index, W = [];
    for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i).applyMatrix4(M); W.push(p.x, p.y, p.z); }
    for (let k = 0; k < I.count; k += 3) {
      const a = I.getX(k), b = I.getX(k + 1), c = I.getX(k + 2);
      if (Math.min(P.getY(a), P.getY(b), P.getY(c)) < 0.01) continue;
      const ax = W[a * 3], az = W[a * 3 + 2], bx = W[b * 3], bz = W[b * 3 + 2], cx = W[c * 3], cz = W[c * 3 + 2], det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / 2)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / 2));
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - z0) / 2)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / 2));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + i * 2, z = z0 + j * 2, l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const y = l1 * W[a * 3 + 1] + l2 * W[b * 3 + 1] + l3 * W[c * 3 + 1];
        if (y > top[j * nx + i]) top[j * nx + i] = y;
      }
    }
  }
  return { top, nx, nz, share: top.reduce((s, y) => s + (y > -Infinity ? 1 : 0), 0) / top.length };
}

// One ball to a cell of 25 m covered some 40 % of the floor of a broadleaf forest 20 m high and 20 % of that of a spruce forest (a
// quarter where the broadleaves are 14 m high)
test('a forest is a closed canopy at every level of detail, and where trees are few the groups are small and stand apart', () => {
  const SQ = [-150, -150, 150, 150];
  for (const [what, con, least] of [['broadleaves', 0, 0.68], ['spruces', 1, 0.42]]) {
    const sim = forest({ conAt: () => con }), G = groups(sim, ...SQ);
    assert.ok(G.length > 130 && G.every(([t]) => !!t[5] === !!con && t[6] > 13.5 && t[6] < 18), `${G.length} groups of ${what}`);
    const share = [0, 1, 2].map((lod) => canopy(sim, G, lod, ...SQ).share), all = `${what}: ${share.map((s) => s.toFixed(2)).join(', ')} of the ground under crowns`;
    assert.ok(share.every((s) => s >= least), all);
    // the three models are one forest: none covers much more or less than another
    assert.ok(Math.max(...share) - Math.min(...share) < 0.2, all);
  }
  // meadows with a tree here and there (a share of forest under the border of a wood): a tenth of the cells at most, each a
  // small group that reads as one tree
  const sim = forest({ treeAt: () => 0.2 }), G = groups(sim, ...SQ), s = canopy(sim, G, 0, ...SQ).share;
  assert.ok(G.length > 4 && G.length < 60, `${G.length} groups`); assert.ok(G.every(([t]) => t[6] < 8.5), 'small groups');
  assert.ok(s > 0.005 && s < 0.12, `${s.toFixed(3)} of the ground under crowns`);
  // and among houses a group is a garden tree
  for (const [t] of groups(forest({ urbAt: () => 0.45 }), ...SQ)) assert.ok(t[6] < 9.5, `${t[6]} m among houses`);
  assert.equal(groups(forest({ urbAt: () => 0.6 }), ...SQ).length, 0, 'none in a town centre');
});

// The middles of the first column and row of cells of a chunk lie on its border. A group that its own few metres of chance put on the
// far side of the border was left out: half the groups of those cells, a thin straight strip every 1000 m (800 m) through a closed forest
test('the forest is as closed along the border of two chunks as inside them', () => {
  for (const [what, touch, gfx] of [['phone', true, 'auto'], ['desktop', false, 'auto'], ['low graphics', true, 'low']]) {
    const sim = forest({}, touch, gfx), CH = sim.TREE_CH, TS = sim.TS, at = CH / TS;   // the cell whose middle is the border x = CH - 4000... of the chunks of this level
    const count = (f) => { let n = 0; for (let k = -160; k < 160; k++) if (f(k)) n++; return n; };
    // columns and rows of cells round the borders at x = 0 and z = 0 (X0 and Z0 are whole chunks away at every level)
    const cols = [-3, -2, -1, 0, 1, 2, 3].map((gi) => count((gj) => sim.treeCell(gi, gj))), rows = [-3, -2, -1, 0, 1, 2, 3].map((gj) => count((gi) => sim.treeCell(gi, gj)));
    assert.equal((0 - sim.X0) % CH, 0, 'x = 0 is a border');
    for (const [dir, c] of [['columns', cols], ['rows', rows]]) assert.ok(Math.min(...c) > 0.9 * 320 && c[3] > Math.max(...c) - 25, `${what}: ${c} groups in the ${dir} round a border (of 320 cells each)`);
    // and seen from above: the strip of 16 m along the border is under crowns as the land beside it is
    const SQ = [-60, -150, 60, 150], G = groups(sim, ...SQ), { top, nx, nz } = canopy(sim, G, 0, ...SQ);
    const share = (x0, x1) => { let k = 0, n = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = SQ[0] + i * 2; if (x >= x0 && x < x1) { n++; if (top[j * nx + i] > -Infinity) k++; } } return k / n; };
    const strip = share(-16, 0), beside = (share(-48, -16) + share(0, 32)) / 2;
    assert.ok(strip > beside - 0.08, `${what}: ${strip.toFixed(2)} of the strip under crowns, ${beside.toFixed(2)} beside it`);
    void at;
  }
});

// The groups were scattered by the share of forest itself, so a wood thinned out into the meadow over some hundred metres: single
// crowns on grass as far as the share went. Now a wood has a border (the one the ground's shader draws): inside it a group to
// every cell and crowns that close, outside it a tree here and there
test('a wood ends at its border: inside it every cell has its group and the crowns close, outside it a group here and there', () => {
  const SQ = [-300, -300, 300, 300], asked = [];
  // half forest everywhere; the border runs along x = 0, the wood east of it
  const sim = forest({ treeAt: () => 0.5, woodAt: (x, z, fo) => { asked.push(fo); return x > 0 ? 1 : 0; } }), G = groups(sim, ...SQ);
  const east = G.filter(([t]) => t[0] > 0), west = G.filter(([t]) => t[0] <= 0), cells = (600 / sim.TS + 5) * (300 / sim.TS + 2.5);
  assert.ok(east.length > 0.9 * cells && east.length <= cells, `${east.length} groups in ${cells} cells of the wood`);
  assert.ok(west.length > 0.04 * cells && west.length < 0.14 * cells, `${west.length} groups in ${cells} cells of the meadow`);
  // the border is asked for with the share as the ground's vertices carry it
  assert.ok(asked.length > 500 && asked.every((fo) => Math.abs(fo - ss(0.04, 0.8, 0.5)) < 1e-12));
  // in the wood the crowns close although the cell is only half forest; a group alone keeps the width its own share gives it
  assert.ok(east.every(([t]) => t[6] > 12.2 && t[6] < 15), `in the wood: ${Math.min(...east.map(([t]) => t[6])).toFixed(1)} to ${Math.max(...east.map(([t]) => t[6])).toFixed(1)} m`);
  assert.ok(west.every(([t]) => t[6] > 9.8 && t[6] < 12.1), `alone: ${Math.min(...west.map(([t]) => t[6])).toFixed(1)} to ${Math.max(...west.map(([t]) => t[6])).toFixed(1)} m`);
  const wood = canopy(sim, G, 0, 20, -300, 300, 300).share, mead = canopy(sim, G, 0, -300, -300, -20, 300).share;
  assert.ok(wood > 0.6 && mead < 0.1, `${wood.toFixed(2)} of the wood under crowns, ${mead.toFixed(2)} of the meadow`);
  // no forest at all: nobody is asked, nothing grows; a full forest is a wood whatever the border says of the share
  asked.length = 0; assert.equal(groups(forest({ treeAt: () => 0.02, woodAt: () => { asked.push(1); return 1; } }), ...SQ).length, 0); assert.equal(asked.length, 0);
  assert.ok(groups(forest(), ...SQ).length > 0.9 * 2 * cells);
});

test('no group stands in water, on an airfield or on a helipad, and treeCell passes on what the colour needs', () => {
  const SQ = [-150, -150, 150, 150];
  assert.equal(groups(forest({ watAt: () => 0.4 }), ...SQ).length, 0, 'water');
  assert.ok(groups(forest({ watAt: () => 0.2 }), ...SQ).length > 100, 'a wet meadow is no lake');
  assert.equal(groups(forest({ flatAt: () => 0.1 }), ...SQ).length, 0, 'an airfield');
  // a helipad is asked for with 30 m to spare
  const asked = [], G = groups(forest({ padAt: (x, z, m) => { asked.push(m); return Math.hypot(x - 20, z + 30) < 15 + m ? {} : null; } }), ...SQ);
  assert.ok(asked.length > 100 && asked.every((m) => m === 30)); assert.ok(G.length > 100 && G.every(([t]) => Math.hypot(t[0] - 20, t[2] + 30) >= 45));
  // low: a canopy under 9 m; cf: the share of conifers at the group's place, whatever its own kind
  for (const [t] of groups(forest({ chAt: () => 6 }), ...SQ)) assert.equal(t[9], true);
  for (const [t] of groups(forest({ chAt: () => 9.5 }), ...SQ)) assert.equal(t[9], false);
  const share = (fx) => 0.25 + 0.1 * (Math.floor(fx) % 4), mixed = groups(forest({ conAt: share }), ...SQ);
  assert.ok(mixed.filter(([t]) => t[5]).length > 20 && mixed.filter(([t]) => !t[5]).length > 20);
  for (const [t] of mixed) assert.ok(Math.abs(t[10] - share((t[0] + 4000) / 100 - 0.5)) < 1e-12);
  assert.equal(new Set(mixed.map(([t]) => t[10].toFixed(2))).size, 4);
});

test('a road through a forest stays clear of crowns, and so does a building', () => {
  // a road with its verges, 8 m wide, from north to south at x = 103; a building 20 m square at (-60, 40)
  const road = (x) => Math.abs(x - 103) < 4, house = (x, z) => Math.abs(x + 60) < 10 && Math.abs(z - 40) < 10;
  const sim = forest({ roadAt: (x) => (road(x) ? 255 : 0), zgOcc: house }), SQ = [-150, -150, 250, 150], G = groups(sim, ...SQ), { top, nx, nz } = canopy(sim, G, 0, ...SQ);
  const over = (f) => { let n = 0, k = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = SQ[0] + i * 2, z = SQ[1] + j * 2; if (f(x, z)) { n++; if (top[j * nx + i] > -Infinity) k++; } } return [k, n]; };
  // nothing over the middle half of the road, nothing over the middle of the building
  assert.deepEqual(over((x) => Math.abs(x - 103) < 2).slice(0, 1), [0]);
  assert.deepEqual(over((x, z) => Math.abs(x + 60) < 6 && Math.abs(z - 40) < 6).slice(0, 1), [0]);
  // the forest comes up to both: groups stand within 14 m of the road's middle, narrowed, and the land beyond is as closed as ever
  const near = G.filter(([t]) => Math.abs(t[0] - 103) < 14);
  assert.ok(near.length > 3, `${near.length} groups beside the road`); assert.ok(near.every(([t]) => t[6] <= 9), 'narrowed');
  const [k, n] = over((x, z) => Math.abs(x - 103) > 30 && !(Math.abs(x + 60) < 30 && Math.abs(z - 40) < 30));
  assert.ok(k / n > 0.65, `${(k / n).toFixed(2)} of the land away from both under crowns`);
  // no group stands on either
  assert.ok(G.every(([t]) => !road(t[0]) && !house(t[0], t[2])));
  // A building of 12 m anywhere: no crown over its middle. (The outer ring of points alone lets a building pass that lies between
  // it and the group's middle; a road cannot, it has to cross the ring)
  for (let k = 0; k < 60; k++) {
    const bx = -90 + ((k * 37) % 180) + 0.31 * k, bz = -90 + ((k * 91) % 180) - 0.17 * k, box = (x, z) => Math.abs(x - bx) < 6 && Math.abs(z - bz) < 6;
    const s2 = forest({ zgOcc: box }), sq = [Math.round(bx) - 40, Math.round(bz) - 40, Math.round(bx) + 40, Math.round(bz) + 40], c2 = canopy(s2, groups(s2, ...sq), 0, ...sq);
    for (let j = 0; j < c2.nz; j++) for (let i = 0; i < c2.nx; i++) { const x = sq[0] + i * 2, z = sq[1] + j * 2; if (Math.abs(x - bx) < 2 && Math.abs(z - bz) < 2) assert.equal(c2.top[j * c2.nx + i], -Infinity, `a crown over the middle of the building at (${bx.toFixed(1)}, ${bz.toFixed(1)})`); }
  }
});

// The probes are 24 looks at the road mask and 24 at the buildings for every group. Most groups stand far from both
test('a quick look spares most groups the probes for roads and buildings, and changes nothing', () => {
  // roads 8 m wide every 400 m north to south and one from west to east, a river of 20 m aslant, buildings of 20 m here and there
  const roadAt = (x, z) => (Math.abs(((x % 400) + 400) % 400 - 200) < 4 || Math.abs(z - 77) < 4 || Math.abs(x * 0.6 - z * 0.8 + 130) < 10 ? 200 : 0);
  const zgOcc = (x, z) => Math.abs(((x % 290) + 290) % 290 - 145) < 10 && Math.abs(((z % 370) + 370) % 370 - 185) < 10;
  const count = { road: 0, zg: 0 }, counted = { roadAt: (x, z) => { count.road++; return roadAt(x, z); }, zgOcc: (x, z) => { count.zg++; return zgOcc(x, z); } };
  const quick = forest({ ...counted, seen: { roadAt, zgOcc } }), cells = [];
  for (let gj = -24; gj < 24; gj++) for (let gi = -24; gi < 24; gi++) cells.push([gi, gj, quick.treeCell(gi, gj)]);
  const spent = { ...count };
  // the same land with the quick looks always saying 'perhaps': every group is probed
  const full = forest({ roadAt, zgOcc, roadBlk: () => 1, zgAny: () => true });
  let n = 0, narrow = 0, gone = 0;
  for (const [gi, gj, t] of cells) {
    const u = full.treeCell(gi, gj);
    assert.deepEqual(t, u, `the group of cell (${gi}, ${gj})`);
    if (t) { n++; if (t[6] < 10) narrow++; } else gone++;
  }
  assert.ok(n > 1400 && narrow > 150 && gone > 300, `${n} groups, ${narrow} of them narrowed, ${gone} cells without one`);
  // The game's own looks at the road mask and at the buildings: one each at the middle of a cell that can have a group, and 24 a pass
  // for a group that is probed. With every group probed they are several times as many
  const every = { road: 0, zg: 0 }, slow = forest({ roadAt: (x, z) => { every.road++; return roadAt(x, z); }, zgOcc: (x, z) => { every.zg++; return zgOcc(x, z); }, roadBlk: () => 1, zgAny: () => true });
  for (const [gi, gj] of cells) slow.treeCell(gi, gj);
  assert.ok(spent.road < every.road * 0.5 && spent.zg < every.zg * 0.45, `${spent.road} and ${spent.zg} looks, ${every.road} and ${every.zg} with every group probed`);
});

test('roadBlk is 1 exactly where the 32 m block of the road mask holds a road, a verge or a river', () => {
  // the picture of a road tile as rdDraw leaves it: red for a road, green for its verge, alpha missing where a river runs
  const img = new Uint8ClampedArray(128 * 128 * 4), marks = [[5, 7, 0, 200], [5, 8, 0, 200], [64, 64, 1, 90], [127, 127, 3, 100], [100, 3, 0, 25], [40, 90, 1, 31]];   // [x, z in cells of 4 m, channel, value]
  for (let k = 3; k < img.length; k += 4) img[k] = 255;
  for (const [px, pz, ch, v] of marks) img[(pz * 128 + px) * 4 + ch] = ch === 3 ? 255 - v : v;
  const drawn = [];
  const sim = load(['rcCache', 'rcTile', 'rcI', 'roadAt', 'roadBlk'], { RDS: true, RCV: { getContext: () => ({ getImageData: () => ({ data: img }) }) }, rdDraw: (g, x, z) => drawn.push([x, z]) });
  // the tile (2, -3): x from 1024, z from -1536
  const at = (px, pz) => [1024 + px * 4 + 2, -1536 + pz * 4 + 2], blocks = new Set();
  for (let pz = 0; pz < 128; pz++) for (let px = 0; px < 128; px++) {
    const [x, z] = at(px, pz), v = sim.roadAt(x, z), want = marks.find((m) => m[0] === px && m[1] === pz)?.[3] ?? 0;
    assert.equal(v, want, `roadAt in cell (${px}, ${pz})`);
    if (v > 30) { blocks.add((pz >> 3) * 16 + (px >> 3)); assert.equal(sim.roadBlk(x, z), 1); }
  }
  // (the two cells of the road lie in two blocks: one ends at cell 7)
  assert.deepEqual([...blocks].sort((a, b) => a - b), [0, 16, 8 * 16 + 8, 11 * 16 + 5, 15 * 16 + 15]);
  // every point of a block has its block's answer, the corners too; a value of 30 or under (the faint edge of a verge) is no road
  for (let b = 0; b < 16; b++) for (let a = 0; a < 16; a++) for (const [u, w] of [[0, 0], [31.9, 0], [0, 31.9], [31.9, 31.9], [16, 16]]) assert.equal(sim.roadBlk(1024 + a * 32 + u, -1536 + b * 32 + w), blocks.has(b * 16 + a) ? 1 : 0, `block (${a}, ${b})`);
  assert.equal(sim.roadBlk(1024 + 100 * 4, -1536 + 3 * 4), 0);
  assert.deepEqual(drawn, [[1024, -1536]], 'the tile is drawn once for both');
  // without road data: no road anywhere
  assert.equal(load(['rcI', 'roadBlk'], { RDS: null }).roadBlk(5, 5), 0);
});

// The instance matrix, and the normals: three.js's shortcut for instances knows scale only
test('a group stands upright on its slope, and the light falls on it as on that slope', () => {
  const sim = forest({ groundH: (x, z) => 300 + 0.45 * x - 0.3 * z }), p = new THREE.Vector3(), col = (M, k) => new THREE.Vector3().setFromMatrixColumn(M, k);
  const G = groups(sim, -100, -100, 100, 100); assert.ok(G.length > 50);
  for (const [t, M] of G) {
    const [x, y, z, hh, v, , r, sx, sz] = t, e = sim.treeOval(v);
    assert.ok(Math.abs(sx - 0.45) < 1e-9 && Math.abs(sz + 0.3) < 1e-9, 'the slope of the ground under it');
    assert.ok(Math.abs(e) <= 0.12 + 1e-9);
    // its foot, sunk a little; a tree in it is upright and hh high
    p.set(0, 0, 0).applyMatrix4(M); assert.ok(Math.hypot(p.x - x, p.y - (y - sim.TREE_DIP), p.z - z) < 1e-9);
    p.set(0, 1, 0).applyMatrix4(M); assert.ok(Math.hypot(p.x - x, p.y - (y - sim.TREE_DIP + hh), p.z - z) < 1e-9);
    // the floor of the box lies on the slope, r wide to both sides (a little more one way than the other), turned but not skewed
    for (const [u, w] of [[1, 0], [0, 1], [-0.6, 0.7]]) { p.set(u, 0, w).applyMatrix4(M); assert.ok(Math.abs(p.y - (y - sim.TREE_DIP + sx * (p.x - x) + sz * (p.z - z))) < 1e-9); }
    const a = col(M, 0), b = col(M, 2);
    assert.ok(Math.abs(Math.hypot(a.x, a.z) - r * (1 + e)) < 1e-9 && Math.abs(Math.hypot(b.x, b.z) - r * (1 - e)) < 1e-9 && Math.abs(a.x * b.x + a.z * b.z) < 1e-9);
    assert.ok(M.determinant() > 0);
    // the normal of the model's floor and top, by the cofactors the shader uses: the normal of the slope. three.js's own way
    // (each column's share divided by its squared length) leaves it upright, 31 degrees off
    const n = col(M, 2).cross(col(M, 0)).normalize(), want = new THREE.Vector3(-sx, 1, -sz).normalize();
    assert.ok(n.distanceTo(want) < 1e-9);
    assert.ok(Math.acos(col(M, 1).normalize().dot(want)) * 57.3 > 25);
  }
  // any normal: it stays square to what was square to it (two directions in the surface)
  const [, M] = G[7], c0 = col(M, 0), c1 = col(M, 1), c2 = col(M, 2);
  for (const n of [[0.3, 0.8, -0.5], [-1, 0.2, 0.1], [0, -1, 0]]) {
    const N = new THREE.Vector3(...n).normalize(), t1 = new THREE.Vector3(1, 0, 0).cross(N).normalize(), t2 = N.clone().cross(t1);
    const out = c1.clone().cross(c2).multiplyScalar(N.x).add(c2.clone().cross(c0).multiplyScalar(N.y)).add(c0.clone().cross(c1).multiplyScalar(N.z)).normalize();
    for (const t of [t1, t2]) assert.ok(Math.abs(out.dot(t.clone().transformDirection(M))) < 1e-9);
  }
  // steeper than a tree can stand on: none
  assert.equal(groups(forest({ groundH: (x) => 300 + 1.2 * x }), -100, -100, 100, 100).length, 0);
});

test('the tree shader takes the normals of sheared instances by the cofactors, and lays leaves over the crowns', () => {
  const TU = { uSnow: { value: 0 }, uSnowH: { value: 4000 }, uTreeR: { value: 1 }, uTreeK: { value: 0 }, uDetW: { value: {} }, uDetM: { value: new THREE.Vector4(0.4, 0.5, 0.5, 0.5) } };
  const sim = load(['TRU', 'treeMat'], { THREE, TU }), { src } = index(), head = 'treeMat.onBeforeCompile = ', a = src.indexOf(head) + head.length;
  const make = (T3) => { const sh = { uniforms: {}, vertexShader: T3.ShaderLib.lambert.vertexShader, fragmentShader: T3.ShaderLib.lambert.fragmentShader }, warn = []; new Function('THREE', 'TRU', 'TU', 'console', `return ${src.slice(a, src.indexOf('\n  };', a) + 4)}`)(T3, sim.TRU, TU, { warn: (m) => warn.push(m) })(sh); return { sh, warn }; };
  const { sh, warn } = make(THREE), V = sh.vertexShader, F = sh.fragmentShader;
  assert.deepEqual(warn, [], 'the line of three.js that is replaced is in the copy the game ships');
  assert.ok(!V.includes('#include <defaultnormal_vertex>'));
  const inst = V.slice(V.indexOf('#ifdef USE_INSTANCING\n\tmat3 im'), V.indexOf('transformedNormal = normalMatrix * transformedNormal;'));
  assert.ok(inst.length > 80 && inst.includes('transformedNormal = transformedNormal.x * cross( im[ 1 ], im[ 2 ] ) + transformedNormal.y * cross( im[ 2 ], im[ 0 ] ) + transformedNormal.z * cross( im[ 0 ], im[ 1 ] );'), inst);
  assert.ok(!inst.includes('transformedNormal = im * transformedNormal') && !inst.includes('dot( im['), 'the shortcut is gone');
  // a three.js that words the chunk otherwise: the stock chunk stays, and the console says what is lost
  const other = { ShaderLib: THREE.ShaderLib, ShaderChunk: { ...THREE.ShaderChunk, defaultnormal_vertex: THREE.ShaderChunk.defaultnormal_vertex.replace('transformedNormal = im * transformedNormal;', 'transformedNormal = im * transformedNormal ;') } }, o = make(other);
  assert.equal(o.warn.length, 1); assert.match(o.warn[0], /defaultnormal_vertex/); assert.ok(o.sh.vertexShader.includes('transformedNormal = im * transformedNormal ;'));
  // leaves: one read of the fine noise by the place in the world, about its mean (far off the mipmaps give the mean: no change), and its slopes on the normal
  assert.equal(sh.uniforms.uDetW, TU.uDetW); assert.equal(sh.uniforms.uDetM, TU.uDetM);
  assert.equal(F.split('texture2D(uDetW,').length, 2); assert.ok(F.includes('vec3 tW = cameraPosition + vFogW;'));
  const m = /diffuseColor\.rgb \*= 1\.0 \+ ([\d.]+) \* \(tLf\.r - uDetM\.r\);/.exec(F); assert.ok(m && +m[1] > 0.5 && +m[1] < 2, 'lighter and darker about the mean');
  assert.ok(F.includes('vec3 tLf = vec3(uDetM.r, 0.502, 0.502);'), 'without the fog chunk: the mean, no slopes');
  // the grain is of leaves and boughs (one tile of the noise to some 10 to 30 m: its coarsest waves are a quarter of that), and it shows
  const tile = /tLf = texture2D\(uDetW, tW\.xz \/ ([\d.]+) \+ tW\.y \* vec2\(([\d.]+), ([\d.]+)\)\)\.rgb;/.exec(F);
  assert.ok(tile && +tile[1] >= 10 && +tile[1] <= 30 && +tile[2] > 0.01 && +tile[3] > 0.01 && tile[2] !== tile[3], 'the noise by the place, and by the height too (a wall of leaves is not striped)');
  const bump = /#include <normal_fragment_maps>\n {2}normal = normalize\(normal \+ \(viewMatrix \* vec4\(tLf\.g - 0\.502, 0\.0, tLf\.b - 0\.502, 0\.0\)\)\.xyz \* ([\d.]+)\);/.exec(F);
  assert.ok(bump && +bump[1] >= 1 && +bump[1] <= 4, 'the leaves turn the normal, neither not at all nor more than the crown\'s own shape does');
  assert.ok(F.indexOf('vec3 tLf') < F.indexOf('normal = normalize(normal + (viewMatrix * vec4(tLf.g'));
});

// A group is its seven trees. treeHit takes the point into the group's unit box and tests them there
test('what can be hit of a group is its trees as they are drawn, on level ground and on a slope', () => {
  for (const [what, con, groundH] of [['broadleaves', 0, () => 300], ['spruces', 1, () => 300], ['broadleaves on a slope', 0, (x, z) => 300 + 0.4 * x - 0.25 * z], ['spruces on a slope', 1, (x, z) => 300 - 0.5 * x + 0.2 * z]]) {
    const sim = forest({ conAt: () => con, groundH }), SQ = [-100, -100, 100, 100], G = groups(sim, ...SQ), p = new THREE.Vector3();
    const g = sim.TG[0][con ? 0 : 1], P = g.attributes.position, C = g.attributes.color, bodies = g.userData.trees;
    assert.equal(bodies.length, 7, 'seven trees');
    // the tops of the seven in the model: its lightest vertices
    const tops = []; for (let i = 0; i < P.count; i++) if (C.getX(i) > 0.97) tops.push([P.getX(i), P.getY(i), P.getZ(i)]);
    assert.equal(tops.length, 7);
    for (const [bx, bz, a, top, mid, bot] of bodies) { assert.ok(tops.some(([x, y, z]) => Math.hypot(x - bx, z - bz) < 1e-6 && Math.abs(y - top) < 1e-6), 'a body for each drawn tree'); assert.ok(a > 0.2 && a < 0.5 && top <= 1 && mid < top && bot <= mid && bot >= 0); }
    let inside = 0;
    for (const [t, M] of G) {
      for (const [x, y, z] of tops) {
        // just under a top, and on its axis a third of the way down: inside the tree
        for (const dy of [0.03, (y - bodies.find(([bx, bz]) => Math.hypot(x - bx, z - bz) < 1e-6)[4]) / 3]) { p.set(x, y - dy, z).applyMatrix4(M); assert.ok(sim.treeHit(p.x, p.y, p.z), `${what}: the tree at (${x.toFixed(2)}, ${z.toFixed(2)}) of the group at (${t[0].toFixed(0)}, ${t[2].toFixed(0)}) is not hit ${dy.toFixed(2)} under its top`); inside++; }
      }
    }
    assert.ok(inside > 700);
    // over the canopy there is air: 1.5 m above the highest crown nothing is hit, anywhere; and no point that is hit has open sky over it
    const { top, nx, nz } = canopy(sim, G, 0, ...SQ); let hits = 0, n = 0;
    for (let j = 5; j < nz - 5; j++) for (let i = 5; i < nx - 5; i++) {
      const x = SQ[0] + i * 2, z = SQ[1] + j * 2, y0 = groundH(x, z), ty = top[j * nx + i];
      if (ty > -Infinity) assert.ok(!sim.treeHit(x, ty + 1.5, z), `${what}: hit 1.5 m over the crowns at (${x}, ${z})`);
      for (let h = 4; h < 40; h += 3) { n++; if (!sim.treeHit(x, y0 + h, z)) continue; hits++; assert.ok(ty > y0 + h - 0.5, `${what}: hit at (${x}, ${z}), ${h} m up, with ${ty > -Infinity ? `the highest crown ${(ty - y0).toFixed(1)} m up` : 'no crown there'}`); }
    }
    assert.ok(hits / n > 0.04, `${what}: ${(100 * hits / n).toFixed(1)} % of the air up to 40 m is tree`);
    // Under the crowns of broadleaves there is room, but for the stems, which are the stems that are drawn (three of the seven). A
    // spruce's branches reach the ground: it has no stem to hit that is not drawn. Halfway between the ground and the lowest point
    // of a broadleaf, on its axis:
    const under = (k) => G.filter(([, M]) => { p.set(bodies[k][0], bodies[k][5] / 2, bodies[k][1]).applyMatrix4(M); return sim.treeHit(p.x, p.y, p.z); }).length;
    assert.deepEqual(bodies.map((b) => b[6]), con ? [0, 0, 0, 0, 0, 0, 0] : [1, 0, 0, 1, 0, 0, 1]);
    const feet = []; for (let i = 0; i < P.count; i++) if (P.getY(i) < 1e-6) feet.push(bodies.findIndex(([bx, bz]) => Math.hypot(P.getX(i) - bx, P.getZ(i) - bz) < 0.04));
    if (con) { assert.equal(feet.length, 0, 'no stem in the model'); for (const b of bodies) assert.ok(b[5] > 0 && b[5] < 0.05 && b[4] === b[5], 'a spruce begins at the ground'); }
    else {
      assert.deepEqual([...new Set(feet)].sort(), [0, 3, 6], 'the stems that are drawn are the ones that can be hit'); assert.equal(feet.length, 9);
      assert.equal(under(3), G.length, `${what}: a stem`); assert.ok(under(2) < G.length * 0.25, `${under(2)} of ${G.length} hit under a crown that has no stem`);
    }
  }
});

// tcol colours the ground, treeCol the groups: the trees and the picture of crowns that takes their place further out are one forest
test('a group has the colour of the forest it stands in', () => {
  const land = { cf: 0, ch: 20 };
  const sim = load(['clamp', 'sstep', 'hash2', 'vn', 'lin', 'hx', 'PAL', 'mix3', 'lc4', 'lc5', 'tcol', 'TREE_K', 'treeCol'], {
    THREE, X0: 0, Z0: 0, CELL: 100, cropAt: () => 0, treeAt: () => 1, woodAt, conAt: () => land.cf, chAt: () => land.ch, rockAt: () => 0, pA: () => 0, LDw: null, urbAt: () => 0, flatAt: () => 0, watAt: () => 0, seaAt: () => 0,
  });
  // (measured on the screen against the picture of crowns from straight above: another number needs another measurement)
  assert.ok(sim.TREE_K >= 0.98 && sim.TREE_K <= 1.1, `${sim.TREE_K}`);
  const ground = (x, z, cf, ch) => { land.cf = cf; land.ch = ch; const o = [0, 0, 0]; sim.tcol(x, z, 400, 1, o); return o; };
  const col = (x, z, con, cf, low, v) => { const c = sim.treeCol(x, z, con, cf, low, v, new THREE.Color()), k = sim.TREE_K * (0.88 + 0.24 * ((v * 13.7) % 1)); return [c.r / k, c.g / k, c.b / k]; };
  const same = (a, b, what) => { for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-9, `${what}: ${a.map((v) => v.toFixed(4))} against ${b.map((v) => v.toFixed(4))}`); };
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  for (const [x, z] of [[1234, 5678], [40000, -3000], [-22000, 91000], [7000, 7100]]) for (const v of [0.05, 0.5, 0.93]) {
    // a wood of broadleaves, a wood of spruces: the ground's own colour there, but for the group's share of light and dark
    same(col(x, z, false, 0, false, v), ground(x, z, 0, 20), 'broadleaves'); same(col(x, z, true, 1, false, v), ground(x, z, 1, 20), 'spruces');
    // a young stand (under 9 m): two thirds of the way from the wood's colour to the ground's there, which is 45 % scrub (mixed
    // before the colours are made linear, as tcol mixes them)
    for (const [con, cf] of [[false, 0], [true, 1]]) {
      const pre = (c) => c.map((q) => Math.pow(q, 1 / 2.2) / 1.06), a = pre(ground(x, z, cf, 20)), b = pre(ground(x, z, cf, 6));
      same(col(x, z, con, cf, true, v), a.map((q, i) => Math.pow((q + (2 / 3) * (b[i] - q)) * 1.06, 2.2)), 'a young stand');
      assert.ok(lum(ground(x, z, cf, 20)) < lum(col(x, z, con, cf, true, v)) && lum(col(x, z, con, cf, true, v)) < lum(ground(x, z, cf, 6)));
    }
    // in a mixed forest each kind leans towards the mix: a beech among spruces is darker than in a beech wood, and lighter than the spruces round it
    const beech = lum(col(x, z, false, 0, false, v)), spruce = lum(col(x, z, true, 1, false, v)), bIn = lum(col(x, z, false, 0.8, false, v)), sIn = lum(col(x, z, true, 0.8, false, v)), mix = lum(ground(x, z, 0.8, 20));
    assert.ok(spruce < sIn && sIn < mix && mix < bIn && bIn < beech, `${[spruce, sIn, mix, bIn, beech].map((l) => l.toFixed(4))}`);
  }
  // one group is a little lighter or darker than the next
  const k = [0.001, 0.07, 0.5, 0.93].map((v) => sim.treeCol(0, 0, false, 0, false, v, new THREE.Color()).g / col(0, 0, false, 0, false, v)[1]);
  assert.ok(Math.max(...k) / Math.min(...k) > 1.1 && Math.max(...k) / Math.min(...k) < 1.3);
});

const LEVELS = [['phone', true, 'auto'], ['desktop', false, 'auto'], ['low graphics', true, 'low']];
test('the models of the three levels of detail: the same seven trees, with fewer triangles the further off', () => {
  const sim = forest(), tris = sim.TG.map((pair) => pair.map((g) => g.index.count / 3));
  // [spruces, broadleaves]; the balls were 58 and 90 near by, 12 and 20 far off. At the low level a near spruce has four sides
  assert.deepEqual(tris, [[70, 79], [21, 28], [6, 6]]);
  assert.deepEqual(forest({}, false).TG.map((pair) => pair.map((g) => g.index.count / 3)), tris, 'a desktop: the same models');
  assert.deepEqual(forest({}, true, 'low').TG.map((pair) => pair.map((g) => g.index.count / 3)), [[56, 79], [21, 28], [6, 6]]);
  for (const pair of sim.TG) for (const g of pair) {
    const P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color; let top = 0, wide = 0;
    assert.equal(N.count, P.count); assert.equal(C.count, P.count);
    for (let i = 0; i < P.count; i++) {
      top = Math.max(top, P.getY(i)); wide = Math.max(wide, Math.hypot(P.getX(i), P.getZ(i)));
      assert.ok(P.getY(i) >= 0 && Math.abs(Math.hypot(N.getX(i), N.getY(i), N.getZ(i)) - 1) < 1e-6 && C.getX(i) > 0.2 && C.getX(i) <= 1);
    }
    assert.ok(top > 0.94 && top <= 1 && wide > 0.9 && wide < 1.25, `top ${top}, reach ${wide}`);
    // every triangle faces out of its tree: seen from far above, none of those with an upward normal is wound the wrong way
    const I = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (let k = 0; k < I.count; k += 3) {
      a.fromBufferAttribute(P, I.getX(k)); b.fromBufferAttribute(P, I.getX(k + 1)); c.fromBufferAttribute(P, I.getX(k + 2)); n.copy(b).sub(a).cross(c.sub(a));
      const up = N.getY(I.getX(k)) + N.getY(I.getX(k + 1)) + N.getY(I.getX(k + 2));
      if (Math.abs(up) > 1.2) assert.ok(n.y * up > 0, 'a triangle wound against its normals');
    }
  }
  // Spruces stand on the ground at every level (the group is sunk half a metre: no gap, no stem). A broadleaf's tent of the middle
  // level hangs as low as its crown does near by, and the far mound to a third of the height: a forest that changes its level
  // neither rises off the ground nor shows the sky under it
  for (const l of [0, 1, 2]) { const P = sim.TG[l][0].attributes.position; let low = 1; for (let i = 0; i < P.count; i++) low = Math.min(low, P.getY(i)); assert.ok(low > 0 && low < 0.05, `spruces of level ${l} begin ${low} up`); }
  {
    const [g0, g1, g2] = [0, 1, 2].map((l) => sim.TG[l][1]), bottoms = [], rings = new Set();
    for (let i = 0; i < g0.attributes.position.count; i++) if (g0.attributes.normal.getY(i) < -0.99) bottoms.push(g0.attributes.position.getY(i).toFixed(5));
    for (let i = 0; i < g1.attributes.position.count; i++) if (g1.attributes.color.getX(i) < 0.9) rings.add(g1.attributes.position.getY(i).toFixed(5));
    assert.equal(bottoms.length, 7); assert.deepEqual([...rings].sort(), [...bottoms].sort(), 'the tents end where the crowns do');
    let low = 1; for (let i = 0; i < g2.attributes.position.count; i++) low = Math.min(low, g2.attributes.position.getY(i));
    assert.ok(low > 0.2 && low < 0.3, `the far mound begins ${low} up`);
  }
  // the tops of the near model's trees are the tops of the next one's: a chunk that changes its level keeps its skyline
  for (const k of [0, 1]) {
    const tops = (g) => { const o = [], P = g.attributes.position, C = g.attributes.color; for (let i = 0; i < P.count; i++) if (C.getX(i) > 0.95) o.push([P.getX(i), P.getY(i), P.getZ(i)]); return o; };
    const near = tops(sim.TG[0][k]), mid = tops(sim.TG[1][k]);
    assert.equal(near.length, 7); assert.equal(mid.length, 7);
    for (const [x, y, z] of near) assert.ok(mid.some((m) => Math.hypot(m[0] - x, m[1] - y, m[2] - z) < 1e-6));
  }
});

test('the six meshes of a chunk share its groups, in the cells of the chunk alone, and are drawn before the ground', () => {
  const added = [], sim = load(['clamp', 'sstep', 'hash2', 'vn', 'lin', 'hx', 'PAL', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'TREE_MOVE', 'treeSort', 'treeTurn', 'treeMx', 'TREE_K', 'treeCol', 'treeCell', 'tDL', 'treeGen', 'buildTrees'], {
    THREE, ...quality(true), X0: -4000, Z0: -4000, XM: 4000, ZM: 4000, CELL: 100, _m4: new THREE.Matrix4(), treeMat: new THREE.MeshLambertMaterial({ vertexColors: true }), scene: { add: (m) => added.push(m) },
    treeAt: () => 1, woodAt, conAt: (fx) => (fx > 41 ? 1 : 0.4), chAt: () => 20, watAt: () => 0, flatAt: () => 0, urbAt: () => 0, roadAt: () => 0, zgOcc: () => false, padAt: () => null, roadBlk: () => 0, zgAny: () => false,
    groundS: (x, z, o) => { o[0] = 0.2; o[1] = -0.1; return 300 + 0.2 * x - 0.1 * z; },
  });
  // the chunk (4, 3) of a phone's 1000 m: x from 0 to 1000, z from -1000 to 0; east of x = 150 all its trees are spruces
  const ims = sim.buildTrees(4, 3), CH = sim.TREE_CH, TS = sim.TS, M = new THREE.Matrix4(), C = new THREE.Color();
  assert.equal(CH, 1000); assert.equal(ims.length, 6); assert.deepEqual(added, ims);
  const want = [[], []];
  // its 40 x 40 cells, row by row. The middles of the first column and row lie on the chunk's border: their groups are the chunk's
  // also where they stand some metres beyond it
  for (let gj = -40; gj < 0; gj++) for (let gi = 0; gi < 40; gi++) { const t = sim.treeCell(gi, gj); if (t) want[t[5] ? 0 : 1].push(t); }
  assert.ok(want.flat().some((t) => t[0] < 0) && want.flat().some((t) => t[2] < -1000) && want.flat().every((t) => t[0] >= -11.25 && t[0] < 1000 && t[2] >= -1011.25 && t[2] < 0));
  assert.ok(want[0].length > 900 && want[1].length > 100, `${want[0].length} groups of spruces, ${want[1].length} of broadleaves`);
  for (let c = 0; c < 2; c++) {
    const near = ims[c];
    assert.equal(near.count, want[c].length, 'every group of the chunk');
    for (let l = 0; l < 3; l++) {
      const m = ims[2 * l + c];
      assert.equal(m.geometry, sim.TG[l][c]); assert.equal(m.material, near.material); assert.equal(m.count, near.count);
      assert.equal(m.instanceMatrix, near.instanceMatrix, 'one set of instance matrices for the three levels'); assert.equal(m.instanceColor, near.instanceColor);
      assert.equal(m.boundingSphere, near.boundingSphere, 'and one sphere for the frustum');
      assert.equal(m.visible, false, 'hidden until updateTrees shows it'); assert.equal(m.renderOrder, -1, 'before the ground');
      assert.ok(m.boundingSphere && m.boundingSphere.radius > 450 && m.boundingSphere.radius < 1000, `a sphere round the chunk for the frustum: ${m.boundingSphere?.radius}`);
    }
    // the instances are the groups, every one once, each with its own matrix and its own colour (in the order of their distance
    // from the eye, see the next test: not in the order treeCell gave them)
    const left = new Set(want[c]);
    for (let n = 0; n < near.count; n++) {
      near.getMatrixAt(n, M); near.getColorAt(n, C);
      let t = null; for (const q of left) if (Math.abs(q[0] - M.elements[12]) + Math.abs(q[2] - M.elements[14]) < 0.01) { t = q; break; }
      assert.ok(t, `instance ${n} is a group of the chunk that no other instance is`); left.delete(t);
      const W = sim.treeMx(t).elements; for (let k = 0; k < 16; k++) assert.ok(Math.abs(M.elements[k] - W[k]) < 1e-3 * Math.max(1, Math.abs(W[k])));
      const K = sim.treeCol(t[0], t[2], t[5], t[10], t[9], t[4], new THREE.Color()); assert.ok(Math.abs(C.r - K.r) + Math.abs(C.g - K.g) + Math.abs(C.b - K.b) < 1e-6);
    }
    assert.equal(left.size, 0);
  }
  // a chunk with no tree at all (a lake): six meshes that draw nothing
  const lake = load(['clamp', 'sstep', 'hash2', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'TREE_MOVE', 'treeSort', 'treeCell', 'tDL', 'treeGen', 'buildTrees'], {
    THREE, ...quality(true), X0: -4000, Z0: -4000, XM: 4000, ZM: 4000, CELL: 100, treeMat: new THREE.MeshLambertMaterial(), scene: { add() {} }, treeAt: () => 0,
  }).buildTrees(4, 3);
  assert.equal(lake.length, 6); assert.ok(lake.every((m) => m.count === 0 && !m.visible));
});

// Only the rows of cells were built in slices. The instances of a full chunk (some 1500 groups), their colours and the spheres of six
// meshes came in one piece at the end: twice the time a slice may take, once for every chunk of forest
test('a chunk is built in slices to its end, and one sphere holds its three levels of detail', () => {
  let now = 0, looked = 0; const clock = { now: () => (now += 0.5) }, added = [];   // every look at the clock takes half a millisecond
  const stubs = {
    THREE, ...quality(true), X0: -4000, Z0: -4000, XM: 4000, ZM: 4000, CELL: 100, _m4: new THREE.Matrix4(), treeMat: new THREE.MeshLambertMaterial({ vertexColors: true }),
    treeAt: () => 1, woodAt, conAt: () => 0.5, chAt: () => 24, watAt: () => 0, flatAt: () => 0, urbAt: () => 0, roadAt: () => { looked++; return 0; }, zgOcc: () => false, padAt: () => null, roadBlk: () => 0, zgAny: () => false,
    groundS: (x, z, o) => { o[0] = 0.7; o[1] = -0.6; return 300 + 0.7 * x - 0.6 * z; },   // a steep slope: the instances are sheared hard
  };
  const NAMES = ['clamp', 'sstep', 'hash2', 'vn', 'lin', 'hx', 'PAL', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'TREE_MOVE', 'treeSort', 'treeTurn', 'treeMx', 'TREE_K', 'treeCol', 'treeCell', 'tDL', 'treeGen', 'buildTrees'];
  const sim = load(NAMES, { ...stubs, performance: clock, scene: { add: (m) => added.push(m) } });
  // a slice may take a millisecond. The cells are looked at first (each one asks roadAt once), the instances are made after them
  const it = sim.treeGen(4, 3); let steps = 0, late = 0, r;
  do {
    sim.tDL = now + 1; const was = looked; r = it.next(); steps++;
    if (!r.done && looked === was) late++;
    assert.equal(added.length, r.done ? 6 : 0, 'nothing is in the scene before the chunk is whole');
  } while (!r.done);
  assert.ok(looked > 1500 && steps > 15, `${steps} slices for ${looked} cells`);
  assert.ok(late >= 3, `${late} slices ended while the instances were made`);
  // the same chunk built in one go (a new start does that): the same instances
  const ims = r.value, whole = load(NAMES, { ...stubs, scene: { add() {} } }).buildTrees(4, 3);
  for (let c = 0; c < 2; c++) { assert.ok(ims[c].count > 600); assert.equal(ims[c].count, whole[c].count); assert.deepEqual(ims[c].instanceMatrix.array, whole[c].instanceMatrix.array); assert.deepEqual(ims[c].instanceColor.array, whole[c].instanceColor.array); }
  // Every vertex of every level lies inside the one sphere of its kind with metres to spare (three.js makes the sphere of a sheared
  // instance too small: on real steep slopes vertices stood up to 4 m outside it), and the sphere is not much wider than that
  const p = new THREE.Vector3(), M = new THREE.Matrix4();
  for (let c = 0; c < 2; c++) {
    const S = ims[c].boundingSphere; let worst = -Infinity;
    for (let l = 0; l < 3; l++) {
      const m = ims[2 * l + c], P = m.geometry.attributes.position; assert.equal(m.boundingSphere, S);
      for (let n = 0; n < m.count; n++) { m.getMatrixAt(n, M); for (let i = 0; i < P.count; i++) worst = Math.max(worst, p.fromBufferAttribute(P, i).applyMatrix4(M).distanceTo(S.center) - S.radius); }
    }
    assert.ok(worst < -6 && worst > -60, `the furthest vertex is ${(-worst).toFixed(1)} m inside the sphere of ${S.radius.toFixed(0)} m`);
  }
});

// The brightness of a closed forest drawn with the models of one level, seen from `deg` under the horizon with the sun at `sun`: the
// models' own colours and normals under the light that wraps (as the shader's does) and a share of light from the sky, a patch 160 m
// wide seen from afar, the nearest surface in each of 200 x 200 points. (No leaves, no haze: it compares the models, not the picture)
function brightness(sim, lod, kind, deg, sun) {
  const S = 200, sc = S / 160, a = (deg * Math.PI) / 180, view = new THREE.Vector3(0, -Math.sin(a), Math.cos(a)), up = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
  const Z = new Float32Array(S * S).fill(Infinity), L = new Float32Array(S * S), p = new THREE.Vector3(), nm = new THREE.Matrix3(), n = new THREE.Vector3();
  const g = sim.TG[lod][kind], P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, I = g.index;
  for (let gj = -48; gj <= 48; gj++) for (let gi = -5; gi <= 5; gi++) {
    const t = sim.treeCell(gi, gj); if (!t) continue;
    const M = sim.treeMx(t), V = []; nm.getNormalMatrix(M);
    for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i).applyMatrix4(M); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); V.push([-p.x * sc + S / 2, -p.dot(up) * sc + S / 2, p.dot(view), n.x, n.y, n.z, C.getX(i)]); }
    for (let k = 0; k < I.count; k += 3) {
      const q = [V[I.getX(k)], V[I.getX(k + 1)], V[I.getX(k + 2)]], A = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      if (A >= 0) continue;   // turned away
      const lo = (i) => Math.max(0, Math.floor(Math.min(q[0][i], q[1][i], q[2][i]))), hi = (i) => Math.min(S - 1, Math.floor(Math.max(q[0][i], q[1][i], q[2][i])));
      for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
        const w = [0, 1, 2].map((i) => { const u = q[(i + 1) % 3], v = q[(i + 2) % 3]; return ((v[0] - u[0]) * (y + 0.5 - u[1]) - (v[1] - u[1]) * (x + 0.5 - u[0])) / A; });
        if (w[0] < 0 || w[1] < 0 || w[2] < 0) continue;
        const mix = (i) => w[0] * q[0][i] + w[1] * q[1][i] + w[2] * q[2][i], d = mix(2);
        if (d >= Z[y * S + x]) continue;
        Z[y * S + x] = d; n.set(mix(3), mix(4), mix(5)).normalize();
        L[y * S + x] = mix(6) * (0.35 * (0.6 + 0.4 * n.y) + 0.65 * Math.max(0, (n.dot(sun) + 0.3) / 1.3));
      }
    }
  }
  let sum = 0; const floor = 0.54 * (0.35 + 0.65 * (sun.y + 0.3) / 1.3);
  for (let k = 0; k < S * S; k++) sum += Z[k] < Infinity ? L[k] : floor;
  return sum / (S * S);
}
// A chunk changes its level whole, along its straight border. The middle tents of broadleaves were a fifth to a third lighter than the
// near crowns seen from low down (they had no dark underside and ended halfway up): a step in the forest some hundred metres ahead
test('a forest is about as light at every level of detail, seen from the angles it is flown over at', () => {
  const sun = (x, z) => new THREE.Vector3(x, 0.6, z).normalize(), out = [];
  for (const [what, con, kind] of [['broadleaves', 0, 1], ['spruces', 1, 0]]) {
    const sim = forest({ conAt: () => con, chAt: () => 16 });
    for (const [deg, where, s, most] of [[15, 'behind', sun(0, -0.8), 1.14], [15, 'to the side', sun(0.8, 0), 1.14], [30, 'behind', sun(0, -0.8), 1.1], [30, 'ahead', sun(0, 0.8), 1.1], [15, 'ahead', sun(0, 0.8), 1.22]]) {
      const b = [0, 1, 2].map((l) => brightness(sim, l, kind, deg, s)), mid = b[1] / b[0], far = b[2] / b[0];
      out.push(`${what}, ${deg} degrees down, the sun ${where}: ${mid.toFixed(2)} and ${far.toFixed(2)} of the near models`);
      assert.ok(mid > 0.9 && mid < most && far > 0.88 && far < most, out[out.length - 1]);
    }
  }
});

for (const [what, touch, gfx] of LEVELS) test(`a chunk shows the two meshes of the level its distance asks for (${what})`, () => {
  const q = quality(touch, gfx);
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TREE_LOD', 'TRU', 'treeSize', 'treeChunks', 'TREE_MOVE', 'treeSort', 'tDL', 'updateTrees'], {
    ...q, X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, scene: { remove() {} }, camera: { position: { x: 0, z: 0 } }, TU: { uTreeR: { value: 1 }, uTreeK: { value: 0 } },
    treeGen: function* () { return [0, 1, 2, 3, 4, 5].map(() => ({ visible: false, dispose() {} })); },
  });
  const { TREE_CH: CH, TREE_R, TREE_LOD, TREE_LOD2 } = sim, p = sim.camera.position;
  // the near models reach less far than a chunk is wide (at most the four chunks round a corner have them), the middle ones further, the far ones to the end
  // (a desktop can afford them a little further: five chunks at most)
  const most = q.GQ > 1 ? 5 : 4;
  assert.ok(TREE_LOD > 0.7 * CH && TREE_LOD < (q.GQ > 1 ? 1.2 : 1) * CH && TREE_LOD2 > TREE_LOD + 0.4 * CH && TREE_LOD2 < TREE_R - 0.4 * CH, `${TREE_LOD}, ${TREE_LOD2} of ${TREE_R}`);
  const all = [0, 0, 0];
  // in the middle of a chunk, at a corner of four, and somewhere
  for (const [fx, fz] of [[20.5, 20.5], [20, 20], [20.1, 20.73]]) {
    p.x = fx * CH; p.z = fz * CH;
    for (let k = 0; k < 400; k++) sim.updateTrees(p, 100, Infinity);
    const seen = [0, 0, 0];
    for (const t of sim.treeChunks.values()) {
      const d = Math.hypot(t.cx - p.x, t.cz - p.z), on = t.ims.map((m, i) => (m.visible ? i : -1)).filter((i) => i >= 0);
      if (!on.length) continue;
      const l = d < TREE_LOD ? 0 : d < TREE_LOD2 ? 1 : 2; seen[l]++; all[l]++;
      assert.deepEqual(on, [2 * l, 2 * l + 1], `a chunk ${d.toFixed(0)} m away`);
    }
    assert.ok(seen[0] >= 1 && seen[0] <= most && seen[1] + seen[2] >= 8, `${seen} chunks at the three levels`);
  }
  assert.ok(all[1] >= 4 && all[2] >= 8, `${all} chunks at the three levels, from three places`);
  // high up none is shown, at any level
  sim.updateTrees(p, 1600, 1 / 60); assert.ok([...sim.treeChunks.values()].every((t) => t.ims.every((m) => !m.visible)));
});

// What the graphics card is given: the triangles of every chunk that is shown, in a land that is all forest (before the frustum
// leaves any out). A chunk is built when its middle is within TREE_R and shown while it reaches into the circle of trees, TREE_V at
// its widest (updateTrees). The balls: 90 triangles (58 for a fir) to a tree in the chunks whose middle was nearer than 1.15 chunks
// (0.8 at the low level), 20 (12) beyond
for (const [what, touch, gfx] of LEVELS) test(`a forest all round costs fewer triangles than the balls did (${what})`, () => {
  const q = quality(touch, gfx), { TREE_CH: CH, TREE_R, TREE_V, TS } = load(['TREE_CH'], q), { TREE_LOD, TREE_LOD2 } = load(['TREE_LOD'], { ...q, TREE_CH: CH });
  const TG = forest({}, touch, gfx).TG, per = (CH / TS) ** 2 * 0.96, was = (d, con) => (d < q.q3(0.8, 1.15, 1.15) * CH ? (con ? 58 : 90) : con ? 12 : 20);
  const now = (d, con) => TG[d < TREE_LOD ? 0 : d < TREE_LOD2 ? 1 : 2][con ? 0 : 1].index.count / 3;
  // the camera in the middle of a chunk, at a corner of four, in the middle of an edge and somewhere
  for (const [fx, fz] of [[0.5, 0.5], [0, 0], [0.5, 0], [0.3, 0.8]]) for (const con of [false, true]) {
    let a = 0, b = 0, shown = 0; const n = Math.ceil(TREE_R / CH) + 1;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const dx = Math.abs((i + 0.5 - fx) * CH), dz = Math.abs((j + 0.5 - fz) * CH), d = Math.hypot(dx, dz);
      if (d < TREE_R && Math.hypot(Math.max(dx - CH / 2, 0), Math.max(dz - CH / 2, 0)) < TREE_V) { shown++; a += per * was(d, con); b += per * now(d, con); }
    }
    assert.ok(shown >= 12, `${shown} chunks shown`);
    // broadleaves: a quarter fewer at least, mostly a third to a half; spruces: fewer everywhere, if by little where four chunks are near
    assert.ok(b < (con ? 0.97 : 0.75) * a, `${con ? 'spruces' : 'broadleaves'}, camera at (${fx}, ${fz}) of its chunk: ${Math.round(b / 1000)} thousand triangles in ${shown} chunks, it was ${Math.round(a / 1000)} thousand`);
  }
});

// A chunk's groups are drawn in the order they lie in its buffers. In the order they were made (row by row from north to south) a
// forest flown over looking north was shaded three crowns deep and more: where the old balls shaded 0.64 tree fragments a pixel of
// the picture, the closed canopy shaded 1.48. (The player's phone had stopped holding 60 pictures a second, '60 slicic ni vec':
// this was the one cost of the new forest that could be measured to be higher than the old one's)
// The crowns shaded per covered point of a picture, as the card counts them: the groups of one mesh in the order of its buffer,
// seen from `eye` looking along `deg` (0 north, 90 east) from 12 degrees over the horizon, a strip 200 m wide from 20 to 700 m
// ahead on a grid of 160 x 160; a fragment is shaded where nothing nearer has been drawn before it. `kind`: 0 the spruces of the
// chunk, 1 its broadleaves, or both, one mesh after the other as the card is given them
function shaded(sim, ims, lod, kind, eye, deg) {
  const S = 160, a = (12 * Math.PI) / 180, h = (deg * Math.PI) / 180, fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const Z = new Float32Array(S * S).fill(Infinity), p = new THREE.Vector3(), M = new THREE.Matrix4();
  let runs = 0, drawn = 0;
  for (const c of kind === 'both' ? [0, 1] : [kind]) for (let n = 0, im = ims[c], g = sim.TG[lod][c], P = g.attributes.position, I = g.index; n < im.count; n++) {
    im.getMatrixAt(n, M);
    const ex = M.elements[12] - eye[0], ez = M.elements[14] - eye[1], ahead = ex * fx + ez * fz;
    if (ahead < 20 || ahead > 700 || Math.abs(ex * rx + ez * rz) > 100) continue;
    drawn++;
    const V = [];
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(M);
      const dx = p.x - eye[0], dz = p.z - eye[1], f = dx * fx + dz * fz, y = p.y - 300;
      // across the picture, up the picture, and into it
      V.push([(dx * rx + dz * rz + 100) * (S / 200), (y * Math.cos(a) + f * Math.sin(a)) * (S / 190), f * Math.cos(a) - y * Math.sin(a)]);
    }
    for (let k = 0; k < I.count; k += 3) {
      const q = [V[I.getX(k)], V[I.getX(k + 1)], V[I.getX(k + 2)]], A = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      if (A <= 0) continue;   // turned away
      const lo = (i) => Math.max(0, Math.floor(Math.min(q[0][i], q[1][i], q[2][i]))), hi = (i) => Math.min(S - 1, Math.floor(Math.max(q[0][i], q[1][i], q[2][i])));
      for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
        const w = [0, 1, 2].map((i) => { const u = q[(i + 1) % 3], v = q[(i + 2) % 3]; return ((v[0] - u[0]) * (y + 0.5 - u[1]) - (v[1] - u[1]) * (x + 0.5 - u[0])) / A; });
        if (w[0] < 0 || w[1] < 0 || w[2] < 0) continue;
        const d = w[0] * q[0][2] + w[1] * q[1][2] + w[2] * q[2][2];
        if (d < Z[y * S + x]) { Z[y * S + x] = d; runs++; }
      }
    }
  }
  let seen = 0; for (let k = 0; k < S * S; k++) if (Z[k] < Infinity) seen++;
  return { deep: runs / seen, drawn, share: seen / (S * S) };
}
const CHUNK = ['clamp', 'sstep', 'hash2', 'vn', 'lin', 'hx', 'PAL', 'treeGeo', 'standGeo', 'TG', 'TREE_CH', 'TREE_LOD', 'treeChunks', 'TREE_MOVE', 'treeSort', 'treeTurn', 'treeMx', 'TREE_K', 'treeCol', 'treeCell', 'tDL', 'treeGen', 'buildTrees'];
const land = (con) => ({
  THREE, ...quality(true), X0: -4000, Z0: -4000, XM: 4000, ZM: 4000, CELL: 100, _m4: new THREE.Matrix4(), treeMat: new THREE.MeshLambertMaterial({ vertexColors: true }), scene: { add() {} },
  treeAt: () => 1, woodAt, conAt: () => con, chAt: () => 20, watAt: () => 0, flatAt: () => 0, urbAt: () => 0, roadAt: () => 0, zgOcc: () => false, padAt: () => null, roadBlk: () => 0, zgAny: () => false,
  groundS: (x, z, o) => { o[0] = 0; o[1] = 0; return 300; },
});

test('the groups of a chunk lie nearest the eye first, each with its own matrix and colour, and again from another place', () => {
  const sim = load(CHUNK, land(0.5)), ims = sim.buildTrees(4, 3), M = new THREE.Matrix4(), C = new THREE.Color();
  const pairs = (im) => { const o = new Map(); for (let n = 0; n < im.count; n++) { im.getMatrixAt(n, M); im.getColorAt(n, C); o.set(M.elements.join(), [C.r, C.g, C.b].join()); } return o; };
  const far = (im, x, z) => { const o = []; for (let n = 0; n < im.count; n++) { im.getMatrixAt(n, M); o.push(Math.hypot(M.elements[12] - x, M.elements[14] - z)); } return o; };
  // (in rings: the span of the distances in 256 steps, under 6 m each for a chunk of a kilometre; inside a ring in any order)
  const rising = (a) => a.every((d, i) => !i || d >= a[i - 1] - 6);
  for (const c of [0, 1]) {
    const im = ims[c], was = pairs(im), vm = im.instanceMatrix.version, vc = im.instanceColor.version;
    assert.ok(im.count > 500 && was.size === im.count, `${im.count} groups, no two alike`);
    // as built: from where the camera is. No camera has been anywhere here: the origin, a corner of this chunk
    assert.ok(rising(far(im, 0, 0)), 'built nearest first'); assert.ok(!rising(far(im, 800, -300)));
    sim.treeSort(im, 800, -300);
    assert.ok(rising(far(im, 800, -300)), 'nearest first from the new place'); assert.ok(!rising(far(im, 0, 0)));
    assert.deepEqual(pairs(im), was, 'every group has kept its matrix and its colour');
    assert.equal(im.instanceMatrix.version, vm + 1, 'the matrices go to the card anew'); assert.equal(im.instanceColor.version, vc + 1, 'and the colours');
    // the plainer models of the same groups are in order with them: one pair of buffers for the three levels
    for (const l of [1, 2]) { assert.equal(ims[2 * l + c].instanceMatrix, im.instanceMatrix); assert.equal(ims[2 * l + c].instanceColor, im.instanceColor); assert.equal(ims[2 * l + c].count, im.count); }
  }
  // nothing to put in order: the mesh of a chunk without trees, a single group, a mesh of a test that is none
  for (const m of [{ count: 0, instanceMatrix: null, instanceColor: null }, { count: 1, instanceMatrix: null, instanceColor: null }, {}]) sim.treeSort(m, 0, 0);
  // the room for the keys holds every group a chunk can have: one to a cell
  assert.equal(sim.TREE_N, (sim.TREE_CH / sim.TS) ** 2); assert.ok(ims[0].count + ims[1].count <= sim.TREE_N);
  for (const [touch, gfx] of [[true, 'low'], [false, 'auto']]) { const q = load(['TREE_CH', 'TREE_MOVE'], quality(touch, gfx)); assert.equal(q.TREE_N, (q.TREE_CH / q.TS) ** 2); }
});

// (What is left over one, some 1.45 for broadleaves and 1.3 for spruces, is inside the groups: the seven trees of one instance stand
// in front of one another and are drawn in the order of their model. The far model is one mound: 1.0 to 1.1)
test('a forest is shaded about one group deep whichever way it is flown over, not three and more as in the order it is made', () => {
  const out = [];
  for (const [what, con, kind] of [['broadleaves', 0, 1], ['spruces', 1, 0]]) {
    const sim = load(CHUNK, land(con)), ims = sim.buildTrees(4, 3), im = ims[kind];
    assert.ok(im.count > 1300 && ims[1 - kind].count === 0);
    // the chunk (4, 3): x from 0 to 1000, z from -1000 to 0. The eye stands inside it near the side it looks away from
    for (const [dir, deg, eye] of [['north', 0, [500, -40]], ['east', 90, [40, -500]], ['south', 180, [500, -960]], ['west', 270, [960, -500]]]) {
      for (const lod of dir === 'north' ? [0, 1, 2] : [1, 2]) {
        // in the order the groups are made: the rows from north to south, each from west to east (a sort from far in the north-west)
        sim.treeSort(im, -3e4, -3e5); const made = shaded(sim, ims, lod, kind, eye, deg);
        sim.treeSort(im, eye[0], eye[1]); const near = shaded(sim, ims, lod, kind, eye, deg);
        out.push(`${what}, level ${lod}, looking ${dir}: ${made.deep.toFixed(2)} deep as made, ${near.deep.toFixed(2)} nearest first (${near.drawn} groups over ${(near.share * 100).toFixed(0)} % of the picture)`);
        assert.ok(near.drawn > 150 && near.share > 0.5, out[out.length - 1]);
        assert.ok(near.deep < (lod === 2 ? 1.2 : con ? 1.4 : 1.6), out[out.length - 1]);
        // (looking south the order they are made in is nearest first already)
        assert.ok(near.deep < made.deep + 0.06, out[out.length - 1]);
        if (dir === 'north') assert.ok(made.deep > (lod === 2 ? 2.1 : 3.3), out[out.length - 1]);
      }
      // and an eye that has moved on a little since the groups were put in order sees them hardly deeper
      const [ex, ez] = eye; sim.treeSort(im, ex, ez);
      const h = (deg * Math.PI) / 180, moved = shaded(sim, ims, 1, kind, [ex + 80 * Math.sin(h) + 30 * Math.cos(h), ez - 80 * Math.cos(h) + 30 * Math.sin(h)], deg);
      assert.ok(moved.deep < (con ? 1.4 : 1.6), `${what}, looking ${dir}, 85 m further on: ${moved.deep.toFixed(2)} deep`);
    }
  }
  // Where spruces and broadleaves grow together the two kinds of a chunk are two meshes, drawn one after the other, and the second
  // cannot profit from the order of the first: some two groups deep, where it was three and a half. (What is left of the cost
  // of the order inside a chunk; one mesh for both kinds would take it away)
  const sim = load(CHUNK, land(0.5)), ims = sim.buildTrees(4, 3), eye = [500, -40];
  assert.ok(ims[0].count > 500 && ims[1].count > 500);
  for (const lod of [0, 1, 2]) {
    for (const c of [0, 1]) sim.treeSort(ims[c], -3e4, -3e5);
    const made = shaded(sim, ims, lod, 'both', eye, 0);
    for (const c of [0, 1]) sim.treeSort(ims[c], eye[0], eye[1]);
    const near = shaded(sim, ims, lod, 'both', eye, 0), line = `half spruces, level ${lod}, looking north: ${made.deep.toFixed(2)} deep as made, ${near.deep.toFixed(2)} nearest first`;
    assert.ok(near.deep < (lod === 2 ? 1.7 : 2.3) && near.deep < made.deep - 0.7 && made.deep > (lod === 2 ? 2.2 : 3.1), line);
  }
});

// The order is taken from where the camera is: updateTrees says where (treeEye) and treeGen puts the groups in order in its
// last slice. With the two apart (a chunk put in order from the origin, or from a place of long ago) the chunk would count as
// in order and be drawn from behind until the camera had moved on
test('a chunk built round the camera is in order from where the camera is, and knows it', () => {
  const p = { x: 1234, z: -2345 }, added = [];
  const sim = load([...CHUNK, 'TRU', 'treeSize', 'updateTrees'], { ...land(0.5), W: 80, H: 80, TU: { uTreeR: { value: 1 }, uTreeK: { value: 0 } }, camera: { position: p }, scene: { add: (m) => added.push(m), remove() {} } });
  for (let k = 0; k < 20000 && sim.treeChunks.size < 6; k++) sim.updateTrees(p, 100, Infinity);
  assert.ok(sim.treeChunks.size >= 6 && added.length === sim.treeChunks.size * 6, `${sim.treeChunks.size} chunks`);
  const M = new THREE.Matrix4(); let groups = 0;
  for (const t of sim.treeChunks.values()) {
    assert.deepEqual([t.ex, t.ez], [p.x, p.z]);
    for (const c of [0, 1]) {
      const im = t.ims[c]; let last = -Infinity;
      for (let n = 0; n < im.count; n++) { im.getMatrixAt(n, M); const d = Math.hypot(M.elements[12] - p.x, M.elements[14] - p.z); assert.ok(d >= last - 6, `group ${n} of a chunk at ${t.cx}, ${t.cz} lies ${d.toFixed(0)} m off, after one ${last.toFixed(0)} m off`); last = d; groups++; }
    }
  }
  assert.ok(groups > 5000, `${groups} groups`);
});

// updateTrees keeps the order up: a chunk is put in order again when the camera has moved TREE_MOVE and a quarter of its distance
// to the chunk since the last time, the chunk most out of order first, one chunk a call
test('a chunk is put in order again when the camera has moved far enough for it, the most outdated first, one a call, shown ones only', () => {
  const sorts = []; let made = 0;
  const sim = load(['clamp', 'sstep', 'TREE_CH', 'TREE_LOD', 'TRU', 'treeSize', 'treeChunks', 'TREE_MOVE', 'tDL', 'updateTrees'], {
    ...quality(true), X0: 0, Z0: 0, W: 400, H: 400, CELL: 100, scene: { remove() {} }, camera: { position: { x: 0, z: 0 } }, TU: { uTreeR: { value: 1 }, uTreeK: { value: 0 } },
    treeGen: function* () { const id = made++; return [0, 1, 2, 3, 4, 5].map((m) => ({ visible: false, dispose() {}, id, m })); },
    treeSort: (im, x, z) => sorts.push([im.id, im.m, x, z]),
  });
  const { TREE_CH: CH, TREE_MOVE } = sim, p = { x: 20.5 * CH, z: 20.5 * CH }, x0 = p.x;
  assert.equal(CH, 1000); assert.equal(TREE_MOVE, 90);
  for (let k = 0; k < 400; k++) sim.updateTrees(p, 100, Infinity);
  const here = [...sim.treeChunks.values()].find((t) => t.cx === p.x && t.cz === p.z), east = [...sim.treeChunks.values()].find((t) => t.cx === p.x + CH && t.cz === p.z);
  assert.ok(here && east && sim.treeChunks.size > 15);
  assert.equal(sorts.length, 0, 'a camera that stands still: every chunk is in the order it was built in');
  assert.ok([...sim.treeChunks.values()].every((t) => t.ex === p.x && t.ez === p.z), 'each chunk knows where the eye was when it was put in order');
  // 80 m on: none yet. 100 m on: the chunk the camera is over, its two kinds, from where the camera is now, and no other
  p.x = x0 + 80; sim.updateTrees(p, 100, 1 / 60); assert.equal(sorts.length, 0);
  p.x = x0 + 100; sim.updateTrees(p, 100, 1 / 60);
  assert.deepEqual(sorts, [[here.ims[0].id, 0, p.x, p.z], [here.ims[1].id, 1, p.x, p.z]]);
  assert.deepEqual([here.ex, here.ez], [p.x, p.z]);
  for (let k = 0; k < 5; k++) sim.updateTrees(p, 100, 1 / 60);
  assert.equal(sorts.length, 2, 'once, and the chunks further off are not due yet');
  // 200 m on: the chunk to the east is 300 m off now and due at 90 + 75 m (it has 200), the one under the camera at 90 (it has
  // 100): the eastern one is the more out of order, and each call takes one chunk
  sorts.length = 0; p.x = x0 + 200; sim.updateTrees(p, 100, 1 / 60);
  assert.deepEqual(sorts.map((s) => s[0]), [east.ims[0].id, east.ims[0].id]);
  sim.updateTrees(p, 100, 1 / 60);
  assert.deepEqual(sorts.map((s) => s[0]), [east.ims[0].id, east.ims[0].id, here.ims[0].id, here.ims[0].id]);
  let calls = 0; for (let n = sorts.length; calls < 60; calls++) { sim.updateTrees(p, 100, 1 / 60); if (sorts.length === n) break; n = sorts.length; }
  assert.ok(calls < 30 && new Set(sorts.map((s) => s[0])).size === sorts.length / 2, `${sorts.length / 2} chunks, each once, then none`);
  // high up no tree is drawn and none is put in order, however far the camera goes; back down they are, one a call
  sorts.length = 0; p.x = x0 + 900; sim.updateTrees(p, 1600, 1 / 60); sim.updateTrees(p, 1600, 1 / 60);
  assert.equal(sorts.length, 0);
  sim.updateTrees(p, 100, 1 / 60); assert.equal(sorts.length, 2); sim.updateTrees(p, 100, 1 / 60); assert.equal(sorts.length, 4);
});
