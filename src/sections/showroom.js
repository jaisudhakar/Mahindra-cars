// The showroom: a steel gable hall on a wet forecourt at night. Scroll walks the camera in,
// past seven bays. Each car is a Kling-generated photograph standing in the room as a sprite.
//
// Visitors see it as a film: the walk-through was rendered once, frame by frame, from this very
// scene (tools/film/capture.cjs opens the page with ?capture=showroom), and scrolling plays the
// film. That keeps the heaviest part of the page off the visitor's graphics card. The 3D scene
// below is built only for that capture.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addPane, wetFloor, enqueue, warm, isTouch, reducedMotion, getEnv, getRenderer, holdFrames } from '../gl/stage.js';
import { bandTexture, textTexture, ribTexture, shadowTexture, glowTexture } from '../gl/textures.js';
import { carSprite } from '../gl/sprite.js';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { $, $$, clamp, lerp, smooth, swatches, odometer } from '../ui.js';
import { whoosh, clank, tick } from '../audio.js';
import { openStudio } from './studio.js';

const HALL_W = 16;
const WALL_H = 7;
const RIDGE = 11;
const HALL_LEN = 84;
const STOPS = 10; // outside, door, seven cars, the far wall
const carZ = (i) => -10 - i * 8.5;
const carX = (i) => (i % 2 === 0 ? -4.3 : 4.3);
const BAY_W = 10.4;
const CAPTURE = new URLSearchParams(location.search).get('capture') === 'showroom';
const FILM = !CAPTURE;
const BASE = import.meta.env.BASE_URL;
const bayAt = (z, side) => CARS.some((c, i) => Math.sign(carX(i)) === side && Math.abs(carZ(i) - 0.6 - z) < BAY_W / 2 + 4.4);

