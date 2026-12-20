// "Walk around it": a small photo studio. Four views of the same Kling-generated car,
// a light wall behind it, and the paint chosen here follows the car everywhere else.
import { gsap } from 'gsap';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { paintedCanvas } from '../gl/sprite.js';
import { $, $$, swatches } from '../ui.js';
import { whoosh, tick } from '../audio.js';
import { hasModel } from '../gl/models.js';
import { holdFrames, hasWebGL } from '../gl/stage.js';

const VIEWS = [
  { key: 'tq', label: 'Three quarter', view: 'tq', flip: false },
  { key: 'side', label: 'Side', view: 'side', flip: false },
  { key: 'top', label: 'Top', view: 'top', flip: false },
  { key: 'other', label: 'Other side', view: 'tq', flip: true },
];

let dlg, canvas, wall, refl, big;
let lights = true;
let ci = 0;
let vi = 0;
let mode = 'match';
let lenisRef = null;
// cars with a 3D model use a live 3D view (studio3d.js) in place of the photos
let views = VIEWS;
let s3 = null;
let is3d = false;
let webgl = null;

export function initStudio(lenis) {
  lenisRef = lenis;
  dlg = $('.studio');
  canvas = $('.studio-car', dlg);
  wall = $('.studio-wall', dlg);
  refl = $('.studio-refl', dlg);
  big = $('.studio-big', dlg);
  $('.studio-lights input', dlg).addEventListener('change', (e) => {
    lights = e.target.checked;
    dlg.classList.toggle('lights', lights);
    s3?.setLights(lights);
    tick(0.1);
  });
  buildViews();
  $('.studio-back', dlg).addEventListener('click', close);
  $('.studio-prev', dlg).addEventListener('click', () => setCar((ci + CARS.length - 1) % CARS.length));
  $('.studio-next', dlg).addEventListener('click', () => setCar((ci + 1) % CARS.length));
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  $$('.studio-modes button', dlg).forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.m;
      $$('.studio-modes button', dlg).forEach((x) => x.setAttribute('aria-pressed', x === b));
      paintWall();
      tick(0.1);
    }),
  );

  // drag sideways to walk round it; the wheel zooms
  let down = null;
  let zoom = 1;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, step: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    gsap.set(canvas, { x: dx * 0.15, rotateY: dx * 0.02 });
    const step = Math.trunc(dx / 120);
    if (step !== down.step) {
      setView((vi + (step > down.step ? 1 : -1) + views.length) % views.length, step > down.step ? 1 : -1);
      down.step = step;
    }
  });
  const up = () => {
    down = null;
    gsap.to(canvas, { x: 0, rotateY: 0, duration: 0.8, ease: 'elastic.out(1, 0.5)' });
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.min(1.5, Math.max(0.8, zoom - e.deltaY * 0.001));
      gsap.to(canvas, { scale: zoom, duration: 0.4, ease: 'power3.out' });
    },
    { passive: false },
  );
  canvas.dataset.cursor = 'drag';

  store.on((e) => {
    if (e.type === 'paint' && dlg.open && CARS[ci].id === e.id) {
      s3?.setPaint(store.paintOf(CARS[ci]));
      draw();
      paintWall();
      $('.studio-paint-name', dlg).textContent = store.paintOf(CARS[ci]).name;
    }
  });
}

export function openStudio(i) {
  if (!dlg) return;
  ci = i;
  vi = 0;
  lenisRef?.stop();
  holdFrames(true);
  dlg.showModal();
  setCar(i, true);
  gsap.fromTo(dlg, { clipPath: 'inset(50% 0 50% 0)' }, { clipPath: 'inset(0% 0 0% 0)', duration: 0.8, ease: 'expo.inOut' });
  gsap.fromTo($('.studio-panel', dlg), { xPercent: 30, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: 0.8, delay: 0.3, ease: 'expo.out' });
  whoosh(0.8, 0.25);
}

function close() {
  gsap.to(dlg, {
    clipPath: 'inset(50% 0 50% 0)',
    duration: 0.6,
    ease: 'expo.in',
    onComplete: () => {
      dlg.close();
      s3?.hide();
      holdFrames(false);
      lenisRef?.start();
    },
  });
}

