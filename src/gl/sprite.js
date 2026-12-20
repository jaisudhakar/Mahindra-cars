// Cars are Kling-generated photographs, cut out and placed in the 3D rooms as flat sprites.
// A paint mask made beforehand (tools/process.py) marks the painted panels, so the colour can be
// changed in the shader: the picture keeps its own light and shade, and the new colour is
// multiplied over it. A colour picked once follows the car through every section (src/store.js).
import * as THREE from 'three';
import { gsap } from 'gsap';
import ASSETS from '../data/assets.json';
import { CARS, byId } from '../data/cars.js';
import { store } from '../store.js';

const BASE = import.meta.env.BASE_URL + 'img/cars/';
const loader = new THREE.TextureLoader();
const texCache = new Map();
const registry = new Set();

export const VIEWS = ['tq', 'side', 'top'];
export const info = (id, view) => ASSETS.cars[id][view];
export const carImage = (id, view) => `${BASE}${id}_${view}.webp`;
export const maskImage = (id, view) => `${BASE}${id}_${view}_m.webp`;

export function loadTex(url, color = true) {
  if (texCache.has(url)) return texCache.get(url);
  const p = new Promise((res, rej) => {
    loader.load(
      url,
      (t) => {
        t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = 4;
        t.generateMipmaps = true;
        res(t);
      },
      undefined,
      rej,
    );
  });
  texCache.set(url, p);
  return p;
}

export function preloadCars(views = VIEWS, onEach) {
  const jobs = [];
  for (const c of CARS)
    for (const v of views) {
      jobs.push(loadTex(carImage(c.id, v)).then(() => onEach?.()));
      jobs.push(loadTex(maskImage(c.id, v), false).then(() => onEach?.()));
    }
  return Promise.all(jobs);
}

