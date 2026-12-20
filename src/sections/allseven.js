// All seven, parked in a row and seen from above. Scroll runs the clock from late afternoon to
// night; one by one the headlights come on and light each car's name painted on the tarmac.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { addPane, enqueue, isTouch, warm } from '../gl/stage.js';
import { beamTexture, glowTexture, shadowTexture, textTexture } from '../gl/textures.js';
import { carSprite } from '../gl/sprite.js';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { $, clamp, lerp, smooth } from '../ui.js';
import { tick } from '../audio.js';
import { openStudio } from './studio.js';

const BAY = 3.1;

// pale polished concrete, with faint trowel marks
function concrete() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#eef0f3';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const v = 214 + Math.random() * 34;
    g.fillStyle = `rgba(${v},${v},${v + 3},${Math.random() * 0.25})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
  }
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(200,204,210,${0.05 + Math.random() * 0.06})`;
    g.lineWidth = 8 + Math.random() * 30;
    g.beginPath();
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    g.arc(x, y, 60 + Math.random() * 120, Math.random() * 6, Math.random() * 6 + 1.2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  t.anisotropy = 8;
  return t;
}

export function initAllSeven() {
  const section = $('#allseven');
  const el = $('[data-pane="allseven"]', section);
  const big = $('.as-big', section);
  const sub = $('.as-sub', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 300);
  const pane = addPane({ el, section, scene, camera, ready: false });
  const lot = new THREE.Group();
  scene.add(lot);
  const A = { cars: [], groundMat: null, lamps: [], hover: -1, lit: -1, mouse: new THREE.Vector2(), shown: '' };

  document.fonts.load('800 100px "Archivo Variable"').catch(() => {}).then(() => enqueue(
    'allseven',
    function* () {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshBasicMaterial({ map: concrete(), color: 0xffffff }));
      ground.rotation.x = -Math.PI / 2;
      lot.add(ground);
      A.groundMat = ground.material;
      // a slim post between every bay, standing on a short foot
      A.postMat = new THREE.MeshBasicMaterial({ color: 0xb9bec6 });
      const half = (CARS.length * BAY) / 2;
      for (let i = 0; i <= CARS.length; i++) {
        const x = i * BAY - half;
        const post = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 5.2), A.postMat);
        post.rotation.x = -Math.PI / 2;
        post.position.set(x, 0.01, 0.55);
        lot.add(post);
        const foot = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.08), A.postMat);
        foot.rotation.x = -Math.PI / 2;
        foot.position.set(x, 0.01, 3.15);
        lot.add(foot);
      }
      yield;

      CARS.forEach((car, i) => {
        const x = (i - (CARS.length - 1) / 2) * BAY;
        // each car parks nose down the page; its group turns it round
        const g = new THREE.Group();
        g.position.set(x, 0, 0.6);
        g.rotation.y = Math.PI;
        lot.add(g);
        const sp = carSprite(car, 'top', { follow: true });
        sp.mesh.scale.setScalar(1.18);
        sp.mesh.position.set(0, 0.03, 0);
        g.add(sp.mesh);
        const sh = new THREE.Mesh(
          new THREE.PlaneGeometry(car.dims.W * 1.9, car.dims.L * 1.45),
          new THREE.MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(0, 0.02, 0);
        g.add(sh);
        const L = car.dims.L * 1.18;
        const Wd = car.dims.W * 1.18;
        const nose = -L / 2;
        // two headlight beams thrown forward on the floor
        const bm = new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xfff4e2, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
        for (const s of [-1, 1]) {
          const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 10), bm);
          b.geometry.rotateX(-Math.PI / 2);
          b.geometry.rotateY(Math.PI);
          b.position.set(s * Wd * 0.3, 0.04, nose - 5 + 0.15);
          g.add(b);
        }
        // a red glow from the tail lights
        const tail = new THREE.Mesh(
          new THREE.PlaneGeometry(Wd * 2.2, 2.2),
          new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff2a1a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        tail.rotation.x = -Math.PI / 2;
        tail.position.set(0, 0.035, L / 2 + 0.1);
        g.add(tail);
        // the name on the floor under the bay
        const nameMat = new THREE.MeshBasicMaterial({
          map: textTexture(car.name, { w: 1024, h: 256, size: 150, color: '#ffffff' }),
          color: new THREE.Color(0x5d636c),
          transparent: true,
          depthWrite: false,
        });
        const label = new THREE.Group();
        label.position.set(x, 0.05, 4.15);
        const name = new THREE.Mesh(new THREE.PlaneGeometry(BAY * 1.1, BAY * 0.275), nameMat);
        name.rotation.x = -Math.PI / 2;
        label.add(name);
        lot.add(label);
        A.cars.push({ car, sp, beams: bm, tail: tail.material, name: nameMat, label, shadow: sh, on: false, x });
      });
      yield;
      warm(scene, camera).then(() => (pane.ready = true));
    },
    2,
  ));
  // the paint you pick doesn't change the label, which stays grey by day and white at night
  store.on(() => {});

  // pointer: hover a car to read its name; click to walk round it
  const ray = new THREE.Raycaster();
  el.parentElement.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    A.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    A.pointer = true;
  });
  el.parentElement.addEventListener('pointerleave', () => (A.pointer = false));
  el.parentElement.addEventListener('click', () => A.hover >= 0 && openStudio(A.hover));

  const DAY = new THREE.Color(1, 1, 1);
  const NIGHT = new THREE.Color(0.026, 0.029, 0.036);
  const TINT_N = new THREE.Color(0.5, 0.52, 0.62);
  const NAME_D = new THREE.Color(0x5d636c);
  const NAME_N = new THREE.Color(0xf4f5f7);
  const NAME_H = new THREE.Color(0x1f5bd6);
  const POST_D = new THREE.Color(0xb9bec6);
  const POST_N = new THREE.Color(0x3a3e46);
  const tmpC = new THREE.Color();
  const look = new THREE.Vector2();
  const ink = (k) => {
    const v = Math.round(lerp(11, 244, k));
    return `rgb(${v},${v},${Math.round(lerp(14, 247, k))})`;
  };

  pane.update = (dt, p, rect) => {
    const narrow = rect.width < rect.height;
    lot.rotation.y = narrow ? -Math.PI / 2 : 0;
    const fov = (camera.fov * Math.PI) / 180;
    const t = 2 * Math.tan(fov / 2);
    // fit the row across the screen, high up, leaving the bottom for the words
    const span = CARS.length * BAY + 0.9;
    let h;
    let lz;
    let lx = 0;
    if (narrow) {
      // the row runs down the screen, names to the left of the cars
      const visH = Math.max(span / 0.7, 12.5 / camera.aspect);
      h = visH / t;
      lx = -0.9;
      lz = (0.5 - 0.39) * visH;
    } else {
      const visW = span / 0.94;
      h = visW / (t * camera.aspect);
      const visH = visW / camera.aspect;
      lz = 0.75 + (0.5 - 0.27) * visH;
    }
    if (!isTouch) look.lerp(A.pointer ? A.mouse : look.set(0, 0), 0.05);
    camera.position.set(lx + look.x * 0.4, h, lz - look.y * 0.4 + 0.01);
    camera.up.set(0, 0, -1);
    camera.lookAt(lx, 0, lz);
    for (const c of A.cars) c.label.rotation.y = narrow ? Math.PI / 2 : 0;

    // the clock runs from afternoon to night as you scroll
    const night = smooth(clamp((p - 0.15) / 0.5, 0, 1));
    tmpC.copy(DAY).lerp(NIGHT, night);
    A.groundMat.color.copy(tmpC);
    A.postMat.color.copy(POST_D).lerp(POST_N, night);
    scene.background.copy(tmpC).multiplyScalar(0.93);
    const col = ink(night);
    if (col !== A.ink) {
      A.ink = col;
      big.style.color = col;
      sub.style.color = col;
    }

    A.cars.forEach((c, i) => {
      const on = p > 0.42 + i * 0.05;
      if (on !== c.on) {
        c.on = on;
        if (on) {
          tick(0.12);
          // flick on, like real lamps warming up
          gsap.timeline().to(c.beams, { opacity: 0.4, duration: 0.05 }).to(c.beams, { opacity: 0.1, duration: 0.06 }).to(c.beams, { opacity: 0.42, duration: 0.4, ease: 'power2.out' });
          gsap.to(c.tail, { opacity: 0.55, duration: 0.6 });
        } else {
          gsap.to(c.beams, { opacity: 0, duration: 0.3 });
          gsap.to(c.tail, { opacity: 0, duration: 0.3 });
        }
      }
      c.sp.u.tint.value.copy(DAY).lerp(TINT_N, night);
      c.sp.u.glow.value = lerp(c.sp.u.glow.value, A.hover === i ? 0.2 : 0, 0.15);
      c.name.color.copy(NAME_D).lerp(NAME_N, night);
      if (A.hover === i) c.name.color.lerp(NAME_H, 0.8 - night * 0.4);
      c.shadow.material.opacity = 0.55 - night * 0.2;
    });

    A.hover = -1;
    if (A.pointer) {
      ray.setFromCamera(A.mouse, camera);
      const hits = ray.intersectObjects(A.cars.map((c) => c.sp.mesh), false);
      if (hits.length) A.hover = A.cars.findIndex((c) => c.sp.mesh === hits[0].object);
    }
    el.parentElement.style.cursor = A.hover >= 0 ? 'pointer' : '';
  };
}
