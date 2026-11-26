// The two old-town buildings at the back of the square, both assembled from the medieval kit:
//   Made North      a Renaissance makers' shop with a lean-to workshop and a woodcarver whittling outside
//   Dancing Thunes  a stone hall and tower turned nightclub: stained glass, a moon in neon, a mirror ball
// Inside each building everything is laid out in kit metres (group `k`, scaled by KIT_SCALE), with the
// front on +z. Positions handed back to the street (door, light smears) are in street units.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as T from "./textures.js";
import { KIT_SCALE as S, faces } from "./kit.js";
import { toon, glow, fx, MAT } from "./props.js";
import { sky, night, nightOnly, dayColor, litPane, lerp } from "./weather.js";

const PI = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SLAB = 0.16; // pavement island thickness, in street units

// wall cells by what they are, so the storeys below read as a plan
const P = {
  stone: "Wall_UnevenBrick_Straight",
  stoneDoor: "Wall_UnevenBrick_Door_Round",
  stoneArch: "Wall_UnevenBrick_Window_Wide_Round+Window_Wide_Round1",
  stoneArchS: "Wall_UnevenBrick_Window_Wide_Round+Window_Wide_Round1+WindowShutters_Wide_Round_Open",
  stoneSlit: "Wall_UnevenBrick_Window_Thin_Round+Window_Thin_Round1",
  stoneShop: "Wall_UnevenBrick_Window_Wide_Flat+Window_Wide_Flat1+WindowShutters_Wide_Flat_Open",
  plaster: "Wall_Plaster_Straight",
  braceL: "Wall_Plaster_Straight_L",
  braceR: "Wall_Plaster_Straight_R",
  grid: "Wall_Plaster_WoodGrid",
  plasterArch: "Wall_Plaster_Window_Wide_Round+Window_Wide_Round1",
  plasterArchS: "Wall_Plaster_Window_Wide_Round+Window_Wide_Round1+WindowShutters_Wide_Round_Open",
  plasterSlit: "Wall_Plaster_Window_Thin_Round+Window_Thin_Round1",
  plasterSlitS: "Wall_Plaster_Window_Thin_Round+Window_Thin_Round1+WindowShutters_Thin_Round_Open",
};
// the hole each window cell leaves, in metres: [width, height, centre height above the storey floor]
const HOLE = { arch: [1.3, 1.75, 1.87], slit: [0.84, 1.62, 1.82], shop: [1.56, 1.6, 1.73], grid: [1.7, 1.75, 1.95] };

function shell(destination) {
  const g = new THREE.Group();
  g.userData.destination = destination;
  const k = new THREE.Group();
  k.scale.setScalar(S);
  k.position.y = SLAB;
  g.add(k);
  return { g, k };
}

// one storey's walls along one face; `cells` lists a P key (or null to leave a gap) per cell, left to right
function wallRow(b, at, y, cells, ox = 0, oz = 0) {
  cells.forEach((key, i) => {
    if (!key) return;
    const [x, z, yaw] = at(i);
    for (const name of (P[key] ?? key).split("+")) b.put(name, x + ox, y, z + oz, yaw, { glass: false });
  });
}

// a frame of reference standing on a wall cell: +z out of the wall, origin at the storey floor
function onCell(k, at, i, y = 0, ox = 0, oz = 0) {
  const [x, z, yaw] = at(i);
  const c = new THREE.Group();
  c.position.set(x + ox, y, z + oz);
  c.rotation.y = yaw;
  k.add(c);
  return c;
}

// the lit room behind a window: an unlit plane tucked inside the wall's thickness
function pane(cell, windows, map, [w, h, y], { base = 1, day = 0.55, halo = 0, haloColor = 0xffb15c, inset = 0.15 } = {}) {
  const mat = litPane(new THREE.MeshBasicMaterial({ map }), base, day);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(0, y, -inset);
  cell.add(m);
  windows.push(mat);
  if (halo > 0) {
    const s = glow(haloColor, Math.max(w, h) * 2.2, halo);
    s.position.set(0, y, 0.55);
    cell.add(s);
  }
  return mat;
}

const paneCache = new Map();
function roomMap(kind, [w, h], seed) {
  const key = `${kind}|${w}|${h}|${seed}`;
  if (!paneCache.has(key)) paneCache.set(key, T.windowPane({ kind, cols: 1, rows: 1, w: 192, h: Math.round((192 * h) / w), seed }));
  return paneCache.get(key);
}

// hover outline: the edges of a few simple solids that roughly wrap the building
function outline(color, geos) {
  const edges = geos.map((g) => new THREE.EdgesGeometry(g, 25));
  const line = new THREE.LineSegments(mergeGeometries(edges, false), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
  for (const g of [...geos, ...edges]) g.dispose();
  return fx(line);
}
function gabledSolid(w, wallH, roofH, d, x = 0, z = 0) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, wallH), new THREE.Vector2(0, wallH + roofH), new THREE.Vector2(-w / 2, wallH)]);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(x, 0, z - d / 2);
}

function box(w, h, d, mat, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  return m;
}

