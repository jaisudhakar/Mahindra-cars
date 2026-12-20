// The end: MAHINDRA stands in eight tall letters on a wet studio floor. Drive a car (a top-down
// Kling photo) into them with the arrow keys; cannon-es does the falling. The car paints a
// red-and-blue trail on the floor as it goes.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { gsap } from 'gsap';
import { addPane, enqueue, getRenderer, isTouch, reducedMotion, warm, wetFloor } from '../gl/stage.js';
import { shadowTexture } from '../gl/textures.js';
import { carSprite } from '../gl/sprite.js';
import { CARS, byId } from '../data/cars.js';
import { store } from '../store.js';
import { $, $$, clamp, lerp } from '../ui.js';
import { clank, tyre, engineOn, engineStop } from '../audio.js';

// heavy sans letters drawn as shapes on a grid 5 units high
function glyph(ch) {
  const S = new THREE.Shape();
  const hole = () => {
    const h = new THREE.Path();
    S.holes.push(h);
    return h;
  };
  const poly = (p, pts) => {
    p.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) p.lineTo(x, y);
    p.closePath();
  };
  switch (ch) {
    case 'M':
      poly(S, [[0, 0], [0, 5], [1.3, 5], [2.45, 2.3], [3.6, 5], [4.9, 5], [4.9, 0], [3.75, 0], [3.75, 3.05], [2.95, 1.05], [1.95, 1.05], [1.15, 3.05], [1.15, 0]]);
      return { s: S, w: 4.9 };
    case 'A':
      poly(S, [[0, 0], [1.75, 5], [3.15, 5], [4.9, 0], [3.65, 0], [3.25, 1.15], [1.65, 1.15], [1.25, 0]]);
      poly(hole(), [[2.0, 2.15], [2.9, 2.15], [2.45, 3.6]]);
      return { s: S, w: 4.9 };
    case 'H':
      poly(S, [[0, 0], [0, 5], [1.2, 5], [1.2, 3.05], [3.2, 3.05], [3.2, 5], [4.4, 5], [4.4, 0], [3.2, 0], [3.2, 1.95], [1.2, 1.95], [1.2, 0]]);
      return { s: S, w: 4.4 };
    case 'I':
      poly(S, [[0, 0], [0, 5], [1.2, 5], [1.2, 0]]);
      return { s: S, w: 1.2 };
    case 'N':
      poly(S, [[0, 0], [0, 5], [1.2, 5], [3.25, 1.95], [3.25, 5], [4.45, 5], [4.45, 0], [3.25, 0], [1.2, 3.05], [1.2, 0]]);
      return { s: S, w: 4.45 };
    case 'D': {
      S.moveTo(0, 0);
      S.lineTo(0, 5);
      S.lineTo(2.2, 5);
      S.bezierCurveTo(3.8, 5, 4.6, 3.9, 4.6, 2.5);
      S.bezierCurveTo(4.6, 1.1, 3.8, 0, 2.2, 0);
      S.closePath();
      const h = hole();
      h.moveTo(1.2, 1.1);
      h.lineTo(2.1, 1.1);
      h.bezierCurveTo(3.0, 1.1, 3.4, 1.65, 3.4, 2.5);
      h.bezierCurveTo(3.4, 3.35, 3.0, 3.9, 2.1, 3.9);
      h.lineTo(1.2, 3.9);
      h.closePath();
      return { s: S, w: 4.6 };
    }
    case 'R': {
      S.moveTo(0, 0);
      S.lineTo(0, 5);
      S.lineTo(2.5, 5);
      S.bezierCurveTo(3.75, 5, 4.4, 4.3, 4.4, 3.42);
      S.bezierCurveTo(4.4, 2.62, 3.95, 2.1, 3.25, 1.92);
      S.lineTo(4.5, 0);
      S.lineTo(3.15, 0);
      S.lineTo(2.05, 1.78);
      S.lineTo(1.2, 1.78);
      S.lineTo(1.2, 0);
      S.closePath();
      const h = hole();
      h.moveTo(1.2, 2.82);
      h.lineTo(2.4, 2.82);
      h.bezierCurveTo(2.95, 2.82, 3.2, 3.06, 3.2, 3.42);
      h.bezierCurveTo(3.2, 3.78, 2.95, 4.0, 2.4, 4.0);
      h.lineTo(1.2, 4.0);
      h.closePath();
      return { s: S, w: 4.5 };
    }
  }
  return null;
}
const WORD = 'MAHINDRA';
const U = 0.46; // metres per grid unit
const DEPTH = 0.95;
const BEVEL = 0.06;
// the trail and letter stripes: Mahindra red and two blues
const STRIPES = ['#e31837', '#1c3f94', '#3d8bff'];

