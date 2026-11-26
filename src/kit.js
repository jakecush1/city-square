// The old-town buildings are assembled from Quaternius's Medieval Village MegaKit (CC0): 2 m wall
// modules, 3 m storeys, tiled roofs. tools/pack-kit.mjs packs the pieces into one GLB; this file
// loads it, re-shades every piece with the square's toon ramp, and bakes each building down to one
// mesh per material so a house of two hundred pieces costs a handful of draw calls.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toon } from "./props.js";
import { FX_LAYER } from "./ink.js";

export const KIT_SCALE = 1.35; // kit metres -> street units (a kit door comes out as tall as the tavern's)
const GLASS = "MI_WindowGlass";
const VINE = "MI_Vine";

// The kit is painted for a sunny meadow. These multipliers pull it down to the square's grubby palette.
const GRADE = {
  MI_WoodTrim: 0x8f7c6b,
  MI_Plaster: 0xa9a496,
  MI_Brick: 0x8e8a86,
  MI_RockTrim: 0x9a9892,
  MI_UnevenBrick: 0x8c8e8e,
  MI_RoundTiles: 0x9c8078,
  MI_MetalOrnaments: 0x77797c,
  [VINE]: 0x4a6a3c,
};

const mtx = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler();
const pos = new THREE.Vector3(), scl = new THREE.Vector3();

export async function loadKit(url = `${import.meta.env.BASE_URL}models/medieval-kit.glb`) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const pieces = new Map();
  const maps = new Map();
  gltf.scene.updateMatrixWorld(true);
  for (const node of gltf.scene.children) {
    const parts = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      parts.push({ geometry: o.geometry, matrix: o.matrixWorld.clone(), mat: o.material.name });
      if (o.material.map && !maps.has(o.material.name)) {
        o.material.map.anisotropy = 4;
        maps.set(o.material.name, o.material.map);
      }
    });
    pieces.set(node.name, parts);
  }

  // A colour multiply can darken terracotta but never turn it blue, so a building that wants its
  // tiles or timber in another hue asks for the grey version of the texture and tints that.
  const greys = new Map();
  function greyMap(name) {
    if (!greys.has(name)) {
      const src = maps.get(name);
      const c = document.createElement("canvas");
      c.width = src.image.width;
      c.height = src.image.height;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(src.image, 0, 0);
      const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = d[i] * 0.42 + d[i + 1] * 0.46 + d[i + 2] * 0.12;
      ctx.putImageData(img, 0, 0);
      const t = src.clone();
      t.image = c;
      t.needsUpdate = true;
      greys.set(name, t);
    }
    return greys.get(name);
  }

  const materials = new Map();
  // color: a hex multiply, or { grey: hex } to tint the desaturated texture instead
  function material(name, color = GRADE[name] ?? 0xffffff) {
    const grey = typeof color === "object";
    const hex = grey ? color.grey : color;
    const key = `${name}|${hex}|${grey}`;
    if (!materials.has(key)) {
      const map = maps.get(name) ?? null;
      const opts = { map: grey && map ? greyMap(name) : map, color: hex };
      if (name === VINE) Object.assign(opts, { alphaTest: 0.5, side: THREE.DoubleSide });
      materials.set(key, toon(opts));
    }
    return materials.get(key);
  }

  // Collects placements in kit metres, then bake() merges them.
  function builder() {
    const items = [];
    const api = {
      // rot: yaw in radians, or [x, y, z] euler. glass: false leaves the pane out so a lit plane can sit behind the frame.
      put(name, x = 0, y = 0, z = 0, rot = 0, { glass = true, scale = 1 } = {}) {
        const parts = pieces.get(name);
        if (!parts) throw new Error(`kit piece not packed: ${name}`);
        if (Array.isArray(rot)) euler.set(rot[0], rot[1], rot[2], "YXZ");
        else euler.set(0, rot, 0);
        mtx.compose(pos.set(x, y, z), quat.setFromEuler(euler), Array.isArray(scale) ? scl.fromArray(scale) : scl.setScalar(scale));
        for (const p of parts) {
          if (p.mat === GLASS && !glass) continue;
          items.push({ geometry: p.geometry, matrix: mtx.clone().multiply(p.matrix), mat: p.mat });
        }
        return api;
      },
      // tint: { materialName: hex | { grey: hex } } overrides the grade for this building. glass: the material every kept pane gets.
      bake({ tint = {}, glass = null } = {}) {
        const out = new THREE.Group();
        const buckets = new Map();
        for (const it of items) {
          if (it.mat === GLASS && !glass) continue;
          if (!buckets.has(it.mat)) buckets.set(it.mat, []);
          const g = it.geometry.clone();
          for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
          if (it.mat === GLASS) g.deleteAttribute("uv");
          g.applyMatrix4(it.matrix);
          buckets.get(it.mat).push(g);
        }
        for (const [name, geos] of buckets) {
          const merged = mergeGeometries(geos, false);
          for (const g of geos) g.dispose();
          const mesh = new THREE.Mesh(merged, name === GLASS ? glass : material(name, tint[name]));
          mesh.name = name;
          if (name === VINE) mesh.layers.set(FX_LAYER); // alpha-cut leaves would ink as whole quads in the normal pass
          else if (name !== GLASS) mesh.castShadow = mesh.receiveShadow = true;
          out.add(mesh);
        }
        items.length = 0;
        return out;
      },
    };
    return api;
  }

  return { builder };
}

// Where the cells of each face of a W x D cell footprint sit (centred on the origin, front = +z).
// Cells run left to right as seen from outside. Returns [x, z, yaw].
export function faces(W, D) {
  return {
    front: (i) => [-W + 1 + 2 * i, D, 0],
    right: (i) => [W, D - 1 - 2 * i, Math.PI / 2],
    back: (i) => [W - 1 - 2 * i, -D, Math.PI],
    left: (i) => [-W, -D + 1 + 2 * i, -Math.PI / 2],
  };
}