// Small flat-coloured props (posts, pots, bench legs, the carver's limbs) would each cost a draw
// call in every pass. A batch bakes each one's colour into its vertices and merges the lot, so a
// whole group of them is one mesh. Everything in a batch moves together.
const propMat = toon({ vertexColors: true });
const METAL = 0x242a2f, DARK_WOOD = 0x2a241f;
function batch() {
  const geos = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  const api = {
    add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      c.set(color);
      const n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.applyMatrix4(m.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one));
      geos.push(g);
      return api;
    },
    box: (w, h, d, color, x, y, z, ry = 0) => api.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, 0, ry, 0),
    cyl: (rt, rb, h, color, x, y, z, seg = 10) => api.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z),
    ball: (r, color, x, y, z) => api.add(new THREE.SphereGeometry(r, 8, 6), color, x, y, z),
    mesh() {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), propMat);
      for (const g of geos) g.dispose();
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    },
  };
  return api;
}

// An iron lantern with a candle in it, hanging by its ring at the origin. Its ironwork goes into
// the caller's batch at (x, y, z); the candle and halo come back as a group to add beside it.
const flameMat = new THREE.MeshBasicMaterial({ color: 0xffdca0 });
dayColor(flameMat.color, 0xa9a595);
function lantern(iron, x, y, z, { color = 0xffc37a, light = 0, halo = 0.5 } = {}) {
  iron.add(new THREE.ConeGeometry(0.19, 0.13, 4), METAL, x, y + 0.19, z, 0, PI / 4, 0);
  iron.box(0.22, 0.03, 0.22, METAL, x, y - 0.14, z);
  for (const dx of [-0.095, 0.095]) for (const dz of [-0.095, 0.095]) iron.box(0.022, 0.26, 0.022, METAL, x + dx, y, z + dz);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.2, 0.15), flameMat), glow(color, 1.5, halo));
  if (light > 0) g.add(nightOnly(new THREE.PointLight(color, light, 0, 2), "intensity"));
  return g;
}
// the same lantern hung off a wall on an iron arm; (x, y) is on a wall cell frame, +z out of the wall
function wallLantern(iron, x, y, opts) {
  iron.box(0.04, 0.04, 0.5, METAL, x, y + 0.34, 0.33).box(0.03, 0.14, 0.03, METAL, x, y + 0.26, 0.52);
  return lantern(iron, x, y, 0.52, opts);
}

