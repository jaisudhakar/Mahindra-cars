// 0 to 100 on a pale road seen from just above, the seven SUVs coming at you. Each car pulls along
// one curve that reaches 100 km/h at its own time, then keeps creeping on. Where a car hits 100,
// a band in its colour is painted on its lane with the time. The camera rides ahead of the pack.
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { paintedCanvas } from '../gl/sprite.js';
import { $, $$, clamp, lerp } from '../ui.js';
import { reducedMotion } from '../gl/stage.js';
import { beep, tyre, whoosh } from '../audio.js';

const KMH = 1 / 3.6;
// distance (m) after t seconds for a car that reaches 100 at T: v = 100·(1-(1-t/T)²), then +6 km/h per second
function dist(t, T) {
  const v100 = 100 * KMH;
  if (t <= T) return v100 * (t - (T / 3) * (1 - Math.pow(1 - t / T, 3)));
  const dT = v100 * (T - T / 3);
  const k = t - T;
  return dT + v100 * k + 0.5 * 6 * KMH * k * k;
}
function speed(t, T) {
  if (t <= T) return 100 * (1 - Math.pow(1 - t / T, 2));
  return 100 + 6 * (t - T);
}
const LANE = 4.4;
const EYE = 7.4; // camera height, m
const BG = [236, 238, 241];
const ORD = ['First', '2nd', '3rd', '4th', '5th', '6th', '7th'];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export function initRace() {
  const sec = $('#race');
  const wrap = $('.race-stage', sec);
  const cv = $('.race-canvas', sec);
  const g = cv.getContext('2d');
  const lamps = $$('.race-lamps i', sec);
  const lampBox = $('.race-lamps', sec);
  const clock = $('.race-clock', sec);
  const board = $('.race-board', sec);
  const again = $('.race-again', sec);
  const order = [...CARS];
  const slow = Math.max(...CARS.map((c) => c.figures.zero));
  const END = slow + 0.8;
  const place = {};
  [...order].sort((a, b) => a.figures.zero - b.figures.zero).forEach((c, i) => (place[c.id] = i));

  // cars seen from the front three-quarter, in their chosen paint; right-hand lanes are mirrored
  const pics = {};
  const loadPic = (c) => {
    const k = `${c.id}:${store.get().paint[c.id]}`;
    if (pics[c.id]?.k === k) return;
    const canvas = document.createElement('canvas');
    pics[c.id] = { k, canvas, ready: false };
    paintedCanvas(c.id, 'tq', store.get().paint[c.id], 520, canvas).then(() => (pics[c.id].ready = true));
  };
  CARS.forEach(loadPic);
  store.on((e) => {
    if (e.type !== 'paint') return;
    loadPic(CARS.find((c) => c.id === e.id));
    buildBoard();
  });

  // the results row along the bottom: a bar, the number, the place, the name
  const cells = [];
  function buildBoard() {
    board.innerHTML = '';
    cells.length = 0;
    order.forEach((c) => {
      const li = document.createElement('li');
      li.style.setProperty('--c', store.paintOf(c).color);
      li.innerHTML = `<i class="rb-bar"><b></b></i><div class="v"><span class="n tab">0</span><small>km/h</small><em class="pl"></em></div><p class="nm"><b>${c.name}</b> ${c.maker}</p>`;
      board.append(li);
      cells.push({ li, fill: $('.rb-bar b', li), n: $('.n', li), unit: $('small', li), pl: $('.pl', li), last: '' });
    });
    updateBoard();
  }

  let W = 0;
  let H = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = cv.getBoundingClientRect();
    W = r.width;
    H = r.height;
    cv.width = W * dpr;
    cv.height = H * dpr;
    draw();
  };
  addEventListener('resize', resize);

  const R = { state: 'idle', t: 0, t0: 0, lamp: 0, camZ: 12 };

  function start() {
    R.state = 'lamps';
    R.t = 0;
    R.lamp = 0;
    R.camZ = 12;
    again.classList.remove('show');
    lampBox.classList.remove('off');
    lamps.forEach((l) => l.classList.remove('on'));
    clock.innerHTML = '0.0<small>s</small>';
    updateBoard();
    const step = () => {
      if (R.lamp < 5) {
        lamps[R.lamp].classList.add('on');
        beep(440, 0.16, 0.18);
        R.lamp++;
        setTimeout(step, 520);
      } else {
        setTimeout(() => {
          lamps.forEach((l) => l.classList.remove('on'));
          setTimeout(() => lampBox.classList.add('off'), 700);
          beep(880, 0.4, 0.25);
          tyre(0.9, 0.2);
          whoosh(1.6, 0.2);
          R.state = 'run';
          R.t0 = performance.now();
        }, 300 + Math.random() * 500);
      }
    };
    setTimeout(step, 300);
    loop();
  }
  function finish() {
    R.state = 'done';
    again.classList.add('show');
    updateBoard();
  }
  again.addEventListener('click', start);

  function updateBoard() {
    const t = R.t;
    order.forEach((c, i) => {
      const cell = cells[i];
      if (!cell) return;
      const T = c.figures.zero;
      const hit = t >= T;
      const key = hit ? `t${T}` : `v${Math.floor(speed(t, T))}`;
      if (key === cell.last) return;
      cell.last = key;
      cell.li.classList.toggle('hit', hit);
      cell.li.classList.toggle('win', hit && place[c.id] === 0);
      cell.n.textContent = hit ? T.toFixed(1) : String(Math.floor(speed(t, T)));
      cell.unit.textContent = hit ? 's' : 'km/h';
      cell.pl.textContent = hit ? ORD[place[c.id]] : '';
      cell.fill.style.transform = `scaleX(${hit ? 1 : clamp(speed(t, T) / 100, 0, 1)})`;
    });
  }

  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    let settle = 90;
    const tick = () => {
      if (R.state === 'run') {
        R.t = (performance.now() - R.t0) / 1000;
        if (R.t >= END) {
          R.t = END;
          finish();
        }
        clock.innerHTML = `${Math.min(R.t, slow).toFixed(1)}<small>s</small>`;
        updateBoard();
      }
      draw();
      if (R.state === 'done') settle--;
      if (settle > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function draw() {
    if (!W) return;
    const narrow = W < 700;
    const t = R.t;
    const xs = order.map((c) => dist(t, c.figures.zero));
    const lead = Math.max(...xs);
    const last = Math.min(...xs);
    // ride ahead of the leader, but never so far that the last car shrinks to nothing;
    // a leader that would pass under the lens is pinned at the bottom with its lead
    const want = Math.max(13, Math.min(lead + 13.5, last + 48));
    R.camZ = R.state === 'idle' ? want : Math.max(lerp(R.camZ, want, 0.12), Math.min(lead + 12.8, last + 48));
    const zc = R.camZ;
    const f = narrow ? W * 0.42 : W * 0.36;
    const hy = H * (narrow ? 0.34 : 0.3);
    const P = (x, d) => {
      const depth = Math.max(0.4, zc - d);
      return [W / 2 + (f * x) / depth, hy + (f * EYE) / depth, depth];
    };
    const fog = (depth) => clamp((depth - 30) / 120, 0, 1);
    const mix = (rgb, k, a = 1) => `rgba(${rgb.map((v, j) => Math.round(v + (BG[j] - v) * k)).join(',')},${a})`;
    const quad = (x0, x1, d0, d1) => {
      const a = P(x0, d0);
      const b = P(x1, d0);
      const c = P(x1, d1);
      const e = P(x0, d1);
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.lineTo(c[0], c[1]);
      g.lineTo(e[0], e[1]);
      g.closePath();
    };
    const near = zc - 1.2;
    const far = zc - 260;
    const B = 3.5 * LANE + 1.6;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // sky and ground
    g.fillStyle = mix(BG, 0);
    g.fillRect(0, 0, W, H);
    const gr = g.createLinearGradient(0, hy, 0, H);
    gr.addColorStop(0, '#eceef1');
    gr.addColorStop(1, '#d9dce1');
    g.fillStyle = gr;
    g.fillRect(0, hy, W, H - hy);
    // the road, darker close up, fading into the haze
    const rd = g.createLinearGradient(0, hy, 0, H);
    rd.addColorStop(0, '#e9ebee');
    rd.addColorStop(0.25, '#d4d7dc');
    rd.addColorStop(1, '#c3c7cd');
    g.fillStyle = rd;
    quad(-B, B, near, far);
    g.fill();
    // edge lines
    g.fillStyle = 'rgba(255,255,255,0.95)';
    for (const x of [-B + 0.5, B - 0.5]) {
      quad(x - 0.12, x + 0.12, near, far);
      g.fill();
    }
    // lane dashes, 4 m painted every 12 m; they rush past, so speed reads
    for (let j = 1; j < 7; j++) {
      const x = (j - 3.5) * LANE;
      for (let d = Math.floor(far / 12) * 12; d < near; d += 12) {
        const dep = zc - d;
        if (dep < 1) continue;
        g.fillStyle = `rgba(255,255,255,${0.9 * (1 - fog(dep))})`;
        quad(x - 0.09, x + 0.09, d, Math.min(d + 4, near));
        g.fill();
      }
    }
    // the start: rubber laid down by seven launches, the line and a painted box per lane
    if (zc < 170) {
      order.forEach((c, i) => {
        const x = (i - 3) * LANE;
        for (const w of [-0.78, 0.78]) {
          for (let k = 0; k < 8; k++) {
            g.fillStyle = `rgba(30,32,36,${0.05 * (1 - k / 8) * (1 - fog(zc - k * 2))})`;
            quad(x + w - 0.13, x + w + 0.13, -1 + k * 2, 1 + k * 2);
            g.fill();
          }
        }
        g.strokeStyle = mix([60, 64, 70], fog(zc + 3), 0.75);
        g.lineWidth = Math.max(1, (f * 0.1) / (zc + 3));
        quad(x - LANE / 2 + 0.35, x + LANE / 2 - 0.35, -6, 0);
        g.stroke();
        // the car's name painted on the tarmac in front of its box
        const [px, py, dep] = P(x, -11);
        const sx = f / dep;
        const sy = (f * EYE) / (dep * dep);
        g.save();
        g.setTransform(dpr * sx, 0, (dpr * sy * 1.6 * x) / EYE, dpr * sy * 1.6, px * dpr, py * dpr);
        g.font = '800 0.72px "Archivo Variable", Archivo, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = mix([45, 48, 54], fog(dep), 0.7);
        g.fillText(c.name, 0, 0);
        g.restore();
      });
      g.fillStyle = mix([40, 43, 48], fog(zc), 0.8);
      quad(-B + 0.6, B - 0.6, -0.15, 0.15);
      g.fill();
    }

    // where each car hit 100: a band in its colour with the time painted on it
    order.forEach((c, i) => {
      const T = c.figures.zero;
      if (t < T) return;
      const d1 = dist(T, T);
      const d0 = d1 - 9;
      if (zc - d1 < 1.5 && zc - d0 < 1.5) return;
      const x = (i - 3) * LANE;
      const col = hex(store.paintOf(c).color);
      g.fillStyle = mix(col, fog(zc - d1), 0.92);
      quad(x - LANE / 2 + 0.2, x + LANE / 2 - 0.2, d0, Math.min(d1, near));
      g.fill();
      const dm = Math.min(d1 - 3.5, near - 2);
      const [px, py, dep] = P(x, dm);
      if (dep < 2) return;
      const sx = f / dep;
      const sy = (f * EYE) / (dep * dep);
      g.save();
      // lean the letters along the lane, the way lines on the road lean towards the horizon
      g.setTransform(dpr * sx, 0, (dpr * sy * 1.9 * x) / EYE, dpr * sy * 1.9, px * dpr, py * dpr);
      g.font = '800 1.6px "Archivo Variable", Archivo, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = `rgba(255,255,255,${0.95 * (1 - fog(dep))})`;
      g.fillText(T.toFixed(1), 0, 0);
      g.restore();
    });

    // the cars, far ones first
    const idx = order.map((c, i) => i).sort((a, b) => xs[a] - xs[b]);
    for (const i of idx) {
      const c = order[i];
      const T = c.figures.zero;
      const x = (i - 3) * LANE;
      let d = xs[i];
      const pinned = zc - d < 12.5;
      if (pinned) d = zc - 12.5;
      const [px, py, dep] = P(x, d);
      const k = f / dep;
      const v = speed(t, T);
      const pic = pics[c.id];
      const L = c.dims.L * 0.98;
      // speed streaks trailing behind, longer the faster it goes
      if (R.state !== 'idle' && v > 15) {
        const len = clamp(v / 100, 0, 1.4) * 9;
        for (const w of [-1.05, -0.4, 0.4, 1.05]) {
          const a = P(x + w, d - len - 2.5);
          const b = P(x + w, d - 2.5);
          g.strokeStyle = `rgba(255,255,255,${0.55 * (1 - fog(dep))})`;
          g.lineWidth = Math.max(1, k * 0.06);
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
          g.stroke();
        }
      }
      // soft shadow on the road
      g.save();
      g.translate(px, py);
      g.scale(1, 0.24);
      const sh = g.createRadialGradient(0, 0, 0, 0, 0, k * c.dims.L * 0.55);
      sh.addColorStop(0, `rgba(20,22,26,${0.38 * (1 - fog(dep))})`);
      sh.addColorStop(1, 'rgba(20,22,26,0)');
      g.fillStyle = sh;
      g.beginPath();
      g.arc(0, 0, k * c.dims.L * 0.55, 0, Math.PI * 2);
      g.fill();
      g.restore();
      if (pic?.ready) {
        const iw = pic.canvas.width;
        const ih = pic.canvas.height;
        const w = L * k;
        const h = (w * ih) / iw;
        const flip = x > 0;
        g.save();
        g.globalAlpha = 1 - fog(dep) * 0.85;
        g.translate(px, py + h * 0.02);
        if (flip) g.scale(-1, 1);
        // a touch of shake at launch
        const shake = R.state === 'run' && t < 1.2 && !reducedMotion ? Math.sin(t * 90 + i) * k * 0.02 : 0;
        g.drawImage(pic.canvas, -w / 2, -h + shake, w, h);
        g.restore();
      }
      if (pinned) {
        g.font = `800 ${Math.max(12, k * 0.5)}px "Archivo Variable", sans-serif`;
        g.textAlign = 'center';
        g.fillStyle = '#0a0c0f';
        g.fillText(`+${Math.round(xs[i] - d)} m`, px, py - k * 2.3);
      }
    }
  }

  if (reducedMotion) R.t = END;
  buildBoard();
  if (reducedMotion) finish();
  // start on its own when most of it is on screen
  let started = false;
  new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!started && e.isIntersecting && e.intersectionRatio >= 0.55) {
          started = true;
          if (!reducedMotion) start();
        }
      }
    },
    { threshold: [0, 0.55] },
  ).observe(wrap);
  requestAnimationFrame(resize);
}
