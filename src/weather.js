// Two kinds of weather: night rain (the square as painted) and day sun. Everything that glows at
// night registers here as it is built, so one call can fade the lot when the weather changes.
//   sky.day  0 = night rain, 1 = day sun, eased between the two by the street's update loop
import * as THREE from "three";

export const WEATHERS = {
  rain: { day: 0, label: "rain" },
  sun: { day: 1, label: "sun" },
};

export const sky = { day: 0 };
export const night = () => 1 - sky.day;
export const lerp = (a, b, k) => a + (b - a) * k;

const scalars = []; // { target, key, night, day }
const colors = []; // { color, night, day }
const panes = []; // lit window materials

// target[key] keeps its current value at night and falls to `day` times that in the sun (0 = off).
export function nightOnly(target, key = "opacity", day = 0) {
  scalars.push({ target, key, night: target[key], day: target[key] * day });
  return target;
}

// The other way round: target[key] is its current value in the sun and zero at night.
export function dayOnly(target, key = "opacity") {
  scalars.push({ target, key, night: 0, day: target[key] });
  target[key] = 0;
  return target;
}

// A number that simply differs between the two (light intensity, fog density).
export function dayValue(target, key, day) {
  scalars.push({ target, key, night: target[key], day });
  return target;
}

// A colour that is one thing at night and another by day (lamp glass, fog, sky light).
export function dayColor(color, dayHex) {
  colors.push({ color, night: color.clone(), day: new THREE.Color(dayHex) });
  return color;
}

// An unlit window material. `base` is its brightness at night; by day it drops (or for dark panes
// rises, catching the sky) to base * day. userData.level is what the hover glow multiplies.
export function litPane(mat, base, day = 0.55) {
  mat.userData.base = base;
  mat.userData.day = day;
  mat.userData.level = base;
  mat.color.setScalar(base);
  panes.push(mat);
  return mat;
}

export function applySky() {
  const k = sky.day;
  for (const s of scalars) s.target[s.key] = lerp(s.night, s.day, k);
  for (const c of colors) c.color.lerpColors(c.night, c.day, k);
  for (const m of panes) {
    m.userData.level = m.userData.base * lerp(1, m.userData.day, k);
    m.color.setScalar(m.userData.level);
  }
}
