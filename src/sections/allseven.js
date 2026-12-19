// All seven, parked in a row and seen from above. Scroll runs the clock from late afternoon to
// night; one by one the headlights come on and light each car's name painted on the tarmac.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { addPane, enqueue, isTouch } from '../gl/stage.js';
import { beamTexture, glowTexture, shadowTexture, textTexture } from '../gl/textures.js';
import { carSprite } from '../gl/sprite.js';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { $, clamp, lerp, smooth } from '../ui.js';
import { tick } from '../audio.js';
import { openStudio } from './studio.js';

const BAY = 3.1;

function asphalt() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#6e7174';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i++) {
    const v = 80 + Math.random() * 90;
    g.fillStyle = `rgba(${v},${v},${v + 4},${Math.random() * 0.35})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 8);
  t.anisotropy = 8;
  return t;
}

export function initAllSeven() {
  const section = $('#allseven');
  const el = $('[data-pane="allseven"]', section);
  const big = $('.as-big', section);
  const timeEl = $('.as-time', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  const pane = addPane({ el, section, scene, camera, ready: false });
  const lot = new THREE.Group();
  scene.add(lot);
  const A = { cars: [], groundMat: null, lamps: [], hover: -1, lit: -1, mouse: new THREE.Vector2(), shown: '' };

  document.fonts.load('800 100px "Archivo Variable"').catch(() => {}).then(() => enqueue(
    'allseven',
    function* () {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshBasicMaterial({ map: asphalt(), color: 0xffffff }));
      ground.rotation.x = -Math.PI / 2;
      lot.add(ground);
      A.groundMat = ground.material;
      // bay lines and the kerb
      const lineMat = new THREE.MeshBasicMaterial({ color: 0xe8e9ea, transparent: true, opacity: 0.85 });
      for (let i = 0; i <= CARS.length; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 5.6), lineMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set((i - CARS.length / 2) * BAY, 0.01, 0.3);
        lot.add(m);
      }
      const back = new THREE.Mesh(new THREE.PlaneGeometry(CARS.length * BAY + 0.12, 0.12), lineMat);
      back.rotation.x = -Math.PI / 2;
      back.position.set(0, 0.01, 3.1);
      lot.add(back);
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(CARS.length * BAY + 8, 0.2, 0.5), new THREE.MeshBasicMaterial({ color: 0xa9abad }));
      kerb.position.set(0, 0.1, 4.2);
      lot.add(kerb);
      const verge = new THREE.Mesh(new THREE.PlaneGeometry(80, 30), new THREE.MeshBasicMaterial({ color: 0x2f3a2a }));
      verge.rotation.x = -Math.PI / 2;
      verge.position.set(0, 0.005, 19.45);
      lot.add(verge);
      A.verge = verge.material;
      yield;

      CARS.forEach((car, i) => {
        const x = (i - (CARS.length - 1) / 2) * BAY;
        const sp = carSprite(car, 'top', { follow: true });
        sp.mesh.position.set(x, 0.03, 0.6);
        lot.add(sp.mesh);
        const sh = new THREE.Mesh(
          new THREE.PlaneGeometry(car.dims.W * 1.5, car.dims.L * 1.2),
          new THREE.MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }),
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(x, 0.02, 0.6);
        lot.add(sh);
        const nose = 0.6 - car.dims.L / 2;
        // two headlight beams thrown forward on the tarmac
        const bm = new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xfff1d6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
        const beams = new THREE.Group();
        for (const s of [-1, 1]) {
          const b = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 8), bm);
          b.geometry.rotateX(-Math.PI / 2);
          b.geometry.rotateY(Math.PI);
          b.position.set(x + s * car.dims.W * 0.3, 0.04, nose - 4.0 + 0.1);
          beams.add(b);
        }
        lot.add(beams);
        // the name painted on the ground ahead
        const nameMat = new THREE.MeshBasicMaterial({
          map: textTexture(car.name.toUpperCase(), { w: 1024, h: 256, size: 170, color: '#ffffff' }),
          color: new THREE.Color(store.paintOf(car).light),
          transparent: true,
          opacity: 0.12,
          depthWrite: false,
        });
        const name = new THREE.Mesh(new THREE.PlaneGeometry(BAY * 0.96, BAY * 0.24), nameMat);
        name.rotation.x = -Math.PI / 2;
        name.rotation.z = Math.PI / 2;
        name.position.set(x, 0.05, nose - 3.6);
        lot.add(name);
        A.cars.push({ car, sp, beams: bm, name: nameMat, shadow: sh, on: false, x });
      });
      // street lamps along the far side
      for (let k = -3; k <= 3; k += 2) {
        const pool = new THREE.Mesh(
          new THREE.PlaneGeometry(14, 14),
          new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffb36b, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(k * 4.6, 0.03, -10);
        lot.add(pool);
        const head = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), new THREE.MeshBasicMaterial({ color: 0x222222 }));
        head.rotation.x = -Math.PI / 2;
        head.position.set(k * 4.6, 0.06, -10);
        lot.add(head);
        A.lamps.push({ pool: pool.material, head: head.material });
      }
      yield;
      pane.ready = true;
    },
    2,
  ));
  store.on((e) => {
    if (e.type !== 'paint') return;
    const c = A.cars.find((x) => x.car.id === e.id);
    c?.name.color.set(store.paintOf(c.car).light);
  });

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
  const NIGHT = new THREE.Color(0.14, 0.16, 0.22);
  const TINT_N = new THREE.Color(0.3, 0.33, 0.45);
  const tmpC = new THREE.Color();
  const look = new THREE.Vector2();

  pane.update = (dt, p, rect, time) => {
    const narrow = rect.width < rect.height;
    lot.rotation.y = narrow ? -Math.PI / 2 : 0;
    // fit the lot to the pane
    const span = CARS.length * BAY + 3;
    const fov = (camera.fov * Math.PI) / 180;
    const fitW = span / (2 * Math.tan(fov / 2) * camera.aspect);
    const fitH = (span * 0.62) / (2 * Math.tan(fov / 2));
    const h = narrow ? (span / (2 * Math.tan(fov / 2))) * 1.22 : Math.max(fitW, fitH) * 1.04;
    if (!isTouch) look.lerp(A.mouse, 0.05);
    camera.position.set(look.x * 2.4, h, (narrow ? 0 : 3.5) + -look.y * 2.4 + 3);
    camera.up.set(0, 0, -1);
    camera.lookAt(look.x * 0.6, 0, narrow ? 0 : 1.6);

    // the clock: 16:30 to 22:00
    const night = smooth(clamp((p - 0.12) / 0.55, 0, 1));
    const mins = 16 * 60 + 30 + p * 330;
    const hh = Math.floor(mins / 60);
    const mm = Math.floor(mins % 60);
    const word = night < 0.2 ? 'Afternoon' : night < 0.5 ? 'Golden hour' : night < 0.8 ? 'Dusk' : 'Night';
    const ts = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${word}`;
    if (ts !== timeEl.textContent) timeEl.textContent = ts;
    // golden hour warms the light before it fades
    const warm = Math.sin(clamp(night * 1.6, 0, 1) * Math.PI) * 0.35;
    tmpC.copy(DAY).lerp(NIGHT, night);
    tmpC.r += warm * 0.25 * (1 - night);
    tmpC.b -= warm * 0.2 * (1 - night);
    A.groundMat.color.copy(tmpC);
    A.verge.color.setRGB(0.18, 0.23, 0.16).multiplyScalar(1 - night * 0.8);
    scene.background.setRGB(0.02, 0.027, 0.04);

    let lit = -1;
    A.cars.forEach((c, i) => {
      const on = p > 0.4 + i * 0.06;
      if (on !== c.on) {
        c.on = on;
        if (on) {
          tick(0.12);
          // flick on, like real lamps warming up
          gsap.timeline().to(c.beams, { opacity: 0.9, duration: 0.05 }).to(c.beams, { opacity: 0.2, duration: 0.06 }).to(c.beams, { opacity: 0.95, duration: 0.4, ease: 'power2.out' });
          gsap.to(c.name, { opacity: 1, duration: 0.8, delay: 0.1 });
        } else {
          gsap.to(c.beams, { opacity: 0, duration: 0.3 });
          gsap.to(c.name, { opacity: 0.12, duration: 0.3 });
        }
      }
      if (on) lit = i;
      c.sp.u.tint.value.copy(DAY).lerp(TINT_N, night);
      c.sp.u.tint.value.r += warm * 0.2 * (1 - night);
      c.sp.u.glow.value = lerp(c.sp.u.glow.value, A.hover === i ? 0.25 : 0, 0.15);
      // the day shadow leans with the sun, the night one sits under the car
      c.shadow.position.x = c.x + (1 - night) * 0.6;
      c.shadow.material.opacity = 0.75 - night * 0.3;
    });
    for (const l of A.lamps) {
      l.pool.opacity = clamp((night - 0.55) * 2.2, 0, 1) * 0.55;
      l.head.color.setRGB(0.13, 0.13, 0.13).lerp(new THREE.Color(1.5, 1.2, 0.8), clamp((night - 0.55) * 2.2, 0, 1));
    }

    A.hover = -1;
    if (A.pointer) {
      ray.setFromCamera(A.mouse, camera);
      const hits = ray.intersectObjects(A.cars.map((c) => c.sp.mesh), false);
      if (hits.length) A.hover = A.cars.findIndex((c) => c.sp.mesh === hits[0].object);
    }
    el.parentElement.style.cursor = A.hover >= 0 ? 'pointer' : '';
    const show = A.hover >= 0 ? CARS[A.hover].name : lit >= 0 ? CARS[lit].name : 'All seven';
    if (show !== A.shown) {
      A.shown = show;
      big.textContent = show;
      gsap.fromTo(big, { yPercent: 30, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.5, ease: 'expo.out' });
    }
  };
}
