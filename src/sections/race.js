// 0 to 100, from above. Each car pulls along a curve that reaches 100 km/h at its own time,
// then keeps creeping on. The camera rises to keep the whole field in shot.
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

export function initRace() {
  const sec = $('#race');
  const wrap = $('.race-wrap', sec);
  const cv = $('.race-canvas', sec);
  const g = cv.getContext('2d');
  const lamps = $$('.race-lamps i', sec);
  const clock = $('.race-clock', sec);
  const board = $('.race-board', sec);
  const again = $('.race-again', sec);
  const order = [...CARS];
  const slow = Math.max(...CARS.map((c) => c.figures.zero));
  const END = slow + 1.6;
  const tops = {};
  const loadTop = (c) => {
    const k = `${c.id}:${store.get().paint[c.id]}`;
    if (tops[c.id]?.k === k) return;
    const canvas = document.createElement('canvas');
    tops[c.id] = { k, canvas, ready: false };
    paintedCanvas(c.id, 'top', store.get().paint[c.id], 260, canvas).then(() => (tops[c.id].ready = true));
  };
  CARS.forEach(loadTop);
  store.on((e) => e.type === 'paint' && loadTop(CARS.find((c) => c.id === e.id)));

  // asphalt grain, made once
  const grain = document.createElement('canvas');
  grain.width = grain.height = 256;
  {
    const q = grain.getContext('2d');
    q.fillStyle = '#2b2e32';
    q.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + Math.random() * 40;
      q.fillStyle = `rgba(${v},${v + 2},${v + 5},${Math.random() * 0.5})`;
      q.fillRect(Math.random() * 256, Math.random() * 256, 1.4, 1.4);
    }
  }
  let pattern = g.createPattern(grain, 'repeat');

  let W = 0;
  let H = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = wrap.getBoundingClientRect();
    W = r.width;
    H = r.height;
    cv.width = W * dpr;
    cv.height = H * dpr;
    pattern = g.createPattern(grain, 'repeat');
    draw();
  };
  addEventListener('resize', resize);

  const R = { state: 'idle', t: 0, t0: 0, lamp: 0, cam: { x: 8, w: 30 }, finished: false, marks: [] };

  function start() {
    R.state = 'lamps';
    R.t = 0;
    R.lamp = 0;
    R.finished = false;
    R.marks = [];
    board.classList.remove('show');
    again.classList.remove('show');
    lamps.forEach((l) => l.classList.remove('on'));
    clock.innerHTML = '0.0<small>s</small>';
    const step = () => {
      if (R.lamp < 5) {
        lamps[R.lamp].classList.add('on');
        beep(440, 0.16, 0.18);
        R.lamp++;
        setTimeout(step, 560);
      } else {
        setTimeout(() => {
          lamps.forEach((l) => l.classList.remove('on'));
          beep(880, 0.4, 0.25);
          tyre(0.9, 0.2);
          whoosh(1.6, 0.2);
          R.state = 'run';
          R.t0 = performance.now();
        }, 300 + Math.random() * 600);
      }
    };
    setTimeout(step, 400);
    loop();
  }

  function finish() {
    R.state = 'done';
    R.finished = true;
    const sorted = [...order].sort((a, b) => a.figures.zero - b.figures.zero);
    board.innerHTML = sorted
      .map((c, i) => `<li><span class="p">${i + 1}</span><span class="dot" style="--c:${store.paintOf(c).light}"></span><span>${c.name}</span><b class="tab">${c.figures.zero.toFixed(1)} s</b></li>`)
      .join('');
    board.classList.add('show');
    again.classList.add('show');
  }
  again.addEventListener('click', start);

  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (R.state === 'run') {
        R.t = (performance.now() - R.t0) / 1000;
        if (R.t >= END) {
          R.t = END;
          finish();
        }
        clock.innerHTML = `${Math.min(R.t, slow).toFixed(1)}<small>s</small>`;
      }
      draw();
      if (R.state !== 'done' || R.cam.settle > 0) raf = requestAnimationFrame(tick);
    };
    R.cam.settle = 60;
    raf = requestAnimationFrame(tick);
  }

  function draw() {
    if (!W) return;
    // on a tall screen the whole road turns a quarter, so the cars drive up the page
    const portrait = H > W;
    const VW = portrait ? H : W;
    const VH = portrait ? W : H;
    const txt = (str, x, y) => {
      if (!portrait) return g.fillText(str, x, y);
      g.save();
      g.translate(x, y);
      g.rotate(Math.PI / 2);
      g.fillText(str, 0, 0);
      g.restore();
    };
    const t = R.t;
    const xs = order.map((c) => dist(t, c.figures.zero));
    const lead = Math.max(...xs);
    const last = Math.min(...xs);
    // camera: rises to fit the field, but never so high the cars turn to specks;
    // anyone beyond the right edge is pinned there with how far ahead they are
    const wantW = clamp((lead - last) * 1.3 + 18, 30, 66);
    const wantX = Math.min((lead + last) / 2 + wantW * 0.06, last + wantW * 0.36);
    R.cam.w = lerp(R.cam.w, wantW, 0.08);
    R.cam.x = lerp(R.cam.x, Math.max(wantX, R.cam.w / 2 - 6), 0.1);
    if (R.state === 'done') R.cam.settle--;
    const narrow = portrait;
    const laneM = 2.9;
    const roadM = laneM * order.length;
    const ppm = Math.min(VW / R.cam.w, (VH * 0.84) / roadM);
    const roadPx = roadM * ppm;
    const top = (VH - roadPx) / 2 + (narrow ? 10 : 18);
    const X = (m) => VW / 2 + (m - R.cam.x) * ppm;

    if (portrait) g.setTransform(0, -dpr, dpr, 0, 0, H * dpr);
    else g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#1d2024';
    g.fillRect(0, 0, VW, VH);
    // road surface; the grain moves with the world so speed reads
    g.save();
    g.translate(X(0) % 256, 0);
    g.fillStyle = pattern;
    g.fillRect(-256, top, VW + 512, roadPx);
    g.restore();
    // verge kerbs
    const kerbW = Math.max(4, 0.5 * ppm);
    for (const y of [top - kerbW, top + roadPx]) {
      const seg = 2 * ppm;
      const off = ((X(0) % (seg * 2)) + seg * 2) % (seg * 2);
      for (let x = -seg * 2 + off; x < VW + seg; x += seg * 2) {
        g.fillStyle = '#d9dcdf';
        g.fillRect(x, y, seg, kerbW);
        g.fillStyle = '#c4271f';
        g.fillRect(x + seg, y, seg, kerbW);
      }
    }
    // lane dashes
    g.fillStyle = 'rgba(240,242,245,0.55)';
    const dash = 3 * ppm;
    const gap = 9 * ppm;
    const off = ((X(0) % (dash + gap)) + dash + gap) % (dash + gap);
    for (let l = 1; l < order.length; l++) {
      const y = top + l * laneM * ppm - 0.06 * ppm;
      for (let x = -dash - gap + off; x < VW; x += dash + gap) g.fillRect(x, y, dash, Math.max(1, 0.12 * ppm));
    }
    // start grid: chequers and a painted line
    const sx = X(0);
    if (sx > -40 && sx < VW + 40) {
      const sq = Math.max(3, 0.45 * ppm);
      for (let y = top, k = 0; y < top + roadPx; y += sq, k++) {
        g.fillStyle = k % 2 ? '#111' : '#eee';
        g.fillRect(sx - sq, y, sq, sq);
        g.fillStyle = k % 2 ? '#eee' : '#111';
        g.fillRect(sx, y, sq, sq);
      }
    }
    // distance boards every 25 m
    g.font = `700 ${Math.max(10, 0.9 * ppm)}px "Archivo Variable", sans-serif`;
    g.fillStyle = 'rgba(240,242,245,0.35)';
    g.textAlign = 'center';
    for (let m = 25; m < lead + 100; m += 25) {
      const x = X(m);
      if (x < -50 || x > VW + 50) continue;
      g.fillRect(x - 1, top - kerbW - 10, 2, 8);
      txt(`${m} m`, x, top - kerbW - 14);
    }

    // trails, cars, and a time pin where each one hit 100
    order.forEach((c, i) => {
      const T = c.figures.zero;
      const d = xs[i];
      const y = top + (i + 0.5) * laneM * ppm;
      const col = store.paintOf(c).light;
      if (t > 0) {
        const grd = g.createLinearGradient(X(0), 0, X(d), 0);
        grd.addColorStop(0, col + '00');
        grd.addColorStop(1, col + 'cc');
        g.strokeStyle = grd;
        g.lineWidth = Math.max(2, 0.35 * ppm);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(X(0), y);
        g.lineTo(X(d) - c.dims.L * 0.5 * ppm, y);
        g.stroke();
      }
      if (t >= T) {
        const px = X(dist(T, T));
        g.fillStyle = col;
        g.beginPath();
        g.arc(px, y, Math.max(3, 0.32 * ppm), 0, Math.PI * 2);
        g.fill();
        g.font = `750 ${Math.max(11, 0.85 * ppm)}px "Archivo Variable", sans-serif`;
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        txt(`${T.toFixed(1)} s`, px, y - Math.max(8, 0.75 * ppm));
      }
      // lane label at the left edge
      g.font = `750 ${Math.max(10, 0.62 * ppm)}px "Archivo Variable", sans-serif`;
      g.textAlign = 'left';
      g.fillStyle = 'rgba(255,255,255,0.4)';
      txt(c.name.toUpperCase(), 10, y - laneM * ppm * 0.28);
      const img = tops[c.id];
      const len = c.dims.L * ppm;
      const edge = VW - 0.6 * ppm;
      const ahead = X(d) > edge ? d - (R.cam.x + (edge - VW / 2) / ppm) : 0;
      if (ahead > 0) {
        g.save();
        g.translate(edge, y);
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(0, -0.5 * ppm);
        g.lineTo(0.5 * ppm, 0);
        g.lineTo(0, 0.5 * ppm);
        g.fill();
        g.font = `750 ${Math.max(11, 0.75 * ppm)}px "Archivo Variable", sans-serif`;
        g.textAlign = 'right';
        g.fillStyle = '#fff';
        txt(`+${Math.round(ahead)} m`, -0.4 * ppm, 0.28 * ppm);
        g.restore();
        return;
      }
      if (img?.ready) {
        const iw = img.canvas.width;
        const ih = img.canvas.height;
        const wpx = (len * iw) / ih;
        g.save();
        g.translate(X(d) - len / 2, y);
        g.rotate(Math.PI / 2);
        g.shadowColor = 'rgba(0,0,0,0.55)';
        g.shadowBlur = 0.6 * ppm;
        g.shadowOffsetX = 0.15 * ppm;
        g.shadowOffsetY = -0.15 * ppm;
        g.drawImage(img.canvas, -wpx / 2, -len / 2, wpx, len);
        g.restore();
      }
      // speed readout next to each car while running
      if (R.state === 'run' || R.state === 'done') {
        g.font = `650 ${Math.max(10, 0.7 * ppm)}px "Archivo Variable", sans-serif`;
        g.textAlign = 'left';
        g.fillStyle = 'rgba(255,255,255,0.75)';
        txt(`${Math.round(speed(t, T))}`, X(d) + 0.4 * ppm, y + 0.25 * ppm);
      }
    });
  }

  if (reducedMotion) {
    R.t = END;
    finish();
  }
  // start on its own when most of it is on screen
  let started = false;
  new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!started && e.isIntersecting && e.intersectionRatio >= 0.6) {
          started = true;
          if (!reducedMotion) start();
        }
      }
    },
    { threshold: [0, 0.6] },
  ).observe(wrap);
  requestAnimationFrame(resize);
}
