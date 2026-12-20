// One WebGL canvas behind the whole page. Each 3D section registers an empty pane; every frame
// we measure all panes first, then draw each visible scene inside its own pane's box.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { noiseTexture } from './textures.js';

export const isTouch = matchMedia('(hover: none), (pointer: coarse)').matches;
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let renderer = null;
let env = null;
const panes = [];
// 1.5 is sharp enough on a retina screen and costs almost half the pixels of 2
let maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
let dpr = maxDpr;

export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
  } catch {
    return false;
  }
}

export function initStage(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: false });
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.localClippingEnabled = true;
  renderer.setScissorTest(true);
  const pm = new THREE.PMREMGenerator(renderer);
  env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  addEventListener('resize', resize);
  return renderer;
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  for (const p of panes) p.onResize?.();
}

export const getRenderer = () => renderer;
export const getEnv = () => env;

/**
 * pane: { el, section, scene, camera, update(dt, progress, rect, time), onEnter, onLeave, stops }
 */
export function addPane(pane) {
  pane.visible = false;
  pane.progress = 0;
  pane.rect = { left: 0, top: 0, width: 1, height: 1 };
  panes.push(pane);
  return pane;
}

// ---------- adaptive sharpness (pseudocode 3) ----------
let late = 0;
let tries = 0;
let trial = null;
function adapt(dt) {
  if (tries > 3) return;
  if (trial) {
    trial.frames++;
    trial.sum += dt;
    if (trial.frames >= 60) {
      const avg = trial.sum / trial.frames;
      if (avg > trial.before * 0.9) {
        dpr = trial.prev; // did not help: keep the sharp picture
        renderer.setPixelRatio(dpr);
        renderer.setSize(innerWidth, innerHeight, false);
      }
      trial = null;
      late = 0;
    }
    return;
  }
  late = Math.max(0, late + (dt > 1 / 45 ? 2 : -1));
  if (late > 90 && dpr > 0.75) {
    tries++;
    const prev = dpr;
    dpr = Math.max(0.75, dpr * 0.82);
    renderer.setPixelRatio(dpr);
    renderer.setSize(innerWidth, innerHeight, false);
    trial = { prev, before: dt, frames: 0, sum: 0 };
  }
}

const night = new THREE.Color(0x05070a);
let lastT = performance.now();
let paused = false;
/** Stops drawing the page behind a full-screen dialog that has its own canvas. */
export const holdFrames = (v) => (paused = v);

export function renderFrame() {
  if (!renderer || paused) return;
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const vh = innerHeight;
  const vw = innerWidth;

  // 1. measure everything first
  for (const p of panes) {
    const r = p.el.getBoundingClientRect();
    p.rect = r;
    const vis = r.bottom > 0 && r.top < vh && r.width > 0 && r.height > 0 && !p.paused;
    if (p.section) {
      const s = p.section.getBoundingClientRect();
      const span = Math.max(1, s.height - vh);
      p.progress = Math.min(1, Math.max(0, -s.top / span));
      p.sectionRect = s;
    }
    if (vis !== p.visible) {
      p.visible = vis;
      vis ? p.onEnter?.() : p.onLeave?.();
    }
  }

  // 2. draw
  renderer.setScissorTest(false);
  renderer.setClearColor(night, 1);
  renderer.clear();
  renderer.setScissorTest(true);
  for (const p of panes) {
    if (!p.visible || !p.ready) continue;
    const r = p.rect;
    p.update?.(dt, p.progress, r, now / 1000);
    const x = Math.max(0, r.left);
    const y = Math.max(0, vh - r.bottom);
    renderer.setViewport(r.left, vh - r.bottom, r.width, r.height);
    renderer.setScissor(x, y, Math.min(vw, r.right) - x, Math.min(vh, r.bottom) - Math.max(0, r.top));
    const cam = p.camera;
    if (cam.isPerspectiveCamera && !cam.userData.custom) {
      const a = r.width / r.height;
      if (Math.abs(cam.aspect - a) > 1e-4) {
        cam.aspect = a;
        cam.updateProjectionMatrix();
      }
    }
    renderer.render(p.scene, cam);
  }
  adapt(dt);
}

// ---------- build queue: rooms are made in small turns between frames (pseudocode 2) ----------
const queue = [];
let busy = false;
// while the loader is up only the first room (priority 10+) is built; the rest wait for releaseQueue()
let held = true;
export function releaseQueue() {
  held = false;
  pump();
}
export function enqueue(name, gen, priority = 0) {
  return new Promise((resolve) => {
    queue.push({ name, gen, resolve, priority, it: null });
    queue.sort((a, b) => b.priority - a.priority);
    pump();
  });
}
export function bump(name) {
  const job = queue.find((j) => j.name === name);
  if (job) {
    job.priority = 999;
    queue.sort((a, b) => b.priority - a.priority);
  }
}
function pump() {
  if (busy) return;
  busy = true;
  const step = () => {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < (held ? 8 : 5)) {
      const job = queue[0];
      if (held && job.priority < 10) break;
      if (!job.it) job.it = job.gen();
      const r = job.it.next();
      if (r.done) {
        queue.shift();
        job.resolve(r.value);
      }
    }
    if (queue.length && !(held && queue[0].priority < 10)) requestAnimationFrame(step);
    else busy = false;
  };
  requestAnimationFrame(step);
}