const vert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const frag = /* glsl */ `
  uniform sampler2D map;
  uniform sampler2D mask;
  uniform float srcL;
  uniform vec3 target;
  uniform float amount;
  uniform float flip;
  uniform vec3 tint;
  uniform float opacity;
  uniform float reveal;      // light front: 1 = fully lit
  uniform float pressure;    // 0..1 pressure colours
  uniform vec2 texel;
  uniform float glow;        // a brightening flash (headlights, hover)
  uniform float fadeBottom;  // fade the lowest part (for reflections of flat cars)
  varying vec2 vUv;
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, flip), vUv.y);
    vec4 c = texture2D(map, uv);
    if (c.a < 0.03) discard;
    float m = texture2D(mask, uv).r * amount;
    float L = luma(c.rgb);
    float s = clamp(L / max(srcL, 0.003), 0.0, 4.0);
    vec3 rec = target * s;
    rec += max(vec3(0.0), vec3(L - srcL * 1.6)) * 0.6; // keep the hottest highlights white
    vec3 col = mix(c.rgb, rec, m);

    // pressure view: the car turns to a pale silver ghost; blue glows where the air speeds up
    // (roof edge, round the wheels), red where it pushes on the nose and the faces that meet it
    if (pressure > 0.001) {
      float k = 14.0;
      float dir = 1.0 - 2.0 * flip;
      float up = texture2D(map, uv + vec2(0.0, texel.y * k)).a;
      float dn = texture2D(map, uv - vec2(0.0, texel.y * k)).a;
      float fr = texture2D(map, uv - vec2(texel.x * k * dir, 0.0)).a;
      float top = 1.0 - up;
      float under = 1.0 - dn;
      float front = 1.0 - fr;
      float nose = smoothstep(0.12, 0.0, uv.x);
      // wheels: dark, low, round parts of the picture
      float wheel = smoothstep(0.42, 0.12, vUv.y) * smoothstep(0.22, 0.05, L);
      float speed = clamp(top * 1.3 + wheel * 1.2 + under * 0.3, 0.0, 1.0);
      float push = clamp(front * 1.4 + nose * 0.8, 0.0, 1.0);
      vec3 ghost = vec3(0.78, 0.82, 0.9) * (0.55 + L * 0.75);
      vec3 pc = ghost;
      pc = mix(pc, vec3(0.25, 0.5, 1.6), speed * 0.85);
      pc = mix(pc, vec3(1.5, 0.22, 0.16), push * 0.9);
      col = mix(col, pc, pressure);
      c.a *= mix(1.0, 0.82 + speed * 0.18, pressure);
    }

    // light front: unlit part is a dark silhouette with a thin cold rim
    // (reveal runs from the nose, which is on the left of the picture, to the tail)
    if (reveal < 1.5) {
      float along = uv.x;
      float lit = 1.0 - smoothstep(reveal - 0.05, reveal + 0.01, along);
      float edge = exp(-pow((along - reveal) * 28.0, 2.0)) * step(0.001, reveal) * step(reveal, 0.999);
      vec3 dark = vec3(0.008, 0.012, 0.025) + col * 0.035;
      col = mix(dark, col, lit) + vec3(0.6, 0.8, 1.0) * edge * 1.6;
    }

    col *= tint;
    col += col * glow;
    float a = c.a * opacity;
    a *= mix(1.0, smoothstep(0.0, fadeBottom, vUv.y), step(0.0001, fadeBottom));
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * A car picture standing on the ground (or lying flat for the top view).
 * size: the real length of the car in metres sets the scale.
 */
export function carSprite(carOrId, view = 'tq', opts = {}) {
  const car = typeof carOrId === 'string' ? byId[carOrId] : carOrId;
  const inf = info(car.id, view);
  const aspect = inf.w / inf.h;
  // the picture's width that matches the real length of the car
  const lenFactor = view === 'tq' ? 1.08 : 1.0;
  let w, h;
  if (view === 'top') {
    h = car.dims.L * 1.02;
    w = h * aspect;
  } else {
    w = car.dims.L * lenFactor * (opts.scale || 1);
    h = w / aspect;
  }
  const geo = new THREE.PlaneGeometry(w, h);
  if (view === 'top') geo.rotateX(-Math.PI / 2);
  else geo.translate(0, h / 2 - (view === 'tq' ? h * 0.012 : 0), 0);

  const mat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: opts.depthWrite ?? true,
    toneMapped: false,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: null },
      mask: { value: null },
      srcL: { value: Math.pow(inf.srcL, 2.2) },
      target: { value: new THREE.Color() },
      amount: { value: 0 },
      flip: { value: opts.flip ? 1 : 0 },
      tint: { value: new THREE.Color(1, 1, 1) },
      opacity: { value: opts.opacity ?? 1 },
      reveal: { value: 2 },
      pressure: { value: 0 },
      texel: { value: new THREE.Vector2(1 / inf.w, 1 / inf.h) },
      glow: { value: 0 },
      fadeBottom: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = opts.renderOrder ?? 2;
  mesh.userData = { car, view, w, h, uniforms: mat.uniforms };
  Promise.all([loadTex(carImage(car.id, view)), loadTex(maskImage(car.id, view), false)]).then(([t, m]) => {
    mat.uniforms.map.value = t;
    mat.uniforms.mask.value = m;
    mesh.userData.loaded = true;
    opts.onLoad?.(mesh);
  });
  const sprite = {
    mesh,
    car,
    view,
    w,
    h,
    u: mat.uniforms,
    paintIndex: -1,
    follow: opts.follow !== false,
    setPaint(index, animate = true) {
      const p = car.paints[index];
      sprite.paintIndex = index;
      const to = new THREE.Color(p.color);
      const amt = index === 0 ? 0 : 1;
      if (animate) {
        const from = mat.uniforms.target.value.clone();
        if (mat.uniforms.amount.value < 0.01) from.copy(to);
        const o = { t: 0 };
        gsap.to(o, {
          t: 1,
          duration: 0.7,
          ease: 'power3.out',
          onUpdate: () => mat.uniforms.target.value.copy(from).lerp(to, o.t),
        });
        gsap.to(mat.uniforms.amount, { value: amt, duration: 0.7, ease: 'power3.out' });
      } else {
        mat.uniforms.target.value.copy(to);
        mat.uniforms.amount.value = amt;
      }
    },
    dispose() {
      registry.delete(sprite);
      geo.dispose();
      mat.dispose();
    },
  };
  sprite.setPaint(store.get().paint[car.id], false);
  registry.add(sprite);
  return sprite;
}

store.on((e) => {
  if (e.type !== 'paint') return;
  for (const s of registry) if (s.follow && s.car.id === e.id) s.setPaint(e.index);
});

// ---------- the same repaint for plain <img>/<canvas> pictures in the page ----------
const imgCache = new Map();
function loadImg(src) {
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise((res, rej) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
  imgCache.set(src, p);
  return p;
}

const srgb2lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const lin2srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** Draws the car picture, repainted, into a canvas of the given width. */
export async function paintedCanvas(id, view, paintIndex, width = 640, canvas = document.createElement('canvas')) {
  const car = byId[id];
  const [im, mk] = await Promise.all([loadImg(carImage(id, view)), loadImg(maskImage(id, view))]);
  const w = width;
  const h = Math.round((im.height / im.width) * w);
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, w, h);
  g.drawImage(im, 0, 0, w, h);
  if (paintIndex > 0) {
    const data = g.getImageData(0, 0, w, h);
    const mc = document.createElement('canvas');
    mc.width = w;
    mc.height = h;
    const mg = mc.getContext('2d', { willReadFrequently: true });
    mg.drawImage(mk, 0, 0, w, h);
    const md = mg.getImageData(0, 0, w, h).data;
    const t = new THREE.Color(car.paints[paintIndex].color); // linear
    const srcL = Math.pow(info(id, view).srcL, 2.2);
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      const m = md[i] / 255;
      if (m < 0.01 || d[i + 3] < 8) continue;
      const r = srgb2lin(d[i] / 255);
      const gg = srgb2lin(d[i + 1] / 255);
      const b = srgb2lin(d[i + 2] / 255);
      const L = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      const s = Math.min(4, L / Math.max(srcL, 0.003));
      const hi = Math.max(0, L - srcL * 1.6) * 0.6;
      d[i] = lin2srgb(Math.min(1, r + (t.r * s + hi - r) * m)) * 255;
      d[i + 1] = lin2srgb(Math.min(1, gg + (t.g * s + hi - gg) * m)) * 255;
      d[i + 2] = lin2srgb(Math.min(1, b + (t.b * s + hi - b) * m)) * 255;
    }
    g.putImageData(data, 0, 0);
  }
  return canvas;
}