// ---- the woodcarver -------------------------------------------------------------------------------------
// Sits on a three-legged stool, a half-carved spoon in one hand and a knife in the other.
// Built in metres, facing +z. Each part that moves on its own (body, head, the two halves of each
// arm) is one batch. userData.update strokes the knife and drops shavings.
function whittler() {
  const g = new THREE.Group();
  const SKIN = 0xb98a68, SHIRT = 0x6f7a63, APRON = 0x5b4330, HOSE = 0x3b3a44, BOOT = 0x2a211b, CAP = 0x7a2f2a, BEARD = 0xb9b3a6, PALE = 0xcdb48c, STEEL = 0x9aa3a8;
  const joint = (parent, x, y, z) => {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    parent.add(j);
    return j;
  };

  // stool, legs and the pile of shavings at his feet
  const seat = batch();
  seat.cyl(0.2, 0.2, 0.06, DARK_WOOD, 0, 0.44, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + 0.5;
    seat.add(new THREE.CylinderGeometry(0.025, 0.03, 0.46, 6), DARK_WOOD, Math.cos(a) * 0.15, 0.22, Math.sin(a) * 0.15, Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
  }
  for (const sx of [-1, 1]) {
    seat.add(new THREE.BoxGeometry(0.15, 0.14, 0.44), HOSE, sx * 0.12, 0.54, 0.2, 0, sx * 0.14, 0);
    seat.add(new THREE.BoxGeometry(0.12, 0.44, 0.13), HOSE, sx * 0.16, 0.26, 0.42, 0.08, 0, 0);
    seat.box(0.13, 0.1, 0.26, BOOT, sx * 0.165, 0.05, 0.48);
  }
  seat.add(new THREE.ConeGeometry(0.22, 0.07, 9), PALE, 0.02, 0.035, 0.66);
  g.add(seat.mesh());

  // body leaning into the work
  const body = joint(g, 0, 0.5, 0);
  body.rotation.x = 0.2;
  body.add(batch().box(0.38, 0.52, 0.24, SHIRT, 0, 0.3, 0).box(0.3, 0.46, 0.03, APRON, 0, 0.24, 0.13).box(0.42, 0.1, 0.26, SHIRT, 0, 0.53, 0).mesh());
  const head = joint(body, 0, 0.7, 0.03);
  head.rotation.x = 0.32;
  head.add(
    batch()
      .add(new THREE.SphereGeometry(0.115, 12, 10), SKIN)
      .add(new THREE.ConeGeometry(0.085, 0.16, 8), BEARD, 0, -0.1, 0.07, 0.35)
      .box(0.035, 0.05, 0.04, SKIN, 0, -0.01, 0.12)
      .add(new THREE.CylinderGeometry(0.15, 0.135, 0.05, 12), CAP, 0.01, 0.09, -0.01, 0, 0, 0.12)
      .add(new THREE.SphereGeometry(0.11, 10, 8, 0, PI * 2, 0, PI / 2), CAP, 0.03, 0.105, -0.02, 0, 0, 0.12)
      .add(new THREE.ConeGeometry(0.02, 0.2, 5), 0x8fb28a, 0.13, 0.19, -0.06, -0.5, 0, -0.5) // a feather in his cap
      .mesh()
  );

  // arms: shoulder pivot -> upper arm -> elbow pivot -> forearm, hand and whatever it holds
  const arm = (sx, held) => {
    const shoulder = joint(body, sx * 0.23, 0.5, 0.02);
    shoulder.add(batch().box(0.11, 0.3, 0.12, SHIRT, 0, -0.14, 0).mesh());
    const elbow = joint(shoulder, 0, -0.28, 0);
    elbow.add(held(batch().box(0.095, 0.27, 0.1, SHIRT, 0, -0.12, 0).ball(0.055, SKIN, 0, -0.28, 0)).mesh());
    return { shoulder, elbow };
  };
  const hold = arm(1, (b) => b.add(new THREE.CylinderGeometry(0.022, 0.03, 0.34, 6), PALE, -0.04, -0.3, 0.04, 0.5, 0, 1.2).ball(0.045, PALE, -0.2, -0.36, 0.1)); // the spoon blank
  const carve = arm(-1, (b) => b.add(new THREE.BoxGeometry(0.02, 0.035, 0.15), STEEL, 0.02, -0.32, 0.05, 0.3, 0.4, 0)); // the knife
  hold.shoulder.rotation.set(-0.5, 0, -0.3);
  hold.elbow.rotation.set(-1.25, 0, 0);

  // a few curls of wood on their way down
  const curlGeo = new THREE.TorusGeometry(0.022, 0.008, 4, 8, PI * 1.5);
  const curlMat = toon({ color: PALE });
  const curls = [];
  for (let i = 0; i < 5; i++) {
    const m = fx(new THREE.Mesh(curlGeo, curlMat));
    curls.push({ m, phase: i / 5, dx: ((i * 37) % 11) / 11 - 0.5 });
    g.add(m);
  }

  g.userData.update = (dt, t) => {
    // a quick push away from the body, a slower draw back
    const c = (t * 0.9) % 1;
    const stroke = c < 0.3 ? Math.sin((c / 0.3) * PI * 0.5) : Math.cos(((c - 0.3) / 0.7) * PI * 0.5);
    carve.shoulder.rotation.set(-0.42 - stroke * 0.16, 0, 0.3 - stroke * 0.05);
    carve.elbow.rotation.set(-1.3 + stroke * 0.34, 0, 0);
    head.rotation.x = 0.32 + Math.sin(t * 0.9 * PI * 2) * 0.02;
    head.rotation.y = Math.sin(t * 0.23) * 0.12;
    body.rotation.x = 0.2 + stroke * 0.015;
    for (const s of curls) {
      const life = (t * 0.45 + s.phase) % 1;
      s.m.position.set(0.02 + s.dx * 0.16 * life, 0.66 - life * life * 0.62, 0.5 + life * 0.14);
      s.m.rotation.set(life * 9 + s.phase * 6, life * 5, s.phase * 4);
      s.m.visible = life < 0.94;
    }
  };
  return g;
}

// A potter's-wheel shape for the display bench. The profile closes over the top, like a pot filled to the brim.
function pot(kind) {
  const profile = {
    jug: [[0, 0], [0.09, 0], [0.13, 0.08], [0.12, 0.2], [0.06, 0.27], [0.07, 0.33], [0, 0.31]],
    bowl: [[0, 0], [0.06, 0], [0.13, 0.06], [0.15, 0.11], [0, 0.07]],
    vase: [[0, 0], [0.06, 0], [0.09, 0.12], [0.05, 0.26], [0.07, 0.36], [0, 0.34]],
  }[kind];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 10);
}