// draw a scene once into a tiny corner, so its first real look has nothing left to prepare
const warmTarget = { rt: null };
// shaders are compiled off the main thread where the browser allows it, so scrolling never stalls
export function warm(scene, camera) {
  if (!renderer) return Promise.resolve();
  const finish = () => {
    try {
      if (!warmTarget.rt) warmTarget.rt = new THREE.WebGLRenderTarget(4, 4);
      renderer.setRenderTarget(warmTarget.rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    } catch (e) {
      console.warn(e);
    }
  };
  try {
    return renderer.compileAsync(scene, camera).then(finish, finish);
  } catch {
    finish();
    return Promise.resolve();
  }
}

// ---------- a wet reflective floor ----------
const FloorShader = {
  name: 'WetFloor',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    tNoise: { value: null },
    base: { value: new THREE.Color(0x07080a) },
    strength: { value: 0.55 },
    blur: { value: 0.006 },
    tile: { value: 2.0 },
    lineAmt: { value: 0.35 },
    fadeFar: { value: 60 },
    ripple: { value: 0.02 },
    patchy: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vPos;
    varying float vDist;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vPos = position.xy;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vDist = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform vec3 base;
    uniform sampler2D tDiffuse;
    uniform sampler2D tNoise;
    uniform float strength;
    uniform float blur;
    uniform float tile;
    uniform float lineAmt;
    uniform float fadeFar;
    uniform float ripple;
    uniform float patchy;
    varying vec4 vUv;
    varying vec2 vPos;
    varying float vDist;
    void main() {
      vec3 n = texture2D(tNoise, vPos * 0.11).rgb - 0.5;
      vec3 n2 = texture2D(tNoise, vPos * 0.023).rgb;
      vec4 uv = vUv;
      uv.xy += n.xy * ripple * uv.w;
      vec3 acc = vec3(0.0);
      float b = blur * uv.w * mix(1.0, 0.6 + n2.r, patchy);
      for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
          acc += texture2DProj(tDiffuse, uv + vec4(float(i) * b, float(j) * b * 1.6, 0.0, 0.0)).rgb;
        }
      }
      acc /= 25.0;
      vec2 g = abs(fract(vPos / tile) - 0.5);
      float line = smoothstep(0.488, 0.5, max(g.x, g.y));
      float wet = mix(1.0, 0.65 + 0.35 * smoothstep(0.3, 0.7, n2.g), patchy);
      vec3 col = base * (1.0 - line * lineAmt) + acc * strength * wet * color;
      col *= mix(1.0, 0.0, smoothstep(fadeFar * 0.6, fadeFar, vDist));
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export function wetFloor(w, d, { size = 1024, strength = 0.55, blur = 0.006, base = 0x07080a, tile = 2, lineAmt = 0.35, fadeFar = 60, ripple = 0.02, patchy = 1 } = {}) {
  const geo = new THREE.PlaneGeometry(w, d);
  // the mirror is blurred anyway, so a smaller picture looks the same and draws much faster
  const r = Math.min(size, isTouch ? 512 : 1024);
  const floor = new Reflector(geo, { textureWidth: r, textureHeight: r, clipBias: 0.003, shader: FloorShader, color: 0xffffff, multisample: 0 });
  floor.rotation.x = -Math.PI / 2;
  const u = floor.material.uniforms;
  u.tNoise.value = noiseTexture();
  u.strength.value = strength;
  u.blur.value = blur;
  u.base.value = new THREE.Color(base);
  u.tile.value = tile;
  u.lineAmt.value = lineAmt;
  u.fadeFar.value = fadeFar;
  u.ripple.value = ripple;
  u.patchy.value = patchy;
  return floor;
}

// a soft glowing strip: bright core plus an additive halo
export function glowStrip(len, { color = 0xffffff, core = 0.035, halo = 0.5, intensity = 1, haloTex = null } = {}) {
  const g = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2 * intensity), toneMapped: false });
  const c = new THREE.Mesh(new THREE.BoxGeometry(len, core, core), coreMat);
  g.add(c);
  if (haloTex) {
    const hm = new THREE.MeshBasicMaterial({ color, map: haloTex, transparent: true, opacity: 0.55 * intensity, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const rx of [0, Math.PI / 2]) {
      const h = new THREE.Mesh(new THREE.PlaneGeometry(len + halo * 0.4, halo), hm);
      h.rotation.x = rx;
      g.add(h);
    }
  }
  return g;
}
