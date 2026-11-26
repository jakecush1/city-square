# City Square

An old-town square built in Three.js. You arrive on the cobbles with four lit buildings around you and pick a door:

| Building | Leads to | Repo |
| --- | --- | --- |
| **The Garrison Tavern** (front left) | [Gilded Minstrels](https://sideproj.ca/) — a candlelit band tavern | [jakecush1/3js-interactive-tavern](https://github.com/jakecush1/3js-interactive-tavern) |
| **Made North** (back left) | [Made North](https://north-made-store.vercel.app/) — handmade goods, made to order | [jakecush1/online-store-template](https://github.com/jakecush1/online-store-template) |
| **Dancing Thunes** (back right) | [The Thunes dance party](https://thunes-nine.vercel.app/) — a 3D dance floor you direct | [jakecush1/thunes](https://github.com/jakecush1/thunes) |
| **音楽アパート** (front right) | [Room 808 bedroom studio](https://bedroom-studio-three.vercel.app/) — lofi machines after midnight | [jakecush1/bedroom-studio](https://github.com/jakecush1/bedroom-studio) |

Hover a building to light it up, click it (or the chip at the bottom) and the camera walks to the door, fades out, and the destination opens inside the page with a **Back to the street** bar. Browser back and `Esc` also bring you home. `/#tavern`, `/#artisan`, `/#club` and `/#studio` deep-link straight inside.

Each building stands on its own pavement island, turned a little toward the middle and toward you. The tavern and the apartment are at the front; the makers' shop and the nightclub face you from the back, with a lane running between them into the fog. A woodcarver sits outside the shop whittling a spoon, and the club's glass, sign and mirror ball keep time with a beat.

## Weather

The switch at the top right changes between **night rain** (the square as painted) and **day sun**. The sun puts out the lamps, neon and window glow, stops the rain, dries up the reflections on the cobbles and brings out a blue sky with long shadows. The choice is remembered in the browser, and `?weather=sun` or `?weather=rain` in the address sets it directly.

Anything that only belongs to the night registers itself in `src/weather.js` when it is built, so new lamps and windows fade with the rest without extra wiring.

## How it is drawn

The tavern, the apartment, the ground, the signs and the neon are procedural: painted onto canvases at startup. The two old-town buildings are assembled from [Quaternius's Medieval Village MegaKit](https://quaternius.itch.io/medieval-village-megakit) (CC0): 2 m wall modules, tiled roofs, doors, shutters and ivy, packed into one 1.9 MB file at `public/models/medieval-kit.glb`. Each building is baked down to one mesh per material when the page loads.

The illustrated look comes from toon-ramped materials plus a post pass (`src/ink.js`) that inks edges wherever depth or surface normals jump, lays paper grain over the frame and flattens the palette. Wet-ground reflections are additive light smears aimed at the camera rather than real reflections.

## Run it

```bash
npm install
npm run dev        # http://localhost:5170
npm run build      # static site in dist/
```

## Pointing a door somewhere else

The destinations live in `src/destinations.js`. To aim one at a local dev server while you work on it, copy `.env.example` to `.env.local`:

```
VITE_TAVERN_URL=http://localhost:5174/
VITE_STUDIO_URL=http://localhost:5175/
VITE_ARTISAN_URL=http://localhost:3000/
VITE_CLUB_URL=http://localhost:5173/
```

If a door's site isn't reachable, the street tells you instead of opening a blank frame.

## Layout

```
index.html           HUD, weather switch, door chips, the portal bar
src/main.js          renderer, camera framing, hover/click, walking in and out (and the history behind it), weather switch
src/street.js        the tavern and the apartment, where all four stand, lamps, poles, wires, sky light
src/oldtown.js       the makers' shop (with its woodcarver) and the nightclub, built from the kit
src/kit.js           loads the model kit, re-shades it, bakes a building into a few meshes
src/weather.js       night rain and day sun: what fades, dims or changes colour between them
src/props.js         lamp posts, utility poles, rain, steam, scooter, crates, light smears
src/textures.js      canvas-painted materials, grime, signs, stained glass, lit windows, skies
src/ink.js           ink-outline and paper-grain post pass
src/destinations.js  where the four doors lead
tools/pack-kit.mjs   rebuilds public/models/medieval-kit.glb from the full kit (not part of the app build)
```

To use more pieces from the kit, add their names to the list in `tools/pack-kit.mjs` and run it; the header of that file has the two commands.

The reference painting is `City Square Old Town.jpg`.