// bands across the depth of each letter's sides, front edge first
function bandTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9ebee';
  g.fillRect(0, 0, 4, 256);
  const bands = [[0.16, STRIPES[0]], [0.25, STRIPES[1]], [0.34, STRIPES[2]]];
  for (const [y, col] of bands) {
    g.fillStyle = col;
    g.fillRect(0, y * 256, 4, 0.085 * 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// dark ribbed studio wall
function wallTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 16;
  const g = c.getContext('2d');
  for (let x = 0; x < 512; x += 16) {
    const grd = g.createLinearGradient(x, 0, x + 16, 0);
    grd.addColorStop(0, '#0c0e11');
    grd.addColorStop(0.45, '#20242a');
    grd.addColorStop(0.55, '#1a1d22');
    grd.addColorStop(1, '#090a0c');
    g.fillStyle = grd;
    g.fillRect(x, 0, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function initEnd() {
  const section = $('#end');
  const el = $('[data-pane="end"]', section);
  const stageEl = $('.end-view', section);
  const countEl = $('.end-count span', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080a);
  scene.fog = new THREE.Fog(0x07080a, 24, 46);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 120);
  const pane = addPane({ el, section: null, scene, camera, ready: false });
  const renderer = getRenderer();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // shadows are redrawn only when something moves
  renderer.shadowMap.autoUpdate = false;

  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.defaultContactMaterial.friction = 0.4;
  world.defaultContactMaterial.restitution = 0.12;
  const groundBody = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(groundBody);

  const E = { letters: [], car: null, carBody: null, keys: {}, v: 0, steer: 0, heading: 0, pos: new THREE.Vector2(0, 7), prev: null, down: 0, carId: 'xuv3xo', marks: null, active: false };

  // ---------------------------------------------------------------- build
  enqueue(
    'end',
    function* () {
      scene.add(new THREE.HemisphereLight(0xc9d6ee, 0x0a0c10, 0.9));
      const key = new THREE.DirectionalLight(0xffffff, 2.4);
      key.position.set(-9, 14, 9);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 50 });
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.04;
      scene.add(key);
      const fill = new THREE.DirectionalLight(0x9db8ff, 0.8);
      fill.position.set(10, 5, 12);
      scene.add(fill);

      // wet floor, a shadow catcher on it, and the ribbed wall behind
      const FW = 48;
      const FD = 36;
      const floor = wetFloor(80, 60, { size: 2048, strength: 0.42, blur: 0.0009, tile: 18, lineAmt: 0, base: 0x0c0e11, ripple: 0.0002, fadeFar: 46, patchy: 0 });
      floor.position.z = -6;
      scene.add(floor);
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(FW, FD), new THREE.ShadowMaterial({ opacity: 0.5 }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.position.y = 0.004;
      catcher.receiveShadow = true;
      scene.add(catcher);
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(90, 22), new THREE.MeshBasicMaterial({ map: wallTexture() }));
      wall.material.map.repeat.set(18, 1);
      wall.position.set(0, 9, -19);
      scene.add(wall);

      // the trail canvas: bay lines first, then whatever the car paints
      const mc = document.createElement('canvas');
      mc.width = 1536;
      mc.height = 1152;
      const mg = mc.getContext('2d');
      const mt = new THREE.CanvasTexture(mc);
      mt.colorSpace = THREE.SRGBColorSpace;
      mt.anisotropy = 8;
      const marks = new THREE.Mesh(new THREE.PlaneGeometry(FW, FD), new THREE.MeshBasicMaterial({ map: mt, transparent: true, depthWrite: false }));
      marks.rotation.x = -Math.PI / 2;
      marks.position.y = 0.008;
      marks.renderOrder = 1;
      scene.add(marks);
      E.marks = { g: mg, tex: mt, W: mc.width, H: mc.height, FW, FD };
      paintBays();
      yield;

      // the letters
      const side = new THREE.MeshStandardMaterial({ map: bandTexture(), roughness: 0.42, metalness: 0.05 });
      const face = new THREE.MeshStandardMaterial({ color: 0xdfe2e7, roughness: 0.38, metalness: 0.05 });
      for (let i = 0; i < WORD.length; i++) {
        const G = glyph(WORD[i]);
        const geo = new THREE.ExtrudeGeometry(G.s, { depth: DEPTH / U, bevelEnabled: true, bevelThickness: BEVEL / U, bevelSize: BEVEL / U, bevelSegments: 3, curveSegments: 14 });
        geo.scale(U, U, U);
        geo.translate((-G.w * U) / 2, 0, -DEPTH / 2);
        // the sides take the band texture across their depth, front edge at the top of it
        const uv = geo.attributes.uv;
        const pos = geo.attributes.position;
        const g1 = geo.groups[1];
        for (let k = g1.start; k < g1.start + g1.count; k++) {
          const z = pos.getZ(k);
          uv.setXY(k, 0.5, clamp(1 - (z + DEPTH / 2 + BEVEL) / (DEPTH + 2 * BEVEL), 0, 1));
        }
        uv.needsUpdate = true;
        const mesh = new THREE.Mesh(geo, [face, side]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        const w = G.w * U;
        const h = 5 * U;
        const body = new CANNON.Body({ mass: 40 + w * 20, allowSleep: true, sleepSpeedLimit: 0.15, sleepTimeLimit: 0.6 });
        body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, DEPTH / 2 + BEVEL)), new CANNON.Vec3(0, h / 2, 0));
        world.addBody(body);
        E.letters.push({ mesh, body, w, down: false });
        yield;
      }
      layoutLetters();

      setCar(E.carId);
      warm(scene, camera).then(() => {
        pane.ready = true;
        renderer.shadowMap.needsUpdate = true;
      });
    },
    1,
  );

  function narrow() {
    return innerWidth < innerHeight;
  }
  // painted bay lines in front of the word, like a car park
  function paintBays() {
    const M = E.marks;
    M.g.clearRect(0, 0, M.W, M.H);
    const toPx = (x, z) => [(x / M.FW + 0.5) * M.W, (z / M.FD + 0.5) * M.H];
    M.g.strokeStyle = 'rgba(236,238,241,0.75)';
    M.g.lineWidth = 5;
    M.g.lineCap = 'round';
    const z0 = narrow() ? -14.6 : -5.6;
    for (let k = -5; k <= 5; k++) {
      const [ax, az] = toPx(k * 2.6, z0);
      const [bx, bz] = toPx(k * 2.6 + 0.6, z0 + 3.2);
      M.g.beginPath();
      M.g.moveTo(ax, az);
      M.g.lineTo(bx, bz);
      M.g.stroke();
    }
    const [l0, lz] = toPx(-13, z0 + 3.2);
    const [l1] = toPx(13.6, z0 + 3.2);
    M.g.beginPath();
    M.g.moveTo(l0, lz);
    M.g.lineTo(l1, lz);
    M.g.stroke();
    M.tex.needsUpdate = true;
  }
  function layoutLetters() {
    const rows = narrow() ? [WORD.slice(0, 4), WORD.slice(4)] : [WORD];
    let k = 0;
    rows.forEach((row, r) => {
      const ls = E.letters.slice(k, k + row.length);
      const gap = 0.42;
      const total = ls.reduce((s, l) => s + l.w, 0) + gap * (ls.length - 1);
      let x = -total / 2;
      for (const l of ls) {
        l.body.position.set(x + l.w / 2, 0.002, -4 - (rows.length - 1 - r) * 7.5);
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
      scene.remove(E.shadow);
    }
    if (E.carBody) world.removeBody(E.carBody);
    const car = byId[id];
    E.car = carSprite(car, 'top', { follow: true });
    E.car.mesh.position.y = 0.05;
    E.car.mesh.renderOrder = 4;
    scene.add(E.car.mesh);
    E.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(car.dims.W * 1.7, car.dims.L * 1.3),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    E.shadow.geometry.rotateX(-Math.PI / 2);
    E.shadow.renderOrder = 2;
    scene.add(E.shadow);
    const L = car.dims.L;
    const W = car.dims.W;
    E.carBody = new CANNON.Body({ type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(W / 2, 0.7, L / 2)) });
    world.addBody(E.carBody);
    E.pos.set(0, narrow() ? 1.6 : 2);
    E.prev = null;
    E.heading = 0;
    E.v = 0;
    const col = store.paintOf(car).light;
    $$('.end-cars button', section).forEach((b) => {
      b.classList.toggle('on', b.dataset.id === id);
      b.style.setProperty('--on', col);
    });
  }

  // the car list picks what you drive
  const list = $('.end-cars', section);
  CARS.forEach((c) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = c.id;
    b.innerHTML = `<b>${c.name}</b><small>Picture by</small><u>Kling AI</u>`;
    b.addEventListener('click', () => {
      if (!pane.ready) return;
      setCar(c.id);
      window.__lenis?.scrollTo(section, { duration: 1.2 });
    });
    li.append(b);
    list.append(li);
  });
  $('.end-reset', section).addEventListener('click', () => {
    if (!pane.ready) return;
    layoutLetters();
    paintBays();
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
  const look = new THREE.Vector3();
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
    // keep it on the pad; back to the start if it leaves
    if (Math.abs(E.pos.x) > 22 || E.pos.y < -16 || E.pos.y > 15) {
      E.pos.set(0, narrow() ? 1.6 : 2);
      E.prev = null;
      E.heading = 0;
      E.v = 0;
    }
    E.car.mesh.position.set(E.pos.x, 0.05, E.pos.y);
    E.car.mesh.rotation.y = E.heading;
    E.shadow.position.set(E.pos.x + 0.25, 0.012, E.pos.y + 0.2);
    E.shadow.rotation.y = E.heading;
    E.carBody.position.set(E.pos.x, 0.7, E.pos.y);
    E.carBody.quaternion.setFromEuler(0, E.heading, 0);
    E.carBody.velocity.set(fwd.x * E.v, 0, fwd.z * E.v);
    E.carBody.angularVelocity.set(0, (E.v / wheelbase) * Math.tan(E.steer), 0);

    world.step(1 / 60, dt, 3);
    let down = 0;
    let moving = Math.abs(E.v) > 0.01;
    for (const l of E.letters) {
      if (l.body.sleepState !== CANNON.Body.SLEEPING) moving = true;
      l.mesh.position.copy(l.body.position);
      l.mesh.quaternion.copy(l.body.quaternion);
      const up = new CANNON.Vec3(0, 1, 0);
      l.body.quaternion.vmult(up, up);
      const isDown = up.y < 0.55;
      if (isDown && !l.down) clank(0.25, 0.6 + Math.random() * 0.4);
      l.down = isDown;
      if (isDown) down++;
    }
    if (moving) renderer.shadowMap.needsUpdate = true;
    if (down !== E.down) {
      E.down = down;
      countEl.textContent = String(down);
      gsap.fromTo(countEl, { scale: 1.5 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.4)' });
    }

    // the trail: three stripes from the tail, red and blues side by side
    const M = E.marks;
    const tail = new THREE.Vector2(E.pos.x - fwd.x * car.dims.L * 0.45, E.pos.y - fwd.z * car.dims.L * 0.45);
    if (Math.abs(E.v) > 0.6 && E.prev) {
      const rx = -fwd.z;
      const rz = fwd.x;
      const px = (x, z) => [(x / M.FW + 0.5) * M.W, (z / M.FD + 0.5) * M.H];
      M.g.lineCap = 'round';
      M.g.lineWidth = 6;
      STRIPES.forEach((c, k) => {
        const off = (k - 1) * 0.2;
        const [ax, az] = px(E.prev.x + rx * off, E.prev.y + rz * off);
        const [bx, bz] = px(tail.x + rx * off, tail.y + rz * off);
        M.g.strokeStyle = c;
        M.g.globalAlpha = 0.85;
        M.g.beginPath();
        M.g.moveTo(ax, az);
        M.g.lineTo(bx, bz);
        M.g.stroke();
      });
      M.g.globalAlpha = 1;
      M.tex.needsUpdate = true;
      const slip = (Math.abs(E.steer) * Math.abs(E.v)) / maxV;
      if (slip > 0.45 && Math.random() < 0.06) tyre(0.4, 0.06);
    }
    E.prev = tail;
    if (E.active && (any || auto) && !reducedMotion) engineOn()?.setRpm(900 + Math.abs(E.v) * 380);

    // camera: low and in front, drifting a little after the car
    const n = narrow();
    camera.position.set(lerp(camera.position.x, E.pos.x * 0.22, 0.04), n ? 22 : 7.6, n ? 15 : 15);
    look.set(camera.position.x * 0.5, n ? 0 : 0.2, n ? -4.6 : -1.2);
    camera.lookAt(look);
  };
  let wasNarrow = narrow();
  addEventListener('resize', () => {
    if (pane.ready && narrow() !== wasNarrow) {
      layoutLetters();
      paintBays();
    }
    wasNarrow = narrow();
  });
}
