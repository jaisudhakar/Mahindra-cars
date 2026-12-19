// The wind tunnel. A side photograph of the car, lit by a light front that sweeps nose to tail,
// with smoke lines bent by the car's own roof line (traced from the photo's silhouette).
import * as THREE from 'three';
import { gsap } from 'gsap';
import { addPane, enqueue, isTouch, reducedMotion } from '../gl/stage.js';
import { glowTexture, textTexture } from '../gl/textures.js';
import { carSprite, info } from '../gl/sprite.js';
import { byId } from '../data/cars.js';
import { $, $$, clamp, lerp, smooth } from '../ui.js';
import { whoosh } from '../audio.js';

const IDS = ['be6', 'xev9e', 'xuv700', 'tharroxx'];
const X0 = -10;
const X1 = 10;
const STEP = 0.06;
const NX = Math.round((X1 - X0) / STEP) + 1;
const LINES = isTouch ? 16 : 24;

const lineVert = /* glsl */ `
  attribute float along;
  attribute float lane;
  varying float vAlong;
  varying float vLane;
  void main() {
    vAlong = along;
    vLane = lane;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const lineFrag = /* glsl */ `
  uniform float time;
  uniform float front;
  uniform float opacity;
  varying float vAlong;
  varying float vLane;
  void main() {
    float puff = 0.55 + 0.45 * sin(vAlong * 3.2 - time * 7.0 + vLane * 1.7);
    float fade = smoothstep(${X0.toFixed(1)}, ${(X0 + 3).toFixed(1)}, vAlong) * (1.0 - smoothstep(${(X1 - 3).toFixed(1)}, ${X1.toFixed(1)}, vAlong));
    float head = 1.0 - smoothstep(front - 0.6, front, vAlong);
    float a = puff * fade * head * opacity;
    gl_FragColor = vec4(vec3(0.82, 0.9, 1.0) * a, a);
  }`;

export function initTunnel() {
  const section = $('#tunnel');
  const el = $('[data-pane="tunnel"]', section);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  const camera = new THREE.PerspectiveCamera(isTouch ? 52 : 34, 1, 0.1, 100);
  camera.position.set(0, 1.25, 13);
  const pane = addPane({ el, section, scene, camera, ready: false });

  const T = { cars: {}, idx: -1, front: X0, pressure: 0, plume: null, mouse: new THREE.Vector2(9, 9), time: 0 };
  const big = $('.tn-big', section);
  const label = $('.tn-label', section);
  const note = $('.tn-note', section);
  const tabs = $('.tn-tabs', section);
  const xbox = $('.tn-x input', section);

  IDS.forEach((id, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.textContent = byId[id].name;
    b.addEventListener('click', () => {
      const top = scrollY + section.getBoundingClientRect().top;
      const span = section.offsetHeight - innerHeight;
      window.__lenis.scrollTo(top + ((i + 0.5) / IDS.length) * span, { duration: 1.4 });
    });
    tabs.append(b);
  });
  xbox.addEventListener('change', () => gsap.to(T, { pressure: xbox.checked ? 1 : 0, duration: 0.8, ease: 'power2.inOut' }));

  enqueue(
    'tunnel',
    function* () {
      // floor with a measuring grid, and a back wall that falls off into dark
      const grid = new THREE.GridHelper(40, 80, 0x1c2836, 0x111820);
      grid.position.y = 0.001;
      scene.add(grid);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshBasicMaterial({ color: 0x07090c }));
      floor.rotation.x = -Math.PI / 2;
      scene.add(floor);
      const wall = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 14),
        new THREE.ShaderMaterial({
          uniforms: {},
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `varying vec2 vUv; void main(){ float d = length((vUv - vec2(0.5,0.18)) * vec2(1.0, 2.2)); vec3 c = mix(vec3(0.05,0.07,0.11), vec3(0.012,0.015,0.02), smoothstep(0.0, 0.7, d)); gl_FragColor = vec4(c, 1.0); }`,
        }),
      );
      wall.position.set(0, 7, -6);
      scene.add(wall);
      // the ring lights of the tunnel
      // a soft pool of light under the car
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 5),
        new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x6f8fd0, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.01, 0.2);
      scene.add(pool);
      yield;

      for (const id of IDS) {
        const sp = carSprite(id, 'side', { follow: true });
        sp.mesh.visible = false;
        sp.u.reveal.value = 0;
        scene.add(sp.mesh);
        // the silhouette's top edge in metres, along x
        const prof = info(id, 'side').profile;
        const hx = new Float32Array(NX);
        for (let k = 0; k < NX; k++) {
          const x = X0 + k * STEP;
          const u = (x + sp.w / 2) / sp.w;
          if (u >= 0 && u <= 1) {
            const f = u * (prof.length - 1);
            const a = Math.floor(f);
            const b = Math.min(prof.length - 1, a + 1);
            hx[k] = lerp(prof[a], prof[b], f - a) * sp.h;
          }
        }
        // air starts to climb before the nose and leaves a long, slowly falling wake
        const H = new Float32Array(NX);
        for (let k = 0; k < NX; k++) {
          let m = 0;
          for (let j = 0; j < 30 && k + j < NX; j++) m = Math.max(m, hx[k + j] * Math.exp(-j * STEP * 2.4));
          let w = 0;
          for (let j = 0; j < 90 && k - j >= 0; j++) w = Math.max(w, hx[k - j] * Math.exp(-j * STEP * 0.55) * 0.85);
          H[k] = Math.max(m, w);
        }
        T.cars[id] = { sp, H, hx };
        yield;
      }

      // smoke lines
      const n = LINES * NX;
      const pos = new Float32Array(n * 3);
      const along = new Float32Array(n);
      const lane = new Float32Array(n);
      const idx = [];
      for (let l = 0; l < LINES; l++)
        for (let k = 0; k < NX; k++) {
          const v = l * NX + k;
          along[v] = X0 + k * STEP;
          lane[v] = l;
          if (k < NX - 1) idx.push(v, v + 1);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
      geo.setAttribute('lane', new THREE.BufferAttribute(lane, 1));
      geo.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        vertexShader: lineVert,
        fragmentShader: lineFrag,
        uniforms: { time: { value: 0 }, front: { value: X0 }, opacity: { value: 0.85 } },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.frustumCulled = false;
      lines.renderOrder = 3;
      scene.add(lines);
      T.lines = { geo, pos, mat };
      yield;

      // a plume of smoke from the cursor
      const PN = 260;
      const ppos = new Float32Array(PN * 3).fill(999);
      const plife = new Float32Array(PN);
      const pgeo = new THREE.BufferGeometry();
      pgeo.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
      const pmat = new THREE.PointsMaterial({ map: glowTexture(), size: 0.55, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xbfd4ff });
      const pts = new THREE.Points(pgeo, pmat);
      pts.frustumCulled = false;
      scene.add(pts);
      T.plume = { ppos, plife, pgeo, next: 0, vel: new Float32Array(PN * 2) };
      pane.ready = true;
    },
    5,
  );

  // cursor plume: emit where the pointer meets the plane of the car
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hit = new THREE.Vector3();
  let emit = false;
  el.parentElement.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    T.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    emit = true;
  });
  el.parentElement.addEventListener('pointerleave', () => (emit = false));

  function setCar(i) {
    if (i === T.idx) return;
    const prev = T.cars[IDS[T.idx]];
    T.idx = i;
    const id = IDS[i];
    const car = byId[id];
    const cur = T.cars[id];
    if (prev) prev.sp.mesh.visible = false;
    cur.sp.mesh.visible = true;
    cur.sp.u.reveal.value = 0;
    T.front = X0;
    $$('button', tabs).forEach((b, k) => b.setAttribute('aria-selected', k === i));
    // the big figure counts up behind the car
    const v = $('.v', big);
    const target = parseFloat(car.tunnel.value.replace(/,/g, ''));
    const decimals = (car.tunnel.value.split('.')[1] || '').length;
    const o = { n: 0 };
    gsap.to(o, {
      n: target,
      duration: 1.4,
      ease: 'expo.out',
      onUpdate: () => (v.textContent = decimals ? o.n.toFixed(decimals) : Math.round(o.n).toLocaleString('en-GB')),
    });
    $('.u', big).textContent = car.tunnel.unit;
    label.textContent = car.tunnel.label;
    note.textContent = car.tunnel.note;
    gsap.fromTo([label, note], { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.06, ease: 'expo.out' });
    whoosh(1.2, 0.18);
  }

  let local = 0;
  pane.update = (dt, p, rect, time) => {
    T.time = time;
    const seg = clamp(p, 0, 0.9999) * IDS.length;
    const i = Math.floor(seg);
    local = seg - i;
    setCar(i);
    const cur = T.cars[IDS[i]];
    // light front sweeps nose to tail over the first part of each car's stretch
    const rv = reducedMotion ? 1 : smooth(clamp((local - 0.04) / 0.4, 0, 1));
    cur.sp.u.reveal.value = rv >= 0.999 ? 2 : rv;
    cur.sp.u.pressure.value = T.pressure;
    // smoke arrives from the left a moment after the light
    T.front = Math.min(X1 + 1, T.front + dt * 9);
    const L = T.lines;
    L.mat.uniforms.time.value = reducedMotion ? 0 : time;
    L.mat.uniforms.front.value = T.front;
    L.mat.uniforms.opacity.value = 0.75 * (1 - T.pressure * 0.5);
    const pos = L.pos;
    const H = cur.H;
    const D = 1.0;
    for (let l = 0; l < LINES; l++) {
      const y0 = 0.08 + (l / (LINES - 1)) * 3.2;
      const zl = (l % 3) * 0.35 - 0.35;
      const lift = Math.exp(-y0 / D);
      for (let k = 0; k < NX; k++) {
        const x = X0 + k * STEP;
        const tail = cur.sp.w / 2;
        const wake = x > tail - 0.4 ? clamp((x - tail + 0.4) / 4, 0, 1) : 0;
        const wob = wake * (Math.sin(x * 2.3 - time * 5 + l) * 0.08 + Math.sin(x * 5.1 - time * 9 + l * 2.1) * 0.035) * (1 - y0 / 4);
        const y = y0 + H[k] * lift + wob;
        const v = (l * NX + k) * 3;
        pos[v] = x;
        pos[v + 1] = y;
        pos[v + 2] = zl + 0.9;
      }
    }
    L.geo.attributes.position.needsUpdate = true;

    // camera drifts a touch with the pointer
    const mx = isTouch ? 0 : T.mouse.x;
    const narrow = rect.width < rect.height;
    camera.position.x = lerp(camera.position.x, mx * 0.6, 0.05);
    camera.position.z = narrow ? 17 : 12.5;
    camera.position.y = narrow ? 2.2 : 1.6;
    camera.lookAt(0, narrow ? 1.8 : 1.15, 0);

    // plume
    const P = T.plume;
    if (emit && !isTouch) {
      ray.setFromCamera(T.mouse, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        for (let k = 0; k < 3; k++) {
          const j = P.next;
          P.next = (P.next + 1) % P.plife.length;
          P.ppos[j * 3] = hit.x + (Math.random() - 0.5) * 0.1;
          P.ppos[j * 3 + 1] = hit.y + (Math.random() - 0.5) * 0.1;
          P.ppos[j * 3 + 2] = 1.0;
          P.plife[j] = 1;
          P.vel[j * 2] = 2.5 + Math.random() * 1.5;
          P.vel[j * 2 + 1] = (Math.random() - 0.5) * 0.4;
        }
      }
    }
    for (let j = 0; j < P.plife.length; j++) {
      if (P.plife[j] <= 0) continue;
      P.plife[j] -= dt * 0.7;
      const x = P.ppos[j * 3];
      const k = clamp(Math.round((x - X0) / STEP), 0, NX - 1);
      const climb = (H[Math.min(NX - 1, k + 2)] - H[k]) / (2 * STEP);
      P.ppos[j * 3] += P.vel[j * 2] * dt;
      P.ppos[j * 3 + 1] += (P.vel[j * 2 + 1] + climb * P.vel[j * 2] * 0.6) * dt;
      if (P.ppos[j * 3 + 1] < cur.hx[k] + 0.05) P.ppos[j * 3 + 1] = cur.hx[k] + 0.05;
      if (P.plife[j] <= 0) P.ppos[j * 3 + 1] = 999;
    }
    P.pgeo.attributes.position.needsUpdate = true;
  };
}
