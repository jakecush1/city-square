import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildStreet } from "./street.js";
import { createInk } from "./ink.js";
import { loadKit } from "./kit.js";
import { WEATHERS } from "./weather.js";
import { DESTINATIONS } from "./destinations.js";
import "./style.css";

// ---- renderer, scene, camera ---------------------------------------------------
const stage = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 500);
const HOME = { pos: new THREE.Vector3(0.3, 5.8, 36), target: new THREE.Vector3(0.1, 4.6, -6) };

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.rotateSpeed = 0.35;
controls.zoomSpeed = 0.6;
controls.minPolarAngle = Math.PI * 0.40;
controls.maxPolarAngle = Math.PI * 0.52;
controls.minAzimuthAngle = -0.5;
controls.maxAzimuthAngle = 0.5;

// The square is about 60 units across. Stand far enough back that all four buildings fit the
// window's shape: a narrow window steps back (and on a phone widens the lens) rather than cropping.
const SQUARE_HALF_WIDTH = 30.5;
function frameHome() {
  const aspect = window.innerWidth / window.innerHeight;
  camera.aspect = aspect;
  camera.fov = aspect < 1 ? 62 : 52;
  camera.updateProjectionMatrix();
  const need = SQUARE_HALF_WIDTH / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect);
  const z = THREE.MathUtils.clamp(need + 4.5, 38, 68); // the front pair's near corners stand about 4.5 in front of the square's middle
  HOME.pos.set(0.3, 5.8 + (z - 38) * 0.07, z);
  const reach = HOME.pos.distanceTo(HOME.target);
  controls.minDistance = reach - 6;
  controls.maxDistance = reach + 8;
}
function goHome() {
  camera.position.copy(HOME.pos);
  controls.target.copy(HOME.target);
  controls.update();
}
frameHome();
goHome();

// the two old-town buildings are built from a model kit; if it can't be fetched the square still opens without them
const kit = await loadKit().catch((err) => (console.error(err), null));
document.getElementById("loading").remove();
const street = buildStreet(scene, { viewer: HOME.pos, kit });
const ink = createInk(renderer, scene, camera, { ink: 1.0, grain: 0.18 });

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  ink.setSize();
  frameHome();
  if (!busy) goHome();
});

// ---- HUD ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const tooltip = $("tooltip"), tooltipName = $("tooltip-name"), tooltipBlurb = $("tooltip-blurb");
const fade = $("fade"), toast = $("toast"), hint = $("hint");
const portal = $("portal"), portalTitle = $("portal-title"), portalOpen = $("portal-open");
const doorButtons = [...document.querySelectorAll(".door")];

function tickClock() {
  const d = new Date();
  let h = d.getHours() % 12 || 12;
  $("clock").textContent = `${h}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`;
}
tickClock();
setInterval(tickClock, 15000);

let toastTimer;
function showToast(html, ms = 9000) {
  toast.innerHTML = html;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), ms);
}

// ---- small tween helper ----------------------------------------------------------------
const tweens = [];
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function tween(dur, onUpdate, onDone) {
  return new Promise((resolve) => {
    tweens.push({ t: 0, dur, onUpdate, onDone: () => { onDone?.(); resolve(); } });
  });
}
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t = Math.min(tw.t + dt, tw.dur);
    const u = tw.t / tw.dur;
    tw.onUpdate(easeInOut(u), u);
    if (tw.t >= tw.dur) {
      tweens.splice(i, 1);
      tw.onDone();
    }
  }
}

// Straight-line flight. With `lockBy` set, the gaze settles on `target` within that fraction of the
// flight and stays there, so the destination sits centred while the camera closes in on it.
function flyCamera(pos, target, dur, { lockBy = 1 } = {}) {
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  return tween(dur, (k, u) => {
    camera.position.lerpVectors(p0, pos, k);
    const s = Math.min(1, u / lockBy);
    controls.target.lerpVectors(t0, target, s * s * (3 - 2 * s));
  });
}
function fadeTo(opacity, dur) {
  const o0 = parseFloat(fade.style.opacity || "0");
  fade.classList.toggle("is-blocking", opacity > 0.5);
  return tween(dur, (k) => (fade.style.opacity = String(o0 + (opacity - o0) * k)));
}

// ---- hover and picking ----------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
raycaster.params.Line.threshold = 0;
const pointer = new THREE.Vector2();
const pickTargets = Object.values(street.buildings).map((b) => b.group);
const glow = Object.fromEntries(Object.keys(street.buildings).map((id) => [id, 0]));
let hovered = null;
let busy = false;