export function initShowroom(lenis) {
  const section = $('#showroom');
  const el = $('[data-pane="showroom"]', section);
  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0x050a14, 40, 110);
  scene.environment = getEnv();
  scene.environmentIntensity = 0.25;
  const camera = new THREE.PerspectiveCamera(isTouch ? 58 : 40, 1, 0.1, 260);
  camera.position.set(0, 2.8, 27);

  const pane = FILM ? { visible: true, ready: true } : addPane({ el, section, scene, camera, ready: false });
  const S = { opened: false, opening: null, look: { x: 0, y: 0 }, drag: { x: 0, y: 0 }, active: -1, s: 0, sprites: [], bays: [], hover: null };

  // ---------------------------------------------------------------- build (in small turns)
  const fontReady = document.fonts.load('800 100px "Archivo Variable"').catch(() => {});
  let markReady;
  const ready = new Promise((r) => (markReady = r));
  if (CAPTURE) fontReady.then(() => enqueue(
    'showroom',
    function* () {
      // floor
      const floor = wetFloor(140, 220, { size: 2048, strength: 0.62, blur: 0.0026, tile: 4.2, lineAmt: 0.08, fadeFar: 120, ripple: 0, patchy: 0, base: 0x07080a });
      floor.position.set(0, 0, -50);
      scene.add(floor);
      yield;

      const steel = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.55, metalness: 0.6, map: ribTexture('#2b2724', '#423c36', 24) });
      steel.map.repeat.set(10, 1);
      // lit warm by the frames, like the reference hall
      steel.emissive = new THREE.Color(0x3a2e24);
      steel.emissiveMap = steel.map;
      steel.emissiveIntensity = 0.55;
      const dark = new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.75, metalness: 0.4, emissive: new THREE.Color(0x1f1914) });

      // side walls and roof of the hall
      for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(HALL_LEN, WALL_H), steel);
        w.rotation.y = sx * -Math.PI / 2;
        w.position.set(sx * HALL_W / 2, WALL_H / 2, -HALL_LEN / 2);
        scene.add(w);
        const slope = Math.hypot(HALL_W / 2, RIDGE - WALL_H);
        const r = new THREE.Mesh(new THREE.PlaneGeometry(slope, HALL_LEN), dark);
        r.rotation.order = 'ZYX';
        r.rotation.x = Math.PI / 2;
        r.rotation.z = -sx * Math.atan2(RIDGE - WALL_H, HALL_W / 2);
        r.position.set(sx * HALL_W / 4, (WALL_H + RIDGE) / 2 + 0.02, -HALL_LEN / 2);
        scene.add(r);
      }
      // back wall with the name in light
      const back = new THREE.Mesh(
        new THREE.ShapeGeometry(gableShape(HALL_W / 2, WALL_H, RIDGE)),
        new THREE.MeshBasicMaterial({ map: textTexture('MAHINDRA', { w: 2048, h: 1408, size: 330, color: '#f3f5f7', bg: '#0d0f12', y: 860 }), toneMapped: false }),
      );
      fixShapeUV(back.geometry, HALL_W, RIDGE);
      back.position.z = -HALL_LEN;
      back.material.color.setScalar(1.25);
      scene.add(back);
      yield;

      // nested gable light frames every 4 m, merged into two draw calls
      const cores = [];
      const halos = [];
      const addStrip = (a, b, thick, halo) => {
        const len = a.distanceTo(b);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
        const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
        cores.push(new THREE.BoxGeometry(len, thick, thick).applyMatrix4(m));
        for (const rx of [0, Math.PI / 2]) {
          const h = new THREE.PlaneGeometry(len + halo * 0.3, halo);
          h.rotateX(rx);
          halos.push(h.applyMatrix4(m));
        }
      };
      const frame = (z, inset = 0.3, thick = 0.06, halo = 0.7) => {
        const hw = HALL_W / 2 - inset;
        const p = (x, y) => new THREE.Vector3(x, y, z);
        if (!bayAt(z, -1)) addStrip(p(-hw, 0), p(-hw, WALL_H - inset * 0.5), thick, halo);
        if (!bayAt(z, 1)) addStrip(p(hw, 0), p(hw, WALL_H - inset * 0.5), thick, halo);
        addStrip(p(-hw, WALL_H - inset * 0.5), p(0, RIDGE - inset), thick, halo);
        addStrip(p(hw, WALL_H - inset * 0.5), p(0, RIDGE - inset), thick, halo);
      };
      frame(0.35, 0.05, 0.12, 1.4); // the front outline, brightest
      frame(0.35, 0.65, 0.05, 0.7);
      for (let z = -4; z > -HALL_LEN + 2; z -= 4) frame(z, 0.35);
      // the floor edges and the ridge, running the whole hall
      addStrip(new THREE.Vector3(-HALL_W / 2 + 0.4, 0.02, 0), new THREE.Vector3(-HALL_W / 2 + 0.4, 0.02, -HALL_LEN), 0.04, 0.5);
      addStrip(new THREE.Vector3(HALL_W / 2 - 0.4, 0.02, 0), new THREE.Vector3(HALL_W / 2 - 0.4, 0.02, -HALL_LEN), 0.04, 0.5);
      addStrip(new THREE.Vector3(0, RIDGE - 0.4, 0), new THREE.Vector3(0, RIDGE - 0.4, -HALL_LEN), 0.05, 0.6);
      const coreMesh = new THREE.Mesh(mergeGeometries(cores), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfe8ff).multiplyScalar(2.6), toneMapped: false, fog: false }));
      const haloMesh = new THREE.Mesh(
        mergeGeometries(halos),
        new THREE.MeshBasicMaterial({ color: 0x9fb8ff, map: bandTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      scene.add(coreMesh, haloMesh);
      yield;

      // hanging light panels over the aisle
      const panelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(1.6), toneMapped: false });
      const panelGeo = new THREE.BoxGeometry(5, 0.05, 0.9);
      const panels = new THREE.InstancedMesh(panelGeo, panelMat, 18);
      const wireGeo = [];
      for (let i = 0; i < 18; i++) {
        const z = -6 - i * 4.2;
        const m = new THREE.Matrix4().makeTranslation(0, 7.6, z);
        panels.setMatrixAt(i, m);
        for (const x of [-2.2, 2.2]) wireGeo.push(new THREE.BoxGeometry(0.01, RIDGE - 7.6, 0.01).translate(x, (RIDGE + 7.6) / 2 - 0.3, z));
      }
      scene.add(panels, new THREE.Mesh(mergeGeometries(wireGeo), new THREE.MeshBasicMaterial({ color: 0x30353d })));
      yield;

      // the facade: blades carrying the name, which turn and fold aside when the doors open
      buildFacade(scene, S);
      yield;
      // two glass wings either side, lit warm, with a car in each
      buildWings(scene, S);
      yield;

      // the seven bays
      for (let i = 0; i < CARS.length; i++) {
        S.bays.push(buildBay(scene, i, S));
        yield;
      }
      // all seven lined up on the forecourt, three left of the doors and four to the right
      for (const [k, x, z] of [
        [0, -12.8, 3.0], [1, -9.1, 3.0], [2, -5.4, 3.0],
        [3, 4.6, 3.0], [4, 7.6, 3.0], [5, 10.6, 3.0], [6, 13.6, 3.0],
      ]) {
        const id = CARS[k].id;
        const flip = x > 0;
        const sp = carSprite(id, 'tq', { flip, follow: true });
        sp.mesh.position.set(x, 0, z);
        sp.mesh.scale.setScalar(0.54);
        sp.u.tint.value.setRGB(0.92, 0.95, 1.0);
        sp.home = new THREE.Vector3(x, 0, z);
        sp.forecourt = true;
        scene.add(sp.mesh);
        const sh = contactShadow(sp, x, z);
        sh.scale.setScalar(0.54);
        scene.add(sh);
        S.sprites.push(sp);
        S.forecourt = (S.forecourt || []).concat(sp);
      }
      yield;
      warm(scene, camera).then(() => {
        pane.ready = true;
        markReady();
      });
    },
    10,
  ));

  // ---------------------------------------------------------------- DOM: card, dial, intro
  const card = $('.sr-card', section);
  const dial = $('.sr-dial', section);
  const list = $('.dial-list', dial);
  const needle = $('.dial-needle', dial);
  const intro = $('.sr-intro', section);
  const cta = $('.sr-cta', section);
  const dragHint = $('.sr-drag', section);
  CARS.forEach((c, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `${c.name}<small>${c.maker}</small>`;
    b.addEventListener('click', () => goStop(i + 2));
    li.append(b);
    list.append(li);
  });

  // ---------------------------------------------------------------- scrolling
  // Free scrolling plays the film; when you stop between two cars it settles on the nearer one.
  // The dial, the cards and the "Open" button glide straight to a stop.
  const range = () => {
    const top = section.getBoundingClientRect().top + scrollY;
    return { top, span: Math.max(1, section.offsetHeight - innerHeight) };
  };
  const stopAt = (y) => {
    const { top, span } = range();
    return ((y - top) / span) * (STOPS - 1);
  };
  let gliding = false;
  function goStop(stop, duration) {
    stop = clamp(stop, 0, STOPS - 1);
    const from = stopAt(lenis.animatedScroll);
    const { top, span } = range();
    const d = duration ?? (from < 1 && stop >= 1 ? 2.2 : 0.9 + Math.min(1.2, Math.abs(stop - from) * 0.12));
    gliding = true;
    if (stop >= 1) open(0);
    lenis.scrollTo(top + (stop / (STOPS - 1)) * span, {
      duration: d,
      easing: (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
      onComplete: () => (gliding = false),
    });
  }
  if (!reducedMotion && !CAPTURE) {
    let settle = 0;
    let touching = false;
    // any new push from the visitor takes over from a glide that is still running
    const takeOver = () => (gliding = false);
    addEventListener('wheel', takeOver, { passive: true });
    addEventListener('keydown', takeOver);
    addEventListener('touchstart', () => {
      touching = true;
      takeOver();
    }, { passive: true });
    addEventListener('touchend', () => {
      touching = false;
      clearTimeout(settle);
      settle = setTimeout(check, 260);
    }, { passive: true });
    // settle the way you were going: a small push forward is enough to reach the next car
    let dir = 1;
    const check = () => {
      if (touching || document.querySelector('dialog[open]')) return;
      if (lenis.isScrolling) {
        // still moving: look again in a moment
        clearTimeout(settle);
        settle = setTimeout(check, 120);
        return;
      }
      const s = stopAt(lenis.animatedScroll);
      if (s <= 0.02 || s >= STOPS - 1 - 0.02) return;
      const base = Math.floor(s);
      const f = s - base;
      if (f < 0.015 || f > 0.985) return;
      const to = dir > 0 ? (f > 0.08 ? base + 1 : base) : f < 0.92 ? base : base + 1;
      goStop(to, 0.5 + Math.abs(s - to) * 0.5);
    };
    lenis.on('scroll', (l) => {
      if (!gliding && l.direction) dir = l.direction;
      clearTimeout(settle);
      settle = setTimeout(check, 160);
    });
  }

  let shownCar = -1;
  function showCard(i) {
    if (i === shownCar) return;
    shownCar = i;
    if (i < 0) {
      gsap.to(card, { autoAlpha: 0, x: 30, duration: 0.4, ease: 'power2.in' });
      return;
    }
    const c = CARS[i];
    const paint = store.paintOf(c);
    $('.sr-num .i', card).textContent = String(i + 1).padStart(2, '0');
    $('.sr-maker', card).textContent = c.maker;
    $('.sr-name', card).textContent = c.name;
    $('.sr-variant', card).textContent = c.variant;
    $('.sr-line', card).textContent = c.line;
    card.style.setProperty('--paint', paint.light);
    const f = c.figures;
    $('.sr-figs', card).innerHTML = [
      [`${f.zero.toFixed(1)} s`, '0 to 100'],
      f.range !== '—' ? [f.range, 'Range'] : [f.power, 'Power'],
      [f.torque, 'Torque'],
    ]
      .map(([v, k]) => `<div><dd>${v}</dd><dt>${k}</dt></div>`)
      .join('');
    const sw = $('.sr-paints', card);
    sw.dataset.swatchCar = c.id;
    swatches(sw, c);
    odometer($('.odo', card), String(c.hp).padStart(4, '0'));
    gsap.fromTo(card, { autoAlpha: 0, x: 40 }, { autoAlpha: 1, x: 0, duration: 0.7, ease: 'expo.out' });
    gsap.fromTo($$('.sr-ps, .sr-maker, .sr-name, .sr-variant, .sr-line, .sr-figs, .sr-walk', card), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out', delay: 0.05 });
    tick(0.1);
  }
  $('.sr-walk', card).addEventListener('click', () => shownCar >= 0 && openStudio(shownCar));
  store.on((e) => {
    if (e.type === 'paint' && shownCar >= 0 && CARS[shownCar].id === e.id) card.style.setProperty('--paint', store.paintOf(CARS[shownCar]).light);
  });

  // ---------------------------------------------------------------- open the doors
  function open(fromX = 0) {
    if (S.opened || !S.blades) return;
    S.opened = true;
    S.opening?.kill();
    const tl = gsap.timeline();
    S.opening = tl;
    whoosh(1.4, 0.35);
    // the cars outside pull away first
    for (const sp of S.forecourt || []) {
      const dir = sp.mesh.position.x < 0 ? -1 : 1;
      tl.to(sp.mesh.position, { x: sp.home.x + dir * 9, z: sp.home.z + 6, duration: 1.6, ease: 'power2.in' }, 0);
      tl.to(sp.u.opacity, { value: 0, duration: 0.6, ease: 'none' }, 1.0);
    }
    // blades turn in a wave from where you clicked, then fold aside like a curtain
    S.blades.forEach((b) => {
      const d = Math.abs(b.userData.x - fromX) * 0.035;
      const side = b.userData.x < 0 ? -1 : 1;
      tl.to(b.rotation, { y: side * 1.45, duration: 0.7, ease: 'power3.inOut' }, 0.15 + d);
      tl.to(b.position, { x: side * (HALL_W / 2 - 0.25 - b.userData.rank * 0.16), duration: 1.25, ease: 'expo.inOut' }, 0.75 + d * 0.6);
    });
    tl.add(() => (S.backing.visible = false), 0.15);
    tl.add(() => clank(0.25, 0.8), 0.3);
    tl.to(S.doorLight.material, { opacity: 1, duration: 0.9, ease: 'power2.out' }, 0.5);
    tl.to(S.doorLight.material, { opacity: 0.0, duration: 1.4, ease: 'power2.inOut' }, 2.2);
  }
  function close() {
    if (!S.opened) return;
    S.opened = false;
    S.opening?.kill();
    const tl = gsap.timeline();
    S.opening = tl;
    for (const sp of S.forecourt || []) {
      tl.to(sp.mesh.position, { x: sp.home.x, z: sp.home.z, duration: 1.2, ease: 'power3.out' }, 0);
      tl.to(sp.u.opacity, { value: 1, duration: 0.5 }, 0);
    }
    S.blades.forEach((b) => {
      tl.to(b.position, { x: b.userData.x, duration: 0.9, ease: 'expo.inOut' }, 0);
      tl.to(b.rotation, { y: 0, duration: 0.6, ease: 'power3.out' }, 0.6 + Math.abs(b.userData.x) * 0.02);
    });
    tl.add(() => (S.backing.visible = true));
  }
  $('.sr-open', section).addEventListener('click', () => goStop(1));
  if (isTouch) {
    const hint = $('.hint', section);
    if (hint) hint.textContent = 'Swipe or tap the building to walk in';
  }

  // ---------------------------------------------------------------- drag to look, hover, click
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  el.parentElement.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a, .sr-card')) return;
    down = { x: e.clientX, y: e.clientY, lx: S.drag.x, ly: S.drag.y, moved: 0 };
  });
  addEventListener('pointermove', (e) => {
    if (down) {
      const dx = (e.clientX - down.x) / innerWidth;
      const dy = (e.clientY - down.y) / innerHeight;
      down.moved = Math.max(down.moved, Math.abs(dx) + Math.abs(dy));
      S.drag.x = clamp(down.lx + dx * 1.6, -0.9, 0.9);
      S.drag.y = clamp(down.ly + dy * 0.8, -0.35, 0.35);
    }
    if (!pane.visible) return;
    S.look.x = (e.clientX / innerWidth - 0.5) * 2;
    S.look.y = (e.clientY / innerHeight - 0.5) * 2;
    ndc.set(S.look.x, -S.look.y);
  });
  addEventListener('pointerup', (e) => {
    if (!down) return;
    const click = down.moved < 0.01;
    down = null;
    if (FILM) {
      if (click && S.s < 0.6 && e.target.closest?.('#showroom') && !e.target.closest('button, a, .sr-card, .sr-dial')) goStop(1);
      return;
    }
    if (click && pane.visible && S.hover) {
      const i = CARS.indexOf(S.hover.car);
      if (S.s < 1.2) goStop(1);
      else if (shownCar === i) openStudio(i);
      else goStop(i + 2);
    }
  });

  // ---------------------------------------------------------------- the camera path
  const pose = (stop) => {
    if (stop <= 0) {
      // straight on, far enough back that the doors, both wings and the row of cars all fit
      const narrow = innerWidth < innerHeight;
      return narrow ? { p: new THREE.Vector3(0, 2.6, 40), t: new THREE.Vector3(0, 3.6, 0) } : { p: new THREE.Vector3(0, 2.7, 27), t: new THREE.Vector3(0, 3.5, 0) };
    }
    if (stop === 1) return { p: new THREE.Vector3(0, 2.6, 7.5), t: new THREE.Vector3(0, 3.0, -24) };
    if (stop >= STOPS - 1) return { p: new THREE.Vector3(0, 2.2, -64), t: new THREE.Vector3(0, 4.2, -HALL_LEN) };
    const i = stop - 2;
    const x = carX(i);
    const z = carZ(i);
    const narrow = innerWidth < innerHeight;
    const side = Math.sign(x);
    // face the bay's light wall almost square on: the wall fills the left of the screen and the
    // figures sit on the dark wall to its right. Screen-right is +z on the right wall, -z on the left.
    const wallX = side * (HALL_W / 2 - 0.25);
    if (narrow) return { p: new THREE.Vector3(-side * 6.6, 2.0, z - 0.6 + side * 1.9), t: new THREE.Vector3(wallX, 1.6, z - 0.6 + side * 1.9) };
    return { p: new THREE.Vector3(-side * 6.6, 2.3, z - 0.6 + side * 3.2), t: new THREE.Vector3(wallX, 2.6, z - 0.6 + side * 4.1) };
  };
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const lookCur = { x: 0, y: 0 };

  pane.update = (dt, p, rect, time) => {
    const s = p * (STOPS - 1);
    S.s = s;
    hud(s);
    const i0 = Math.floor(s);
    const f = s - i0;
    const e = smooth(f);
    const a = pose(i0);
    const b = pose(Math.min(STOPS - 1, i0 + 1));
    P.lerpVectors(a.p, b.p, e);
    T.lerpVectors(a.t, b.t, e);

    // look round: mouse drift plus a drag offset that springs back slowly
    if (!down) {
      S.drag.x *= 1 - Math.min(1, dt * 0.6);
      S.drag.y *= 1 - Math.min(1, dt * 0.6);
    }
    lookCur.x = lerp(lookCur.x, (isTouch ? 0 : S.look.x * 0.12) + S.drag.x, Math.min(1, dt * 4));
    lookCur.y = lerp(lookCur.y, (isTouch ? 0 : S.look.y * 0.06) + S.drag.y, Math.min(1, dt * 4));
    tmp.subVectors(T, P);
    const yaw = -lookCur.x * 0.9;
    tmp.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    tmp.y -= lookCur.y * tmp.length() * 0.6;
    camera.position.copy(P);
    if (!reducedMotion) camera.position.y += Math.sin(time * 0.7) * 0.015;
    camera.lookAt(tmp.add(P));

    // doors open themselves once you start walking in; shut again at the very top
    if (CAPTURE) {
      captureDoors(s);
    } else {
      if (s > 0.18) open(0);
      else if (s < 0.015 && S.opened && !S.opening?.isActive()) close();
    }

    // bays: light walls open with a little hysteresis, cars glow when in front
    for (const bay of S.bays) {
      const d = Math.abs(s - (bay.i + 2));
      const atDoor = s > 0.5 && s < 1.45;
      const want = atDoor || (bay.open ? d < 0.62 : d < 0.38);
      if (CAPTURE) {
        captureBay(bay, atDoor ? 1 : 1 - THREE.MathUtils.smoothstep(d, 0.38, 0.62));
      } else if (want !== bay.open) {
        bay.open = want;
        const nb = bay.blades.length;
        bay.blades.forEach((bl, k) => {
          const back = nb - 1 - k;
          gsap.to(bl.rotation, { y: want ? 1.4 : 0, duration: want ? 0.7 : 0.5, delay: want ? back * 0.025 : 0.45 + k * 0.02, ease: 'power3.inOut', overwrite: true });
          gsap.to(bl.position, { x: want ? BAY_W / 2 - 0.1 - back * 0.11 : bl.userData.x, duration: want ? 1.1 : 0.8, delay: want ? 0.35 + back * 0.02 : 0, ease: 'expo.inOut', overwrite: true });
        });
        gsap.to(bay.wall.material.uniforms.power, { value: want ? 1 : 0.18, duration: 0.9, ease: 'power2.out', overwrite: true });
        if (want) clank(0.12, 1.3);
      }
      bay.sprite.u.glow.value = lerp(bay.sprite.u.glow.value, S.hover === bay.sprite ? 0.18 : 0, Math.min(1, dt * 8));
      // a car from another bay that ends up right in front of the lens fades out of the way
      const mp = bay.sprite.mesh.position;
      const near = Math.hypot(camera.position.x - mp.x, camera.position.z - mp.z);
      const fade = bay.i === S.active ? 1 : clamp((near - 5.5) / 2.5, 0, 1);
      bay.sprite.u.opacity.value = lerp(bay.sprite.u.opacity.value, fade, Math.min(1, dt * 6));
      bay.sprite.mesh.visible = bay.sprite.u.opacity.value > 0.02;
      if (bay.sprite.shadow) bay.sprite.shadow.material.opacity = 0.85 * bay.sprite.u.opacity.value;
      bay.wall.material.uniforms.time.value = time;
    }

    // sprites turn to face us (only round the vertical)
    for (const sp of S.sprites) {
      const m = sp.mesh;
      const ang = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z);
      m.rotation.y = ang;
      if (sp.shadow) sp.shadow.rotation.z = ang;
    }

    // hover
    S.hover = null;
    if (!isTouch && !down && !CAPTURE) {
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(
        S.bays.map((b) => b.sprite.mesh).concat((S.forecourt || []).map((sp) => sp.mesh)),
        false,
      );
      if (hits.length) S.hover = S.sprites.find((sp) => sp.mesh === hits[0].object) || null;
      el.parentElement.style.cursor = S.hover ? 'pointer' : '';
    }
  };

  // ---------------------------------------------------------------- the page over the hall
  function hud(s) {
    // which car is in front of us
    const near = Math.round(s);
    const active = near >= 2 && near <= 8 && Math.abs(s - near) < 0.42 ? near - 2 : -1;
    if (active !== S.active) {
      S.active = active;
      if (active >= 0) whoosh(0.6, 0.12);
    }
    showCard(active);

    // intro text and HUD
    const introA = 1 - clamp(s / 0.35, 0, 1);
    intro.style.opacity = introA;
    intro.style.transform = `translateY(${(1 - introA) * -40}px)`;
    intro.style.visibility = introA <= 0.01 ? 'hidden' : 'visible';
    cta.style.opacity = introA;
    cta.style.visibility = intro.style.visibility;
    const dialA = clamp((s - 1.4) * 3, 0, 1) * clamp((8.6 - s) * 3, 0, 1);
    dial.style.opacity = dialA;
    dial.style.visibility = dialA > 0.01 ? 'visible' : 'hidden';
    needle.style.left = `${4 + (clamp(s - 2, 0, 6) + 0.5) * (92 / 7)}%`;
    $$('button', list).forEach((btn, k) => btn.classList.toggle('on', k === active));
    dragHint.style.opacity = FILM ? 0 : s > 0.6 && s < 1.4 ? 1 - Math.abs(s - 1) * 2.5 : 0;
  }

  if (FILM) filmDriver();
  if (CAPTURE) captureHooks();
  return { pane, goStop, ready };

  // ---------------------------------------------------------------- the film (what visitors see)
  function filmDriver() {
    const narrow = innerWidth < innerHeight;
    const name = narrow ? 'showroom_portrait' : 'showroom_wide';
    const box = el.parentElement;
    const video = document.createElement('video');
    video.className = 'sr-film';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.setAttribute('aria-hidden', 'true');
    video.poster = `${BASE}video/${name}.webp`;
    box.insertBefore(video, el);
    const poster = new Image();
    poster.src = video.poster;
    // the page may open as soon as the first picture is there
    poster.decode().then(markReady, markReady);
    video.src = `${BASE}video/${name}.mp4`;
    video.addEventListener('loadeddata', () => {
      // iOS only paints a frame once the video has played
      video.play().then(() => video.pause(), () => {});
    }, { once: true });

    let cur = 0;
    let seeking = false;
    video.addEventListener('seeked', () => (seeking = false));
    const look = { x: 0, y: 0, cx: 0, cy: 0 };
    if (!isTouch && !reducedMotion) {
      addEventListener('pointermove', (e) => {
        look.x = e.clientX / innerWidth - 0.5;
        look.y = e.clientY / innerHeight - 0.5;
      });
    }
    gsap.ticker.add(() => {
      const r = section.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const p = clamp(-r.top / Math.max(1, r.height - innerHeight), 0, 1);
      const s = p * (STOPS - 1);
      S.s = s;
      hud(s);
      const dur = video.duration;
      if (dur && video.readyState >= 2) {
        const want = (s / (STOPS - 1)) * (dur - 0.04);
        cur += (want - cur) * (reducedMotion ? 1 : 0.35);
        if (Math.abs(cur - want) < 0.004) cur = want;
        if (!seeking && Math.abs(video.currentTime - cur) > 0.012) {
          seeking = true;
          video.currentTime = cur;
        }
      }
      // a slight drift with the mouse, so the still frames feel alive
      look.cx += (look.x - look.cx) * 0.06;
      look.cy += (look.y - look.cy) * 0.06;
      video.style.transform = `scale(1.04) translate(${(-look.cx * 1.6).toFixed(3)}%, ${(-look.cy * 1.0).toFixed(3)}%)`;
    });
  }

  // ---------------------------------------------------------------- making the film
  // The same pose for the same scroll position, every time: doors and bays follow the
  // scroll instead of a clock, and nothing moves with the mouse.
  function captureDoors(s) {
    if (!S.blades) return;
    if (!S.opening) {
      open(0);
      S.opening.pause();
    }
    const k = clamp((s - 0.12) / 0.8, 0, 1);
    S.opening.seek(k * S.opening.duration(), true);
    S.backing.visible = k * S.opening.duration() < 0.15;
    // in a film you can stop on any frame, so the flash of light through the doors stays soft
    S.doorLight.material.opacity *= 0.3;
  }
  function captureBay(bay, a) {
    const nb = bay.blades.length;
    bay.blades.forEach((bl, k) => {
      const back = nb - 1 - k;
      const r = smooth(clamp(a * 1.5 - back * 0.03, 0, 1));
      const m = smooth(clamp(a * 1.5 - 0.35 - back * 0.02, 0, 1));
      bl.rotation.y = 1.4 * r;
      bl.position.x = lerp(bl.userData.x, BAY_W / 2 - 0.1 - back * 0.11, m);
    });
    bay.wall.material.uniforms.power.value = 0.18 + 0.82 * a;
  }
  function captureHooks() {
    holdFrames(true);
    /** Draws the hall at stop s (0 = outside, 9 = the far wall) at w x h and returns a JPEG data URL. */
    window.__srFrame = (s, w, h) => {
      const r = getRenderer();
      r.setPixelRatio(1);
      r.setSize(w, h, false);
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      S.look.x = S.look.y = S.drag.x = S.drag.y = 0;
      pane.update(1, s / (STOPS - 1), { width: w, height: h }, 0);
      r.render(scene, camera);
      return r.domElement.toDataURL('image/jpeg', 0.95);
    };
    window.__srReady = ready;
  }
}