// ---- Made North: the makers' shop -----------------------------------------------------------------------
export function buildArtisan(kit) {
  const { g, k } = shell("artisan");
  const b = kit.builder();
  const W = 3, D = 4; // cells: 6 m across the front, 8 m deep
  const f = faces(W, D);
  const windows = [];
  const candle = litPane(new THREE.MeshBasicMaterial({ color: 0xf0b866 }), 1, 0.5);

  // stone ground floor, half-timbered upper floor
  wallRow(b, f.front, 0, ["stoneDoor", "stoneShop", "stoneShop"]);
  wallRow(b, f.right, 0, ["stoneArch", "stone", "stoneArchS", "stone"]);
  wallRow(b, f.back, 0, ["stone", "stone", "stone"]);
  wallRow(b, f.left, 0, ["stone", "stoneArchS", "stone", "stone"]);
  wallRow(b, f.front, 3, ["braceR", "plasterArchS", "braceL"]);
  wallRow(b, f.right, 3, ["plasterSlitS", "grid", "plasterArchS", "braceL"]);
  wallRow(b, f.back, 3, ["plaster", "plaster", "plaster"]);
  wallRow(b, f.left, 3, ["braceR", "plaster", "plasterArchS", "braceL"]);
  for (const [x, z, yaw] of [[W, -D, 0], [W, D, -PI / 2], [-W, D, PI], [-W, -D, PI / 2]]) {
    b.put("Corner_Exterior_Brick", x, 0, z, yaw);
    b.put("Corner_Exterior_Wood", x, 3, z);
  }
  // gables, roof, a dormer on the slope that faces the square, chimney
  b.put("Roof_Front_Brick6", 0, 6, D).put("Roof_Front_Brick6", 0, 6, -D, PI);
  b.put("Roof_RoundTiles_6x8", 0, 6, 0);
  b.put("Roof_Dormer_RoundTile", 0.75, 7.25, -0.6);
  b.put("Prop_Chimney", -1.7, 6.9, -1.8);

  // the door stands open
  b.put("DoorFrame_Round_WoodDark", -2, 0, D);
  b.put("Door_1_Round", -2.52, 0, D - 0.12, 1.0);
  const doorCell = onCell(k, f.front, 0);
  pane(doorCell, windows, roomMap("glow", [1.1, 2.3], 21), [1.12, 2.36, 1.18], { inset: 0.34, halo: 0.22 });

  // lean-to workshop against the wall that faces the square
  b.put("Roof_Wooden_2x1_L", W + 0.05, 2.25, 3, PI / 2).put("Roof_Wooden_2x1_R", W + 0.05, 2.25, 1, PI / 2);
  b.put("Prop_Wagon", 4.75, 0, -1.55, 0.08);
  b.put("Prop_Crate", 4.72, 0.72, -2.2, 0.3, { scale: 0.62 }).put("Prop_Crate", 4.35, 0, 0.55, 0.5, { scale: 0.7 });
  b.put("Prop_Crate", -3.75, 0, 4.4, 0.2, { scale: 0.8 });
  // ivy
  b.put("Prop_Vine1", -2.35, 5.85, D + 0.12).put("Prop_Vine2", 2.5, 2.95, D + 0.12);
  b.put("Prop_Vine1", W + 0.12, 5.85, -3.1, PI / 2).put("Prop_Vine9", W + 0.14, 5.9, -1.2, PI / 2, { scale: 0.6 });
  k.add(b.bake({ glass: candle }));
  windows.push(candle);

  // lit rooms
  for (const i of [1, 2]) pane(onCell(k, f.front, i), windows, roomMap("workshop", HOLE.shop, 30 + i), HOLE.shop, { halo: 0.26 });
  pane(onCell(k, f.front, 1, 3), windows, roomMap("glow", HOLE.arch, 3), HOLE.arch, { base: 0.9, halo: 0.14 });
  pane(onCell(k, f.right, 0), windows, roomMap("workshop", HOLE.arch, 5), HOLE.arch, { base: 0.95, halo: 0.2 });
  pane(onCell(k, f.right, 2), windows, roomMap("glow", HOLE.arch, 6), HOLE.arch, { base: 0.8 });
  pane(onCell(k, f.right, 0, 3), windows, roomMap("glow", HOLE.slit, 7), HOLE.slit, { base: 0.85 });
  pane(onCell(k, f.right, 1, 3), windows, roomMap("workshop", HOLE.grid, 8), HOLE.grid, { base: 0.9, halo: 0.16 });
  pane(onCell(k, f.right, 2, 3), windows, roomMap("stair", HOLE.arch, 9), HOLE.arch, { base: 0.7 });
  pane(onCell(k, f.left, 1), windows, roomMap("glow", HOLE.arch, 10), HOLE.arch, { base: 0.7 });
  pane(onCell(k, f.left, 2, 3), windows, roomMap("stair", HOLE.arch, 11), HOLE.arch, { base: 0.6 });

  // name board over the shopfront, lanterns either side of the windows
  const front = onCell(k, () => [0, D, 0], 0);
  const frontProps = batch();
  const boardMap = T.signBoard("MADE NORTH", { sub: "handmade goods · made to order", bg: "#33261a", fg: "#ead9b0", border: "#b08d4a", height: 176 });
  frontProps.box(5.5, 0.94, 0.08, 0x2a1f16, 0, 3.5, 0.2);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 0.8), toon({ map: boardMap }));
  board.position.set(0, 3.5, 0.245);
  front.add(board, wallLantern(frontProps, -0.98, 2.3, { halo: 0.45 }), wallLantern(frontProps, 3.02, 2.3, { halo: 0.4 }));

  // display bench under the shop windows: pots, soap, a basket on the ground
  const wood = toon({ map: T.planks([1, 1], 28, 31, 24), color: 0xa08a70 });
  front.add(box(3.7, 0.07, 0.62, wood, 1.0, 0.8, 0.5));
  for (const x of [-0.75, 2.75]) for (const z of [0.25, 0.75]) frontProps.box(0.07, 0.8, 0.07, DARK_WOOD, x, 0.4, z);
  const wares = [["jug", 0x8a4b32, -0.55], ["bowl", 0x6d7f6b, -0.15], ["vase", 0x3f5f72, 0.2], ["bowl", 0xa0703c, 0.6], ["jug", 0x7c6a4c, 1.0], ["vase", 0x8a4b32, 1.42], ["bowl", 0xb9a37c, 1.8], ["jug", 0x4d5a4a, 2.2], ["vase", 0xa0703c, 2.58]];
  for (const [kind, color, x] of wares) frontProps.add(pot(kind), color, x, 0.835, 0.42 + (Math.abs(x * 7) % 1) * 0.16);
  for (const [x, c] of [[-0.6, 0xc9b79a], [-0.5, 0xa9b7a4], [-0.42, 0xd0a8a0]]) frontProps.box(0.09, 0.05, 0.13, c, x, 0.86, 0.7, x);
  frontProps.cyl(0.2, 0.15, 0.24, 0x8a6f48, 3.2, 0.12, 0.7, 9);
  front.add(frontProps.mesh());

  // under the lean-to: posts, a workbench, the carver and his lantern
  const side = onCell(k, () => [W, 2, PI / 2], 0); // origin on the wall under the middle of the lean-to; +z points away from the wall
  const sideProps = batch();
  for (const x of [-1.98, 0, 1.98]) sideProps.box(0.11, 2.3, 0.11, DARK_WOOD, x, 1.15, 1.43);
  sideProps.box(4.1, 0.1, 0.1, DARK_WOOD, 0, 2.28, 1.43);
  side.add(box(1.7, 0.08, 0.6, wood, 0.75, 0.82, 0.38));
  for (const x of [0, 1.5]) for (const z of [0.14, 0.62]) sideProps.box(0.07, 0.82, 0.07, DARK_WOOD, x, 0.41, z);
  for (const [x, len, rot] of [[0.3, 0.42, 0.3], [0.75, 0.3, -0.5], [1.15, 0.36, 1.2]]) sideProps.box(len, 0.04, 0.06, 0xcdb48c, x, 0.88, 0.36, rot);
  sideProps.box(0.025, 0.24, 0.025, METAL, -1.0, 2.16, 1.36);
  side.add(lantern(sideProps, -1.0, 1.98, 1.36, { light: 7, halo: 0.55 }), sideProps.mesh());
  const carver = whittler();
  carver.position.set(4.25, 0, 4.75);
  carver.rotation.y = 0.55;
  k.add(carver);
  g.userData.update = carver.userData.update;

  // warm light out of the door
  const spill = nightOnly(new THREE.PointLight(0xffa64a, 8, 0, 2), "intensity");
  spill.position.set(-1.2, 1.9, D + 1.5);
  k.add(spill);

  // pavement island
  const slab = box(13.6, SLAB, 15.6, toon({ map: T.pavement([3.6, 4.2], 19) }), 1.35, SLAB / 2, 1.25); // x -5.45..8.15  z -6.55..9.05
  slab.castShadow = false;
  g.add(slab);

  const line = outline(0x9fd08a, [gabledSolid(6.5, 6, 4.9, 8.6), new THREE.BoxGeometry(1.7, 2.6, 4.2).translate(W + 0.85, 1.3, 2)]);
  k.add(line);

  const u = (x, z) => V(x * S, 0, z * S);
  return {
    group: g,
    windows,
    outline: line,
    lamps: [],
    door: { at: V(-2 * S, SLAB + 1.2 * S, D * S), normal: V(0, 0, 1) },
    smearsLocal: [
      { at: u(1, D + 0.3), color: 0xffa050, width: 4.6, length: 9, opacity: 0.42 },
      { at: u(-2, D + 0.3), color: 0xffb060, width: 1.8, length: 8, opacity: 0.4 },
      { at: u(4.4, 3.4), color: 0xffb060, width: 2.6, length: 8, opacity: 0.36 },
    ],
  };
}

