// Real 3D cars. A car gets one only when public/models/cars.json lists it (tools/models/
// makes the file); every other car keeps its Kling photo. Files are long along X with the
// nose at +X and the wheels as wheel_FL / wheel_FR / wheel_RL / wheel_RR nodes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { modelList } from './models.js';

export { modelList, hasModel } from './models.js';

const BASE = import.meta.env.BASE_URL;
const cache = new Map();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function role(name = '') {
  const n = name.toLowerCase();
  for (const r of ['paint', 'glass', 'light_front', 'light_rear', 'tyre', 'chrome']) if (n === r || n.startsWith(r + '_')) return r;
  return null;
}

/** Loads the shared original once; every call returns an independent copy with its own paint. */
export async function loadCar(id) {
  const entry = (await modelList())[id];
  if (!entry) return null;
  if (!cache.has(id)) cache.set(id, loader.loadAsync(BASE + entry.file).then((g) => g.scene));
  const src = await cache.get(id);
  return makeCar(src.clone(true));
}

function makeCar(root) {
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x888888, metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x07090c, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.5, envMapIntensity: 1.6, depthWrite: false });
  const head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf2ff, emissiveIntensity: 2.2, roughness: 0.2 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a1a, emissiveIntensity: 1.6, roughness: 0.3 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92, metalness: 0 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12 });
  const wheels = [];
  const front = [];
  root.traverse((o) => {
    if (/^wheel_(FL|FR|RL|RR)$/.test(o.name)) {
      wheels.push(o);
      if (o.name[6] === 'F') front.push(o);
      o.userData.radius ??= 0.35;
    }
    if (!o.isMesh) return;
    o.castShadow = true;
    const swap = (m) => {
      switch (role(m.name)) {
        case 'paint': return paint;
        case 'glass': return glass;
        case 'light_front': return head;
        case 'light_rear': return tail;
        case 'tyre': return tyre;
        case 'chrome': return chrome;
        default:
          m = m.clone();
          if ('envMapIntensity' in m) m.envMapIntensity = 1;
          return m;
      }
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  return {
    root,
    size,
    wheels,
    setPaint(p) {
      paint.color.set(p.color);
      paint.metalness = 0.25 + (p.metal ?? 0.5) * 0.6;
      paint.roughness = 0.42 - (p.metal ?? 0.5) * 0.18;
    },
    setLights(on) {
      head.emissiveIntensity = on ? 2.2 : 0.05;
      tail.emissiveIntensity = on ? 1.6 : 0.1;
    },
    /** roll the wheels by a distance in metres; steer the front ones (radians) */
    roll(dist, steer = 0) {
      for (const w of wheels) {
        w.rotation.z -= dist / w.userData.radius;
        if (front.includes(w)) w.rotation.y = steer;
      }
    },
    materials: { paint, glass, head, tail },
  };
}

/**
 * Draws a car's mirror image under the floor into a render target, fading with depth, so the
 * studio can lay it over its CSS floor. Glass is left out.
 */
export function mirrorOf(car) {
  const fade = { value: 0.9 };
  const strength = { value: 0.32 };
  const m = car.root.clone(true);
  m.scale.y = -1;
  const made = new Map();
  m.traverse((o) => {
    if (!o.isMesh) return;
    const conv = (mat) => {
      if (role(mat.name) === 'glass' || mat === car.materials.glass) return null;
      if (made.has(mat)) return made.get(mat);
      const r = mat.clone();
      r.transparent = false;
      r.blending = THREE.NoBlending;
      r.onBeforeCompile = (sh) => {
        sh.uniforms.uFade = fade;
        sh.uniforms.uStrength = strength;
        sh.vertexShader = sh.vertexShader
          .replace('void main() {', 'varying float vRefY;\nvoid main() {')
          .replace('#include <fog_vertex>', '#include <fog_vertex>\nvRefY = (modelMatrix * vec4(transformed, 1.0)).y;');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', 'varying float vRefY;\nuniform float uFade;\nuniform float uStrength;\nvoid main() {')
          .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = (1.0 - smoothstep(0.0, uFade, -vRefY)) * uStrength;');
      };
      // the paint must follow the original
      if (mat === car.materials.paint) r.color = mat.color;
      made.set(mat, r);
      return r;
    };
    if (Array.isArray(o.material)) {
      o.material = o.material.map((x) => conv(x) ?? new THREE.MeshBasicMaterial({ visible: false }));
    } else {
      const r = conv(o.material);
      if (r) o.material = r;
      else o.visible = false;
    }
  });
  return { root: m, fade, strength };
}
