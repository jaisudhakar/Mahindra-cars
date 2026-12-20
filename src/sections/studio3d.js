// "Walk around it" with a real 3D car: its own small WebGL canvas over the studio's CSS wall
// and floor. Drag to turn it, scroll to zoom; it rolls in on its wheels, mirrors in the floor
// and turns slowly by itself when left alone. Used only for cars that have a model.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap } from 'gsap';
import { loadCar, mirrorOf } from '../gl/car3d.js';

export const VIEWS3D = [
  { key: 'tq', label: 'Three quarter', az: 36, el: 9 },
  { key: 'side', label: 'Side', az: 90, el: 4 },
  { key: 'front', label: 'Front', az: 0, el: 7 },
  { key: 'rear', label: 'Rear', az: 180, el: 9 },
  { key: 'top', label: 'Top', az: 90, el: 82 },
  { key: 'other', label: 'Other side', az: -90, el: 4 },
];

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEG = Math.PI / 180;

export function createStudio3D(host, before) {
  const canvas = document.createElement('canvas');
  canvas.className = 'studio-3d';
  canvas.dataset.cursor = 'drag';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The car in 3D. Drag to turn it.');
  host.insertBefore(canvas, before);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;

  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.035).texture;
  pm.dispose();

  const scene = new THREE.Scene();
  scene.environment = env;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(3, 6, 4);
  scene.add(key);
  const rim = new THREE.PointLight(0xff8a3d, 40, 0, 2);
  scene.add(rim);

  // a soft dark patch under the car
  const sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  const sg = sc.getContext('2d');
  const grad = sg.createRadialGradient(64, 64, 6, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.5)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = grad;
  sg.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, toneMapped: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.003;
  shadow.renderOrder = -1;
  scene.add(shadow);

  // the floor reflection is drawn to its own target and laid over the CSS floor
  const rt = new THREE.WebGLRenderTarget(2, 2, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
      map: rt.texture,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  const quadScene = new THREE.Scene();
  quadScene.add(quad);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
  const st = { az: 36, el: 9, zoom: 1, spin: 0 };
  let car = null;
  let mirror = null;
  let want = null;
  let running = false;
  let raf = 0;
  let idle = 0;
  let lastT = 0;
  let paint = null;
  let lights = true;

  // --- turning it by hand
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, vx: 0, t: performance.now() };
    canvas.setPointerCapture(e.pointerId);
    gsap.killTweensOf(st, 'az,el');
    idle = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const now = performance.now();
    st.az -= dx * 0.4;
    st.el = Math.min(82, Math.max(2, st.el + dy * 0.25));
    drag.vx = (-dx * 0.4) / Math.max(1, now - drag.t);
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.t = now;
  });
  const up = () => {
    if (!drag) return;
    st.spin = reduced ? 0 : Math.max(-0.6, Math.min(0.6, drag.vx)); // degrees per ms
    drag = null;
    idle = 0;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      gsap.to(st, { zoom: Math.min(1.45, Math.max(0.72, st.zoom + e.deltaY * 0.0009)), duration: 0.5, ease: 'power3.out', overwrite: 'auto' });
      idle = 0;
    },
    { passive: false },
  );

  function size() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
      renderer.setSize(w, h, false);
      rt.setSize(Math.round(w * pr), Math.round(h * pr));
    }
    camera.aspect = w / h;
    return true;
  }

  const v = new THREE.Vector3();
  function frameCamera() {
    const { x: L, y: H, z: W } = car.size;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const vf = (camera.fov * DEG) / 2;
    const hf = Math.atan(Math.tan(vf) * camera.aspect);
    // the same distance from every side, so turning it feels like walking round it
    const d = Math.max((L * 0.5) / 0.8 / Math.tan(hf), (H * 0.5) / 0.3 / Math.tan(vf)) * st.zoom + W * 0.5;
    const el = st.el * DEG;
    const az = st.az * DEG;
    const top = THREE.MathUtils.smoothstep(st.el, 30, 80);
    const target = v.set(0, H * 0.42 * (1 - top), 0);
    camera.position.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(d).add(target);
    camera.lookAt(target);
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    // put the wheels' contact with the floor where the CSS floor is
    let ys = -Infinity;
    if (top < 0.5) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const p = new THREE.Vector3((sx * L) / 2.15, 0, (sz * W) / 2.3).project(camera);
        ys = Math.max(ys, ((1 - p.y) / 2) * h);
      }
    } else {
      const p = new THREE.Vector3(0, 0, 0).project(camera);
      ys = ((1 - p.y) / 2) * h;
    }
    const yd = h * THREE.MathUtils.lerp(innerWidth <= 760 ? 0.79 : 0.86, 0.56, top);
    camera.setViewOffset(w, h, 0, ys - yd, w, h);
    camera.updateProjectionMatrix();
    // the coloured wall light sits behind the car, from wherever you look
    rim.position.set(-Math.cos(az) * 3.5, 2.4, -Math.sin(az) * 3.5);
    mirror.strength.value = 0.34 * (1 - top);
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
    lastT = t;
    if (!car || !size()) return;
    idle += dt;
    if (!drag) {
      if (Math.abs(st.spin) > 0.002) {
        st.az += st.spin * dt * 1000;
        st.spin *= Math.pow(0.04, dt);
      } else if (idle > 6 && !reduced && !gsap.isTweening(st)) {
        st.az += dt * 5; // turns by itself when left alone
      }
    }
    frameCamera();
    mirror.root.position.copy(car.root.position);
    for (let i = 0; i < car.wheels.length; i++) mirror.wheels[i].rotation.copy(car.wheels[i].rotation);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    car.root.visible = false;
    shadow.visible = false;
    mirror.root.visible = true;
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(quadScene, quadCam);
    car.root.visible = true;
    shadow.visible = true;
    mirror.root.visible = false;
    renderer.render(scene, camera);
  }

  function start() {
    if (running) return;
    running = true;
    lastT = 0;
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  /** Loads and shows a car. Resolves true once it is on screen, false if another car was asked for meanwhile. */
  async function show(c, opts) {
    want = c.id;
    paint = opts.paint;
    lights = opts.lights;
    const next = await loadCar(c.id);
    if (want !== c.id || !next) return false;
    if (car) {
      scene.remove(car.root, mirror.root);
    }
    car = next;
    mirror = mirrorOf(car);
    mirror.wheels = [];
    mirror.root.traverse((o) => /^wheel_/.test(o.name) && mirror.wheels.push(o));
    car.setPaint(paint);
    car.setLights(lights);
    mirror.root.visible = false;
    scene.add(car.root, mirror.root);
    const { x: L, z: W } = car.size;
    shadow.scale.set(L * 1.18, W * 1.5, 1);
    setWall(opts.wall);
    // it rolls in from the left on turning wheels
    st.zoom = 1;
    idle = 0;
    st.spin = 0;
    if (!reduced) {
      const from = -L * 2.6;
      let last = from;
      car.root.position.x = from;
      gsap.to(car.root.position, {
        x: 0,
        duration: 1.5,
        ease: 'power3.out',
        onUpdate() {
          car.roll(car.root.position.x - last);
          last = car.root.position.x;
        },
      });
    }
    start();
    return true;
  }

  function setView(view, animate = true) {
    let to = view.az;
    // take the short way round
    while (to - st.az > 180) to -= 360;
    while (to - st.az < -180) to += 360;
    st.spin = 0;
    idle = 0;
    gsap.to(st, { az: to, el: view.el, zoom: 1, duration: animate ? 1.1 : 0, ease: 'power3.inOut', overwrite: 'auto' });
  }
  function setWall(hex) {
    rim.color.set(hex || '#ffffff');
  }

  return {
    canvas,
    show,
    setView,
    setWall,
    setPaint: (p) => car?.setPaint(p),
    setLights: (on) => car?.setLights(on),
    start,
    stop,
    hide() {
      want = null;
      stop();
    },
  };
}
