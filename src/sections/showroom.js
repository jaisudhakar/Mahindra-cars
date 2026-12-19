// The showroom: a steel gable hall on a wet forecourt at night. Scroll walks the camera in,
// past seven bays. Each car is a Kling-generated photograph standing in the room as a sprite.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addPane, wetFloor, enqueue, warm, isTouch, reducedMotion, getEnv } from '../gl/stage.js';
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
const carX = (i) => (i % 2 === 0 ? -3.4 : 3.4);

export function initShowroom(lenis) {
  const section = $('#showroom');
  const el = $('[data-pane="showroom"]', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  scene.fog = new THREE.Fog(0x05070a, 30, 95);
  scene.environment = getEnv();
  scene.environmentIntensity = 0.25;
  const camera = new THREE.PerspectiveCamera(isTouch ? 58 : 42, 1, 0.1, 220);
  camera.position.set(0, 1.6, 22);

  const pane = addPane({ el, section, scene, camera, ready: false });
  const S = { opened: false, opening: null, look: { x: 0, y: 0 }, drag: { x: 0, y: 0 }, active: -1, s: 0, sprites: [], bays: [], hover: null };

  // ---------------------------------------------------------------- build (in small turns)
  const fontReady = document.fonts.load('800 100px "Archivo Variable"').catch(() => {});
  fontReady.then(() => enqueue(
    'showroom',
    function* () {
      // floor
      const floor = wetFloor(140, 220, { strength: 0.62, blur: 0.0045, tile: 2.4, lineAmt: 0.25, fadeFar: 110 });
      floor.position.set(0, 0, -50);
      scene.add(floor);
      yield;

      const steel = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.55, metalness: 0.7, map: ribTexture('#1a1d22', '#2b3038', 24) });
      steel.map.repeat.set(10, 1);
      const dark = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.8, metalness: 0.4 });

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
        addStrip(p(-hw, 0), p(-hw, WALL_H - inset * 0.5), thick, halo);
        addStrip(p(hw, 0), p(hw, WALL_H - inset * 0.5), thick, halo);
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
      // a pair on the forecourt, parked in the rain
      for (const [id, x, z, flip] of [
        ['thar', -5.6, 8.5, false],
        ['xev9e', 5.8, 9.5, true],
      ]) {
        const sp = carSprite(id, 'tq', { flip, follow: true });
        sp.mesh.position.set(x, 0, z);
        sp.u.tint.value.setRGB(0.86, 0.9, 1.0);
        sp.home = new THREE.Vector3(x, 0, z);
        sp.forecourt = true;
        scene.add(sp.mesh);
        scene.add(contactShadow(sp, x, z));
        S.sprites.push(sp);
        S.forecourt = (S.forecourt || []).concat(sp);
      }
      buildRain(scene, S);
      yield;
      warm(scene, camera);
      pane.ready = true;
    },
    10,
  ));

  // ---------------------------------------------------------------- DOM: card, dial, intro
  const card = $('.sr-card', section);
  const dial = $('.sr-dial', section);
  const list = $('.dial-list', dial);
  const needle = $('.dial-needle', dial);
  const intro = $('.sr-intro', section);
  const dragHint = $('.sr-drag', section);
  CARS.forEach((c, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.name;
    b.addEventListener('click', () => goStop(i + 2));
    li.append(b);
    list.append(li);
  });

  function goStop(stop) {
    const r = section.getBoundingClientRect();
    const top = scrollY + r.top;
    const span = section.offsetHeight - innerHeight;
    lenis.scrollTo(top + (stop / (STOPS - 1)) * span, { duration: 1.8, easing: (x) => 1 - Math.pow(1 - x, 3) });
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
    $('.sr-name', card).textContent = c.name;
    $('.sr-variant', card).textContent = c.variant;
    $('.sr-line', card).textContent = c.line;
    card.style.setProperty('--paint', paint.light);
    const f = c.figures;
    $('.sr-figs', card).innerHTML = [
      ['Torque', f.torque],
      ['0 to 100', `${f.zero.toFixed(1)} s`],
      ['Drive', f.drive],
      [f.range !== '—' ? 'Range' : 'Engine', f.range !== '—' ? f.range : f.engine],
    ]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
      .join('');
    const sw = $('.sr-paints', card);
    sw.dataset.swatchCar = c.id;
    swatches(sw, c);
    odometer($('.odo', card), c.hp);
    gsap.fromTo(card, { autoAlpha: 0, x: 40 }, { autoAlpha: 1, x: 0, duration: 0.7, ease: 'expo.out' });
    gsap.fromTo($$('.sr-name, .sr-variant, .sr-ps, .sr-figs, .sr-line, .sr-paints, .sr-walk', card), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out', delay: 0.05 });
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
  }
  $('.sr-open', section).addEventListener('click', (e) => {
    open(0);
    setTimeout(() => goStop(1), 600);
  });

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
    if (click && pane.visible && S.hover) {
      const i = CARS.indexOf(S.hover.car);
      if (S.s < 1.2) {
        open(0);
        setTimeout(() => goStop(1), 600);
      } else if (shownCar === i) openStudio(i);
      else goStop(i + 2);
    }
  });

  // ---------------------------------------------------------------- the camera path
  const pose = (stop) => {
    if (stop <= 0) return { p: new THREE.Vector3(0, 1.7, 23), t: new THREE.Vector3(0, 4.2, 0) };
    if (stop === 1) return { p: new THREE.Vector3(0, 1.75, 2.5), t: new THREE.Vector3(0, 2.6, -14) };
    if (stop >= STOPS - 1) return { p: new THREE.Vector3(0, 2.2, -64), t: new THREE.Vector3(0, 4.2, -HALL_LEN) };
    const i = stop - 2;
    const x = carX(i);
    const z = carZ(i);
    const narrow = innerWidth < innerHeight;
    const side = Math.sign(x);
    // the car sits left of centre, so the card on the right never covers it; phones centre it
    if (narrow) return { p: new THREE.Vector3(x * 0.15, 1.9, z + 8.2), t: new THREE.Vector3(x * 0.92, 0.45, z - 0.4) };
    return { p: new THREE.Vector3(-side * 1.2, 1.5, z + 7.0), t: new THREE.Vector3(x + 2.0, 1.0, z - 0.4) };
  };
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const lookCur = { x: 0, y: 0 };

  pane.update = (dt, p, rect, time) => {
    const s = p * (STOPS - 1);
    S.s = s;
    const i0 = Math.floor(s);
    const f = s - i0;
    const e = smooth(clamp((f - 0.12) / 0.76, 0, 1));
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
    if (s > 0.18) open(0);
    else if (s < 0.015 && S.opened && !S.opening?.isActive()) close();

    // which car is in front of us
    const near = Math.round(s);
    const active = near >= 2 && near <= 8 && Math.abs(s - near) < 0.42 ? near - 2 : -1;
    if (active !== S.active) {
      S.active = active;
      if (active >= 0) whoosh(0.6, 0.12);
    }
    showCard(active);

    // bays: light walls open with a little hysteresis, cars glow when in front
    for (const bay of S.bays) {
      const d = Math.abs(s - (bay.i + 2));
      const want = bay.open ? d < 0.62 : d < 0.38;
      if (want !== bay.open) {
        bay.open = want;
        bay.blades.forEach((bl, k) =>
          gsap.to(bl.rotation, { y: want ? 1.32 : 0, duration: want ? 0.9 : 0.6, delay: (want ? k : bay.blades.length - k) * 0.03, ease: want ? 'power3.out' : 'power2.inOut', overwrite: true }),
        );
        gsap.to(bay.wall.material.uniforms.power, { value: want ? 1 : 0.18, duration: 0.9, ease: 'power2.out', overwrite: true });
        if (want) clank(0.12, 1.3);
      }
      bay.sprite.u.glow.value = lerp(bay.sprite.u.glow.value, S.hover === bay.sprite ? 0.18 : 0, Math.min(1, dt * 8));
      bay.wall.material.uniforms.time.value = time;
    }

    // sprites turn to face us (only round the vertical)
    for (const sp of S.sprites) {
      const m = sp.mesh;
      const ang = Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z);
      m.rotation.y = ang;
      if (sp.shadow) sp.shadow.rotation.z = ang;
    }

    // intro text and HUD
    const introA = 1 - clamp(s / 0.35, 0, 1);
    intro.style.opacity = introA;
    intro.style.transform = `translateY(${(1 - introA) * -40}px)`;
    intro.style.visibility = introA <= 0.01 ? 'hidden' : 'visible';
    const dialA = clamp((s - 1.4) * 3, 0, 1) * clamp((8.6 - s) * 3, 0, 1);
    dial.style.opacity = dialA;
    dial.style.visibility = dialA > 0.01 ? 'visible' : 'hidden';
    needle.style.left = `${clamp((s - 2) / 6, 0, 1) * 100}%`;
    $$('button', list).forEach((btn, k) => btn.classList.toggle('on', k === active));
    dragHint.style.opacity = s > 0.6 && s < 1.4 ? 1 - Math.abs(s - 1) * 2.5 : 0;

    // rain only outside
    if (S.rain) updateRain(S.rain, dt, camera, clamp(1 - (s - 0.35) * 2.2, 0, 1));

    // hover
    S.hover = null;
    if (!isTouch && !down) {
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(
        S.bays.map((b) => b.sprite.mesh).concat((S.forecourt || []).map((sp) => sp.mesh)),
        false,
      );
      if (hits.length) S.hover = S.sprites.find((sp) => sp.mesh === hits[0].object) || null;
      el.parentElement.style.cursor = S.hover ? 'pointer' : '';
    }
  };

  return { pane, goStop };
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

function facadeTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1408;
  const g = c.getContext('2d');
  g.fillStyle = '#121418';
  g.fillRect(0, 0, c.width, c.height);
  // brushed steel grain
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`;
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 1, 30 + Math.random() * 120);
  }
  g.fillStyle = '#f3f5f7';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 300px "Archivo Variable", Archivo, sans-serif';
  if ('fontStretch' in g) g.fontStretch = 'ultra-expanded';
  if ('letterSpacing' in g) g.letterSpacing = '20px';
  let w = g.measureText('MAHINDRA').width;
  if (w > c.width * 0.58) g.font = `800 ${Math.floor((300 * c.width * 0.58) / w)}px "Archivo Variable", Archivo, sans-serif`;
  g.fillText('MAHINDRA', c.width / 2, c.height * 0.45);
  g.font = '700 46px "Archivo Variable", Archivo, sans-serif';
  if ('letterSpacing' in g) g.letterSpacing = '18px';
  g.fillStyle = 'rgba(243,245,247,0.55)';
  g.fillText('SHOWROOM · OPEN ALL NIGHT', c.width / 2, c.height * 0.56);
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
    fm.position.set(0, top / 2, 0.061);
    g.add(box, fm);
    g.position.set(xc, 0, 0.2);
    g.userData = { x: xc, rank: xc < 0 ? k : n - 1 - k };
    scene.add(g);
    S.blades.push(g);
  }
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

function buildWings(scene, S) {
  const glassTex = (() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#ffe7c2');
    grd.addColorStop(0.55, '#ffcf94');
    grd.addColorStop(1, '#6b4a2c');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = 'rgba(10,10,12,0.9)';
    for (let x = 0; x <= 512; x += 64) g.fillRect(x - 3, 0, 6, 256);
    g.fillRect(0, 0, 512, 8);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.5, metalness: 0.8 });
  for (const sx of [-1, 1]) {
    const cx = sx * (HALL_W / 2 + 4.6);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.4), new THREE.MeshBasicMaterial({ map: glassTex, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) }));
    back.position.set(cx, 2.2, -4.5);
    scene.add(back);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.3, 6), frameMat);
    roof.position.set(cx, 4.55, -1.8);
    scene.add(roof);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 1.2), toneMapped: false }));
    strip.position.set(cx, 4.38, 1.15);
    scene.add(strip);
    for (const px of [-4.6, 4.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.4, 0.16), frameMat);
      post.position.set(cx + px, 2.2, 1.1);
      scene.add(post);
    }
    const id = sx < 0 ? 'be6' : 'scorpion';
    const sp = carSprite(id, 'tq', { flip: sx > 0, follow: true });
    sp.mesh.position.set(cx + sx * -0.3, 0, -2.2);
    sp.u.tint.value.setRGB(1.0, 0.95, 0.88);
    scene.add(sp.mesh);
    scene.add(contactShadow(sp, cx + sx * -0.3, -2.2));
    S.sprites.push(sp);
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
    vec2 c = vUv - vec2(0.5, 0.42);
    float r = length(c * vec2(0.9, 1.25));
    float glow = exp(-r * r * 4.0) * 1.6 + 0.25;
    float sweep = 0.5 + 0.5 * sin(vUv.x * 6.0 - time * 0.6);
    vec3 col = color * glow * (0.85 + 0.15 * sweep);
    float s = step(0.5, fract(vUv.x * 18.0));
    col *= mix(1.0, s * 1.4 + 0.1, stripes);
    float n = texture2D(name, vUv).a;
    col = mix(col, col * 0.06, n * 0.92);
    gl_FragColor = vec4(col * power * 1.8, 1.0);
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

  const nameTex = textTexture(car.name.toUpperCase(), { w: 2048, h: 1024, size: 330, color: '#fff', y: 300 });
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 6.2),
    new THREE.ShaderMaterial({
      vertexShader: wallVert,
      fragmentShader: wallFrag,
      uniforms: { color: { value: new THREE.Color(store.paintOf(car).light) }, power: { value: 0.18 }, time: { value: 0 }, name: { value: nameTex }, stripes: { value: 0 } },
    }),
  );
  wall.position.y = 3.1;
  g.add(wall);
  // louvre blades in front of the wall
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x14171b, roughness: 0.4, metalness: 0.85 });
  const blades = [];
  const n = 14;
  const bw = 7.6 / n;
  for (let k = 0; k < n; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.96, 6.2, 0.06), bladeMat);
    b.position.set(-3.8 + bw * (k + 0.5), 3.1, 0.25);
    g.add(b);
    blades.push(b);
  }
  // a plinth line of light on the floor in front of the bay
  const line = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.02, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(store.paintOf(car).light).multiplyScalar(2), toneMapped: false }));
  line.position.set(0, 0.01, 5.2);
  g.add(line);

  const sp = carSprite(car, 'tq', { flip: side > 0 });
  sp.mesh.position.set(x, 0, z);
  scene.add(sp.mesh);
  scene.add(contactShadow(sp, x, z));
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

function buildRain(scene, S) {
  const n = isTouch ? 900 : 2200;
  const pos = new Float32Array(n * 6);
  const vel = new Float32Array(n);
  const box = { x: 40, y: 22, z: 40 };
  for (let i = 0; i < n; i++) {
    const x = (Math.random() - 0.5) * box.x;
    const y = Math.random() * box.y;
    const z = Math.random() * box.z - 6;
    pos.set([x, y, z, x - 0.03, y + 0.45, z], i * 6);
    vel[i] = 14 + Math.random() * 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0x9fb2d6, transparent: true, opacity: 0.35, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  scene.add(lines);
  S.rain = { lines, pos, vel, n, box };
}
function updateRain(R, dt, cam, amount) {
  R.lines.visible = amount > 0.01;
  if (!R.lines.visible) return;
  R.lines.material.opacity = 0.35 * amount;
  const p = R.pos;
  for (let i = 0; i < R.n; i++) {
    const o = i * 6;
    const dy = R.vel[i] * dt;
    p[o + 1] -= dy;
    p[o + 4] -= dy;
    p[o] -= dy * 0.06;
    p[o + 3] -= dy * 0.06;
    if (p[o + 1] < 0) {
      const x = cam.position.x + (Math.random() - 0.5) * R.box.x;
      const z = cam.position.z - Math.random() * R.box.z + 6;
      const y = R.box.y * (0.6 + Math.random() * 0.4);
      p[o] = x;
      p[o + 1] = y;
      p[o + 2] = z;
      p[o + 3] = x - 0.03;
      p[o + 4] = y + 0.45;
      p[o + 5] = z;
    }
  }
  R.lines.geometry.attributes.position.needsUpdate = true;
}