// ------------------------------------------------------------------ pieces
function gableShape(hw, wall, ridge) {
  const sh = new THREE.Shape();
  sh.moveTo(-hw, 0);
  sh.lineTo(hw, 0);
  sh.lineTo(hw, wall);
  sh.lineTo(0, ridge);
  sh.lineTo(-hw, wall);
  sh.closePath();
  return sh;
}
function fixShapeUV(geo, w, h) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h);
  uv.needsUpdate = true;
}

// night sky: deep blue at the top, almost black at the horizon (drawn behind everything)
function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#04070d');
  grd.addColorStop(0.25, '#0a1a2e');
  grd.addColorStop(0.52, '#0b1b30');
  grd.addColorStop(0.62, '#060b14');
  grd.addColorStop(1, '#030508');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function facadeTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1408;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, c.height);
  bg.addColorStop(0, '#1d2128');
  bg.addColorStop(1, '#0e1013');
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  // a grid of glass tiles, lit a little from behind
  for (let x = 0; x < c.width; x += 64) {
    g.fillStyle = 'rgba(255,255,255,0.035)';
    g.fillRect(x, 0, 2, c.height);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(x + 2, 0, 2, c.height);
  }
  for (let y = 0; y < c.height; y += 88) {
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(0, y, c.width, 2);
  }
  // the name, big and white, glowing a little into the tiles
  g.fillStyle = '#f6f7f9';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 400px "Archivo Variable", Archivo, sans-serif';
  if ('fontStretch' in g) g.fontStretch = 'expanded';
  if ('letterSpacing' in g) g.letterSpacing = '6px';
  const w = g.measureText('MAHINDRA').width;
  if (w > c.width * 0.8) g.font = `800 ${Math.floor((400 * c.width * 0.8) / w)}px "Archivo Variable", Archivo, sans-serif`;
  g.shadowColor = 'rgba(255,255,255,0.55)';
  g.shadowBlur = 40;
  g.fillText('MAHINDRA', c.width / 2, c.height * 0.585);
  g.shadowBlur = 0;
  // the small blue sign under it
  const sw = 150;
  const sh = 84;
  g.fillStyle = '#1c69d4';
  g.fillRect(c.width / 2 - sw / 2 + 10, c.height * 0.585 + 150, sw, sh);
  g.fillStyle = '#fff';
  g.font = '700 44px "Archivo Variable", Archivo, sans-serif';
  if ('fontStretch' in g) g.fontStretch = 'normal';
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.fillText('Open', c.width / 2 + 10, c.height * 0.585 + 150 + sh / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function buildFacade(scene, S) {
  const tex = facadeTexture();
  const front = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0.75, 0.78, 0.85), roughness: 0.45, metalness: 0.6 });
  const body = new THREE.MeshStandardMaterial({ color: 0x0e1013, roughness: 0.5, metalness: 0.8 });
  const n = 32;
  const bw = HALL_W / n;
  S.blades = [];
  const half = n / 2;
  for (let k = 0; k < n; k++) {
    const x0 = -HALL_W / 2 + k * bw;
    const xc = x0 + bw / 2;
    const top = WALL_H + (RIDGE - WALL_H) * (1 - Math.abs(xc) / (HALL_W / 2)) - 0.08;
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.94, top, 0.12), body);
    box.position.y = top / 2;
    const face = new THREE.PlaneGeometry(bw * 0.94, top);
    const uv = face.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x0 + bw * 0.03 + uv.getX(i) * bw * 0.94 + HALL_W / 2) / HALL_W, (uv.getY(i) * top) / RIDGE);
    }
    const fm = new THREE.Mesh(face, front);
    fm.position.set(0, top / 2, 0.1);
    g.add(box, fm);
    g.position.set(xc, 0, 0.2);
    g.userData = { x: xc, rank: xc < 0 ? k : n - 1 - k };
    scene.add(g);
    S.blades.push(g);
  }
  // a dark backing behind the blades while the doors are shut, so no light leaks through the gaps
  const backing = new THREE.Mesh(new THREE.ShapeGeometry(gableShape(HALL_W / 2, WALL_H, RIDGE)), new THREE.MeshBasicMaterial({ color: 0x07080a }));
  backing.position.z = 0.08;
  scene.add(backing);
  S.backing = backing;
  // light that pours out when the doors open
  const glow = new THREE.Mesh(
    new THREE.ShapeGeometry(gableShape(HALL_W / 2 - 0.1, WALL_H, RIDGE - 0.2)),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.65, 1.8), transparent: true, opacity: 0, toneMapped: false, depthWrite: false }),
  );
  glow.position.z = -0.4;
  scene.add(glow);
  S.doorLight = glow;
  // a pool of light on the wet ground in front
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 14),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x7f9cff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.02, 4);
  scene.add(pool);
}