function pickAt(x, y) {
  pointer.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickTargets, true)[0];
  let o = hit?.object;
  while (o && !o.userData.destination) o = o.parent;
  return o?.userData.destination ?? null;
}

function setHover(id) {
  if (hovered === id) return;
  hovered = id;
  renderer.domElement.style.cursor = id ? "pointer" : "";
  tooltip.classList.toggle("is-on", !!id);
  if (id) {
    const d = DESTINATIONS[id];
    tooltipName.textContent = d.name;
    tooltipBlurb.textContent = d.blurb;
    tooltip.style.setProperty("--accent", d.accent);
  }
  for (const b of doorButtons) b.classList.toggle("is-hot", b.dataset.dest === id);
}

function updateGlow(dt) {
  for (const id of Object.keys(glow)) {
    const goal = hovered === id && !busy ? 1 : 0;
    glow[id] += (goal - glow[id]) * Math.min(1, dt * 9);
    const b = street.buildings[id];
    for (const m of b.windows) m.color.setScalar(m.userData.level * (m.userData.beat ?? 1) * (1 + 0.6 * glow[id]));
    b.outline.material.opacity = 0.8 * glow[id];
  }
}

let down = null;
const canvas = renderer.domElement;
canvas.addEventListener("pointermove", (e) => {
  tooltip.style.transform = `translate(${e.clientX + 18}px, ${e.clientY + 18}px)`;
  if (busy) return;
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
    setHover(null);
    return;
  }
  setHover(pickAt(e.clientX, e.clientY));
});
canvas.addEventListener("pointerleave", () => setHover(null));
canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
canvas.addEventListener("pointerup", (e) => {
  const d = down;
  down = null;
  if (!d || busy) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 600) return;
  const id = pickAt(e.clientX, e.clientY);
  if (id) enter(id);
});
for (const b of doorButtons) {
  if (!street.buildings[b.dataset.dest]) {
    b.hidden = true;
    continue;
  }
  b.addEventListener("pointerenter", () => !busy && setHover(b.dataset.dest));
  b.addEventListener("pointerleave", () => setHover(null));
  b.addEventListener("click", () => enter(b.dataset.dest));
}

// ---- weather ----------------------------------------------------------------------------------
const weatherButtons = [...document.querySelectorAll("[data-weather]")];
function setWeather(name, opts) {
  if (!WEATHERS[name]) return;
  street.setWeather(name, opts);
  document.body.classList.toggle("is-day", WEATHERS[name].day > 0.5);
  $("weather-label").textContent = WEATHERS[name].label;
  for (const b of weatherButtons) b.setAttribute("aria-pressed", String(b.dataset.weather === name));
  try {
    localStorage.setItem("city-square:weather", name);
  } catch {}
}
for (const b of weatherButtons) b.addEventListener("click", () => setWeather(b.dataset.weather));
{
  // ?weather=sun wins, then whatever was picked last time, then the rain the square was painted in
  let saved = null;
  try {
    saved = localStorage.getItem("city-square:weather");
  } catch {}
  const asked = new URLSearchParams(location.search).get("weather");
  setWeather(WEATHERS[asked] ? asked : WEATHERS[saved] ? saved : "rain", { instant: true });
}

