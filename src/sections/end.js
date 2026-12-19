// The end: MAHINDRA stands in eight heavy letters. Drive a car (a top-down Kling photo) into
// them with the arrow keys; cannon-es does the falling. Tyre marks stay on the floor.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { gsap } from 'gsap';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addPane, enqueue, getRenderer, isTouch, reducedMotion } from '../gl/stage.js';
import { glowTexture } from '../gl/textures.js';
import { carSprite } from '../gl/sprite.js';
import { CARS, byId } from '../data/cars.js';
import { $, $$, clamp, lerp } from '../ui.js';
import { clank, tyre, engineOn, engineStop } from '../audio.js';

// blocky letters, drawn as rectangles on a 5-unit-high grid: [x, y, w, h]
const GLYPHS = {
  M: { w: 5, r: [[0, 0, 1, 5], [4, 0, 1, 5], [1, 3.2, 1, 1.4], [3, 3.2, 1, 1.4], [2, 2.2, 1, 1.6]] },
  A: { w: 4, r: [[0, 0, 1, 4], [3, 0, 1, 4], [0, 4, 4, 1], [1, 1.8, 2, 1]] },
  H: { w: 4, r: [[0, 0, 1, 5], [3, 0, 1, 5], [1, 2, 2, 1]] },
  I: { w: 1.2, r: [[0, 0, 1.2, 5]] },
  N: { w: 4.4, r: [[0, 0, 1, 5], [3.4, 0, 1, 5], [1, 3.3, 0.9, 1.4], [1.8, 2, 0.9, 1.4], [2.5, 0.7, 0.9, 1.4]] },
  D: { w: 4, r: [[0, 0, 1, 5], [1, 4, 2, 1], [1, 0, 2, 1], [3, 0.7, 1, 3.6]] },
  R: { w: 4, r: [[0, 0, 1, 5], [1, 4, 2.2, 1], [3, 2.6, 1, 1.6], [1, 2, 2.2, 1], [2.4, 0, 1.2, 2]] },
};
const WORD = 'MAHINDRA';
const U = 0.42; // metres per grid unit
const DEPTH = 0.55;

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f3f5f7';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#1c69d4';
  for (let k = -64; k < 128; k += 16) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + 8, 0);
    g.lineTo(k + 8 - 64, 64);
    g.lineTo(k - 64, 64);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function initEnd() {
  const section = $('#end');
  const el = $('[data-pane="end"]', section);
  const stageEl = $('.end-stage', section);
  const countEl = $('.end-count span', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  scene.fog = new THREE.Fog(0x05070a, 26, 60);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 120);
  const pane = addPane({ el, section: null, scene, camera, ready: false });
  const renderer = getRenderer();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.defaultContactMaterial.friction = 0.4;
  world.defaultContactMaterial.restitution = 0.15;
  const groundBody = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(groundBody);

  const E = { letters: [], car: null, carBody: null, keys: {}, v: 0, steer: 0, heading: 0, pos: new THREE.Vector2(0, 7), down: 0, carId: 'xuv3xo', marks: null, active: false };

  // ---------------------------------------------------------------- build
  enqueue(
    'end',
    function* () {
      scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x0a0c10, 0.6));
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(-8, 16, 10);
      key.castShadow = true;
      key.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
      Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 50 });
      key.shadow.bias = -0.0005;
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x3b86f0, 1.2);
      rim.position.set(10, 6, -12);
      scene.add(rim);

      // floor with a tyre-mark canvas on it
      const mc = document.createElement('canvas');
      mc.width = 1536;
      mc.height = 1024;
      const mg = mc.getContext('2d');
      mg.fillStyle = '#16191d';
      mg.fillRect(0, 0, mc.width, mc.height);
      for (let i = 0; i < 30000; i++) {
        const v = 22 + Math.random() * 22;
        mg.fillStyle = `rgba(${v},${v + 2},${v + 6},0.6)`;
        mg.fillRect(Math.random() * mc.width, Math.random() * mc.height, 2, 2);
      }
      // a painted grid, like a test pad
      mg.strokeStyle = 'rgba(243,245,247,0.06)';
      mg.lineWidth = 2;
      for (let x = 0; x < mc.width; x += 64) {
        mg.beginPath();
        mg.moveTo(x, 0);
        mg.lineTo(x, mc.height);
        mg.stroke();
      }
      for (let y = 0; y < mc.height; y += 64) {
        mg.beginPath();
        mg.moveTo(0, y);
        mg.lineTo(mc.width, y);
        mg.stroke();
      }
      const mt = new THREE.CanvasTexture(mc);
      mt.colorSpace = THREE.SRGBColorSpace;
      mt.anisotropy = 8;
      const FW = 48;
      const FD = 32;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(FW, FD), new THREE.MeshStandardMaterial({ map: mt, roughness: 0.85, metalness: 0.1 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);
      E.marks = { g: mg, tex: mt, W: mc.width, H: mc.height, FW, FD };
      yield;

      // the letters
      const side = new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.5, metalness: 0.2 });
      side.map.repeat.set(1.5, 1.5);
      const face = new THREE.MeshStandardMaterial({ color: 0xf3f5f7, roughness: 0.35, metalness: 0.1 });
      const mats = [side, side, face, face, face, face];
      for (let i = 0; i < WORD.length; i++) {
        const G = GLYPHS[WORD[i]];
        const geos = [];
        const body = new CANNON.Body({ mass: 30 + G.r.length * 8, allowSleep: true, sleepSpeedLimit: 0.15, sleepTimeLimit: 0.6 });
        const cx = (G.w * U) / 2;
        for (const [x, y, w, h] of G.r) {
          const bx = new THREE.BoxGeometry(w * U, h * U, DEPTH);
          bx.translate(x * U + (w * U) / 2 - cx, y * U + (h * U) / 2, 0);
          geos.push(bx);
          body.addShape(new CANNON.Box(new CANNON.Vec3((w * U) / 2, (h * U) / 2, DEPTH / 2)), new CANNON.Vec3(x * U + (w * U) / 2 - cx, y * U + (h * U) / 2, 0));
        }
        const mesh = new THREE.Mesh(mergeGeometries(geos, true), mats);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        world.addBody(body);
        E.letters.push({ mesh, body, w: G.w * U, down: false });
        yield;
      }
      layoutLetters();

      // the car
      setCar(E.carId);
      // a soft blue pool under the word
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(26, 10),
        new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x1c69d4, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.02, -4);
      scene.add(pool);
      pane.ready = true;
    },
    1,
  );

  function narrow() {
    return innerWidth < innerHeight;
  }
  function layoutLetters() {
    const rows = narrow() ? [WORD.slice(0, 4), WORD.slice(4)] : [WORD];
    let k = 0;
    rows.forEach((row, r) => {
      const ls = E.letters.slice(k, k + row.length);
      const gap = 0.35;
      const total = ls.reduce((s, l) => s + l.w, 0) + gap * (ls.length - 1);
      let x = -total / 2;
      for (const l of ls) {
        l.body.position.set(x + l.w / 2, 0.002, -4 - (rows.length - 1 - r) * 3.6);
        l.body.quaternion.set(0, 0, 0, 1);
        l.body.velocity.setZero();
        l.body.angularVelocity.setZero();
        l.body.wakeUp();
        l.down = false;
        x += l.w + gap;
      }
      k += row.length;
    });
    E.down = 0;
    countEl.textContent = '0';
  }

  function setCar(id) {
    E.carId = id;
    if (E.car) {
      scene.remove(E.car.mesh);
      E.car.dispose();
    }
    if (E.carBody) world.removeBody(E.carBody);
    const car = byId[id];
    E.car = carSprite(car, 'top', { follow: true });
    E.car.mesh.position.y = 0.05;
    E.car.mesh.renderOrder = 4;
    scene.add(E.car.mesh);
    const L = car.dims.L;
    const W = car.dims.W;
    E.carBody = new CANNON.Body({ type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(W / 2, 0.7, L / 2)) });
    world.addBody(E.carBody);
    E.pos.set(0, narrow() ? 9 : 7);
    E.heading = 0;
    E.v = 0;
    $$('.end-cars button', section).forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  }

  // credits list doubles as the car picker
  const list = $('.end-cars', section);
  CARS.forEach((c) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = c.id;
    b.textContent = c.name;
    b.addEventListener('click', () => {
      if (!pane.ready) return;
      setCar(c.id);
      window.__lenis?.scrollTo(stageEl, { duration: 1.2 });
    });
    li.append(b);
    list.append(li);
  });
  $('.end-reset', section).addEventListener('click', () => {
    if (!pane.ready) return;
    layoutLetters();
    // drop them in from a little height, one after another
    E.letters.forEach((l, i) => {
      l.body.position.y = 1.2 + i * 0.35;
      l.body.wakeUp();
    });
    clank(0.2, 1.2);
  });

  // ---------------------------------------------------------------- controls
  const KEYS = { ArrowUp: 'go', KeyW: 'go', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake' };
  addEventListener('keydown', (e) => {
    const k = KEYS[e.code];
    if (!k || !pane.visible || e.target.closest?.('input, textarea')) return;
    const r = stageEl.getBoundingClientRect();
    if (r.top > innerHeight * 0.5 || r.bottom < innerHeight * 0.5) return;
    e.preventDefault();
    E.keys[k] = true;
  });
  addEventListener('keyup', (e) => {
    const k = KEYS[e.code];
    if (k) E.keys[k] = false;
  });
  $$('.end-touch button', section).forEach((b) => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      E.keys[k] = true;
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => (E.keys[k] = false));
  });

  pane.onEnter = () => (E.active = true);
  pane.onLeave = () => {
    E.active = false;
    engineStop();
  };

  // ---------------------------------------------------------------- per frame
  const fwd = new THREE.Vector3();
  let idle = 0;
  pane.update = (dt, p, rect, time) => {
    if (!E.car) return;
    const car = byId[E.carId];
    const K = E.keys;
    const any = K.go || K.back || K.left || K.right;
    idle = any ? 0 : idle + dt;
    // a gentle demo run if nobody has touched it for a while
    const auto = !any && idle > 4 && E.down < 8 && !reducedMotion;
    const throttle = K.go ? 1 : K.back ? -0.6 : auto ? 0.55 : 0;
    const steerIn = (K.left ? 1 : 0) - (K.right ? 1 : 0) + (auto ? Math.sin(time * 0.6) * 0.35 : 0);
    const maxV = 14;
    if (K.brake) E.v *= 1 - Math.min(1, dt * 5);
    else if (throttle) E.v += throttle * dt * (Math.sign(throttle) !== Math.sign(E.v) && Math.abs(E.v) > 0.5 ? 18 : 9);
    else E.v *= 1 - Math.min(1, dt * 1.4);
    E.v = clamp(E.v, -6, maxV);
    E.steer = lerp(E.steer, steerIn * 0.55, Math.min(1, dt * 6));
    // bicycle model: turning rate grows with speed and steering angle
    const wheelbase = car.dims.L * 0.62;
    E.heading += (E.v / wheelbase) * Math.tan(E.steer) * dt;
    fwd.set(-Math.sin(E.heading), 0, -Math.cos(E.heading));
    E.pos.x += fwd.x * E.v * dt;
    E.pos.y += fwd.z * E.v * dt;
    // keep it on the pad; wrap round to the start if it leaves
    if (Math.abs(E.pos.x) > 22 || E.pos.y < -15 || E.pos.y > 15) {
      E.pos.set(0, narrow() ? 9 : 7);
      E.heading = 0;
      E.v = 0;
    }
    E.car.mesh.position.set(E.pos.x, 0.05, E.pos.y);
    E.car.mesh.rotation.y = E.heading;
    E.carBody.position.set(E.pos.x, 0.7, E.pos.y);
    E.carBody.quaternion.setFromEuler(0, E.heading, 0);
    E.carBody.velocity.set(fwd.x * E.v, 0, fwd.z * E.v);
    E.carBody.angularVelocity.set(0, (E.v / wheelbase) * Math.tan(E.steer), 0);

    world.step(1 / 60, dt, 3);
    let down = 0;
    for (const l of E.letters) {
      l.mesh.position.copy(l.body.position);
      l.mesh.quaternion.copy(l.body.quaternion);
      const up = new CANNON.Vec3(0, 1, 0);
      l.body.quaternion.vmult(up, up);
      const isDown = up.y < 0.55;
      if (isDown && !l.down) clank(0.25, 0.6 + Math.random() * 0.4);
      l.down = isDown;
      if (isDown) down++;
    }
    if (down !== E.down) {
      E.down = down;
      countEl.textContent = String(down);
      gsap.fromTo(countEl, { scale: 1.6 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.4)' });
    }

    // tyre marks: rear wheels always leave a faint line, hard turns and braking a dark one
    const M = E.marks;
    const slip = Math.abs(E.steer) * Math.abs(E.v) / maxV + (K.brake && Math.abs(E.v) > 2 ? 0.6 : 0);
    if (Math.abs(E.v) > 0.5) {
      const rx = -fwd.z;
      const rz = fwd.x;
      for (const s of [-1, 1]) {
        const wx = E.pos.x - fwd.x * car.dims.L * 0.32 + rx * s * car.dims.W * 0.42;
        const wz = E.pos.y - fwd.z * car.dims.L * 0.32 + rz * s * car.dims.W * 0.42;
        const px = (wx / M.FW + 0.5) * M.W;
        const py = (wz / M.FD + 0.5) * M.H;
        M.g.fillStyle = `rgba(4,4,5,${0.05 + clamp(slip, 0, 1) * 0.35})`;
        M.g.beginPath();
        M.g.arc(px, py, 5, 0, Math.PI * 2);
        M.g.fill();
      }
      M.tex.needsUpdate = true;
      if (slip > 0.45 && Math.random() < 0.06) tyre(0.4, 0.06);
    }
    if (E.active && (any || auto) && !reducedMotion) engineOn()?.setRpm(900 + Math.abs(E.v) * 380);

    // camera: high and behind, leaning a little towards the car
    const n = narrow();
    const h = n ? 30 : 12.5;
    camera.position.set(lerp(camera.position.x, E.pos.x * 0.25, 0.04), h, n ? 17 : 15);
    camera.lookAt(camera.position.x * 0.6, 0, n ? -3.5 : -0.5);
  };
  let wasNarrow = narrow();
  addEventListener('resize', () => {
    if (pane.ready && narrow() !== wasNarrow) layoutLetters();
    wasNarrow = narrow();
  });
}