// long low wings either side of the doors: pale panels lit from above, a line of light along the roof
function buildWings(scene) {
  const panelTex = (() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#d9dde3');
    grd.addColorStop(0.18, '#a9afb8');
    grd.addColorStop(0.7, '#5d636c');
    grd.addColorStop(1, '#2a2e34');
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 256);
    // thin seams every metre, a dark post every three
    for (let x = 0; x <= 1024; x += 32) {
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x, 0, 2, 256);
    }
    for (let x = 0; x <= 1024; x += 96) {
      g.fillStyle = 'rgba(12,14,17,0.85)';
      g.fillRect(x - 3, 10, 6, 246);
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, 22, 1024, 3);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  })();
  const H = 3.7;
  const LEN = 40;
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.45, 2.6), toneMapped: false });
  const halo = new THREE.MeshBasicMaterial({ color: 0xbcd0ff, map: bandTexture(), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sx of [-1, 1]) {
    const cx = sx * (HALL_W / 2 + LEN / 2);
    const tex = panelTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(LEN / 32 * 3, 1);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(LEN, H), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.62, 0.64, 0.68) }));
    wall.position.set(cx, H / 2, -0.6);
    scene.add(wall);
    // the roof edge: a bright tube with a soft halo
    const tube = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.09, 0.09), light);
    tube.position.set(cx, H + 0.05, -0.5);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 1.1), halo);
    glow.position.set(cx, H + 0.05, -0.45);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.03, 0.03), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.35, 1.45), toneMapped: false }));
    lower.position.set(cx, H - 0.32, -0.5);
    scene.add(tube, glow, lower);
  }
}

