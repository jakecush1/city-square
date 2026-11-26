// Packs the pieces of Quaternius's Medieval Village MegaKit (CC0) that the square uses into one small GLB.
//
//   source   https://quaternius.itch.io/medieval-village-megakit  (free version, glTF folder)
//   output   public/models/medieval-kit.glb
//
// Every piece keeps its own named node at the origin, so src/kit.js can look pieces up by name.
// Normal and roughness maps are dropped (the scene is toon-shaded) and base colours are shrunk to
// 1024px WebP, which takes the kit from about 55 MB to under 3 MB.
//
// Not part of the app build. To re-run after changing PIECES:
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions sharp
//   node tools/pack-kit.mjs <path-to-kit>/glTF
import path from "node:path";
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { mergeDocuments, unpartition, dedup, prune, textureCompress } from "@gltf-transform/functions";
import sharp from "sharp";

const PIECES = `
Wall_Plaster_Straight Wall_Plaster_Straight_L Wall_Plaster_Straight_R Wall_Plaster_WoodGrid
Wall_Plaster_Window_Wide_Round Wall_Plaster_Window_Thin_Round Wall_Plaster_Window_Wide_Flat Wall_Plaster_Door_Round
Wall_UnevenBrick_Straight Wall_UnevenBrick_Door_Round Wall_UnevenBrick_Window_Wide_Round
Wall_UnevenBrick_Window_Thin_Round Wall_UnevenBrick_Window_Wide_Flat Wall_Arch Wall_BottomCover
Window_Wide_Round1 Window_Thin_Round1 Window_Wide_Flat1
WindowShutters_Wide_Round_Open WindowShutters_Thin_Round_Open WindowShutters_Wide_Flat_Open
Door_1_Round Door_2_Round Door_4_Round Door_8_Round DoorFrame_Round_Brick DoorFrame_Round_WoodDark
Corner_Exterior_Brick Corner_Exterior_Wood Corner_ExteriorWide_Wood
Roof_RoundTiles_6x8 Roof_RoundTiles_6x6 Roof_Front_Brick6 Roof_Tower_RoundTiles Roof_Dormer_RoundTile
Roof_RoundTile_2x1 Roof_2x4_RoundTile Roof_Wooden_2x1 Roof_Wooden_2x1_L Roof_Wooden_2x1_R
Roof_Support2 Roof_FrontSupports
Prop_Chimney Prop_Chimney2 Prop_Crate Prop_Wagon Prop_Support
Prop_Vine1 Prop_Vine2 Prop_Vine5 Prop_Vine6 Prop_Vine9
Prop_MetalFence_Ornament Prop_WoodenFence_Single Balcony_Cross_Straight Balcony_Cross_Corner
Stairs_Exterior_Straight Prop_ExteriorBorder_Straight1 Prop_ExteriorBorder_Corner Floor_WoodDark Floor_UnevenBrick
`.trim().split(/\s+/);

const src = process.argv[2];
const out = process.argv[3] || "public/models/medieval-kit.glb";
if (!src) throw new Error("usage: node tools/pack-kit.mjs <kit glTF folder> [out.glb]");

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
let doc;
for (const name of PIECES) {
  const d = await io.read(path.join(src, `${name}.gltf`));
  if (!doc) doc = d;
  else mergeDocuments(doc, d);
}
const root = doc.getRoot();
const [scene, ...others] = root.listScenes();
for (const s of others) {
  for (const n of s.listChildren()) scene.addChild(n);
  s.dispose();
}
root.setDefaultScene(scene);
for (const m of root.listMaterials()) {
  m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
  m.setMetallicFactor(0).setRoughnessFactor(1);
}
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) p.setAttribute("TEXCOORD_1", null);

await doc.transform(
  unpartition(),
  dedup(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 80 })
);
fs.mkdirSync(path.dirname(out), { recursive: true });
await io.write(out, doc);

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`${PIECES.length} pieces -> ${out} (${kb(fs.statSync(out).size)})`);
console.log("nodes:", scene.listChildren().length, "| materials:", root.listMaterials().map((m) => m.getName()).join(", "));
for (const t of root.listTextures()) console.log(" texture", t.getName(), t.getMimeType(), t.getSize()?.join("x"), kb(t.getImage().byteLength));