function setCar(i, first = false) {
  ci = i;
  const c = CARS[i];
  $('.studio-name', dlg).innerHTML = `<span>${c.maker} ${c.name}</span><small>${c.variant}</small>`;
  $('.studio-line', dlg).textContent = c.line;
  big.textContent = c.name;
  dlg.classList.toggle('lights', lights);
  $('.studio-paint-name', dlg).textContent = store.paintOf(c).name;
  const sw = $('.studio-paints', dlg);
  sw.dataset.swatchCar = c.id;
  swatches(sw, c);
  const f = c.figures;
  $('.studio-spec', dlg).innerHTML = [
    ['Engine', f.engine],
    ['Power', f.power],
    ['Torque', f.torque],
    ['0 to 100', `${f.zero.toFixed(1)} s`],
    ['Drive', f.drive],
    ['Range', f.range],
    ['Weight', f.weight],
    ['Length', `${Math.round(c.dims.L * 1000).toLocaleString('en-GB')} mm`],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('');
  paintWall();
  if (is3d) leave3d();
  setView(vi, first ? 0 : 1);
  use3d(c);
}

function buildViews() {
  const box = $('.studio-views', dlg);
  box.replaceChildren(
    ...views.map((v, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.textContent = v.label;
      b.setAttribute('aria-selected', i === vi);
      b.addEventListener('click', () => setView(i, 1));
      return b;
    }),
  );
}

// swap the photo for the 3D car once its model has loaded
async function use3d(c) {
  webgl ??= hasWebGL();
  if (!webgl || !(await hasModel(c.id))) return;
  try {
    if (!s3) {
      const m = await import('./studio3d.js');
      s3 ??= m.createStudio3D($('.studio-stage', dlg), $('.studio-back', dlg));
      s3.views = m.VIEWS3D;
    }
    const shown = await s3.show(c, { paint: store.paintOf(c), lights, wall: wallColor() });
    if (!shown || !dlg.open || CARS[ci].id !== c.id) return;
  } catch (err) {
    console.warn('3D car could not be shown; keeping the photo', err);
    return;
  }
  is3d = true;
  views = s3.views;
  vi = 0;
  buildViews();
  s3.setView(views[0], false);
  dlg.classList.add('is3d');
  dlg.dataset.view = views[0].key;
}

function leave3d() {
  is3d = false;
  s3?.hide();
  dlg.classList.remove('is3d');
  views = VIEWS;
  vi = Math.min(vi, views.length - 1);
  buildViews();
}

async function setView(i, dir = 0) {
  vi = i;
  $$('.studio-views button', dlg).forEach((b, k) => b.setAttribute('aria-selected', k === i));
  if (is3d) {
    s3.setView(views[i]);
    dlg.dataset.view = views[i].key;
    if (dir) tick(0.08);
    return;
  }
  if (dir) {
    await gsap.to([canvas, refl], { autoAlpha: 0, xPercent: -8 * dir, duration: 0.18, ease: 'power2.in' });
  }
  await draw();
  canvas.classList.toggle('top', VIEWS[i].view === 'top');
  gsap.fromTo([canvas, refl], { autoAlpha: 0, xPercent: 10 * (dir || 1) }, { autoAlpha: 1, xPercent: 0, duration: 0.6, ease: 'expo.out' });
  gsap.fromTo(big, { yPercent: 8, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.8, ease: 'expo.out' });
  if (dir) tick(0.08);
}

async function draw() {
  const c = CARS[ci];
  const v = VIEWS[vi];
  const w = Math.min(1600, Math.round(innerWidth * devicePixelRatio));
  await paintedCanvas(c.id, v.view, store.get().paint[c.id], w, canvas);
  canvas.style.transform = '';
  canvas.style.scale = v.flip ? '-1 1' : '';
  // a mirror image on the polished floor
  refl.width = canvas.width;
  refl.height = canvas.height;
  const g = refl.getContext('2d');
  g.clearRect(0, 0, refl.width, refl.height);
  if (v.view !== 'top') {
    g.save();
    g.translate(0, refl.height);
    g.scale(1, -1);
    g.drawImage(canvas, 0, 0);
    g.restore();
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, 0, 0, refl.height);
    fade.addColorStop(0, 'rgba(0,0,0,0.42)');
    fade.addColorStop(0.45, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, refl.width, refl.height);
    g.globalCompositeOperation = 'source-over';
  }
  refl.style.scale = v.flip ? '-1 1' : '';
  refl.classList.toggle('top', v.view === 'top');
  dlg.dataset.view = v.flip ? 'other' : v.view;
}

function paintWall() {
  wall.classList.toggle('white', mode === 'white');
  wall.classList.toggle('stripes', mode === 'stripes');
  wall.style.setProperty('--wl', wallColor());
  s3?.setWall(wallColor());
}

function wallColor() {
  return mode === 'white' ? '#f4f6ff' : store.paintOf(CARS[ci]).light;
}