// ---- Dancing Thunes: the nightclub ----------------------------------------------------------------------
export function buildNightclub(kit) {
  const { g, k } = shell("club");
  const b = kit.builder();
  const W = 3, D = 4; // the hall: 6 m across, 8 m deep
  const TX = -3, TZ = 3; // the tower stands on the hall's front corner, the one facing the square
  const f = faces(W, D);
  const tw = faces(2, 2); // the tower is two cells square
  const windows = [];
  const stained = [];
  const glass = (seed, hole, moon) => T.stainedGlass({ seed, w: 192, h: Math.round((192 * hole[1]) / hole[0]), moon });
  const lit = (cell, seed, hole, opts = {}) => {
    const m = pane(cell, windows, glass(seed, hole, opts.moon ?? hole === HOLE.arch), hole, { day: 0.62, haloColor: opts.haloColor ?? 0xb48cff, ...opts });
    stained.push(m);
    return m;
  };

  // hall: stone below, plaster above; the tower hides the cells on its corner
  wallRow(b, f.front, 0, [null, "stoneDoor", "stoneArch"]);
  wallRow(b, f.left, 0, ["stoneArch", "stoneArch", "stone", null]);
  wallRow(b, f.right, 0, ["stone", "stoneArch", "stone", "stone"]);
  wallRow(b, f.back, 0, ["stone", "stone", "stone"]);
  wallRow(b, f.front, 3, [null, "plaster", "plaster"]);
  wallRow(b, f.left, 3, ["plasterArch", "plasterSlit", "plaster", null]);
  wallRow(b, f.right, 3, ["braceR", "plasterArch", "plaster", "braceL"]);
  wallRow(b, f.back, 3, ["plaster", "plaster", "plaster"]);
  for (const [x, z, yaw] of [[W, -D, 0], [W, D, -PI / 2], [-W, -D, PI / 2]]) {
    b.put("Corner_Exterior_Brick", x, 0, z, yaw);
    b.put("Corner_Exterior_Wood", x, 3, z);
  }
  b.put("Roof_Front_Brick6", 0, 6, D).put("Roof_Front_Brick6", 0, 6, -D, PI);
  b.put("Roof_RoundTiles_6x8", 0, 6, 0);
  b.put("Prop_Chimney2", 1.8, 6.6, -2.2);

  // tower: two storeys of stone, a plaster lantern room, a witch's-hat roof
  wallRow(b, tw.front, 0, ["stoneSlit", "stone"], TX, TZ);
  wallRow(b, tw.left, 0, ["stone", "stoneSlit"], TX, TZ);
  wallRow(b, tw.right, 0, ["stone", null], TX, TZ);
  wallRow(b, tw.back, 0, [null, "stone"], TX, TZ);
  wallRow(b, tw.front, 3, ["stone", "stoneSlit"], TX, TZ);
  wallRow(b, tw.left, 3, ["stoneSlit", "stone"], TX, TZ);
  wallRow(b, tw.right, 3, ["stone", null], TX, TZ);
  wallRow(b, tw.back, 3, [null, "stone"], TX, TZ);
  wallRow(b, tw.front, 6, ["plasterArch", "plasterArch"], TX, TZ);
  wallRow(b, tw.left, 6, ["plasterArch", "plasterArch"], TX, TZ);
  wallRow(b, tw.right, 6, ["plasterArch", "plaster"], TX, TZ);
  wallRow(b, tw.back, 6, ["plaster", "plasterArch"], TX, TZ);
  for (const [dx, dz, yaw] of [[1, 1, -PI / 2], [-1, 1, PI], [-1, -1, PI / 2]]) {
    b.put("Corner_Exterior_Brick", TX + dx * 2, 0, TZ + dz * 2, yaw).put("Corner_Exterior_Brick", TX + dx * 2, 3, TZ + dz * 2, yaw);
  }
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) b.put("Corner_ExteriorWide_Wood", TX + dx * 2, 6, TZ + dz * 2);
  b.put("Roof_Tower_RoundTiles", TX, 9, TZ);

  // the door is thrown open
  b.put("DoorFrame_Round_Brick", 0, 0, D + 0.02);
  b.put("Door_2_Round", -0.52, 0, D - 0.1, 1.25);
  b.put("Prop_Vine1", 2.5, 5.9, D + 0.12).put("Prop_Vine2", -W - 0.12, 5.9, -2.6, -PI / 2).put("Prop_Vine1", TX - 2.12, 5.9, TZ + 1.1, -PI / 2);
  // an iron screen along the queue
  b.put("Prop_MetalFence_Ornament", 3.25, 0, D + 1.2, PI / 2, { scale: [1, 0.5, 1] });
  // violet plaster under slate-blue tiles, so it never reads as a second shop
  k.add(b.bake({ tint: { MI_Plaster: 0x7d6aa8, MI_RoundTiles: { grey: 0x8f9fe0 }, MI_WoodTrim: 0x6d5a58, MI_UnevenBrick: 0x7f8290 } }));

  // stained glass, lit from the dance floor
  lit(onCell(k, f.front, 2), 1, HOLE.arch, { halo: 0.3 });
  lit(onCell(k, f.left, 0), 2, HOLE.arch, { halo: 0.24 });
  lit(onCell(k, f.left, 1), 3, HOLE.arch, { halo: 0.24 });
  lit(onCell(k, f.left, 0, 3), 4, HOLE.arch, { base: 0.9 });
  lit(onCell(k, f.left, 1, 3), 5, HOLE.slit, { base: 0.9 });
  lit(onCell(k, f.right, 1), 6, HOLE.arch, { base: 0.8 });
  lit(onCell(k, f.right, 1, 3), 7, HOLE.arch, { base: 0.8 });
  lit(onCell(k, tw.front, 0, 0, TX, TZ), 8, HOLE.slit, { halo: 0.14 });
  lit(onCell(k, tw.left, 1, 0, TX, TZ), 9, HOLE.slit, { halo: 0.14 });
  lit(onCell(k, tw.front, 1, 3, TX, TZ), 10, HOLE.slit, { halo: 0.14 });
  lit(onCell(k, tw.left, 0, 3, TX, TZ), 11, HOLE.slit, { halo: 0.14 });
  [[tw.front, 0], [tw.front, 1], [tw.left, 0], [tw.left, 1], [tw.right, 0], [tw.back, 1]].forEach(([at, i], n) => lit(onCell(k, at, i, 6, TX, TZ), 12 + n, HOLE.arch, { halo: n < 4 ? 0.2 : 0, haloColor: 0x7fd8ff }));

  // doorway: light and music pour out
  const doorCell = onCell(k, f.front, 1);
  const doorGlow = T.skyGradient("#ff7ad9", "#ffc46b");
  const doorMat = pane(doorCell, windows, doorGlow, [1.14, 2.4, 1.2], { inset: 0.36, day: 0.5, halo: 0.42, haloColor: 0xff7ad9 });
  const doorProps = batch();
  doorCell.add(wallLantern(doorProps, -0.86, 2.15, { halo: 0.4 }), wallLantern(doorProps, 0.86, 2.15, { halo: 0.4 }));
  const doorLight = nightOnly(new THREE.PointLight(0xd070ff, 12, 0, 2), "intensity");
  doorLight.position.set(0.4, 2.2, 2.2);
  doorCell.add(doorLight);
  // carpet, brass posts and rope
  const BRASS = 0xb8923e, ROPE = 0x7a1c2c;
  doorProps.add(new THREE.PlaneGeometry(1.5, 3.7), 0x6a1f3a, 0, 0.012, 1.95, -PI / 2);
  for (const x of [-0.96, 0.96]) {
    for (const z of [1.35, 3.6]) doorProps.cyl(0.035, 0.035, 0.95, BRASS, x, 0.475, z, 8).cyl(0.12, 0.14, 0.05, BRASS, x, 0.025, z, 10).ball(0.06, BRASS, x, 0.97, z);
    const sag = new THREE.QuadraticBezierCurve3(V(x, 0.9, 1.35), V(x, 0.62, 2.47), V(x, 0.9, 3.6));
    doorProps.add(new THREE.TubeGeometry(sag, 10, 0.028, 5), ROPE);
  }

  // the marquee: moon, stars and the name, bolted across the upper storey
  const signMat = new THREE.MeshBasicMaterial({ map: T.neonMarquee("DANCING", "THUNES"), transparent: true, depthWrite: false });
  const sign = new THREE.Group();
  sign.position.set(1.05, 4.5, D + 0.22);
  sign.add(box(3.9, 2.1, 0.1, toon({ color: 0x17131f }), 0, 0, 0));
  const tubes = fx(new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.9), signMat));
  tubes.position.z = 0.07;
  sign.add(tubes);
  const signHalo = glow(0xc070ff, 1, 0.3);
  signHalo.scale.set(6.2, 3.6, 1);
  signHalo.position.z = 0.6;
  sign.add(signHalo);
  k.add(sign);

  // mirror ball on an iron arm over the door, throwing spots across the paving
  const facets = new THREE.IcosahedronGeometry(0.24, 1);
  facets.computeVertexNormals(); // flat faces, so the ink pass draws the mirror tiles
  const ball = new THREE.Mesh(facets, new THREE.MeshBasicMaterial({ color: 0xbfc8ea }));
  dayColor(ball.material.color, 0x8f97a8);
  ball.position.set(0, 3.05, 0.95);
  doorProps.box(0.04, 0.04, 1.0, METAL, 0, 3.4, 0.5).box(0.02, 0.2, 0.02, METAL, 0, 3.3, 0.95);
  doorCell.add(ball, doorProps.mesh());
  const ballHalo = glow(0xe6dcff, 1.3, 0.3);
  ballHalo.position.copy(ball.position);
  doorCell.add(ballHalo);
  const spots = new THREE.Group();
  spots.position.set(0, 0.03, 0.95);
  const spotTex = T.softSprite("rgba(255,255,255,0.95)");
  const spotColors = [0xff5fcf, 0x5fe6ff, 0xffd76a, 0xb48cff, 0x7dffb2];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * PI * 2 + (i % 3) * 0.2, r = 1.1 + ((i * 53) % 10) * 0.36;
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.2 + (i % 3) * 0.06, 10), nightOnly(new THREE.MeshBasicMaterial({ map: spotTex, color: spotColors[i % 5], transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending })));
    m.rotation.x = -PI / 2;
    m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    spots.add(fx(m));
  }
  doorCell.add(spots);

  // quavers drifting out of the door
  const noteTex = [T.noteSprite(false), T.noteSprite(true)];
  const notes = [];
  for (let i = 0; i < 7; i++) {
    const s = fx(new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTex[i % 2], color: spotColors[i % 5], transparent: true, opacity: 0, depthWrite: false })));
    notes.push({ s, phase: i / 7, dx: ((i * 29) % 13) / 13 - 0.5, speed: 0.11 + (i % 3) * 0.02 });
    doorCell.add(s);
  }

  // a glass orb on the spire and fairy lights swagged from the tower to the far eave
  const orbMat = new THREE.MeshBasicMaterial({ color: 0x9ff0ff });
  dayColor(orbMat.color, 0x8fa3ad);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), orbMat);
  orb.position.set(TX, 15.95, TZ);
  const orbHalo = glow(0x8fe8ff, 2.6, 0.55);
  orbHalo.position.copy(orb.position);
  k.add(orb, orbHalo);
  const swag = new THREE.QuadraticBezierCurve3(V(TX + 2.1, 8.5, TZ + 2.1), V(1.4, 5.6, D + 1.6), V(W + 0.9, 5.4, D + 0.85));
  const bulbGeos = spotColors.map(() => []);
  swag.getPoints(17).forEach((p, i) => bulbGeos[i % 5].push(new THREE.SphereGeometry(0.06, 6, 5).translate(p.x, p.y - 0.07, p.z)));
  const bulbOn = spotColors.map((c) => new THREE.Color(c)), bulbOff = new THREE.Color(0x8d8a96);
  const bulbMats = bulbGeos.map((geos, i) => {
    const mat = new THREE.MeshBasicMaterial({ color: spotColors[i] });
    k.add(new THREE.Mesh(mergeGeometries(geos, false), mat));
    return mat;
  });
  const cord = new THREE.Line(new THREE.BufferGeometry().setFromPoints(swag.getPoints(24)), MAT.wire);
  cord.raycast = () => {};
  k.add(cord);
  for (const p of swag.getPoints(5).slice(1, 5)) {
    const s = glow(0xffc6f2, 1.1, 0.16);
    s.position.copy(p);
    k.add(s);
  }

  // pavement island
  const slab = box(14.6, SLAB, 16.4, toon({ map: T.pavement([3.8, 4.4], 23) }), -0.75, SLAB / 2, 1.9); // x -8.05..6.55  z -6.3..10.1
  slab.castShadow = false;
  g.add(slab);

  const line = outline(0x9b8cff, [gabledSolid(6.5, 6, 4.9, 8.6), new THREE.BoxGeometry(4.5, 9, 4.5).translate(TX, 4.5, TZ), new THREE.ConeGeometry(3.6, 6.2, 4).rotateY(PI / 4).translate(TX, 12.1, TZ)]);
  k.add(line);

  // the room breathes with the beat: glass, sign, spots and notes all move to it
  const BPM = 112;
  g.userData.update = (dt, t) => {
    const beat = (t * BPM) / 60;
    const kick = Math.pow(1 - (beat % 1), 3); // 1 on the beat, falling away
    const sway = 0.5 + 0.5 * Math.sin(beat * PI * 0.5);
    const lightsOn = night();
    stained.forEach((m, i) => (m.userData.beat = 0.9 + 0.16 * kick + 0.06 * Math.sin(beat * PI * 0.25 + i)));
    doorMat.userData.beat = 0.88 + 0.22 * kick;
    const flick = Math.sin(t * 2.1) > 0.992 ? 0.55 : 1;
    signMat.color.setScalar((0.88 + 0.12 * sway) * flick * lerp(1, 0.42, sky.day));
    signHalo.material.opacity = 0.3 * (0.8 + 0.3 * kick) * flick * lightsOn;
    doorLight.intensity = 12 * (0.8 + 0.5 * kick) * lightsOn;
    ball.rotation.y = t * 0.6;
    ballHalo.material.opacity = (0.16 + 0.2 * kick) * lightsOn;
    spots.rotation.y = t * 0.42;
    spots.children.forEach((m, i) => (m.material.opacity = (0.4 + 0.4 * Math.abs(Math.sin(t * 1.7 + i * 1.3))) * lightsOn));
    orbHalo.material.opacity = (0.4 + 0.2 * Math.sin(t * 1.3)) * lightsOn;
    bulbMats.forEach((m, i) => m.color.copy(bulbOn[i]).multiplyScalar(0.7 + 0.3 * Math.sin(t * 2.4 + i * 1.9)).lerp(bulbOff, sky.day));
    for (const n of notes) {
      const life = (t * n.speed + n.phase) % 1;
      n.s.position.set(n.dx * (0.5 + life * 2.2) + Math.sin(t * 1.4 + n.phase * 9) * 0.18, 1.5 + life * 3.4, 0.5 + life * 2.6);
      const sc = 0.34 + life * 0.3;
      n.s.scale.set(sc, sc, 1);
      n.s.material.rotation = Math.sin(t * 1.1 + n.phase * 7) * 0.35;
      n.s.material.opacity = Math.sin(Math.min(1, life * 1.15) * PI) * lerp(0.95, 0.7, sky.day);
    }
  };

  const u = (x, z) => V(x * S, 0, z * S);
  return {
    group: g,
    windows,
    outline: line,
    lamps: [],
    door: { at: V(0, SLAB + 1.2 * S, D * S), normal: V(0, 0, 1) },
    smearsLocal: [
      { at: u(0, D + 0.4), color: 0xff6fd0, width: 2.4, length: 12, opacity: 0.5 },
      { at: u(2, D + 0.3), color: 0xa98bff, width: 2.2, length: 8, opacity: 0.38 },
      { at: u(TX, TZ + 2.3), color: 0x7fd8ff, width: 3.2, length: 10, opacity: 0.3 },
      { at: u(-W - 0.3, -2), color: 0xa98bff, width: 3.4, length: 7, opacity: 0.26 },
    ],
  };
}