function contactShadow(sp, x, z) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(sp.car.dims.L * 1.15, sp.car.dims.L * 0.7),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }),
  );
  m.material.blending = THREE.CustomBlending;
  m.material.blendSrc = THREE.ZeroFactor;
  m.material.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.015, z - 0.3);
  m.renderOrder = 1;
  sp.shadow = m;
  return m;
}

const wallVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const wallFrag = /* glsl */ `
  uniform vec3 color; uniform float power; uniform float time; uniform sampler2D name; uniform float stripes;
  varying vec2 vUv;
  void main(){
    // a lit panel wall: brightest low down where the light sits, a faint grid of tiles,
    // and the car's name in white across the top
    vec2 c = vUv - vec2(0.45, 0.18);
    float r = length(c * vec2(0.8, 1.1));
    float glow = 0.62 + 0.55 * exp(-r * r * 3.0);
    float sweep = 0.5 + 0.5 * sin(vUv.x * 5.0 - time * 0.5);
    vec3 col = color * glow * (0.93 + 0.07 * sweep);
    vec2 tile = fract(vUv * vec2(5.2, 3.5));
    float seam = max(step(tile.x, 0.012), step(tile.y, 0.018));
    col *= 1.0 - seam * 0.18;
    float s = step(0.5, fract(vUv.x * 18.0));
    col *= mix(1.0, s * 1.4 + 0.1, stripes);
    col *= power * 1.25;
    float n = texture2D(name, vUv).a;
    col = mix(col, vec3(0.96, 0.95, 0.93) * (0.25 + 0.85 * power), n);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function buildBay(scene, i, S) {
  const car = CARS[i];
  const x = carX(i);
  const z = carZ(i);
  const side = Math.sign(x);
  const g = new THREE.Group();
  g.position.set(side * (HALL_W / 2 - 0.25), 0, z - 0.6);
  g.rotation.y = -side * Math.PI / 2;
  scene.add(g);

  const nameTex = textTexture(car.name, { w: 2048, h: 1380, size: 520, color: '#fff', align: 'left', x: 150, y: 330, stretch: 112 });
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(BAY_W, WALL_H),
    new THREE.ShaderMaterial({
      vertexShader: wallVert,
      fragmentShader: wallFrag,
      uniforms: { color: { value: new THREE.Color(store.paintOf(car).light) }, power: { value: 0.18 }, time: { value: 0 }, name: { value: nameTex }, stripes: { value: 0 } },
    }),
  );
  wall.position.y = WALL_H / 2;
  g.add(wall);
  // louvre blades in front of the wall
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.4, metalness: 0.85 });
  const blades = [];
  const n = 18;
  const bw = BAY_W / n;
  for (let k = 0; k < n; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.96, WALL_H, 0.06), bladeMat);
    b.position.set(-BAY_W / 2 + bw * (k + 0.5), WALL_H / 2, 0.25);
    b.userData.x = b.position.x;
    g.add(b);
    blades.push(b);
  }
  // upright light strips at both edges of the bay
  for (const ex of [-BAY_W / 2 - 0.12, BAY_W / 2 + 0.12]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, WALL_H, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.4, 2.4), toneMapped: false }));
    strip.position.set(ex, WALL_H / 2, 0.35);
    g.add(strip);
  }
  // a plinth line of light on the floor in front of the bay
  const line = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.02, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(store.paintOf(car).light).multiplyScalar(2), toneMapped: false }));
  line.position.set(0, 0.01, 5.2);
  g.add(line);

  const sp = carSprite(car, 'tq', { flip: side > 0 });
  const cz = z - 0.6 + side * 1.9;
  sp.mesh.position.set(x, 0, cz);
  scene.add(sp.mesh);
  scene.add(contactShadow(sp, x, cz));
  S.sprites.push(sp);

  const bay = { i, car, wall, blades, sprite: sp, open: false, line };
  store.on((e) => {
    if (e.type !== 'paint' || e.id !== car.id) return;
    const c = new THREE.Color(store.paintOf(car).light);
    gsap.to(wall.material.uniforms.color.value, { r: c.r, g: c.g, b: c.b, duration: 0.8, ease: 'power2.out' });
    line.material.color.copy(c).multiplyScalar(2);
  });
  return bay;
}