// ---- going inside ----------------------------------------------------------------------------
async function reachable(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    await fetch(url, { mode: "no-cors", cache: "no-store", signal: ctl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function enter(id, { instant = false } = {}) {
  if (busy) return;
  const dest = DESTINATIONS[id];
  const b = street.buildings[id];
  if (!dest || !b) return;
  busy = true;
  setHover(null);
  controls.enabled = false;

  const ping = reachable(dest.url);
  if (!instant) {
    const fly = flyCamera(b.doorView.pos, b.doorView.target, 1.5, { lockBy: 0.35 });
    await tween(0.8, () => {});
    await Promise.all([fadeTo(1, 0.7), fly]);
  } else {
    fade.style.opacity = "1";
    fade.classList.add("is-blocking");
  }

  if (!(await ping)) {
    const local = /localhost|127\.0\.0\.1/.test(dest.url);
    showToast(
      `<strong>${dest.name}</strong> isn't answering at <code>${dest.url}</code>.<br>` +
        (local
          ? `Start everything with <code>npm run dev:all</code> from the city-square folder, then try the door again.`
          : `Check the address, or set <code>VITE_${id.toUpperCase()}_URL</code> in a .env file.`)
    );
    await leave();
    return;
  }
  markInside(id);
  openPortal(dest);
}

// ---- history: the door gets its own entry, so the browser's Back button also leads to the street ----
let streetKey = null; // the street's entry, remembered so we can return to it over anything stacked above

function markInside(id) {
  const state = { portal: id };
  if (history.state?.portal) {
    history.replaceState(state, "", `#${id}`); // already standing on a door's entry (came Forward to it): relabel it
  } else {
    streetKey = window.navigation?.currentEntry?.key ?? null;
    history.pushState(state, "", `#${id}`);
  }
}

// Closing with the button leaves the door's entry, plus any the site inside added by its own
// navigation, stacked above the street's. Go straight back to the street's entry rather than
// history.back(), which would only undo the top one. Browsers without the Navigation API can't jump
// to a named entry, so there the address is simply set back to the street's.
function returnToStreetEntry() {
  if (!history.state?.portal) return; // the browser's own Back already brought us there
  const streetUrl = location.pathname + location.search;
  const nav = window.navigation;
  if (streetKey && nav?.entries().some((e) => e.key === streetKey)) {
    const trip = nav.traverseTo(streetKey);
    trip.committed.catch(() => {});
    trip.finished.catch(() => history.replaceState(null, "", streetUrl));
  } else {
    history.replaceState(null, "", streetUrl);
  }
}

let frame = null;
function openPortal(dest) {
  portalTitle.textContent = dest.name;
  portalOpen.href = dest.url;
  // A new frame for every visit. Re-pointing one long-lived frame adds a step to the browser's
  // history each time, and Back then rewinds the frame to a blank page instead of leaving.
  frame?.remove();
  frame = document.createElement("iframe");
  frame.className = "portal-frame";
  frame.title = `Inside ${dest.name}`;
  frame.allow = "autoplay; fullscreen; microphone; midi; gamepad; xr-spatial-tracking; clipboard-write";
  frame.referrerPolicy = "no-referrer-when-downgrade";
  frame.src = dest.url;
  portal.appendChild(frame);
  portal.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => portal.classList.add("is-open")));
  running = false;
  setTimeout(() => {
    fade.style.opacity = "0";
    fade.classList.remove("is-blocking");
  }, 650);
}

let leaving = false;
async function leave() {
  if (leaving) return; // the button and the browser's Back can both ask at once
  leaving = true;
  running = true;
  portal.classList.remove("is-open");
  await tween(0.55, () => {});
  portal.hidden = true;
  frame?.remove(); // taking the frame out of the page also stops whatever was playing inside
  frame = null;
  returnToStreetEntry();
  await Promise.all([fadeTo(0, 0.9), flyCamera(HOME.pos, HOME.target, 1.4)]);
  controls.enabled = true;
  busy = false;
  leaving = false;
}

// The button closes the portal itself. It never waits on the browser's history to do it.
$("portal-back").addEventListener("click", () => {
  if (!portal.hidden) leave();
});
window.addEventListener("popstate", () => {
  if (!history.state?.portal && !portal.hidden) leave();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !portal.hidden) $("portal-back").click();
});

// deep link: /#tavern, /#studio, /#artisan or /#club opens that door straight away
const hash = location.hash.replace("#", "");
if (DESTINATIONS[hash] && street.buildings[hash]) {
  // make this entry the street's; enter() then adds the door's on top, so Back has somewhere to go
  history.replaceState(null, "", location.pathname + location.search);
  enter(hash, { instant: true });
} else {
  fadeTo(0, 1.1); // the page loads dark and the square fades up once it is built
}
if (!kit) showToast("The old-town buildings couldn't be loaded, so only the tavern and the apartment are open. Reload to try again.");
if (import.meta.env.DEV) window.__square = { THREE, renderer, scene, camera, controls, street, HOME, setWeather };

// ---- loop -------------------------------------------------------------------------------------
let running = true;
const clock = new THREE.Clock();
let hintShown = true;
function loop() {
  requestAnimationFrame(loop);
  const raw = clock.getDelta();
  if (!running) return;
  const dt = Math.min(raw, 0.05); // simulation step: rain, flicker
  const t = clock.elapsedTime;
  street.update(dt, t);
  renderer.toneMappingExposure = street.weather.exposure;
  updateTweens(Math.min(raw, 0.5)); // camera walks and fades follow wall-clock time
  updateGlow(dt);
  // OrbitControls.update() ignores `enabled` and would drag the camera back onto its 34-unit orbit
  // every frame, so while a flight owns the camera we only keep it looking at the moving target.
  if (controls.enabled) controls.update();
  else camera.lookAt(controls.target);
  ink.render(t);
  if (hintShown && t > 14) {
    hintShown = false;
    hint.style.opacity = "0";
  }
}
loop();
